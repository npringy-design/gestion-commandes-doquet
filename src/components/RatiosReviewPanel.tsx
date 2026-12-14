import React, { useEffect, useRef, useState } from 'react';
import RatiosMappingPopover from './RatiosMappingPopover';
import type { ReviewCandidate, ReviewCard } from '../utils/ratioPageModel';
import { getBestCandidate, getMainCandidate, getSafeProposals, type SafeProposal } from '../utils/ratioReviewGestures';

// Bloc « À vérifier » : un tableau, une ligne par produit non Prêt du mois et du fournisseur choisis.
// Colonne 1 : le produit (un clic ouvre le détail). Colonne 2 : le nom trouvé dans le fichier (une seule
// proposition, sans couleur) et, au besoin, une phrase d'alerte. Colonne 3 : les actions.
// Six lignes visibles, puis « Voir les N autres ». Les lignes arrivent déjà dans l'ordre de la page.
const VISIBLE_CARDS = 6;

interface RatiosReviewPanelProps {
  cards: ReviewCard[];
  orphanNames: string[];
  monthLabel: string;
  canEdit: boolean;
  onConfirmAlias: (productId: string, importName: string) => void;
  // Valide d'un coup les propositions sûres (un seul « Annuler » pour tout le lot).
  onConfirmBatch: (proposals: SafeProposal[]) => void;
  onNoMovement: (productId: string) => void;
  onSetDivisor: (productId: string, divisor: number) => void;
  onOpenProduct: (productId: string) => void;
  // Le fournisseur n'a plus rien à vérifier : bloc « Tout est prêt » (seulement s'il a des produits ce mois-ci).
  showDone: boolean;
  supplierLabel: string;
  nextSupplier?: { id: string; label: string };
  onNextSupplier: (supplierId: string) => void;
  // Entrée valide la première ligne sûre (désactivé quand un panneau est ouvert).
  keyboardEnabled: boolean;
}

const GRID = 'grid grid-cols-1 gap-x-4 gap-y-2 md:grid-cols-[36%_34%_30%]';

const primaryButtonClass =
  'min-h-[40px] rounded-xl border border-[#2F1D14] bg-[#2F1D14] px-4 py-2 text-sm font-black text-[#FFF7EA] transition hover:bg-[#4A2817] disabled:opacity-50';
const outlineButtonClass =
  'min-h-[40px] rounded-xl border border-[#8B6B54] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#2F1D14] transition hover:bg-white disabled:opacity-50';

const normalizeLabel = (value: string) => value.trim().toLocaleLowerCase('fr-FR');

// Valeur de contenance côté trame et côté fichier, lue dans « 50 cl ≠ 100 cl ».
const readContents = (candidate: ReviewCandidate) => {
  const [plan, file] = (candidate.grammageDetail ?? '').split(' ≠ ');
  return plan && file ? { plan, file } : null;
};

// Phrase d'alerte unique d'une ligne (rien si la ligne est sûre et sans nom changé).
const getAlertText = (card: ReviewCard, main: ReviewCandidate | undefined): string | null => {
  if (!main) return null;
  if (main.grammageDiffers) {
    const contents = readContents(main);
    return contents
      ? `Contenance différente : ${contents.plan} dans la trame, ${contents.file} dans le fichier`
      : 'Contenance différente';
  }
  if (main.claimedBy) return `Déjà relié à ${main.claimedBy}`;
  if (card.kind === 'autoRename' && card.previousName) return `Nom changé ce mois (avant : ${card.previousName})`;
  return null;
};

// Liste « Changer » : le choix précédent en tête, puis les autres noms proposés (jamais la proposition affichée).
const getMenuCandidates = (card: ReviewCard, main: ReviewCandidate | undefined): ReviewCandidate[] => {
  const others = card.candidates.filter(candidate => candidate !== main);
  return [...others.filter(c => c.tag === 'previous'), ...others.filter(c => c.tag !== 'previous')];
};

const ConversionCells: React.FC<{
  card: ReviewCard;
  canEdit: boolean;
  onSetDivisor: (productId: string, divisor: number) => void;
}> = ({ card, canEdit, onSetDivisor }) => {
  const toDraft = (value?: number) => (value !== undefined ? String(value).replace('.', ',') : '');
  const [draft, setDraft] = useState(toDraft(card.currentDivisor));
  useEffect(() => { setDraft(toDraft(card.currentDivisor)); }, [card.currentDivisor]);
  const parsed = Number(draft.replace(',', '.'));
  const isValid = draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0;
  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-2 text-sm font-bold text-[#2F1D14]">
        <span>1 {card.productUnit || 'unité du produit'} =</span>
        <input
          type="text"
          inputMode="decimal"
          value={draft}
          placeholder="valeur"
          aria-label={card.unitLabel}
          disabled={!canEdit}
          onChange={(event) => setDraft(event.target.value)}
          className="min-h-[40px] w-24 rounded-xl border border-[#8B6B54] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#2F1D14] outline-none focus:border-[#C86F24]"
        />
        <span>{card.importUnit || 'unité du fichier'}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!canEdit || !isValid}
          onClick={() => onSetDivisor(card.productId, parsed)}
          className={primaryButtonClass}
        >
          Valider
        </button>
      </div>
    </>
  );
};

const RatiosReviewPanel: React.FC<RatiosReviewPanelProps> = ({
  cards,
  orphanNames,
  monthLabel,
  canEdit,
  onConfirmAlias,
  onConfirmBatch,
  onNoMovement,
  onSetDivisor,
  onOpenProduct,
  showDone,
  supplierLabel,
  nextSupplier,
  onNextSupplier,
  keyboardEnabled,
}) => {
  // Une seule liste « Changer » ouverte à la fois ; la recherche libre garde son propre popover.
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [searchFor, setSearchFor] = useState<{ productId: string; rect: DOMRect } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const visibleCards = showAll ? cards : cards.slice(0, VISIBLE_CARDS);
  const hiddenCount = cards.length - visibleCards.length;
  const safeProposals = getSafeProposals(cards);
  // Ligne qui porte le bouton plein « Valider » : la première ligne sûre visible.
  const firstSafeCard = visibleCards.find(card => getBestCandidate(card));
  const firstSafeBest = firstSafeCard ? getBestCandidate(firstSafeCard) : undefined;

  // La liste se ferme avec Échap ou par un clic à l'extérieur.
  useEffect(() => {
    if (!menuFor) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuFor(null);
    };
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element) || menuRef.current?.contains(target) || target.closest('[data-menu-toggle]')) return;
      setMenuFor(null);
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [menuFor]);

  // Touche Entrée : valide la première ligne sûre. Aucune action définitive (ni « Pas vendu » ni conversion)
  // n'a de raccourci ; Entrée sur un bouton, un champ ou une liste garde son rôle.
  const menuOrSearchOpen = menuFor !== null || searchFor !== null;
  useEffect(() => {
    if (!keyboardEnabled || !canEdit || menuOrSearchOpen || !firstSafeCard || !firstSafeBest) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing) return;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]')) return;
      event.preventDefault();
      onConfirmAlias(firstSafeCard.productId, firstSafeBest.name);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canEdit, firstSafeBest, firstSafeCard, keyboardEnabled, menuOrSearchOpen, onConfirmAlias]);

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
            className="min-h-[40px] rounded-xl border border-[#2F6B38] bg-[#FFFDF8] px-4 py-2 text-sm font-black text-[#2F6B38] transition hover:bg-white"
          >
            Fournisseur suivant : {nextSupplier.label}
          </button>
        )}
      </section>
    );
  }

  const renderMenu = (card: ReviewCard, main: ReviewCandidate | undefined) => {
    const items = getMenuCandidates(card, main);
    return (
      <div
        ref={menuRef}
        role="menu"
        aria-label={`Changer le nom de ${card.productName}`}
        className="absolute left-0 top-full z-20 mt-1 w-full rounded-xl border border-[#8B6B54] bg-[#FFFDF8] py-1 shadow-[0_12px_28px_rgba(66,42,24,0.22)]"
      >
        {items.map((candidate) => {
          const contents = candidate.grammageDiffers ? readContents(candidate) : null;
          const blocked = candidate.claimedSameSupplier === true;
          return (
            <button
              key={`${candidate.tag ?? 'name'}-${candidate.name}`}
              type="button"
              role="menuitem"
              disabled={!canEdit || blocked}
              title={blocked ? 'Ce nom est déjà relié à un autre produit de ce fournisseur' : undefined}
              onClick={() => {
                setMenuFor(null);
                onConfirmAlias(card.productId, candidate.name);
              }}
              className="block min-h-[40px] w-full break-words px-3 py-2 text-left text-sm font-semibold text-[#2F1D14] hover:bg-[#F4ECDD] disabled:opacity-50"
            >
              {candidate.name}
              {candidate.grammageDiffers && (
                <span className="font-bold text-[#8A4A1E]"> · {contents ? contents.file : 'contenance différente'}</span>
              )}
              {candidate.claimedBy && <span className="font-bold text-[#8A4A1E]"> · déjà relié à {candidate.claimedBy}</span>}
              {candidate.tag === 'previous' && <span className="text-[#6B4E3A]"> · choix précédent</span>}
            </button>
          );
        })}
        <button
          type="button"
          role="menuitem"
          disabled={!canEdit}
          onClick={(event) => {
            setSearchFor({ productId: card.productId, rect: event.currentTarget.getBoundingClientRect() });
            setMenuFor(null);
          }}
          className="block min-h-[40px] w-full px-3 py-2 text-left text-sm font-bold text-[#2F1D14] hover:bg-[#F4ECDD] disabled:opacity-50"
        >
          Rechercher un autre nom…
        </button>
        {main && (
          <button
            type="button"
            role="menuitem"
            disabled={!canEdit}
            onClick={() => {
              setMenuFor(null);
              onNoMovement(card.productId);
            }}
            className="block min-h-[40px] w-full border-t border-[#E2C39B] px-3 py-2 text-left text-sm font-bold text-[#2F1D14] hover:bg-[#F4ECDD] disabled:opacity-50"
          >
            Pas vendu
          </button>
        )}
      </div>
    );
  };

  const renderRow = (card: ReviewCard) => {
    const main = getMainCandidate(card);
    const best = getBestCandidate(card);
    const alertText = getAlertText(card, main);
    const menuToggle = (label: string) => (
      <button
        type="button"
        disabled={!canEdit}
        aria-haspopup="menu"
        data-menu-toggle="true"
        aria-expanded={menuFor === card.productId}
        onClick={() => setMenuFor(current => (current === card.productId ? null : card.productId))}
        className={outlineButtonClass}
      >
        {label}
      </button>
    );
    return (
      <div key={card.productId} className={`${GRID} border-t border-[#E2C39B] py-3`}>
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => onOpenProduct(card.productId)}
            title="Ouvrir le détail"
            className="max-w-full break-words rounded-lg text-left text-sm font-black text-[#2F1D14] underline-offset-2 hover:underline focus-visible:underline"
          >
            {card.productName}
          </button>
          {card.templateName && normalizeLabel(card.templateName) !== normalizeLabel(card.productName) && (
            <p className="break-words text-sm font-semibold text-[#6B4E3A]">Trame : {card.templateName}</p>
          )}
        </div>

        {card.kind === 'conversion' ? (
          <ConversionCells card={card} canEdit={canEdit} onSetDivisor={onSetDivisor} />
        ) : (
          <>
            <div className="relative min-w-0">
              {main ? (
                <p className="break-words text-sm font-semibold text-[#2F1D14]">{main.name}</p>
              ) : (
                <>
                  <p className="text-sm font-semibold text-[#2F1D14]">Aucun nom trouvé</p>
                  <p className="text-sm font-semibold text-[#6B4E3A]">Peut-être pas vendu ce mois</p>
                </>
              )}
              {alertText && <p className="mt-0.5 break-words text-sm font-bold text-[#8A4A1E]">{alertText}</p>}
              {menuFor === card.productId && renderMenu(card, main)}
              {searchFor?.productId === card.productId && (
                <RatiosMappingPopover
                  anchorRect={searchFor.rect}
                  orphanNames={orphanNames}
                  onSelect={(name) => {
                    onConfirmAlias(card.productId, name);
                    setSearchFor(null);
                  }}
                  onClose={() => setSearchFor(null)}
                />
              )}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {main ? (
                <>
                  <button
                    type="button"
                    data-primary-validate={best && card.productId === firstSafeCard?.productId ? 'true' : undefined}
                    disabled={!canEdit || main.claimedSameSupplier === true}
                    title={main.claimedSameSupplier ? 'Ce nom est déjà relié à un autre produit de ce fournisseur' : undefined}
                    onClick={() => onConfirmAlias(card.productId, main.name)}
                    className={best ? primaryButtonClass : outlineButtonClass}
                  >
                    {best ? 'Valider' : 'Valider quand même'}
                  </button>
                  {menuToggle('Changer')}
                </>
              ) : (
                <>
                  {menuToggle('Choisir un nom')}
                  <button type="button" disabled={!canEdit} onClick={() => onNoMovement(card.productId)} className={outlineButtonClass}>
                    Pas vendu
                  </button>
                </>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <section className="flex-none rounded-[24px] border border-[#D4922F] bg-[#FDF3E1] p-4 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2">
          <p className="text-sm font-black text-[#8A4A1E]">À vérifier</p>
          <p className="text-base font-black text-[#2F1D14]">
            {cards.length} produit{cards.length > 1 ? 's' : ''} · {monthLabel}
          </p>
        </div>
        {safeProposals.length > 0 && (
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => onConfirmBatch(safeProposals)}
            className={primaryButtonClass}
          >
            Valider les {safeProposals.length} proposition{safeProposals.length > 1 ? 's' : ''} sûre{safeProposals.length > 1 ? 's' : ''}
          </button>
        )}
      </div>

      <div role="table" aria-label="Produits à vérifier">
        <div role="row" className={`${GRID} hidden pb-2 text-sm font-black text-[#6B4E3A] md:grid`}>
          <span role="columnheader">Produit de la trame</span>
          <span role="columnheader">Nom trouvé dans le fichier</span>
          <span role="columnheader">Action</span>
        </div>
        {visibleCards.map(renderRow)}
      </div>

      {cards.length > VISIBLE_CARDS && (
        <button
          type="button"
          onClick={() => setShowAll(value => !value)}
          className={`${outlineButtonClass} mt-2 w-full`}
        >
          {showAll ? 'Voir moins' : `Voir les ${hiddenCount} autres`}
        </button>
      )}
    </section>
  );
};

export default RatiosReviewPanel;
