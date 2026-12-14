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

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useToast } from '../components/Toast';
import { getPendingAppStateEntries } from '../utils/reliableSaveQueue';
import { getDeletedRatioProductIdsFromPending } from './ratioProductPersistenceModel';
import {
  MONTHLY_COVERS as INITIAL_COVERS,
  ProductWithHistory,
  DAILY_COVERS_INITIAL,
} from '../data';
import { SupplierConfig, PrepBatch, PrepItem, PrepImportsByMonth, ImportPeriodByMonth, PrepForecastsByDate, PrepSheetStocks, OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import { MONTHS_ORDER, View, SupplierId } from '../constants';
import { DailyCoversState, LimonadeCoversState } from '../utils/dateHelpers';
import { getImportedValueForProduct, extractAllNamesFromCsvs, extractPeriodFromCsv, hasAliasInImport } from '../utils/csvHelpers';
import { resolveCurrentRatioMonth } from '../utils/currentRatioMonth';
import { cleanImportName, getAliasKeys, removeAlias } from '../utils/ratioImportNames';
import {
  setActiveInventoryColumnChoices,
  type InventoryColumnChoices,
} from '../utils/inventoryColumns';
import { EMPTY_INVENTORY_SETTINGS, type InventorySettings } from './inventorySettingsModel';
import { isRatioLinkReady } from '../utils/ratioReadiness';
import { moveAliasBetweenProducts, restoreProductsFromUndo } from '../utils/ratioReviewGestures';
import {
  confirmRatioAlias,
  confirmRatioDivisor,
  getRatioImportLink,
  markRatioNoMovement,
  reconcileRatioProducts,
  reopenRatioLink,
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
  isRatioProductMonthProtected,
  isRatioProductMonthReady,
  setRatioSnapshotReady,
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
  // Écrit par le modèle « Prêt » : la valeur du mois est enregistrée pour ce produit.
  ready?: boolean;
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
  // Reconstruite au démarrage depuis la file de sauvegarde : un produit supprimé dont le marqueur
  // n'est pas encore confirmé par Supabase ne réapparaît pas après un rechargement.
  const [deletedRatioProductIds, setDeletedRatioProductIds] =
    useState<string[]>(() => getDeletedRatioProductIdsFromPending(getPendingAppStateEntries()));

  const deletedRatioProductIdSet = useMemo(
    () => new Set(deletedRatioProductIds),
    [deletedRatioProductIds]
  );

  const visibleProducts = useMemo(
    () => products.filter(p => !deletedRatioProductIdSet.has(p.id)),
    [products, deletedRatioProductIdSet]
  );

  // Setter STABLE (identité constante) : la liste des produits supprimés est lue par une référence.
  // Avant, chaque suppression recréait ce setter, donc le registre de setters du cloud, donc
  // l'effet de chargement initial : un rechargement complet depuis le cloud repartait à chaque
  // suppression et pouvait écraser l'écran avec un état antérieur.
  const deletedRatioProductIdSetRef = useRef(deletedRatioProductIdSet);
  deletedRatioProductIdSetRef.current = deletedRatioProductIdSet;
  const setProductsWithoutDeleted = useCallback((updater: ProductWithHistory[] | ((prev: ProductWithHistory[]) => ProductWithHistory[])) => {
    setProducts(prev => {
      const next = typeof updater === 'function'
        ? (updater as (prev: ProductWithHistory[]) => ProductWithHistory[])(prev)
        : updater;

      const deleted = deletedRatioProductIdSetRef.current;
      if (!deleted.size) return next;
      return next.filter(p => !deleted.has(p.id));
    });
  }, []);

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

    // Mois protégés (ancien figé ou produit « Prêt ») : valeur enregistrée, jamais de lecture CSV.
    // Autres mois : le produit lit le CSV de son propre mois (index mis en cache, voir csvHelpers).
    // Un mois sans CSV vaut 0. Pas de repli sur salesHistory.
    const supplierId = String(p.supplierId || 'doquet');
    MONTHS_ORDER.forEach(m => {
      // Protégé = ancien figé OU produit « Prêt » pour ce mois.
      const isValidated = isRatioProductMonthProtected(
        ratioValidatedMonths,
        ratioValidatedMonthsBySupplier,
        ratioProductUnfrozenMonths,
        supplierId,
        p as ProductWithRatioSnapshots & { id: string },
        m,
      );

      let importedVal: number | null = null;
      let val = 0;
      let r = 0;
      const snapshot = getRatioSnapshot(p, m);

      if (isValidated) {
        val = snapshot?.salesValue ?? p.salesHistory[m] ?? 0;
      } else if (detailedInventory[m]) {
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
      r = isValidated && snapshot && !snapshot.ready ? Number(snapshot.ratio || 0) : val / c;

      mS[m] = { value: val, isImported: !isValidated && importedVal !== null, isValidated };
      mR[m] = r;

      if (val > 0) { totalR += r; countR++; }
    });

    return { avgRatio: countR > 0 ? totalR / countR : 0, mR, mS };
  }, [covers, limonadeCoversRealized, supplierConfigs, detailedInventory, ratioProductUnfrozenMonths, ratioValidatedMonths, ratioValidatedMonthsBySupplier]);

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

  const snapshotRatioProduct = useCallback((
    product: ProductWithHistory,
    month: string,
    importNamesForMonthList: string[],
    csvOverride?: string,
  ): ProductWithHistory => {
    const csvDataForMonth = csvOverride ?? detailedInventory[month];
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

  // « Prêt » : au passage d'un produit en Prêt pour un mois (liaison validée, pas vendu, diviseur
  // validé), sa valeur du mois est enregistrée et marquée ready. Si sa liaison n'est plus
  // validée, le marqueur est retiré : le snapshot est ignoré et le produit relit le CSV en direct.
  // La valeur est recalculée au prochain passage en Prêt. Rien n'est supprimé.
  const settleRatioProductMonth = useCallback((
    product: ProductWithHistory,
    month: string,
    csv?: string,
    importNames?: string[],
  ): ProductWithHistory => {
    const csvForMonth = csv ?? detailedInventory[month];
    if (!csvForMonth) return product;
    if (!isRatioLinkReady(product, month)) {
      return setRatioSnapshotReady(product, month, false);
    }
    const names = importNames ?? Array.from(extractAllNamesFromCsvs({ [month]: csvForMonth }));
    return setRatioSnapshotReady(snapshotRatioProduct(product, month, names, csvForMonth), month, true);
  }, [detailedInventory, snapshotRatioProduct]);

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
      // Réimport confirmé (« Remplacer les ventes ? » = Oui) : les produits Prêt du mois sont recalculés.
      replace?: boolean;
    } = {},
  ) => {
    const csvByMonth = options.csv !== undefined
      ? { ...detailedInventory, [month]: options.csv }
      : detailedInventory;
    if (!csvByMonth[month]) return;
    const productIds = options.productIds ? new Set(options.productIds) : undefined;

    setProductsWithoutDeleted(prev => {
      const next = reconcileRatioProducts(prev, {
        month,
        csvByMonth,
        isProductOpen: (product) => options.forceOpen === true
          || !isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), month),
        onlyMissing: options.onlyMissing,
        productIds,
        supplierId: options.supplierId,
      });
      if (next === prev && !options.replace) return prev;

      // Passage en Prêt : seuls les produits dont la liaison vient d'être validée sont enregistrés.
      // Un produit déjà Prêt (ou jamais enregistré) n'est pas touché ; un produit dont la
      // liaison n'est plus validée perd son marqueur Prêt.
      const before = new Map(prev.map(product => [product.id, product]));
      let importNames: string[] | undefined;
      return next.map(product => {
        const old = before.get(product.id);
        if (!old || (old === product && !options.replace)) return product;
        if (
          options.replace
          && !isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), month)
          && isRatioLinkReady(old, month)
        ) {
          // Produit Prêt avant le réimport : recalculé avec le nouveau fichier. Un produit « pas
          // vendu » absent du fichier reste Prêt (normal pour lui) ; un produit lié dont le libellé
          // a disparu repasse À vérifier plutôt que de tomber à 0 sans le dire.
          const oldStatus = getRatioImportLink(old, month)?.status;
          const vanished = (oldStatus === 'ok' || oldStatus === 'auto')
            && !hasAliasInImport(csvByMonth[month], product.searchName);
          importNames ??= Array.from(extractAllNamesFromCsvs({ [month]: csvByMonth[month] }));
          return settleRatioProductMonth(
            vanished ? reopenRatioLink(product, month) : product,
            month,
            csvByMonth[month],
            importNames,
          );
        }
        const wasReady = isRatioLinkReady(old, month);
        const isReady = isRatioLinkReady(product, month);
        if (isReady && !wasReady) {
          importNames ??= Array.from(extractAllNamesFromCsvs({ [month]: csvByMonth[month] }));
          return settleRatioProductMonth(product, month, csvByMonth[month], importNames);
        }
        if (!isReady && wasReady) return settleRatioProductMonth(product, month, csvByMonth[month]);
        return product;
      });
    });
  }, [detailedInventory, isRatioProductMonthFrozen, setProductsWithoutDeleted, settleRatioProductMonth]);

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
    // Changer la colonne lue change les ventes : les produits Prêt sont recalculés avec la
    // nouvelle colonne (leur liaison, elle, ne change pas).
    setProductsWithoutDeleted(prev => prev.map(product => {
      const sealedMonths = Object.keys((product as ProductWithRatioSnapshots).ratioSnapshots ?? {})
        .filter(month => isRatioProductMonthReady(product as ProductWithRatioSnapshots, month));
      return sealedMonths.reduce<ProductWithHistory>(
        (current, month) => settleRatioProductMonth(current, month),
        product,
      );
    }));
  }, [inventorySettings.columns, setProductsWithoutDeleted, settleRatioProductMonth]);

  // Import d'inventaire réussi (après la confirmation de réimport s'il y en a une) : la date d'import
  // est enregistrée (UTC) puis les produits sont rapprochés. `replaced` = le mois avait déjà un
  // inventaire et l'utilisateur a répondu Oui : les produits Prêt sont recalculés.
  const registerInventoryImport = useCallback((month: string, csv: string, replaced = false) => {
    setInventorySettings(prev => ({
      ...prev,
      importedAt: { ...prev.importedAt, [month]: new Date().toISOString() },
    }));
    reconcileRatioMonth(month, { csv, replace: replaced });
  }, [reconcileRatioMonth]);

  // Nombre de produits déjà enregistrés pour un mois (question « Remplacer les ventes ? »).
  const getRatioMonthProtection = useCallback((month: string) => {
    let ready = 0;
    let frozen = 0;
    products.forEach(product => {
      if (isRatioProductMonthFrozen(product.id, String(product.supplierId || 'doquet'), month)) frozen++;
      else if (isRatioLinkReady(product, month)) ready++;
    });
    return { ready, frozen };
  }, [isRatioProductMonthFrozen, products]);

  // Mois en cours des commandes : mois du dernier import (date d'import, sinon fin de période du
  // fichier). Aucune déduction sans date : undefined, et l'utilisateur choisit.
  const currentRatioMonth = useMemo(() => resolveCurrentRatioMonth({
    months: MONTHS_ORDER,
    hasInventory: month => !!detailedInventory[month],
    importedAt: inventorySettings.importedAt,
    periodTo: Object.fromEntries((Object.entries(inventoryPeriod) as [string, { to?: string } | undefined][]).map(([month, period]) => [month, period?.to])),
  }), [detailedInventory, inventoryPeriod, inventorySettings.importedAt]);

  // Ajoute un alias (liaison manuelle, « C'est celui-ci », « Autre »).
  // `monthOverride` : mois choisi sur la page ; sans lui, mois de travail du fournisseur.
  const addRatioAlias = useCallback((productId: string, alias: string, monthOverride?: string) => {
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

    const month = monthOverride ?? getRatioWorkMonthForSupplier(supplierId);
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId
        ? settleRatioProductMonth(confirmRatioAlias(p, month, trimmedAlias, detailedInventory), month)
        : p
    )));
  }, [detailedInventory, getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, settleRatioProductMonth, showToast]);

  // Retirer un nom repasse le produit « À vérifier » sans geste préalable ; le nom retiré reste proposé
  // en premier choix (conservé dans le statut du mois).
  const removeRatioAlias = useCallback((productId: string, alias: string, monthOverride?: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = monthOverride ?? getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId
        ? settleRatioProductMonth(reopenRatioLink({ ...p, searchName: removeAlias(p.searchName, alias) }, month, alias), month)
        : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, settleRatioProductMonth]);

  // Déplace un nom du fichier d'un produit vers un autre du même fournisseur, en une seule mise à jour :
  // l'ancien détenteur repasse « À vérifier » (le nom reste proposé en premier choix), le nouveau relie le nom.
  const moveRatioAlias = useCallback((fromProductId: string, toProductId: string, alias: string, monthOverride?: string) => {
    const from = products.find(p => p.id === fromProductId);
    const to = products.find(p => p.id === toProductId);
    const trimmedAlias = alias.trim();
    if (!from || !to || !trimmedAlias || fromProductId === toProductId) return;
    if (String(from.supplierId || 'doquet') !== String(to.supplierId || 'doquet')) return;
    const month = monthOverride ?? getRatioWorkMonthForSupplier(String(to.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => moveAliasBetweenProducts<ProductWithHistory>(
      prev,
      fromProductId,
      toProductId,
      p => settleRatioProductMonth(reopenRatioLink({ ...p, searchName: removeAlias(p.searchName, trimmedAlias) }, month, trimmedAlias), month),
      p => settleRatioProductMonth(confirmRatioAlias(p, month, trimmedAlias, detailedInventory), month),
    ));
  }, [detailedInventory, getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, settleRatioProductMonth]);

  const markRatioProductNoMovement = useCallback((productId: string, monthOverride?: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = monthOverride ?? getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId ? settleRatioProductMonth(markRatioNoMovement(p, month), month) : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, settleRatioProductMonth]);

  // Copies ENREGISTRÉES des produits (sans la fusion avec les lignes de commande : stock, livraison, cible, conditionnement).
  // « Annuler » doit remettre exactement ces copies : restaurer la copie fusionnée écrirait ces champs dans la fiche produit.
  const rawProductsRef = useRef(visibleProducts);
  rawProductsRef.current = visibleProducts;
  const captureRatioProducts = useCallback((productIds: string[]): ProductWithHistory[] => (
    productIds
      .map(id => rawProductsRef.current.find(product => product.id === id))
      .filter((product): product is ProductWithHistory => !!product)
  ), []);

  // « Annuler » : remet la copie complète du produit d'avant le geste (écran et sauvegarde repartent de cet état).
  const restoreRatioProducts = useCallback((snapshots: ProductWithHistory[]) => {
    setProductsWithoutDeleted(prev => restoreProductsFromUndo(prev, snapshots));
  }, [setProductsWithoutDeleted]);

  const setRatioProductDivisor = useCallback((productId: string, divisor: number, monthOverride?: string) => {
    const product = products.find(p => p.id === productId);
    if (!product) return;
    const month = monthOverride ?? getRatioWorkMonthForSupplier(String(product.supplierId || 'doquet'));
    setProductsWithoutDeleted(prev => prev.map(p => (
      p.id === productId ? settleRatioProductMonth(confirmRatioDivisor(p, month, divisor), month) : p
    )));
  }, [getRatioWorkMonthForSupplier, products, setProductsWithoutDeleted, settleRatioProductMonth]);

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

    // Défiger rouvre aussi les produits Prêt du mois : un seul état, jamais « défigé mais protégé ».
    if (!next) {
      const supplierIds = new Set(supplierProductIds);
      setProducts(prev => prev.map(p => (
        supplierIds.has(p.id) ? setRatioSnapshotReady(p as ProductWithRatioSnapshots, m, false) : p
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
      setProducts(prev => prev.map(p => (
        p.id === productId ? setRatioSnapshotReady(p as ProductWithRatioSnapshots, m, false) : p
      )));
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
    sortProductsAlphabetically,
    handleNameChange,
    updateSearchName,
    updateImportDivisor,
  } = useProductActions({
    products: mergedProducts,
    view,
    ratioTab,
    setProducts: setProductsWithoutDeleted,
    setShowResetConfirm,
    showToast,
    updateOrderLineField,
  });

  // Suppression d'un produit (définitive). La page n'appelle ceci que pour un produit hors trame,
  // après une confirmation explicite : un produit de la trame se supprime par la trame.
  const deleteRatioProduct = useCallback((productId: string) => {
    setDeletedRatioProductIds(prev => Array.from(new Set([...prev, productId])));
    deleteOrderLineForProduct(productId);
    setProductsWithoutDeleted(prev => prev.filter(p => p.id !== productId));
    showToast('Produit supprimé ✓', 'success');
  }, [deleteOrderLineForProduct, setProductsWithoutDeleted, showToast]);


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
    currentRatioMonth,
    registerInventoryImport,
    getRatioMonthProtection,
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
    removeRatioAlias,
    moveRatioAlias,
    markRatioProductNoMovement,
    setRatioProductDivisor,
    restoreRatioProducts,
    captureRatioProducts,
    togglePrepValidateMonth,
    updateProductValue,
    updateOrderLineField,
    syncStatus,
    supabaseLoaded,
    updateSearchName,
    updateImportDivisor,
    performReset,
    addNewProduct,
    deleteRatioProduct,
    sortProductsAlphabetically,
    handleNameChange,
  };
};


export type AppState = ReturnType<typeof useAppState>;
