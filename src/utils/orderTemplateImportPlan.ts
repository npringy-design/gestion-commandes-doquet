// =============================================================
// utils/orderTemplateImportPlan.ts
// Plan d'enregistrement unique d'un import de trame : la nouvelle trame, les produits créés, modifiés,
// retirés ou gardés. Le plan est construit entièrement en mémoire ; rien n'est écrit ici.
//
// Le plan ne passe PAS par la synchronisation de l'ancien enregistrement : celle-ci ignore une ligne au
// même article et relie par nom ou alias une ligne sans produit. Ici :
//  - « Nouveau produit » crée toujours un nouveau produit, même si un produit porte déjà ce nom ;
//  - une ligne du PDF n'est jamais écartée en silence : lignes enregistrées + doublons ignorés = lignes lues,
//    moins les lignes sans article vérifiées, plus les lignes gardées ; sinon l'enregistrement est bloqué ;
//  - les produits reliés gardent leur identifiant (donc historique, ratio, stock et liaison d'inventaire) ;
//    seules leurs unités changent, et seulement si le PDF en donne une qui diffère (normalizeUnitName).
// =============================================================

import type { ProductWithHistory } from '../data';
import type { OrderTemplateRow } from '../types';
import {
  keepRemovedProductsInTemplate,
  normalizeTemplateProductName,
  parseTemplatePackagingQuantity,
  type OrderTemplateSyncResult,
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
  // Produits non reliés que l'utilisateur garde dans la trame.
  keptProductIds: string[];
  makeProductId: (index: number) => string;
  makeRowId: (index: number) => string;
  // Toutes les lignes lues dans le PDF, dont `noArticleRowCount` sans article (absentes de `lines`).
  readRowCount: number;
  noArticleRowCount: number;
  unmatchedPageCount: number;
  // « J'ai vérifié ces lignes ».
  skippedChecked: boolean;
}

export interface ImportPlan {
  supplierId: string;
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
  // Le nombre de lignes de la trame ne correspond pas aux lignes lues plus les lignes gardées.
  rowCountMismatch: boolean;
  // Lignes sans article ou pages non reconnues que l'utilisateur n'a pas vérifiées.
  unconfirmedSkipped?: boolean;
}

export type ImportPlanResult =
  | { ok: true; plan: ImportPlan }
  | { ok: false; blocked: ImportPlanBlock };

export const buildImportPlan = (input: ImportPlanInput): ImportPlanResult => {
  const supplierProducts = input.products.filter(product => String(product.supplierId || '') === input.supplierId);
  const productsById = new Map(supplierProducts.map(product => [product.id, product]));

  if ((input.noArticleRowCount > 0 || input.unmatchedPageCount > 0) && !input.skippedChecked) {
    return {
      ok: false,
      blocked: { unresolvedLineIndexes: [], duplicateProductIds: [], rowCountMismatch: false, unconfirmedSkipped: true },
    };
  }

  const unresolvedLineIndexes: number[] = [];
  const linkedCount = new Map<string, number>();
  const filledLines: number[] = [];
  let skippedCount = 0;
  input.lines.forEach((line, lineIndex) => {
    if (normalizeTemplateProductName(line.article) === '') return;
    const link = input.links[lineIndex];
    if (link?.kind === 'skip') { skippedCount += 1; return; }
    filledLines.push(lineIndex);
    if (link === undefined) { unresolvedLineIndexes.push(lineIndex); return; }
    if (link.kind === 'product' && productsById.has(link.productId)) {
      linkedCount.set(link.productId, (linkedCount.get(link.productId) ?? 0) + 1);
    }
  });
  const duplicateProductIds = Array.from(linkedCount.entries()).filter(([, count]) => count > 1).map(([id]) => id);
  if (unresolvedLineIndexes.length > 0 || duplicateProductIds.length > 0) {
    return { ok: false, blocked: { unresolvedLineIndexes, duplicateProductIds, rowCountMismatch: false } };
  }

  const linkedRows: OrderTemplateRow[] = [];
  const updates: OrderTemplateSyncResult['updates'] = [];
  const creations: ProductWithHistory[] = [];

  filledLines.forEach(lineIndex => {
    const line = input.lines[lineIndex];
    const link = input.links[lineIndex] as LineLink;
    const article = normalizeTemplateProductName(line.article);
    const product = link.kind === 'product' ? productsById.get(link.productId) : undefined;
    const base = {
      id: input.makeRowId(lineIndex),
      sourceCode: line.code || undefined,
      origin: 'pdf' as const,
      article,
    };

    if (product) {
      // Une unité absente du PDF reste celle du produit : ni la trame ni le produit ne la perdent.
      const storageUnit = hasUnit(line.storageUnit) ? (line.storageUnit as string).trim() : (product.storageUnit ?? '');
      const packagingUnit = hasUnit(line.packagingUnit) ? (line.packagingUnit as string).trim() : (product.packagingUnit ?? '');
      if (!sameUnit(storageUnit, product.storageUnit) || !sameUnit(packagingUnit, product.packagingUnit)) {
        updates.push({
          id: product.id,
          storageUnit: storageUnit || undefined,
          packagingUnit,
          packaging: parseTemplatePackagingQuantity(packagingUnit),
        });
      }
      linkedRows.push({ ...base, productId: product.id, storageUnit, packagingUnit });
      return;
    }

    // « Nouveau produit » : toujours un nouveau produit, jamais relié à un produit du même nom.
    const storageUnit = (line.storageUnit ?? '').trim();
    const packagingUnit = (line.packagingUnit ?? '').trim();
    const id = input.makeProductId(lineIndex);
    creations.push({
      id,
      supplierId: input.supplierId,
      name: article,
      searchName: article,
      storageUnit: storageUnit || undefined,
      packagingUnit,
      packaging: parseTemplatePackagingQuantity(packagingUnit),
      defaultMargin: 0,
      salesHistory: {},
    });
    linkedRows.push({ ...base, productId: id, storageUnit, packagingUnit });
  });

  const linked = new Set(linkedRows.map(row => row.productId));
  const removals = supplierProducts.filter(product => !linked.has(product.id));
  const synced: OrderTemplateSyncResult = {
    linkedRows,
    updates,
    creations,
    removals,
    productIdsToOpen: creations.map(product => product.id),
    duplicateCount: 0,
  };
  const result = keepRemovedProductsInTemplate(synced, input.keptProductIds, input.products, input.supplierId);
  const keptNow = removals.filter(product => input.keptProductIds.includes(product.id));

  // Aucune ligne perdue : lignes lues, moins les lignes sans article vérifiées, plus les lignes gardées.
  if (result.linkedRows.length + skippedCount !== input.readRowCount - input.noArticleRowCount + keptNow.length) {
    return { ok: false, blocked: { unresolvedLineIndexes: [], duplicateProductIds: [], rowCountMismatch: true } };
  }

  return {
    ok: true,
    plan: {
      supplierId: input.supplierId,
      result,
      createdProductIds: result.creations.map(product => product.id),
      modifiedProductIds: result.updates.map(update => update.id),
      removedProductIds: result.removals.map(product => product.id),
      keptProductIds: keptNow.map(product => product.id),
    },
  };
};
