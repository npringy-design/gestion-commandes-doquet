// Analyse du taux de prise, d'après le classeur de référence : ventes « Compte seul » uniquement,
// taux = quantité ÷ couverts du mois, rangement Catégorie › Sous-famille › Produit du classeur de marge.
import Papa from 'papaparse';
import { normalizeTakeRateKey, parseTakeRateNumber } from './takeRateResultsModel';

export const DEFAULT_HIGH_MARGIN_THRESHOLD = 0.85;

export type TakeRateAnalysisRow = {
  label: string;
  family: string;
  linkedImports: string[];
  category?: string;
  subFamily?: string;
  vatRate?: string;
  costHt?: string;
  sellPriceHt?: string; // prix de vente TTC (nom historique)
  matchedMarginLabel?: string;
};

export type TakeRateAnalysisMonthInput = {
  key: string;
  covers: number;
  // Ventes hors menu par libellé de caisse normalisé.
  sales: ReadonlyMap<string, number>;
  // Carte figée du mois : ses liaisons servent à compter les ventes de ce mois.
  rows?: TakeRateAnalysisRow[];
};

// Ventes à exclure, repérées sur les seuls marqueurs donnés par les règles métier : suffixe L / LIV,
// version « (M) », carafe, canette, « Coupe 1 boule », catégories de caisse « enfant » et « livraison ».
// Les ventes en menu et les resservices à 0 € sont écartés par COMPTE_SEUL à prix > 0.
export const isExcludedTakeRateSale = (label: string, cashCategory = ''): boolean => {
  const key = normalizeTakeRateKey(label);
  const delivery = key.match(/(\S+) (l|liv)$/);
  if (delivery && !/^\d$/.test(delivery[1])) return true; // « 1 L » est une contenance
  if (/(\(M\)|\sM)$/.test(label.trim())) return true;
  if (/\b(carafe|canette)\b/.test(key) || key === 'coupe 1 boule') return true;
  return /enfant|livraison/.test(normalizeTakeRateKey(cashCategory));
};

// Ventes hors menu d'un fichier de caisse ; null si le fichier n'a pas PRIX_PLU et COMPTE_SEUL.
export const readTakeRateAloneSales = (content: string): Map<string, number> | null => {
  if (!content?.trim()) return null;
  const data = Papa.parse<string[]>(content, { skipEmptyLines: 'greedy' }).data;
  if (data.length === 0) return null;
  const headers = data[0].map(normalizeTakeRateKey);
  const nameIndex = headers.indexOf('libelle');
  const priceIndex = headers.indexOf('prix plu');
  const aloneIndex = headers.indexOf('compte seul');
  const categoryIndex = headers.indexOf('categorie');
  if (nameIndex === -1 || priceIndex === -1 || aloneIndex === -1) return null;

  const sales = new Map<string, number>();
  data.slice(1).forEach(columns => {
    const label = String(columns[nameIndex] ?? '').trim();
    const key = normalizeTakeRateKey(label);
    if (!key || parseTakeRateNumber(columns[priceIndex]) <= 0) return;
    if (isExcludedTakeRateSale(label, categoryIndex === -1 ? '' : String(columns[categoryIndex] ?? ''))) return;
    sales.set(key, (sales.get(key) ?? 0) + parseTakeRateNumber(columns[aloneIndex]));
  });
  return sales;
};

export type TakeRateProfile = 'unknown' | 'star' | 'push' | 'volume' | 'low';

export const TAKE_RATE_PROFILE_LABELS: Record<TakeRateProfile, string> = {
  unknown: 'Marge inconnue',
  star: '★ Forte marge & bien vendu',
  push: '▲ Forte marge à pousser',
  volume: '● Volume, marge plus faible',
  low: '○ Marge plus faible, peu vendu',
};

// Marge unité = PV TTC ÷ (1 + TVA) − coût. Sans prix, coût ou TVA : marge inconnue (aucune TVA déduite).
export const computeTakeRateUnitMargin = (row: TakeRateAnalysisRow): { priceHt: number; unit: number; pct: number } | null => {
  const priceTtc = parseTakeRateNumber(row.sellPriceHt);
  const vat = parseTakeRateNumber(row.vatRate);
  if (priceTtc <= 0 || (vat !== 10 && vat !== 20) || !String(row.costHt ?? '').trim()) return null;
  const priceHt = priceTtc / (1 + vat / 100);
  const unit = priceHt - parseTakeRateNumber(row.costHt);
  return { priceHt, unit, pct: unit / priceHt };
};

export type TakeRateSeries = {
  qty: number[]; // une valeur par mois
  rates: Array<number | null>; // en %, vide sans couverts
  average: number | null;
  evolution: number | null; // points entre le dernier mois et le précédent
};

export type TakeRateProduct = TakeRateSeries & {
  id: string;
  name: string;
  category: string;
  subFamily: string;
  periodQty: number;
  margin: { priceHt: number; unit: number; pct: number } | null;
  share: number; // part dans sa catégorie
  profile: TakeRateProfile;
};

export type TakeRateGroup = TakeRateSeries & { name: string };
export type TakeRateFamily = TakeRateGroup & { products: TakeRateProduct[] };

export type TakeRateCategory = TakeRateGroup & {
  // Sous-familles (nom vide : produits directement sous la catégorie).
  families: TakeRateFamily[];
  margin: TakeRateMarginLine;
};

export type TakeRateMarginLine = {
  qty: number;
  rate: number | null; // quantité ÷ couverts cumulés, en %
  total: number;
  pct: number | null;
  perArticle: number | null;
  perCover: number | null;
  highShare: number | null;
  unknownQty: number;
};

const buildSeries = (qty: number[], covers: number[]): TakeRateSeries => {
  const rates = qty.map((value, index) => (covers[index] > 0 ? (value / covers[index]) * 100 : null));
  const known = rates.filter((value): value is number => value !== null);
  const last = rates[rates.length - 1] ?? null;
  const previous = rates.length > 1 ? rates[rates.length - 2] : null;
  return {
    qty,
    rates,
    average: known.length > 0 ? known.reduce((sum, value) => sum + value, 0) / known.length : null,
    evolution: last !== null && previous !== null ? last - previous : null,
  };
};

const sumQty = (items: TakeRateSeries[], length: number): number[] =>
  Array.from({ length }, (_, index) => items.reduce((sum, item) => sum + item.qty[index], 0));

// Taux et marge par couvert : seuls les mois dont les couverts sont saisis, au numérateur comme au dénominateur.
const buildMarginLine = (products: TakeRateProduct[], covers: number[], threshold: number): TakeRateMarginLine => {
  const totalCovers = covers.reduce((sum, value) => sum + value, 0);
  const coveredQty = (product: TakeRateProduct) =>
    product.qty.reduce((sum, value, index) => sum + (covers[index] > 0 ? value : 0), 0);
  const known = products.filter(product => product.margin);
  const qty = products.reduce((sum, product) => sum + product.periodQty, 0);
  const total = known.reduce((sum, product) => sum + product.margin!.unit * product.periodQty, 0);
  const coveredTotal = known.reduce((sum, product) => sum + product.margin!.unit * coveredQty(product), 0);
  const revenue = known.reduce((sum, product) => sum + product.margin!.priceHt * product.periodQty, 0);
  const knownQty = known.reduce((sum, product) => sum + product.periodQty, 0);
  const highQty = known
    .filter(product => product.margin!.pct >= threshold)
    .reduce((sum, product) => sum + product.periodQty, 0);
  return {
    qty,
    rate: totalCovers > 0 ? (products.reduce((sum, product) => sum + coveredQty(product), 0) / totalCovers) * 100 : null,
    total,
    pct: revenue > 0 ? total / revenue : null,
    perArticle: knownQty > 0 ? total / knownQty : null,
    perCover: totalCovers > 0 ? coveredTotal / totalCovers : null,
    highShare: qty > 0 ? highQty / qty : null,
    unknownQty: qty - knownQty,
  };
};

const rowKey = (row: TakeRateAnalysisRow): string => normalizeTakeRateKey(row.matchedMarginLabel || row.label);
export const takeRateCategoryOf = (row: TakeRateAnalysisRow): string =>
  (row.category || row.family || '').trim() || 'Sans catégorie';

const groupBy = <T,>(items: T[], name: (item: T) => string): Array<[string, T[]]> => {
  const groups = new Map<string, T[]>();
  items.forEach(item => {
    const key = name(item);
    const bucket = groups.get(key);
    if (bucket) bucket.push(item);
    else groups.set(key, [item]);
  });
  return Array.from(groups.entries());
};

export const buildTakeRateAnalysis = ({
  rows,
  months,
  threshold = DEFAULT_HIGH_MARGIN_THRESHOLD,
  excludedCategories = [],
}: {
  rows: TakeRateAnalysisRow[];
  months: TakeRateAnalysisMonthInput[];
  threshold?: number;
  excludedCategories?: string[];
}) => {
  const covers = months.map(month => month.covers);
  const meta = new Map<string, TakeRateAnalysisRow>();
  const quantities = new Map<string, number[]>();
  const current = new Map(rows.map(row => [rowKey(row), row]));

  months.forEach((month, index) => {
    (month.rows ?? rows).forEach(row => {
      const key = rowKey(row);
      if (!key || row.linkedImports.length === 0) return;
      const sold = row.linkedImports.reduce((sum, link) => sum + (month.sales.get(normalizeTakeRateKey(link)) ?? 0), 0);
      const bucket = quantities.get(key) ?? months.map(() => 0);
      bucket[index] += sold;
      quantities.set(key, bucket);
      meta.set(key, current.get(key) ?? row);
    });
  });

  const excluded = new Set(excludedCategories);
  const allCategories = Array.from(new Set(Array.from(meta.values()).map(takeRateCategoryOf)))
    .sort((a, b) => a.localeCompare(b, 'fr'));

  const products: TakeRateProduct[] = Array.from(quantities.entries())
    .map(([key, qty]) => {
      const row = meta.get(key)!;
      return {
        ...buildSeries(qty, covers),
        id: key,
        name: row.label,
        category: takeRateCategoryOf(row),
        subFamily: (row.subFamily ?? '').trim(),
        periodQty: qty.reduce((sum, value) => sum + value, 0),
        margin: computeTakeRateUnitMargin(row),
        share: 0,
        profile: 'unknown' as TakeRateProfile,
      };
    })
    .filter(product => product.periodQty > 0 && !excluded.has(product.category));

  const categories: TakeRateCategory[] = groupBy(products, product => product.category).map(([name, list]) => {
    const categoryQty = list.reduce((sum, product) => sum + product.periodQty, 0);
    list.forEach(product => {
      product.share = categoryQty > 0 ? product.periodQty / categoryQty : 0;
      if (!product.margin) return;
      const wellSold = product.share >= 1 / list.length;
      if (product.margin.pct >= threshold) product.profile = wellSold ? 'star' : 'push';
      else product.profile = wellSold ? 'volume' : 'low';
    });
    const families = groupBy(list, product => product.subFamily).map(([familyName, members]) => ({
      ...buildSeries(sumQty(members, months.length), covers),
      name: familyName,
      products: members.sort((a, b) => b.periodQty - a.periodQty),
    }));
    return {
      ...buildSeries(sumQty(list, months.length), covers),
      name,
      families: families.sort((a, b) => a.name.localeCompare(b.name, 'fr')),
      margin: buildMarginLine(list, covers, threshold),
    };
  });
  categories.sort((a, b) => a.name.localeCompare(b.name, 'fr'));

  return {
    categories,
    products,
    allCategories,
    total: { ...buildSeries(sumQty(products, months.length), covers), name: 'TOTAL ventes périphériques' },
    totalMargin: buildMarginLine(products, covers, threshold),
  };
};
