// Confort de la page Calcul vente ratio (affichage uniquement, aucune règle métier) :
// « Annuler » après un geste, « Fournisseur suivant », proposition mise en avant pour la touche Entrée.
import type { ReviewCard, ReviewCandidate } from './ratioPageModel';

// Durée pendant laquelle « Annuler » reste proposé.
export const UNDO_DELAY_MS = 8000;

export type RatioGestureKind = 'alias' | 'noMovement' | 'divisor';

// Ce qu'il faut pour remettre le produit exactement comme avant le geste : sa copie complète.
export interface RatioUndoEntry<P extends { id: string }> {
  token: number;
  productId: string;
  before: P;
  message: string;
}

export const buildUndoMessage = (productName: string, kind: RatioGestureKind, importName?: string): string => {
  if (kind === 'alias') return `${productName} relié à ${importName ?? ''}`.trim();
  if (kind === 'noMovement') return `${productName} : pas vendu ce mois`;
  return `${productName} : conversion enregistrée`;
};

export const createUndoEntry = <P extends { id: string }>(
  token: number,
  before: P,
  message: string,
): RatioUndoEntry<P> => ({ token, productId: before.id, before, message });

// Remet la copie d'avant à la place du produit ; tous les autres produits restent les mêmes objets.
export const restoreProductFromUndo = <P extends { id: string }>(
  products: P[],
  entry: Pick<RatioUndoEntry<P>, 'productId' | 'before'>,
): P[] => products.map(product => (product.id === entry.productId ? entry.before : product));

// Une proposition peut être validée si le nom n'est pas déjà pris par un autre produit du même fournisseur.
const isSelectable = (candidate: ReviewCandidate) => candidate.claimedSameSupplier !== true;

// Proposition mise en avant d'une carte (vert, coche, touche Entrée) : la première, seulement si elle est sûre :
// sans écart de grammage, pas déjà reliée à un autre produit et pas un « choix précédent » retiré à la main. Sinon aucune : tout reste en contour.
export const getBestCandidate = (card: ReviewCard): ReviewCandidate | undefined => {
  if (card.kind === 'conversion') return undefined;
  const first = card.candidates[0];
  // « Choix précédent » : nom retiré à la main par l'utilisateur, donc rejeté ; jamais mis en avant.
  if (first?.tag === 'previous') return undefined;
  return first && !first.claimedBy && !first.grammageDiffers && isSelectable(first) ? first : undefined;
};

export interface SupplierReviewTab {
  id: string;
  label: string;
  toReview: number;
}

// Prochain fournisseur (dans l'ordre des onglets, en repartant du début) qui a encore des produits à vérifier.
export const getNextSupplierToReview = (
  tabs: SupplierReviewTab[],
  currentId: string,
): SupplierReviewTab | undefined => {
  const start = tabs.findIndex(tab => tab.id === currentId);
  for (let step = 1; step < tabs.length; step += 1) {
    const tab = tabs[(Math.max(start, 0) + step) % tabs.length];
    if (tab.toReview > 0) return tab;
  }
  return undefined;
};
