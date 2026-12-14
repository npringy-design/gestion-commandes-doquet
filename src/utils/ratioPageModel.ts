// =============================================================
// utils/ratioPageModel.ts
// Modèle d'affichage de Calcul vente ratio : état d'une ligne produit pour un mois et
// comptes par fournisseur. Fonctions pures : aucune lecture d'état, aucune écriture.
//
// Deux états seulement pour un mois : « Prêt » (liaison validée, règle de ratioReadiness)
// et « À vérifier ». Un ancien mois figé (ancien figé fournisseur sans surcharge du produit)
// reste protégé : état à part, avec un « Défiger » par produit.
// =============================================================

import { readImportRows } from './csvHelpers';
import { getAliasKeys } from './ratioImportNames';
import { isRatioLinkReady, type RatioLinkReadinessProduct } from './ratioReadiness';

export type RatioRowState = 'legacyFrozen' | 'ready' | 'toReview';

export const getRatioRowState = (
  product: RatioLinkReadinessProduct,
  month: string,
  legacyFrozen: boolean,
): RatioRowState => {
  if (legacyFrozen) return 'legacyFrozen';
  return isRatioLinkReady(product, month) ? 'ready' : 'toReview';
};

export interface RatioStateCounts {
  total: number;
  ready: number;
  toReview: number;
  legacyFrozen: number;
}

export const countRatioStates = <P extends RatioLinkReadinessProduct & { id: string }>(
  products: P[],
  month: string,
  isLegacyFrozen: (product: P) => boolean,
): RatioStateCounts => {
  const counts: RatioStateCounts = { total: products.length, ready: 0, toReview: 0, legacyFrozen: 0 };
  products.forEach((product) => {
    const state = getRatioRowState(product, month, isLegacyFrozen(product));
    if (state === 'ready') counts.ready++;
    else if (state === 'toReview') counts.toReview++;
    else counts.legacyFrozen++;
  });
  return counts;
};

// Unités affichées telles que l'import et le produit les donnent, sans règle propre à une unité.
const stripUnitArticle = (unit: string): string => unit.trim().replace(/^(?:au|à la|a la|à l'|a l'|par)\s+/i, '');

// « kg → pièce », « L → bouteille » : unité du fichier d'import → unité du produit.
export const getUnitConversionLabel = (
  csv: string | undefined,
  product: { searchName: string; storageUnit?: string },
): string => {
  const productUnit = stripUnitArticle(product.storageUnit ?? '');
  let importUnit = '';
  if (csv) {
    const keys = getAliasKeys(product.searchName);
    const row = readImportRows(csv).find((candidate) => keys.has(candidate.key) && candidate.stockUnit.trim() !== '');
    importUnit = stripUnitArticle(row?.stockUnit ?? '');
  }
  if (importUnit && productUnit) return `Conversion d'unité (${importUnit} → ${productUnit})`;
  if (importUnit) return `Conversion d'unité (${importUnit} → unité du produit)`;
  if (productUnit) return `Conversion d'unité (unité du fichier → ${productUnit})`;
  return "Conversion d'unité";
};
