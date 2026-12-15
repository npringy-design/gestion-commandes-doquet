// =============================================================
// utils/orderTemplateImportJournal.ts
// Journal d'un import de trame, écrit AVANT toute modification : il garde de quoi revenir à la trame
// d'avant (la restauration est le lot 4). Une clé par fournisseur, remplacée à chaque import (un seul
// retour possible par fournisseur). Si l'écriture du journal échoue, l'enregistrement s'arrête.
// =============================================================

import type { ProductWithHistory } from '../data';
import type { OrderLineState, OrderTemplateRow } from '../types';
import type { ImportPlan } from './orderTemplateImportPlan';

export const IMPORT_JOURNAL_KEY_PREFIX = 'orderTemplateImportBackup:';
export const getImportJournalKey = (supplierId: string): string => `${IMPORT_JOURNAL_KEY_PREFIX}${supplierId}`;

export interface ImportJournal {
  version: 1;
  supplierId: string;
  importedAt: string;
  // Trame d'avant ; null : jamais enregistrée.
  previousRows: OrderTemplateRow[] | null;
  // Objet produit complet de chaque produit modifié ou retiré (historique, liaisons, instantanés).
  touchedProducts: ProductWithHistory[];
  createdProductIds: string[];
  // État de commande (stock, livraison, stock cible, colisage) de chaque produit modifié ou retiré.
  orderStates: Record<string, OrderLineState | null>;
  // Ordre des produits du fournisseur avant l'import.
  supplierProductOrder: string[];
}

export const buildImportJournal = (input: {
  plan: ImportPlan;
  products: ProductWithHistory[];
  previousRows: OrderTemplateRow[] | undefined;
  orderLineStates: Record<string, OrderLineState | undefined>;
  importedAt: string;
}): ImportJournal => {
  const { plan } = input;
  const touchedIds = new Set([...plan.modifiedProductIds, ...plan.removedProductIds]);
  const touchedProducts = input.products.filter(product => touchedIds.has(product.id));
  const orderStates: Record<string, OrderLineState | null> = {};
  touchedProducts.forEach(product => { orderStates[product.id] = input.orderLineStates[product.id] ?? null; });
  return {
    version: 1,
    supplierId: plan.supplierId,
    importedAt: input.importedAt,
    previousRows: Array.isArray(input.previousRows) ? input.previousRows.map(row => ({ ...row })) : null,
    touchedProducts: JSON.parse(JSON.stringify(touchedProducts)) as ProductWithHistory[],
    createdProductIds: [...plan.createdProductIds],
    orderStates,
    supplierProductOrder: input.products
      .filter(product => String(product.supplierId || '') === plan.supplierId)
      .map(product => product.id),
  };
};

// Écrit le journal ; `write` rend l'horodatage confirmé, ou null si l'écriture a échoué.
export type JournalWriter = (key: string, value: unknown, ts: string) => Promise<string | null>;

export const writeImportJournal = async (
  journal: ImportJournal,
  write: JournalWriter,
): Promise<{ ok: true } | { ok: false; reason: string }> => {
  try {
    const confirmed = await write(getImportJournalKey(journal.supplierId), journal, journal.importedAt);
    return confirmed ? { ok: true } : { ok: false, reason: 'Le journal du retour en arrière n’a pas pu être écrit.' };
  } catch {
    return { ok: false, reason: 'Le journal du retour en arrière n’a pas pu être écrit.' };
  }
};

export interface ImportCommitEffects {
  applyProducts: () => void;
  applyOrderLines: () => void;
  saveTemplate: () => void;
  openNewProducts: () => void;
  rememberColumnRoles: () => void;
}

export type ImportCommitResult =
  | { ok: true }
  | { ok: false; stage: 'journal'; message: string }
  | { ok: false; stage: 'apply'; message: string; step: string };

// Enregistrement unique : journal d'abord (sans lui, rien n'est modifié), puis produits, états de commande,
// trame, ouverture des nouveaux produits et rôle des colonnes. Un échec est rendu tel quel, jamais en succès.
export const commitImportPlan = async (input: {
  journal: ImportJournal;
  writeJournal: JournalWriter;
  effects: ImportCommitEffects;
}): Promise<ImportCommitResult> => {
  const written = await writeImportJournal(input.journal, input.writeJournal);
  if ('reason' in written) return { ok: false, stage: 'journal', message: written.reason };
  const steps: Array<[string, () => void]> = [
    ['produits', input.effects.applyProducts],
    ['états de commande', input.effects.applyOrderLines],
    ['trame', input.effects.saveTemplate],
    ['nouveaux produits', input.effects.openNewProducts],
    ['rôle des colonnes', input.effects.rememberColumnRoles],
  ];
  for (const [step, run] of steps) {
    try {
      run();
    } catch (error) {
      return {
        ok: false,
        stage: 'apply',
        step,
        message: error instanceof Error ? error.message : 'Erreur inconnue',
      };
    }
  }
  return { ok: true };
};
