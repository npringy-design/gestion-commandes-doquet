// =============================================================
// pages/RatiosPage.tsx
// Page "Intelligence de Vente" - ratios par mois + mapping import
// Desktop only visuel aligned with PrepRatiosPage
// =============================================================

import React, { useState } from 'react';
import { MONTHS_ORDER, SupplierId } from '../constants';
import { SupplierConfig } from '../types';
import RatiosMappingPopover from '../components/RatiosMappingPopover';
import AppNavTile from '../components/AppNavTile';
import AiAssistantDrawer from '../components/AiAssistantDrawer';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../auth/AuthProvider';
import { canEditRatios } from '../lib/permissions';
import RatiosReviewPanel, { type RatioReviewItem } from '../components/RatiosReviewPanel';
import InventoryImportSettingsPanel from '../components/InventoryImportSettingsPanel';
import AiSuggestionsPanel, { type AiSuggestionRow } from '../components/AiSuggestionsPanel';
import {
  AiSuggestionError,
  buildAiProducts,
  checkAiSuggestionsAllowed,
  isAiTestUser,
  requestAiSuggestions,
} from '../utils/aiLinkSuggestions';
import { getImportedValueForProduct, hasAliasInImport, inspectInventoryCsv, readImportRows } from '../utils/csvHelpers';
import { cleanImportName, getAliasKeys, getNameGrammage, parseAliases } from '../utils/ratioImportNames';
import { getImportCandidates, getRatioImportLink } from '../utils/ratioImportMatching';
import { sortVisibleItemsAlphabetically } from '../utils/productOrder';
import { getOrderTemplateSupplierOptions } from '../utils/orderTemplateCatalog';

type AppState = ReturnType<typeof useAppState>;

interface RatiosPageProps {
  state:                 AppState;
  ratiosScrollRef:       React.RefObject<HTMLDivElement>;
  ratiosBottomScrollRef: React.RefObject<HTMLDivElement>;
  ratiosScrollWidth:     number;
  syncRatiosScroll:      (source: 'main' | 'bottom') => void;
}

const MONTH_LABELS: Record<string, string> = {
  jan: 'Jan', feb: 'Fév', mar: 'Mar', apr: 'Avr',
  may: 'Mai', jun: 'Jun', jul: 'Jul', aug: 'Aoû',
  sep: 'Sep', oct: 'Oct', nov: 'Nov', dec: 'Déc',
};

const hasFrozenMonthData = (product: any, month: string) =>
  !!product.ratioSnapshots?.[month] || Number(product.salesHistory?.[month] || 0) > 0;

type LinkState = 'linked' | 'linkedZero' | 'unlinked';

// Distingue une absence de liaison d'une liaison réelle dont la quantité vaut zéro.
// `null` signifie qu'aucune ligne n'a été trouvée ; `0` reste donc un résultat lié.
const getProductLinkState = (
  p: any,
  isFrozenDisplay: boolean,
  displayMonthKey: string,
  detailedInventory: any,
): LinkState => {
  const frozenSnapshot = isFrozenDisplay ? p.ratioSnapshots?.[displayMonthKey] : undefined;
  if (frozenSnapshot) {
    const frozenSalesValue = Number(frozenSnapshot.salesValue || 0);
    if (frozenSnapshot.isLinked) return frozenSalesValue === 0 ? 'linkedZero' : 'linked';

    // Compatibilité avec les snapshots créés avant l'état violet : l'ancien code
    // marquait à tort une liaison à zéro comme non liée.
    if (frozenSalesValue === 0) {
      const frozenImportedValue = getImportedValueForProduct(
        detailedInventory[displayMonthKey],
        frozenSnapshot.searchName ?? p.searchName,
        p.importDivisor,
        undefined,
        undefined,
        { approximateFallback: false },
      );
      if (frozenImportedValue !== null) return 'linkedZero';
    }
    return 'unlinked';
  }

  const legacyFrozenValue = isFrozenDisplay
    ? Number(p.salesHistory?.[displayMonthKey] || 0)
    : 0;
  if (legacyFrozenValue !== 0) return 'linked';

  const liveImportedValue = isFrozenDisplay
    ? null
    : getImportedValueForProduct(
      detailedInventory[displayMonthKey],
      p.searchName,
      p.importDivisor,
      undefined,
      undefined,
      { approximateFallback: false },
    );
  if (liveImportedValue === null) {
    // « Aucun mouvement ce mois » : vente à 0 assumée, sans alerte.
    const isNoMovement = !isFrozenDisplay
      && getRatioImportLink(p, displayMonthKey)?.status === 'noMovement';
    return isNoMovement ? 'linkedZero' : 'unlinked';
  }
  return Number(liveImportedValue) === 0 ? 'linkedZero' : 'linked';
};

// Palette partagée : bordure, fond, champ et bouton rond dérivent du même état.
const LINK_STATE_STYLES: Record<LinkState, {
  border: string;
  bg: string;
  dot: string;
  input: string;
  title: string;
}> = {
  linked: {
    border: 'border-l-[#6D8F4E]',
    bg: 'bg-[#F2F7EC]',
    dot: 'bg-[#6D8F4E]',
    input: 'border-transparent text-[#24160F]',
    title: 'Produit lié avec ventes trouvées',
  },
  linkedZero: {
    border: 'border-l-[#7C3AED]',
    bg: 'bg-[#F5F0FF]',
    dot: 'bg-[#7C3AED]',
    input: 'border-violet-300 text-violet-800',
    title: 'Produit lié — montant trouvé à 0',
  },
  unlinked: {
    border: 'border-l-[#D4922F]',
    bg: 'bg-[#FDF3E1]',
    dot: 'bg-[#D4922F]',
    input: 'border-amber-300 text-amber-700',
    title: 'Produit non lié — recherche nécessaire',
  },
};

const onEnterBlur: React.KeyboardEventHandler<HTMLInputElement> = (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    event.currentTarget.blur();
  }
};

const formatWholeVisual = (value: unknown) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return '–';
  return Math.ceil(numeric).toLocaleString('fr-FR');
};

const ProductCard: React.FC<{
  p: any;
  idx: number;
  total: number;
  state: AppState;
  canEdit: boolean;
  displayMonthKey: string;
  draggingId: string | null;
  dropTargetId: string | null;
  onDragStart: (id: string) => void;
  onDragTarget: (id: string) => void;
  onDrop: (targetId: string) => void;
  onDragEnd: () => void;
}> = ({
  p,
  idx,
  state,
  canEdit,
  displayMonthKey,
  draggingId,
  dropTargetId,
  onDragStart,
  onDragTarget,
  onDrop,
  onDragEnd,
}) => {
  const [expanded, setExpanded] = useState(false);
  // Une carte `draggable` capte le clic-glissé même à l'intérieur d'un champ de
  // saisie : le déplacement de la carte l'emporte sur la sélection de texte.
  // Pendant le survol ou la saisie d'un champ, la carte n'est donc plus déplaçable.
  const [textFieldActive, setTextFieldActive] = useState(false);
  const textFieldDragGuard = {
    onMouseEnter: () => setTextFieldActive(true),
    onMouseLeave: (event: React.MouseEvent<HTMLInputElement>) => {
      if (document.activeElement !== event.currentTarget) setTextFieldActive(false);
    },
    onFocus: () => setTextFieldActive(true),
  };
  const mappingButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const [mappingAnchorRect, setMappingAnchorRect] = React.useState<DOMRect | null>(null);
  const {
    selectedProductIds, toggleProductSelection,
    handleNameChange,
    updateSearchName, updateImportDivisor,
    addRatioAlias, removeRatioAlias,
    activeMappingId, setActiveMappingId,
    products, detailedInventory,
    toggleProductValidateMonth,
    getProductStats,
  } = state;

  const { avgRatio, mR, mS } = getProductStats(p);
  const supplierId = String(p.supplierId || 'doquet');
  const allAvailableImportNames = state.getAvailableImportNamesForSupplier(supplierId);
  const isFrozenDisplay = state.isRatioProductMonthFrozen(p.id, supplierId, displayMonthKey);
  const frozenSnapshot = isFrozenDisplay ? p.ratioSnapshots?.[displayMonthKey] : undefined;
  const displaySearchName = frozenSnapshot?.searchName ?? p.searchName;
  const linkState = getProductLinkState(p, isFrozenDisplay, displayMonthKey, detailedInventory);
  const alert = linkState === 'unlinked';
  const importLinkStatus = isFrozenDisplay ? undefined : getRatioImportLink(p, displayMonthKey)?.status;
  const aliases = parseAliases(p.searchName);
  const stateStyle = LINK_STATE_STYLES[linkState];
  const selected   = selectedProductIds.has(p.id);
  const cardStateClasses = selected
    ? 'border-l-[#B85B2B] border-y-[#D8AE77] border-r-[#D8AE77] bg-[#FFF4E4]'
    : `${stateStyle.border} border-y-[#D8CAB8] border-r-[#D8CAB8] ${stateStyle.bg}`;
  const isDragging = draggingId === p.id;
  const isDropTarget = dropTargetId === p.id && draggingId !== p.id;

  const isInteractiveDragTarget = (target: EventTarget | null) => (
    target instanceof HTMLElement
    && !!target.closest('input, button, select, textarea, a')
  );

  return (
    <div
      draggable={canEdit && !textFieldActive}
      onDragStart={(event) => {
        if (!canEdit || isInteractiveDragTarget(event.target)) {
          event.preventDefault();
          return;
        }
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', p.id);
        onDragStart(p.id);
      }}
      onDragEnter={() => {
        if (draggingId && draggingId !== p.id) onDragTarget(p.id);
      }}
      onDragOver={(event) => {
        if (!draggingId || draggingId === p.id) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        onDragTarget(p.id);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDrop(p.id);
      }}
      onDragEnd={onDragEnd}
      className={`relative rounded-[22px] border-l-[6px] border-y border-r transition-all shadow-[0_10px_22px_rgba(66,42,24,0.07)] ${canEdit ? 'cursor-grab active:cursor-grabbing' : ''} ${isDragging ? 'scale-[0.98] opacity-45' : ''} ${isDropTarget ? 'ring-4 ring-[#F7B24A] ring-offset-2' : ''} ${cardStateClasses}`}
    >
      <div className="flex items-center gap-2 p-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={() => toggleProductSelection(p.id)}
          disabled={!canEdit}
          className="h-5 w-5 shrink-0 cursor-pointer accent-[#C86F24]"
        />
        <input
          className={`min-w-0 flex-1 rounded-xl border bg-[#FFFDF8] px-3 py-2 text-sm font-black italic outline-none disabled:pointer-events-none ${stateStyle.input}`}
          value={displaySearchName}
          placeholder="Nom produit dans l'import..."
          onChange={e => updateSearchName(p.id, e.target.value)}
          onMouseDown={e => e.stopPropagation()}
          {...textFieldDragGuard}
          onBlur={() => setTextFieldActive(false)}
          disabled={!canEdit || isFrozenDisplay}
        />
        <div className="relative z-[70] shrink-0 overflow-visible">
          <button
            ref={mappingButtonRef}
            type="button"
            onClick={() => {
              const nextOpen = activeMappingId !== p.id;
              setActiveMappingId(nextOpen ? p.id : null);
              setMappingAnchorRect(nextOpen ? mappingButtonRef.current?.getBoundingClientRect() ?? null : null);
            }}
            disabled={!canEdit || isFrozenDisplay}
            className={`flex h-9 w-9 items-center justify-center rounded-full ${stateStyle.dot} text-white shadow-sm transition hover:opacity-90 disabled:pointer-events-none disabled:opacity-50`}
            title={stateStyle.title}
          >
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 20 20">
              <path d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-11a1 1 0 10-2 0v3.586L7.707 9.293a1 1 0 00-1.414 1.414l3 3a1 1 0 001.414 0l3-3a1 1 0 00-1.414-1.414L11 10.586V7z"/>
            </svg>
          </button>
          {activeMappingId === p.id && !isFrozenDisplay && (
            <div className="absolute right-0 top-[calc(100%+10px)] z-[9999] w-[320px] max-w-[calc(100vw-32px)] overflow-visible">
              <RatiosMappingPopover
                anchorRect={mappingAnchorRect}
                orphanNames={Array.from(allAvailableImportNames).filter((name) => {
                  const nameKey = cleanImportName(String(name));
                  return !products.some((pr) => (
                    pr.supplierId === p.supplierId &&
                    getAliasKeys(pr.searchName).has(nameKey)
                  ));
                })}
                onSelect={n => { if (!canEdit) return; addRatioAlias(p.id, n); setActiveMappingId(null); setMappingAnchorRect(null); }}
                onClose={() => { setActiveMappingId(null); setMappingAnchorRect(null); }}
              />
            </div>
          )}
        </div>
        <div className="shrink-0 rounded-xl border border-[#D8CAB8] bg-[#F6EFE6] px-2.5 py-1 text-center">
          <div className="text-[8px] font-black uppercase text-[#8B5A35]">Ratio</div>
          <div className="text-sm font-black leading-none text-[#2F1D14]">{avgRatio.toFixed(3)}</div>
        </div>
        {canEdit && (
          <span
            className="select-none text-lg font-black tracking-[-0.2em] text-[#A88569]"
            title="Maintenir le clic gauche pour déplacer la carte"
            aria-hidden="true"
          >
            ⠿
          </span>
        )}
        <button
          onClick={() => setExpanded(v => !v)}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#D8CAB8] bg-[#F6EFE6] text-[#6A432D]"
        >
          <svg className={`w-4 h-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/>
          </svg>
        </button>
      </div>

      {(importLinkStatus === 'auto' || importLinkStatus === 'noMovement') && (
        <div className="px-3 pb-2 text-[10px] font-black uppercase tracking-[0.08em] text-[#7C3AED]">
          {importLinkStatus === 'auto' ? 'Lié automatiquement' : 'Aucun mouvement ce mois'}
        </div>
      )}

      {expanded && (
        <div className="flex flex-col gap-3 border-t border-[#E2C39B] bg-[#F8F0E6]/80 p-3">
          <div className="flex gap-2">
            <div className="flex-1 min-w-0">
              <div className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Nom affiché dans les commandes</div>
              <div className="flex items-center gap-1">
                <input
                  className="min-w-0 flex-1 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase text-[#24160F] outline-none focus:border-[#C86F24]"
                  key={`${p.id}-name-${p.name}`}
                  defaultValue={p.name}
                  placeholder="Nom visible dans les commandes..."
                  {...textFieldDragGuard}
                  onBlur={e => {
                    setTextFieldActive(false);
                    if (e.target.value !== p.name) handleNameChange(p.id, e.target.value);
                  }}
                  onKeyDown={onEnterBlur}
                  onMouseDown={e => e.stopPropagation()}
                  disabled={!canEdit}
                />
              </div>
              {p.storageUnit && (
                <div className="mt-1 text-[10px] font-semibold text-gray-400">{p.storageUnit}</div>
              )}
              {aliases.length > 0 && (
                <div className="mt-2">
                  <div className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Noms reconnus dans l'import</div>
                  <div className="flex flex-wrap gap-1.5">
                    {aliases.map((alias) => (
                      <span
                        key={alias}
                        className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#E2C39B] bg-[#FFFDF8] px-2 py-1 text-[11px] font-bold text-[#6C3C2B]"
                      >
                        <span className="truncate">{alias}</span>
                        {canEdit && !isFrozenDisplay && (
                          <button
                            type="button"
                            onClick={() => removeRatioAlias(p.id, alias)}
                            title="Retirer ce nom"
                            aria-label={`Retirer le nom ${alias}`}
                            className="shrink-0 rounded px-1 text-[12px] font-black leading-none text-[#B5412D] hover:bg-[#FDECE6]"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="shrink-0 w-20">
              <div className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">÷ KG→U</div>
              <input
                type="number"
                value={p.importDivisor ?? ''}
                onChange={e => updateImportDivisor(p.id, e.target.value)}
                disabled={!canEdit || isFrozenDisplay}
                className="w-full rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-2 py-2 text-center text-sm font-black text-[#6A432D] outline-none focus:border-[#C86F24]"
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Ventes & ratios par mois</div>
            <div className="grid grid-cols-6 gap-1 2xl:grid-cols-12">
              {MONTHS_ORDER.map(m => {
                const supplierMonthFrozen = state.isRatioSupplierMonthFrozen(supplierId, m);
                const productMonthFrozen = state.isRatioProductMonthFrozen(p.id, supplierId, m);
                return (
                <div key={m} className={`rounded-lg p-1.5 text-center ${mS[m].isValidated ? 'border border-[#6D8F4E] bg-[#F1F5E9]' : mS[m].isImported ? 'border border-[#D8AE77] bg-[#FFF7EA]' : 'border border-[#E8D8C6] bg-[#FFFDF8]'}`}>
                  <div className="mb-0.5 text-[8px] font-black uppercase text-[#8B6B54]">{MONTH_LABELS[m]}</div>
                  <div className={`mb-0.5 text-xs font-black leading-none ${mS[m].isValidated ? 'text-[#2F6B38]' : mS[m].isImported ? 'text-[#A85F2A]' : 'text-[#B7A08D]'}`}>
                    {formatWholeVisual(mS[m].value)}
                  </div>
                  <div className="font-mono text-[8px] text-[#2F7A42]">{mR[m].toFixed(2)}</div>
                  <button
                    onClick={() => toggleProductValidateMonth(p.id, m)}
                    disabled={!canEdit || !supplierMonthFrozen}
                    title={supplierMonthFrozen ? 'Agir uniquement sur ce produit' : 'Le mois du fournisseur est déjà ouvert'}
                    className={`mt-0.5 w-full rounded py-0.5 text-[7px] font-black uppercase disabled:cursor-not-allowed disabled:opacity-50 ${productMonthFrozen ? 'bg-[#2F7A42] text-white' : supplierMonthFrozen ? 'bg-[#F0A33A] text-white' : 'bg-[#F3DDC0] text-[#8B6B54]'}`}
                  >
                    {!supplierMonthFrozen ? 'Ouvert' : productMonthFrozen ? 'Défiger' : 'Refiger'}
                  </button>
                </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <span className="text-[9px] font-bold uppercase text-[#8B6B54]">Ordre : #{idx + 1}</span>
            <span className="text-[9px] font-black uppercase tracking-[0.08em] text-[#A85F2A]">
              Maintenir et déplacer la carte
            </span>
          </div>
        </div>
      )}
    </div>
  );
};

const RatiosPage: React.FC<RatiosPageProps> = ({
  state,
}) => {
  const { profile, user } = useAuth();
  const canEdit = canEditRatios(profile);
  const [showOnlyUnlinked, setShowOnlyUnlinked] = React.useState(false);
  const [draggingId, setDraggingId] = React.useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = React.useState<string | null>(null);

  const {
    setView,
    ratioTab, setRatioTab,
    products,
    supplierConfigs,
    selectedProductIds, setSelectedProductIds,
    addNewProduct,
    deleteSelectedProducts,
    reorderProducts,
    sortProductsAlphabetically,
  } = state;

  const supplierTabs: { id: SupplierId; label: string }[] = getOrderTemplateSupplierOptions(supplierConfigs)
    .map((config: SupplierConfig) => ({ id: config.id, label: config.name }));

  const safeRatioTab = supplierTabs.some(tab => tab.id === ratioTab)
    ? ratioTab
    : (supplierTabs[0]?.id ?? 'doquet');

  React.useEffect(() => {
    if (safeRatioTab !== ratioTab) setRatioTab(safeRatioTab);
  }, [ratioTab, safeRatioTab, setRatioTab]);

  const supplierRatioProducts = React.useMemo(() => {
    return products.filter(p => p.supplierId === safeRatioTab);
  }, [products, safeRatioTab]);

  const availableImportNames = React.useMemo(
    () => Array.from(state.getAvailableImportNamesForSupplier(safeRatioTab)),
    [safeRatioTab, state.getAvailableImportNamesForSupplier]
  );

  const activeSupplierLabel = supplierTabs.find(tab => tab.id === safeRatioTab)?.label ?? 'Fournisseur';
  const workMonthKey = String(state.getRatioWorkMonthForSupplier(safeRatioTab));
  const [displayMonthKey, setDisplayMonthKey] = React.useState<string>(workMonthKey);
  const workMonthCsv = state.detailedInventory[workMonthKey];

  // Premier affichage : rapproche le mois de travail s'il n'a jamais été traité.
  // Le statut par produit sert de marqueur, donc rien n'est relancé à chaque affichage.
  // Tous les fournisseurs du site sont traités, chacun sur son propre mois de travail.
  const supplierTabIds = supplierTabs.map(tab => tab.id).join('|');
  React.useEffect(() => {
    if (!canEdit || !state.supabaseLoaded) return;
    supplierTabIds.split('|').filter(Boolean).forEach((supplierId) => {
      const month = String(state.getRatioWorkMonthForSupplier(supplierId));
      if (!state.detailedInventory[month]) return;
      state.reconcileRatioMonth(month, { supplierId, onlyMissing: true });
    });
  }, [canEdit, state.detailedInventory, state.getRatioWorkMonthForSupplier, state.reconcileRatioMonth, state.supabaseLoaded, supplierTabIds]);

  const reviewItems = React.useMemo<RatioReviewItem[]>(() => {
    if (!workMonthCsv) return [];
    return supplierRatioProducts.flatMap((product): RatioReviewItem[] => {
      if (state.isRatioProductMonthFrozen(product.id, safeRatioTab, workMonthKey)) return [];
      const link = getRatioImportLink(product, workMonthKey);
      const productAliases = parseAliases(product.searchName);
      const expectedName = productAliases[productAliases.length - 1] ?? product.searchName;
      const productName = product.name || expectedName;

      if (link?.status === 'divisorToConfirm') {
        if (Number(product.importDivisor) > 0) return [];
        return [{ kind: 'divisor', productId: product.id, productName, expectedName }];
      }
      if (link?.status !== 'toConfirm' || hasAliasInImport(workMonthCsv, product.searchName)) return [];

      const found = getImportCandidates(product, workMonthKey, products, state.detailedInventory);
      return [{
        kind: 'link',
        productId: product.id,
        productName,
        expectedName,
        candidates: [
          ...found.same.map((name) => ({ name, grammageDiffers: false })),
          ...found.near.map((name) => ({ name, grammageDiffers: true })),
          ...found.similar.map((name) => ({
            name,
            grammageDiffers: getNameGrammage(name) !== getNameGrammage(expectedName),
          })),
        ],
      }];
    });
  }, [products, safeRatioTab, state.detailedInventory, state.isRatioProductMonthFrozen, supplierRatioProducts, workMonthCsv, workMonthKey]);

  const reviewOrphanNames = React.useMemo(() => {
    const claimed = new Set<string>();
    supplierRatioProducts.forEach((product) => getAliasKeys(product.searchName).forEach((key) => claimed.add(key)));
    const ignored = new Set(state.inventorySettings.ignoredLabels.map((item) => item.key));
    return availableImportNames.filter((name) => {
      const key = cleanImportName(name);
      return !claimed.has(key) && !ignored.has(key);
    });
  }, [availableImportNames, state.inventorySettings.ignoredLabels, supplierRatioProducts]);

  // Colonnes de l'import non trouvées avec certitude : à faire désigner (jamais de lecture à zéro silencieuse).
  const inventoryInspection = React.useMemo(
    () => inspectInventoryCsv(workMonthCsv),
    // Les choix mémorisés changent le résultat : ils sont relus via le module d'import.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [workMonthCsv, state.inventorySettings.columns],
  );

  // --- Test IA (compte réservé) : le bouton n'apparaît que si le serveur autorise ce compte.
  const [aiAllowed, setAiAllowed] = React.useState(false);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [aiInfo, setAiInfo] = React.useState<string | null>(null);
  const [aiRows, setAiRows] = React.useState<AiSuggestionRow[]>([]);

  React.useEffect(() => {
    // Sans VITE_AI_TEST_USER_ID (production, autres comptes) : aucun appel, aucun bouton.
    if (!canEdit || !state.supabaseLoaded || !isAiTestUser(user?.id)) return;
    let cancelled = false;
    void checkAiSuggestionsAllowed().then((allowed) => {
      if (!cancelled) setAiAllowed(allowed);
    });
    return () => { cancelled = true; };
  }, [canEdit, state.supabaseLoaded, user?.id]);

  // Les suggestions appartiennent à un fournisseur et à un mois : on les écarte si l'un change.
  React.useEffect(() => {
    setAiRows([]);
    setAiError(null);
    setAiInfo(null);
  }, [safeRatioTab, workMonthKey]);

  const aiProductChoices = React.useMemo(() => {
    const ids = new Set(reviewItems.filter((item) => item.kind === 'link').map((item) => item.productId));
    return supplierRatioProducts
      .filter((product) => ids.has(product.id))
      .map((product) => ({ id: product.id, name: product.name || product.searchName }));
  }, [reviewItems, supplierRatioProducts]);

  const runAiSuggestions = React.useCallback(async () => {
    setAiError(null);
    setAiInfo(null);
    setAiRows([]);
    // Seuls les libellés non retrouvés par les alias et les produits restant à relier partent à l'IA.
    const labels = reviewOrphanNames;
    const aiSource = supplierRatioProducts.filter((product) => aiProductChoices.some((choice) => choice.id === product.id));
    if (labels.length === 0 || aiSource.length === 0) {
      setAiInfo('Aucun libellé non lié ou aucun produit à relier : rien à proposer.');
      return;
    }
    const { aiProducts, idByRef } = buildAiProducts(aiSource.map((product) => ({
      id: product.id,
      name: product.name || product.searchName,
      packagingUnit: product.packagingUnit,
      packaging: product.packaging,
    })));

    setAiLoading(true);
    try {
      const suggestions = await requestAiSuggestions(labels, aiProducts);
      const kgKeys = new Set(
        readImportRows(workMonthCsv).filter((row) => /kg|kilo/.test(row.stockUnit)).map((row) => row.key),
      );
      const rows = suggestions.flatMap((suggestion): AiSuggestionRow[] => {
        const productId = idByRef.get(suggestion.productRef);
        const product = aiSource.find((candidate) => candidate.id === productId);
        if (!productId || !product) return [];
        return [{
          ...suggestion,
          productId,
          productName: product.name || product.searchName,
          divisorApplicable: suggestion.divisor !== null
            && kgKeys.has(cleanImportName(suggestion.label))
            && !(Number(product.importDivisor) > 0),
        }];
      });
      setAiRows(rows);
      setAiInfo(rows.length === 0 ? "L'IA n'a trouvé aucune correspondance sûre." : null);
    } catch (error) {
      setAiError(error instanceof AiSuggestionError
        ? error.message
        : "Le service d'IA est indisponible. La liaison manuelle reste disponible.");
    } finally {
      setAiLoading(false);
    }
  }, [aiProductChoices, reviewOrphanNames, supplierRatioProducts, workMonthCsv]);

  // Même chemin que « C'est celui-ci » : le libellé rejoint searchName, donc il sera retrouvé sans IA.
  const acceptAiSuggestion = React.useCallback((row: AiSuggestionRow, productId: string, applyDivisor: boolean) => {
    state.addRatioAlias(productId, row.label);
    if (applyDivisor && row.divisor !== null) state.setRatioProductDivisor(productId, row.divisor);
    setAiRows((prev) => prev.filter((candidate) => candidate.label !== row.label));
  }, [state.addRatioAlias, state.setRatioProductDivisor]);

  const rejectAiSuggestion = React.useCallback((label: string) => {
    setAiRows((prev) => prev.filter((candidate) => candidate.label !== label));
  }, []);

  React.useEffect(() => {
    setDisplayMonthKey(workMonthKey);
  }, [workMonthKey]);

  React.useEffect(() => {
    if (!MONTHS_ORDER.includes(displayMonthKey)) setDisplayMonthKey(workMonthKey);
  }, [displayMonthKey, workMonthKey]);

  const isLinkedProduct = React.useCallback(
    (p: any) => getProductLinkState(
      p,
      state.isRatioProductMonthFrozen(p.id, String(p.supplierId || 'doquet'), displayMonthKey),
      displayMonthKey,
      state.detailedInventory,
    ) !== 'unlinked',
    [displayMonthKey, state.detailedInventory, state.isRatioProductMonthFrozen],
  );

  const displaySourceProducts = React.useMemo(() => {
    return supplierRatioProducts.filter((product) => (
      !state.isRatioProductMonthFrozen(product.id, safeRatioTab, displayMonthKey)
      || hasFrozenMonthData(product, displayMonthKey)
    ));
  }, [displayMonthKey, safeRatioTab, state.isRatioProductMonthFrozen, supplierRatioProducts]);

  const displayedRatioProducts = React.useMemo(() => {
    if (!showOnlyUnlinked) return displaySourceProducts;
    return displaySourceProducts.filter(p => !isLinkedProduct(p));
  }, [displaySourceProducts, showOnlyUnlinked, isLinkedProduct]);

  const mappedProductsCount = displaySourceProducts.filter(isLinkedProduct).length;
  const alertProductsCount = displaySourceProducts.length - mappedProductsCount;
  const selectedVisibleCount = displayedRatioProducts.filter(p => selectedProductIds.has(p.id)).length;
  const displayedProductIds = React.useMemo(
    () => displayedRatioProducts.map(product => product.id),
    [displayedRatioProducts],
  );

  const isAlphabeticallySorted = React.useMemo(
    () => sortVisibleItemsAlphabetically(displayedRatioProducts, displayedProductIds) === displayedRatioProducts,
    [displayedProductIds, displayedRatioProducts],
  );

  const clearDragState = React.useCallback(() => {
    setDraggingId(null);
    setDropTargetId(null);
  }, []);

  const dropProductCard = React.useCallback((targetId: string) => {
    if (draggingId && draggingId !== targetId) {
      reorderProducts(draggingId, targetId, displayedProductIds);
    }
    clearDragState();
  }, [clearDragState, displayedProductIds, draggingId, reorderProducts]);
  const getAiContext = React.useCallback(() => {
    const topProducts = displaySourceProducts.slice(0, 80).map((p: any) => {
      const stats = state.getProductStats(p);
      const monthSales = stats.mS[displayMonthKey]?.value ?? 0;
      const monthRatio = stats.mR[displayMonthKey] ?? 0;
      return `${p.name || p.searchName || 'Produit sans nom'}: fournisseur=${activeSupplierLabel}, rechercheImport=${p.searchName || ''}, lié=${isLinkedProduct(p) ? 'oui' : 'non'}, ventesMois=${monthSales}, ratioMois=${monthRatio.toFixed(3)}`;
    });

    return [
      'Page: Calcul vente ratio.',
      'Source utilisée: import inventaire. La colonne quantité attendue est Conso Théorique Qté.',
      `Fournisseur actif: ${activeSupplierLabel}.`,
      `Mois de travail: ${workMonthKey}; mois affiché: ${displayMonthKey}; figé fournisseur=${state.isRatioSupplierMonthFrozen(safeRatioTab, displayMonthKey) ? 'oui' : 'non'}.`,
      `Produits fournisseur affichés: ${displaySourceProducts.length}; liés=${mappedProductsCount}; à revoir=${alertProductsCount}.`,
      `Imports disponibles sur mois de travail: ${availableImportNames.length}.`,
      'Produits visibles/extraits:',
      ...topProducts,
    ].join('\n');
  }, [activeSupplierLabel, alertProductsCount, availableImportNames.length, displayMonthKey, displaySourceProducts, isLinkedProduct, mappedProductsCount, safeRatioTab, state, workMonthKey]);

  return (
    <div className="min-h-[100dvh] bg-[radial-gradient(circle_at_12%_0%,rgba(247,178,74,0.18),transparent_30%),radial-gradient(circle_at_88%_8%,rgba(181,65,45,0.12),transparent_28%),linear-gradient(180deg,#FFF7EA_0%,#F8E6C7_52%,#E9C38B_100%)] text-[#2E1B12]">
      <div className="mx-auto flex min-h-[100dvh] max-w-[1760px] flex-col gap-3 p-3 lg:h-[100dvh] lg:min-h-0 lg:overflow-hidden lg:p-4">
        <header className="flex-none overflow-hidden rounded-[28px] border border-[#8B431C] bg-[linear-gradient(90deg,#2F1D14_0%,#5A2819_48%,#A85F2A_100%)] shadow-[0_18px_36px_rgba(66,42,24,0.18)]">
          <div className="flex flex-col gap-3 px-4 py-3 lg:px-5">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
              <div className="flex min-w-0 items-center gap-3">
              <AppNavTile onClick={() => setView('home')} eyebrow="Retour" icon="home" size="sm" tone="cream">Accueil</AppNavTile>
              <AppNavTile onClick={() => setView('stats')} eyebrow="Retour" icon="settings" size="sm" tone="cream">Paramètres</AppNavTile>
              <div className="hidden h-12 w-px bg-[#EBC28A]/55 sm:block" />
              <div className="min-w-0">
                <h2 className="truncate text-3xl font-black leading-none text-[#FFF7EA]">Calcul vente ratio</h2>
              </div>
              <AiAssistantDrawer placement="inline" title="Assistant IA - Vente ratio" getContext={getAiContext} />
            </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-2 lg:min-w-[260px]">
              <div className="rounded-2xl border border-[#EBC28A] bg-[#FFF7EA] px-3 py-2.5 shadow-sm">
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[#A85F2A]">OK</p>
                <p className="mt-1 text-sm font-black text-[#2F7A42]">{mappedProductsCount}</p>
              </div>
              <div className="rounded-2xl border border-[#EBC28A] bg-[#FFF7EA] px-3 py-2.5 shadow-sm">
                <p className="text-[9px] font-black uppercase tracking-[0.14em] text-[#A85F2A]">À revoir</p>
                <p className="mt-1 text-sm font-black text-[#B5412D]">{alertProductsCount}</p>
              </div>
              </div>
            </div>
            <div className="rounded-2xl border border-[#EBC28A]/70 bg-[#FFF7EA]/14 p-2">
              <p className="mb-2 text-[10px] font-black uppercase tracking-[0.16em] text-[#F7C05B]">Figer les mois de vente</p>
              <div className="grid grid-cols-6 gap-1.5 xl:grid-cols-12">
                {MONTHS_ORDER.map((month) => {
                  const locked = state.isRatioSupplierMonthFrozen(safeRatioTab, month);
                  const isSelected = month === displayMonthKey;
                  return (
                    <button
                      key={`sales-month-${month}`}
                      type="button"
                      onClick={() => {
                        setDisplayMonthKey(month);
                        state.toggleValidateMonth(month, safeRatioTab);
                      }}
                      disabled={!canEdit}
                      className={`min-h-[42px] rounded-xl border px-2 py-1 text-[10px] font-black uppercase tracking-[0.07em] transition disabled:opacity-50 ${
                        locked
                          ? 'border-emerald-700 bg-emerald-600 text-white shadow-sm'
                          : isSelected
                            ? 'border-[#D8A640] bg-[#FFE8A8] text-[#5B321E]'
                            : 'border-[#EBC28A] bg-[#FFF7EA] text-[#2F1D14] hover:bg-white'
                      }`}
                    >
                      <span className="block text-xs">{MONTH_LABELS[month]}</span>
                      <span className="block text-[8px]">{locked ? 'Fige' : 'Ouvert'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </header>

        <RatiosReviewPanel
          items={reviewItems}
          orphanNames={reviewOrphanNames}
          monthLabel={MONTH_LABELS[workMonthKey] ?? workMonthKey}
          canEdit={canEdit}
          onConfirmAlias={state.addRatioAlias}
          onNoMovement={state.markRatioProductNoMovement}
          onSetDivisor={state.setRatioProductDivisor}
        />

        {inventoryInspection && (
          <InventoryImportSettingsPanel
            canEdit={canEdit}
            monthLabel={MONTH_LABELS[workMonthKey] ?? workMonthKey}
            header={inventoryInspection.layout.header}
            missingRoles={inventoryInspection.layout.missing}
            sampleRows={inventoryInspection.sampleRows}
            unlinkedLabels={reviewOrphanNames}
            ignoredLabels={state.inventorySettings.ignoredLabels}
            onConfirmColumns={state.confirmInventoryColumns}
            onIgnoreLabel={state.ignoreImportLabel}
            onReactivateLabel={state.reactivateImportLabel}
          />
        )}

        {aiAllowed && (
          <AiSuggestionsPanel
            canEdit={canEdit}
            loading={aiLoading}
            error={aiError}
            info={aiInfo}
            rows={aiRows}
            productChoices={aiProductChoices}
            onRun={() => { void runAiSuggestions(); }}
            onAccept={acceptAiSuggestion}
            onReject={rejectAiSuggestion}
          />
        )}

        {!canEdit && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            Lecture seule sur les ratios pour votre rôle.
          </div>
        )}

        <nav className="flex-none rounded-[24px] border border-[#EBC28A] bg-[#FFF7EA]/92 p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)] backdrop-blur">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">Fournisseur</span>
            {supplierTabs.map(tab => (
              <button
                key={tab.id}
                onClick={() => setRatioTab(tab.id)}
                className={`min-h-[40px] rounded-2xl border px-4 py-2 text-[11px] font-black uppercase tracking-[0.08em] transition ${safeRatioTab === tab.id ? 'border-[#2F1D14] bg-[#2F1D14] text-[#FFF7EA] shadow-[0_8px_16px_rgba(54,24,12,0.16)]' : 'border-[#D8CAB8] bg-[#FFFCF6] text-[#6A432D] hover:border-[#A85F2A]'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </nav>

        <main className="grid min-h-0 flex-1 grid-cols-12 gap-3 overflow-hidden">
          <section className="col-span-12 flex min-h-0 flex-col overflow-hidden rounded-[28px] border border-[#EBC28A] bg-[#FFFDF8]/88 shadow-[0_16px_32px_rgba(66,42,24,0.10)] backdrop-blur">
            <div className="flex flex-col gap-3 border-b border-[#EBC28A] bg-[#FFF7EA]/95 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">Produits à paramétrer</p>
                <h3 className="text-xl font-black text-[#2F1D14]">{activeSupplierLabel}</h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => setShowOnlyUnlinked(v => !v)}
                  className={`rounded-[16px] border px-4 py-3 text-xs font-black uppercase tracking-[0.12em] shadow-sm transition ${showOnlyUnlinked ? 'border-[#2F1D14] bg-[#2F1D14] text-[#FFF7EA]' : 'border-[#D8AE77] bg-[#FFFDF8] text-[#6A432D] hover:bg-white'}`}
                >
                  {showOnlyUnlinked ? 'Tous les produits' : 'Produits non liés'}
                </button>
                <button
                  onClick={() => sortProductsAlphabetically(displayedProductIds)}
                  disabled={!canEdit || isAlphabeticallySorted}
                  className="rounded-[16px] border border-[#D8AE77] bg-[#FFFDF8] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-[#6A432D] shadow-sm transition hover:bg-white disabled:opacity-50"
                >
                  Trier A→Z
                </button>
                <button
                  onClick={addNewProduct}
                  disabled={!canEdit}
                  className="rounded-[16px] border border-[#D8AE77] bg-[#F7B24A] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-[#3A2116] shadow-sm transition hover:bg-[#FFC266] disabled:opacity-50"
                >
                  Ajouter produit
                </button>
                <button
                  onClick={deleteSelectedProducts}
                  disabled={!canEdit || selectedProductIds.size === 0}
                  className="rounded-[16px] border border-[#D9A08B] bg-[#FFF1EA] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-[#8A2F20] shadow-sm transition hover:bg-white disabled:opacity-50"
                >
                  Supprimer produit
                </button>
                <button
                  onClick={() => setSelectedProductIds(
                    selectedVisibleCount === displayedRatioProducts.length
                      ? new Set()
                      : new Set(displayedRatioProducts.map(p => p.id))
                  )}
                  disabled={!canEdit || displayedRatioProducts.length === 0}
                  className="rounded-[16px] border border-[#D8AE77] bg-[#FFFDF8] px-4 py-3 text-xs font-black uppercase tracking-[0.12em] text-[#6A432D] shadow-sm transition hover:bg-white disabled:opacity-50"
                >
                  {selectedVisibleCount === displayedRatioProducts.length && displayedRatioProducts.length > 0 ? 'Tout désélectionner' : 'Tout sélectionner'}
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3 lg:p-4">
              {displayedRatioProducts.length === 0 ? (
                <div className="flex min-h-[260px] items-center justify-center rounded-[22px] border border-dashed border-[#D8AE77] bg-[#FFFDF8]/75 p-6 text-center">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">{showOnlyUnlinked ? 'Tout est lié' : 'Aucun produit'}</p>
                    <h4 className="mt-2 text-xl font-black text-[#2F1D14]">{showOnlyUnlinked ? 'Aucun produit non lié pour ce fournisseur.' : 'Ajoute un premier produit pour démarrer.'}</h4>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 items-start gap-3 2xl:grid-cols-2">
                  {displayedRatioProducts.map((p, idx) => (
                    <ProductCard
                      key={p.id}
                      p={p}
                      idx={idx}
                      state={state}
                      canEdit={canEdit}
                      displayMonthKey={displayMonthKey}
                      draggingId={draggingId}
                      dropTargetId={dropTargetId}
                      onDragStart={(id) => {
                        setDraggingId(id);
                        setDropTargetId(null);
                      }}
                      onDragTarget={setDropTargetId}
                      onDrop={dropProductCard}
                      onDragEnd={clearDragState}
                    />
                  ))}
                </div>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

export default RatiosPage;
