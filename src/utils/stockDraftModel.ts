// Saisie du stock en colisage (Col.) et en pièces (Pcs.) : le texte tapé est gardé en brouillon
// (sinon « 65 » avec un conditionnement de 5 se réaffiche « 13/0 » dès la première touche),
// mais il est écrit dans le stock après un court délai, sans attendre de quitter la case.

export type StockDraftField = 'cases' | 'pieces';

export const STOCK_DRAFT_DELAY_MS = 600;

export const stockDraftKey = (productId: string, field: StockDraftField): string => `${productId}:${field}`;

const toCount = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

export const splitStock = (stock: number | '' | undefined, packaging: number | '' | undefined) => {
  const totalStock = Math.max(0, Math.floor(toCount(stock)));
  const pkg = Math.max(1, Math.floor(toCount(packaging) || 1));
  return { totalStock, pkg, stockCases: Math.floor(totalStock / pkg), stockPieces: totalStock % pkg };
};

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

type StockProduct = { id: string; stock?: number | ''; packaging?: number | '' };

// Écritures à faire pour les brouillons en cours : une par produit dont la valeur calculée
// diffère de son stock actuel. L'autre case d'un produit reprend sa valeur actuelle.
export const collectStockDraftWrites = (
  drafts: Record<string, string>,
  products: StockProduct[],
): Array<{ productId: string; value: string }> => {
  const writes: Array<{ productId: string; value: string }> = [];
  products.forEach(product => {
    const casesKey = stockDraftKey(product.id, 'cases');
    const piecesKey = stockDraftKey(product.id, 'pieces');
    if (!(casesKey in drafts) && !(piecesKey in drafts)) return;
    const split = splitStock(product.stock, product.packaging);
    const emptyStock = product.stock === undefined || product.stock === '';
    const rawCases = casesKey in drafts ? drafts[casesKey] : (emptyStock ? '' : String(split.stockCases));
    const rawPieces = piecesKey in drafts ? drafts[piecesKey] : (emptyStock ? '' : String(split.stockPieces));
    const value = computeStockFromSplit(product.packaging, rawCases, rawPieces);
    const current = product.stock === undefined || product.stock === '' ? '' : String(product.stock);
    if (value !== current) writes.push({ productId: product.id, value });
  });
  return writes;
};
