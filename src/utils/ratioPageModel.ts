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
import { cleanImportName, getAliasKeys, getNameGrammage, parseAliases } from './ratioImportNames';
import { getImportCandidates, getRatioImportLink, type ReconcilableProduct } from './ratioImportMatching';
import { isRatioAliasAutomatic, isRatioLinkReady, type RatioLinkReadinessProduct } from './ratioReadiness';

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

// -------------------------------------------------------------
// Cartes « À vérifier » : une carte par produit non Prêt (mêmes produits que le badge du fournisseur).
// Cinq types :
// - proposal         : noms proches proposés dans l'import ;
// - noClose          : aucun nom proche (choisir un nom ou « Pas vendu ce mois ») ;
// - autoRename       : liaison posée par le système, à valider (ancien nom du mois précédent à côté) ;
// - systemNoMovement : « pas vendu » posé par le système (produit absent de l'import) ;
// - conversion       : conversion d'unité à saisir ou à confirmer. Si le nom doit aussi être validé,
//                      la carte demande d'abord le nom ; elle passe ensuite à la conversion (même produit,
//                      même place dans la liste).
// L'ordre des cartes est celui des produits reçus (ordre de la page de commande).
// -------------------------------------------------------------

export type ReviewCardKind = 'proposal' | 'noClose' | 'autoRename' | 'systemNoMovement' | 'conversion';

export interface ReviewCandidate {
  name: string;
  grammageDiffers: boolean;
  // previous : nom que l'utilisateur vient de retirer ; system : nom retenu par le système ;
  // lastMonth : nom reconnu le mois précédent.
  tag?: 'previous' | 'system' | 'lastMonth';
  // Nom déjà relié à un autre produit : proposé quand même, avec la mention « Déjà relié à … ».
  claimedBy?: string;
  // Le produit qui le détient est chez le même fournisseur : la liaison est refusée (un nom par produit).
  claimedSameSupplier?: boolean;
}

export interface ReviewCard {
  kind: ReviewCardKind;
  productId: string;
  productName: string;
  expectedName: string;
  candidates: ReviewCandidate[];
  // Renommage automatique : ancien nom reconnu (mois précédent) et nom retenu par le système.
  previousName?: string;
  systemName?: string;
  unitLabel: string;
  currentDivisor?: number;
}

interface BuildReviewCardsArgs<P extends ReconcilableProduct> {
  // Produits visibles du fournisseur, dans l'ordre de la page.
  products: P[];
  // Tous les produits (noms déjà pris par un autre produit).
  allProducts: P[];
  month: string;
  csvByMonth: Record<string, string>;
  // Mois dans l'ordre du calendrier, pour retrouver le mois précédent.
  months: readonly string[];
  isLegacyFrozen: (product: P) => boolean;
}

// Nom reconnu avant celui que le système vient de retenir : lien d'un autre mois, sinon le dernier
// autre nom enregistré sur le produit (un renommage ajoute le nouveau nom après l'ancien).
const findPreviousName = (
  product: ReconcilableProduct,
  month: string,
  months: readonly string[],
  currentKey: string,
): string | undefined => {
  const index = months.indexOf(month);
  if (index >= 0 && months.length > 0) {
    for (let step = 1; step < months.length; step++) {
      const other = months[(index - step + months.length) % months.length];
      const alias = product.ratioImportLinks?.[other]?.alias;
      if (alias && cleanImportName(alias) !== currentKey) return alias;
    }
  }
  const others = parseAliases(product.searchName).filter(alias => cleanImportName(alias) !== currentKey);
  return others[others.length - 1];
};

export const buildReviewCards = <P extends ReconcilableProduct>({
  products,
  allProducts,
  month,
  csvByMonth,
  months,
  isLegacyFrozen,
}: BuildReviewCardsArgs<P>): ReviewCard[] => {
  const csv = csvByMonth[month];
  if (!month || !csv) return [];
  const rows = readImportRows(csv);
  const rowByKey = new Map(rows.map(row => [row.key, row]));
  // Produit qui détient déjà ce nom de l'import (tous fournisseurs : le rapprochement réserve le nom
  // au premier produit qui le porte).
  const holderOf = (key: string, product: P): P | undefined => allProducts.find(other => (
    other.id !== product.id && getAliasKeys(other.searchName).has(key)
  ));
  const annotate = (candidate: ReviewCandidate, product: P): ReviewCandidate => {
    const holder = holderOf(cleanImportName(candidate.name), product);
    if (!holder) return candidate;
    return {
      ...candidate,
      claimedBy: holder.name || holder.searchName,
      claimedSameSupplier: String(holder.supplierId || 'doquet') === String(product.supplierId || 'doquet'),
    };
  };

  const cards: ReviewCard[] = [];
  products.forEach((product) => {
    if (isLegacyFrozen(product) || isRatioLinkReady(product, month)) return;

    const link = getRatioImportLink(product, month);
    const aliases = parseAliases(product.searchName);
    const expectedName = aliases[aliases.length - 1] ?? product.searchName;
    const base = {
      productId: product.id,
      productName: product.name || expectedName,
      expectedName,
      unitLabel: getUnitConversionLabel(csv, product),
    };


    const hasLinkedAlias = link?.alias !== undefined && (
      link.status === 'auto' || link.status === 'ok' || link.status === 'divisorToConfirm'
    );
    if (hasLinkedAlias) {
      const aliasKey = cleanImportName(link.alias ?? '');
      const aliasNeedsCheck = link.status === 'auto'
        || (isRatioAliasAutomatic(product, link.alias) && aliasKey !== cleanImportName(product.name ?? ''));
      if (aliasNeedsCheck) {
        const systemName = rowByKey.get(aliasKey)?.name ?? link.alias ?? '';
        const previousName = findPreviousName(product, month, months, aliasKey);
        const previousKey = previousName ? cleanImportName(previousName) : '';
        const previousRow = previousKey ? rowByKey.get(previousKey) : undefined;
        const candidates: ReviewCandidate[] = [{ name: systemName, grammageDiffers: false, tag: 'system' }];
        if (previousRow) {
          candidates.push(annotate({ name: previousRow.name, grammageDiffers: false, tag: 'lastMonth' }, product));
        }
        cards.push({ ...base, kind: 'autoRename', candidates, previousName, systemName });
        return;
      }
      const divisor = Number(product.importDivisor);
      cards.push({
        ...base,
        kind: 'conversion',
        candidates: [],
        currentDivisor: Number.isFinite(divisor) && divisor > 0 ? divisor : undefined,
      });
      return;
    }

    // Propositions de l'import, y compris les noms déjà reliés à un autre produit (affichés avec la
    // mention « Déjà relié à … », après les noms libres). Même recherche pour « pas vendu » posé par le
    // système : un produit absent est souvent vendu sous un nouveau nom. Le nom retiré en dernier passe en premier.
    const found = getImportCandidates(product, month, [], csvByMonth);
    const ownKeys = getAliasKeys(product.searchName);
    const raw: ReviewCandidate[] = [
      ...found.same.map(name => ({ name, grammageDiffers: false })),
      ...found.near.map(name => ({ name, grammageDiffers: true })),
      ...found.similar.map(name => ({
        name,
        grammageDiffers: getNameGrammage(name) !== getNameGrammage(expectedName),
      })),
    ].filter(candidate => !ownKeys.has(cleanImportName(candidate.name)));
    const annotated = raw.map(candidate => annotate(candidate, product));
    const candidates = [...annotated.filter(c => !c.claimedBy), ...annotated.filter(c => c.claimedBy)];
    const previousKey = link?.alias ? cleanImportName(link.alias) : '';
    const previousRow = previousKey && !ownKeys.has(previousKey) ? rowByKey.get(previousKey) : undefined;
    const ordered: ReviewCandidate[] = previousRow
      ? [
        annotate({ name: previousRow.name, grammageDiffers: false, tag: 'previous' }, product),
        ...candidates.filter(candidate => cleanImportName(candidate.name) !== previousKey),
      ]
      : candidates;
    const kind: ReviewCardKind = link?.status === 'noMovement'
      ? 'systemNoMovement'
      : ordered.length > 0 ? 'proposal' : 'noClose';
    cards.push({ ...base, kind, candidates: ordered });
  });
  return cards;
};
