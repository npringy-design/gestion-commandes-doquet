// =============================================================
// utils/inventoryColumns.ts
// Détection des colonnes de l'import inventaire (Calcul vente ratio) par mots-clés
// (src/config/columnKeywords.ts), jamais par position fixe : la ligne d'en-tête est
// cherchée dans les premières lignes, et un choix de colonne confirmé par
// l'utilisateur (mémorisé par site) sert uniquement quand les mots-clés échouent.
// =============================================================

import { INVENTORY_COLUMN_KEYWORDS } from '../config/columnKeywords';

export type InventoryColumnRole = 'productName' | 'consumptionValue' | 'destination' | 'stockUnit';

export const INVENTORY_COLUMN_ROLES: InventoryColumnRole[] = [
  'productName',
  'consumptionValue',
  'destination',
  'stockUnit',
];

// Sans ces deux colonnes, aucune vente ne peut être lue : jamais de lecture à zéro silencieuse.
export const REQUIRED_INVENTORY_ROLES: InventoryColumnRole[] = ['productName', 'consumptionValue'];

export const INVENTORY_ROLE_LABELS: Record<InventoryColumnRole, string> = {
  productName: 'Nom du produit',
  consumptionValue: 'Conso théorique (ventes)',
  destination: 'Destination de stock',
  stockUnit: 'Unité de stock',
};

// Intitulé normalisé de la colonne choisie, par rôle.
export type InventoryColumnChoices = Partial<Record<InventoryColumnRole, string>>;

export const INVENTORY_HEADER_SCAN_ROWS = 20;

const KEYWORDS_BY_ROLE: Record<InventoryColumnRole, string[]> = {
  productName: INVENTORY_COLUMN_KEYWORDS.productName,
  consumptionValue: INVENTORY_COLUMN_KEYWORDS.consumptionValue,
  destination: INVENTORY_COLUMN_KEYWORDS.destination,
  stockUnit: INVENTORY_COLUMN_KEYWORDS.stockUnit,
};

export const normalizeColumnText = (value: string): string =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Égalité exacte d'abord, puis intitulé contenant un mot-clé.
export const findColumnIndex = (header: string[], candidates: string[]): number => {
  const normalizedCandidates = candidates.map(normalizeColumnText);
  const normalizedHeader = header.map(normalizeColumnText);
  const exactIndex = normalizedHeader.findIndex((cell) => normalizedCandidates.includes(cell));
  if (exactIndex !== -1) return exactIndex;

  return normalizedHeader.findIndex((cell) => (
    cell !== '' && normalizedCandidates.some((candidate) => cell.includes(candidate))
  ));
};

// Choix confirmés par l'utilisateur pour le site actif. Mis à jour par useAppState.
let activeChoices: InventoryColumnChoices = {};
export const setActiveInventoryColumnChoices = (choices: InventoryColumnChoices): void => {
  activeChoices = choices;
};
export const getActiveInventoryColumnChoices = (): InventoryColumnChoices => activeChoices;

export const findInventoryColumn = (
  header: string[],
  role: InventoryColumnRole,
  choices: InventoryColumnChoices = activeChoices,
): number => {
  const byKeyword = findColumnIndex(header, KEYWORDS_BY_ROLE[role]);
  if (byKeyword !== -1) return byKeyword;

  const chosen = choices[role];
  if (!chosen) return -1;
  return header.map(normalizeColumnText).findIndex((cell) => cell !== '' && cell === chosen);
};

const countRequiredRoles = (row: string[], choices: InventoryColumnChoices): number =>
  REQUIRED_INVENTORY_ROLES.filter((role) => findInventoryColumn(row, role, choices) !== -1).length;

// Première ligne reconnaissant les deux colonnes indispensables parmi les premières lignes ;
// à défaut, la ligne qui en reconnaît une ; sinon la première ligne (comportement historique).
export const findInventoryHeaderRowIndex = (
  rows: string[][],
  choices: InventoryColumnChoices = activeChoices,
): number => {
  const scanned = rows.slice(0, INVENTORY_HEADER_SCAN_ROWS);
  const counts = scanned.map((row) => countRequiredRoles(row, choices));
  const full = counts.findIndex((count) => count === REQUIRED_INVENTORY_ROLES.length);
  if (full !== -1) return full;
  const partial = counts.findIndex((count) => count > 0);
  return partial !== -1 ? partial : 0;
};

export interface InventoryLayout {
  headerRowIndex: number;
  header: string[];
  indexes: Record<InventoryColumnRole, number>;
  // Colonnes indispensables introuvables : l'utilisateur doit les désigner.
  missing: InventoryColumnRole[];
}

export const resolveInventoryLayout = (
  rows: string[][],
  choices: InventoryColumnChoices = activeChoices,
): InventoryLayout => {
  const headerRowIndex = findInventoryHeaderRowIndex(rows, choices);
  const header = (rows[headerRowIndex] ?? []).map((cell) => String(cell ?? '').trim());
  const indexes = Object.fromEntries(
    INVENTORY_COLUMN_ROLES.map((role) => [role, findInventoryColumn(header, role, choices)]),
  ) as Record<InventoryColumnRole, number>;
  const missing = REQUIRED_INVENTORY_ROLES.filter((role) => indexes[role] === -1);
  return { headerRowIndex, header, indexes, missing };
};
