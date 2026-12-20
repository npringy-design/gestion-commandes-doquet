// =============================================================
// utils/orderTemplateImportReview.ts
// État de l'écran de vérification d'un import de trame : liens des lignes, différences, réponses
// manquantes, lignes à afficher en premier. Module pur : rien n'est enregistré ici.
// =============================================================

import {
  diffTemplateImport,
  resolveLineLinks,
  type DiffProduct,
  type LineLink,
  type TemplateImportDiff,
} from './orderTemplateImportDiff';
import type { ImportedTemplateLine, LineMatch, MatchMode } from './orderTemplateProductMatching';
import { normalizeTemplateProductKey } from './orderTemplateCatalog';

export interface ImportReviewInput {
  lines: ImportedTemplateLine[];
  matches: LineMatch[];
  // Réponses de l'utilisateur, par ligne du PDF.
  decisions: Record<number, LineLink | undefined>;
  // « Garder », par produit retiré.
  keepDecisions: Record<string, boolean>;
  mode: MatchMode;
  // Produits du fournisseur retenu.
  supplierProducts: DiffProduct[];
  // Produits dont la ligne de trame enregistrée vient d'un PDF : seuls ceux-là sont « retirés » par défaut.
  pdfProductIds: string[];
}

export interface ImportReviewView {
  links: Array<LineLink | undefined>;
  diff: TemplateImportDiff;
  // Lignes à afficher en « questions » : à confirmer (répondues ou non) et lignes reliées à un même produit.
  questionLineIndexes: number[];
  // Lignes dont l'article figure déjà plus haut dans le PDF : une réponse explicite est demandée.
  duplicateArticleLineIndexes: number[];
  // Parmi elles, celles qui ont aussi le même code que la première occurrence.
  identicalDuplicateLineIndexes: number[];
  // Lignes en « Ne pas importer (doublon) ».
  skippedCount: number;
  duplicateProductIds: string[];
  removalWarning: RemovalWarning | null;
  // Produits absents du PDF : encore à décider (bloquent l'enregistrement), puis déjà décidés.
  undecidedRemovals: TemplateImportDiff['removed'];
  decidedRemovals: TemplateImportDiff['removed'];
  // Réponses qui manquent avant de pouvoir enregistrer (questions ouvertes + produits en double).
  missingAnswers: number;
  keptProductIds: string[];
}

// Seuil d'avertissement : au moins 25 % des produits du fournisseur retirés, quel que soit leur nombre.
export const REMOVAL_WARNING_MIN_SHARE = 0.25;

export interface RemovalWarning {
  removedCount: number;
  totalCount: number;
  message: string;
}

export const getRemovalWarning = (removedCount: number, totalCount: number): RemovalWarning | null => {
  if (totalCount <= 0 || removedCount <= 0) return null;
  if (removedCount / totalCount < REMOVAL_WARNING_MIN_SHARE) return null;
  return {
    removedCount,
    totalCount,
    message: `${removedCount} produit${removedCount > 1 ? 's' : ''} sur ${totalCount} seraient retirés : le PDF est-il complet ?`,
  };
};

// « Tout garder » / « Tout retirer » : la même réponse pour tous les produits de la liste.
export const setKeepDecisions = (
  current: Record<string, boolean>,
  productIds: string[],
  kept: boolean,
): Record<string, boolean> => ({ ...current, ...Object.fromEntries(productIds.map(id => [id, kept])) });

// « Appliquer les choix par défaut » : retiré si la ligne venait d'un PDF, gardé si elle a été saisie à la main.
export const applyDefaultKeeps = (
  current: Record<string, boolean>,
  undecided: TemplateImportDiff['removed'],
): Record<string, boolean> => ({ ...current, ...Object.fromEntries(undecided.map(item => [item.productId, item.kept])) });

export const getRemovalSummary = (removed: TemplateImportDiff['removed']): string => {
  const keptCount = removed.filter(item => item.kept).length;
  return `${removed.length - keptCount} retiré(s), ${keptCount} gardé(s)`;
};

export const computeImportReview = (input: ImportReviewInput): ImportReviewView => {
  const resolved = resolveLineLinks(input.matches, input.decisions);
  const links = [...resolved.links];
  const filled = (index: number): boolean => (input.lines[index]?.article ?? '').trim() !== '';

  // Premier import d'un fournisseur qui a déjà des produits : une ligne sans proposition n'est jamais
  // créée sans question.
  if (input.mode === 'first' && input.supplierProducts.length > 0) {
    input.matches.forEach((match, index) => {
      if (match.level === 'none' && input.decisions[match.lineIndex] === undefined) links[index] = undefined;
    });
  }

  // Un même article deux fois dans le PDF : jamais relié ni créé tout seul, la réponse est demandée.
  const firstByArticle = new Map<string, ImportedTemplateLine>();
  const duplicateArticleLineIndexes: number[] = [];
  const identicalDuplicateLineIndexes: number[] = [];
  const codeOf = (line: ImportedTemplateLine): string => (line.code ?? '').trim();
  input.lines.forEach((line, index) => {
    if (!filled(index)) return;
    const key = normalizeTemplateProductKey('', line.article);
    const first = firstByArticle.get(key);
    if (first) {
      duplicateArticleLineIndexes.push(index);
      if (codeOf(first) === codeOf(line)) identicalDuplicateLineIndexes.push(index);
      links[index] = input.decisions[index];
    } else {
      firstByArticle.set(key, line);
    }
  });

  const unresolvedLineIndexes = input.lines.flatMap((_, index) => (filled(index) && links[index] === undefined ? [index] : []));
  const pdfProducts = new Set(input.pdfProductIds);
  const fullDiff = diffTemplateImport({
    lines: input.lines,
    links,
    products: input.supplierProducts,
    keepDecisions: input.keepDecisions,
    // Retiré par défaut seulement si la ligne venait d'un PDF ; sinon « Garder », à chaque import.
    keepByDefaultFor: productId => !pdfProducts.has(productId),
  });
  // Un produit proposé pour une ligne encore sans réponse n'est pas « retiré » : la question n'est pas tranchée.
  const pendingProducts = new Set(unresolvedLineIndexes.flatMap(index => (
    input.matches.find(match => match.lineIndex === index)?.candidates.map(candidate => candidate.productId) ?? []
  )));
  const diff = { ...fullDiff, removed: fullDiff.removed.filter(item => !pendingProducts.has(item.productId)) };
  const duplicates = new Set(diff.duplicateProductIds);
  const duplicateLineIndexes = input.lines.flatMap((line, lineIndex) => {
    const link = links[lineIndex];
    return filled(lineIndex) && link?.kind === 'product' && duplicates.has(link.productId) ? [lineIndex] : [];
  });
  const questionSet = new Set<number>([
    ...input.matches.filter(match => match.level === 'toConfirm').map(match => match.lineIndex),
    ...unresolvedLineIndexes,
    ...duplicateArticleLineIndexes,
    ...duplicateLineIndexes,
  ]);
  const questionLineIndexes = Array.from(questionSet).sort((left, right) => {
    const leftOpen = unresolvedLineIndexes.includes(left) ? 0 : 1;
    const rightOpen = unresolvedLineIndexes.includes(right) ? 0 : 1;
    return leftOpen - rightOpen || left - right;
  });
  const undecidedRemovals = diff.removed.filter(item => input.keepDecisions[item.productId] === undefined);
  const decidedRemovals = diff.removed.filter(item => input.keepDecisions[item.productId] !== undefined);
  // Avertissement : calculé sur les produits sortants au départ (sans aucune réponse), pour ne pas changer pendant les
  // choix ; affiché tant qu'il reste des produits à décider.
  const hasAnswers = Object.keys(input.decisions).length > 0 || Object.keys(input.keepDecisions).length > 0;
  const initialCount = hasAnswers
    ? computeImportReview({ ...input, decisions: {}, keepDecisions: {} }).diff.removed.length
    : diff.removed.length;
  const removedCount = undecidedRemovals.length > 0 ? initialCount : 0;
  return {
    links,
    diff: { ...diff, unresolvedLineIndexes },
    questionLineIndexes,
    duplicateArticleLineIndexes,
    identicalDuplicateLineIndexes,
    skippedCount: links.filter(link => link?.kind === 'skip').length,
    duplicateProductIds: diff.duplicateProductIds,
    removalWarning: getRemovalWarning(removedCount, input.supplierProducts.length),
    undecidedRemovals,
    decidedRemovals,
    missingAnswers: unresolvedLineIndexes.length + diff.duplicateProductIds.length,
    keptProductIds: diff.removed.filter(item => item.kept).map(item => item.productId),
  };
};

const FIRST_IMPORT_RANK: Record<LineMatch['level'], number> = { toConfirm: 1, probable: 2, none: 3, sure: 4 };

// Premier import : un seul tableau. Les lignes sans proposition d'abord, puis celles à confirmer avec une
// proposition, puis les probables, puis les nouveaux. Les « sûrs » ne sont qu'un nombre.
export const orderFirstImportRows = (matches: LineMatch[]): { rows: LineMatch[]; sureCount: number } => {
  const rank = (match: LineMatch): number => (
    (match.level === 'toConfirm' && match.preselectedProductId === undefined) || match.level === 'none' ? 0 : FIRST_IMPORT_RANK[match.level]
  );
  const shown = matches.filter(match => match.level !== 'sure');
  const rows = shown
    .map((match, index) => ({ match, index }))
    .sort((left, right) => rank(left.match) - rank(right.match) || left.index - right.index)
    .map(item => item.match);
  return { rows, sureCount: matches.length - shown.length };
};

// Produits du fournisseur auxquels aucune ligne du PDF n'est reliée.
export const getUnlinkedProductIds = (
  links: Array<LineLink | undefined>,
  supplierProducts: DiffProduct[],
): string[] => {
  const linked = new Set(links.flatMap(link => (link?.kind === 'product' ? [link.productId] : [])));
  return supplierProducts.filter(product => !linked.has(product.id)).map(product => product.id);
};
