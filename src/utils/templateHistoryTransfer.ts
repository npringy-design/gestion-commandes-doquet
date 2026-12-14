// =============================================================
// utils/templateHistoryTransfer.ts
// Reprise d'historique à l'enregistrement d'une trame : quand un article
// renommé dans la trame crée un nouveau produit et supprime l'ancien, on
// propose de transférer l'historique de l'ancien vers le nouveau.
// Fonctions pures : rien n'est repris sans choix explicite de l'utilisateur.
// =============================================================

import type { ProductWithHistory } from '../data';
import {
  cleanImportName,
  compareImportNames,
  getNameSimilarity,
  parseAliases,
} from './ratioImportNames';

export interface HistoryTransferProposal {
  removedId: string;
  createdId: string;
  score: number;
}

export interface HistoryTransfer {
  removedId: string;
  createdId: string;
}

// Nouveau produit dont un produit existant du même fournisseur porte déjà un alias proche.
export interface ProbableDuplicate {
  createdId: string;
  existingId: string;
  alias: string;
}

export interface TemplateChangeAnalysis {
  proposals: HistoryTransferProposal[];
  duplicates: ProbableDuplicate[];
}

type TransferableProduct = ProductWithHistory & {
  ratioSnapshots?: Record<string, unknown>;
};

const hasDivisor = (product: ProductWithHistory): boolean =>
  product.importDivisor !== '' && product.importDivisor !== undefined && Number(product.importDivisor) > 0;

// Noms sous lesquels un produit peut être reconnu : son nom et ses alias d'import.
const namesOf = (product: ProductWithHistory): string[] => [
  product.name,
  ...parseAliases(product.searchName),
];

// Même score que les suggestions du rapprochement ratio (mots significatifs,
// emballages ignorés, grammage converti, grammage différent = éliminé).
// Deux noms identiques après nettoyage l'emportent toujours sur une simple proximité.
const IDENTICAL_NAME_BONUS = 10;

const bestScore = (left: ProductWithHistory, right: ProductWithHistory): number =>
  Math.max(0, ...namesOf(left).flatMap(a => namesOf(right).map(b => {
    const similarity = getNameSimilarity(a, b);
    return similarity > 0 && cleanImportName(a) === cleanImportName(b)
      ? similarity + IDENTICAL_NAME_BONUS
      : similarity;
  })));

export const analyzeTemplateChanges = ({
  removals,
  creations,
  keptProducts,
}: {
  removals: ProductWithHistory[];
  creations: ProductWithHistory[];
  keptProducts: ProductWithHistory[];
}): TemplateChangeAnalysis => {
  // Un produit supprimé ne peut reprendre qu'un seul nouveau produit, et inversement :
  // les meilleurs scores sont attribués en premier.
  const pairs = removals.flatMap(removed => creations.flatMap(created => {
    const score = bestScore(removed, created);
    return score > 0 ? [{ removedId: removed.id, createdId: created.id, score }] : [];
  })).sort((a, b) => b.score - a.score);

  const usedRemoved = new Set<string>();
  const usedCreated = new Set<string>();
  const proposals: HistoryTransferProposal[] = [];
  pairs.forEach(pair => {
    if (usedRemoved.has(pair.removedId) || usedCreated.has(pair.createdId)) return;
    usedRemoved.add(pair.removedId);
    usedCreated.add(pair.createdId);
    proposals.push(pair);
  });

  const duplicates: ProbableDuplicate[] = [];
  creations.forEach(created => {
    if (usedCreated.has(created.id)) return;
    const createdKey = cleanImportName(created.name);
    for (const existing of keptProducts) {
      const alias = parseAliases(existing.searchName).find(candidate => (
        cleanImportName(candidate) !== createdKey
        && (compareImportNames(candidate, created.name) === 'same' || getNameSimilarity(candidate, created.name) > 0)
      ));
      if (alias) {
        duplicates.push({ createdId: created.id, existingId: existing.id, alias });
        return;
      }
    }
  });

  return { proposals, duplicates };
};

// « Même produit, reprendre » : le nouveau produit reçoit l'historique des ventes,
// les snapshots figés, les alias, le diviseur et les statuts de liaison de l'ancien.
// Il garde son nom, son conditionnement et ses unités issus de la nouvelle trame.
export const transferProductHistory = (
  removed: ProductWithHistory,
  created: ProductWithHistory,
): ProductWithHistory => {
  const source = removed as TransferableProduct;
  const target: TransferableProduct = {
    ...created,
    salesHistory: { ...removed.salesHistory },
    searchName: removed.searchName.trim() ? removed.searchName : created.searchName,
    importDivisor: hasDivisor(removed) ? removed.importDivisor : created.importDivisor,
  };
  if (source.ratioSnapshots) target.ratioSnapshots = { ...source.ratioSnapshots };
  if (removed.ratioImportLinks) target.ratioImportLinks = { ...removed.ratioImportLinks };
  if (removed.ratioOrigins) target.ratioOrigins = { ...removed.ratioOrigins };
  return target;
};
