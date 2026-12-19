// Lignes de produits d'une trame, extraites des colonnes confirmées par
// l'utilisateur. Les valeurs sont recopiées telles quelles (espaces compactés) :
// aucune correction d'unité. Tout doute produit un signalement « à contrôler ».

import { isCodeCell, type TableLayout } from './pdfTableLayout';
import { normalizeUnitName } from './ratioImportNames';
import {
  mapColumnsToReference,
  normalizeHeaderText,
  resolveBodyStart,
  type ColumnRole,
} from './orderTemplateColumnRoles';

export interface ImportedTemplateRow {
  code: string;
  article: string;
  storageUnit: string;
  packagingUnit: string;
  // Raisons du signalement ; vide si la ligne ne présente aucun doute.
  reasons: string[];
}

// Ligne lue sans article : montrée à l'écran avec son texte brut, jamais écartée en silence.
export interface NoArticleRow {
  page: number;
  text: string;
}

export interface ExtractedTemplate {
  rows: ImportedTemplateRow[];
  flaggedCount: number;
  noArticleRows: NoArticleRow[];
  // Toutes les lignes de produits lues : avec article (`rows`) et sans article.
  readRowCount: number;
  // Pages sans aucune ligne retenue, sans colonne article, ou à qui il manque une colonne d'unité ou de code.
  unmatchedPages: number[];
}

const compactText = (value: string): string => value.replace(/\s+/g, ' ').trim();

// Liste de référence volontairement simple : elle ne sert qu'à signaler une
// unité inattendue (« ka »), jamais à la corriger.
const REFERENCE_UNIT_WORDS = new Set([
  'kg', 'g', 'gr', 'l', 'litre', 'litres', 'ml', 'cl', 'au', 'aux', 'unite', 'unites', 'piece', 'pieces',
  'boite', 'carton', 'colis', 'sachet', 'sac', 'pot', 'seau', 'barquette', 'poche', 'plaque', 'plateau',
  'brique', 'bombe', 'bouteille', 'bidon', 'flacon', 'bocal', 'paquet', 'pack', 'lot', 'bac', 'tranche',
  'filet', 'botte', 'portion', 'plaquette', 'caisse', 'cagette', 'panier', 'tube', 'gourde', 'x',
]);

const singular = (word: string): string => (word.length > 3 && word.endsWith('s') ? word.slice(0, -1) : word);

export const isReferenceUnit = (value: string): boolean =>
  normalizeHeaderText(value)
    .split(' ')
    .filter(Boolean)
    .some((word) => REFERENCE_UNIT_WORDS.has(word) || REFERENCE_UNIT_WORDS.has(singular(word)));

// `knownUnits` : unités (normalisées avec normalizeUnitName) déjà utilisées sur le site ; une unité connue
// n'est jamais signalée comme inattendue (« fût », « bonbonne »…).
export const extractTemplateRows = (
  layouts: TableLayout[],
  roles: ColumnRole[],
  headerTexts: string[],
  knownUnits: ReadonlySet<string> = new Set<string>(),
): ExtractedTemplate => {
  const isExpectedUnit = (value: string): boolean => isReferenceUnit(value) || knownUnits.has(normalizeUnitName(value));
  const [reference] = layouts;
  if (!reference) return { rows: [], flaggedCount: 0, noArticleRows: [], readRowCount: 0, unmatchedPages: [] };

  const roleColumn = (role: ColumnRole): number => roles.indexOf(role);
  const referenceHeader = (role: ColumnRole): string => {
    const column = roleColumn(role);
    return column >= 0 ? normalizeHeaderText(headerTexts[column] ?? '') : '';
  };
  const headerArticle = referenceHeader('article');
  const headerStorage = referenceHeader('storageUnit');
  const headerPackaging = referenceHeader('packagingUnit');

  // Lignes d'en-tête de la page de référence, pour les reconnaître quand une page de suite les répète.
  const rowKey = (row: string[]): string => row.map(value => normalizeHeaderText(value ?? '')).filter(Boolean).join('|');
  const referenceStart = resolveBodyStart(reference);
  const headerKeys = new Set(reference.rows.slice(0, referenceStart).map(rowKey).filter(Boolean));
  const referenceCodeColumn = roleColumn('code');
  const hasCodes = referenceCodeColumn >= 0
    && reference.rows.slice(referenceStart).some(row => isCodeCell(row[referenceCodeColumn] ?? ''));

  const rows: ImportedTemplateRow[] = [];
  const noArticleRows: NoArticleRow[] = [];
  const unmatchedPages: number[] = [];
  let readRowCount = 0;

  layouts.forEach((layout, layoutIndex) => {
    // Les pages suivantes sont rattachées aux colonnes de la page de référence
    // par leur position horizontale.
    const referenceIndexes = layoutIndex === 0
      ? layout.columns.map((column) => column.index)
      : mapColumnsToReference(layout.columns, reference.columns);
    const pageRoles: ColumnRole[] = referenceIndexes.map((index) => (index >= 0 ? roles[index] ?? 'ignore' : 'ignore'));

    const columnOf = (role: ColumnRole): number => pageRoles.indexOf(role);
    const articleColumn = columnOf('article');
    const storageColumn = columnOf('storageUnit');
    const packagingColumn = columnOf('packagingUnit');
    const codeColumn = columnOf('code');
    const pageNumber = layout.pageNumber ?? layoutIndex + 1;
    const missingColumn = [articleColumn, storageColumn, packagingColumn, codeColumn]
      .some((column, roleIndex) => column < 0 && roleColumn((['article', 'storageUnit', 'packagingUnit', 'code'] as const)[roleIndex]) >= 0);
    if (missingColumn || articleColumn < 0) unmatchedPages.push(pageNumber);
    if (articleColumn < 0) return;

    const cell = (row: string[], column: number): string => (column >= 0 ? compactText(row[column] ?? '') : '');

    const isHeaderRow = (row: string[]): boolean => headerKeys.has(rowKey(row))
      || (headerArticle !== '' && normalizeHeaderText(cell(row, articleColumn)) === headerArticle);
    // Une page de suite a son propre en-tête, ou pas d'en-tête : dans ce cas on lit tout depuis le haut.
    const hasOwnHeader = layoutIndex === 0 || layout.rows.some(isHeaderRow);
    const bodyStart = hasOwnHeader ? resolveBodyStart(layout) : 0;
    const keptBefore = rows.length;
    layout.rows.slice(bodyStart).forEach((row, offset) => {
      const rowIndex = bodyStart + offset;
      const article = cell(row, articleColumn);
      const storageUnit = cell(row, storageColumn);
      const packagingUnit = cell(row, packagingColumn);
      const code = cell(row, codeColumn);
      const rawCells = row.map((value) => compactText(value ?? '')).filter(Boolean);
      if (rawCells.length === 0) return;

      // En-tête répété sur une page suivante : même texte que l'en-tête retenu.
      if (
        headerArticle !== ''
        && normalizeHeaderText(article) === headerArticle
        && (storageUnit === '' || normalizeHeaderText(storageUnit) === headerStorage)
        && (packagingUnit === '' || normalizeHeaderText(packagingUnit) === headerPackaging)
      ) {
        return;
      }

      // Sans en-tête propre, rien ne dit que la ligne fait partie du tableau : il lui faut un code, comme aux
      // autres lignes du PDF. Si le PDF n'a aucun code, il faut que la page porte son propre quadrillage.
      const belongsToTable = hasOwnHeader || (hasCodes ? isCodeCell(code) : layout.source === 'grille');

      readRowCount += 1;
      if (!article || !belongsToTable) {
        noArticleRows.push({ page: pageNumber, text: rawCells.join(' | ') });
        return;
      }

      // Doutes relevés à la lecture des cellules (OCR cellule par cellule).
      const reasons: string[] = [];
      [articleColumn, storageColumn, packagingColumn, codeColumn].forEach((column) => {
        if (column < 0) return;
        (layout.cellReasons?.[rowIndex]?.[column] ?? []).forEach((reason) => {
          if (!reasons.includes(reason)) reasons.push(reason);
        });
      });
      if (!storageUnit) reasons.push('unité de stockage vide');
      else if (!isExpectedUnit(storageUnit)) reasons.push('unité de stockage inattendue');
      if (!packagingUnit) reasons.push('conditionnement vide');
      else if (!isExpectedUnit(packagingUnit)) reasons.push('conditionnement inattendu');

      rows.push({ code, article, storageUnit, packagingUnit, reasons });
    });
    if (rows.length === keptBefore && !unmatchedPages.includes(pageNumber)) unmatchedPages.push(pageNumber);
  });

  return {
    rows,
    flaggedCount: rows.filter((row) => row.reasons.length > 0).length,
    noArticleRows,
    readRowCount,
    unmatchedPages,
  };
};
