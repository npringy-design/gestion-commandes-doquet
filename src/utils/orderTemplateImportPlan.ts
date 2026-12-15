// =============================================================
// utils/orderTemplateImportPlan.ts
// Plan d'enregistrement unique d'un import de trame : la nouvelle trame, les produits créés, modifiés,
// retirés ou gardés. Le plan est construit entièrement en mémoire ; rien n'est écrit ici.
// Les produits reliés gardent leur identifiant (donc historique, ratio, stock et liaison d'inventaire) :
// seules leurs unités changent, et seulement si le PDF en donne une qui diffère (comparaison avec
// normalizeUnitName). Les produits inchangés ne sont jamais réécrits.
// =============================================================

import type { ProductWithHistory } from '../data';
import type { OrderTemplateRow } from '../types';
import {
  keepRemovedProductsInTemplate,
  synchronizeOrderTemplateProducts,
  type OrderTemplateSyncResult,
  type ProductUpdate,
} from './orderTemplateCatalog';
import { hasUnit, sameUnit, type LineLink } from './orderTemplateImportDiff';
import type { ImportedTemplateLine } from './orderTemplateProductMatching';

export interface ImportPlanInput {
  supplierId: string;
  lines: ImportedTemplateLine[];
  // Un lien par ligne du PDF ; undefined = question restée sans réponse.
  links: Array<LineLink | undefined>;
  // Tous les produits du site (liste reconstruite).
  products: ProductWithHistory[];
  // Produits retirés par le PDF que l'utilisateur garde.
  keptProductIds: string[];
  makeProductId: (index: number) => string;
  makeRowId: (index: number) => string;
}

export interface ImportPlan {
  supplierId: string;
  // Résultat final : nouvelle trame (linkedRows), créations, mises à jour (modifiés seulement),
  // suppressions (retirés non gardés).
  result: OrderTemplateSyncResult;
  createdProductIds: string[];
  modifiedProductIds: string[];
  removedProductIds: string[];
  keptProductIds: string[];
}

export interface ImportPlanBlock {
  unresolvedLineIndexes: number[];
  // Produits auxquels deux lignes du PDF (ou plus) sont reliées : jamais écarter une ligne en silence.
  duplicateProductIds: string[];
}

export type ImportPlanResult =
  | { ok: true; plan: ImportPlan }
  | { ok: false; blocked: ImportPlanBlock };

export const buildImportPlan = (input: ImportPlanInput): ImportPlanResult => {
  const supplierProducts = input.products.filter(product => String(product.supplierId || '') === input.supplierId);
  const productsById = new Map(supplierProducts.map(product => [product.id, product]));

  const unresolvedLineIndexes: number[] = [];
  const linkedCount = new Map<string, number>();
  const rows: OrderTemplateRow[] = [];
  const rowProducts: Array<ProductWithHistory | undefined> = [];

  input.lines.forEach((line, lineIndex) => {
    if (line.article.trim() === '') return;
    const link = input.links[lineIndex];
    if (link === undefined) { unresolvedLineIndexes.push(lineIndex); return; }
    const product = link.kind === 'product' ? productsById.get(link.productId) : undefined;
    if (product) linkedCount.set(product.id, (linkedCount.get(product.id) ?? 0) + 1);
    rowProducts.push(product);
    rows.push({
      id: input.makeRowId(lineIndex),
      productId: product?.id,
      sourceCode: line.code || undefined,
      article: line.article,
      storageUnit: line.storageUnit ?? '',
      packagingUnit: line.packagingUnit ?? '',
    });
  });

  const duplicateProductIds = Array.from(linkedCount.entries()).filter(([, count]) => count > 1).map(([id]) => id);
  if (unresolvedLineIndexes.length > 0 || duplicateProductIds.length > 0) {
    return { ok: false, blocked: { unresolvedLineIndexes, duplicateProductIds } };
  }

  // Une unité absente du PDF reste celle du produit : ni la trame ni le produit ne la perdent.
  const preparedRows = rows.map((row, index) => {
    const product = rowProducts[index];
    if (!product) return row;
    return {
      ...row,
      storageUnit: hasUnit(row.storageUnit) ? row.storageUnit : (product.storageUnit ?? ''),
      packagingUnit: hasUnit(row.packagingUnit) ? row.packagingUnit : (product.packagingUnit ?? ''),
    };
  });

  const synced = synchronizeOrderTemplateProducts({
    rows: preparedRows,
    products: input.products,
    supplierId: input.supplierId,
    makeProductId: input.makeProductId,
  });

  // Mises à jour : seulement les produits dont une unité change vraiment.
  const modifiedUpdates: ProductUpdate[] = synced.updates.filter(update => {
    const existing = productsById.get(update.id);
    if (!existing) return false;
    return !sameUnit(update.storageUnit, existing.storageUnit) || !sameUnit(update.packagingUnit, existing.packagingUnit);
  });

  const withModified: OrderTemplateSyncResult = { ...synced, updates: modifiedUpdates };
  const kept = new Set(input.keptProductIds);
  const keptNow = synced.removals.filter(product => kept.has(product.id)).map(product => product.id);
  const result = keepRemovedProductsInTemplate(withModified, input.keptProductIds, input.products, input.supplierId);

  return {
    ok: true,
    plan: {
      supplierId: input.supplierId,
      result,
      createdProductIds: result.creations.map(product => product.id),
      modifiedProductIds: result.updates.map(update => update.id),
      removedProductIds: result.removals.map(product => product.id),
      keptProductIds: keptNow,
    },
  };
};
