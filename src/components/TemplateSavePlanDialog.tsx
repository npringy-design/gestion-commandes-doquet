import React, { useState } from 'react';
import type { ProductWithHistory } from '../data';
import type { HistoryTransfer, TemplateChangeAnalysis } from '../utils/templateHistoryTransfer';

interface TemplateSavePlanDialogProps {
  removals: ProductWithHistory[];
  creations: ProductWithHistory[];
  existingProducts: ProductWithHistory[];
  analysis: TemplateChangeAnalysis;
  // keptProductIds : produits absents de la trame que l'utilisateur garde et remet dans la trame.
  onConfirm: (transfers: HistoryTransfer[], keptProductIds: string[]) => void;
  onCancel: () => void;
}

const choiceClass = (active: boolean) => (
  `rounded-xl border px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] transition ${
    active
      ? 'border-[#2F1D14] bg-[#2F1D14] text-[#FFF7EA]'
      : 'border-[#D8AE77] bg-[#FFFDF8] text-[#6A432D] hover:bg-white'
  }`
);

// Écran unique avant l'enregistrement d'une trame : reprise d'historique des produits
// renommés, suppressions restantes et doublons probables. Rien n'est repris sans clic ;
// un produit sans réponse est traité comme « Produit différent ».
const TemplateSavePlanDialog: React.FC<TemplateSavePlanDialogProps> = ({
  removals,
  creations,
  existingProducts,
  analysis,
  onConfirm,
  onCancel,
}) => {
  const [reused, setReused] = useState<Set<string>>(() => new Set());
  // Une suppression demande toujours un clic : par défaut, le produit est gardé et remis dans la trame.
  const [deletedIds, setDeletedIds] = useState<Set<string>>(() => new Set());

  const creationsById = new Map<string, ProductWithHistory>(creations.map(product => [product.id, product] as const));
  const existingById = new Map<string, ProductWithHistory>(existingProducts.map(product => [product.id, product] as const));
  const proposedRemovedIds = new Set(analysis.proposals.map(proposal => proposal.removedId));
  const remainingRemovals = removals.filter(removed => !proposedRemovedIds.has(removed.id));

  const setChoice = (removedId: string, reuse: boolean) => {
    setReused(prev => {
      const next = new Set(prev);
      if (reuse) next.add(removedId);
      else next.delete(removedId);
      return next;
    });
  };

  const setDeletion = (removedId: string, remove: boolean) => {
    setDeletedIds(prev => {
      const next = new Set(prev);
      if (remove) next.add(removedId);
      else next.delete(removedId);
      return next;
    });
  };

  const confirm = () => onConfirm(
    analysis.proposals
      .filter(proposal => reused.has(proposal.removedId))
      .map(proposal => ({ removedId: proposal.removedId, createdId: proposal.createdId })),
    removals
      .filter(removed => !reused.has(removed.id) && !deletedIds.has(removed.id))
      .map(removed => removed.id),
  );

  const decidableRemovals = removals.filter(removed => !reused.has(removed.id));
  const deletedCount = decidableRemovals.filter(removed => deletedIds.has(removed.id)).length;

  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center bg-[#2F1D14]/55 p-4" role="dialog" aria-modal="true" aria-label="Confirmer l'enregistrement de la trame">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-[24px] border border-[#C89245] bg-[#FFF7EA] shadow-[0_24px_60px_rgba(54,24,12,0.35)]">
        <div className="border-b border-[#EBC28A] px-5 py-4">
          <h2 className="text-xl font-black text-[#2F1D14]">Avant d'enregistrer la trame</h2>
          <p className="mt-1 text-[12px] font-semibold text-[#6A432D]">
            Rien n'est repris sans votre clic. Sans réponse, un produit est traité comme « Produit différent ».
          </p>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {analysis.proposals.length > 0 && (
            <section>
              <h3 className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#A85F2A]">
                Reprise d'historique ({analysis.proposals.length})
              </h3>
              <div className="space-y-2">
                {analysis.proposals.map(proposal => {
                  const removed = removals.find(product => product.id === proposal.removedId);
                  const created = creationsById.get(proposal.createdId);
                  if (!removed || !created) return null;
                  const reuse = reused.has(proposal.removedId);
                  return (
                    <div key={proposal.removedId} className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] p-3">
                      <p className="text-sm font-black text-[#2F1D14]">
                        Ancien : {removed.name} → Nouveau : {created.name} ?
                      </p>
                      <p className="mt-0.5 text-[11px] font-semibold text-[#8B6B54]">
                        Reprise : ventes, mois figés, noms de l'import, diviseur et ordre de l'ancien. Le nouveau garde son nom, son conditionnement et ses unités.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => setChoice(proposal.removedId, true)} className={choiceClass(reuse)}>
                          Même produit, reprendre
                        </button>
                        <button type="button" onClick={() => setChoice(proposal.removedId, false)} className={choiceClass(!reuse)}>
                          Produit différent
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {analysis.duplicates.length > 0 && (
            <section>
              <h3 className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#A85F2A]">
                Doublons probables ({analysis.duplicates.length})
              </h3>
              <ul className="space-y-1.5">
                {analysis.duplicates.map(duplicate => (
                  <li key={duplicate.createdId} className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[12px] font-semibold text-amber-900">
                    Le nouveau produit « {creationsById.get(duplicate.createdId)?.name} » ressemble à « {existingById.get(duplicate.existingId)?.name} », qui porte déjà l'alias « {duplicate.alias} ». Aucune fusion automatique : à vérifier dans Calcul vente ratio.
                  </li>
                ))}
              </ul>
            </section>
          )}

          {decidableRemovals.length > 0 && (
            <section>
              <h3 className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#A85F2A]">
                Produits absents de la nouvelle trame ({decidableRemovals.length}), à supprimer : {deletedCount}
              </h3>
              <p className="mb-1.5 text-[11px] font-semibold text-[#6A432D]">
                Par défaut, ils sont gardés avec leur historique et remis dans la trame. Une suppression est définitive : elle demande votre clic.
              </p>
              <ul className="space-y-2">
                {decidableRemovals.map(removed => {
                  const willDelete = deletedIds.has(removed.id);
                  return (
                    <li key={removed.id} className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] p-3">
                      <p className="text-sm font-black text-[#2F1D14]">{removed.name}</p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <button type="button" onClick={() => setDeletion(removed.id, false)} className={choiceClass(!willDelete)}>
                          Garder et remettre dans la trame
                        </button>
                        <button type="button" onClick={() => setDeletion(removed.id, true)} className={choiceClass(willDelete)}>
                          Supprimer définitivement
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#EBC28A] px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[#D0B08D] bg-white px-4 py-2 text-[12px] font-black uppercase tracking-[0.08em] text-[#6C3C2B]"
          >
            Annuler
          </button>
          <button
            type="button"
            onClick={confirm}
            className="rounded-xl border border-[#8B431C] bg-[#B85B2B] px-4 py-2 text-[12px] font-black uppercase tracking-[0.08em] text-white hover:bg-[#A85F2A]"
          >
            Enregistrer la trame
          </button>
        </div>
      </div>
    </div>
  );
};

export default TemplateSavePlanDialog;
