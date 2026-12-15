// =============================================================
// utils/orderTemplateImportTarget.ts
// Fournisseur qui reçoit un PDF de trame importé. Le fournisseur est toujours décidé ici et transmis
// explicitement à tout le flux d'import : il ne dépend jamais de l'onglet fournisseur partagé avec
// Calcul vente ratio. Module pur, sans écriture.
// =============================================================

import type { ColumnRole, StoredColumnMapping } from './orderTemplateColumnRoles';
import { applyStoredMapping } from './orderTemplateColumnRoles';
import {
  checkChosenSupplier,
  recognizeTemplateSupplier,
  type SupplierRecognitionInput,
  type SupplierScore,
} from './orderTemplateSupplierRecognition';

export type ImportTargetDecision =
  // Réimport depuis la trame d'un fournisseur déjà ouverte : aucune reconnaissance.
  | { kind: 'forced'; supplierId: string }
  // Reconnu par le contenu du PDF.
  | { kind: 'recognized'; supplierId: string; ranking: SupplierScore[] }
  // Choisi à la main, sans contradiction avec le contenu.
  | { kind: 'chosen'; supplierId: string; ranking: SupplierScore[] }
  // Reconnaissance incertaine : demander le fournisseur.
  | { kind: 'ask'; ranking: SupplierScore[] }
  // Choisi à la main mais le contenu est celui d'un autre : rien n'est importé.
  | {
    kind: 'alert';
    chosenSupplierId: string;
    recognizedSupplierId: string;
    chosenCoverage: number;
    ranking: SupplierScore[];
  };

export interface ImportTargetInput extends SupplierRecognitionInput {
  forcedSupplierId?: string;
  chosenSupplierId?: string;
}

export const resolveImportTarget = (input: ImportTargetInput): ImportTargetDecision => {
  if (input.forcedSupplierId) return { kind: 'forced', supplierId: input.forcedSupplierId };
  if (input.chosenSupplierId) {
    const check = checkChosenSupplier(input, input.chosenSupplierId);
    if (check.kind === 'alert') {
      return {
        kind: 'alert',
        chosenSupplierId: input.chosenSupplierId,
        recognizedSupplierId: check.recognizedSupplierId,
        chosenCoverage: check.chosenCoverage,
        ranking: check.ranking,
      };
    }
    return { kind: 'chosen', supplierId: input.chosenSupplierId, ranking: check.ranking };
  }
  const recognition = recognizeTemplateSupplier(input);
  if (recognition.verdict === 'recognized') {
    return { kind: 'recognized', supplierId: recognition.supplierId, ranking: recognition.ranking };
  }
  return { kind: 'ask', ranking: recognition.ranking };
};

// Rôles de colonnes mémorisés applicables aux intitulés du PDF, sans doublon. Plusieurs fournisseurs
// peuvent mémoriser des rôles différents pour les mêmes intitulés : la reconnaissance du fournisseur
// départage ensuite ces jeux de rôles.
export const collectStoredRoleSets = (
  storedBySupplier: Record<string, StoredColumnMapping | null>,
  headerTexts: string[],
  fallbackRoles: ColumnRole[],
): ColumnRole[][] => {
  const seen = new Set<string>();
  const sets: ColumnRole[][] = [];
  Object.keys(storedBySupplier).forEach(supplierId => {
    const roles = applyStoredMapping(storedBySupplier[supplierId], headerTexts, fallbackRoles);
    if (!roles) return;
    const key = roles.join('|');
    if (seen.has(key)) return;
    seen.add(key);
    sets.push(roles);
  });
  return sets;
};
