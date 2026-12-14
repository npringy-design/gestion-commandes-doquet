// =============================================================
// pages/RatiosPage.tsx
// Page "Calcul vente ratio" : un mois choisi, des produits dans l'ordre de la trame,
// deux états seulement (Prêt / À vérifier). Affichage en LECTURE SEULE : on n'écrit
// qu'à l'import ou sur un geste de l'utilisateur.
// =============================================================

import React from 'react';
import { MONTHS_ORDER, MONTH_KEY_TO_NAME, SupplierId } from '../constants';
import { SupplierConfig } from '../types';
import RatiosMappingPopover from '../components/RatiosMappingPopover';
import AppNavTile from '../components/AppNavTile';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../auth/AuthProvider';
import { canEditRatios } from '../lib/permissions';
import RatiosReviewPanel, { type RatioReviewItem } from '../components/RatiosReviewPanel';
import InventoryImportSettingsPanel from '../components/InventoryImportSettingsPanel';
import { hasAliasInImport, inspectInventoryCsv, readImportRows } from '../utils/csvHelpers';
import { cleanImportName, getAliasKeys, getNameGrammage, parseAliases } from '../utils/ratioImportNames';
import { getImportCandidates, getRatioImportLink, reconcileProductsForDisplay } from '../utils/ratioImportMatching';
import { orderProductsByTemplate } from '../utils/productOrder';
import { getOrderTemplateSupplierOptions } from '../utils/orderTemplateCatalog';
import {
  countRatioStates,
  getRatioRowState,
  getUnitConversionLabel,
  type RatioRowState,
} from '../utils/ratioPageModel';

type AppState = ReturnType<typeof useAppState>;

interface RatiosPageProps {
  state:                 AppState;
  ratiosScrollRef:       React.RefObject<HTMLDivElement>;
  ratiosBottomScrollRef: React.RefObject<HTMLDivElement>;
  ratiosScrollWidth:     number;
  syncRatiosScroll:      (source: 'main' | 'bottom') => void;
}

type RatioViewProduct = AppState['products'][number];

const hasFrozenMonthData = (product: RatioViewProduct, month: string) => {
  const snapshots = (product as RatioViewProduct & { ratioSnapshots?: Record<string, unknown> }).ratioSnapshots;
  return !!snapshots?.[month] || Number(product.salesHistory?.[month] || 0) > 0;
};

const ROW_STATE_BADGE: Record<RatioRowState, { label: string; className: string }> = {
  ready: { label: 'Prêt', className: 'border-[#6D8F4E] bg-[#E4F0DA] text-[#2F6B38]' },
  toReview: { label: 'À vérifier', className: 'border-[#D4922F] bg-[#FDF3E1] text-[#A05A28]' },
  legacyFrozen: { label: 'Figé (ancien)', className: 'border-[#B8AEA2] bg-[#EFE9E0] text-[#5E5247]' },
};

const formatWhole = (value: unknown) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return '–';
  return Math.ceil(numeric).toLocaleString('fr-FR');
};

const onEnterBlur: React.KeyboardEventHandler<HTMLInputElement> = (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    event.currentTarget.blur();
  }
};

const buttonClass =
  'min-h-[44px] rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

interface ProductRowProps {
  product: RatioViewProduct;
  state: AppState;
  canEdit: boolean;
  month: string;
  monthCsv: string | undefined;
  rowState: RatioRowState;
  offTemplate: boolean;
  importNamesToLink: string[];
}

const ProductRow: React.FC<ProductRowProps> = ({
  product: p,
  state,
  canEdit,
  month,
  monthCsv,
  rowState,
  offTemplate,
  importNamesToLink,
}) => {
  const [expanded, setExpanded] = React.useState(false);
  const [mappingRect, setMappingRect] = React.useState<DOMRect | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const mappingButtonRef = React.useRef<HTMLButtonElement | null>(null);

  const stats = state.getProductStats(p);
  const monthValue = stats.mS[month]?.value ?? 0;
  const aliases = parseAliases(p.searchName);
  const badge = ROW_STATE_BADGE[rowState];
  const editable = canEdit && rowState !== 'legacyFrozen';
  const unitLabel = getUnitConversionLabel(monthCsv, p);

  return (
    <li className="rounded-2xl border border-[#D8CAB8] bg-[#FFFDF8] shadow-[0_6px_16px_rgba(66,42,24,0.06)]">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <span className={`inline-flex min-h-[32px] w-[116px] shrink-0 items-center justify-center rounded-full border px-3 text-[11px] font-black uppercase tracking-[0.06em] ${badge.className}`}>
          {monthCsv ? badge.label : '—'}
        </span>
        <div className="min-w-0 flex-1 basis-[220px]">
          <p className="truncate text-sm font-black text-[#2F1D14]">{p.name}</p>
          <p className="truncate text-[11px] font-semibold italic text-[#8B6B54]">
            {aliases.length > 0 ? aliases.join(' · ') : 'Aucun nom dans l\'import'}
          </p>
        </div>
        <div className="w-[90px] shrink-0 text-center">
          <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Ventes</p>
          <p className="text-sm font-black text-[#2F1D14]">{monthCsv || rowState === 'legacyFrozen' ? formatWhole(monthValue) : '–'}</p>
        </div>
        <div className="w-[90px] shrink-0 text-center">
          <p className="text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Ratio moyen</p>
          <p className="text-sm font-black text-[#2F1D14]">{stats.avgRatio.toFixed(3)}</p>
        </div>
        {rowState === 'legacyFrozen' && canEdit && (
          <button
            type="button"
            className={buttonClass}
            title="Rouvrir ce produit pour ce mois : il relit l'inventaire"
            onClick={() => state.toggleProductValidateMonth(p.id, month)}
          >
            Défiger
          </button>
        )}
        <button
          type="button"
          onClick={() => setExpanded(value => !value)}
          aria-expanded={expanded}
          aria-label={expanded ? 'Masquer le détail' : 'Afficher le détail'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#D8CAB8] bg-[#F6EFE6] text-[#6A432D]"
        >
          <svg className={`h-4 w-4 transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7" />
          </svg>
        </button>
      </div>

      {expanded && (
        <div className="flex flex-col gap-4 border-t border-[#E2C39B] bg-[#F8F0E6]/80 p-3">
          <div>
            <p className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Nom affiché dans les commandes</p>
            <input
              className="min-h-[44px] w-full rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase text-[#24160F] outline-none focus:border-[#C86F24]"
              key={`${p.id}-name-${p.name}`}
              defaultValue={p.name}
              placeholder="Nom visible dans les commandes..."
              disabled={!canEdit}
              onKeyDown={onEnterBlur}
              onBlur={(event) => {
                const next = event.target.value.trim();
                if (next && next !== p.name) state.handleNameChange(p.id, next);
              }}
            />
          </div>

          <div>
            <p className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Noms reconnus dans l'import</p>
            <div className="flex flex-wrap items-center gap-2">
              {aliases.map((alias) => (
                <span
                  key={alias}
                  className="inline-flex max-w-full items-center gap-1 rounded-lg border border-[#E2C39B] bg-[#FFFDF8] py-1 pl-2 pr-1 text-[11px] font-bold text-[#6C3C2B]"
                >
                  <span className="truncate">{alias}</span>
                  {editable && (
                    <button
                      type="button"
                      onClick={() => state.removeRatioAlias(p.id, alias, month)}
                      title="Retirer ce nom : le produit repasse à vérifier"
                      aria-label={`Retirer le nom ${alias}`}
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-[14px] font-black leading-none text-[#B5412D] hover:bg-[#FDECE6]"
                    >
                      ×
                    </button>
                  )}
                </span>
              ))}
              {aliases.length === 0 && (
                <span className="text-[11px] font-semibold text-[#8B6B54]">Aucun nom : associez-en un.</span>
              )}
              {editable && monthCsv && (
                <div className="relative">
                  <button
                    ref={mappingButtonRef}
                    type="button"
                    className={buttonClass}
                    onClick={() => {
                      const nextOpen = state.activeMappingId !== p.id;
                      state.setActiveMappingId(nextOpen ? p.id : null);
                      setMappingRect(nextOpen ? mappingButtonRef.current?.getBoundingClientRect() ?? null : null);
                    }}
                  >
                    Associer un nom
                  </button>
                  {state.activeMappingId === p.id && (
                    <div className="absolute left-0 top-[calc(100%+8px)] z-[9999] w-[320px] max-w-[calc(100vw-32px)] overflow-visible">
                      <RatiosMappingPopover
                        anchorRect={mappingRect}
                        orphanNames={importNamesToLink}
                        onSelect={(name) => {
                          state.addRatioAlias(p.id, name, month);
                          state.setActiveMappingId(null);
                          setMappingRect(null);
                        }}
                        onClose={() => {
                          state.setActiveMappingId(null);
                          setMappingRect(null);
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div>
            <p className="mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">{unitLabel}</p>
            <input
              type="text"
              inputMode="decimal"
              key={`${p.id}-${month}-conversion-${p.importDivisor ?? ''}`}
              defaultValue={p.importDivisor ?? ''}
              disabled={!editable || aliases.length === 0}
              title={aliases.length === 0 ? 'Associez d\'abord un nom de l\'import' : 'Valeur de conversion : validée à la sortie du champ'}
              onKeyDown={onEnterBlur}
              onBlur={(event) => {
                const parsed = Number(event.target.value.replace(',', '.'));
                if (event.target.value.trim() !== '' && Number.isFinite(parsed) && parsed > 0 && parsed !== Number(p.importDivisor)) {
                  state.setRatioProductDivisor(p.id, parsed, month);
                }
              }}
              className="min-h-[44px] w-32 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-center text-sm font-black text-[#6A432D] outline-none focus:border-[#C86F24] disabled:opacity-50"
            />
          </div>

          {offTemplate && canEdit && (
            <div className="flex flex-wrap items-center gap-2 border-t border-[#E2C39B] pt-3">
              {!confirmDelete ? (
                <button
                  type="button"
                  className="min-h-[44px] rounded-xl border border-[#D9A08B] bg-[#FFF1EA] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-[#8A2F20] hover:bg-white"
                  onClick={() => setConfirmDelete(true)}
                >
                  Supprimer ce produit
                </button>
              ) : (
                <>
                  <span className="text-xs font-bold text-[#8A2F20]">Suppression définitive de « {p.name} ».</span>
                  <button
                    type="button"
                    className="min-h-[44px] rounded-xl border border-[#B5412D] bg-[#B5412D] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-white"
                    onClick={() => state.deleteRatioProduct(p.id)}
                  >
                    Confirmer la suppression
                  </button>
                  <button type="button" className={buttonClass} onClick={() => setConfirmDelete(false)}>
                    Annuler
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </li>
  );
};

const RatiosPage: React.FC<RatiosPageProps> = ({
  state,
}) => {
  const { profile } = useAuth();
  const canEdit = canEditRatios(profile);

  const {
    setView,
    ratioTab, setRatioTab,
    products,
    supplierConfigs,
    addNewProduct,
  } = state;

  // Mois choisi sur la page : état d'affichage uniquement, rien n'est écrit en le changeant.
  // Par défaut, le mois du dernier import ; sans date d'import, l'utilisateur choisit.
  const [chosenMonth, setChosenMonth] = React.useState<string | null>(null);
  const month: string | null = chosenMonth ?? state.currentRatioMonth ?? null;
  const monthKey = month ?? '';
  const monthName = month ? (MONTH_KEY_TO_NAME[month] ?? month) : '';
  const monthCsv = month ? state.detailedInventory[month] : undefined;

  const supplierTabs: { id: SupplierId; label: string }[] = getOrderTemplateSupplierOptions(supplierConfigs)
    .map((config: SupplierConfig) => ({ id: config.id, label: config.name }));

  const safeRatioTab = supplierTabs.some(tab => tab.id === ratioTab)
    ? ratioTab
    : (supplierTabs[0]?.id ?? 'doquet');

  React.useEffect(() => {
    if (safeRatioTab !== ratioTab) setRatioTab(safeRatioTab);
  }, [ratioTab, safeRatioTab, setRatioTab]);

  // Affichage en lecture seule : le rapprochement des produits sans statut est calculé en mémoire.
  // Rien ne s'écrit en ouvrant la page, en changeant de mois ou de fournisseur.
  const supplierTabIds = supplierTabs.map(tab => tab.id).join('|');
  const viewProducts = React.useMemo(
    () => (month
      ? reconcileProductsForDisplay(
        products,
        supplierTabIds.split('|').filter(Boolean).map(supplierId => ({ supplierId, month })),
        state.detailedInventory,
        (product, targetMonth) => !state.isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), targetMonth),
      )
      : products),
    [month, products, state.detailedInventory, state.isRatioProductMonthFrozen, supplierTabIds],
  );

  // Produits visibles d'un fournisseur pour le mois : un produit sans donnée dans un ancien mois figé est masqué.
  const visibleProductsOf = React.useCallback((supplierId: string) => viewProducts.filter(product => (
    product.supplierId === supplierId
    && (!month
      || !state.isRatioProductMonthFrozen(product.id, supplierId, month)
      || hasFrozenMonthData(product, month))
  )), [month, state.isRatioProductMonthFrozen, viewProducts]);

  const isLegacyFrozen = React.useCallback((product: RatioViewProduct) => (
    !!month && state.isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), month)
  ), [month, state.isRatioProductMonthFrozen]);

  const countsBySupplier = React.useMemo(() => Object.fromEntries(supplierTabs.map(tab => [
    tab.id,
    countRatioStates(visibleProductsOf(tab.id), monthKey, isLegacyFrozen),
  ])), [isLegacyFrozen, monthKey, supplierTabs, visibleProductsOf]);
  const activeCounts = countsBySupplier[safeRatioTab] ?? { total: 0, ready: 0, toReview: 0, legacyFrozen: 0 };
  const doneCount = activeCounts.ready + activeCounts.legacyFrozen;
  const progressPercent = activeCounts.total > 0 ? Math.round((doneCount / activeCounts.total) * 100) : 0;

  const templateRows = state.orderTemplatesBySupplier[safeRatioTab] ?? [];
  const templateProductIds = React.useMemo(() => templateRows.map(row => row.productId), [templateRows]);
  const templateProductIdSet = React.useMemo(
    () => new Set(templateProductIds.filter((id): id is string => !!id)),
    [templateProductIds],
  );

  // Ordre de la trame (produit lié à plusieurs lignes : sa première ligne), puis produits hors trame.
  const orderedProducts = React.useMemo(
    () => orderProductsByTemplate(visibleProductsOf(safeRatioTab), templateProductIds),
    [safeRatioTab, templateProductIds, visibleProductsOf],
  );

  const supplierRatioProducts = React.useMemo(
    () => viewProducts.filter(product => product.supplierId === safeRatioTab),
    [safeRatioTab, viewProducts],
  );

  const monthImportNames = React.useMemo(
    () => (monthCsv ? Array.from(new Set(readImportRows(monthCsv).map(row => row.name))) : []),
    [monthCsv],
  );

  const reviewItems = React.useMemo<RatioReviewItem[]>(() => {
    if (!month || !monthCsv) return [];
    const rows = readImportRows(monthCsv);
    return supplierRatioProducts.flatMap((product): RatioReviewItem[] => {
      if (state.isRatioProductMonthFrozen(product.id, safeRatioTab, month)) return [];
      const link = getRatioImportLink(product, month);
      const productAliases = parseAliases(product.searchName);
      const expectedName = productAliases[productAliases.length - 1] ?? product.searchName;
      const productName = product.name || expectedName;

      if (link?.status === 'divisorToConfirm') {
        if (Number(product.importDivisor) > 0) return [];
        return [{ kind: 'divisor', productId: product.id, productName, expectedName, unitLabel: getUnitConversionLabel(monthCsv, product) }];
      }
      if (link?.status !== 'toConfirm' || hasAliasInImport(monthCsv, product.searchName)) return [];

      const found = getImportCandidates(product, month, viewProducts, state.detailedInventory);
      const candidates = [
        ...found.same.map((name) => ({ name, grammageDiffers: false, previous: false })),
        ...found.near.map((name) => ({ name, grammageDiffers: true, previous: false })),
        ...found.similar.map((name) => ({
          name,
          grammageDiffers: getNameGrammage(name) !== getNameGrammage(expectedName),
          previous: false,
        })),
      ];
      // Le nom que l'utilisateur vient de retirer reste proposé en premier choix.
      const previousKey = link.alias ? cleanImportName(link.alias) : '';
      const previousRow = previousKey ? rows.find(row => row.key === previousKey) : undefined;
      const claimedByOther = previousKey
        ? viewProducts.some(other => other.id !== product.id
          && other.supplierId === product.supplierId
          && getAliasKeys(other.searchName).has(previousKey))
        : false;
      const withPrevious = previousRow && !claimedByOther
        ? [
          { name: previousRow.name, grammageDiffers: false, previous: true },
          ...candidates.filter(candidate => cleanImportName(candidate.name) !== previousKey),
        ]
        : candidates;
      return [{ kind: 'link', productId: product.id, productName, expectedName, candidates: withPrevious }];
    });
  }, [month, monthCsv, safeRatioTab, state.detailedInventory, state.isRatioProductMonthFrozen, supplierRatioProducts, viewProducts]);

  const unclaimedImportNames = React.useMemo(() => {
    const claimed = new Set<string>();
    supplierRatioProducts.forEach((product) => getAliasKeys(product.searchName).forEach((key) => claimed.add(key)));
    return monthImportNames.filter((name) => !claimed.has(cleanImportName(name)));
  }, [monthImportNames, supplierRatioProducts]);

  // Colonnes de l'import non trouvées avec certitude : à faire désigner (jamais de lecture à zéro silencieuse).
  const inventoryInspection = React.useMemo(
    () => inspectInventoryCsv(monthCsv),
    // Les choix mémorisés changent le résultat : ils sont relus via le module d'import.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [monthCsv, state.inventorySettings.columns],
  );

  const activeSupplierLabel = supplierTabs.find(tab => tab.id === safeRatioTab)?.label ?? 'Fournisseur';

  return (
    <div className="min-h-[100dvh] bg-[radial-gradient(circle_at_12%_0%,rgba(247,178,74,0.18),transparent_30%),radial-gradient(circle_at_88%_8%,rgba(181,65,45,0.12),transparent_28%),linear-gradient(180deg,#FFF7EA_0%,#F8E6C7_52%,#E9C38B_100%)] text-[#2E1B12]">
      <div className="mx-auto flex min-h-[100dvh] max-w-[1400px] flex-col gap-3 p-3 lg:p-4">
        <header className="flex-none overflow-hidden rounded-[28px] border border-[#8B431C] bg-[linear-gradient(90deg,#2F1D14_0%,#5A2819_48%,#A85F2A_100%)] shadow-[0_18px_36px_rgba(66,42,24,0.18)]">
          <div className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <AppNavTile onClick={() => setView('home')} eyebrow="Retour" icon="home" size="sm" tone="cream">Accueil</AppNavTile>
              <AppNavTile onClick={() => setView('stats')} eyebrow="Retour" icon="settings" size="sm" tone="cream">Paramètres</AppNavTile>
              <div className="hidden h-12 w-px bg-[#EBC28A]/55 sm:block" />
              <h2 className="truncate text-3xl font-black leading-none text-[#FFF7EA]">Calcul vente ratio</h2>
            </div>
            <label className="flex items-center gap-3 rounded-2xl border border-[#EBC28A] bg-[#FFF7EA] px-3 py-2 shadow-sm">
              <span className="text-[10px] font-black uppercase tracking-[0.14em] text-[#A85F2A]">Mois en cours</span>
              <select
                aria-label="Mois en cours"
                value={month ?? ''}
                onChange={(event) => setChosenMonth(event.target.value || null)}
                className="min-h-[44px] rounded-xl border border-[#D8AE77] bg-white px-3 text-sm font-black text-[#2F1D14] outline-none focus:border-[#C86F24]"
              >
                {!month && <option value="">Choisir le mois…</option>}
                {MONTHS_ORDER.map((key) => (
                  <option key={key} value={key}>
                    {MONTH_KEY_TO_NAME[key]}{state.detailedInventory[key] ? '' : ' (pas d\'inventaire)'}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </header>

        {!month && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            Choisissez le mois en cours : aucune date d'import ne permet de le déduire.
          </div>
        )}

        {month && !monthCsv && (
          <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            Aucun inventaire importé pour {monthName.toLowerCase()}. Importez-le dans Paramètres.
          </div>
        )}

        {!canEdit && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
            Lecture seule sur les ratios pour votre rôle.
          </div>
        )}

        <nav className="flex-none rounded-[24px] border border-[#EBC28A] bg-[#FFF7EA]/92 p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-2 text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">Fournisseur</span>
            {supplierTabs.map(tab => {
              const toReview = month && monthCsv ? (countsBySupplier[tab.id]?.toReview ?? 0) : 0;
              const active = safeRatioTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRatioTab(tab.id)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 py-2 text-[11px] font-black uppercase tracking-[0.08em] transition ${active ? 'border-[#2F1D14] bg-[#2F1D14] text-[#FFF7EA] shadow-[0_8px_16px_rgba(54,24,12,0.16)]' : 'border-[#D8CAB8] bg-[#FFFCF6] text-[#6A432D] hover:border-[#A85F2A]'}`}
                >
                  {tab.label}
                  {month && monthCsv && (
                    <span className={`rounded-full px-2 py-0.5 text-[10px] ${toReview > 0 ? 'bg-[#F7B24A] text-[#3A2116]' : 'bg-[#E4F0DA] text-[#2F6B38]'}`}>
                      {toReview > 0 ? `${toReview} à vérifier` : '✓'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {month && monthCsv && activeCounts.total > 0 && (
            <div className="mt-3">
              <div className="mb-1 flex items-baseline justify-between gap-2 text-xs font-black text-[#2F1D14]">
                <span>{doneCount} produit{doneCount > 1 ? 's' : ''} prêt{doneCount > 1 ? 's' : ''} sur {activeCounts.total}</span>
                <span className="text-[#8B6B54]">{progressPercent} %</span>
              </div>
              <div
                className="h-3 overflow-hidden rounded-full bg-[#E8D8C6]"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={activeCounts.total}
                aria-valuenow={doneCount}
                aria-label="Produits prêts"
              >
                <div className="h-full rounded-full bg-[#6D8F4E] transition-all" style={{ width: `${progressPercent}%` }} />
              </div>
            </div>
          )}
        </nav>

        <RatiosReviewPanel
          items={reviewItems}
          orphanNames={unclaimedImportNames}
          monthLabel={monthName}
          canEdit={canEdit}
          onConfirmAlias={(productId, importName) => state.addRatioAlias(productId, importName, monthKey)}
          onNoMovement={(productId) => state.markRatioProductNoMovement(productId, monthKey)}
          onSetDivisor={(productId, divisor) => state.setRatioProductDivisor(productId, divisor, monthKey)}
        />

        {inventoryInspection && (
          <InventoryImportSettingsPanel
            canEdit={canEdit}
            monthLabel={monthName}
            header={inventoryInspection.layout.header}
            missingRoles={inventoryInspection.layout.missing}
            sampleRows={inventoryInspection.sampleRows}
            onConfirmColumns={state.confirmInventoryColumns}
          />
        )}

        {month && (
          <section className="flex flex-col overflow-hidden rounded-[28px] border border-[#EBC28A] bg-[#FFFDF8]/88 shadow-[0_16px_32px_rgba(66,42,24,0.10)]">
            <div className="flex flex-col gap-3 border-b border-[#EBC28A] bg-[#FFF7EA]/95 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">{monthName}</p>
                <h3 className="text-xl font-black text-[#2F1D14]">{activeSupplierLabel}</h3>
              </div>
              <button
                type="button"
                onClick={addNewProduct}
                disabled={!canEdit}
                className="min-h-[44px] rounded-2xl border border-[#D8AE77] bg-[#F7B24A] px-4 py-2 text-xs font-black uppercase tracking-[0.12em] text-[#3A2116] shadow-sm transition hover:bg-[#FFC266] disabled:opacity-50"
              >
                Ajouter produit
              </button>
            </div>

            <div className="p-3 lg:p-4">
              {orderedProducts.length === 0 ? (
                <div className="flex min-h-[200px] items-center justify-center rounded-[22px] border border-dashed border-[#D8AE77] bg-[#FFFDF8]/75 p-6 text-center">
                  <h4 className="text-lg font-black text-[#2F1D14]">Aucun produit pour ce fournisseur.</h4>
                </div>
              ) : (
                <ul className="flex flex-col gap-2">
                  {orderedProducts.map(product => (
                    <ProductRow
                      key={product.id}
                      product={product}
                      state={state}
                      canEdit={canEdit}
                      month={month}
                      monthCsv={monthCsv}
                      rowState={getRatioRowState(product, month, isLegacyFrozen(product))}
                      offTemplate={!templateProductIdSet.has(product.id)}
                      importNamesToLink={unclaimedImportNames}
                    />
                  ))}
                </ul>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

export default RatiosPage;
