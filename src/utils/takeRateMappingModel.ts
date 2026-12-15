import { normalizeTakeRateKey } from './takeRateResultsModel';

export type TakeRateMappingStatus = 'ok' | 'review';

type TakeRateLinkSourceRow = {
  label: string;
  family: string;
  linkedImports: string[];
};

type TakeRateImportCandidate = {
  label: string;
};

const GENERIC_MATCH_TOKENS = new Set([
  'le', 'la', 'les', 'de', 'des', 'du', 'a', 'au', 'aux', 'avec', 'sans', 'menu', 'formule',
]);

// ── Règles génériques de rapprochement ────────────────────────────────────────
// 1. Un mot court (4 lettres ou moins) ne se relie jamais à un morceau d'un autre nom.
// 2. Deux contenances différentes (33 cl / 50 cl / 1 L) ne se relient jamais automatiquement.
// 3. Une version sans alcool (0.0°, sans alcool, virgin) ne se relie jamais à la version avec alcool.
// 4. Une même vente ne peut compter que pour un produit (signalé à l'écran si ce n'est pas le cas).
const SHORT_NAME_MAX_LENGTH = 4;

// Contenance canonique : v = volume en ml, w = poids en g (« 33 cl », « 33cl », « 1L » et « 1lL » s'écrivent pareil).
const CAPACITY_PATTERN = '(\\d+(?:[.,]\\d+)?)\\s*(cl|ml|l{1,2}|kg|gr?)(?![a-zà-ÿ])';
const capacityKey = (amountText: string, unit: string): string | null => {
  const amount = Number(amountText.replace(',', '.'));
  if (!Number.isFinite(amount)) return null;
  if (unit === 'cl') return `v${Math.round(amount * 10)}`;
  if (unit === 'ml') return `v${Math.round(amount)}`;
  if (unit.startsWith('l')) return `v${Math.round(amount * 1000)}`;
  if (unit === 'kg') return `w${Math.round(amount * 1000)}`;
  return `w${Math.round(amount)}`;
};
const withCanonicalCapacities = (label: string): string =>
  String(label ?? '').toLowerCase().replace(new RegExp(CAPACITY_PATTERN, 'g'), (match, amount: string, unit: string) => {
    const key = capacityKey(amount, unit);
    return key ? ` ${key} ` : match;
  });

const isCapacityToken = (token: string): boolean => /^[vw]\d+$/.test(token);

const strongTokens = (value: string): string[] => {
  const tokens = normalizeTakeRateKey(withCanonicalCapacities(value)).split(' ').filter(Boolean);
  const strong = tokens.filter(token => !GENERIC_MATCH_TOKENS.has(token));
  return strong.length > 0 ? strong : tokens;
};

// Contenances d'un libellé, ramenées à une unité commune (ml pour les volumes, g pour les poids).
export const extractTakeRateCapacities = (label: string): string[] => {
  const found = new Set<string>();
  for (const match of String(label ?? '').toLowerCase().matchAll(new RegExp(CAPACITY_PATTERN, 'g'))) {
    const key = capacityKey(match[1], match[2]);
    if (key) found.add(key);
  }
  return Array.from(found);
};

// Marqueurs d'une boisson sans alcool : « 0.0° », « 00 », « sans alcool », « virgin ».
export const hasTakeRateNonAlcoholMarker = (label: string): boolean => {
  const text = normalizeTakeRateKey(label);
  return /(^| )sans alcool( |$)/.test(text)
    || /(^| )virgin( |$)/.test(text)
    || /(^| )0 0( |$)/.test(text)
    || /(^| )00( |$)/.test(text);
};

const coreLength = (label: string): number =>
  strongTokens(label).filter(token => !isCapacityToken(token)).join('').length;

export type TakeRateLinkIssueKind = 'short-name' | 'capacity' | 'non-alcohol' | 'duplicate';

export type TakeRateLinkIssue = { importLabel: string; kind: TakeRateLinkIssueKind };

export const TAKE_RATE_LINK_ISSUE_LABELS: Record<TakeRateLinkIssueKind, string> = {
  'short-name': 'Nom court relié à un nom plus long',
  capacity: 'Contenances différentes',
  'non-alcohol': 'Version sans alcool et version avec alcool mélangées',
  duplicate: 'Même vente reliée à plusieurs produits',
};

// Incohérence (hors doublon) entre un produit et un libellé importé, ou null si la liaison est cohérente.
export const getTakeRateLabelConflict = (
  productLabel: string,
  importLabel: string,
): Exclude<TakeRateLinkIssueKind, 'duplicate'> | null => {
  const product = normalizeTakeRateKey(productLabel);
  const imported = normalizeTakeRateKey(importLabel);
  if (!product || !imported || product === imported) return null;

  const productCapacities = extractTakeRateCapacities(productLabel);
  const importCapacities = extractTakeRateCapacities(importLabel);
  if (productCapacities.length > 0 && importCapacities.length > 0
    && !productCapacities.some(capacity => importCapacities.includes(capacity))) {
    return 'capacity';
  }
  if (hasTakeRateNonAlcoholMarker(productLabel) !== hasTakeRateNonAlcoholMarker(importLabel)) return 'non-alcohol';
  // Mot court retrouvé comme simple morceau d'un autre nom (« Thé » dans « Sex on the beach »).
  if (coreLength(productLabel) <= SHORT_NAME_MAX_LENGTH) {
    const importTokens = strongTokens(importLabel);
    if (strongTokens(productLabel).every(token => importTokens.includes(token))) return 'short-name';
  }
  return null;
};

export const scoreTakeRateImportMatch = (productLabel: string, importLabel: string): number => {
  const product = normalizeTakeRateKey(productLabel);
  const imported = normalizeTakeRateKey(importLabel);
  if (!product || !imported) return -1;
  if (product === imported) return 1000;
  if (getTakeRateLabelConflict(productLabel, importLabel) !== null) return -1;

  const productTokens = strongTokens(productLabel);
  const importTokens = strongTokens(importLabel);
  const intersection = productTokens.filter(token => importTokens.includes(token));
  if (intersection.length === 0) return -1;
  if (!productTokens.every(token => importTokens.includes(token))) return -1;

  const coverage = intersection.length / Math.max(productTokens.length, 1);
  const substringBonus = ` ${imported} `.includes(` ${product} `) ? 70 : 0;
  return coverage * 160
    + intersection.length * 25
    + substringBonus
    - Math.max(importTokens.length - productTokens.length, 0) * 12;
};

export const applyAutomaticTakeRateLinks = <Row extends TakeRateLinkSourceRow>(
  rows: Row[],
  imports: TakeRateImportCandidate[],
  minimumScore = 155,
): { rows: Row[]; changed: boolean } => {
  // Une vente déjà reliée (à n'importe quel produit) n'est plus proposée : elle ne peut compter qu'une fois.
  const usedImports = new Set<string>();
  rows.forEach(row => row.linkedImports.forEach(label => usedImports.add(normalizeTakeRateKey(label))));

  const candidates: Array<{ rowIndex: number; label: string; score: number }> = [];
  rows.forEach((row, rowIndex) => {
    if (row.linkedImports.length > 0 || !row.label.trim()) return;
    imports.forEach(item => {
      if (usedImports.has(normalizeTakeRateKey(item.label))) return;
      const score = scoreTakeRateImportMatch(row.label, item.label);
      if (score >= minimumScore) candidates.push({ rowIndex, label: item.label, score });
    });
  });

  // Meilleures correspondances d'abord ; un produit et une vente ne sont attribués qu'une fois.
  candidates.sort((left, right) => right.score - left.score || left.rowIndex - right.rowIndex);
  const assigned = new Map<number, string>();
  candidates.forEach(candidate => {
    const key = normalizeTakeRateKey(candidate.label);
    if (assigned.has(candidate.rowIndex) || usedImports.has(key)) return;
    assigned.set(candidate.rowIndex, candidate.label);
    usedImports.add(key);
  });

  if (assigned.size === 0) return { rows, changed: false };
  return {
    rows: rows.map((row, index) => (assigned.has(index) ? { ...row, linkedImports: [assigned.get(index) as string] } : row)),
    changed: true,
  };
};

export const getTakeRateLinkedSales = (
  row: Pick<TakeRateLinkSourceRow, 'linkedImports'>,
  salesByImport: Record<string, number>,
): number => row.linkedImports.reduce(
  (sum, label) => sum + (salesByImport[normalizeTakeRateKey(label)] ?? 0),
  0,
);

export type TakeRateDuplicateLink = { importLabel: string; products: string[] };

// Ventes reliées à plusieurs produits (comptées plusieurs fois) : libellé importé et produits concernés.
export const findDuplicateTakeRateLinks = (
  rows: Array<Pick<TakeRateLinkSourceRow, 'label' | 'linkedImports'>>,
): TakeRateDuplicateLink[] => {
  const byImport = new Map<string, TakeRateDuplicateLink>();
  rows.forEach(row => {
    new Set(row.linkedImports.map(normalizeTakeRateKey)).forEach(key => {
      if (!key) return;
      const label = row.linkedImports.find(item => normalizeTakeRateKey(item) === key) ?? key;
      const entry = byImport.get(key) ?? { importLabel: label, products: [] };
      if (!entry.products.includes(row.label)) entry.products.push(row.label);
      byImport.set(key, entry);
    });
  });
  return Array.from(byImport.values()).filter(entry => entry.products.length > 1);
};

export const describeDuplicateTakeRateLink = (entry: TakeRateDuplicateLink): string =>
  `« ${entry.importLabel} » est reliée à ${entry.products.map(product => `« ${product} »`).join(' et ')}`;

// Liaisons enregistrées douteuses (jamais modifiées automatiquement) : à vérifier par l'utilisateur.
export const getTakeRateLinkIssues = (
  row: Pick<TakeRateLinkSourceRow, 'label' | 'linkedImports'>,
  duplicateKeys: ReadonlySet<string> = new Set(),
): TakeRateLinkIssue[] => {
  const issues: TakeRateLinkIssue[] = [];
  row.linkedImports.forEach(importLabel => {
    const conflict = getTakeRateLabelConflict(row.label, importLabel);
    if (conflict) issues.push({ importLabel, kind: conflict });
    if (duplicateKeys.has(normalizeTakeRateKey(importLabel))) issues.push({ importLabel, kind: 'duplicate' });
  });
  return issues;
};

export const getTakeRateDuplicateKeys = (
  rows: Array<Pick<TakeRateLinkSourceRow, 'label' | 'linkedImports'>>,
): Set<string> => new Set(findDuplicateTakeRateLinks(rows).map(entry => normalizeTakeRateKey(entry.importLabel)));

export const getTakeRateMappingStatus = (
  row: TakeRateLinkSourceRow,
  salesByImport: Record<string, number>,
  duplicateKeys: ReadonlySet<string> = new Set(),
): TakeRateMappingStatus => {
  if (!row.label.trim() || !row.family.trim()) return 'review';
  if (row.linkedImports.length === 0) return 'review';
  if (getTakeRateLinkedSales(row, salesByImport) <= 0) return 'review';
  if (getTakeRateLinkIssues(row, duplicateKeys).length > 0) return 'review';
  return 'ok';
};
