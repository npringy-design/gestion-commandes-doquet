import React, { useMemo } from 'react';
import type { ProductWithHistory } from '../../data';
import { computeImportReview, getRemovalKey, getRemovalSummary, orderFirstImportRows } from '../../utils/orderTemplateImportReview';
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
  onSkipLines: (lineIndexes: number[]) => void;
  onSetKeep: (productIds: string[], kept: boolean) => void;
  onSetSkippedChecked: (checked: boolean) => void;
  onConfirmRemovals: (key: string) => void;
  onNotThisSupplier: () => void;
  onEditColumns: () => void;
  onCancel: () => void;
  onSave: () => void;
}

const CHANGE_LABELS: Record<string, string> = { storageUnit: 'unité de stockage', packagingUnit: 'conditionnement' };
const unitText = (value: string | undefined): string => ((value ?? '').trim() === '' ? '(vide)' : (value as string).trim());

// « Retirer » / « Garder » : le bouton actif est plein, l'autre vide.
const choiceClass = (active: boolean, filled: string, outline: string): string => (
  `rounded-lg border-2 px-3 py-1 text-xs font-black uppercase ${active ? `${filled} text-white` : `bg-white ${outline}`}`
);

// Écrans 2 et 2 bis : on vérifie avant d'enregistrer. Rien n'est écrit tant que « Enregistrer la trame » n'est pas cliqué.
const TemplateImportReview: React.FC<TemplateImportReviewProps> = ({
  review, supplierProducts, supplierNameOf, onChooseLink, onAcceptProposals, onSkipLines, onSetKeep,
  onSetSkippedChecked, onConfirmRemovals, onNotThisSupplier, onEditColumns, onCancel, onSave,
}) => {
  const view = useMemo(() => computeImportReview({
    lines: review.lines,
    matches: review.matches,
    decisions: review.decisions,
    keepDecisions: review.keepDecisions,
    mode: review.mode,
    supplierProducts,
    pdfProductIds: review.pdfProductIds,
  }), [review.lines, review.matches, review.decisions, review.keepDecisions, review.mode, review.pdfProductIds, supplierProducts]);

  const pickerProducts = supplierProducts.map(product => ({ id: product.id, name: product.name }));
  const productName = (id: string): string => supplierProducts.find(product => product.id === id)?.name ?? id;
  const lineLabel = (index: number): string => review.lines[index]?.article ?? '';
  const reasonsOf = (index: number): string[] => review.reasons[index] ?? [];
  const matchOf = (index: number) => review.matches.find(match => match.lineIndex === index);
  const isFirst = review.mode === 'first';
  const { diff } = view;
  const removedItems = diff.removed.filter(item => !item.kept);
  const removalKey = getRemovalKey(diff.removed);
  const removalsToConfirm = removalKey !== '' && removalKey !== review.confirmedRemovalKey;
  const hasSkipped = review.noArticleRows.length > 0 || review.unmatchedPages.length > 0;
  const skippedToCheck = hasSkipped && !review.skippedChecked;
  const canSave = view.missingAnswers === 0 && !removalsToConfirm && !skippedToCheck && !review.saving;
  let saveLabel = 'Enregistrer la trame';
  if (review.saving) saveLabel = 'Enregistrement…';
  else if (view.missingAnswers > 0) saveLabel = `Enregistrer la trame (${view.missingAnswers} réponse(s) manquante(s))`;
  else if (skippedToCheck) saveLabel = 'Enregistrer la trame (lignes écartées à vérifier)';
  else if (removalsToConfirm) saveLabel = 'Enregistrer la trame (retraits à valider)';

  const renderQuestionRow = (index: number) => {
    const match = matchOf(index);
    const duplicate = view.links[index]?.kind === 'product'
      && view.duplicateProductIds.includes((view.links[index] as { productId: string }).productId);
    return (
      <tr key={`q-${index}`} className="border-t border-[#E2C39B] align-top">
        <td className="w-1/2 p-2 text-sm">
          <p className="whitespace-pre-wrap break-words font-semibold">{lineLabel(index)}</p>
          {reasonsOf(index).map(reason => <p key={reason} className="text-xs text-amber-800">{reason}</p>)}
          {view.duplicateArticleLineIndexes.includes(index) && (
            <p className="text-xs font-black text-[#9B3F21]">Cet article figure déjà plus haut dans le PDF : indique à quel produit il correspond, « Nouveau produit » ou « Ne pas importer ».</p>
          )}
          {duplicate && <p className="text-xs font-black text-[#9B3F21]">Deux lignes du PDF sont reliées à ce même produit : choisis-en un autre pour l’une d’elles.</p>}
        </td>
        <td className="w-1/2 p-2">
          <TemplateLinkPicker
            value={review.decisions[index]}
            proposalProductId={match?.preselectedProductId}
            products={pickerProducts}
            suggestedIds={(match?.candidates ?? []).map(candidate => candidate.productId)}
            onChange={link => onChooseLink(index, link)}
            allowSkip={view.duplicateArticleLineIndexes.includes(index)}
          />
        </td>
      </tr>
    );
  };

  // Unités modifiées : avant et après (le conditionnement change les quantités commandées).
  const renderModified = () => (diff.modified.length === 0 ? null : (
    <div className="mt-4">
      <h3 className="font-black">Modifiés ({diff.modified.length})</h3>
      <p className="text-xs text-[#6A432D]">Le conditionnement change les quantités commandées : vérifie l’avant et l’après.</p>
      <ul className="mt-1 text-sm">
        {diff.modified.map(item => {
          const product = supplierProducts.find(candidate => candidate.id === item.productId);
          const line = review.lines[item.lineIndex];
          return (
            <li key={`m-${item.lineIndex}`} className="py-1">
              <p className="break-words font-semibold">{productName(item.productId)}</p>
              {item.changes.map(change => (
                <p key={change} className="pl-3">
                  {CHANGE_LABELS[change]} : {unitText(product?.[change])} → <span className="font-black">{unitText(line?.[change])}</span>
                </p>
              ))}
            </li>
          );
        })}
      </ul>
    </div>
  ));

  const removalWarning = view.removalWarning && (
    <p role="alert" className="mt-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm font-black text-amber-900">
      {view.removalWarning.message}
    </p>
  );

  const firstImport = isFirst ? orderFirstImportRows(review.matches) : null;
  // Premier import : le tableau, plus toute ligne qui demande une réponse (article en double, produit en double).
  const firstShown: number[] = firstImport
    ? [
      ...view.questionLineIndexes.filter(index => !firstImport.rows.some(match => match.lineIndex === index)),
      ...firstImport.rows.map(match => match.lineIndex),
    ]
    : [];
  const hasProposals = review.matches.some(match => match.level === 'toConfirm' && match.preselectedProductId !== undefined
    && review.decisions[match.lineIndex] === undefined);

  const skipDuplicatesButton = view.identicalDuplicateLineIndexes.some(index => view.links[index]?.kind !== 'skip') && (
    <button type="button" onClick={() => onSkipLines(view.identicalDuplicateLineIndexes)} className={`mt-2 mr-2 ${secondaryButtonClass}`}>
      Ignorer tous les doublons identiques
    </button>
  );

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
      {view.skippedCount > 0 && <p className="mt-2 text-sm font-black">{view.skippedCount} ligne(s) ignorée(s)</p>}
      {hasSkipped && (
        <div className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-900">
          {review.unmatchedPages.length > 0 && (
            <p className="font-black">
              {review.unmatchedPages.map(page => `Page ${page}`).join(', ')} : aucune ligne retenue ou colonnes non reconnues, des lignes peuvent manquer.
            </p>
          )}
          {review.noArticleRows.length > 0 && (
            <div className="mt-2">
              <h3 className="font-black">Lignes sans article ({review.noArticleRows.length})</h3>
              <p>Elles ne seront pas enregistrées.</p>
              <ul className="mt-1 list-disc pl-5">
                {review.noArticleRows.map((row, index) => (
                  <li key={`n-${index}`} className="break-words">Page {row.page} : {row.text}</li>
                ))}
              </ul>
            </div>
          )}
          <label className="mt-2 flex items-center gap-2 font-black">
            <input type="checkbox" checked={review.skippedChecked} onChange={event => onSetSkippedChecked(event.target.checked)} />
            J’ai vérifié ces lignes
          </label>
        </div>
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
          {skipDuplicatesButton}
          {firstShown.length > 0 && (
            <table className="mt-3 w-full table-fixed">
              <thead>
                <tr className="text-left text-xs font-black uppercase text-[#6A432D]">
                  <th className="p-2">Ligne du PDF</th>
                  <th className="p-2">Produit</th>
                </tr>
              </thead>
              <tbody>{firstShown.map(renderQuestionRow)}</tbody>
            </table>
          )}
          {renderModified()}
          {diff.removed.length > 0 && (
            <details className="mt-4" open={removedItems.length > 0 || undefined}>
              <summary className="cursor-pointer font-black">
                Produits existants non reliés à une ligne du PDF ({diff.removed.length})
              </summary>
              <ul className="mt-1 text-sm">
                {diff.removed.map(item => (
                  <li key={`u-${item.productId}`} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="break-words">{productName(item.productId)}</span>
                    <button type="button" onClick={() => onSetKeep([item.productId], !item.kept)} className={secondaryButtonClass}>
                      {item.kept ? 'Gardé — retirer' : 'Retiré — garder'}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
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
              {skipDuplicatesButton}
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
          {renderModified()}
          {diff.removed.length > 0 && (
            <div className="mt-4">
              <h3 className="font-black">Produits absents du PDF ({diff.removed.length})</h3>
              <p className="text-xs text-[#6A432D]">Par défaut, ils seront retirés de la trame. Clique sur « Garder » pour conserver un produit.</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={() => onSetKeep(diff.removed.map(item => item.productId), true)} className={secondaryButtonClass}>Tout garder</button>
                <button type="button" onClick={() => onSetKeep(diff.removed.map(item => item.productId), false)} className={secondaryButtonClass}>Tout retirer</button>
              </div>
              <ul className="mt-1 text-sm">
                {diff.removed.map(item => (
                  <li key={`r-${item.productId}`} className="flex flex-wrap items-center gap-2 py-1">
                    <span className="break-words">{productName(item.productId)}</span>
                    <span className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => onSetKeep([item.productId], false)}
                        aria-pressed={!item.kept}
                        className={choiceClass(!item.kept, 'border-[#B5412D] bg-[#B5412D]', 'border-[#B5412D] text-[#B5412D]')}
                      >
                        Retirer
                      </button>
                      <button
                        type="button"
                        onClick={() => onSetKeep([item.productId], true)}
                        aria-pressed={item.kept}
                        className={choiceClass(item.kept, 'border-green-700 bg-green-700', 'border-green-700 text-green-800')}
                      >
                        Garder
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-4 text-sm text-[#6A432D]">{diff.unchangedCount} produit(s) inchangé(s).</p>
        </>
      )}

      {diff.removed.length > 0 && (
        <div className="mt-4 rounded-lg border border-[#E2C39B] p-3 text-sm">
          <h3 className="font-black">{getRemovalSummary(diff.removed)}</h3>
          {removalWarning}
          {removedItems.length > 0 && (
            <label className="mt-2 flex items-center gap-2 font-black">
              <input type="checkbox" checked={!removalsToConfirm} onChange={event => onConfirmRemovals(event.target.checked ? removalKey : '')} />
              Je valide ces retraits
            </label>
          )}
        </div>
      )}

      {review.error && <p className="mt-4 rounded-lg border border-red-300 bg-red-50 p-3 text-sm font-black text-red-900">{review.error}</p>}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onSave} disabled={!canSave} className={primaryButtonClass(canSave)}>
          {saveLabel}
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
