import React, { useState } from 'react';
import RatiosMappingPopover from './RatiosMappingPopover';
import RatioDivisorEditor from './RatioDivisorEditor';
import type { ReviewCandidate, ReviewCard } from '../utils/ratioPageModel';
import { getBestCandidate } from '../utils/ratioReviewGestures';

// Bloc « À vérifier » : une carte compacte par produit non Prêt du mois et du fournisseur choisis.
// Ligne 1 : le nom du produit (un clic ouvre le détail) et une étiquette discrète.
// Ligne 2 : les noms proposés, chacun étant le bouton de validation, puis « Autre » et « Pas vendu ».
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
  onOpenProduct: (productId: string) => void;
  // Le fournisseur n'a plus rien à vérifier : bloc « Tout est prêt » (seulement s'il a des produits ce mois-ci).
  showDone: boolean;
  supplierLabel: string;
  nextSupplier?: { id: string; label: string };
  onNextSupplier: (supplierId: string) => void;
  // Entrée valide la proposition mise en avant de la première carte (désactivé quand un panneau est ouvert).
  keyboardEnabled: boolean;
}

const quietButtonClass =
  'min-h-[44px] rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const proposalButtonClass = (best: boolean) => (best
  ? 'min-h-[44px] max-w-full rounded-xl border border-[#6D8F4E] bg-[#E4F0DA] px-3 py-2 text-left text-sm font-black text-[#2F6B38] transition hover:bg-[#D6E8C8] disabled:opacity-50'
  : 'min-h-[44px] max-w-full rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-left text-sm font-bold text-[#6A432D] transition hover:bg-white disabled:opacity-50');

// Étiquette discrète de la première ligne (rien pour une proposition ordinaire).
const CARD_LABELS: Partial<Record<ReviewCard['kind'], string>> = {
  noClose: 'aucun nom proche',
  autoRename: 'nom changé ce mois',
  systemNoMovement: 'absent du fichier',
  conversion: 'conversion',
};

const CANDIDATE_TAGS: Record<NonNullable<ReviewCandidate['tag']>, string> = {
  previous: 'choix précédent',
  system: 'retenu par le système',
  lastMonth: 'mois précédent',
};

const normalizeLabel = (value: string) => value.trim().toLocaleLowerCase('fr-FR');

const RatiosReviewPanel: React.FC<RatiosReviewPanelProps> = ({
  cards,
  orphanNames,
  monthLabel,
  canEdit,
  onConfirmAlias,
  onNoMovement,
  onSetDivisor,
  onOpenProduct,
  showDone,
  supplierLabel,
  nextSupplier,
  onNextSupplier,
  keyboardEnabled,
}) => {
  const [otherOpenFor, setOtherOpenFor] = useState<{ productId: string; rect: DOMRect } | null>(null);
  const [showAll, setShowAll] = useState(false);

  const firstCard = cards[0];
  const otherOpen = otherOpenFor !== null;
  // Touche Entrée : valide la proposition mise en avant de la première carte. Aucune action définitive
  // (ni « Pas vendu » ni conversion) n'a de raccourci ; Entrée sur un bouton, un champ ou une liste garde son rôle.
  React.useEffect(() => {
    if (!keyboardEnabled || !canEdit || otherOpen || !firstCard) return undefined;
    const best = getBestCandidate(firstCard);
    if (!best) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]')) return;
      event.preventDefault();
      onConfirmAlias(firstCard.productId, best.name);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEdit, firstCard, keyboardEnabled, onConfirmAlias, otherOpen]);

  if (cards.length === 0) {
    if (!showDone) return null;
    return (
      <section className="flex flex-none flex-wrap items-center justify-between gap-3 rounded-[24px] border border-[#6D8F4E] bg-[#E4F0DA] px-4 py-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
        <p className="text-base font-black text-[#2F6B38]">
          <span aria-hidden="true">✓ </span>Tout est prêt pour {supplierLabel}
        </p>
        {nextSupplier && (
          <button
            type="button"
            onClick={() => onNextSupplier(nextSupplier.id)}
            className="min-h-[44px] rounded-xl border border-[#2F6B38] bg-[#FFFDF8] px-4 py-2 text-sm font-black text-[#2F6B38] transition hover:bg-white"
          >
            Fournisseur suivant : {nextSupplier.label}
          </button>
        )}
      </section>
    );
  }

  const visibleCards = showAll ? cards : cards.slice(0, VISIBLE_CARDS);
  const hiddenCount = cards.length - visibleCards.length;

  const renderOtherAndNoMovement = (card: ReviewCard) => (
    <>
      <button
        type="button"
        disabled={!canEdit}
        onClick={(event) => setOtherOpenFor({
          productId: card.productId,
          rect: event.currentTarget.getBoundingClientRect(),
        })}
        className={quietButtonClass}
      >
        Autre
      </button>
      <button type="button" disabled={!canEdit} onClick={() => onNoMovement(card.productId)} className={quietButtonClass}>
        Pas vendu
      </button>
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
    </>
  );

  return (
    <section className="flex-none rounded-[24px] border border-[#D4922F] bg-[#FDF3E1] p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <p className="text-sm font-black text-[#A05A28]">À vérifier</p>
        <p className="text-base font-black text-[#2F1D14]">
          {cards.length} produit{cards.length > 1 ? 's' : ''} · {monthLabel}
        </p>
      </div>

      <div className="space-y-2">
        {visibleCards.map((card) => {
          const label = CARD_LABELS[card.kind];
          const bestCandidate = getBestCandidate(card);
          const showTemplateName = card.templateName && normalizeLabel(card.templateName) !== normalizeLabel(card.productName);
          return (
            <div key={card.productId} className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5">
                <button
                  type="button"
                  onClick={() => onOpenProduct(card.productId)}
                  title="Ouvrir le détail"
                  className="min-w-0 max-w-full break-words rounded-lg text-left text-base font-black text-[#2F1D14] underline-offset-2 hover:underline focus-visible:underline"
                >
                  {card.productName}
                </button>
                {label && <span className="text-sm font-semibold text-[#6B4E3A]">{label}</span>}
                {showTemplateName && (
                  <span className="min-w-0 break-words text-sm font-semibold text-[#6B4E3A]">Trame : {card.templateName}</span>
                )}
                {card.kind === 'autoRename' && card.previousName && (
                  <span className="min-w-0 break-words text-sm font-semibold text-[#6B4E3A]">avant : {card.previousName}</span>
                )}
              </div>

              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {card.kind === 'conversion' ? (
                  <RatioDivisorEditor
                    disabled={!canEdit}
                    unitLabel={card.unitLabel}
                    importUnit={card.importUnit}
                    productUnit={card.productUnit}
                    initialValue={card.currentDivisor}
                    onSubmit={(divisor) => onSetDivisor(card.productId, divisor)}
                  />
                ) : (
                  <>
                    {card.candidates.map((candidate, index) => {
                      const best = candidate === bestCandidate;
                      const disabled = !canEdit || candidate.claimedSameSupplier === true;
                      return (
                        <span key={`${candidate.tag ?? 'name'}-${candidate.name}`} className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            data-best-proposal={best ? 'true' : undefined}
                            aria-keyshortcuts={best && index === 0 && card.productId === firstCard.productId ? 'Enter' : undefined}
                            disabled={disabled}
                            title={candidate.claimedSameSupplier ? 'Ce nom est déjà relié à un autre produit de ce fournisseur' : 'Relier ce nom au produit'}
                            onClick={() => onConfirmAlias(card.productId, candidate.name)}
                            className={proposalButtonClass(best)}
                          >
                            {best && <span aria-hidden="true">✓ </span>}
                            {candidate.name}
                          </button>
                          {candidate.tag && (
                            <span className="text-sm font-semibold text-[#2F6B38]">{CANDIDATE_TAGS[candidate.tag]}</span>
                          )}
                          {candidate.claimedBy && (
                            <span className="rounded-md bg-[#EDE3F7] px-2 py-0.5 text-sm font-bold text-[#5B3A8A]">
                              Déjà relié à {candidate.claimedBy}
                            </span>
                          )}
                          {candidate.grammageDiffers && (
                            <span className="rounded-md bg-[#FDE2C0] px-2 py-0.5 text-sm font-black text-[#8A4A1E]">
                              {candidate.grammageDetail ?? 'Grammage différent'}
                            </span>
                          )}
                        </span>
                      );
                    })}
                    {renderOtherAndNoMovement(card)}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {cards.length > VISIBLE_CARDS && (
        <button
          type="button"
          onClick={() => setShowAll(value => !value)}
          className={`${quietButtonClass} mt-2 w-full`}
        >
          {showAll ? 'Voir moins' : `Voir les ${hiddenCount} autres`}
        </button>
      )}
    </section>
  );
};

export default RatiosReviewPanel;
