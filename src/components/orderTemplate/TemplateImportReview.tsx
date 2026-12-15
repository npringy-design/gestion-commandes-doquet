import React, { useMemo } from 'react';
import type { ProductWithHistory } from '../../data';
import { computeImportReview, orderFirstImportRows } from '../../utils/orderTemplateImportReview';
import type { LineLink } from '../../utils/orderTemplateImportDiff';
import TemplateLinkPicker from './TemplateLinkPicker';
import type { ImportReview } from './orderTemplateTypes';
import { cardClass, primaryButtonClass, secondaryButtonClass } from './orderTemplateStyles';

interface TemplateImportReviewProps {
  review: ImportReview;
  // Produits du fournisseur retenu.
  supplierProducts: ProductWithHistory[];
  supplierNameOf: (supplierId: string) => string;
  onChooseLink: (lineIndex: number, link: LineLink | undefined) => void;
  onAcceptProposals: () => void;
  onSetKeep: (productId: string, kept: boolean) => void;
  onNotThisSupplier: () => void;
  onEditColumns: () => void;
  onCancel: () => void;
  onSave: () => void;
}

const CHANGE_LABELS: Record<string, string> = { storageUnit: 'unité de stock', packagingUnit: 'unité de colisage' };

// Écrans 2 et 2 bis : on vérifie avant d'enregistrer. Rien n'est écrit tant que « Enregistrer la trame » n'est pas cliqué.
const TemplateImportReview: React.FC<TemplateImportReviewProps> = ({
  review, supplierProducts, supplierNameOf, onChooseLink, onAcceptProposals, onSetKeep,
  onNotThisSupplier, onEditColumns, onCancel, onSave,
}) => {
  const view = useMemo(() => computeImportReview({
    lines: review.lines,
    matches: review.matches,
    decisions: review.decisions,
    keepDecisions: review.keepDecisions,
    mode: review.mode,
    supplierProducts,
  }), [review.lines, review.matches, review.decisions, review.keepDecisions, review.mode, supplierProducts]);

  const pickerProducts = supplierProducts.map(product => ({ id: product.id, name: product.name }));
  const productName = (id: string): string => supplierProducts.find(product => product.id === id)?.name ?? id;
  const lineLabel = (index: number): string => review.lines[index]?.article ?? '';
  const reasonsOf = (index: number): string[] => review.reasons[index] ?? [];
  const matchOf = (index: number) => review.matches.find(match => match.lineIndex === index);
  const isFirst = review.mode === 'first';
  const { diff } = view;
  const canSave = view.missingAnswers === 0 && !review.saving;

  const renderQuestionRow = (index: number) => {
    const match = matchOf(index);
    const duplicate = view.links[index]?.kind === 'product'
      && view.duplicateProductIds.includes((view.links[index] as { productId: string }).productId);
    return (
      <tr key={`q-${index}`} className="border-t border-[#E2C39B] align-top">
        <td className="w-1/2 p-2 text-sm">
          <p className="whitespace-pre-wrap break-words font-semibold">{lineLabel(index)}</p>
          {reasonsOf(index).map(reason => <p key={reason} className="text-xs text-amber-800">{reason}</p>)}
          {duplicate && <p className="text-xs font-black text-[#9B3F21]">Deux lignes du PDF sont reliées à ce même produit : choisis-en un autre pour l’une d’elles.</p>}
        </td>
        <td className="w-1/2 p-2">
          <TemplateLinkPicker
            value={review.decisions[index]}
            proposalProductId={match?.preselectedProductId}
            products={pickerProducts}
            suggestedIds={(match?.candidates ?? []).map(candidate => candidate.productId)}
            onChange={link => onChooseLink(index, link)}
          />
        </td>
      </tr>
    );
  };

  const firstImport = isFirst ? orderFirstImportRows(review.matches) : null;
  const hasProposals = review.matches.some(match => match.level === 'toConfirm' && match.preselectedProductId !== undefined
    && review.decisions[match.lineIndex] === undefined);

  return (
    <section className={cardClass}>
      <h2 className="text-xl font-black">Vérifier avant d’enregistrer</h2>
      <p className="mt-2 text-sm font-black">
        {review.recognized ? 'Fournisseur reconnu' : 'Fournisseur choisi'} : « {supplierNameOf(review.supplierId)} » ({review.lines.length} ligne(s) lue(s))
      </p>
      <div className="mt-2">
        <button type="button" onClick={onNotThisSupplier} className={secondaryButtonClass}>
          {review.recognized ? 'Ce n’est pas lui' : 'Changer de fournisseur'}
        </button>
      </div>
      {review.unmatchedPages.length > 0 && (
        <p className="mt-2 text-sm font-semibold text-amber-900">
          {review.unmatchedPages.map(page => `page ${page}`).join(', ')} : colonnes non reconnues, lignes à vérifier.
        </p>
      )}

      {isFirst && firstImport ? (
        <div className="mt-4">
          <p className="text-sm text-[#6A432D]">
            Premier import de ce fournisseur : un seul tableau. {firstImport.sureCount > 0 && `${firstImport.sureCount} ligne(s) sûre(s) ne sont pas listées. `}
            Les produits déjà présents qui ne sont reliés à aucune ligne restent dans la trame.
          </p>
          {hasProposals && (
            <button type="button" onClick={onAcceptProposals} className={`mt-2 ${primaryButtonClass(true)}`}>
              Accepter les propositions
            </button>
          )}
          {firstImport.rows.length > 0 && (
            <table className="mt-3 w-full table-fixed">
              <thead>
                <tr className="text-left text-xs font-black uppercase text-[#6A432D]">
                  <th className="p-2">Ligne du PDF</th>
                  <th className="p-2">Produit</th>
                </tr>
              </thead>
              <tbody>{firstImport.rows.map(match => renderQuestionRow(match.lineIndex))}</tbody>
            </table>
          )}
        </div>
      ) : (
        <>
          {view.questionLineIndexes.length > 0 && (
            <div className="mt-4">
              <h3 className="font-black">Questions ({view.questionLineIndexes.length})</h3>
              {hasProposals && (
                <button type="button" onClick={onAcceptProposals} className={`mt-2 ${primaryButtonClass(true)}`}>
                  Accepter les propositions
                </button>
              )}
              <table className="mt-2 w-full table-fixed">
                <tbody>{view.questionLineIndexes.map(renderQuestionRow)}</tbody>
              </table>
            </div>
          )}
          {diff.added.length > 0 && (
            <div className="mt-4">
              <h3 className="font-black">Nouveaux produits ({diff.added.length})</h3>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {diff.added.map(index => <li key={`a-${index}`} className="break-words">{lineLabel(index)}</li>)}
              </ul>
            </div>
          )}
          {diff.modified.length > 0 && (
            <div className="mt-4">
              <h3 className="font-black">Modifiés ({diff.modified.length})</h3>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {diff.modified.map(item => (
                  <li key={`m-${item.lineIndex}`} className="break-words">
                    {productName(item.productId)} : {item.changes.map(change => CHANGE_LABELS[change] ?? change).join(', ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {diff.removed.length > 0 && (
            <div className="mt-4">
              <h3 className="font-black">Retirés du PDF ({diff.removed.length})</h3>
              <ul className="mt-1 text-sm">
                {diff.removed.map(item => (
                  <li key={`r-${item.productId}`} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="break-words">{productName(item.productId)}</span>
                    <button
                      type="button"
                      onClick={() => onSetKeep(item.productId, !item.kept)}
                      className={secondaryButtonClass}
                    >
                      {item.kept ? 'Gardé — retirer' : 'Retiré — garder'}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 text-sm text-[#6A432D]">{diff.unchangedCount} produit(s) inchangé(s).</p>
        </>
      )}

      {review.error && <p className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-black text-red-900">{review.error}</p>}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onSave} disabled={!canSave} className={primaryButtonClass(canSave)}>
          {review.saving ? 'Enregistrement…' : view.missingAnswers > 0
            ? `Enregistrer la trame (${view.missingAnswers} réponse(s) manquante(s))`
            : 'Enregistrer la trame'}
        </button>
        {!review.pending.raster && (
          <button type="button" onClick={onEditColumns} disabled={review.saving} className={secondaryButtonClass}>Modifier les colonnes</button>
        )}
        <button type="button" onClick={onCancel} disabled={review.saving} className={secondaryButtonClass}>Annuler</button>
      </div>
    </section>
  );
};

export default TemplateImportReview;
