import { normalizeTakeRateKey, parseTakeRateNumber } from './takeRateResultsModel';

export type TakeRateMappingStatus = 'ok' | 'review';

type TakeRateLinkSourceRow = {
  label: string;
  family: string;
  linkedImports: string[];
};

type TakeRatePlanRow = TakeRateLinkSourceRow & {
  id: string;
  // Prix de vente TTC du classeur de marge (sert de contrôle avec le prix HT de la caisse).
  sellPriceHt?: unknown;
};

export type TakeRateImportCandidate = {
  label: string;
  // Prix de caisse HT (PRIX_PLU > 0) du libellé importé.
  prices?: number[];
};

const GENERIC_MATCH_TOKENS = new Set([
  'le', 'la', 'les', 'de', 'des', 'du', 'a', 'au', 'aux', 'avec', 'sans', 'menu', 'formule',
]);

// ── Règles génériques de rapprochement ────────────────────────────────────────
// 1. Un mot court (4 lettres ou moins) ne se relie jamais à un morceau d'un autre nom.
// 2. Deux contenances différentes (33 cl / 50 cl / 1 L) ne se relient jamais automatiquement.
// 3. Une version sans alcool (0.0°, sans alcool, virgin) ne se relie jamais à la version avec alcool.
// 4. Une même vente ne peut compter que pour un produit (signalé à l'écran si ce n'est pas le cas).
// 5. Les lettres accentuées peuvent manquer dans la caisse (« Crme Brule », « Biere » écrit « Bire »), et un libellé de
//    caisse peut être coupé à 24 caractères : la comparaison en tient compte.
// 6. Vins : « Verre X » = 15 cl, « Bouteille X » = 75 cl ; « 25cl X » / « 50cl X » portent leur contenance.
// 7. Liaison automatique seulement si la correspondance est unique et sûre (prix de caisse cohérent) ;
//    sinon une proposition à confirmer. Aucune liaison existante n'est modifiée.
const SHORT_NAME_MAX_LENGTH = 4;
const CASH_LABEL_CUT_LENGTH = 24;
const WINE_GLASS_ML = 150;
const WINE_BOTTLE_ML = 750;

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
// « 0.0° » et « 00 » désignent la même version sans alcool.
const NON_ALCOHOL_DEGREE_PATTERN = /(?<![\d.,])0[.,]0(?!\d)\s*°?/g;
const withCanonicalCapacities = (label: string): string =>
  String(label ?? '').toLowerCase()
    .replace(NON_ALCOHOL_DEGREE_PATTERN, ' 00 ')
    .replace(new RegExp(CAPACITY_PATTERN, 'g'), (match, amount: string, unit: string) => {
      const key = capacityKey(amount, unit);
      return key ? ` ${key} ` : match;
    });

const isCapacityToken = (token: string): boolean => /^[vw]\d+$/.test(token);

// ── Jetons ────────────────────────────────────────────────────────────────────
// `optional[i]` vaut vrai quand la lettre i portait un accent : la caisse peut l'avoir perdue.
type MatchToken = { text: string; optional: boolean[] };

const tokenize = (value: string): MatchToken[] => {
  const tokens: MatchToken[] = [];
  let current: MatchToken | null = null;
  for (const char of value.toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae')) {
    const decomposed = char.normalize('NFD');
    const base = decomposed.replace(/[\u0300-\u036f]/g, '');
    if (/^[a-z0-9]$/.test(base)) {
      if (!current) {
        current = { text: '', optional: [] };
        tokens.push(current);
      }
      current.text += base;
      current.optional.push(decomposed.length !== base.length);
    } else {
      current = null;
    }
  }
  return tokens;
};

const isWineFamily = (family: string | undefined): boolean => /(^| )vins?( |$)/.test(normalizeTakeRateKey(family ?? ''));

type PreparedLabel = {
  tokens: MatchToken[];
  words: MatchToken[];
  capacities: string[];
  key: string;
  length: number;
};

const preparedCache = new Map<string, PreparedLabel>();

// Vins : « Verre X » = 15 cl et « Bouteille X » = 75 cl quand aucune contenance n'est écrite.
const prepareLabel = (label: string, wine: boolean): PreparedLabel => {
  const cacheKey = `${wine ? 'w' : 'n'}|${label}`;
  const cached = preparedCache.get(cacheKey);
  if (cached) return cached;

  let tokens = tokenize(withCanonicalCapacities(label)).filter(token => !GENERIC_MATCH_TOKENS.has(token.text));
  if (tokens.length === 0) tokens = tokenize(withCanonicalCapacities(label));
  const capacities = new Set(tokens.filter(token => isCapacityToken(token.text)).map(token => token.text));

  if (wine && capacities.size === 0) {
    const glass = tokens.some(token => token.text === 'verre');
    const bottle = tokens.some(token => token.text === 'bouteille');
    if (glass !== bottle) {
      const implicit = `v${glass ? WINE_GLASS_ML : WINE_BOTTLE_ML}`;
      tokens = [...tokens.filter(token => token.text !== 'verre' && token.text !== 'bouteille'), { text: implicit, optional: [false] }];
      capacities.add(implicit);
    }
  }

  const prepared: PreparedLabel = {
    tokens,
    words: tokens.filter(token => !isCapacityToken(token.text)),
    capacities: Array.from(capacities),
    key: normalizeTakeRateKey(label),
    length: String(label ?? '').trim().length,
  };
  if (preparedCache.size > 5000) preparedCache.clear();
  preparedCache.set(cacheKey, prepared);
  return prepared;
};

// `source` peut perdre ses lettres accentuées ; `target` est le libellé tel que la caisse l'écrit.
const matchesWithoutAccents = (source: MatchToken, target: string, prefixOnly: boolean): boolean => {
  const go = (sourceIndex: number, targetIndex: number): boolean => {
    if (targetIndex === target.length) {
      if (prefixOnly) return true;
      for (let index = sourceIndex; index < source.text.length; index += 1) {
        if (!source.optional[index]) return false;
      }
      return true;
    }
    if (sourceIndex === source.text.length) return false;
    if (source.text[sourceIndex] === target[targetIndex] && go(sourceIndex + 1, targetIndex + 1)) return true;
    return source.optional[sourceIndex] ? go(sourceIndex + 1, targetIndex) : false;
  };
  return go(0, 0);
};

const stemMatches = (left: string, right: string): boolean => {
  const [short, long] = left.length <= right.length ? [left, right] : [right, left];
  return short.length >= 4 && long.startsWith(short) && long.length - short.length <= 2;
};

const tokenMatches = (product: MatchToken, imported: MatchToken, importTruncated: boolean): boolean => {
  if (product.text === imported.text) return true;
  if (isCapacityToken(product.text) || isCapacityToken(imported.text)) return false;
  if (stemMatches(product.text, imported.text)) return true;
  if (matchesWithoutAccents(product, imported.text, false)) return true;
  if (matchesWithoutAccents(imported, product.text, false)) return true;
  return importTruncated && imported.text.length >= 3 && matchesWithoutAccents(product, imported.text, true);
};

const containsAll = (needles: MatchToken[], haystack: MatchToken[], haystackTruncated: boolean): boolean =>
  needles.every(needle => haystack.some((item, index) =>
    tokenMatches(needle, item, haystackTruncated && index === haystack.length - 1)));

// Contenances d'un libellé, ramenées à une unité commune (ml pour les volumes, g pour les poids).
export const extractTakeRateCapacities = (label: string, family?: string): string[] =>
  prepareLabel(label, isWineFamily(family)).capacities;

// Marqueurs d'une boisson sans alcool : « 0.0° », « 00 », « sans alcool », « virgin ».
export const hasTakeRateNonAlcoholMarker = (label: string): boolean => {
  const text = normalizeTakeRateKey(label);
  return /(^| )sans alcool( |$)/.test(text)
    || /(^| )virgin( |$)/.test(text)
    || /(^| )0 0( |$)/.test(text)
    || /(^| )00( |$)/.test(text);
};

// Version enfant : « kids », « kid », « enfant(s) ».
export const hasTakeRateKidMarker = (label: string): boolean =>
  /(^| )(kids?|enfants?)( |$)/.test(normalizeTakeRateKey(label));

export type TakeRateLinkIssueKind = 'short-name' | 'capacity' | 'non-alcohol' | 'kids' | 'duplicate';

export type TakeRateLinkIssue = { importLabel: string; kind: TakeRateLinkIssueKind };

export const TAKE_RATE_LINK_ISSUE_LABELS: Record<TakeRateLinkIssueKind, string> = {
  'short-name': 'Nom court relié à un nom plus long',
  capacity: 'Contenances différentes',
  'non-alcohol': 'Version sans alcool et version avec alcool mélangées',
  kids: 'Version enfant et version adulte mélangées',
  duplicate: 'Même vente reliée à plusieurs produits',
};

const isImportTruncated = (imported: PreparedLabel): boolean => imported.length >= CASH_LABEL_CUT_LENGTH - 2;

// Incohérence (hors doublon) entre un produit et un libellé importé, ou null si la liaison est cohérente.
export const getTakeRateLabelConflict = (
  productLabel: string,
  importLabel: string,
  family?: string,
  skip?: TakeRateLinkIssueKind,
): Exclude<TakeRateLinkIssueKind, 'duplicate'> | null => {
  const wine = isWineFamily(family);
  const product = prepareLabel(productLabel, wine);
  const imported = prepareLabel(importLabel, wine);
  if (!product.key || !imported.key || product.key === imported.key) return null;

  if (product.capacities.length > 0 && imported.capacities.length > 0
    && !product.capacities.some(capacity => imported.capacities.includes(capacity))) {
    return 'capacity';
  }
  if (hasTakeRateNonAlcoholMarker(productLabel) !== hasTakeRateNonAlcoholMarker(importLabel)) return 'non-alcohol';
  // Un produit sans mention enfant ne se relie jamais à une vente enfant, et inversement.
  if (hasTakeRateKidMarker(productLabel) !== hasTakeRateKidMarker(importLabel)) return 'kids';
  // Mot court retrouvé comme simple morceau d'un autre nom (« Thé » dans « Sex on the beach »).
  const coreLength = product.words.reduce((sum, token) => sum + token.text.length, 0);
  if (skip !== 'short-name'
    && coreLength <= SHORT_NAME_MAX_LENGTH
    && imported.words.length > product.words.length
    && containsAll(product.words, imported.words, isImportTruncated(imported))) {
    return 'short-name';
  }
  return null;
};

export type TakeRateMatchKind = 'exact' | 'contains' | 'shortened';

// Évalue un couple produit / libellé de caisse : score (-1 si incompatible) et nature de la correspondance.
export const evaluateTakeRateImportMatch = (
  productLabel: string,
  importLabel: string,
  family?: string,
  skip?: TakeRateLinkIssueKind,
): { score: number; kind: TakeRateMatchKind | null } => {
  const wine = isWineFamily(family);
  const product = prepareLabel(productLabel, wine);
  const imported = prepareLabel(importLabel, wine);
  if (!product.key || !imported.key) return { score: -1, kind: null };
  if (product.key === imported.key) return { score: 1000, kind: 'exact' };
  if (getTakeRateLabelConflict(productLabel, importLabel, family, skip) !== null) return { score: -1, kind: null };

  const truncated = isImportTruncated(imported);
  const productTokens = product.tokens;
  if (productTokens.length > 0 && containsAll(productTokens, imported.tokens, truncated)) {
    const importWordsCount = imported.tokens.length;
    const contiguous = ` ${imported.tokens.map(token => token.text).join(' ')} `
      .includes(` ${productTokens.map(token => token.text).join(' ')} `);
    return {
      score: 160 + productTokens.length * 25 + (contiguous ? 70 : 0)
        - Math.max(importWordsCount - productTokens.length, 0) * 12,
      kind: 'contains',
    };
  }

  // Libellé de caisse plus court que le produit (« Verre X », « 25cl X », « Marque 25cl ») : toutes ses
  // mots se retrouvent dans le produit, avec la même contenance des deux côtés.
  const importWords = imported.words;
  if (importWords.length > 0
    && importWords.reduce((sum, token) => sum + token.text.length, 0) >= 4
    && product.capacities.length > 0
    && imported.capacities.some(capacity => product.capacities.includes(capacity))
    && containsAll(importWords, product.words, false)) {
    return { score: 156 + Math.min(importWords.length, 5) * 4, kind: 'shortened' };
  }
  return { score: -1, kind: null };
};

export const scoreTakeRateImportMatch = (productLabel: string, importLabel: string, family?: string): number =>
  evaluateTakeRateImportMatch(productLabel, importLabel, family).score;

// ── Contrôle par le prix de caisse ────────────────────────────────────────────
// Le classeur de marge est en TTC, la caisse en HT : le rapport doit valoir environ 1,10 (TVA 10 %) ou 1,20 (TVA 20 %),
// à 5 % près (les prix de carte et de caisse peuvent différer un peu). Un prix incohérent n'interdit rien :
// la liaison est seulement proposée à confirmer au lieu d'être automatique.
export type TakeRatePriceCheck = 'match' | 'mismatch' | 'unknown';

export const checkTakeRatePrice = (priceTtc: unknown, cashPricesHt: number[] | undefined): TakeRatePriceCheck => {
  const ttc = parseTakeRateNumber(priceTtc);
  const prices = (cashPricesHt ?? []).filter(price => price > 0);
  if (ttc <= 0 || prices.length === 0) return 'unknown';
  return prices.some(price => {
    const ratio = ttc / price;
    return (ratio >= 1.045 && ratio <= 1.155) || (ratio >= 1.14 && ratio <= 1.26);
  }) ? 'match' : 'mismatch';
};

export type TakeRateLinkCandidate = { label: string; score: number; kind: TakeRateMatchKind; priceCheck: TakeRatePriceCheck };

export type TakeRateAutoLink = { rowId: string; importLabel: string; score: number; kind: TakeRateMatchKind; priceCheck: TakeRatePriceCheck };

export type TakeRateLinkProposal = {
  rowId: string;
  rowLabel: string;
  family: string;
  candidates: TakeRateLinkCandidate[];
  reason: 'several' | 'shared' | 'price';
};

export type TakeRateLinkPlan = { auto: TakeRateAutoLink[]; proposals: TakeRateLinkProposal[] };

const MAX_PROPOSED_CANDIDATES = 5;

// Plan de rapprochement des lignes sans liaison : liaisons automatiques (correspondance unique et sûre) et
// propositions à confirmer. Les liaisons déjà enregistrées ne sont jamais touchées, et une vente déjà reliée
// n'est plus proposée à un autre produit.
export const planTakeRateLinks = (
  rows: TakeRatePlanRow[],
  imports: TakeRateImportCandidate[],
  minimumScore = 155,
): TakeRateLinkPlan => {
  const used = new Set<string>();
  rows.forEach(row => row.linkedImports.forEach(label => used.add(normalizeTakeRateKey(label))));
  const available = imports.filter(item => !used.has(normalizeTakeRateKey(item.label)));

  type Scored = TakeRateLinkCandidate & { rowId: string };
  const byRow = new Map<string, Scored[]>();
  const claimers = new Map<string, Set<string>>();
  rows.forEach(row => {
    if (row.linkedImports.length > 0 || !row.label.trim()) return;
    const found: Scored[] = [];
    available.forEach(item => {
      const { score, kind } = evaluateTakeRateImportMatch(row.label, item.label, row.family);
      if (score < minimumScore || !kind) return;
      found.push({ rowId: row.id, label: item.label, score, kind, priceCheck: checkTakeRatePrice(row.sellPriceHt, item.prices) });
    });
    if (found.length === 0) return;
    found.sort((left, right) => right.score - left.score || left.label.localeCompare(right.label, 'fr'));
    byRow.set(row.id, found);
    found.forEach(candidate => {
      const key = normalizeTakeRateKey(candidate.label);
      const set = claimers.get(key) ?? new Set<string>();
      set.add(row.id);
      claimers.set(key, set);
    });
  });

  const auto: TakeRateAutoLink[] = [];
  const autoImports = new Set<string>();
  const autoRows = new Set<string>();
  const exactClaimers = new Map<string, number>();
  byRow.forEach(found => found.forEach(candidate => {
    if (candidate.kind !== 'exact') return;
    const key = normalizeTakeRateKey(candidate.label);
    exactClaimers.set(key, (exactClaimers.get(key) ?? 0) + 1);
  }));

  rows.forEach(row => {
    const found = byRow.get(row.id);
    if (!found) return;
    const best = found[0];
    const key = normalizeTakeRateKey(best.label);
    const exact = best.kind === 'exact';
    const unique = exact ? found.filter(candidate => candidate.kind === 'exact').length === 1 : found.length === 1;
    const importUnique = exact ? exactClaimers.get(key) === 1 : (claimers.get(key)?.size ?? 0) === 1;
    const priceOk = exact || best.priceCheck !== 'mismatch';
    if (unique && importUnique && priceOk && !autoImports.has(key)) {
      auto.push({ rowId: row.id, importLabel: best.label, score: best.score, kind: best.kind, priceCheck: best.priceCheck });
      autoImports.add(key);
      autoRows.add(row.id);
    }
  });

  const proposals: TakeRateLinkProposal[] = [];
  rows.forEach(row => {
    const found = byRow.get(row.id);
    if (!found || autoRows.has(row.id)) return;
    const candidates = found
      .filter(candidate => !autoImports.has(normalizeTakeRateKey(candidate.label)))
      .slice(0, MAX_PROPOSED_CANDIDATES)
      .map(({ label, score, kind, priceCheck }) => ({ label, score, kind, priceCheck }));
    if (candidates.length === 0) return;
    const best = candidates[0];
    const reason: TakeRateLinkProposal['reason'] = candidates.length > 1
      ? 'several'
      : best.priceCheck === 'mismatch'
        ? 'price'
        : 'shared';
    proposals.push({ rowId: row.id, rowLabel: row.label, family: row.family, candidates, reason });
  });

  return { auto, proposals };
};

export const applyAutomaticTakeRateLinks = <Row extends TakeRatePlanRow>(
  rows: Row[],
  imports: TakeRateImportCandidate[],
  minimumScore = 155,
): { rows: Row[]; changed: boolean } => {
  const { auto } = planTakeRateLinks(rows, imports, minimumScore);
  if (auto.length === 0) return { rows, changed: false };
  const byRow = new Map(auto.map(link => [link.rowId, link.importLabel]));
  return {
    rows: rows.map(row => (byRow.has(row.id) ? { ...row, linkedImports: [byRow.get(row.id) as string] } : row)),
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

export type TakeRateUnlinkedSale = {
  label: string;
  quantity: number;
  amount: number;
  // Vente à 0 € (accompagnements, sauces comprises dans le plat) : masquée par défaut à l'écran.
  free: boolean;
  probableProducts: string[];
};

// Ventes importées qu'aucun produit ne revendique, de la plus vendue à la moins vendue, avec le produit probable.
export const listUnlinkedTakeRateSales = (
  rows: Array<Pick<TakeRatePlanRow, 'label' | 'linkedImports'>>,
  imports: Array<TakeRateImportCandidate & { quantity: number; amount?: number }>,
  proposals: TakeRateLinkProposal[] = [],
): TakeRateUnlinkedSale[] => {
  const used = new Set<string>();
  rows.forEach(row => row.linkedImports.forEach(label => used.add(normalizeTakeRateKey(label))));
  const probable = new Map<string, string[]>();
  proposals.forEach(proposal => proposal.candidates.forEach(candidate => {
    const key = normalizeTakeRateKey(candidate.label);
    const list = probable.get(key) ?? [];
    if (!list.includes(proposal.rowLabel)) list.push(proposal.rowLabel);
    probable.set(key, list);
  }));
  return imports
    .filter(item => !used.has(normalizeTakeRateKey(item.label)) && item.quantity > 0)
    .map(item => ({
      label: item.label,
      quantity: item.quantity,
      amount: item.amount ?? 0,
      free: !(item.prices && item.prices.length > 0) && !((item.amount ?? 0) > 0),
      probableProducts: probable.get(normalizeTakeRateKey(item.label)) ?? [],
    }))
    .sort((left, right) => right.quantity - left.quantity || left.label.localeCompare(right.label, 'fr'));
};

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
  row: Pick<TakeRateLinkSourceRow, 'label' | 'linkedImports'> & { family?: string },
  duplicateKeys: ReadonlySet<string> = new Set(),
): TakeRateLinkIssue[] => {
  const issues: TakeRateLinkIssue[] = [];
  row.linkedImports.forEach(importLabel => {
    const conflict = getTakeRateLabelConflict(row.label, importLabel, row.family);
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

// ── Corriger en un clic ───────────────────────────────────────────────────────
// Pour une liaison douteuse (À vérifier ou doublon), propose la vente qui correspond vraiment au produit.
// Aucune liaison n'est modifiée ici : le remplacement n'a lieu qu'au clic de l'utilisateur.
export type TakeRateReplacementCandidate = { label: string; score: number; kind: TakeRateMatchKind; priceCheck: TakeRatePriceCheck };

export type TakeRateReplacementSuggestion = {
  rowId: string;
  rowLabel: string;
  oldLabel: string;
  issues: TakeRateLinkIssueKind[];
  candidates: TakeRateReplacementCandidate[];
};

const MAX_REPLACEMENT_CANDIDATES = 3;

export const suggestTakeRateReplacements = (
  rows: TakeRatePlanRow[],
  imports: TakeRateImportCandidate[],
  duplicateKeys: ReadonlySet<string> = new Set(),
): TakeRateReplacementSuggestion[] => {
  const suggestions: TakeRateReplacementSuggestion[] = [];

  rows.forEach(row => {
    const issues = getTakeRateLinkIssues(row, duplicateKeys);
    if (issues.length === 0) return;

    // Ventes reliées à un autre produit : jamais proposées.
    const usedByOthers = new Set<string>();
    rows.forEach(other => {
      if (other.id !== row.id) other.linkedImports.forEach(label => usedByOthers.add(normalizeTakeRateKey(label)));
    });
    const ownKeys = new Set(row.linkedImports.map(normalizeTakeRateKey));

    const byOldLabel = new Map<string, TakeRateLinkIssueKind[]>();
    issues.forEach(issue => byOldLabel.set(issue.importLabel, [...(byOldLabel.get(issue.importLabel) ?? []), issue.kind]));

    byOldLabel.forEach((kinds, oldLabel) => {
      const current = evaluateTakeRateImportMatch(row.label, oldLabel, row.family).score;
      // Un nom court (« Thé ») n'a d'autre correspondance possible qu'un libellé plus long : toléré ici, sur clic seulement.
      const skip: TakeRateLinkIssueKind | undefined = kinds.includes('short-name') ? 'short-name' : undefined;

      const found: TakeRateReplacementCandidate[] = [];
      imports.forEach(item => {
        const key = normalizeTakeRateKey(item.label);
        if (!key || usedByOthers.has(key) || ownKeys.has(key)) return;
        const { score, kind } = evaluateTakeRateImportMatch(row.label, item.label, row.family, skip);
        if (!kind || score < 155 || score <= current) return;
        // Une vente mieux revendiquée par un autre produit n'est pas proposée.
        const claimedByBetter = rows.some(other => other.id !== row.id && other.label.trim()
          && evaluateTakeRateImportMatch(other.label, item.label, other.family).score > score);
        if (claimedByBetter) return;
        found.push({ label: item.label, score, kind, priceCheck: checkTakeRatePrice(row.sellPriceHt, item.prices) });
      });
      if (found.length === 0) return;
      found.sort((left, right) => right.score - left.score || left.label.localeCompare(right.label, 'fr'));
      suggestions.push({
        rowId: row.id,
        rowLabel: row.label,
        oldLabel,
        issues: kinds,
        candidates: found.slice(0, MAX_REPLACEMENT_CANDIDATES),
      });
    });
  });

  return suggestions;
};

// Dernier mois (dans l'ordre des mois affichés) dont un fichier de caisse est importé.
export const getLastImportedTakeRateMonth = (
  monthKeys: readonly string[],
  prepImportsByMonth: Record<string, string> | undefined,
): string | null => {
  for (let index = monthKeys.length - 1; index >= 0; index -= 1) {
    if (String(prepImportsByMonth?.[monthKeys[index]] ?? '').trim() !== '') return monthKeys[index];
  }
  return null;
};
