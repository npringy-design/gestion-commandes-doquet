// =============================================================
// hooks/useAppState.ts
// Hook personnalisé qui centralise TOUT l'état de l'application.
// Extrait du composant App principal pour le décharger.
//
// Pourquoi un hook ?
// - App.tsx n'a plus besoin de contenir 200 lignes de useState/useEffect
// - La logique métier est testable indépendamment
// - Les pages reçoivent exactement ce dont elles ont besoin
// =============================================================

import { useState, useMemo, useCallback, useEffect } from 'react';
import { useToast } from '../components/Toast';
import {
  MONTHLY_COVERS as INITIAL_COVERS,
  ProductWithHistory,
  DAILY_COVERS_INITIAL,
} from '../data';
import { SupplierConfig, PrepBatch, PrepItem, PrepImportsByMonth, ImportPeriodByMonth, PrepForecastsByDate, PrepSheetStocks, OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import { MONTHS_ORDER, View, SupplierId } from '../constants';
import { DailyCoversState, LimonadeCoversState } from '../utils/dateHelpers';
import { getImportedValueForProduct, extractAllNamesFromCsvs, extractPeriodFromCsv } from '../utils/csvHelpers';
import { cleanImportName, getAliasKeys, removeAlias } from '../utils/ratioImportNames';
import {
  setActiveInventoryColumnChoices,
  type InventoryColumnChoices,
} from '../utils/inventoryColumns';
import { EMPTY_INVENTORY_SETTINGS, type InventorySettings } from './inventorySettingsModel';
import {
  clearRatioLink,
  confirmRatioAlias,
  confirmRatioDivisor,
  getRatioImportLink,
  markRatioNoMovement,
  reconcileRatioProducts,
} from '../utils/ratioImportMatching';
import {
  createInitialProducts,
  loadUiState,
  loadState,
  mergeProductsWithOrderLines,
  mergeSupplierConfigsWithDefaults,
  saveState,
  saveUiState,
} from './appStateHelpers';
import { useProductActions } from './useProductActions';
import { useCloudSync } from './useCloudSync';
import {
  clearRatioProductMonthOverrides,
  isRatioProductMonthFrozen as resolveRatioProductMonthFrozen,
  isRatioSupplierMonthFrozen as resolveRatioSupplierMonthFrozen,
  openNewRatioProductsForMonths,
  setRatioProductMonthUnfrozen,
  setRatioSupplierMonthFreeze,
  type RatioProductMonthUnfreezeMap,
  type RatioSupplierMonthFreezeMap,
} from '../utils/ratioFreezeModel';

type RatioProductMonthSnapshot = {
  salesValue: number;
  ratio: number;
  productName: string;
  searchName: string;
  mappingId?: string;
  isLinked: boolean;
};

type ProductWithRatioSnapshots = ProductWithHistory & {
  ratioSnapshots?: Record<string, RatioProductMonthSnapshot>;
};

type PrepItemWithSnapshots = PrepItem & {
  ratioSnapshots?: Record<string, {
    value: number;
    ratio: number;
    itemName: string;
    searchName: string;
    mappings: string[];
    isLinked: boolean;
  }>;
};

const normalizeRatioMappingId = (value?: string) => String(value || '').trim().toLowerCase();

const getRatioSnapshot = (product: ProductWithHistory, month: string) =>
  (product as ProductWithRatioSnapshots).ratioSnapshots?.[month];

const roundRatioImportedValue = (value: number | null) =>
  value == null ? null : Math.ceil(value);

// -----------------------------------------------------------
// Hook principal
// -----------------------------------------------------------
export const useAppState = () => {
  // Toast — affichage des messages d'erreur
  const { showToast } = useToast();

  // Navigation
  const [view, setView] = useState<View>(() => loadUiState<View>('currentView', 'home'));

  // Mode de calcul commandes (marge de sécurité ou stock cible)
  const [calculationMode, setCalculationMode] = useState<'margin' | 'target'>('margin');

  // Onglet actif sur la page Ratios
  const [ratioTab, setRatioTab] = useState<SupplierId>(() => loadState<SupplierId>('ratioTab', 'doquet'));

  // Modale de confirmation RAZ
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  // Calendrier de livraison affiché (id fournisseur ou null)
  const [activeCalendarSupplier, setActiveCalendarSupplier] = useState<string | null>(null);
  const [calendarAnchorRectBySupplier, setCalendarAnchorRectBySupplier] =
    useState<Record<string, DOMRect | null>>({});

  // Produit dont le popover de mapping est ouvert
  const [activeMappingId, setActiveMappingId] = useState<string | null>(null);

  // Sélection multi-produits (page Ratios)
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(new Set());

  // --- Etats metier persistés dans Supabase ---
  const [deliveryDateBySupplier, setDeliveryDateBySupplier] =
    useState<Record<string, string>>({});

  const [nextDeliveryDateBySupplier, setNextDeliveryDateBySupplier] =
    useState<Record<string, string>>({});

  const [covers, setCovers] =
    useState<Record<string, number>>(INITIAL_COVERS);

  const [limonadeCoversRealized, setLimonadeCoversRealized] =
    useState<Record<string, number>>({});

  const [dailyCovers, setDailyCovers] =
    useState<DailyCoversState>(DAILY_COVERS_INITIAL);

  const [limonadeCovers, setLimonadeCovers] =
    useState<LimonadeCoversState>({});

  const [detailedInventory, setDetailedInventory] =
    useState<Record<string, string>>({});

  // Colonnes confirmées et libellés ignorés (par site, une ligne cloud par élément).
  const [inventorySettings, setInventorySettings] =
    useState<InventorySettings>(EMPTY_INVENTORY_SETTINGS);
  // Lu de façon synchrone par les calculs d'import (src/utils/inventoryColumns.ts).
  setActiveInventoryColumnChoices(inventorySettings.columns);

  const [inventoryPeriod, setInventoryPeriod] =
    useState<ImportPeriodByMonth>({});

  const [salesHtByMonth, setSalesHtByMonth] =
    useState<Record<string, number>>(INITIAL_COVERS);

  const [costMatterByMonth, setCostMatterByMonth] =
    useState<Record<string, number>>(INITIAL_COVERS);

  // Figeage propre à la page Calcul vente ratio.
  // On garde la clé cloud existante `validatedMonths` pour ne pas casser la synchro Supabase,
  // mais on n'expose plus ce verrou à la page Paramètres.
  const [ratioValidatedMonths, setRatioValidatedMonths] =
    useState<Record<string, boolean>>({});

  // Portée moderne du figement vente : fournisseur + mois, avec une
  // exception persistante possible pour rouvrir un seul produit.
  // Le statut global ci-dessus reste le filet de migration des anciens comptes.
  const [ratioValidatedMonthsBySupplier, setRatioValidatedMonthsBySupplier] =
    useState<RatioSupplierMonthFreezeMap>({});

  const [ratioProductUnfrozenMonths, setRatioProductUnfrozenMonths] =
    useState<RatioProductMonthUnfreezeMap>({});

  // La page Paramètres doit rester modifiable : le figé ratio ne doit pas la verrouiller.
  const validatedMonths = useMemo<Record<string, boolean>>(() => ({}), []);

  const [prepValidatedMonths, setPrepValidatedMonths] =
    useState<Record<string, boolean>>({});

  const [supplierConfigs, setSupplierConfigs] =
useState<Record<string, SupplierConfig>>(() => mergeSupplierConfigsWithDefaults({}));

  const [products, setProducts] = useState<ProductWithHistory[]>(() =>
    createInitialProducts([])
  );

  // Produits supprimés volontairement dans Calcul vente ratio.
  // Garde-fou contre un rechargement cloud/import qui réinjecte les produits quelques secondes après.
  const [deletedRatioProductIds, setDeletedRatioProductIds] =
    useState<string[]>([]);

  const deletedRatioProductIdSet = useMemo(
    () => new Set(deletedRatioProductIds),
    [deletedRatioProductIds]
  );

  const visibleProducts = useMemo(
    () => products.filter(p => !deletedRatioProductIdSet.has(p.id)),
    [products, deletedRatioProductIdSet]
  );

  const setProductsWithoutDeleted = useCallback((updater: ProductWithHistory[] | ((prev: ProductWithHistory[]) => ProductWithHistory[])) => {
    setProducts(prev => {
      const next = typeof updater === 'function'
        ? (updater as (prev: ProductWithHistory[]) => ProductWithHistory[])(prev)
        : updater;

      if (!deletedRatioProductIdSet.size) return next;
      return next.filter(p => !deletedRatioProductIdSet.has(p.id));
    });
  }, [deletedRatioProductIdSet]);

  const [prepItems, setPrepItems] =
    useState<PrepItem[]>([]);

  const [prepImportsByMonth, setPrepImportsByMonth] =
    useState<PrepImportsByMonth>({});

  const [prepImportPeriod, setPrepImportPeriod] =
    useState<ImportPeriodByMonth>({});

  const [prepSheetStocks, setPrepSheetStocks] =
    useState<PrepSheetStocks>({});

  const [prepBatches, setPrepBatches] =
    useState<PrepBatch[]>([]);

  const [prepForecasts, setPrepForecasts] =
    useState<PrepForecastsByDate>({});

  const [orderTemplateRows, setOrderTemplateRows] =
    useState<OrderTemplateRow[]>([]);

  const [orderTemplatesBySupplier, setOrderTemplatesBySupplier] =
    useState<OrderTemplatesBySupplier>({});

  useEffect(() => {
    try {
      window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    } catch (_e) {
      window.scrollTo(0, 0);
    }
    saveUiState('currentView', view);
  }, [view]);

  // --- Persistance automatique à chaque changement ---
  const onSaveError = (msg: string) => showToast(msg, 'error');

  useEffect(() => {
    saveState('ratioTab', ratioTab, onSaveError);
  }, [ratioTab]);

  const { supabaseLoaded, syncStatus, orderLineStates, updateOrderLineField, deleteOrderLineForProduct } = useCloudSync({
    covers,
    limonadeCoversRealized,
    dailyCovers,
    limonadeCovers,
    detailedInventory,
    inventoryPeriod,
    salesHtByMonth,
    costMatterByMonth,
    validatedMonths: ratioValidatedMonths,
    ratioValidatedMonthsBySupplier,
    ratioProductUnfrozenMonths,
    prepValidatedMonths,
    supplierConfigs,
    deliveryDateBySupplier,
    nextDeliveryDateBySupplier,
    products: visibleProducts,
    prepItems,
    prepImportsByMonth,
    prepImportPeriod,
    prepSheetStocks,
    prepBatches,
    prepForecasts,
    orderTemplateRows,
    orderTemplatesBySupplier,
    inventorySettings,
    setInventorySettings,
    setCovers,
    setLimonadeCoversRealized,
    setDailyCovers,
    setLimonadeCovers,
    setDetailedInventory,
    setInventoryPeriod,
    setSalesHtByMonth,
    setCostMatterByMonth,
    setValidatedMonths: setRatioValidatedMonths,
    setRatioValidatedMonthsBySupplier,
    setRatioProductUnfrozenMonths,
    setPrepValidatedMonths,
    setSupplierConfigs,
    setDeliveryDateBySupplier,
    setNextDeliveryDateBySupplier,
    setProducts: setProductsWithoutDeleted,
    setPrepItems,
    setPrepImportsByMonth,
    setPrepImportPeriod,
    setPrepSheetStocks,
    setPrepBatches,
    setPrepForecasts,
    setOrderTemplateRows,
    setOrderTemplatesBySupplier,
    onSaveError,
  });

  // Rattrapage rétroactif des périodes (colonne "Période du"/"Période au" du
  // fichier) pour les imports réalisés avant l'introduction de inventoryPeriod/
  // prepImportPeriod : le contenu CSV brut est toujours là, donc la période
  // peut être recalculée sans réimport. Ne s'exécute qu'une fois le cloud
  // chargé (site déjà isolé par site_id côté Supabase) et n'écrit que les
  // mois manquants — idempotent, silencieux si tout est déjà rattrapé.
  useEffect(() => {
    if (!supabaseLoaded) return;

    setInventoryPeriod(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(detailedInventory).forEach(m => {
        if (next[m] || !detailedInventory[m]) return;
        const period = extractPeriodFromCsv(detailedInventory[m]);
        if (period) {
          next[m] = period;
          changed = true;
        }
      });
      return changed ? next : prev;
    });

    setPrepImportPeriod(prev => {
      let changed = false;
      const next = { ...prev };
      Object.keys(prepImportsByMonth).forEach(m => {
        if (next[m] || !prepImportsByMonth[m]) return;
        const period = extractPeriodFromCsv(prepImportsByMonth[m]);
        if (period) {
          next[m] = period;
          changed = true;
        }
      });
      return changed ? next : prev;
    });
  }, [supabaseLoaded, detailedInventory, prepImportsByMonth, setInventoryPeriod, setPrepImportPeriod]);

  // Vue produits fusionnée : les champs opérationnels (stock/upcomingDelivery/
  // targetStock/packaging) viennent de order_line_states (une ligne par
  // produit, synchro temps réel), pas du blob `products`. Sélecteur unique
  // (mergeProductsWithOrderLines) réutilisé partout où les produits sont lus,
  // pour ne jamais lire product.stock/etc. directement.
  const mergedProducts = useMemo(
    () => mergeProductsWithOrderLines(visibleProducts, orderLineStates),
    [visibleProducts, orderLineStates]
  );

  useEffect(() => {
    if (!deletedRatioProductIdSet.size) return;

    setProducts(prev => {
      const filtered = prev.filter(p => !deletedRatioProductIdSet.has(p.id));
      return filtered.length === prev.length ? prev : filtered;
    });

    setSelectedProductIds(prev => {
      let changed = false;
      const next = new Set<string>();

      prev.forEach(id => {
        if (deletedRatioProductIdSet.has(id)) {
          changed = true;
        } else {
          next.add(id);
        }
      });

      return changed ? next : prev;
    });
  }, [deletedRatioProductIdSet]);

  // --- Valeurs calculées ---

  // Total couverts prévisionnels (toutes périodes confondues)
  const totalForecast = useMemo(() => {
    let sum = 0;
    (Object.values(dailyCovers) as DailyCoversState[string][]).forEach(m =>
      m.forEach(d => { sum += (Number(d.midi) || 0) + (Number(d.soir) || 0); })
    );
    return sum;
  }, [dailyCovers]);

  // Mois cible d'import inventaire: premier mois non figé disposant d'un CSV, sinon fallback sur le premier mois importé
  const importTargetMonth = useMemo(() => {
    const firstOpenWithCsv = MONTHS_ORDER.find(m => (
      !!detailedInventory[m] && products.some(p => !resolveRatioProductMonthFrozen(
        ratioValidatedMonths,
        ratioValidatedMonthsBySupplier,
        ratioProductUnfrozenMonths,
        String(p.supplierId || 'doquet'),
        p.id,
        m,
      ))
    ));
    if (firstOpenWithCsv) return firstOpenWithCsv;
    const firstWithCsv = MONTHS_ORDER.find(m => !!detailedInventory[m]);
    return firstWithCsv ?? MONTHS_ORDER[0];
  }, [detailedInventory, products, ratioProductUnfrozenMonths, ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

  // Mois cible d'import production: indépendant du figé ventes
  const prepImportTargetMonth = useMemo(() => {
    const firstOpenWithCsv = MONTHS_ORDER.find(m => !prepValidatedMonths[m] && !!prepImportsByMonth[m]);
    if (firstOpenWithCsv) return firstOpenWithCsv;
    const firstWithCsv = MONTHS_ORDER.find(m => !!prepImportsByMonth[m]);
    return firstWithCsv ?? MONTHS_ORDER[0];
  }, [prepImportsByMonth, prepValidatedMonths]);

  // Ensemble des noms disponibles dans le CSV du mois cible (pour le mapping et les alertes unmatched)
  const allAvailableImportNames = useMemo(
    () => extractAllNamesFromCsvs(
      detailedInventory[importTargetMonth]
        ? { [importTargetMonth]: detailedInventory[importTargetMonth] }
        : {}
    ),
    [detailedInventory, importTargetMonth]
  );

  const getRatioWorkMonthForSupplier = useCallback((supplierId: string) => {
    const supplierProducts = products.filter(
      p => String(p.supplierId || 'doquet') === supplierId,
    );
    const firstOpenWithCsv = MONTHS_ORDER.find(m => {
      if (!detailedInventory[m]) return false;
      if (supplierProducts.length === 0) {
        return !resolveRatioSupplierMonthFrozen(
          ratioValidatedMonths,
          ratioValidatedMonthsBySupplier,
          supplierId,
          m,
        );
      }
      return supplierProducts.some(p => !resolveRatioProductMonthFrozen(
        ratioValidatedMonths,
        ratioValidatedMonthsBySupplier,
        ratioProductUnfrozenMonths,
        supplierId,
        p.id,
        m,
      ));
    });
    if (firstOpenWithCsv) return firstOpenWithCsv;
    return MONTHS_ORDER.find(m => !!detailedInventory[m]) ?? MONTHS_ORDER[0];
  }, [detailedInventory, products, ratioProductUnfrozenMonths, ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

  const getAvailableImportNamesForSupplier = useCallback((supplierId: string) => {
    const month = getRatioWorkMonthForSupplier(supplierId);
    return extractAllNamesFromCsvs(detailedInventory[month] ? { [month]: detailedInventory[month] } : {});
  }, [detailedInventory, getRatioWorkMonthForSupplier]);

  // --- Actions sur les produits ---

  // Calcule les stats (ratio moyen, ventes mensuelles) pour un produit
  const getProductStats = useCallback((p: ProductWithHistory) => {
    let totalR = 0, countR = 0;
    const mR: Record<string, number> = {};
    const mS: Record<string, { value: number; isImported: boolean; isValidated: boolean }> = {};

    // RÈGLE PERF (workMonth) :
    // - Mois figés (validated) : on affiche uniquement le snapshot figé -> jamais de lecture CSV
    // - Mois de travail (importTargetMonth) : seul mois autorisé à lire/parsing CSV + matching/alertes
    // - Autres mois non figés : 0 (pas de parsing, pas de fallback salesHistory)
    const supplierId = String(p.supplierId || 'doquet');
    const productWorkMonth = getRatioWorkMonthForSupplier(supplierId);
    MONTHS_ORDER.forEach(m => {
      const isValidated = resolveRatioProductMonthFrozen(
        ratioValidatedMonths,
        ratioValidatedMonthsBySupplier,
        ratioProductUnfrozenMonths,
        supplierId,
        p.id,
        m,
      );
      const isWorkMonth = m === productWorkMonth;

      let importedVal: number | null = null;
      let val = 0;
      let r = 0;
      const snapshot = getRatioSnapshot(p, m);

      if (isValidated) {
        val = snapshot?.salesValue ?? p.salesHistory[m] ?? 0;
      } else if (isWorkMonth) {
        importedVal = getImportedValueForProduct(
          detailedInventory[m],
          p.searchName,
          p.importDivisor,
          undefined,
          undefined,
          { approximateFallback: false },
        );
        val = roundRatioImportedValue(importedVal) ?? 0;
      } else {
        val = 0;
      }

      const supplierConfig = supplierConfigs[supplierId];
      const denom = supplierConfig?.includeLimonadeForecast
        ? (covers[m] || 0) + (limonadeCoversRealized[m] || 0)
        : covers[m];
      const c = denom || 1;
      r = isValidated && snapshot ? Number(snapshot.ratio || 0) : val / c;

      mS[m] = { value: val, isImported: !isValidated && isWorkMonth && importedVal !== null, isValidated };
      mR[m] = r;

      if (val > 0) { totalR += r; countR++; }
    });

    return { avgRatio: countR > 0 ? totalR / countR : 0, mR, mS };
  }, [covers, limonadeCoversRealized, supplierConfigs, detailedInventory, getRatioWorkMonthForSupplier, ratioProductUnfrozenMonths, ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

  const isRatioSupplierMonthFrozen = useCallback((supplierId: string, month: string) => (
    resolveRatioSupplierMonthFrozen(
      ratioValidatedMonths,
      ratioValidatedMonthsBySupplier,
      supplierId,
      month,
    )
  ), [ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

  const isRatioProductMonthFrozen = useCallback((productId: string, supplierId: string, month: string) => (
    resolveRatioProductMonthFrozen(
      ratioValidatedMonths,
      ratioValidatedMonthsBySupplier,
      ratioProductUnfrozenMonths,
      supplierId,
      productId,
      month,
    )
  ), [ratioProductUnfrozenMonths, ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

  // Un produit créé depuis une trame démarre ouvert sur ses douze mois. Cela
  // permet de les paramétrer puis de les refiger un à un dans sa fiche, sans
  // ouvrir les produits déjà présents ni les autres fournisseurs.
  // Rapprochement automatique des produits avec l'import inventaire d'un mois.
  // Limité aux produits non figés pour ce mois ; `forceOpen` sert aux produits
  // tout juste créés, dont l'ouverture n'est pas encore reflétée dans l'état.
  const reconcileRatioMonth = useCallback((
    month: string,
    options: {
      csv?: string;
      onlyMissing?: boolean;
      productIds?: string[];
      supplierId?: string;
      forceOpen?: boolean;
    } = {},
  ) => {
    const csvByMonth = options.csv !== undefined
      ? { ...detailedInventory, [month]: options.csv }
      : detailedInventory;
    if (!csvByMonth[month]) return;
    const productIds = options.productIds ? new Set(options.productIds) : undefined;

    setProductsWithoutDeleted(prev => reconcileRatioProducts(prev, {
      month,
      csvByMonth,
      isProductOpen: (product) => options.forceOpen === true
        || !isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), month),
      onlyMissing: options.onlyMissing,
      productIds,
      supplierId: options.supplierId,
    }));
  }, [detailedInventory, isRatioProductMonthFrozen, setProductsWithoutDeleted]);

  // Un produit créé depuis une trame démarre ouvert sur ses douze mois ; il est
  // aussitôt rapproché de l'import du mois de travail de son fournisseur.
  const openNewRatioProducts = useCallback((supplierId: string, productIds: string[]) => {
    if (productIds.length === 0) return;
    setRatioProductUnfrozenMonths(prev => openNewRatioProductsForMonths(prev, productIds, MONTHS_ORDER));
    reconcileRatioMonth(getRatioWorkMonthForSupplier(supplierId), {
      productIds,
      onlyMissing: true,
      forceOpen: true,
    });
  }, [getRatioWorkMonthForSupplier, reconcileRatioMonth]);

  // Colonnes désignées par l'utilisateur quand les mots-clés échouent. L'import est ensuite
  // relu avec ce choix : le nouvel objet force les calculs dépendant de l'inventaire.
  const confirmInventoryColumns = useCallback((choices: InventoryColumnChoices) => {
    setActiveInventoryColumnChoices({ ...inventorySettings.columns, ...choices });
    setInventorySettings(prev => ({ ...prev, columns: { ...prev.columns, ...choices } }));
    setDetailedInventory(prev => ({ ...prev }));
  }, [inventorySettings.columns]);

  // Libellé ignoré pour TOUS les mois de ce site ; réactivable depuis la liste.
  const ignoreImportLabel = useCallback((label: string) => {
    const key = cleanImportName(label);
    if (!key) return;
    setInventorySettings(prev => (prev.ignoredLabels.some(item => item.key === key)
      ? prev
      : {
        ...prev,
        ignoredLabels: [...prev.ignoredLabels, { key, label: label.trim() }]
          .sort((a, b) => a.label.localeCompare(b.label, 'fr')),
      }));
  }, []);

  const reactivateImportLabel = useCallback((key: string) => {
    setInventorySettings(prev => ({
      ...prev,
      ignoredLabels: prev.ignoredLabels.filter(item => item.key !== key),
    }));
  }, []);

  // Ajoute un alias (liaison manuelle, « C'est celui-ci », « Autre »).
  const addRatioAlias = useCallback((productId: string, alias: string) => {
    const product = products.find(p => p.id === productId);
    const trimmedAlias = alias.trim();
    if (!product || !trimmedAlias) return;

    const supplierId = String(product.supplierId || 'doquet');
    const aliasKey = cleanImportName(trimmedAlias);
    const alreadyUsed = products.some(other => (
      other.id !== productId
      && String(other.supplierId || 'doquet') === supplierId
      && getAliasKeys(other.searchName).has(aliasKey)
    ));
    if (alreadyUsed) {
      showToast('Ce mapping existe déjà pour ce fournisseur.', 'info');
      return;
    }

    const month = getRatioWorkMonthForSupplier(supplierId);
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId ? confirmRatioAlias(p, month, trimmedAlias, detailedInventory) : p
    )));
  }, [detailedInventory, getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, showToast]);

  const removeRatioAlias = useCallback((productId: string, alias: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId
        ? clearRatioLink({ ...p, searchName: removeAlias(p.searchName, alias) }, month)
        : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted]);

  const markRatioProductNoMovement = useCallback((productId: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId ? markRatioNoMovement(p, month) : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted]);

  const setRatioProductDivisor = useCallback((productId: string, divisor: number) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId ? confirmRatioDivisor(p, month, divisor) : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted]);

  const snapshotRatioProduct = useCallback((
    product: ProductWithHistory,
    month: string,
    importNamesForMonthList: string[],
  ): ProductWithHistory => {
    const csvDataForMonth = detailedInventory[month];
    const importedValue = getImportedValueForProduct(
      csvDataForMonth,
      product.searchName,
      product.importDivisor,
      undefined,
      undefined,
      { approximateFallback: false },
    );
    const previousSnapshot = getRatioSnapshot(product, month);
    // Un CSV est chargé pour ce mois mais aucune correspondance fiable n'a
    // été trouvée (absence de ligne, ou correspondance ambiguë entre
    // plusieurs produits différents) : on ne doit pas reprendre un ancien
    // snapshot/salesHistory potentiellement faux, mais figer 0 (non lié).
    // Le repli sur l'historique ne vaut que quand ce mois n'a pas de CSV du
    // tout (toggle de figeage sans réimport).
    const salesValue = roundRatioImportedValue(importedValue)
      ?? (csvDataForMonth
        ? 0
        : (previousSnapshot?.salesValue ?? Number(product.salesHistory[month] || 0)));
    const supplierId = String(product.supplierId || 'doquet');
    const supplierConfig = supplierConfigs[supplierId];
    const denom = supplierConfig?.includeLimonadeForecast
      ? (covers[month] || 0) + (limonadeCoversRealized[month] || 0)
      : covers[month];
    const monthCovers = denom || 1;
    const ratio = salesValue / monthCovers;
    const searchName = String(product.searchName || '');
    const mappingId = normalizeRatioMappingId(searchName);
    const aliasKeys = getAliasKeys(searchName);
    const isLinked = (
      mappingId.length > 0
      && salesValue > 0
      && importNamesForMonthList.some((name) => aliasKeys.has(cleanImportName(name)))
    ) || getRatioImportLink(product, month)?.status === 'noMovement';
    const previousSnapshots = (product as ProductWithRatioSnapshots).ratioSnapshots || {};

    return {
      ...product,
      salesHistory: { ...product.salesHistory, [month]: salesValue },
      ratioSnapshots: {
        ...previousSnapshots,
        [month]: {
          salesValue,
          ratio,
          productName: product.name,
          searchName,
          mappingId: mappingId || undefined,
          isLinked,
        },
      },
    } as ProductWithRatioSnapshots;
  }, [covers, limonadeCoversRealized, supplierConfigs, detailedInventory]);

  // Le bouton général agit uniquement sur le fournisseur affiché.
  const toggleValidateMonth = (m: string, supplierId: string = ratioTab) => {
    const next = !isRatioSupplierMonthFrozen(supplierId, m);
    const supplierProductIds = products
      .filter(p => String(p.supplierId || 'doquet') === supplierId)
      .map(p => p.id);

    if (next) {
      const importNamesForMonth = extractAllNamesFromCsvs(
        detailedInventory[m] ? { [m]: detailedInventory[m] } : {}
      );
      const importNamesForMonthList = Array.from(importNamesForMonth);
      setProducts(prev => prev.map(p => (
        String(p.supplierId || 'doquet') === supplierId
          ? snapshotRatioProduct(p, m, importNamesForMonthList)
          : p
      )));
    }

    setRatioValidatedMonthsBySupplier(prev => setRatioSupplierMonthFreeze(prev, supplierId, m, next));
    setRatioProductUnfrozenMonths(prev => clearRatioProductMonthOverrides(prev, supplierProductIds, m));
  };

  // Sur un mois fournisseur figé, ce bouton ne rouvre ou ne refige que le produit.
  const toggleProductValidateMonth = (productId: string, m: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const supplierId = String(product.supplierId || 'doquet');
    if (!isRatioSupplierMonthFrozen(supplierId, m)) return;

    const currentlyFrozen = isRatioProductMonthFrozen(productId, supplierId, m);
    if (currentlyFrozen) {
      setRatioProductUnfrozenMonths(prev => setRatioProductMonthUnfrozen(prev, productId, m, true));
      return;
    }

    const importNamesForMonth = extractAllNamesFromCsvs(
      detailedInventory[m] ? { [m]: detailedInventory[m] } : {}
    );
    setProducts(prev => prev.map(p => (
      p.id === productId ? snapshotRatioProduct(p, m, Array.from(importNamesForMonth)) : p
    )));
    setRatioProductUnfrozenMonths(prev => setRatioProductMonthUnfrozen(prev, productId, m, false));
  };

  // Valide / dévalide un mois production (fige les valeurs importées dans ratioHistory des prepItems)
  const togglePrepValidateMonth = (m: string) => {
    const next = !prepValidatedMonths[m];
    if (next) {
      setPrepItems(prev => prev.map(item => {
        let importedVal = 0;
        const mappingNames = String(item.searchName || '')
          .split(' || ')
          .map(name => name.trim())
          .filter(Boolean);

        mappingNames.forEach(mappingName => {
          importedVal += Number(getImportedValueForProduct(prepImportsByMonth[m], mappingName, item.importDivisor, ['Nombre']) || 0);
        });

        const monthCovers = Number(covers[m] || 0);
        const ratio = monthCovers > 0 ? importedVal / monthCovers : 0;
        const previousSnapshots = (item as PrepItemWithSnapshots).ratioSnapshots || {};

        return {
          ...item,
          ratioHistory: { ...item.ratioHistory, [m]: ratio },
          ratioSnapshots: {
            ...previousSnapshots,
            [m]: {
              value: importedVal,
              ratio,
              itemName: item.name,
              searchName: item.searchName,
              mappings: mappingNames,
              isLinked: mappingNames.length > 0 && importedVal > 0,
            },
          },
        };
      }));
    }
    setPrepValidatedMonths(prev => ({ ...prev, [m]: next }));
  };

  const {
    updateProductValue,
    performReset,
    addNewProduct,
    deleteSelectedProducts: deleteSelectedProductsBase,
    toggleProductSelection,
    reorderProducts,
    sortProductsAlphabetically,
    handleNameChange,
    updateSearchName,
    updateImportDivisor,
  } = useProductActions({
    products: mergedProducts,
    view,
    ratioTab,
    selectedProductIds,
    setProducts: setProductsWithoutDeleted,
    setSelectedProductIds,
    setShowResetConfirm,
    showToast,
    updateOrderLineField,
    deleteOrderLineForProduct,
  });

  const deleteSelectedProducts = useCallback(() => {
    const idsToDelete = Array.from(selectedProductIds);
    if (idsToDelete.length > 0) {
      setDeletedRatioProductIds(prev => Array.from(new Set([...prev, ...idsToDelete])));
    }
    deleteSelectedProductsBase();
  }, [deleteSelectedProductsBase, selectedProductIds]);


  return {
    // Navigation
    view, setView,
    calculationMode, setCalculationMode,
    ratioTab, setRatioTab,

    // Modales / UI
    showResetConfirm, setShowResetConfirm,
    activeCalendarSupplier, setActiveCalendarSupplier,
    calendarAnchorRectBySupplier, setCalendarAnchorRectBySupplier,
    activeMappingId, setActiveMappingId,
    selectedProductIds, setSelectedProductIds,

    // Données persistées
    deliveryDateBySupplier, setDeliveryDateBySupplier,
    nextDeliveryDateBySupplier, setNextDeliveryDateBySupplier,
    covers, setCovers,
    limonadeCoversRealized, setLimonadeCoversRealized,
    dailyCovers, setDailyCovers,
    limonadeCovers, setLimonadeCovers,
    orderLineStates,
    detailedInventory, setDetailedInventory,
    inventoryPeriod, setInventoryPeriod,
    salesHtByMonth, setSalesHtByMonth,
    costMatterByMonth, setCostMatterByMonth,
    validatedMonths,
    ratioValidatedMonths,
    ratioValidatedMonthsBySupplier,
    ratioProductUnfrozenMonths,
    prepValidatedMonths,
    importTargetMonth,
    prepImportTargetMonth,
    supplierConfigs, setSupplierConfigs,
    products: mergedProducts, setProducts: setProductsWithoutDeleted,
    prepItems, setPrepItems,
    prepImportsByMonth, setPrepImportsByMonth,
    prepImportPeriod, setPrepImportPeriod,
    prepSheetStocks, setPrepSheetStocks,
    prepBatches, setPrepBatches,
    prepForecasts, setPrepForecasts,
    orderTemplateRows, setOrderTemplateRows,
    orderTemplatesBySupplier, setOrderTemplatesBySupplier,

    // Valeurs calculées
    totalForecast,
    allAvailableImportNames,

    // Actions
    getProductStats,
    getRatioWorkMonthForSupplier,
    getAvailableImportNamesForSupplier,
    isRatioSupplierMonthFrozen,
    isRatioProductMonthFrozen,
    toggleValidateMonth,
    toggleProductValidateMonth,
    openNewRatioProducts,
    reconcileRatioMonth,
    addRatioAlias,
    inventorySettings,
    confirmInventoryColumns,
    ignoreImportLabel,
    reactivateImportLabel,
    removeRatioAlias,
    markRatioProductNoMovement,
    setRatioProductDivisor,
    togglePrepValidateMonth,
    updateProductValue,
    updateOrderLineField,
    syncStatus,
    supabaseLoaded,
    updateSearchName,
    updateImportDivisor,
    performReset,
    addNewProduct,
    deleteSelectedProducts,
    toggleProductSelection,
    reorderProducts,
    sortProductsAlphabetically,
    handleNameChange,
  };
};


export type AppState = ReturnType<typeof useAppState>;
