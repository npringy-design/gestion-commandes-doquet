// =============================================================
// utils/csvHelpers.ts
// Fonctions de lecture/parsing des fichiers CSV importes
// =============================================================

import Papa from 'papaparse';
import { readSpreadsheetAsCsv } from './spreadsheetImportWorker';
import { cleanImportName, getAliasKeys } from './ratioImportNames';
import { INVENTORY_COLUMN_KEYWORDS } from '../config/columnKeywords';
import {
  findColumnIndex as findHeaderIndex,
  findInventoryColumn,
  findInventoryHeaderRowIndex,
  getActiveInventoryColumnChoices,
  resolveInventoryLayout,
  type InventoryLayout,
} from './inventoryColumns';

const parseCSV = (csvData: string): string[][] => {
  const result = Papa.parse<string[]>(csvData, {
    dynamicTyping: false,
    skipEmptyLines: true,
  });

  return (result.data as unknown as string[][]) ?? [];
};

const normalizeText = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const WEAK_MATCH_TOKENS = new Set([
  'au', 'aux', 'a', 'l', 'le', 'la', 'les', 'de', 'du', 'des', 'd', 'et',
  'kg', 'g', 'gr', 'piece', 'pieces', 'carton', 'colis', 'sachet', 'sac',
  'bac', 'boite', 'x',
]);

const getStrongTokens = (value: string): string[] =>
  normalizeText(value)
    .split(' ')
    .filter((token) => token.length >= 3 && !WEAK_MATCH_TOKENS.has(token));

const getImportMatchScore = (searchName: string, importName: string): number => {
  const normalizedSearch = normalizeText(searchName);
  const normalizedImport = normalizeText(importName);
  if (!normalizedSearch || !normalizedImport) return 0;
  if (normalizedSearch === normalizedImport) return 1000;

  const searchTokens = getStrongTokens(searchName);
  const importTokens = getStrongTokens(importName);
  if (searchTokens.length < 2 || importTokens.length < 2) return 0;

  const importTokenSet = new Set(importTokens);
  const searchTokenSet = new Set(searchTokens);
  const common = Array.from(searchTokenSet).filter((token) => importTokenSet.has(token));
  const searchCoverage = common.length / searchTokenSet.size;
  const importCoverage = common.length / new Set(importTokens).size;

  if (common.length < 3) return 0;
  if (searchCoverage < 0.45 || importCoverage < 0.45) return 0;

  const lengthPenalty = Math.abs(searchTokens.length - importTokens.length) * 4;
  const substringBonus = normalizedSearch.includes(normalizedImport) || normalizedImport.includes(normalizedSearch) ? 25 : 0;
  return Math.round(common.length * 45 + searchCoverage * 55 + importCoverage * 45 + substringBonus - lengthPenalty);
};

const isConfidentImportMatch = (searchName: string, importName: string): boolean =>
  getImportMatchScore(searchName, importName) >= 135;

// Mots-clés des colonnes : src/config/columnKeywords.ts.
const PRODUCT_NAME_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.productName;
const DEFAULT_VALUE_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.consumptionValue;

const parseNumber = (value: unknown) => {
  const rawValue = parseFloat(String(value || '').replace(/[^\d,.-]/g, '').replace(',', '.'));
  return Number.isNaN(rawValue) ? 0 : rawValue;
};

const roundImportedValue = (value: number) =>
  Math.round(value * 1000) / 1000;

export interface ImportedValueOptions {
  // La recherche approchée par mots forts ne sert plus qu'aux pages production.
  // Calcul vente ratio la désactive : seules les liaisons par alias comptent.
  approximateFallback?: boolean;
}

const applyImportDivisor = (total: number, importDivisor?: number | ''): number => {
  const div = importDivisor === '' || importDivisor === undefined ? 0 : Number(importDivisor);
  if (div && div > 0) return Math.ceil(total / div);
  return roundImportedValue(total);
};

// Index d'un inventaire : total par libellé nettoyé, calculé une seule fois par fichier.
// Calcul vente ratio lit désormais chaque mois : sans cet index, chaque produit
// relirait et nettoierait tout le fichier à chaque affichage. Les résultats sont identiques.
interface InventoryIndex {
  valueIdx: number;
  totals: Map<string, number>;
}

const INVENTORY_INDEX_CACHE_MAX = 24;
const inventoryIndexCache = new Map<string, InventoryIndex | null>();

const getInventoryIndex = (csvData: string): InventoryIndex | null => {
  const cacheKey = `${JSON.stringify(getActiveInventoryColumnChoices())}\u0000${csvData}`;
  if (inventoryIndexCache.has(cacheKey)) return inventoryIndexCache.get(cacheKey) ?? null;

  let index: InventoryIndex | null = null;
  const rows = parseCSV(csvData);
  if (rows.length >= 2) {
    const headerRow = findInventoryHeaderRowIndex(rows);
    const header = (rows[headerRow] ?? []).map((h) => h.trim());
    const valueIdx = findInventoryColumn(header, 'consumptionValue');
    const nameIdx = findInventoryColumn(header, 'productName');
    if (valueIdx !== -1 && nameIdx !== -1) {
      const totals = new Map<string, number>();
      rows.slice(headerRow + 1).forEach((row) => {
        const key = cleanImportName(String(row[nameIdx] || ''));
        totals.set(key, (totals.get(key) ?? 0) + parseNumber(row[valueIdx]));
      });
      index = { valueIdx, totals };
    }
  }

  if (inventoryIndexCache.size >= INVENTORY_INDEX_CACHE_MAX) {
    const oldest = inventoryIndexCache.keys().next().value;
    if (oldest !== undefined) inventoryIndexCache.delete(oldest);
  }
  inventoryIndexCache.set(cacheKey, index);
  return index;
};

export const getImportedValueForProduct = (
  csvData: string | undefined,
  searchName: string,
  importDivisor?: number | '',
  valueColumnCandidates: string[] = DEFAULT_VALUE_COLUMN_CANDIDATES,
  nameColumnCandidates: string[] = PRODUCT_NAME_COLUMN_CANDIDATES,
  options: ImportedValueOptions = {},
): number | null => {
  if (!csvData || !searchName.trim()) return null;

  const isInventory = valueColumnCandidates === DEFAULT_VALUE_COLUMN_CANDIDATES
    && nameColumnCandidates === PRODUCT_NAME_COLUMN_CANDIDATES;

  // Chemin rapide (Calcul vente ratio) : liaison exacte par un seul libellé. Plusieurs libellés
  // reconnus gardent le chemin d'origine pour conserver l'ordre exact des additions.
  if (isInventory && options.approximateFallback === false) {
    const index = getInventoryIndex(csvData);
    if (!index) return null;
    const present = Array.from(getAliasKeys(searchName)).filter((key) => index.totals.has(key));
    if (present.length === 0) return null;
    if (present.length === 1) return applyImportDivisor(index.totals.get(present[0]) ?? 0, importDivisor);
  }

  const rows = parseCSV(csvData);
  if (rows.length < 2) return null;

  const headerRow = isInventory ? findInventoryHeaderRowIndex(rows) : 0;
  const header = (rows[headerRow] ?? []).map((h) => h.trim());
  const valueIdx = isInventory
    ? findInventoryColumn(header, 'consumptionValue')
    : findHeaderIndex(header, valueColumnCandidates);
  const nameIdx = isInventory
    ? findInventoryColumn(header, 'productName')
    : findHeaderIndex(header, nameColumnCandidates);
  if (valueIdx === -1) return null;

  // Liaison par alias : le libellé de chaque ligne est nettoyé (-p, hippo,
  // (surg), codes d'opération) puis comparé exactement à celui de chaque alias.
  // Une ligne n'est comptée qu'une fois, même si elle correspond à deux alias.
  const dataRows = rows.slice(headerRow + 1);
  const aliasKeys = getAliasKeys(searchName);
  const exactRows = nameIdx >= 0
    ? dataRows.filter((row) => aliasKeys.has(cleanImportName(String(row[nameIdx] || ''))))
    : [];

  if (exactRows.length > 0) {
    const exactTotal = exactRows.reduce((sum, row) => sum + parseNumber(row[valueIdx]), 0);
    return applyImportDivisor(exactTotal, importDivisor);
  }

  if (options.approximateFallback === false) return null;

  // Repli approché réservé aux pages production. Il peut franchir le seuil de
  // confiance pour plusieurs lignes à la fois : on ne somme que si toutes les
  // lignes retenues partagent le même libellé nettoyé, sinon le résultat est
  // ambigu (liaison manuelle requise).
  const matchedNames = new Set<string>();
  let hasMatch = false;
  const total = dataRows.reduce((sum, row) => {
    const rowName = nameIdx >= 0 ? String(row[nameIdx] || '') : '';
    const isMatch = nameIdx >= 0
      ? isConfidentImportMatch(searchName, rowName)
      : row.some((cell) => isConfidentImportMatch(searchName, String(cell || '')));

    if (!isMatch || !row[valueIdx]) return sum;

    hasMatch = true;
    if (nameIdx >= 0) matchedNames.add(cleanImportName(rowName));
    return sum + parseNumber(row[valueIdx]);
  }, 0);

  if (!hasMatch) return null;
  if (matchedNames.size > 1) return null;

  return applyImportDivisor(total, importDivisor);
};

const DESTINATION_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.destination;
const STOCK_UNIT_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.stockUnit;

export interface ImportRow {
  name: string;
  key: string;
  destination: string;
  stockUnit: string;
  // Unité telle qu'écrite dans le fichier (accents conservés), pour l'affichage.
  stockUnitLabel: string;
}

// Lignes de l'import inventaire utiles au rapprochement : libellé, clé nettoyée,
// « Destination de Stock » et « Unité de stock » (vides si la colonne manque).
export const readImportRows = (csvData: string | undefined): ImportRow[] => {
  if (!csvData) return [];

  const rows = parseCSV(csvData);
  if (rows.length < 2) return [];

  const layout = resolveInventoryLayout(rows);
  const nameIdx = layout.indexes.productName;
  if (nameIdx === -1) return [];
  const destinationIdx = layout.indexes.destination;
  const stockUnitIdx = layout.indexes.stockUnit;

  return rows.slice(layout.headerRowIndex + 1).flatMap((row) => {
    const name = String(row[nameIdx] || '').trim();
    const key = cleanImportName(name);
    if (!key) return [];
    return [{
      name,
      key,
      destination: destinationIdx >= 0 ? cleanImportName(String(row[destinationIdx] || '')) : '',
      stockUnit: stockUnitIdx >= 0 ? cleanImportName(String(row[stockUnitIdx] || '')) : '',
      stockUnitLabel: stockUnitIdx >= 0 ? String(row[stockUnitIdx] || '').trim() : '',
    }];
  });
};

// Vrai si un alias du produit désigne au moins une ligne de l'import.
export const hasAliasInImport = (csvData: string | undefined, searchName: string): boolean => {
  const aliasKeys = getAliasKeys(searchName);
  if (aliasKeys.size === 0) return false;
  return readImportRows(csvData).some((row) => aliasKeys.has(row.key));
};

const PERIOD_FROM_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.periodFrom;
const PERIOD_TO_COLUMN_CANDIDATES = INVENTORY_COLUMN_KEYWORDS.periodTo;
const PERIOD_DATE_PATTERN = /^(\d{2}\/\d{2}\/\d{4})/;

// Lit les colonnes "Période du"/"Période au" du fichier importé (répétées sur
// chaque ligne) pour connaître le mois réel couvert par l'inventaire/la
// production, indépendamment de la date à laquelle l'utilisateur importe le
// fichier. Ne doit jamais faire planter l'import : renvoie null si la colonne
// ou la donnée est absente, un fichier sans cette colonne reste importable.
export const extractPeriodFromCsv = (csvData: string): { from: string; to: string } | null => {
  if (!csvData) return null;

  const rows = parseCSV(csvData);
  if (rows.length < 2) return null;

  const headerRow = findInventoryHeaderRowIndex(rows);
  const header = (rows[headerRow] ?? []).map((h) => h.trim());
  const fromIdx = findHeaderIndex(header, PERIOD_FROM_COLUMN_CANDIDATES);
  const toIdx = findHeaderIndex(header, PERIOD_TO_COLUMN_CANDIDATES);
  if (fromIdx === -1 || toIdx === -1) return null;

  const dataRow = rows[headerRow + 1];
  if (!dataRow) return null;
  const fromMatch = String(dataRow[fromIdx] || '').trim().match(PERIOD_DATE_PATTERN);
  const toMatch = String(dataRow[toIdx] || '').trim().match(PERIOD_DATE_PATTERN);
  if (!fromMatch || !toMatch) return null;

  return { from: fromMatch[1], to: toMatch[1] };
};

// Repli quand le fichier n'a pas de colonne "Période du"/"Période au" dans
// son contenu (ex: export Production) mais encode la période dans son nom,
// au format AAAA-MM-JJ_AAAA-MM-JJ (ex: "..._2026-01-01_2026-01-31.csv").
export const extractPeriodFromFilename = (fileName: string): { from: string; to: string } | null => {
  const match = fileName.match(/(\d{4})-(\d{2})-(\d{2})_(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const [, y1, m1, d1, y2, m2, d2] = match;
  return { from: `${d1}/${m1}/${y1}`, to: `${d2}/${m2}/${y2}` };
};

export const buildImportedValueLookup = (
  csvData: string | undefined,
  valueColumnCandidates: string[] = DEFAULT_VALUE_COLUMN_CANDIDATES,
  nameColumnCandidates: string[] = PRODUCT_NAME_COLUMN_CANDIDATES
): Map<string, number> => {
  const lookup = new Map<string, number>();
  if (!csvData) return lookup;

  const rows = parseCSV(csvData);
  if (rows.length < 2) return lookup;

  const isInventory = valueColumnCandidates === DEFAULT_VALUE_COLUMN_CANDIDATES
    && nameColumnCandidates === PRODUCT_NAME_COLUMN_CANDIDATES;
  const headerRow = isInventory ? findInventoryHeaderRowIndex(rows) : 0;
  const header = (rows[headerRow] ?? []).map((h) => h.trim());
  const valueIdx = isInventory
    ? findInventoryColumn(header, 'consumptionValue')
    : findHeaderIndex(header, valueColumnCandidates);
  const nameIdx = isInventory
    ? findInventoryColumn(header, 'productName')
    : findHeaderIndex(header, nameColumnCandidates);
  if (valueIdx === -1) return lookup;

  rows.slice(headerRow + 1).forEach((row) => {
    const value = parseNumber(row[valueIdx]);
    const nameCells = nameIdx >= 0 ? [row[nameIdx]] : row;

    nameCells.forEach((cell) => {
      const normalized = normalizeText(String(cell || ''));
      if (normalized) lookup.set(normalized, (lookup.get(normalized) || 0) + value);
    });
  });

  lookup.forEach((value, key) => {
    lookup.set(key, roundImportedValue(value));
  });

  return lookup;
};

// Contrôle d'un import inventaire pour l'interface : colonnes indispensables introuvables,
// intitulés lus et premières lignes, afin de faire désigner la colonne à l'utilisateur.
export interface InventoryCsvInspection {
  layout: InventoryLayout;
  sampleRows: string[][];
}

export const inspectInventoryCsv = (csvData: string | undefined): InventoryCsvInspection | null => {
  if (!csvData) return null;
  const rows = parseCSV(csvData);
  if (rows.length === 0) return null;
  const layout = resolveInventoryLayout(rows);
  return { layout, sampleRows: rows.slice(layout.headerRowIndex + 1, layout.headerRowIndex + 4) };
};

export const extractAllNamesFromCsvs = (
  detailedInventory: Record<string, string>
): Set<string> => {
  const allNames = new Set<string>();

  Object.values(detailedInventory).forEach(csv => {
    if (!csv) return;

    const rows = parseCSV(csv);
    const headerRow = findInventoryHeaderRowIndex(rows);
    const header = rows[headerRow]?.map((h) => h.trim()) ?? [];
    const nameIdx = findInventoryColumn(header, 'productName');

    rows.slice(headerRow + 1).forEach(row => {
      const cells = nameIdx >= 0 ? [row[nameIdx]] : row;
      cells.forEach(cell => {
        const val = String(cell || '').trim();
        if (val.length > 3 && isNaN(Number(val))) {
          allNames.add(val);
        }
      });
    });
  });

  return allNames;
};

export const readFileAsCSV = (file: File): Promise<string> => {
  if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
    return readSpreadsheetAsCsv(file);
  }

  return new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      download: false,
      worker: true,
      skipEmptyLines: true,
      complete: (results) => {
        const cleanCSV = Papa.unparse((results.data as unknown as string[][]) ?? []);
        resolve(cleanCSV);
      },
      error: () => reject(new Error('Impossible de lire ce fichier CSV. Vérifie qu’il n’est pas corrompu.')),
    });
  });
};
