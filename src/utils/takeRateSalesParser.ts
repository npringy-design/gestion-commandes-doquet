import Papa from 'papaparse';
import { normalizeTakeRateKey, parseTakeRateNumber } from './takeRateResultsModel';

export type TakeRateImportRow = {
  label: string;
  normalized: string;
  // NOMBRE : toutes les ventes (seul, en menu ou en formule).
  quantity: number;
  // Montants de caisse, présents seulement si le fichier a les colonnes PRIX_PLU, COMPTE_SEUL et MONTANT.
  hasCash: boolean;
  // MONTANT : chiffre d'affaires HT de la caisse.
  amount: number;
  // Ventes hors menu : COMPTE_SEUL des lignes à prix > 0 (une ligne à 0 € est comprise dans un menu ou une formule).
  aloneSales: number;
  // Prix de caisse HT (PRIX_PLU > 0), sans doublon.
  prices: number[];
};

const NAME_HEADERS = ['libelle', 'designation', 'produit', 'article', 'nom'];
const QUANTITY_HEADERS = ['nombre', 'nb'];
const PRICE_HEADERS = ['prix plu'];
const ALONE_HEADERS = ['compte seul'];
const AMOUNT_HEADERS = ['montant'];

const pickImportColumn = (headers: string[], preferred: string[], allowPartial = true): number => {
  for (const name of preferred) {
    const exactIndex = headers.findIndex(cell => cell === name);
    if (exactIndex !== -1) return exactIndex;
  }
  if (!allowPartial) return -1;
  for (const name of preferred) {
    const includesIndex = headers.findIndex(cell => cell.includes(name));
    if (includesIndex !== -1) return includesIndex;
  }
  return -1;
};

const roundCents = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

// Source unique pour les deux pages du taux de prise. PapaParse prend en charge
// les séparateurs CSV usuels ainsi que les champs entre guillemets et multilignes.
export const buildTakeRateImportRows = (content: string): TakeRateImportRow[] => {
  if (!content?.trim()) return [];

  const parsed = Papa.parse<string[]>(content, { skipEmptyLines: 'greedy' });
  const data = parsed.data.filter(row => Array.isArray(row) && row.some(cell => String(cell ?? '').trim()));
  if (data.length === 0) return [];

  const headers = data[0].map(normalizeTakeRateKey);
  const nameIndex = pickImportColumn(headers, NAME_HEADERS);
  const quantityIndex = pickImportColumn(headers, QUANTITY_HEADERS);
  if (nameIndex === -1 || quantityIndex === -1) return [];
  const priceIndex = pickImportColumn(headers, PRICE_HEADERS, false);
  const aloneIndex = pickImportColumn(headers, ALONE_HEADERS, false);
  const amountIndex = pickImportColumn(headers, AMOUNT_HEADERS, false);
  const hasCash = priceIndex !== -1 && aloneIndex !== -1 && amountIndex !== -1;

  const byLabel = new Map<string, TakeRateImportRow>();
  data.slice(1).forEach(columns => {
    const label = String(columns[nameIndex] ?? '').trim();
    const normalized = normalizeTakeRateKey(label);
    if (!label || !normalized) return;

    const quantity = parseTakeRateNumber(columns[quantityIndex]);
    const price = hasCash ? parseTakeRateNumber(columns[priceIndex]) : 0;
    const amount = hasCash ? parseTakeRateNumber(columns[amountIndex]) : 0;
    const alone = hasCash && price > 0 ? parseTakeRateNumber(columns[aloneIndex]) : 0;

    const existing = byLabel.get(normalized);
    if (existing) {
      existing.quantity += quantity;
      existing.amount += amount;
      existing.aloneSales += alone;
      if (price > 0 && !existing.prices.includes(roundCents(price))) existing.prices.push(roundCents(price));
      return;
    }
    byLabel.set(normalized, {
      label,
      normalized,
      quantity,
      hasCash,
      amount,
      aloneSales: alone,
      prices: price > 0 ? [roundCents(price)] : [],
    });
  });

  return Array.from(byLabel.values()).sort((a, b) => a.label.localeCompare(b.label, 'fr'));
};

export const buildTakeRateSalesObject = (
  rows: Array<Pick<TakeRateImportRow, 'normalized' | 'quantity'>>,
): Record<string, number> => Object.fromEntries(rows.map(row => [row.normalized, row.quantity]));

export const buildTakeRateSalesMap = (content: string): Map<string, number> =>
  new Map(buildTakeRateImportRows(content).map(row => [row.normalized, row.quantity]));

export type TakeRateCashEntry = { amount: number; aloneSales: number; quantity: number };

// Montants de caisse par libellé normalisé ; vide si le fichier n'a pas les colonnes de montant.
export const buildTakeRateCashMap = (content: string): Map<string, TakeRateCashEntry> => {
  const rows = buildTakeRateImportRows(content);
  if (rows.length === 0 || !rows[0].hasCash) return new Map();
  return new Map(rows.map(row => [row.normalized, {
    amount: row.amount,
    aloneSales: row.aloneSales,
    quantity: row.quantity,
  }]));
};

// Total MONTANT du fichier de caisse (CA HT du mois selon la caisse), ou null sans colonne de montant.
export const sumTakeRateCashAmount = (content: string): number | null => {
  const rows = buildTakeRateImportRows(content);
  if (rows.length === 0 || !rows[0].hasCash) return null;
  return roundCents(rows.reduce((sum, row) => sum + row.amount, 0));
};

// Même contenu que `buildTakeRateCashMap`, sous forme d'objet enregistrable (mois figés).
export const buildTakeRateCashObject = (content: string): Record<string, TakeRateCashEntry> =>
  Object.fromEntries(buildTakeRateCashMap(content));
