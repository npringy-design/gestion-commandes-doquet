export type TakeRateSortKey = 'takeRate' | 'sales' | 'marginTotal';

export type TakeRateResultSourceRow = {
  id: string;
  label: string;
  family: string;
  linkedImports: string[];
  costHt?: unknown;
  sellPriceHt?: unknown;
  marginEuro?: unknown;
  marginPercent?: unknown;
  marginSource?: unknown;
};

export const normalizeTakeRateKey = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const parseTakeRateNumber = (value: unknown): number => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const cleaned = String(value ?? '').replace(/\s/g, '').replace(',', '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
};

// ── Marge en euros HT ────────────────────────────────────────────────────────
// Le prix de vente du classeur de marge est un prix TTC. La marge en euros HT est donc
// prix TTC ÷ (1 + TVA) − coût (le pourcentage du classeur n'est plus utilisé : il compte 10 % de TVA
// sur les alcools). TVA : 20 % pour les boissons alcoolisées, 10 % pour le reste.
export const TAKE_RATE_VAT_ALCOHOL = 0.2;
export const TAKE_RATE_VAT_STANDARD = 0.1;

const ALCOHOL_FAMILY_WORDS = [
  'vin', 'vins', 'biere', 'bieres', 'alcool', 'alcools', 'alcoolise', 'alcoolises',
  'digestif', 'digestifs', 'aperitif', 'aperitifs', 'spiritueux', 'liqueur', 'liqueurs',
  'champagne', 'champagnes', 'cidre', 'cidres',
];
// Mots génériques de boissons alcoolisées (types de boissons, jamais de marques).
const ALCOHOL_LABEL_WORDS = [
  'vin', 'vins', 'biere', 'bieres', 'whisky', 'whiskey', 'whiskies', 'vodka', 'gin', 'rhum', 'cognac',
  'armagnac', 'calvados', 'champagne', 'prosecco', 'cidre', 'tequila', 'pastis', 'liqueur', 'spritz',
  'sangria', 'kir', 'punch', 'porto', 'vermouth', 'brandy', 'bourbon', 'digestif', 'aperitif', 'eau de vie',
  'cremant', 'irish coffee',
];

const normalizeWords = (value: unknown): string =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9.,°]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const hasWord = (text: string, words: readonly string[]): boolean =>
  words.some(word => new RegExp(`(^| )${word}( |$)`).test(text.replace(/[.,°]/g, ' ').replace(/\s+/g, ' ')));

// Marqueurs explicites d'une boisson SANS alcool (prioritaires sur la famille) : « sans alcool »,
// « 0.0° », « 0° », « virgin », et les suppléments soda / jus rangés dans une famille d'alcools.
const isExplicitlyNonAlcoholic = (family: string, label: string): boolean => {
  const text = `${family} ${label}`;
  if (/(^| )sans alcool( |$)/.test(text)) return true;
  if (/(^| )virgin( |$)/.test(text)) return true;
  if (/(^| )0[.,]0 ?°?( |$)/.test(text)) return true;
  if (/(^| )0 ?°( |$)/.test(text)) return true;
  return /(^| )(soda|jus|limonade|sirop)( |$)/.test(label);
};

export const isAlcoholicTakeRateProduct = (familyValue: unknown, labelValue: unknown): boolean => {
  const family = normalizeWords(familyValue);
  const label = normalizeWords(labelValue);
  if (isExplicitlyNonAlcoholic(family, label)) return false;
  if (hasWord(family, ALCOHOL_FAMILY_WORDS)) return true;
  return hasWord(label, ALCOHOL_LABEL_WORDS);
};

export const getTakeRateVatRate = (family: unknown, label: unknown): number =>
  isAlcoholicTakeRateProduct(family, label) ? TAKE_RATE_VAT_ALCOHOL : TAKE_RATE_VAT_STANDARD;

const isBlankValue = (value: unknown): boolean => String(value ?? '').trim() === '';
const roundCents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

export type TakeRateMarginReviewReason = 'missing-price' | 'missing-cost' | 'margin-above-price';

export type TakeRateMargin =
  | { needsReview: false; vatRate: number; priceHt: number; marginEuro: number; marginPercent: number; manual: boolean }
  | { needsReview: true; reason: TakeRateMarginReviewReason; vatRate: number; priceHt: number; marginEuro: 0; marginPercent: 0; manual: boolean };

// Source unique du calcul de marge d'une ligne (page résultats et page de liaison).
//  - ligne « auto » (importée) : le marginEuro / marginPercent enregistrés sont ignorés, tout est recalculé ;
//  - marge en euros saisie à la main (> 0) : prioritaire ; sinon pourcentage saisi appliqué au prix HT ;
//  - prix ou coût absent, ou marge supérieure au prix HT : « à vérifier » (exclue des totaux).
export const computeTakeRateMargin = (row: {
  family?: unknown;
  label?: unknown;
  costHt?: unknown;
  sellPriceHt?: unknown;
  marginEuro?: unknown;
  marginPercent?: unknown;
  marginSource?: unknown;
}): TakeRateMargin => {
  const vatRate = getTakeRateVatRate(row.family, row.label);
  const priceTtc = parseTakeRateNumber(row.sellPriceHt);
  const hasPrice = !isBlankValue(row.sellPriceHt) && priceTtc > 0;
  const priceHt = hasPrice ? priceTtc / (1 + vatRate) : 0;
  const isAuto = row.marginSource === 'auto';
  const storedEuro = parseTakeRateNumber(row.marginEuro);
  const storedPercent = parseTakeRateNumber(row.marginPercent);
  const manual = !isAuto && (storedEuro > 0 || (storedPercent > 0 && hasPrice));

  const review = (reason: TakeRateMarginReviewReason): TakeRateMargin =>
    ({ needsReview: true, reason, vatRate, priceHt, marginEuro: 0, marginPercent: 0, manual });
  const done = (marginEuroRaw: number): TakeRateMargin => {
    const marginEuro = roundCents(marginEuroRaw);
    if (hasPrice && marginEuro > roundCents(priceHt)) return review('margin-above-price');
    return {
      needsReview: false,
      vatRate,
      priceHt,
      marginEuro,
      marginPercent: priceHt > 0 ? roundCents((marginEuro / priceHt) * 100) : 0,
      manual,
    };
  };

  if (!isAuto && storedEuro > 0) return done(storedEuro);
  if (!isAuto && storedPercent > 0 && hasPrice) return done(priceHt * (storedPercent / 100));
  if (!hasPrice) return review('missing-price');
  if (isBlankValue(row.costHt)) return review('missing-cost');
  return done(priceHt - parseTakeRateNumber(row.costHt));
};

export const takeRateMarginReviewLabel = (reason: TakeRateMarginReviewReason): string => ({
  'missing-price': 'Prix de vente absent',
  'missing-cost': 'Coût absent',
  'margin-above-price': 'Marge supérieure au prix HT',
})[reason];

// Lignes vendues dont la marge est à vérifier : leur marge n'entre pas dans le total.
export const countTakeRateRowsExcludedFromMargin = (rows: Array<{ needsReview: boolean; sales: number }>): number =>
  rows.filter(row => row.needsReview && row.sales > 0).length;

// Montants de caisse d'un libellé importé (MONTANT HT, ventes hors menu COMPTE_SEUL).
export type TakeRateCashInfo = { amount: number; aloneSales: number };

export type TakeRateMarginMode = 'caisse' | 'estimee' | 'manuelle';

type BuildTakeRateResultRowsParams<Row extends TakeRateResultSourceRow> = {
  rows: Row[];
  salesByImport: ReadonlyMap<string, number>;
  // Montants de caisse du mois : sans eux (mois figé, fichier sans montant), la marge reste estimée (prix TTC, TVA).
  cashByImport?: ReadonlyMap<string, TakeRateCashInfo>;
  monthCovers: number;
  familyFilter: string;
  search: string;
  sortBy: TakeRateSortKey;
};

export const buildTakeRateResultRows = <Row extends TakeRateResultSourceRow>({
  rows,
  salesByImport,
  cashByImport,
  monthCovers,
  familyFilter,
  search,
  sortBy,
}: BuildTakeRateResultRowsParams<Row>) => {
  const query = normalizeTakeRateKey(search);

  return rows
    .filter(row => row.label.trim().length > 0 && row.linkedImports.length > 0)
    .map(row => {
      const sales = row.linkedImports.reduce(
        (sum, item) => sum + (salesByImport.get(normalizeTakeRateKey(item)) ?? 0),
        0,
      );
      const takeRate = monthCovers > 0 ? (sales / monthCovers) * 100 : 0;
      const costHt = parseTakeRateNumber(row.costHt);
      const sellPriceHt = parseTakeRateNumber(row.sellPriceHt);
      const margin = computeTakeRateMargin(row);
      const cash = cashByImport && cashByImport.size > 0 && !margin.manual
        ? row.linkedImports.map(item => cashByImport.get(normalizeTakeRateKey(item)))
        : [];
      const hasCash = cash.length > 0 && cash.every(item => item !== undefined);

      if (hasCash) {
        // Marge de caisse : MONTANT HT − coût × ventes hors menu. Les ventes en menu restent dans les ventes
        // et le taux de prise, sans marge.
        const amountHt = cash.reduce((sum, item) => sum + (item?.amount ?? 0), 0);
        const aloneSales = cash.reduce((sum, item) => sum + (item?.aloneSales ?? 0), 0);
        const missingCost = isBlankValue(row.costHt);
        // Montant de caisse à 0 (vendu sans encaissement, offert) : aucune marge, rien n'entre dans le total.
        const noCashAmount = amountHt <= 0;
        const marginTotalRaw = missingCost || noCashAmount ? 0 : amountHt - costHt * aloneSales;
        return {
          ...row,
          sales,
          takeRate,
          costHt,
          sellPriceHt,
          vatRate: margin.vatRate,
          priceHt: aloneSales > 0 ? amountHt / aloneSales : margin.priceHt,
          marginEuro: !missingCost && !noCashAmount && aloneSales > 0 ? roundCents(marginTotalRaw / aloneSales) : 0,
          marginPercent: !missingCost && !noCashAmount ? roundCents((marginTotalRaw / amountHt) * 100) : 0,
          needsReview: missingCost && !noCashAmount,
          reviewReason: missingCost && !noCashAmount ? ('missing-cost' as TakeRateMarginReviewReason) : null,
          noMargin: noCashAmount,
          marginTotal: roundCents(marginTotalRaw),
          caTheo: sales * sellPriceHt,
          marginMode: 'caisse' as TakeRateMarginMode,
          aloneSales,
          inMenu: Math.max(sales - aloneSales, 0),
        };
      }

      return {
        ...row,
        sales,
        takeRate,
        costHt,
        sellPriceHt,
        vatRate: margin.vatRate,
        priceHt: margin.priceHt,
        marginEuro: margin.marginEuro,
        marginPercent: margin.marginPercent,
        needsReview: margin.needsReview,
        reviewReason: margin.needsReview ? margin.reason : null,
        marginTotal: margin.needsReview ? 0 : sales * margin.marginEuro,
        caTheo: sales * sellPriceHt,
        noMargin: false,
        marginMode: (margin.manual ? 'manuelle' : 'estimee') as TakeRateMarginMode,
        aloneSales: null as number | null,
        inMenu: null as number | null,
      };
    })
    .filter(row => familyFilter === 'all' || row.family === familyFilter)
    .filter(row => !query
      || normalizeTakeRateKey(row.label).includes(query)
      || normalizeTakeRateKey(row.family).includes(query))
    .sort((a, b) => {
      if (sortBy === 'sales') return b.sales - a.sales || a.label.localeCompare(b.label, 'fr');
      if (sortBy === 'marginTotal') {
        return b.marginTotal - a.marginTotal || a.label.localeCompare(b.label, 'fr');
      }
      return b.takeRate - a.takeRate || b.sales - a.sales || a.label.localeCompare(b.label, 'fr');
    })
    .map((row, index) => ({ ...row, rank: index + 1 }));
};

export const getMaxTakeRate = (rows: Array<{ takeRate: number }>): number =>
  rows.reduce((maximum, row) => Math.max(maximum, row.takeRate), 0);
