// =============================================================
// utils/orderTemplateSupplierStatus.ts
// État de la trame de chaque fournisseur pour l'écran « Trames de commande » :
//  - noTemplate : aucune trame enregistrée, ou trame enregistrée vide ;
//  - toReimport : au moins une ligne vers un produit d'un autre fournisseur, vers un produit
//                 supprimé ou inconnu, ou sans produit ;
//  - upToDate   : le reste.
// Module pur : aucune écriture.
// =============================================================

import type { OrderTemplateRow } from '../types';

export type TemplateSupplierState = 'toReimport' | 'noTemplate' | 'upToDate';

export interface StatusProduct {
  id: string;
  supplierId?: string;
}

export interface TemplateSupplierStatus {
  supplierId: string;
  productCount: number;
  rowCount: number;
  state: TemplateSupplierState;
  issues: {
    otherSupplier: number;
    deletedOrUnknownProduct: number;
    withoutProduct: number;
  };
}

export const getTemplateSupplierStatus = (input: {
  supplierId: string;
  // Liste reconstruite par l'application.
  products: StatusProduct[];
  templatesBySupplier: Record<string, OrderTemplateRow[] | undefined>;
}): TemplateSupplierStatus => {
  const { supplierId, products, templatesBySupplier } = input;
  const productsById = new Map(products.map(product => [product.id, product]));
  const productCount = products.filter(product => String(product.supplierId ?? '') === supplierId).length;
  const saved = templatesBySupplier[supplierId];
  const issues = { otherSupplier: 0, deletedOrUnknownProduct: 0, withoutProduct: 0 };
  if (!Array.isArray(saved) || saved.length === 0) {
    return { supplierId, productCount, rowCount: 0, state: 'noTemplate', issues };
  }
  saved.forEach(row => {
    if (!row.productId) { issues.withoutProduct += 1; return; }
    const owner = productsById.get(row.productId);
    if (!owner) issues.deletedOrUnknownProduct += 1;
    else if (String(owner.supplierId ?? '') !== supplierId) issues.otherSupplier += 1;
  });
  const hasIssue = issues.otherSupplier + issues.deletedOrUnknownProduct + issues.withoutProduct > 0;
  return { supplierId, productCount, rowCount: saved.length, state: hasIssue ? 'toReimport' : 'upToDate', issues };
};

const STATE_ORDER: Record<TemplateSupplierState, number> = { toReimport: 0, noTemplate: 1, upToDate: 2 };

// Ceux à traiter en premier ; l'ordre d'entrée (ordre des paramètres) est conservé à état égal.
export const sortTemplateSupplierStatuses = (statuses: TemplateSupplierStatus[]): TemplateSupplierStatus[] => (
  statuses
    .map((status, index) => ({ status, index }))
    .sort((left, right) => (
      STATE_ORDER[left.status.state] - STATE_ORDER[right.status.state] || left.index - right.index
    ))
    .map(item => item.status)
);

// Boutons d'une ligne fournisseur : « Voir la trame » dès qu'il y a des produits ou une trame,
// « Vider la trame » aussi : elle supprime les produits du fournisseur et ses lignes.
export const getTemplateRowActions = (status: Pick<TemplateSupplierStatus, 'productCount' | 'rowCount'>) => ({
  canView: status.productCount > 0 || status.rowCount > 0,
  canClear: status.productCount > 0 || status.rowCount > 0,
});

// Lignes d'un fournisseur vidées (trame vide voulue, jamais reconstruite depuis les produits). La suppression
// des produits est faite par l'appelant.
export const clearSupplierTemplate = (
  templatesBySupplier: Record<string, OrderTemplateRow[]>,
  supplierId: string,
): Record<string, OrderTemplateRow[]> => ({ ...templatesBySupplier, [supplierId]: [] });
