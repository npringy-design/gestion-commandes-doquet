import React, { useState } from 'react';
import RatiosMappingPopover from './RatiosMappingPopover';
import type { ReviewCandidate, ReviewCard } from '../utils/ratioPageModel';

// Bloc « À vérifier » : une carte par produit non Prêt du mois et du fournisseur choisis.
// Six cartes visibles, puis « Voir les N autres ». Les cartes arrivent déjà dans l'ordre de la page.
const VISIBLE_CARDS = 6;

interface RatiosReviewPanelProps {
  cards: ReviewCard[];
  orphanNames: string[];
  monthLabel: string;
  canEdit: boolean;
  onConfirmAlias: (productId: string, importName: string) => void;
  onNoMovement: (productId: string) => void;
  onSetDivisor: (productId: string, divisor: number) => void;
}

const actionButtonClass =
  'min-h-[44px] rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const CARD_TITLES: Record<ReviewCard['kind'], string> = {
  proposal: 'Choisissez le nom dans l\'import',
  noClose: 'Aucun nom proche dans l\'import',
  autoRename: 'Nom retenu par le système, à valider',
  systemNoMovement: 'Absent de l\'import ce mois',
  conversion: 'Conversion à confirmer',
};

const CANDIDATE_TAGS: Record<NonNullable<ReviewCandidate['tag']>, string> = {
  previous: 'Choix précédent',
  system: 'Retenu par le système',
  lastMonth: 'Mois précédent',
};

const DivisorEditor: React.FC<{
  disabled: boolean;
  unitLabel: string;
  importUnit: string;
  productUnit: string;
  initialValue?: number;
  onSubmit: (divisor: number) => void;
}> = ({ disabled, unitLabel, importUnit, productUnit, initialValue, onSubmit }) => {
  const [draft, setDraft] = useState(initialValue !== undefined ? String(initialValue).replace('.', ',') : '');
  const parsed = Number(draft.replace(',', '.'));
  const isValid = draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-black text-[#6A432D]">1 {productUnit || 'unité du produit'} =</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        placeholder="Ex : 1,818"
        aria-label={unitLabel}
        onChange={(event) => setDraft(event.target.value)}
        disabled={disabled}
        className="min-h-[44px] w-32 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black text-[#6A432D] outline-none focus:border-[#C86F24]"
      />
      <span className="text-xs font-black text-[#6A432D]">{importUnit || 'unité du fichier'}</span>
      <button
        type="button"
        disabled={disabled || !isValid}
        onClick={() => onSubmit(parsed)}
        className={actionButtonClass}
      >
        Valider la conversion
      </button>
    </div>
  );
};

const RatiosReviewPanel: React.FC<RatiosReviewPanelProps> = ({
  cards,
  orphanNames,
  monthLabel,
  canEdit,
  onConfirmAlias,
  onNoMovement,
  onSetDivisor,
}) => {
  const [otherOpenFor, setOtherOpenFor] = useState<{ productId: string; rect: DOMRect } | null>(null);
  const [showAll, setShowAll] = useState(false);

  if (cards.length === 0) return null;

  const visibleCards = showAll ? cards : cards.slice(0, VISIBLE_CARDS);
  const hiddenCount = cards.length - visibleCards.length;

  const renderOtherAndNoMovement = (card: ReviewCard, noMovementFirst: boolean) => (
    <div className="flex flex-wrap gap-2 pt-1">
      {noMovementFirst && (
        <button type="button" disabled={!canEdit} onClick={() => onNoMovement(card.productId)} className={actionButtonClass}>
          Pas vendu ce mois
        </button>
      )}
      <button
        type="button"
        disabled={!canEdit}
        onClick={(event) => setOtherOpenFor({
          productId: card.productId,
          rect: event.currentTarget.getBoundingClientRect(),
        })}
        className={actionButtonClass}
      >
        Autre
      </button>
      {!noMovementFirst && (
        <button type="button" disabled={!canEdit} onClick={() => onNoMovement(card.productId)} className={actionButtonClass}>
          Pas vendu ce mois
        </button>
      )}
      {otherOpenFor?.productId === card.productId && (
        <RatiosMappingPopover
          anchorRect={otherOpenFor.rect}
          orphanNames={orphanNames}
          onSelect={(name) => {
            onConfirmAlias(card.productId, name);
            setOtherOpenFor(null);
          }}
          onClose={() => setOtherOpenFor(null)}
        />
      )}
    </div>
  );

  return (
    <section className="flex-none rounded-[24px] border border-[#D4922F] bg-[#FDF3E1] p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">À vérifier</p>
        <p className="text-sm font-black text-[#2F1D14]">
          {cards.length} produit{cards.length > 1 ? 's' : ''} · {monthLabel}
        </p>
      </div>

      <div className="space-y-2">
        {visibleCards.map((card) => (
          <div key={card.productId} className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-[#2F1D14]">{card.productName}</p>
              {card.templateName && (
                <p className="truncate text-[11px] font-semibold italic text-[#8B6B54]">
                  Produit de la trame : {card.templateName}
                </p>
              )}
              <p className="mt-1 text-[11px] font-black uppercase tracking-[0.08em] text-[#A85F2A]">{CARD_TITLES[card.kind]}</p>
            </div>

            {card.kind === 'autoRename' && card.systemName && (
              <div className="mt-2 rounded-xl bg-[#F4ECDD] px-3 py-2 text-xs font-bold text-[#6C3C2B]">
                <p className="break-words">Retenu : {card.systemName}</p>
                {card.previousName && <p className="mt-1 break-words text-[#8B6B54]">Avant : {card.previousName}</p>}
              </div>
            )}

            {card.kind === 'conversion' ? (
              <div className="mt-2">
                <p className="mb-1 text-[11px] font-bold text-[#6A432D]">
                  Conversion d'unité : une unité du produit vaut combien d'unités du fichier ? Saisissez ou confirmez la valeur.
                </p>
                <DivisorEditor
                  disabled={!canEdit}
                  unitLabel={card.unitLabel}
                  importUnit={card.importUnit}
                  productUnit={card.productUnit}
                  initialValue={card.currentDivisor}
                  onSubmit={(divisor) => onSetDivisor(card.productId, divisor)}
                />
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                {card.kind === 'systemNoMovement' && (
                  <p className="text-[11px] font-semibold text-[#8B6B54]">
                    {card.candidates.length > 0
                      ? 'Ce produit était lié avant et n\'apparaît plus sous ce nom dans l\'import : il est peut-être vendu sous un nouveau nom.'
                      : 'Ce produit était lié avant et n\'apparaît plus dans l\'import : confirmez qu\'il n\'a pas été vendu, ou choisissez son nom.'}
                  </p>
                )}
                {card.kind === 'noClose' && (
                  <p className="text-[11px] font-semibold text-[#8B6B54]">
                    Choisissez « Autre » ou « Pas vendu ce mois ».
                  </p>
                )}
                {card.candidates.map((candidate) => (
                  <div
                    key={`${candidate.tag ?? 'name'}-${candidate.name}`}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F4ECDD] px-3 py-1.5"
                  >
                    <span className="min-w-0 truncate text-xs font-bold text-[#6C3C2B]">
                      {candidate.name}
                      {candidate.tag && (
                        <span className="ml-2 rounded-md bg-[#E4F0DA] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#2F6B38]">
                          {CANDIDATE_TAGS[candidate.tag]}
                        </span>
                      )}
                      {candidate.claimedBy && (
                        <span className="ml-2 rounded-md bg-[#EDE3F7] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#5B3A8A]">
                          Déjà relié à {candidate.claimedBy}
                        </span>
                      )}
                      {candidate.grammageDiffers && (
                        <span className="ml-2 rounded-md bg-[#FDE2C0] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#A05A28]">
                          Grammage différent
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={!canEdit || candidate.claimedSameSupplier === true}
                      title={candidate.claimedSameSupplier ? 'Ce nom est déjà relié à un autre produit de ce fournisseur' : undefined}
                      onClick={() => onConfirmAlias(card.productId, candidate.name)}
                      className={actionButtonClass}
                    >
                      C'est celui-ci
                    </button>
                  </div>
                ))}
                {renderOtherAndNoMovement(card, card.kind === 'systemNoMovement' && card.candidates.length === 0)}
              </div>
            )}
          </div>
        ))}
      </div>

      {cards.length > VISIBLE_CARDS && (
        <button
          type="button"
          onClick={() => setShowAll(value => !value)}
          className={`${actionButtonClass} mt-2 w-full`}
        >
          {showAll ? 'Voir moins' : `Voir les ${hiddenCount} autres`}
        </button>
      )}
    </section>
  );
};

export default RatiosReviewPanel;
