// =============================================================
// pages/RatiosPage.tsx
// Page "Calcul vente ratio" : un mois choisi, des produits dans l'ordre de la trame,
// deux états seulement (Prêt / À vérifier). Affichage en LECTURE SEULE : on n'écrit
// qu'à l'import ou sur un geste de l'utilisateur.
// =============================================================

import React from 'react';
import { MONTHS_ORDER, MONTH_KEY_TO_NAME, SupplierId } from '../constants';
import { SupplierConfig } from '../types';
import RatiosTable from '../components/RatiosTable';
import RatioProductPanel, { type RatioSalesMonth } from '../components/RatioProductPanel';
import AppNavTile from '../components/AppNavTile';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../auth/AuthProvider';
import { canEditRatios } from '../lib/permissions';
import { isRatioLinkReady } from '../utils/ratioReadiness';
import {
  buildBatchMessage,
  buildUndoMessage,
  createBatchUndo,
  getNextSupplierToReview,
  getSafeProposals,
  UNDO_DELAY_MS,
  type RatioGestureKind,
  type RatioBatchUndo,
  type SafeProposal,
} from '../utils/ratioReviewGestures';
import RatiosReviewPanel from '../components/RatiosReviewPanel';
import InventoryImportSettingsPanel from '../components/InventoryImportSettingsPanel';
import { inspectInventoryCsv, readImportRows } from '../utils/csvHelpers';
import { cleanImportName, getAliasKeys } from '../utils/ratioImportNames';
import { confirmRatioAlias, reconcileProductsForDisplay } from '../utils/ratioImportMatching';
import { getOrderTemplateSupplierOptions } from '../utils/orderTemplateCatalog';
import {
  buildReviewCards,
  buildTableRows,
  countRatioStates,
  getRatioRowState,
  getUnitConversionLabel,
  getUnitConversionParts,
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

const formatWhole = (value: unknown) => {
  const numeric = Number(value || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return '–';
  return Math.ceil(numeric).toLocaleString('fr-FR');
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
  const templateNameById = React.useMemo(() => new Map(
    templateRows.flatMap((row): [string, string][] => (row.productId && row.article ? [[row.productId, row.article]] : [])),
  ), [templateRows]);
  const templateProductIdSet = React.useMemo(
    () => new Set(templateRows.map(row => row.productId).filter((id): id is string => !!id)),
    [templateRows],
  );

  // Ordre = celui de la page de commande : la liste des produits (ratioProductOrder), partagée par les
  // deux pages. La trame enregistrée est triée par nom : elle ne sert pas à ordonner cette page.
  const orderedProducts = React.useMemo(
    () => visibleProductsOf(safeRatioTab),
    [safeRatioTab, visibleProductsOf],
  );

  const supplierRatioProducts = React.useMemo(
    () => viewProducts.filter(product => product.supplierId === safeRatioTab),
    [safeRatioTab, viewProducts],
  );

  const monthImportNames = React.useMemo(
    () => (monthCsv ? Array.from(new Set(readImportRows(monthCsv).map(row => row.name))) : []),
    [monthCsv],
  );

  // Une carte « À vérifier » par produit non Prêt : mêmes produits que le badge du fournisseur
  // (orderedProducts), dans l'ordre de la page. Après un geste, carte, badge et barre changent ensemble.
  const reviewCards = React.useMemo(() => buildReviewCards({
    products: orderedProducts,
    allProducts: viewProducts,
    month: monthKey,
    csvByMonth: state.detailedInventory,
    months: MONTHS_ORDER,
    isLegacyFrozen,
    templateNameOf: (productId) => templateNameById.get(productId),
  }), [isLegacyFrozen, monthKey, orderedProducts, state.detailedInventory, templateNameById, viewProducts]);

  // Propositions du bouton groupé : lignes sûres dont la validation rend vraiment le produit Prêt (simulée sur la copie
  // enregistrée, comme le fait le geste). Une ligne qui resterait à vérifier (conversion) n'est pas comptée.
  const batchProposals = React.useMemo(() => getSafeProposals(reviewCards, (productId, name) => {
    const product = products.find(item => item.id === productId);
    return !!product && isRatioLinkReady(confirmRatioAlias(product, monthKey, name, state.detailedInventory), monthKey);
  }), [monthKey, products, reviewCards, state.detailedInventory]);

  // Lignes du tableau : une par produit du fournisseur (même liste que le badge).
  const tableRows = React.useMemo(() => buildTableRows({
    products: orderedProducts,
    month: monthKey,
    csv: monthCsv,
    isLegacyFrozen,
    salesTextOf: (product) => formatWhole(state.getProductStats(product).mS[monthKey]?.value ?? 0),
  }), [isLegacyFrozen, monthCsv, monthKey, orderedProducts, state.getProductStats]);

  // Panneau de détail : le produit est relu en direct à chaque rendu, donc carte, ligne, badge et barre
  // changent en même temps que lui. Il se ferme seul si le produit disparaît de la liste.
  const [openProductId, setOpenProductId] = React.useState<string | null>(null);
  const openProduct = openProductId ? orderedProducts.find(product => product.id === openProductId) ?? null : null;

  const openProductSales = React.useMemo((): RatioSalesMonth[] => {
    if (!openProduct) return [];
    const stats = state.getProductStats(openProduct);
    return MONTHS_ORDER.map((key) => ({
      month: key,
      label: MONTH_KEY_TO_NAME[key] ?? key,
      // Mois avec fichier : la valeur, « – » s'il n'y a pas de vente reconnue. Sans fichier : « Pas d'inventaire »,
      // sauf un ancien mois figé qui garde une valeur enregistrée.
      text: state.detailedInventory[key] || Number(stats.mS[key]?.value ?? 0) > 0
        ? formatWhole(stats.mS[key]?.value ?? 0)
        : 'Pas d\'inventaire',
    }));
  }, [openProduct, state.detailedInventory, state.getProductStats]);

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

  // En-tête fixe : tout le contenu défile dessous sans être caché. La réserve de défilement de la page suit la
  // hauteur réelle de l'en-tête (onglets sur plusieurs lignes, barre de progression), pour que les lignes ouvertes,
  // le focus clavier et les ancres se placent dessous et non derrière.
  const stickyNavRef = React.useRef<HTMLElement | null>(null);
  React.useEffect(() => {
    const nav = stickyNavRef.current;
    if (!nav) return undefined;
    const root = document.documentElement;
    const apply = () => { root.style.scrollPaddingTop = `${Math.ceil(nav.getBoundingClientRect().height) + 24}px`; };
    apply();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(apply) : null;
    observer?.observe(nav);
    return () => {
      observer?.disconnect();
      root.style.scrollPaddingTop = '';
    };
  });

  const activeSupplierLabel = supplierTabs.find(tab => tab.id === safeRatioTab)?.label ?? 'Fournisseur';
  const nextSupplier = getNextSupplierToReview(
    supplierTabs.map(tab => ({ id: tab.id, label: tab.label, toReview: countsBySupplier[tab.id]?.toReview ?? 0 })),
    safeRatioTab,
  );

  // « Annuler » : après un geste sur une carte, la copie complète du produit d'avant est gardée 8 secondes.
  // Annuler la remet telle quelle (écran et sauvegarde). Un nouveau geste remplace la proposition précédente.
  const [undoEntry, setUndoEntry] = React.useState<RatioBatchUndo<RatioViewProduct> | null>(null);
  const undoToken = React.useRef(0);
  React.useEffect(() => {
    if (!undoEntry) return undefined;
    const timer = window.setTimeout(() => setUndoEntry(null), UNDO_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [undoEntry]);
  // Changer de mois ou de fournisseur ferme la proposition : elle ne concerne plus ce qui est affiché.
  React.useEffect(() => { setUndoEntry(null); }, [safeRatioTab, monthKey]);

  const runCardGesture = (productId: string, kind: RatioGestureKind, apply: () => void, importName?: string) => {
    const before = products.find(product => product.id === productId);
    // Nom déjà pris par un autre produit du fournisseur : la liaison est refusée (avertissement), rien à annuler.
    const refused = kind === 'alias' && !!before && !!importName && products.some(other => (
      other.id !== productId
      && String(other.supplierId || 'doquet') === String(before.supplierId || 'doquet')
      && getAliasKeys(other.searchName).has(cleanImportName(importName))
    ));
    apply();
    if (!before || refused) return;
    undoToken.current += 1;
    setUndoEntry(createBatchUndo(undoToken.current, [before], buildUndoMessage(before.name || before.searchName, kind, importName)));
  };
  // Déplacement d'un nom d'un produit à l'autre (même fournisseur) : un seul « Annuler » remet les deux produits.
  const runMoveGesture = (toProductId: string, importName: string, fromProductId: string) => {
    const befores = [fromProductId, toProductId]
      .map(id => products.find(product => product.id === id))
      .filter((product): product is RatioViewProduct => !!product);
    state.moveRatioAlias(fromProductId, toProductId, importName, monthKey);
    const target = befores.find(product => product.id === toProductId);
    if (befores.length < 2 || !target) return;
    undoToken.current += 1;
    setUndoEntry(createBatchUndo(undoToken.current, befores, buildUndoMessage(target.name || target.searchName, 'alias', importName)));
  };

  // Lot : toutes les propositions sûres d'un coup, un seul « Annuler » qui remet toutes les copies d'avant.
  const runBatchConfirm = (proposals: SafeProposal[]) => {
    const befores = proposals
      .map(proposal => products.find(product => product.id === proposal.productId))
      .filter((product): product is RatioViewProduct => !!product);
    proposals.forEach(proposal => state.addRatioAlias(proposal.productId, proposal.name, monthKey));
    if (befores.length === 0) return;
    undoToken.current += 1;
    setUndoEntry(createBatchUndo(undoToken.current, befores, buildBatchMessage(befores.length)));
  };
  const undoLastGesture = () => {
    if (!undoEntry) return;
    state.restoreRatioProducts(undoEntry.befores);
    setUndoEntry(null);
  };

  return (
    <div className="min-h-[100dvh] bg-[radial-gradient(circle_at_12%_0%,rgba(247,178,74,0.18),transparent_30%),radial-gradient(circle_at_88%_8%,rgba(181,65,45,0.12),transparent_28%),linear-gradient(180deg,#FFF7EA_0%,#F8E6C7_52%,#E9C38B_100%)] text-[#2E1B12]">
      <div className="mx-auto flex min-h-[100dvh] max-w-[1000px] flex-col gap-3 p-3 lg:p-4">
        <header className="flex-none overflow-hidden rounded-[28px] border border-[#8B431C] bg-[linear-gradient(90deg,#2F1D14_0%,#5A2819_48%,#A85F2A_100%)] shadow-[0_18px_36px_rgba(66,42,24,0.18)]">
          <div className="flex flex-col gap-3 px-4 py-3 lg:flex-row lg:items-center lg:justify-between lg:px-5">
            <div className="flex min-w-0 items-center gap-3">
              <AppNavTile onClick={() => setView('home')} eyebrow="Retour" icon="home" size="sm" tone="cream">Accueil</AppNavTile>
              <AppNavTile onClick={() => setView('stats')} eyebrow="Retour" icon="settings" size="sm" tone="cream">Paramètres</AppNavTile>
              <div className="hidden h-12 w-px bg-[#EBC28A]/55 sm:block" />
              <h2 className="truncate text-3xl font-black leading-none text-[#FFF7EA]">Calcul vente ratio</h2>
            </div>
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

        <nav ref={stickyNavRef} className="sticky top-2 z-30 flex-none rounded-[24px] border border-[#EBC28A] bg-[#FFF7EA] p-3 shadow-[0_10px_22px_rgba(66,42,24,0.12)]">
          <div className="flex flex-wrap items-center gap-2">
            <label className="mr-2 flex items-center gap-3">
              <span className="text-sm font-black text-[#8A4A1E]">Mois en cours</span>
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
            <span className="mr-2 text-sm font-black text-[#8A4A1E]">Fournisseur</span>
            {supplierTabs.map(tab => {
              const toReview = month && monthCsv ? (countsBySupplier[tab.id]?.toReview ?? 0) : 0;
              const active = safeRatioTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRatioTab(tab.id)}
                  className={`flex min-h-[44px] items-center gap-2 rounded-2xl border px-4 py-2 text-sm font-black transition ${active ? 'border-[#2F1D14] bg-[#2F1D14] text-[#FFF7EA] shadow-[0_8px_16px_rgba(54,24,12,0.16)]' : 'border-[#D8CAB8] bg-[#FFFCF6] text-[#6A432D] hover:border-[#A85F2A]'}`}
                >
                  {tab.label}
                  {month && monthCsv && (
                    <span className={`rounded-full px-2 py-0.5 text-sm ${toReview > 0 ? 'bg-[#F7B24A] text-[#3A2116]' : 'bg-[#E4F0DA] text-[#2F6B38]'}`}>
                      {toReview > 0 ? `${toReview} à vérifier` : <span aria-label="tout est prêt">✓</span>}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {month && monthCsv && activeCounts.total > 0 && (
            <div className="mt-3">
              <div className="mb-1 flex items-baseline justify-between gap-2 text-sm font-black text-[#2F1D14]">
                <span>{doneCount} produit{doneCount > 1 ? 's' : ''} prêt{doneCount > 1 ? 's' : ''} sur {activeCounts.total}</span>
                <span className="text-[#6B4E3A]">{progressPercent} %</span>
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
          key={`${safeRatioTab}-${monthKey}`}
          cards={reviewCards}
          orphanNames={unclaimedImportNames}
          monthLabel={monthName}
          canEdit={canEdit}
          onConfirmAlias={(productId, importName) => runCardGesture(productId, 'alias', () => state.addRatioAlias(productId, importName, monthKey), importName)}
          onMoveAlias={runMoveGesture}
          safeProposals={batchProposals}
          onConfirmBatch={runBatchConfirm}
          onNoMovement={(productId) => runCardGesture(productId, 'noMovement', () => state.markRatioProductNoMovement(productId, monthKey))}
          onSetDivisor={(productId, divisor) => runCardGesture(productId, 'divisor', () => state.setRatioProductDivisor(productId, divisor, monthKey))}
          onOpenProduct={setOpenProductId}
          showDone={!!month && !!monthCsv && activeCounts.total > 0}
          supplierLabel={activeSupplierLabel}
          nextSupplier={nextSupplier ? { id: nextSupplier.id, label: nextSupplier.label } : undefined}
          onNextSupplier={(supplierId) => setRatioTab(supplierId as SupplierId)}
          keyboardEnabled={!openProduct}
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
                <p className="text-sm font-black text-[#8A4A1E]">{monthName}</p>
                <h3 className="text-xl font-black text-[#2F1D14]">Tous les produits · {activeSupplierLabel}</h3>
              </div>
              <button
                type="button"
                onClick={addNewProduct}
                disabled={!canEdit}
                className="min-h-[44px] rounded-2xl border border-[#D8AE77] bg-[#F7B24A] px-4 py-2 text-sm font-black text-[#3A2116] shadow-sm transition hover:bg-[#FFC266] disabled:opacity-50"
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
                <RatiosTable
                  key={`${safeRatioTab}-${monthKey}`}
                  rows={tableRows}
                  monthHasInventory={!!monthCsv}
                  selectedProductId={openProduct?.id ?? null}
                  onOpen={setOpenProductId}
                />
              )}
            </div>
          </section>
        )}
      </div>

      {undoEntry && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 left-1/2 z-[150] flex max-w-[min(92vw,640px)] -translate-x-1/2 items-center gap-3 rounded-2xl border border-[#2F1D14] bg-[#2F1D14] px-4 py-2 text-sm font-bold text-[#FFF7EA] shadow-[0_12px_28px_rgba(0,0,0,0.3)]"
        >
          <span className="min-w-0 break-words">{undoEntry.message}</span>
          <button
            type="button"
            onClick={undoLastGesture}
            className="min-h-[44px] shrink-0 rounded-xl border border-[#EBC28A] bg-[#FFF7EA] px-4 py-2 text-sm font-black text-[#2F1D14] transition hover:bg-white"
          >
            Annuler
          </button>
        </div>
      )}

      {openProduct && month && (
        <RatioProductPanel
          key={openProduct.id}
          product={openProduct}
          rowState={getRatioRowState(openProduct, monthKey, isLegacyFrozen(openProduct))}
          noMovement={openProduct.ratioImportLinks?.[monthKey]?.status === 'noMovement' && isRatioLinkReady(openProduct, monthKey)}
          monthLabel={monthName}
          monthHasInventory={!!monthCsv}
          canEdit={canEdit}
          offTemplate={!templateProductIdSet.has(openProduct.id)}
          templateName={templateNameById.get(openProduct.id) ?? ''}
          avgRatio={state.getProductStats(openProduct).avgRatio}
          sales={openProductSales}
          unitLabel={getUnitConversionLabel(monthCsv, openProduct)}
          {...getUnitConversionParts(monthCsv, openProduct)}
          importNamesToLink={unclaimedImportNames}
          onClose={() => setOpenProductId(null)}
          onRename={(name) => state.handleNameChange(openProduct.id, name)}
          onAddAlias={(importName) => state.addRatioAlias(openProduct.id, importName, monthKey)}
          onRemoveAlias={(alias) => state.removeRatioAlias(openProduct.id, alias, monthKey)}
          onSetDivisor={(divisor) => state.setRatioProductDivisor(openProduct.id, divisor, monthKey)}
          onNoMovement={() => state.markRatioProductNoMovement(openProduct.id, monthKey)}
          onUnfreeze={() => state.toggleProductValidateMonth(openProduct.id, monthKey)}
          onDelete={() => {
            state.deleteRatioProduct(openProduct.id);
            setOpenProductId(null);
          }}
        />
      )}
    </div>
  );
};

export default RatiosPage;
