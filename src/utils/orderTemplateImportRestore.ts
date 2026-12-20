// =============================================================
// utils/orderTemplateImportRestore.ts
// « Revenir à la trame d'avant » : défait le dernier import d'un fournisseur à partir de son journal.
// Module pur : rien n'est écrit ici. Seul ce que l'import a changé est remis : produits retirés (objet
// complet, même identifiant), unités des produits modifiés, produits créés (retirés), trame et ordre.
// =============================================================

import type { ProductWithHistory } from '../data';
import type { OrderLineField, OrderLineState, OrderTemplatesBySupplier } from '../types';
import type { ImportJournal } from './orderTemplateImportJournal';

export const parseImportJournal = (value: unknown, supplierId: string): ImportJournal | null => {
  const journal = value as Partial<ImportJournal> | null | undefined;
  if (!journal || journal.version !== 1 || journal.supplierId !== supplierId) return null;
  if (!Array.isArray(journal.touchedProducts) || !Array.isArray(journal.createdProductIds)) return null;
  if (!Array.isArray(journal.supplierProductOrder)) return null;
  return journal as ImportJournal;
};

export const restoreProducts = (products: ProductWithHistory[], journal: ImportJournal): ProductWithHistory[] => {
  const created = new Set(journal.createdProductIds);
  const before = new Map(journal.touchedProducts.map(product => [product.id, product]));
  const present = new Set(products.map(product => product.id));
  const kept = products
    .filter(product => !created.has(product.id))
    .map((product): ProductWithHistory => {
      const old = before.get(product.id);
      // Produit modifié par l'import : seules ses unités reviennent, les ventes importées depuis restent.
      return old
        ? { ...product, storageUnit: old.storageUnit, packagingUnit: old.packagingUnit, packaging: old.packaging }
        : product;
    });
  const all = [...kept, ...journal.touchedProducts.filter(product => !present.has(product.id))];

  // Les produits du fournisseur reprennent leur ordre d'avant, aux places qu'il occupe ; les autres ne bougent pas.
  const rank = new Map(journal.supplierProductOrder.map((id, index) => [id, index]));
  const isSupplier = (product: ProductWithHistory) => String(product.supplierId || '') === journal.supplierId;
  const rankOf = (product: ProductWithHistory) => rank.get(product.id) ?? rank.size;
  const ordered = all.filter(isSupplier).sort((left, right) => rankOf(left) - rankOf(right));
  let next = 0;
  return all.map(product => (isSupplier(product) ? ordered[next++] : product));
};

export const restoreTemplates = (templates: OrderTemplatesBySupplier, journal: ImportJournal): OrderTemplatesBySupplier => {
  const next = { ...templates };
  if (journal.previousRows === null) delete next[journal.supplierId];
  else next[journal.supplierId] = journal.previousRows.map(row => ({ ...row }));
  return next;
};

const ORDER_FIELDS: OrderLineField[] = ['stock', 'upcomingDelivery', 'targetStock', 'packaging', 'margin', 'realOrder'];

// Produit retiré : tout son état de commande revient. Produit modifié : seulement le colisage (le stock
// compté depuis l'import n'est pas écrasé).
export const getOrderLineRestores = (
  products: ProductWithHistory[],
  journal: ImportJournal,
): Array<{ productId: string; field: OrderLineField; value: number | '' }> => {
  const present = new Set(products.map(product => product.id));
  return journal.touchedProducts.flatMap(product => {
    const saved: OrderLineState | null = journal.orderStates[product.id] ?? null;
    if (present.has(product.id)) {
      return [{ productId: product.id, field: 'packaging' as const, value: saved?.packaging ?? product.packaging ?? '' }];
    }
    return ORDER_FIELDS.flatMap(field => {
      const value = saved?.[field];
      return value === undefined ? [] : [{ productId: product.id, field, value }];
    });
  });
};

export interface RestoreSummary {
  createdCount: number;
  // Produits créés par l'import qui ont reçu des données depuis (ventes, liaisons, stock).
  createdWithDataCount: number;
}

export const summarizeRestore = (
  products: ProductWithHistory[],
  orderLineStates: Record<string, OrderLineState | undefined>,
  journal: ImportJournal,
): RestoreSummary => {
  const ids = new Set(journal.createdProductIds);
  const created = products.filter(product => ids.has(product.id));
  const hasData = (product: ProductWithHistory): boolean => {
    const state = orderLineStates[product.id];
    return Object.keys(product.salesHistory ?? {}).length > 0
      || Object.keys((product as { ratioImportLinks?: object }).ratioImportLinks ?? {}).length > 0
      || Number(state?.stock || 0) !== 0 || Number(state?.upcomingDelivery || 0) !== 0 || Number(state?.targetStock || 0) !== 0;
  };
  return { createdCount: created.length, createdWithDataCount: created.filter(hasData).length };
};

// Un produit supprimé à la main est aussi effacé du journal : « Revenir à la trame d'avant » ne le fait pas
// réapparaître et ses ventes ne restent pas sauvegardées.
export const purgeFromImportJournal = (journal: ImportJournal, productIds: string[]): ImportJournal => {
  const gone = new Set(productIds);
  return {
    ...journal,
    previousRows: journal.previousRows?.filter(row => !row.productId || !gone.has(row.productId)) ?? null,
    touchedProducts: journal.touchedProducts.filter(product => !gone.has(product.id)),
    createdProductIds: journal.createdProductIds.filter(id => !gone.has(id)),
    orderStates: Object.fromEntries(Object.entries(journal.orderStates).filter(([id]) => !gone.has(id))),
    supplierProductOrder: journal.supplierProductOrder.filter(id => !gone.has(id)),
  };
};
