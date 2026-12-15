// Saisie du stock en colisage (Col.) et en pièces (Pcs.).
//
// À l'entrée dans une case, les DEUX cases du produit sont figées dans un brouillon (valeur qu'elles
// avaient à l'entrée). Le total = Col. × conditionnement + Pcs., calculé uniquement depuis ce brouillon :
// il ne dépend jamais du stock déjà enregistré, donc enregistrer une ou dix fois la même saisie donne
// le même total, et une synchronisation reçue pendant la frappe ne le change pas. La conversion
// pièces vers colis ne s'affiche qu'à la sortie de la case (brouillon retiré).

export type StockDraftField = 'cases' | 'pieces';

export const STOCK_DRAFT_DELAY_MS = 600;

export interface StockDraftState {
  values: Record<string, string>;
  // Cases dont le brouillon est un 0 simplement calculé (non tapé) : compte comme vide si l'autre case est effacée.
  untouchedZero: Record<string, true>;
}

export const EMPTY_STOCK_DRAFTS: StockDraftState = { values: {}, untouchedZero: {} };

export const stockDraftKey = (productId: string, field: StockDraftField): string => `${productId}:${field}`;

const toCount = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

type StockValue = number | '' | string | undefined;

export const splitStock = (stock: StockValue, packaging: number | '' | undefined) => {
  const totalStock = Math.max(0, Math.floor(toCount(stock)));
  const pkg = Math.max(1, Math.floor(toCount(packaging) || 1));
  return { totalStock, pkg, stockCases: Math.floor(totalStock / pkg), stockPieces: totalStock % pkg };
};

const isEmptyStock = (stock: StockValue): boolean => stock === undefined || stock === '';

// Valeur de stock à enregistrer ('' = case vidée) pour un couple de textes saisis.
export const computeStockFromSplit = (
  packaging: number | '' | undefined,
  rawCases: string,
  rawPieces: string,
): string => {
  if (rawCases === '' && rawPieces === '') return '';
  const pkg = Math.max(1, Math.floor(toCount(packaging) || 1));
  const cases = rawCases === '' ? 0 : Math.max(0, Math.floor(Number(rawCases) || 0));
  const pieces = rawPieces === '' ? 0 : Math.max(0, Math.floor(Number(rawPieces) || 0));
  return String(cases * pkg + pieces);
};

type StockProduct = { id: string; stock?: StockValue; packaging?: number | '' };

// Entrée dans une case : fige les deux cases du produit à leur valeur actuelle.
export const beginStockDraft = (state: StockDraftState, product: StockProduct): StockDraftState => {
  const split = splitStock(product.stock, product.packaging);
  const emptyStock = isEmptyStock(product.stock);
  const casesKey = stockDraftKey(product.id, 'cases');
  const piecesKey = stockDraftKey(product.id, 'pieces');
  const values = { ...state.values };
  const untouchedZero = { ...state.untouchedZero };
  [['cases', casesKey, split.stockCases], ['pieces', piecesKey, split.stockPieces]].forEach(([, key, amount]) => {
    values[key as string] = emptyStock ? '' : String(amount);
    if (!emptyStock && amount === 0) untouchedZero[key as string] = true;
    else delete untouchedZero[key as string];
  });
  return { values, untouchedZero };
};

// Frappe dans une case : seule cette case change, l'autre garde sa valeur d'entrée.
export const changeStockDraft = (
  state: StockDraftState,
  productId: string,
  field: StockDraftField,
  raw: string,
): StockDraftState => {
  const key = stockDraftKey(productId, field);
  const untouchedZero = { ...state.untouchedZero };
  delete untouchedZero[key];
  return { values: { ...state.values, [key]: raw }, untouchedZero };
};

// Sortie de la case : le brouillon du produit est retiré, la conversion s'affiche depuis le stock.
export const endStockDraft = (state: StockDraftState, productId: string): StockDraftState => {
  const values = { ...state.values };
  const untouchedZero = { ...state.untouchedZero };
  (['cases', 'pieces'] as const).forEach(field => {
    const key = stockDraftKey(productId, field);
    delete values[key];
    delete untouchedZero[key];
  });
  return { values, untouchedZero };
};

export const hasStockDraft = (state: StockDraftState, productId: string): boolean =>
  stockDraftKey(productId, 'cases') in state.values || stockDraftKey(productId, 'pieces') in state.values;

// Écritures à faire pour les brouillons en cours : une par produit dont le total diffère du stock actuel.
export const collectStockDraftWrites = (
  state: StockDraftState,
  products: StockProduct[],
): Array<{ productId: string; value: string }> => {
  const writes: Array<{ productId: string; value: string }> = [];
  products.forEach(product => {
    const casesKey = stockDraftKey(product.id, 'cases');
    const piecesKey = stockDraftKey(product.id, 'pieces');
    if (!(casesKey in state.values) && !(piecesKey in state.values)) return;
    const split = splitStock(product.stock, product.packaging);
    const emptyStock = isEmptyStock(product.stock);
    const fallback = (amount: number) => (emptyStock ? '' : String(amount));
    const rawCases = casesKey in state.values ? state.values[casesKey] : fallback(split.stockCases);
    const rawPieces = piecesKey in state.values ? state.values[piecesKey] : fallback(split.stockPieces);
    // Un 0 non tapé de l'autre case compte comme vide quand cette case est effacée.
    const effectiveCases = state.untouchedZero[casesKey] && rawPieces === '' ? '' : rawCases;
    const effectivePieces = state.untouchedZero[piecesKey] && rawCases === '' ? '' : rawPieces;
    const value = computeStockFromSplit(product.packaging, effectiveCases, effectivePieces);
    const current = isEmptyStock(product.stock) ? '' : String(product.stock);
    if (value !== current) writes.push({ productId: product.id, value });
  });
  return writes;
};
