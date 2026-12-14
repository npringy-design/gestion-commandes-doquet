import React, { useEffect, useMemo, useState } from 'react';
import { getNameContents } from '../utils/ratioImportNames';
import type { ReviewCandidate, ReviewCard } from '../utils/ratioPageModel';
import { getBestCandidate, getMainCandidate, type SafeProposal } from '../utils/ratioReviewGestures';

// Bloc « À vérifier » : un tableau, une ligne par produit non Prêt du mois et du fournisseur choisis.
// Colonne 1 : le produit (un clic ouvre le détail). Colonne 2 : le nom trouvé dans le fichier (une seule
// proposition, sans couleur) et, au besoin, une phrase d'alerte. Colonne 3 : les actions.
// Toutes les lignes sont affichées (le bouton groupé n'agit que sur des lignes visibles). Elles arrivent dans l'ordre de la page.

interface RatiosReviewPanelProps {
  cards: ReviewCard[];
  orphanNames: string[];
  monthLabel: string;
  canEdit: boolean;
  onConfirmAlias: (productId: string, importName: string) => void;
  // Déplace un nom d'un autre produit du même fournisseur vers ce produit (après confirmation dans la ligne).
  onMoveAlias: (productId: string, importName: string, fromProductId: string) => void;
  // Propositions sûres qui passeront Prêt, validées d'un coup (un seul « Annuler » pour tout le lot).
  safeProposals: SafeProposal[];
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

const GRID = '-mx-2 grid grid-cols-1 gap-x-4 gap-y-2 rounded-xl px-2 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_228px] md:items-start';

const primaryButtonClass =
  'min-h-[40px] rounded-xl border border-[#2F1D14] bg-[#2F1D14] px-4 py-2 text-sm font-black text-[#FFF7EA] transition hover:bg-[#4A2817] disabled:opacity-50';
const outlineButtonClass =
  'min-h-[40px] rounded-xl border border-[#8B6B54] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#2F1D14] transition hover:bg-white disabled:opacity-50';

// Colonne Action : deux emplacements de largeur fixe, identiques sur toutes les lignes.
const SLOT = 'w-[110px] shrink-0 justify-center text-center';
const ACTION_CELL = 'flex flex-wrap items-start justify-start gap-2 md:flex-nowrap';
const EmptySlot = () => <span aria-hidden="true" className="w-[110px] shrink-0" />;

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
      <div className="flex min-h-[40px] min-w-0 flex-wrap items-center gap-2 text-sm font-bold text-[#2F1D14]">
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
      <div className={ACTION_CELL}>
        <button
          type="button"
          disabled={!canEdit || !isValid}
          onClick={() => onSetDivisor(card.productId, parsed)}
          className={`${primaryButtonClass} ${SLOT}`}
        >
          Valider
        </button>
        <EmptySlot />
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
  onMoveAlias,
  safeProposals,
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
  // Une seule ligne dépliée à la fois (« Changer ») : elle s'agrandit sur place, rien ne flotte.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // Texte de recherche d'une seule ligne à la fois (le champ des lignes sans proposition est toujours visible).
  const [searchBox, setSearchBox] = useState<{ productId: string; text: string } | null>(null);
  const searchTextOf = (productId: string) => (searchBox?.productId === productId ? searchBox.text : '');
  // Nom déjà relié à un produit du même fournisseur : la confirmation de déplacement s'affiche dans la ligne.
  const [confirmMove, setConfirmMove] = useState<{ productId: string; name: string } | null>(null);
  const sortedOrphans = useMemo(
    () => [...orphanNames].sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })),
    [orphanNames],
  );
  const closeExpanded = () => {
    setExpandedId(null);
    setSearchBox(null);
    setConfirmMove(null);
  };
  const toggleExpanded = (productId: string) => {
    setSearchBox(null);
    setConfirmMove(null);
    setExpandedId(current => (current === productId ? null : productId));
  };

  // Ligne qui porte le bouton plein « Valider » : la première ligne sûre.
  const firstSafeCard = cards.find(card => getBestCandidate(card));
  const firstSafeBest = firstSafeCard ? getBestCandidate(firstSafeCard) : undefined;

  // La ligne dépliée se ferme avec Échap, « Fermer » ou le choix d'un nom ; un clic ailleurs ne ferme rien.
  useEffect(() => {
    if (!expandedId) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpandedId(null);
        setSearchBox(null);
        setConfirmMove(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [expandedId]);

  // Une ligne qu'on déplie reste visible.
  useEffect(() => {
    if (!expandedId) return;
    document.getElementById(`ratio-review-row-${expandedId}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [expandedId]);

  // Touche Entrée : valide la première ligne sûre. Aucune action définitive (ni « Pas vendu » ni conversion)
  // n'a de raccourci ; Entrée sur un bouton, un champ ou une liste garde son rôle.
  const menuOrSearchOpen = expandedId !== null;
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

  // Case dépliée : trois éléments distincts, alignés sur le nom proposé : la liste des noms (fond blanc, contour fin),
  // la recherche (vrai champ de saisie), puis « Pas vendu ce mois » en petit bouton secondaire.
  const listBoxClass = 'overflow-hidden rounded-xl border border-[#C9B8A3] bg-white';
  const rowClass = 'flex min-h-[40px] w-full items-center gap-x-1 break-words px-3 py-2 text-left text-sm font-semibold text-[#2F1D14]';
  const choiceClass = `${rowClass} cursor-pointer transition hover:bg-[#F4ECDD] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent`;

  // Contenance courte à la suite du nom, en orange seulement si elle diffère de la trame.
  const renderContents = (name: string, differs: boolean) => {
    const contents = getNameContents(name);
    return contents ? <span className={differs ? 'font-bold text-[#8A4A1E]' : 'text-[#6B4E3A]'}> · {contents}</span> : null;
  };

  // Champ de recherche (loupe) et ses résultats, dans le style de la liste. Un nom choisi valide la ligne.
  const renderSearch = (card: ReviewCard, placeholder: string) => {
    const text = searchTextOf(card.productId);
    const query = text.trim().toLocaleLowerCase('fr-FR');
    const known = new Set(card.candidates.map(candidate => normalizeLabel(candidate.name)));
    // Les noms qui commencent par le texte tapé passent en premier, puis l'ordre alphabétique.
    const found = query
      ? sortedOrphans
        .filter((name, index, all) => (
          name.toLocaleLowerCase('fr-FR').includes(query) && !known.has(normalizeLabel(name)) && all.indexOf(name) === index
        ))
        .sort((x, y) => {
          const xStarts = x.toLocaleLowerCase('fr-FR').startsWith(query) ? 0 : 1;
          const yStarts = y.toLocaleLowerCase('fr-FR').startsWith(query) ? 0 : 1;
          return xStarts - yStarts || x.localeCompare(y, 'fr', { sensitivity: 'base' });
        })
        .filter((_, index) => index < 8)
      : [];
    return (
      <div>
        <div className="relative">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6B4E3A]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="9" cy="9" r="6" />
            <path d="M14 14l4 4" />
          </svg>
          <input
            type="search"
            value={text}
            disabled={!canEdit}
            placeholder={placeholder}
            aria-label={placeholder}
            onChange={(event) => setSearchBox({ productId: card.productId, text: event.target.value })}
            className="min-h-[40px] w-full rounded-xl border border-[#8B6B54] bg-white py-2 pl-9 pr-3 text-sm font-semibold text-[#2F1D14] outline-none placeholder:text-[#6B4E3A] focus:border-[#C86F24]"
          />
        </div>
        {query && (
          <div className={`${listBoxClass} mt-1 divide-y divide-[#EADBC4]`}>
            {found.length > 0 ? found.map(name => (
              <button
                key={name}
                type="button"
                disabled={!canEdit}
                onClick={() => {
                  closeExpanded();
                  onConfirmAlias(card.productId, name);
                }}
                className={choiceClass}
              >
                <span>
                  {name}
                  {renderContents(name, false)}
                </span>
              </button>
            )) : <p className={`${rowClass} text-[#6B4E3A]`}>Aucun nom disponible</p>}
          </div>
        )}
      </div>
    );
  };

  const renderExpanded = (card: ReviewCard, main: ReviewCandidate | undefined) => {
    const items = getMenuCandidates(card, main);
    const hasNameList = !!main || items.length > 0;
    return (
      <div role="group" aria-label={`Changer le nom de ${card.productName}`} className="mt-1 space-y-2">
        {hasNameList && (
          <div className={`${listBoxClass} divide-y divide-[#EADBC4]`}>
            {main && (
              <p className={rowClass}>
                <span>
                  {main.name}
                  {renderContents(main.name, main.grammageDiffers)}
                  <span className="text-[#6B4E3A]"> · proposé</span>
                </span>
              </p>
            )}
            {items.map((candidate) => {
              const claimed = !!candidate.claimedBy;
              const asksToMove = claimed && candidate.claimedSameSupplier === true;
              if (confirmMove?.productId === card.productId && confirmMove.name === candidate.name) {
                return (
                  <div key={`confirm-${candidate.name}`} className="space-y-2 bg-[#FDF3E1] px-3 py-2 text-sm font-semibold text-[#2F1D14]">
                    <p className="break-words">
                      Ce nom est relié à {candidate.claimedBy}. Le déplacer ici ? {candidate.claimedBy} repassera à vérifier.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={!canEdit || !candidate.claimedById}
                        onClick={() => {
                          const fromId = candidate.claimedById;
                          closeExpanded();
                          if (fromId) onMoveAlias(card.productId, candidate.name, fromId);
                        }}
                        className={primaryButtonClass}
                      >
                        Déplacer
                      </button>
                      <button type="button" onClick={() => setConfirmMove(null)} className={outlineButtonClass}>Annuler</button>
                    </div>
                  </div>
                );
              }
              return (
                <button
                  key={`${candidate.tag ?? 'name'}-${candidate.name}`}
                  type="button"
                  disabled={!canEdit}
                  title={claimed ? `Déjà relié à ${candidate.claimedBy}` : undefined}
                  onClick={() => {
                    if (asksToMove) {
                      setConfirmMove({ productId: card.productId, name: candidate.name });
                      return;
                    }
                    closeExpanded();
                    onConfirmAlias(card.productId, candidate.name);
                  }}
                  className={`${choiceClass} ${claimed ? 'text-[#8B7B6B]' : ''}`}
                >
                  <span>
                    {candidate.name}
                    {renderContents(candidate.name, candidate.grammageDiffers)}
                    {candidate.tag === 'previous' && <span className="text-[#6B4E3A]"> · choix précédent</span>}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {renderSearch(card, 'Rechercher un autre nom du fichier')}

        {main && (
          <button
            type="button"
            disabled={!canEdit}
            onClick={() => {
              closeExpanded();
              onNoMovement(card.productId);
            }}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#8B6B54] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#2F1D14] transition hover:bg-white disabled:opacity-50"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="10" cy="10" r="7" />
              <path d="M5 15L15 5" />
            </svg>
            Pas vendu ce mois
          </button>
        )}
      </div>
    );
  };

  const renderRow = (card: ReviewCard) => {
    const main = getMainCandidate(card);
    const best = getBestCandidate(card);
    const alertText = getAlertText(card, main);
    const expanded = expandedId === card.productId;
    const menuToggle = (label: string) => (
      <button
        type="button"
        disabled={!canEdit}
        aria-expanded={expanded}
        onClick={() => toggleExpanded(card.productId)}
        className={`${outlineButtonClass} ${SLOT}`}
      >
        {expanded ? 'Fermer' : label}
      </button>
    );
    return (
      <div key={card.productId} id={`ratio-review-row-${card.productId}`} className={`${GRID} border-t border-[#E2C39B] py-3 ${expanded ? 'bg-[#F6E7CC]' : ''}`}>
        <div className="min-w-0">
          <div className="pt-[10px] leading-5">
            <button
              type="button"
              onClick={() => onOpenProduct(card.productId)}
              title="Ouvrir le détail"
              className="max-w-full break-words rounded-lg text-left text-sm font-black text-[#2F1D14] underline-offset-2 hover:underline focus-visible:underline"
            >
              {card.productName}
            </button>
          </div>
          {card.templateName && normalizeLabel(card.templateName) !== normalizeLabel(card.productName) && (
            <p className="break-words text-sm font-semibold text-[#6B4E3A]">Trame : {card.templateName}</p>
          )}
        </div>

        {card.kind === 'conversion' ? (
          <ConversionCells card={card} canEdit={canEdit} onSetDivisor={onSetDivisor} />
        ) : (
          <>
            <div className="min-w-0">
              {main ? (
                !expanded && <p className="break-words pt-[10px] text-sm font-semibold leading-5 text-[#2F1D14]">{main.name}</p>
              ) : (
                <p className="pt-[10px] text-sm font-semibold leading-5 text-[#2F1D14]">Aucun nom trouvé</p>
              )}
              {main && expanded && renderExpanded(card, main)}
              {alertText && <p className="mt-0.5 break-words text-sm font-bold text-[#8A4A1E]">{alertText}</p>}
              {!main && (
                <div className="space-y-2">
                  {getMenuCandidates(card, main).length > 0 && (
                    <div className={`${listBoxClass} divide-y divide-[#EADBC4]`}>
                      {getMenuCandidates(card, main).map(candidate => (
                        <button
                          key={`${candidate.tag ?? 'name'}-${candidate.name}`}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => onConfirmAlias(card.productId, candidate.name)}
                          className={choiceClass}
                        >
                          <span>
                            {candidate.name}
                            {renderContents(candidate.name, candidate.grammageDiffers)}
                            {candidate.tag === 'previous' && <span className="text-[#6B4E3A]"> · choix précédent</span>}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  {renderSearch(card, 'Rechercher un nom du fichier')}
                </div>
              )}
            </div>
            <div className={ACTION_CELL}>
              {main ? (
                <>
                  <button
                    type="button"
                    data-primary-validate={best && card.productId === firstSafeCard?.productId ? 'true' : undefined}
                    disabled={!canEdit || main.claimedSameSupplier === true}
                    title={main.claimedSameSupplier ? 'Ce nom est déjà relié à un autre produit de ce fournisseur' : undefined}
                    onClick={() => onConfirmAlias(card.productId, main.name)}
                    className={`${primaryButtonClass} ${SLOT}`}
                  >
                    Valider
                  </button>
                  {menuToggle('Changer')}
                </>
              ) : (
                <>
                  <button type="button" disabled={!canEdit} onClick={() => onNoMovement(card.productId)} className={`${outlineButtonClass} ${SLOT}`}>
                    Pas vendu
                  </button>
                  <EmptySlot />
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
        {cards.map(renderRow)}
      </div>

    </section>
  );
};

export default RatiosReviewPanel;
