// =============================================================
// pages/SupplierOrderPage.tsx
// Page de commande pour un fournisseur (tableau principal)
//
// ✅ Mobile-first :
//   - Header : grille 2x2 compacte sur mobile, ligne unique sur lg
//   - Tableau : scrollable horizontalement, colonne "À Commander" sticky
// =============================================================

import React from 'react';
import { SupplierId } from '../constants';
import { getDeliveryDates, getForecastForWindow, getForecastLimonadeForWindow, getMinSelectableDeliveryDate } from '../utils/dateHelpers';
import { calculateOrder, calculateTargetOrder, capitalizeFirstLetter, toNumber } from '../utils/calculations';
import { ResetConfirmModal } from '../components/Modals';
import WindowsCalendar from '../components/WindowsCalendar';
import AppNavTile from '../components/AppNavTile';
import {
  DOQUET_CONFIG, VINS_CONFIG, VIANDES_CONFIG,
  DOMAFRAIS_CONFIG, DOMAFRAIS_BOF_CONFIG, POMONA_TERRE_AZUR_CONFIG, POMONA_EPISAVEURS_CONFIG,
} from '../data';
import { SupplierConfig } from '../types';
import { useAppState } from '../hooks/useAppState';
import { useAuth } from '../auth/AuthProvider';
import { isCommandeRole } from '../lib/permissions';
import { flushReliablePendingSaves } from '../utils/reliableSaveQueue';
import {
  EMPTY_STOCK_DRAFTS,
  STOCK_DRAFT_DELAY_MS,
  beginStockDraft,
  changeStockDraft,
  collectStockDraftWrites,
  endStockDraft,
  hasStockDraft,
  stockDraftKey,
  type StockDraftField,
  type StockDraftState,
} from '../utils/stockDraftModel';

type AppState = ReturnType<typeof useAppState>;
interface SupplierOrderPageProps { state: AppState; }

const SupplierIcon: React.FC<{ view: string }> = ({ view }) => {
  // Doquet — sac shopping (softs & jus)
  if (view === 'doquet')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 11V7a4 4 0 00-8 0v4M5 9h14l1 12H4L5 9z"/></svg>;
  // Richard Vins — flacon de labo / vin
  if (view === 'vins')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19.428 15.428a2 2 0 00-1.022-.547l-2.387-.477a6 6 0 00-3.86.517l-.318.158a6 6 0 01-3.86.517L6.05 15.21a2 2 0 00-1.806.547M8 4h8l-1 1v5.172a2 2 0 00.586 1.414l5 5c1.26 1.26.367 3.414-1.415 3.414H4.828c-1.782 0-2.674-2.154-1.414-3.414l5-5A2 2 0 009 10.172V5L8 4z"/></svg>;
  // Plaine Maison — camion livraison viandes
  if (view === 'viandes')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10l2 1m8-11h4l3 5v5h-2m-5 0H9"/></svg>;
  // Domafrais Viandes — os / viande (couteau + fourchette)
  if (view === 'domafrais')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 6c0-1.1.9-2 2-2s2 .9 2 2v6H5a2 2 0 01-2-2V6zM15 4c-1.1 0-2 .9-2 2v2h2v2h-2v2c0 1.1.9 2 2 2h4V4h-4z"/><circle cx="17" cy="17" r="2" strokeWidth="2"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 12v5a2 2 0 002 2h1"/></svg>;
  // Domafrais BOF — fromage / crémerie
  if (view === 'domafrais_bof')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M20 7H4a2 2 0 00-2 2v6a2 2 0 002 2h16a2 2 0 002-2V9a2 2 0 00-2-2z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M16 7V5a2 2 0 00-2-2h-4a2 2 0 00-2 2v2"/><circle cx="12" cy="12" r="2" strokeWidth="2"/></svg>;
  // Pomona Terre Azur — cagette fruits & légumes
  if (view === 'pomona_terre_azur')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 8h16l-1 10H5L4 8z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 8V6a3 3 0 016 0v2"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 11v4M10 13h4"/></svg>;
  // Pomona Episaveurs — caisse épicerie
  if (view === 'pomona_episaveurs')
    return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 7h18l-2 10H5L3 7z"/><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 7V5a4 4 0 018 0v2"/></svg>;
  // Fallback — panier
  return <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>;
};

// Largeur minimale de la colonne « Qté réelle » (collée à droite) ; « À Cmd. » se colle juste à sa gauche.
// La largeur réellement affichée est mesurée (elle peut dépasser ce minimum) : aucun espace entre les deux.
const REAL_ORDER_COLUMN_WIDTH = 88;
// Léger recouvrement : jamais d'interstice, même avec une largeur à virgule.
const REAL_ORDER_COLUMN_OVERLAP = 1;

const SupplierOrderPage: React.FC<SupplierOrderPageProps> = ({ state }) => {
  const {
    view, setView,
    calculationMode, setCalculationMode,
    showResetConfirm, setShowResetConfirm,
    activeCalendarSupplier, setActiveCalendarSupplier,
    deliveryDateBySupplier, setDeliveryDateBySupplier,
    nextDeliveryDateBySupplier, setNextDeliveryDateBySupplier,
    orderLineStates, updateOrderLineField,
    supplierConfigs, products, dailyCovers, limonadeCovers,
    performReset, updateProductValue, getProductStats,
    sortProductsAlphabetically,
  } = state;

  const [activeNextCalendar, setActiveNextCalendar] = React.useState(false);
  const { profile } = useAuth();
  const commandeOnly = isCommandeRole(profile);

  const [isMobile, setIsMobile] = React.useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 1024
  );
  React.useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 1024);
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  React.useEffect(() => {
    if (calculationMode === 'target') setActiveNextCalendar(false);
  }, [calculationMode]);

  const currentSupplierId = view as SupplierId;
  // Guard : si la config n'est pas encore chargée (Supabase en cours), utiliser le défaut du code
  const _configDefaults: Record<string, SupplierConfig> = {
    doquet: { ...DOQUET_CONFIG, subtitle: 'Softs • Jus • Cocktails' },
    vins: { ...VINS_CONFIG, subtitle: 'Cave • Alcools' },
    viandes: { ...VIANDES_CONFIG, subtitle: 'Boucherie • Grill' },
    domafrais: { ...DOMAFRAIS_CONFIG, subtitle: 'Viandes • Volailles' },
    domafrais_bof: { ...DOMAFRAIS_BOF_CONFIG, subtitle: 'Crémerie • Fromages' },
    pomona_terre_azur: { ...POMONA_TERRE_AZUR_CONFIG, subtitle: 'Fruits • Légumes' },
    pomona_episaveurs: { ...POMONA_EPISAVEURS_CONFIG, subtitle: 'Épicerie • Aides culinaires' },
  };
  const currentConfig  = supplierConfigs[currentSupplierId] ?? _configDefaults[currentSupplierId] ?? {
    id: currentSupplierId,
    name: currentSupplierId,
    subtitle: 'Fournisseur',
    deliveryDay: 3,
    cutoffDay: 2,
    cutoffTime: '10:00',
    deliveryRules: [{ cutoffDay: 2, deliveryDay: 3 }],
  };
  const supplierLabel  = {
    name: (currentConfig.name || currentSupplierId).toUpperCase(),
    subtitle: currentConfig.subtitle || 'Fournisseur',
  };
  const displayedProducts = products.filter(p => p.supplierId === currentSupplierId);

  const dates = getDeliveryDates(currentConfig);

  // ── Contraintes de date ───────────────────────────────────────
  const minDelivery1 = getMinSelectableDeliveryDate();

  // ── Livraison courante (calendrier 1) ────────────────────────
  // Par défaut = calculé par getDeliveryDates (respecte les cut-offs)
  // Si l'override stocké est passé ou tombe aujourd'hui → réinitialiser
  const deliveryOverride = deliveryDateBySupplier[currentSupplierId];
  const _rawDelivery = deliveryOverride ? new Date(deliveryOverride) : dates.delivery;
  const selectedDeliveryDate = _rawDelivery < minDelivery1 ? dates.delivery : _rawDelivery;

  // Nettoyer le stockage si l'override est périmé (ou invalide métier)
  React.useEffect(() => {
    if (deliveryOverride && new Date(deliveryOverride) < minDelivery1) {
      setDeliveryDateBySupplier(prev => { const n = { ...prev }; delete n[currentSupplierId]; return n; });
      setNextDeliveryDateBySupplier(prev => { const n = { ...prev }; delete n[currentSupplierId]; return n; });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSupplierId, dates.delivery]);

  const selectedDeliveryFormatted = selectedDeliveryDate.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

  // ── Minimum pour calendrier 2 = cal1 + 1 jour ────────────────
  const minDelivery2 = new Date(selectedDeliveryDate);
  minDelivery2.setDate(selectedDeliveryDate.getDate() + 1);

  // ── Livraison suivante (calendrier 2) ────────────────────────
  // Par défaut = delivery2 calculé par getDeliveryDates (prochaine livraison après cal1)
  // Affiché = veille de cette livraison (= fin de la fenêtre de commande)
  const nextDeliveryOverride = nextDeliveryDateBySupplier[currentSupplierId];
  const _rawNext = nextDeliveryOverride ? new Date(nextDeliveryOverride) : dates.delivery2;
  const selectedNextDeliveryDate = (!_rawNext || _rawNext <= selectedDeliveryDate) ? dates.delivery2 : _rawNext;
  const selectedNextDeliveryFormatted = selectedNextDeliveryDate.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

  // ── Couverts prévus ────────────────────────────────────────────
  // Mode Marge : mécanique actuelle conservée (veille de la livraison suivante)
  const marginForecastEnd = new Date(selectedNextDeliveryDate);
  marginForecastEnd.setDate(selectedNextDeliveryDate.getDate() - 1);
  const marginWindowForecast = getForecastForWindow(marginForecastEnd, dailyCovers);

  // Mode Cible : jusqu'à la veille de la date de livraison choisie (calendrier unique "Livraison")
  const targetForecastEnd = new Date(selectedDeliveryDate);
  targetForecastEnd.setDate(selectedDeliveryDate.getDate() - 1);
  const targetWindowForecast = getForecastForWindow(targetForecastEnd, dailyCovers);

  const windowForecast = calculationMode === 'target' ? targetWindowForecast : marginWindowForecast;

  const limonadeWindow = currentConfig.includeLimonadeForecast
    ? getForecastLimonadeForWindow(
        calculationMode === 'target' ? targetForecastEnd : marginForecastEnd,
        limonadeCovers
      )
    : 0;
  const totalForecastCovers = windowForecast.total + limonadeWindow;

  // ─── Navigation "Suivant" mobile via tabIndex ordonné ──────────────────
  // La seule approche fiable sur Samsung Internet / Android / iOS :
  // on assigne un tabIndex explicite à chaque input.
  // tabIndex = BASE + rowIdx  → le navigateur suit cet ordre nativement
  // quand l'utilisateur appuie sur "Suivant" du clavier.
  //
  // Trois colonnes indépendantes :
  //   upcomingDelivery : base 100  → 100, 101, 102...
  //   stock colissage  : base 200  → 200, 201, 202...
  //   stock pièces     : base 300  → 300, 301, 302...
  //
  // Sur PC, Enter dans un input focus le tabIndex suivant via handleEnterKey.
  const TAB_UPCOMING = 100;
  const TAB_STOCK_CASES = 200;
  const TAB_STOCK_PIECES = 300;
  const TAB_REAL_ORDER = 400;


  const getStockSplit = (stockVal: number | '' | undefined, packagingVal: number | '') => {
    const totalStock = Math.max(0, Math.floor(toNumber(stockVal)));
    const pkg = Math.max(1, Math.floor(toNumber(packagingVal) || 1));
    const stockCases = Math.floor(totalStock / pkg);
    const stockPieces = totalStock % pkg;
    return { totalStock, pkg, stockCases, stockPieces };
  };


  const getUpcomingDeliveryUnits = (upcomingVal: number | '' | undefined, packagingVal: number | '') => {
    const upcomingCases = Math.max(0, Math.floor(toNumber(upcomingVal)));
    const pkg = Math.max(1, Math.floor(toNumber(packagingVal) || 1));
    return upcomingCases * pkg;
  };

  const handleEnterKey = (e: React.KeyboardEvent<HTMLInputElement>, tabBase: number, rowIdx: number) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const nextTab = tabBase + rowIdx + 1;
    const next = document.querySelector<HTMLInputElement>(`[tabindex="${nextTab}"]`);
    if (next) {
      next.focus();
      next.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  };

  // Largeur réelle de la colonne « Qté réelle » : « À Cmd. » se colle exactement à sa gauche.
  const [realOrderWidth, setRealOrderWidth] = React.useState(REAL_ORDER_COLUMN_WIDTH);
  const realOrderObserverRef = React.useRef<ResizeObserver | null>(null);
  const setRealOrderHeader = React.useCallback((element: HTMLTableCellElement | null) => {
    realOrderObserverRef.current?.disconnect();
    realOrderObserverRef.current = null;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      if (width > 0) setRealOrderWidth(width);   // 0 = colonne masquée (téléphone) : on garde la dernière valeur
    };
    measure();
    realOrderObserverRef.current = new ResizeObserver(measure);
    realOrderObserverRef.current.observe(element);
  }, []);
  const cmdColumnRight = realOrderWidth - REAL_ORDER_COLUMN_OVERLAP;

  // ── Brouillon Col./Pcs. ─────────────────────────────────────────────
  // À l'entrée dans une case, Col. et Pcs. du produit sont figées (voir stockDraftModel) : le total
  // = Col. × conditionnement + Pcs. ne dépend que de ce brouillon, jamais du stock déjà enregistré.
  // L'enregistrement pendant la frappe (600 ms), à la sortie, au masquage ou au rechargement donne
  // donc toujours le même total. La conversion pièces vers colis ne s'affiche qu'à la sortie.
  type StockField = StockDraftField;
  const [stockDrafts, setStockDrafts] = React.useState<StockDraftState>(EMPTY_STOCK_DRAFTS);
  const stockDraftsRef = React.useRef<StockDraftState>(EMPTY_STOCK_DRAFTS);
  const productsRef = React.useRef(products);
  productsRef.current = products;
  const updateProductValueRef = React.useRef(updateProductValue);
  updateProductValueRef.current = updateProductValue;
  const stockDraftTimer = React.useRef<number | null>(null);
  // Stock écrit mais pas encore revenu dans `products` : une entrée dans une autre case du même produit
  // (Tab) repart de cette valeur et non de l'ancien stock.
  const writtenStockRef = React.useRef<Record<string, string>>({});
  Object.keys(writtenStockRef.current).forEach(productId => {
    const product = products.find(candidate => candidate.id === productId);
    const shown = product === undefined || product.stock === undefined || product.stock === '' ? '' : String(product.stock);
    if (!product || shown === writtenStockRef.current[productId]) delete writtenStockRef.current[productId];
  });
  const latestProductStock = (productId: string): { id: string; stock: number | '' | undefined; packaging: number | '' } | undefined => {
    const product = productsRef.current.find(candidate => candidate.id === productId);
    if (!product) return undefined;
    const written = writtenStockRef.current[productId];
    return {
      id: productId,
      packaging: product.packaging,
      stock: written === undefined ? product.stock : (written === '' ? '' : Number(written)),
    };
  };

  const updateDrafts = (updater: (prev: StockDraftState) => StockDraftState) => {
    stockDraftsRef.current = updater(stockDraftsRef.current);
    setStockDrafts(stockDraftsRef.current);
  };

  // Écrit dans le stock tout ce qui est en brouillon (la file de sauvegarde fiable prend le relais).
  const writePendingStockDrafts = () => {
    if (stockDraftTimer.current !== null) {
      window.clearTimeout(stockDraftTimer.current);
      stockDraftTimer.current = null;
    }
    const latest = productsRef.current.map(product => latestProductStock(product.id) ?? product);
    collectStockDraftWrites(stockDraftsRef.current, latest).forEach(({ productId, value }) => {
      writtenStockRef.current[productId] = value;
      updateProductValueRef.current(productId, 'stock', value);
    });
  };

  const startStockDraft = (productId: string) => {
    if (hasStockDraft(stockDraftsRef.current, productId)) return;
    const product = latestProductStock(productId);
    if (!product) return;
    updateDrafts(prev => beginStockDraft(prev, product));
  };

  const changeStockField = (productId: string, field: StockField, raw: string) => {
    updateDrafts(prev => changeStockDraft(hasStockDraft(prev, productId)
      ? prev
      : beginStockDraft(prev, latestProductStock(productId) ?? { id: productId }), productId, field, raw));
    if (stockDraftTimer.current !== null) window.clearTimeout(stockDraftTimer.current);
    stockDraftTimer.current = window.setTimeout(writePendingStockDrafts, STOCK_DRAFT_DELAY_MS);
  };

  const getStockFieldDisplayValue = (
    productId: string,
    field: StockField,
    stockVal: number | '' | undefined,
    packagingVal: number | ''
  ): string => {
    const key = stockDraftKey(productId, field);
    if (key in stockDrafts.values) return stockDrafts.values[key];
    if (stockVal === '' || stockVal === undefined) return '';
    const split = getStockSplit(stockVal, packagingVal);
    return String(field === 'cases' ? split.stockCases : split.stockPieces);
  };

  // Sortie de la case (Entrée, Tab, clic ailleurs) : écrit le brouillon puis le retire ; la conversion
  // s'affiche alors depuis le stock. Idempotent : Entrée puis blur ne réécrivent rien la deuxième fois.
  const commitStockDraft = (productId: string) => {
    if (!hasStockDraft(stockDraftsRef.current, productId)) return;
    writePendingStockDrafts();
    updateDrafts(prev => endStockDraft(prev, productId));
  };

  // Page masquée ou fermée (onglet, veille du téléphone) : la saisie en cours part dans la file.
  React.useEffect(() => {
    // Le ménage global de la file est déjà enregistré : on écrit le brouillon puis on vide la file à la main.
    const flushDrafts = () => {
      writePendingStockDrafts();
      flushReliablePendingSaves();
    };
    const onHidden = () => { if (document.visibilityState === 'hidden') flushDrafts(); };
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('pagehide', flushDrafts);
    return () => {
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('pagehide', flushDrafts);
      flushDrafts();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderStockFieldInput = (
    p: AppState['products'][number],
    field: StockField,
    tabIndexBase: number,
    rowIdx: number,
    heightClass: string
  ) => (
    <input
      type="number"
      value={getStockFieldDisplayValue(p.id, field, p.stock, p.packaging)}
      onFocus={() => startStockDraft(p.id)}
      onChange={e => changeStockField(p.id, field, e.target.value)}
      onBlur={() => commitStockDraft(p.id)}
      tabIndex={tabIndexBase + rowIdx}
      onKeyDown={e => {
        if (e.key === 'Enter') commitStockDraft(p.id);
        handleEnterKey(e, tabIndexBase, rowIdx);
      }}
      enterKeyHint="next" inputMode="numeric"
      className={`w-full ${heightClass} rounded-lg border border-amber-200/50 bg-white text-center font-black text-amber-700 text-sm outline-none focus:border-amber-400 transition-all shadow-sm`}
      placeholder="-"
    />
  );

  return (
    <div className="min-h-screen bg-[#FCEEB5] p-3 md:p-8 font-sans text-xs relative">
      {showResetConfirm && (
        <ResetConfirmModal onConfirm={performReset} onClose={() => setShowResetConfirm(false)} />
      )}

      {state.currentRatioMonth === undefined && Object.keys(state.detailedInventory).length > 0 && (
        <div className="max-w-[1600px] mx-auto mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#C89245]/60 bg-[#FFF7EA] px-4 py-3 text-sm font-bold text-[#6B4A32]">
          <span>Choisissez le mois en cours</span>
          <button
            type="button"
            onClick={() => setView('ratios')}
            className="min-h-[44px] rounded-xl bg-[#A85F2A] px-4 py-2 text-sm font-black text-white hover:bg-[#8F4E22]"
          >
            Ouvrir Calcul vente ratio
          </button>
        </div>
      )}

      {/* ================================================================
          HEADER MOBILE-FIRST
          Mobile  : 2 rangées compactes (nom+nav | mode+infos)
          Desktop : 1 ligne flex-row
      ================================================================ */}
      <div className="max-w-[1600px] mx-auto mb-4 relative z-30 lg:z-auto">
        <div className="bg-white/90 backdrop-blur-xl rounded-2xl lg:rounded-[32px] p-3 lg:p-6 shadow border border-white">

          {/* ══════════════════════════════════════════════
              HEADER MOBILE — 3 rangées empilées
          ══════════════════════════════════════════════ */}
          <div className="lg:hidden flex flex-col gap-2">

            {/* ── Rangée 1 : navigation toujours au même endroit ── */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 shrink-0">
                <AppNavTile onClick={() => setView('home')} title="Accueil" aria-label="Accueil" icon="home" size="icon" />
                <AppNavTile onClick={() => setView('suppliers')} title="Fournisseurs" aria-label="Fournisseurs" icon="back" size="icon" />
              </div>
              <button onClick={() => setShowResetConfirm(true)}
                className="h-9 px-3 bg-red-50 text-red-600 font-black uppercase text-[10px] rounded-xl border border-red-100">
                RAZ
              </button>
            </div>

            {/* ── Rangée 2 : icône + nom fournisseur ── */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-9 h-9 shrink-0 bg-slate-900 rounded-full flex items-center justify-center text-[#ffd700]">
                  <SupplierIcon view={view} />
                </span>
                <div className="min-w-0">
                  <h1 className="text-base font-black text-slate-800 uppercase tracking-tighter truncate leading-tight">
                    {supplierLabel.name}
                  </h1>
                  <p className="text-slate-400 font-bold uppercase text-[9px] tracking-widest truncate">
                    {supplierLabel.subtitle}
                  </p>
                </div>
              </div>
            </div>

            {/* ── Rangée 3 : dates de livraison (mobile terrain) ── */}
            <div className={`grid gap-2 ${calculationMode === 'margin' ? 'grid-cols-2' : 'grid-cols-1'}`}>
              <div className="relative">
                <button
                  onClick={() => {
                    setActiveCalendarSupplier(prev => prev === currentSupplierId ? null : currentSupplierId);
                    setActiveNextCalendar(false);
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-emerald-50 border border-emerald-200 rounded-xl"
                >
                  <div className="flex flex-col items-start min-w-0">
                    <span className="text-[8px] font-black text-emerald-400 uppercase leading-none mb-0.5">Livraison</span>
                    <span className="font-black text-emerald-900 text-[12px] truncate leading-tight">
                      {capitalizeFirstLetter(selectedDeliveryFormatted)}
                    </span>
                  </div>
                  <svg className={`w-3 h-3 text-emerald-400 shrink-0 transition-transform ${activeCalendarSupplier === currentSupplierId ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/>
                  </svg>
                </button>
                {activeCalendarSupplier === currentSupplierId && (
                  <WindowsCalendar
                    selectedDate={selectedDeliveryDate}
                    minDate={minDelivery1}
                    onSelect={d => {
                      setDeliveryDateBySupplier(prev => ({ ...prev, [currentSupplierId]: d.toISOString() }));
                      // Une premiere livraison exceptionnelle ne decale pas le rythme habituel du fournisseur.
                      setNextDeliveryDateBySupplier(prev => { const n = { ...prev }; delete n[currentSupplierId]; return n; });
                      setActiveCalendarSupplier(null);
                    }}
                    onClose={() => setActiveCalendarSupplier(null)}
                  />
                )}
              </div>

              {calculationMode === 'margin' && (
                <div className="relative">
                  <button
                    onClick={() => {
                      setActiveNextCalendar(v => !v);
                      setActiveCalendarSupplier(null);
                    }}
                    className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl"
                  >
                    <div className="flex flex-col items-start min-w-0">
                      <span className="text-[8px] font-black text-amber-500 uppercase leading-none mb-0.5">Livr. suivante</span>
                      <span className="font-black text-amber-900 text-[12px] truncate leading-tight">
                        {capitalizeFirstLetter(selectedNextDeliveryFormatted)}
                      </span>
                    </div>
                    <svg className={`w-3 h-3 text-amber-400 shrink-0 transition-transform ${activeNextCalendar ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/>
                    </svg>
                  </button>
                  {activeNextCalendar && (
                    <WindowsCalendar
                      selectedDate={selectedNextDeliveryDate}
                      minDate={minDelivery2}
                      align="right"
                      onSelect={d => {
                        setNextDeliveryDateBySupplier(prev => ({ ...prev, [currentSupplierId]: d.toISOString() }));
                        setActiveNextCalendar(false);
                      }}
                      onClose={() => setActiveNextCalendar(false)}
                    />
                  )}
                </div>
              )}
            </div>

            {/* ── Rangée 4 : sélecteur mode calcul ── */}
            <div className="flex bg-[#FCEEB5] p-1 rounded-xl border border-white/50">
              <button onClick={() => setCalculationMode('margin')}
                className={`flex-1 py-2 rounded-lg font-black uppercase text-[10px] transition-all ${calculationMode === 'margin' ? 'bg-white text-orange-600 shadow' : 'text-slate-400'}`}>
                Mode Marge
              </button>
              <button onClick={() => setCalculationMode('target')}
                className={`flex-1 py-2 rounded-lg font-black uppercase text-[10px] transition-all ${calculationMode === 'target' ? 'bg-white text-blue-600 shadow' : 'text-slate-400'}`}>
                Mode Cible
              </button>
            </div>

          </div>

          {/* ── VERSION DESKTOP : 1 seule ligne (inchangée) ── */}
          <div className="hidden lg:flex items-center justify-between gap-6">

            <div className="flex flex-col gap-1">
              <div className="mb-2 flex gap-2">
                <AppNavTile onClick={() => setView('home')} title="Retour Accueil" aria-label="Retour Accueil" icon="home" size="icon" className="h-12 w-12" />
                <AppNavTile onClick={() => setView('suppliers')} title="Retour Commandes" aria-label="Retour Commandes" icon="back" size="icon" className="h-12 w-12" />
              </div>
              <h1 className="text-3xl font-black text-slate-800 uppercase tracking-tighter flex items-center gap-3">
                <span className="w-12 h-12 bg-slate-900 rounded-full flex items-center justify-center text-[#ffd700] shadow-lg">
                  <SupplierIcon view={view} />
                </span>
                {supplierLabel.name}
              </h1>
              <p className="text-slate-400 font-bold uppercase text-[10px] tracking-widest pl-16">{supplierLabel.subtitle}</p>
            </div>

            <div className="flex gap-2 bg-[#FCEEB5] p-1.5 rounded-2xl border border-white/50">
              <button onClick={() => setCalculationMode('margin')}
                className={`px-6 py-3 rounded-xl font-black uppercase text-[10px] transition-all flex items-center gap-2 ${calculationMode === 'margin' ? 'bg-white text-orange-600 shadow-md' : 'text-slate-400'}`}>
                <div className={`w-2 h-2 rounded-full ${calculationMode === 'margin' ? 'bg-orange-500' : 'bg-slate-300'}`} />
                Mode Marge
              </button>
              <button onClick={() => setCalculationMode('target')}
                className={`px-6 py-3 rounded-xl font-black uppercase text-[10px] transition-all flex items-center gap-2 ${calculationMode === 'target' ? 'bg-white text-blue-600 shadow-md' : 'text-slate-400'}`}>
                <div className={`w-2 h-2 rounded-full ${calculationMode === 'target' ? 'bg-blue-500' : 'bg-slate-300'}`} />
                Mode Cible
              </button>
            </div>

            <div className="flex gap-4">
              {/* Calendrier 1 — Livraison courante */}
              <div className="bg-emerald-50/50 px-6 py-3 rounded-2xl border border-emerald-100/50 flex flex-col items-center min-w-[140px] relative">
                <span className="text-[9px] font-black text-emerald-400 uppercase tracking-widest mb-1">Livraison</span>
                <button
                  onClick={() => {
                    setActiveCalendarSupplier(prev => prev === currentSupplierId ? null : currentSupplierId);
                    setActiveNextCalendar(false);
                  }}
                  className="mt-1 flex items-center gap-2 px-3 py-1.5 bg-white/70 hover:bg-white rounded-xl border border-emerald-100 transition-colors"
                >
                  <span className="font-black text-emerald-900 text-sm">{capitalizeFirstLetter(selectedDeliveryFormatted)}</span>
                  <svg className={`w-4 h-4 text-emerald-400 transition-transform ${activeCalendarSupplier === currentSupplierId ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/>
                  </svg>
                </button>
                {activeCalendarSupplier === currentSupplierId && (
                  <WindowsCalendar
                    selectedDate={selectedDeliveryDate}
                    minDate={minDelivery1}
                    onSelect={d => {
                      setDeliveryDateBySupplier(prev => ({ ...prev, [currentSupplierId]: d.toISOString() }));
                      // Réinitialiser cal2 → sera recalculé par getDeliveryDates
                      setNextDeliveryDateBySupplier(prev => { const n = { ...prev }; delete n[currentSupplierId]; return n; });
                      setActiveCalendarSupplier(null);
                    }}
                    onClose={() => setActiveCalendarSupplier(null)}
                  />
                )}
              </div>

              {calculationMode === 'margin' && (
                <>
                  {/* Calendrier 2 — Livraison suivante */}
                  <div className="bg-amber-50/50 px-6 py-3 rounded-2xl border border-amber-100/50 flex flex-col items-center min-w-[140px] relative">
                <span className="text-[9px] font-black text-amber-500 uppercase tracking-widest mb-1">Livr. Suivante</span>
                <button
                  onClick={() => {
                    setActiveNextCalendar(v => !v);
                    setActiveCalendarSupplier(null);
                  }}
                  className="mt-1 flex items-center gap-2 px-3 py-1.5 bg-white/70 hover:bg-white rounded-xl border border-amber-100 transition-colors"
                >
                  <span className="font-black text-amber-900 text-sm">{capitalizeFirstLetter(selectedNextDeliveryFormatted)}</span>
                  <svg className={`w-4 h-4 text-amber-400 transition-transform ${activeNextCalendar ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="3" d="M19 9l-7 7-7-7"/>
                  </svg>
                </button>
                {activeNextCalendar && (
                  <WindowsCalendar
                    selectedDate={selectedNextDeliveryDate}
                    minDate={minDelivery2}
                    onSelect={d => {
                      setNextDeliveryDateBySupplier(prev => ({ ...prev, [currentSupplierId]: d.toISOString() }));
                      setActiveNextCalendar(false);
                    }}
                    onClose={() => setActiveNextCalendar(false)}
                  />
                )}
                  </div>
                </>
              )}

              {/* Couverts Prévus */}
              <div className="bg-indigo-50/50 px-6 py-3 rounded-2xl border border-indigo-100/50 flex flex-col items-center min-w-[120px]">
                <span className="text-[9px] font-black text-indigo-400 uppercase tracking-widest mb-1">Couverts Prévus</span>
                <span className="font-black text-indigo-900 text-xl leading-none">{totalForecastCovers}</span>
                {limonadeWindow > 0 && (
                  <span className="text-[9px] text-cyan-600 font-bold mt-0.5">dont {limonadeWindow} Limo.</span>
                )}
              </div>
            </div>

            <div className="flex gap-3">
              <button onClick={() => setShowResetConfirm(true)}
                className="px-6 py-3 bg-red-50 text-red-600 font-black uppercase text-[10px] tracking-widest rounded-2xl hover:bg-red-600 hover:text-white transition-all border border-red-100 shadow-sm">
                RAZ
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* ================================================================
          TABLEAU — scrollable horizontalement sur mobile
          La colonne "À Commander" est sticky à droite (position: sticky)
      ================================================================ */}
      <div className="max-w-[1600px] mx-auto pb-24">
        <div className={`bg-white rounded-2xl lg:rounded-[32px] shadow-2xl shadow-slate-300/20 border border-slate-100 ${isMobile ? '' : 'overflow-x-auto'}`}>
          <table
            className="w-full"
            style={isMobile
              ? { tableLayout: 'fixed', width: '100%' }
              : { tableLayout: 'auto', minWidth: calculationMode === 'margin' ? '840px' : '920px' }
            }>
            {/* colgroup mobile : 5 colonnes égales */}
            {isMobile && (
              <colgroup>
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
            )}
            <thead>
              <tr className="text-left h-10 lg:h-16">

                {/* ── En-têtes mobile (5 colonnes égales) — sticky ── */}
                <th className="lg:hidden p-1.5 bg-emerald-600 text-white font-black uppercase text-[8px] tracking-widest text-center" style={{ position: 'sticky', top: 0, zIndex: 30 }}>Livr.</th>
                <th className="lg:hidden p-1.5 bg-amber-600 text-white font-black uppercase text-[8px] tracking-widest text-center" style={{ position: 'sticky', top: 0, zIndex: 30 }}>Col.</th>
                <th className="lg:hidden p-1.5 bg-amber-500 text-white font-black uppercase text-[8px] tracking-widest text-center" style={{ position: 'sticky', top: 0, zIndex: 30 }}>Pcs.</th>
                <th className="lg:hidden p-1.5 bg-slate-900 text-white font-black uppercase text-[8px] tracking-widest text-center" style={{ position: 'sticky', top: 0, zIndex: 30 }}>Sug.</th>
                <th className="lg:hidden p-1.5 bg-slate-600 text-white font-black uppercase text-[8px] tracking-widest text-center" style={{ position: 'sticky', top: 0, zIndex: 30 }}>Réel</th>

                {/* ── En-têtes desktop ── */}
                <th className="hidden lg:table-cell px-6 bg-[#2c1810] text-[#ffd700] font-black uppercase text-xs tracking-widest"
                    style={{ position: 'sticky', left: 0, zIndex: 20 }}>
                  <button
                    type="button"
                    onClick={() => sortProductsAlphabetically(displayedProducts.map(p => p.id))}
                    title="Trier les produits par ordre alphabétique"
                    className="flex items-center gap-1.5 hover:text-white transition-colors"
                  >
                    Produit
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 7h10M3 12h6M3 17h3M16 5v14m0 0l-3-3m3 3l3-3"/>
                    </svg>
                  </button>
                </th>

                {calculationMode === 'margin' ? (<>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Besoin<br/>Théo.</th>
                  <th className="hidden lg:table-cell p-2 bg-emerald-600 text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Livr.<br/>à venir</th>
                  <th className="hidden lg:table-cell p-2 bg-amber-600 text-white font-black uppercase text-[10px] tracking-widest text-center">U. Colisage<br/>en stock</th>
                  <th className="hidden lg:table-cell p-2 bg-amber-500 text-white font-black uppercase text-[10px] tracking-widest text-center">U. Pièce<br/>en stock</th>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Colis.</th>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Marge<br/>(%)</th>
                </>) : (<>
                  <th className="hidden lg:table-cell p-2 bg-blue-600 text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Cible<br/>(Unités)</th>
                  <th className="hidden lg:table-cell p-2 bg-emerald-600 text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Livr.<br/>à venir</th>
                  <th className="hidden lg:table-cell p-2 bg-amber-600 text-white font-black uppercase text-[10px] tracking-widest text-center">U. Colisage<br/>en stock</th>
                  <th className="hidden lg:table-cell p-2 bg-amber-500 text-white font-black uppercase text-[10px] tracking-widest text-center">U. Pièce<br/>en stock</th>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Conso<br/>Estimée</th>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Manque</th>
                  <th className="hidden lg:table-cell p-2 bg-[#FDBA74] text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap">Colis.</th>
                </>)}

                {/* « À Cmd. » collée à droite, juste à gauche de « Qté réelle » : toujours visible sans défiler */}
                <th className="hidden lg:table-cell px-4 bg-slate-900 text-white font-black uppercase text-xs tracking-widest text-center whitespace-nowrap"
                    style={{ position: 'sticky', right: cmdColumnRight, zIndex: 20, minWidth: '80px' }}>
                  À Cmd.
                </th>

                <th ref={setRealOrderHeader} className="hidden lg:table-cell p-2 bg-slate-700 text-white font-black uppercase text-[10px] tracking-widest text-center whitespace-nowrap"
                    style={{ position: 'sticky', right: 0, zIndex: 20, width: REAL_ORDER_COLUMN_WIDTH, minWidth: REAL_ORDER_COLUMN_WIDTH }}>
                  Qté<br/>Réelle
                </th>
              </tr>
            </thead>

            <tbody>
              {displayedProducts.map((p, rowIdx) => {
                const { avgRatio } = getProductStats(p);
                const stockSafe      = getStockSplit(p.stock, p.packaging).totalStock;
                const upcomingInUnit = getUpcomingDeliveryUnits(p.upcomingDelivery, p.packaging);
                const targetSafe     = toNumber(p.targetStock);
                let toOrder = 0;
                let displayInfo1: number | null = null;
                let displayInfo2: number | null = null;

                if (calculationMode === 'margin') {
                  const dynamicTheo   = Math.ceil(avgRatio * totalForecastCovers);
                  const currentMargin = orderLineStates[p.id]?.margin ?? 30;
                  const res           = calculateOrder(dynamicTheo, upcomingInUnit, stockSafe, currentMargin, p.packaging);
                  toOrder      = res.toOrder;
                  displayInfo1 = dynamicTheo;
                } else {
                  const estimatedConso = Math.ceil(avgRatio * totalForecastCovers);
                  const res            = calculateTargetOrder(targetSafe, p.stock, estimatedConso, p.packaging);
                  toOrder      = res.toOrder;
                  displayInfo1 = estimatedConso;
                  displayInfo2 = res.missing;
                }

                const badgeCls = toOrder > 0
                  ? calculationMode === 'margin'
                    ? 'bg-orange-500 text-white shadow-orange-200'
                    : 'bg-blue-600 text-white shadow-blue-200'
                  : 'bg-slate-100 text-slate-400 opacity-60';

                return (
                  <React.Fragment key={p.id}>

                    {/* ══ MOBILE — ligne nom produit ══ */}
                    <tr className="lg:hidden border-t-2 border-amber-200/50">
                      <td data-order-product-cell={p.id} className="px-3 py-2 bg-amber-50 font-['Roboto_Slab'] font-bold text-slate-800 text-xs relative" colSpan={5}>
                        {capitalizeFirstLetter(p.name)}
                        {p.storageUnit && (
                          <span className="ml-1.5 text-[10px] font-semibold text-gray-400">{p.storageUnit}</span>
                        )}
                      </td>
                    </tr>

                    {/* ══ MOBILE — ligne champs (Col. | Livr. | Pcs. | Réel | Sug.) ══ */}
                    <tr className="lg:hidden border-b border-slate-100">
                      {/* 1. Livr. à venir */}
                      <td className="p-1.5 bg-emerald-50/20">
                        <input type="number"
                          value={p.upcomingDelivery ?? ''}
                          onChange={e => updateProductValue(p.id, 'upcomingDelivery', e.target.value)}
                          tabIndex={TAB_UPCOMING + rowIdx}
                          onKeyDown={e => handleEnterKey(e, TAB_UPCOMING, rowIdx)}
                          enterKeyHint="next" inputMode="numeric"
                          className="w-full h-9 rounded-lg border border-emerald-200/50 bg-white text-emerald-700 text-center font-black text-sm outline-none focus:border-emerald-400 transition-all shadow-sm"
                          placeholder="-" />
                      </td>
                      {/* 2. Stock colisage */}
                      <td className="p-1.5 bg-amber-50/30">
                        {renderStockFieldInput(p, 'cases', TAB_STOCK_CASES, rowIdx, 'h-9')}
                      </td>
                      {/* 3. Stock pièces */}
                      <td className="p-1.5 bg-amber-50/30">
                        {renderStockFieldInput(p, 'pieces', TAB_STOCK_PIECES, rowIdx, 'h-9')}
                      </td>
                      {/* 4. Suggéré (badge) */}
                      <td className="p-1.5">
                        <div className={`flex items-center justify-center h-9 rounded-xl font-black text-base shadow-sm ${badgeCls}`}>
                          {toOrder}
                        </div>
                      </td>
                      {/* 5. Réel */}
                      <td className="p-1.5 bg-slate-50/50">
                        <input type="number"
                          value={orderLineStates[p.id]?.realOrder ?? ''}
                          onChange={e => updateOrderLineField(p.id, 'realOrder', e.target.value === '' ? '' : Number(e.target.value))}
                          tabIndex={TAB_REAL_ORDER + rowIdx}
                          inputMode="numeric"
                          className="w-full h-9 rounded-lg border border-slate-300 bg-white text-center font-black text-slate-700 text-sm outline-none focus:border-slate-500 transition-all shadow-sm"
                          placeholder="-" />
                      </td>
                    </tr>

                    {/* ══ DESKTOP — ligne unique ══ */}
                    <tr className="hidden lg:table-row hover:bg-amber-50/40 transition-colors border-t-2 border-slate-200">

                      {/* Nom produit — sticky gauche */}
                      <td data-order-product-cell={p.id} className="px-6 py-3 font-['Roboto_Slab'] font-bold text-slate-800 text-sm border-r-2 border-slate-100 bg-white overflow-hidden"
                          style={{ position: 'sticky', left: 0, zIndex: 10 }}>
                        <span className="block truncate">{capitalizeFirstLetter(p.name)}</span>
                        {p.storageUnit && (
                          <span className="block truncate text-[10px] font-semibold text-gray-400">{p.storageUnit}</span>
                        )}
                      </td>

                      {calculationMode === 'margin' ? (<>
                        <td className="p-2 text-center font-bold text-slate-700 text-sm bg-[#FFE8CC] whitespace-nowrap">{displayInfo1}</td>
                        <td className="p-2 bg-emerald-50/20">
                          <input type="number" value={p.upcomingDelivery}
                            onChange={e => updateProductValue(p.id, 'upcomingDelivery', e.target.value)}
                            tabIndex={TAB_UPCOMING + rowIdx}
                            onKeyDown={e => handleEnterKey(e, TAB_UPCOMING, rowIdx)}
                            enterKeyHint="next" inputMode="numeric"
                            className="w-full h-10 rounded-lg border border-emerald-200/50 bg-white text-emerald-700 text-center font-black text-sm outline-none focus:border-emerald-400 transition-all shadow-sm"
                            placeholder="-" />
                        </td>
                        <td className="p-2 bg-amber-50/20">
                          {renderStockFieldInput(p, 'cases', TAB_STOCK_CASES, rowIdx, 'h-10')}
                        </td>
                        <td className="p-2 bg-amber-50/20">
                          {renderStockFieldInput(p, 'pieces', TAB_STOCK_PIECES, rowIdx, 'h-10')}
                        </td>
                        <td className="p-2 text-center bg-[#FFE8CC]">
                          <input type="number" value={p.packaging} disabled={commandeOnly}
                            onChange={e => updateProductValue(p.id, 'packaging', e.target.value)}
                            className={`w-16 text-center border border-slate-200 rounded-lg font-bold text-sm outline-none py-1 ${commandeOnly ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white/50 text-slate-600'}`} />
                        </td>
                        <td className="p-2 text-center bg-[#FFE8CC]">
                          <select
                            value={orderLineStates[p.id]?.margin ?? 30}
                            disabled={commandeOnly}
                            onChange={e => updateOrderLineField(p.id, 'margin', Number(e.target.value))}
                            className={`border border-slate-300 font-bold text-xs py-1 px-1 rounded-lg outline-none shadow-sm ${commandeOnly ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white/80 text-slate-700 cursor-pointer'}`}
                          >
                            {[0,5,10,15,20,25,30,35,40,45,50].map(o => <option key={o} value={o}>{o}%</option>)}
                          </select>
                        </td>
                      </>) : (<>
                        <td className="p-2 relative bg-blue-50/20">
                          <input type="number" value={p.targetStock} disabled={commandeOnly}
                            onChange={e => updateProductValue(p.id, 'targetStock', e.target.value)}
                            className={`w-full h-10 rounded-lg border border-blue-200/50 text-center font-black text-sm outline-none transition-all shadow-sm ${commandeOnly ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white text-blue-700 focus:border-blue-400'}`}
                            placeholder="-" />
                          {toNumber(p.packaging) > 1 && targetSafe > 0 && (
                            <div className="absolute top-2 right-2 text-[8px] font-bold text-blue-400 bg-blue-50 px-1 py-0.5 rounded pointer-events-none">
                              {(targetSafe / toNumber(p.packaging) || 1).toFixed(1)} cs
                            </div>
                          )}
                        </td>
                        <td className="p-2 bg-emerald-50/20">
                          <input type="number" value={p.upcomingDelivery}
                            onChange={e => updateProductValue(p.id, 'upcomingDelivery', e.target.value)}
                            tabIndex={TAB_UPCOMING + rowIdx}
                            onKeyDown={e => handleEnterKey(e, TAB_UPCOMING, rowIdx)}
                            enterKeyHint="next" inputMode="numeric"
                            className="w-full h-10 rounded-lg border border-emerald-200/50 bg-white text-emerald-700 text-center font-black text-sm outline-none focus:border-emerald-400 transition-all shadow-sm"
                            placeholder="-" />
                        </td>
                        <td className="p-2 bg-amber-50/20">
                          {renderStockFieldInput(p, 'cases', TAB_STOCK_CASES, rowIdx, 'h-10')}
                        </td>
                        <td className="p-2 bg-amber-50/20">
                          {renderStockFieldInput(p, 'pieces', TAB_STOCK_PIECES, rowIdx, 'h-10')}
                        </td>
                        <td className="p-2 text-center bg-[#FFE8CC] whitespace-nowrap">
                          <span className="text-slate-600 font-bold text-sm">{displayInfo1}</span>
                        </td>
                        <td className="p-2 text-center bg-[#FFE8CC]">
                          {displayInfo2 !== null && displayInfo2 > 0 ? (
                            <span className="text-red-600 font-black bg-white/50 border border-red-200 px-1.5 py-0.5 rounded text-xs">-{displayInfo2}</span>
                          ) : (
                            <span className="text-slate-400 text-sm">-</span>
                          )}
                        </td>
                        <td className="p-2 text-center bg-[#FFE8CC]">
                          <input type="number" value={p.packaging} disabled={commandeOnly}
                            onChange={e => updateProductValue(p.id, 'packaging', e.target.value)}
                            className={`w-16 text-center border border-slate-200 rounded-lg font-bold text-sm outline-none py-1 ${commandeOnly ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white/50 text-slate-600'}`} />
                        </td>
                      </>)}

                      {/* À Commander */}
                      <td className="p-2 text-center border-l-2 border-slate-200 bg-white"
                          style={{ position: 'sticky', right: cmdColumnRight, zIndex: 10, minWidth: '80px' }}>
                        <div className={`inline-flex items-center justify-center w-14 h-10 rounded-xl font-black text-lg shadow-sm transition-all
                          ${toOrder > 0
                            ? calculationMode === 'margin'
                              ? 'bg-orange-500 text-white shadow-orange-200 scale-110'
                              : 'bg-blue-600 text-white shadow-blue-200 scale-110'
                            : 'bg-slate-100 text-slate-300 scale-90 opacity-50'}`}>
                          {toOrder}
                        </div>
                      </td>

                      {/* Qté Réelle — sticky droite */}
                      <td className="p-2 text-center bg-slate-50 border-l-2 border-slate-200"
                          style={{ position: 'sticky', right: 0, zIndex: 10, width: REAL_ORDER_COLUMN_WIDTH, minWidth: REAL_ORDER_COLUMN_WIDTH }}>
                        <input type="number"
                          value={orderLineStates[p.id]?.realOrder ?? ''}
                          onChange={e => updateOrderLineField(p.id, 'realOrder', e.target.value === '' ? '' : Number(e.target.value))}
                          tabIndex={TAB_REAL_ORDER + rowIdx}
                          onKeyDown={e => handleEnterKey(e, TAB_REAL_ORDER, rowIdx)}
                          enterKeyHint="next" inputMode="numeric"
                          className="w-full h-10 rounded-lg border border-slate-300 bg-white text-center font-black text-slate-700 text-sm outline-none focus:border-slate-500 transition-all shadow-sm"
                          placeholder="-" />
                      </td>
                    </tr>

                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>


      </div>
    </div>
  );
};

export default SupplierOrderPage;
