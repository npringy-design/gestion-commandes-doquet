// Confort de la page Calcul vente ratio (affichage uniquement, aucune règle métier) :
// « Annuler » après un geste, « Fournisseur suivant », proposition mise en avant pour la touche Entrée.
import { cleanImportName } from './ratioImportNames';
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

export const buildBatchMessage = (count: number): string => (
  count > 1 ? `${count} propositions validées` : '1 proposition validée'
);

// Déplace un nom d'un produit à l'autre (même fournisseur) : l'ancien détenteur repasse à vérifier, le nouveau relie le nom.
// `release` et `link` sont les gestes du modèle (retrait d'un nom, validation d'un nom) ; seuls ces deux produits changent.
export const moveAliasBetweenProducts = <P extends { id: string }>(
  products: P[],
  fromProductId: string,
  toProductId: string,
  release: (product: P) => P,
  link: (product: P) => P,
): P[] => products.map((product) => {
  if (product.id === fromProductId) return release(product);
  if (product.id === toProductId) return link(product);
  return product;
});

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

// Proposition affichée sur la ligne : la première qui n'est pas un « choix précédent » (nom retiré à la main
// par l'utilisateur, donc rejeté : il n'apparaît que dans la liste « Changer »).
export const getMainCandidate = (card: ReviewCard): ReviewCandidate | undefined => (
  card.kind === 'conversion' ? undefined : card.candidates.find(candidate => candidate.tag !== 'previous')
);

// Proposition sûre d'une ligne (bouton « Valider », Entrée, lot) : sans écart de grammage et pas déjà reliée
// à un autre produit. Sinon aucune : la ligne est douteuse et rien ne la valide d'un geste.
export const getBestCandidate = (card: ReviewCard): ReviewCandidate | undefined => {
  const main = getMainCandidate(card);
  return main && !main.claimedBy && !main.grammageDiffers && isSelectable(main) ? main : undefined;
};

export interface SafeProposal {
  productId: string;
  name: string;
}

// Propositions sûres du fournisseur et du mois affichés, dans l'ordre de la page. Le nombre est exactement celui
// des produits qui passeront Prêt : une ligne dont la validation laisse une conversion à confirmer n'est pas comptée. Un même nom du fichier
// n'est proposé qu'une fois : le premier produit le prend, les autres restent à vérifier.
export const getSafeProposals = (
  cards: ReviewCard[],
  // Vrai si valider ce nom rend vraiment le produit Prêt (sinon il reste à vérifier, par exemple pour une conversion).
  willBecomeReady: (productId: string, name: string) => boolean = () => true,
): SafeProposal[] => {
  const taken = new Set<string>();
  const proposals: SafeProposal[] = [];
  cards.forEach((card) => {
    const best = getBestCandidate(card);
    if (!best || !willBecomeReady(card.productId, best.name)) return;
    const key = cleanImportName(best.name);
    if (taken.has(key)) return;
    taken.add(key);
    proposals.push({ productId: card.productId, name: best.name });
  });
  return proposals;
};

// Annulation d'un lot : les copies complètes d'avant, remises toutes ensemble.
export interface RatioBatchUndo<P extends { id: string }> {
  token: number;
  befores: P[];
  message: string;
}

export const createBatchUndo = <P extends { id: string }>(token: number, befores: P[], message: string): RatioBatchUndo<P> => ({
  token,
  befores,
  message,
});

export const restoreProductsFromUndo = <P extends { id: string }>(products: P[], befores: P[]): P[] => {
  const byId = new Map(befores.map(product => [product.id, product]));
  return products.map(product => byId.get(product.id) ?? product);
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
