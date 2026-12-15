// =============================================================
// pages/OrderTemplatePage.tsx
// Import d'un PDF de trame de commande (bon de préparation, bon de commande)
// de n'importe quel fournisseur : article, unité de stockage et unité de
// conditionnement de chaque produit.
//
// Flux déterministe, sans IA ni API externe :
//  1. texte natif pdf.js, orientation de la page, grille tracée dans le PDF ou
//     colonnes détectées par les espaces ;
//  2. PDF scanné (moins de 20 caractères de texte natif) : mots lus par OCR
//     Tesseract, mêmes colonnes, confirmation toujours obligatoire ;
//  3. rôle de chaque colonne proposé, confirmé par l'utilisateur quand il
//     est ambigu, puis mémorisé par fournisseur ;
//  4. valeurs recopiées telles quelles ; les lignes douteuses sont surlignées.
// =============================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { SupplierId, View } from '../constants';
import AppNavTile from '../components/AppNavTile';
import { useToast } from '../components/Toast';
import { useAuth } from '../auth/AuthProvider';
import { canAccessRatiosPage } from '../lib/permissions';
import { OrderLineField, OrderTemplateRow, OrderTemplatesBySupplier, SupplierConfig } from '../types';
import { ProductWithHistory } from '../data';
import type { TableLayout } from '../utils/pdfTableLayout';
import {
  NATIVE_TEXT_MIN_CHARS,
  buildPageLayouts,
  readNativePages,
  readScannedPages,
} from '../utils/orderTemplatePdfSource';
import {
  COLUMN_ROLES,
  COLUMN_ROLE_LABELS,
  buildStoredMapping,
  getNonEmptyColumnIndexes,
  getPreviewRows,
  loadStoredColumnMapping,
  saveStoredColumnMapping,
  suggestColumnRoles,
  type ColumnRole,
  type ColumnRoleSuggestion,
} from '../utils/orderTemplateColumnRoles';
import { extractTemplateRows } from '../utils/orderTemplateRowExtraction';
import { createRasterScanSession, type RasterProgress, type RasterSession } from '../utils/orderTemplateRasterScan';
import { validateImportFile } from '../utils/importFileValidation';
import {
  IMPORT_PROCESSING_TIMEOUTS,
  throwIfImportAborted,
  toSafeImportErrorMessage,
  withImportTimeout,
} from '../utils/importProcessing';
import { stableStringify } from '../hooks/appStateSyncModel';
import { declareReadOnlyAppStateValue } from '../utils/appStateWriteGuard';
import {
  resolveTemplateRowsForSupplier,
  shouldMigrateLegacyTemplate,
  getLinkedTemplateProductUpdates,
  getOrderTemplateSupplierOptions,
  buildTemplateRowsFromProducts,
  insertRestoredTemplateRows,
  keepRemovedProductsInTemplate,
  linkTemplateRowsToExistingProducts,
  mergeTemplateProductChanges,
  synchronizeOrderTemplateProducts,
  type OrderTemplateSyncResult,
} from '../utils/orderTemplateCatalog';
import {
  analyzeTemplateChanges,
  type HistoryTransfer,
  type TemplateChangeAnalysis,
} from '../utils/templateHistoryTransfer';
import TemplateSavePlanDialog from '../components/TemplateSavePlanDialog';
import TemplateChoiceDialog from '../components/TemplateChoiceDialog';
import AutoGrowTextarea from '../components/orderTemplate/AutoGrowTextarea';
import { matchesSearch } from '../utils/orderTemplateSearch';
import { resolveImportTarget, collectStoredRoleSets } from '../utils/orderTemplateImportTarget';
import { recognizeTemplateSupplier, type SupplierScore } from '../utils/orderTemplateSupplierRecognition';
import type { ImportedTemplateLine } from '../utils/orderTemplateProductMatching';
import { getTemplateSupplierStatus, sortTemplateSupplierStatuses, type TemplateSupplierState } from '../utils/orderTemplateSupplierStatus';

GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

interface OrderTemplatePageProps {
  setView: (v: View) => void;
  orderTemplateRows: OrderTemplateRow[];
  setOrderTemplateRows: React.Dispatch<React.SetStateAction<OrderTemplateRow[]>>;
  orderTemplatesBySupplier: OrderTemplatesBySupplier;
  setOrderTemplatesBySupplier: React.Dispatch<React.SetStateAction<OrderTemplatesBySupplier>>;
  products: ProductWithHistory[];
  setProducts: React.Dispatch<React.SetStateAction<ProductWithHistory[]>>;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
  supplierConfigs: Record<string, SupplierConfig>;
  openNewRatioProducts: (supplierId: string, productIds: string[]) => void;
  supabaseLoaded: boolean;
}

type ProcessingStep = 'idle' | 'reading' | 'ocr' | 'confirming' | 'done' | 'error';

type ImportMode = 'grille' | 'colonnes' | 'scan';

interface ImportQualityReport {
  mode: ImportMode;
  rowCount: number;
  flaggedRowCount: number;
  // Pages dont une colonne à rôle n'a pas été reconnue : lignes à vérifier.
  unmatchedPages: number[];
  needsReview: boolean;
}

const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  grille: 'grille du tableau détectée',
  colonnes: 'colonnes détectées par les espaces',
  scan: 'PDF scanné (lecture visuelle)',
};

// Lecture d'un PDF en attente de confirmation des colonnes, ou déjà importée.
interface PendingImport {
  layouts: TableLayout[];
  mode: ImportMode;
  scanned: boolean;
  // Page 1 seulement lue (lecture cellule par cellule) : les pages suivantes
  // seront lues après la confirmation des colonnes.
  raster: boolean;
  suggestion: ColumnRoleSuggestion;
  roles: ColumnRole[];
  headerTexts: string[];
  // Tous les rôles sont sûrs (suggestion non ambiguë ou choix mémorisé).
  allSure: boolean;
  imported: boolean;
  editing: boolean;
  visibleColumns: number[];
  previewRows: string[][];
}

// PDF lu, colonnes arrêtées, fournisseur pas encore décidé : l'import attend sa confirmation.
interface ImportTargetPrompt {
  pending: PendingImport;
  roles: ColumnRole[];
  unmatchedPages: number[];
  lines: ImportedTemplateLine[];
  // Fournisseurs écartés par « Ce n'est pas lui ».
  rejected: string[];
  // recognized : fournisseur reconnu, à confirmer ; ask : reconnaissance incertaine, on demande.
  mode: 'recognized' | 'ask';
  supplierId?: string;
  ranking: SupplierScore[];
  alert?: { chosenSupplierId: string; recognizedSupplierId: string };
  // « Ce n'est pas lui » a été cliqué : on demande le fournisseur sans dire qu'on ne le reconnaît pas.
  userRejected?: boolean;
  // Liste complète des fournisseurs, affichée seulement derrière « Choisir un autre fournisseur ».
  showAllSuppliers?: boolean;
}

const TEMPLATE_STATE_LABELS: Record<TemplateSupplierState, string> = {
  toReimport: 'À réimporter',
  noTemplate: 'Pas de trame',
  upToDate: 'À jour',
};

const TEMPLATE_STATE_CLASSES: Record<TemplateSupplierState, string> = {
  toReimport: 'bg-[#F6C79B] text-[#7A3A0C]',
  noTemplate: 'bg-[#EFE2CC] text-[#6A5238]',
  upToDate: 'bg-[#DDEBCF] text-[#3F5A2D]',
};

const makeRowId = () => `row_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const TEMPLATE_AUTO_SAVE_DELAY_MS = 400;

// Affiche des lignes relues (trame du fournisseur) sans les écrire en base.
const declareTemplateRowsReadOnly = (rows: OrderTemplateRow[]): string => {
  const signature = stableStringify(rows);
  declareReadOnlyAppStateValue('orderTemplateRows', signature);
  return signature;
};

const OrderTemplatePage: React.FC<OrderTemplatePageProps> = ({
  setView,
  orderTemplateRows,
  setOrderTemplateRows,
  orderTemplatesBySupplier,
  setOrderTemplatesBySupplier,
  products,
  setProducts,
  updateOrderLineField,
  supplierConfigs,
  openNewRatioProducts,
  supabaseLoaded,
}) => {
  const { profile } = useAuth();
  const canImport = canAccessRatiosPage(profile);
  const { showToast } = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pdfAbortControllerRef = useRef<AbortController | null>(null);
  // Lecture cellule par cellule d'un PDF sans texte : la session et le document
  // restent ouverts entre la page 1 et la confirmation des colonnes.
  const rasterSessionRef = useRef<RasterSession | null>(null);
  const rasterControllerRef = useRef<AbortController | null>(null);
  const rasterTaskRef = useRef<{ destroy: () => Promise<unknown> } | null>(null);

  const [step, setStep] = useState<ProcessingStep>('idle');
  const [statusLabel, setStatusLabel] = useState('');
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [importQualityReport, setImportQualityReport] = useState<ImportQualityReport | null>(null);
  // Lignes importées à contrôler, surlignées dans le tableau. Non persisté.
  const [flaggedRowIds, setFlaggedRowIds] = useState<Set<string>>(() => new Set());
  const [flaggedRowReasons, setFlaggedRowReasons] = useState<Record<string, string[]>>({});
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  // Enregistrement en attente de confirmation (suppressions, reprises d'historique, doublons).
  const [savePlan, setSavePlan] = useState<{
    result: OrderTemplateSyncResult;
    analysis: TemplateChangeAnalysis;
  } | null>(null);
  const supplierOptions = useMemo(
    () => getOrderTemplateSupplierOptions(supplierConfigs),
    [supplierConfigs]
  );
  // Trame ouverte (écran « Trame d'un fournisseur »). Propre à cette page : elle ne dépend pas de
  // l'onglet fournisseur partagé avec Calcul vente ratio.
  const [openedSupplierId, setOpenedSupplierId] = useState<SupplierId | ''>('');
  const selectedSupplierId: SupplierId | '' = supplierOptions.some((config) => config.id === openedSupplierId) ? openedSupplierId : '';
  const [targetPrompt, setTargetPrompt] = useState<ImportTargetPrompt | null>(null);
  const [searchText, setSearchText] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const supplierStatuses = useMemo(() => sortTemplateSupplierStatuses(supplierOptions.map(config => (
    getTemplateSupplierStatus({ supplierId: config.id, products, templatesBySupplier: orderTemplatesBySupplier })
  ))), [orderTemplatesBySupplier, products, supplierOptions]);
  const supplierNameOf = (supplierId: string): string => supplierConfigs[supplierId]?.name || supplierId;

  const isProcessing = step === 'reading' || step === 'ocr';
  // Fournisseur auquel appartient le tableau de travail affiché. Tant qu'il ne
  // correspond pas au fournisseur sélectionné, rien n'est enregistré.
  const [hydratedSupplierId, setHydratedSupplierId] = useState<SupplierId | ''>('');

  const templateSupplierIds = useMemo(
    () => supplierOptions.map(config => config.id),
    [supplierOptions],
  );

  const currentSupplierHasProducts = !!selectedSupplierId
    && products.some(product => product.supplierId === selectedSupplierId);
  // Produits du catalogue absents de la trame affichée : ils restent dans Calcul vente ratio
  // tant que l'utilisateur ne choisit pas de les retirer ou de les remettre dans la trame.
  const catalogOnlyProducts = useMemo(() => {
    if (!selectedSupplierId) return [];
    return synchronizeOrderTemplateProducts({
      rows: orderTemplateRows,
      products,
      supplierId: selectedSupplierId,
      makeProductId: index => `preview-${index}`,
    }).removals;
  }, [orderTemplateRows, products, selectedSupplierId]);
  const catalogOnlyProductCount = catalogOnlyProducts.length;
  const [choicePrompt, setChoicePrompt] = useState<
    { kind: 'row'; rowId: string; productId: string; productName: string } | null
  >(null);

  const hasRowsToCreate = !!selectedSupplierId && orderTemplateRows.some(row => {
    if (!row.article.trim()) return false;
    return !row.productId || !products.some(product => (
      product.id === row.productId && product.supplierId === selectedSupplierId
    ));
  });

  const disposeRasterSession = useCallback(() => {
    rasterControllerRef.current?.abort();
    rasterControllerRef.current = null;
    const session = rasterSessionRef.current;
    rasterSessionRef.current = null;
    if (session) void session.dispose();
    const task = rasterTaskRef.current;
    rasterTaskRef.current = null;
    if (task) void task.destroy().catch(() => undefined);
  }, []);

  useEffect(() => () => {
    pdfAbortControllerRef.current?.abort();
    disposeRasterSession();
  }, [disposeRasterSession]);

  const reportRasterProgress = useCallback(({ page, pageCount, cell, cellCount }: RasterProgress) => {
    setStatusLabel(`Lecture de la page ${page}/${pageCount}, cellule ${cell}/${cellCount}`);
    setAnalysisProgress(Math.round(((page - 1 + cell / Math.max(1, cellCount)) / pageCount) * 100));
  }, []);

  // À l'ouverture de la page, le tableau de travail est rechargé depuis la trame
  // du fournisseur sélectionné : l'onglet fournisseur est partagé avec Calcul
  // vente ratio et peut avoir changé depuis le dernier affichage de cette page.
  // L'ancienne trame unique n'est migrée que si aucune trame n'existe encore.
  // On attend la fin du chargement cloud pour ne jamais sauver les valeurs
  // initiales à la place des données réelles.
  useEffect(() => {
    if (!supabaseLoaded || !selectedSupplierId || hydratedSupplierId === selectedSupplierId) return;

    if (orderTemplateRows.length > 0 && shouldMigrateLegacyTemplate(orderTemplatesBySupplier, templateSupplierIds)) {
      const linkedRows = linkTemplateRowsToExistingProducts(orderTemplateRows, products, selectedSupplierId);
      setOrderTemplateRows(linkedRows);
      setOrderTemplatesBySupplier(prev => ({ ...prev, [selectedSupplierId]: linkedRows }));
    } else {
      const resolvedRows = resolveTemplateRowsForSupplier(orderTemplatesBySupplier, products, selectedSupplierId);
      baselineSignatureRef.current = declareTemplateRowsReadOnly(resolvedRows);
      setOrderTemplateRows(resolvedRows);
    }
    userEditedTemplateRef.current = false;
    setHydratedSupplierId(selectedSupplierId);
  }, [hydratedSupplierId, orderTemplateRows, orderTemplatesBySupplier, products, selectedSupplierId, setOrderTemplateRows, setOrderTemplatesBySupplier, supabaseLoaded, templateSupplierIds]);

  // Quitter la page (ou l'onglet fournisseur) dans les 400 ms qui suivent un import
  // annulait la sauvegarde différée : à son retour, l'ancienne trame était rechargée
  // avec les produits censés disparaître. La trame en cours est donc écrite au
  // catalogue au démontage de la page.
  // Vrai dès que l'utilisateur vide la trame ou supprime une ligne : une trame vide n'est
  // alors enregistrée que parce qu'il l'a voulue (sinon, une page ouverte sur un fournisseur
  // sans produit n'écrirait pas « trame vide » à la place d'une trame jamais créée).
  const userEditedTemplateRef = useRef(false);
  // Signature des lignes au moment où elles ont été relues : tant que le tableau n'a pas changé de
  // contenu et que l'utilisateur n'a rien vidé ni supprimé, ouvrir la trame n'écrit rien en base.
  const baselineSignatureRef = useRef<string | null>(null);
  const isTemplateDirty = () => (
    userEditedTemplateRef.current
    || (baselineSignatureRef.current !== null && stableStringify(orderTemplateRowsRef.current) !== baselineSignatureRef.current)
  );
  const orderTemplateRowsRef = useRef(orderTemplateRows);
  orderTemplateRowsRef.current = orderTemplateRows;
  const latestDraftRef = useRef<{ supplierId: SupplierId | ''; rows: OrderTemplateRow[]; canSave: boolean }>({
    supplierId: '',
    rows: [],
    canSave: false,
  });
  latestDraftRef.current = {
    supplierId: selectedSupplierId,
    rows: orderTemplateRows,
    canSave: canImport && supabaseLoaded && Boolean(selectedSupplierId) && hydratedSupplierId === selectedSupplierId,
  };
  useEffect(() => () => {
    const { supplierId, rows, canSave } = latestDraftRef.current;
    if (!canSave || !supplierId) return;
    if (!userEditedTemplateRef.current && (baselineSignatureRef.current === null || stableStringify(rows) === baselineSignatureRef.current)) return;
    setOrderTemplatesBySupplier(prev => {
      if (prev[supplierId] === rows) return prev;
      if (rows.length === 0 && !Array.isArray(prev[supplierId]) && !userEditedTemplateRef.current) return prev;
      return { ...prev, [supplierId]: rows };
    });
  }, [setOrderTemplatesBySupplier]);

  // Les lignes déjà rattachées sont enregistrées automatiquement après une
  // courte pause de saisie. Le catalogue, le produit et le colisage utilisé
  // par la page Commandes évoluent ensemble, sans bouton de validation.
  useEffect(() => {
    if (!canImport || !supabaseLoaded || !selectedSupplierId || hydratedSupplierId !== selectedSupplierId) return;
    // Rien n'a changé depuis l'ouverture : aucune écriture (ni trame, ni produit, ni colisage).
    if (!userEditedTemplateRef.current && (baselineSignatureRef.current === null || stableStringify(orderTemplateRows) === baselineSignatureRef.current)) return;

    const timeoutId = window.setTimeout(() => {
      setOrderTemplatesBySupplier(prev => {
        const savedRows = prev[selectedSupplierId];
        if (savedRows === orderTemplateRows) return prev;
        if (orderTemplateRows.length === 0 && !Array.isArray(savedRows) && !userEditedTemplateRef.current) return prev;
        return { ...prev, [selectedSupplierId]: orderTemplateRows };
      });

      const updates = getLinkedTemplateProductUpdates({
        rows: orderTemplateRows,
        products,
        supplierId: selectedSupplierId,
      });
      if (updates.length === 0) return;

      const updatesById = new Map(updates.map(update => [update.id, update]));
      setProducts(prev => prev.map(product => {
        const update = updatesById.get(product.id);
        return update ? { ...product, ...update } : product;
      }));

      updates.forEach(update => {
        const previousProduct = products.find(product => product.id === update.id);
        if (previousProduct?.packaging !== update.packaging) {
          updateOrderLineField(update.id, 'packaging', update.packaging);
        }
      });
    }, TEMPLATE_AUTO_SAVE_DELAY_MS);

    return () => window.clearTimeout(timeoutId);
  }, [
    canImport,
    hydratedSupplierId,
    orderTemplateRows,
    products,
    selectedSupplierId,
    setOrderTemplatesBySupplier,
    setProducts,
    supabaseLoaded,
    updateOrderLineField,
  ]);

  // Ouvre la trame d'un fournisseur. Ouvrir n'écrit rien : la signature de départ est déclarée en lecture
  // seule, et seule une modification (ou un import) déclenche l'enregistrement automatique.
  const enterSupplier = useCallback((supplierId: SupplierId, importedRows?: OrderTemplateRow[]) => {
    userEditedTemplateRef.current = false;
    const resolvedRows = resolveTemplateRowsForSupplier(orderTemplatesBySupplier, products, supplierId);
    baselineSignatureRef.current = declareTemplateRowsReadOnly(resolvedRows);
    setOrderTemplateRows(importedRows ?? resolvedRows);
    setOpenedSupplierId(supplierId);
    setHydratedSupplierId(supplierId);
    setSearchText('');
  }, [orderTemplatesBySupplier, products, setOrderTemplateRows]);

  const openSupplierTemplate = useCallback((supplierId: SupplierId) => {
    setImportQualityReport(null);
    setFlaggedRowIds(new Set());
    setFlaggedRowReasons({});
    enterSupplier(supplierId);
  }, [enterSupplier]);

  const closeSupplierTemplate = useCallback(() => {
    if (selectedSupplierId && isTemplateDirty()) {
      const linkedCurrentRows = linkTemplateRowsToExistingProducts(orderTemplateRows, products, selectedSupplierId);
      setOrderTemplatesBySupplier(prev => ({ ...prev, [selectedSupplierId]: linkedCurrentRows }));
    }
    userEditedTemplateRef.current = false;
    baselineSignatureRef.current = null;
    setOpenedSupplierId('');
    setHydratedSupplierId('');
    setImportQualityReport(null);
    setFlaggedRowIds(new Set());
    setFlaggedRowReasons({});
  }, [orderTemplateRows, products, selectedSupplierId, setOrderTemplatesBySupplier]);

  // Applique l'enregistrement de la trame. Les reprises d'historique confirmées
  // sont appliquées avant la suppression de l'ancien produit.
  const commitTemplateSave = useCallback((plannedResult: OrderTemplateSyncResult, transfers: HistoryTransfer[], keptProductIds: string[] = []) => {
    if (!selectedSupplierId) return;
    // Produits gardés : ni supprimés, ni retirés de la trame (à leur place d'origine).
    const result = keepRemovedProductsInTemplate(plannedResult, keptProductIds, products, selectedSupplierId);

    const transferredCreatedIds = new Set(transfers.map(transfer => transfer.createdId));
    setProducts(prev => mergeTemplateProductChanges({
      products: prev,
      updates: result.updates,
      creations: result.creations,
      removals: result.removals,
      supplierId: selectedSupplierId,
      transfers,
    }));
    // Un produit qui reprend un historique garde l'état figé de son fournisseur :
    // l'ouvrir sur ses douze mois masquerait les snapshots repris.
    openNewRatioProducts(
      selectedSupplierId,
      result.productIdsToOpen.filter(id => !transferredCreatedIds.has(id)),
    );

    result.creations.forEach((p) => {
      updateOrderLineField(p.id, 'stock', 0);
      updateOrderLineField(p.id, 'upcomingDelivery', 0);
      updateOrderLineField(p.id, 'targetStock', 0);
      updateOrderLineField(p.id, 'packaging', p.packaging);
    });
    result.updates.forEach(update => {
      updateOrderLineField(update.id, 'packaging', update.packaging);
    });

    setOrderTemplateRows(result.linkedRows);
    setOrderTemplatesBySupplier(prev => ({ ...prev, [selectedSupplierId]: result.linkedRows }));
    const transferLabel = transfers.length > 0 ? `, ${transfers.length} historique(s) repris` : '';
    showToast(
      `✓ Trame enregistrée : ${result.creations.length} création(s), ${result.updates.length} mise(s) à jour, ${result.removals.length} suppression(s)${transferLabel}`,
      'success',
    );
  }, [openNewRatioProducts, products, selectedSupplierId, setOrderTemplateRows, setOrderTemplatesBySupplier, setProducts, showToast, updateOrderLineField]);

  const handleCreateProducts = useCallback(() => {
    if (!canImport) return;
    if (!selectedSupplierId) {
      showToast('Sélectionne un fournisseur avant de créer les produits.', 'warning');
      return;
    }

    const creationTimestamp = Date.now();
    const result = synchronizeOrderTemplateProducts({
      rows: orderTemplateRows,
      products,
      supplierId: selectedSupplierId,
      makeProductId: index => `custom-${creationTimestamp}-${index}`,
    });

    if (result.duplicateCount > 0) {
      const proceed = window.confirm(
        `${result.duplicateCount} doublon(s) détecté(s) dans la trame seront ignorés. Continuer l'enregistrement ?`
      );
      if (!proceed) return;
    }

    if (result.linkedRows.length === 0) {
      showToast('Aucune ligne exploitable à enregistrer.', 'warning');
      return;
    }

    const analysis = analyzeTemplateChanges({
      removals: result.removals,
      creations: result.creations,
      keptProducts: products.filter(product => (
        String(product.supplierId || '') === selectedSupplierId
        && !result.removals.some(removed => removed.id === product.id)
      )),
    });

    // Les suppressions et les doublons probables sont confirmés sur un même écran,
    // avant toute écriture. Sans suppression ni doublon, la trame s'enregistre directement.
    if (result.removals.length > 0 || analysis.duplicates.length > 0) {
      setSavePlan({ result, analysis });
      return;
    }

    commitTemplateSave(result, []);
  }, [canImport, commitTemplateSave, orderTemplateRows, products, selectedSupplierId, showToast]);

  // Importe les lignes d'une lecture avec les rôles de colonnes retenus.
  // Le fournisseur est toujours transmis explicitement : jamais lu dans l'onglet partagé.
  const importWithRoles = useCallback((
    pending: PendingImport,
    roles: ColumnRole[],
    supplierId: SupplierId | '',
    unmatchedPages: number[] = [],
  ): boolean => {
    const extracted = extractTemplateRows(pending.layouts, roles, pending.headerTexts);
    const importedRows: OrderTemplateRow[] = extracted.rows.map((row) => ({
      id: makeRowId(),
      sourceCode: row.code || undefined,
      article: row.article,
      storageUnit: row.storageUnit,
      packagingUnit: row.packagingUnit,
    }));

    const needsReview = extracted.flaggedCount > 0 || pending.scanned || unmatchedPages.length > 0;
    setImportQualityReport({
      mode: pending.mode,
      rowCount: importedRows.length,
      flaggedRowCount: extracted.flaggedCount,
      unmatchedPages,
      needsReview,
    });

    if (importedRows.length === 0) {
      // Le tableau existant n'est pas écrasé par un import qui n'a rien produit.
      showToast('Aucune ligne produit trouvée avec ces colonnes. Vérifie leur rôle ou saisis la trame manuellement.', 'warning');
      return false;
    }

    if (!supplierId) return false;
    enterSupplier(supplierId, importedRows);
    setFlaggedRowIds(new Set(
      extracted.rows.flatMap((row, index) => (row.reasons.length > 0 ? [importedRows[index].id] : [])),
    ));
    setFlaggedRowReasons(Object.fromEntries(
      extracted.rows.flatMap((row, index) => (row.reasons.length > 0 ? [[importedRows[index].id, row.reasons]] : [])),
    ));
    saveStoredColumnMapping(supplierId, buildStoredMapping(pending.headerTexts, roles));

    if (unmatchedPages.length > 0) {
      showToast(
        `⚠ ${importedRows.length} ligne(s) importée(s) : ${unmatchedPages.map((page) => `page ${page}`).join(', ')} — colonnes non reconnues, lignes à vérifier`,
        'warning',
      );
    } else if (needsReview) {
      showToast(
        extracted.flaggedCount > 0
          ? `⚠ ${importedRows.length} ligne(s) importée(s) : ${extracted.flaggedCount} surlignée(s) à contrôler`
          : `⚠ ${importedRows.length} ligne(s) importée(s) : lecture d’un PDF scanné à contrôler`,
        'warning',
      );
    } else {
      showToast(`✓ ${importedRows.length} ligne(s) importée(s)`, 'success');
    }
    return true;
  }, [enterSupplier, showToast]);

  // Lignes lues avec ces rôles, pour reconnaître le fournisseur.
  const readLines = useCallback((pending: PendingImport, roles: ColumnRole[]): ImportedTemplateLine[] => (
    extractTemplateRows(pending.layouts, roles, pending.headerTexts).rows.map(row => ({
      article: row.article,
      code: row.code || undefined,
      storageUnit: row.storageUnit,
      packagingUnit: row.packagingUnit,
    }))
  ), []);

  const recognitionInput = useCallback((lines: ImportedTemplateLine[], rejected: string[] = []) => ({
    lines,
    supplierIds: templateSupplierIds,
    products,
    templatesBySupplier: orderTemplatesBySupplier,
    rejectedSupplierIds: rejected,
  }), [orderTemplatesBySupplier, products, templateSupplierIds]);

  // Colonnes arrêtées : on reconnaît le fournisseur, puis on le fait confirmer ou choisir.
  const routeImport = useCallback((pending: PendingImport, roles: ColumnRole[], unmatchedPages: number[] = []) => {
    const lines = readLines(pending, roles);
    if (lines.length === 0) {
      importWithRoles(pending, roles, '', unmatchedPages);
      return;
    }
    const decision = resolveImportTarget(recognitionInput(lines));
    setTargetPrompt({
      pending,
      roles,
      unmatchedPages,
      lines,
      rejected: [],
      mode: decision.kind === 'recognized' ? 'recognized' : 'ask',
      supplierId: decision.kind === 'recognized' ? decision.supplierId : undefined,
      ranking: decision.kind === 'recognized' || decision.kind === 'ask' ? decision.ranking : [],
    });
  }, [importWithRoles, readLines, recognitionInput]);

  const finishImport = (prompt: ImportTargetPrompt, supplierId: SupplierId) => {
    setTargetPrompt(null);
    setPendingImport(null);
    importWithRoles(prompt.pending, prompt.roles, supplierId, prompt.unmatchedPages);
    setStep('done');
  };

  // « Ce n'est pas lui » : on écarte ce fournisseur et on cherche le suivant, sinon on demande.
  const rejectRecognizedSupplier = () => {
    if (!targetPrompt?.supplierId) return;
    const rejected = [...targetPrompt.rejected, targetPrompt.supplierId];
    const decision = resolveImportTarget(recognitionInput(targetPrompt.lines, rejected));
    setTargetPrompt({
      ...targetPrompt,
      rejected,
      mode: decision.kind === 'recognized' ? 'recognized' : 'ask',
      supplierId: decision.kind === 'recognized' ? decision.supplierId : undefined,
      ranking: decision.kind === 'recognized' || decision.kind === 'ask' ? decision.ranking : [],
      alert: undefined,
      userRejected: true,
    });
  };

  // Fournisseur choisi à la main : bloqué si le contenu est celui d'un autre fournisseur.
  const chooseImportSupplier = (supplierId: SupplierId) => {
    if (!targetPrompt) return;
    const decision = resolveImportTarget({ ...recognitionInput(targetPrompt.lines), chosenSupplierId: supplierId });
    if (decision.kind === 'alert') {
      setTargetPrompt({
        ...targetPrompt,
        alert: { chosenSupplierId: supplierId, recognizedSupplierId: decision.recognizedSupplierId },
      });
      return;
    }
    finishImport(targetPrompt, supplierId);
  };

  // « Choisir un autre PDF » : on abandonne celui-ci et on rouvre le choix du fichier.
  const chooseAnotherPdf = () => {
    cancelImport();
    window.setTimeout(() => fileInputRef.current?.click(), 0);
  };

  const cancelImport = () => {
    setTargetPrompt(null);
    setPendingImport(null);
    disposeRasterSession();
    setStep('idle');
  };

  // Retour au choix des colonnes depuis la confirmation du fournisseur.
  const editColumnsBeforeImport = () => {
    if (!targetPrompt) return;
    setPendingImport({ ...targetPrompt.pending, roles: targetPrompt.roles, imported: false, editing: true, allSure: false });
    setTargetPrompt(null);
    setStep('confirming');
  };

  const handleFile = useCallback(async (file: File) => {
    if (!canImport || isProcessing) return;
    pdfAbortControllerRef.current?.abort();
    disposeRasterSession();
    const controller = new AbortController();
    pdfAbortControllerRef.current = controller;
    let loadingTask: ReturnType<typeof getDocument> | null = null;

    setStep('reading');
    setStatusLabel('Lecture du PDF…');
    setAnalysisProgress(0);
    setImportQualityReport(null);
    setFlaggedRowIds(new Set());
    setFlaggedRowReasons({});
    setPendingImport(null);

    try {
      await validateImportFile(file, 'order-template-pdf');
      throwIfImportAborted(controller.signal);
      const arrayBuffer = await withImportTimeout(
        file.arrayBuffer(),
        IMPORT_PROCESSING_TIMEOUTS.fileRead,
        'La lecture du PDF a dépassé 15 secondes.',
      );
      throwIfImportAborted(controller.signal);
      loadingTask = getDocument({ data: arrayBuffer });
      const pdf = await withImportTimeout(
        loadingTask.promise,
        IMPORT_PROCESSING_TIMEOUTS.pdfLoad,
        'L’ouverture du PDF a dépassé 20 secondes.',
        () => { controller.abort(); void loadingTask?.destroy(); },
      );

      setStatusLabel('Lecture du tableau du PDF…');
      const native = await withImportTimeout(
        readNativePages(pdf, controller.signal),
        IMPORT_PROCESSING_TIMEOUTS.pdfProcessing,
        'La lecture du PDF a dépassé 2 minutes et a été arrêtée.',
        () => { controller.abort(); void loadingTask?.destroy(); },
      );

      // Moins de 20 caractères de texte natif : PDF scanné ou texte converti en tracés.
      const scanned = native.totalChars < NATIVE_TEXT_MIN_CHARS;
      let pages = native.pages;
      let rasterLayout: TableLayout | null = null;
      if (scanned) {
        setStep('ocr');
        // Quadrillage détecté sur l'image puis OCR cellule par cellule : seule la
        // page 1 est lue ici, les colonnes sont confirmées avant les autres pages.
        const rasterController = new AbortController();
        rasterControllerRef.current = rasterController;
        const session = createRasterScanSession({
          pdf,
          signal: rasterController.signal,
          onProgress: reportRasterProgress,
        });
        rasterSessionRef.current = session;
        rasterLayout = await withImportTimeout(
          session.readFirstPage(),
          IMPORT_PROCESSING_TIMEOUTS.pdfScanOcr,
          'La lecture de la première page a dépassé 8 minutes et a été arrêtée.',
          () => { disposeRasterSession(); controller.abort(); },
        );

        if (rasterLayout) {
          rasterTaskRef.current = loadingTask;
        } else {
          // Aucun quadrillage : repli sur la lecture visuelle par colonnes.
          await session.dispose();
          rasterSessionRef.current = null;
          rasterControllerRef.current = null;
          showToast('Aucun quadrillage détecté : lecture visuelle par colonnes, contrôle obligatoire.', 'warning');
          pages = await withImportTimeout(
            readScannedPages(pdf, {
              signal: controller.signal,
              onPage: (pageNumber, pageCount) => {
                setStatusLabel(`Lecture visuelle — page ${pageNumber}/${pageCount}`);
                setAnalysisProgress(Math.round(((pageNumber - 1) / pageCount) * 100));
              },
            }),
            IMPORT_PROCESSING_TIMEOUTS.pdfScanOcr,
            'La lecture visuelle du PDF a dépassé 8 minutes et a été arrêtée.',
            () => { controller.abort(); void loadingTask?.destroy(); },
          );
        }
      }
      throwIfImportAborted(controller.signal);

      const layouts = rasterLayout ? [rasterLayout] : buildPageLayouts(pages);
      if (layouts.length === 0) {
        showToast('Aucun tableau reconnu dans ce PDF. Vérifie le fichier ou saisis la trame manuellement.', 'warning');
        setStep('done');
        return;
      }

      const reference = layouts[0];
      const suggestion = suggestColumnRoles(reference);
      // Le fournisseur n'est pas encore connu : suggestion des en-têtes d'abord ; si elle n'est pas sûre,
      // rôles mémorisés des fournisseurs dont les en-têtes correspondent ; sinon on demande les colonnes.
      const storedBySupplier = Object.fromEntries(
        templateSupplierIds.map(supplierId => [supplierId, loadStoredColumnMapping(supplierId)]),
      );
      const storedRoleSets = scanned || suggestion.overall === 'sure'
        ? []
        : collectStoredRoleSets(storedBySupplier, suggestion.headerTexts, suggestion.roles)
          .filter(set => set.includes('article'));
      let storedRoles: ColumnRole[] | null = null;
      if (storedRoleSets.length > 0) {
        storedRoles = storedRoleSets[0];
        const probe: PendingImport = {
          layouts, mode: reference.source, scanned: false, raster: false, suggestion, roles: [], headerTexts: suggestion.headerTexts,
          allSure: true, imported: false, editing: false, visibleColumns: [], previewRows: [],
        };
        const recognizedSet = storedRoleSets.find(set => (
          recognizeTemplateSupplier(recognitionInput(readLines(probe, set))).verdict === 'recognized'
        ));
        if (recognizedSet) storedRoles = recognizedSet;
      }
      const roles = storedRoles ?? suggestion.roles;
      const pending: PendingImport = {
        layouts,
        mode: scanned ? 'scan' : reference.source,
        scanned,
        raster: rasterLayout !== null,
        suggestion,
        roles,
        headerTexts: suggestion.headerTexts,
        allSure: storedRoles !== null || suggestion.overall === 'sure',
        imported: false,
        editing: false,
        visibleColumns: getNonEmptyColumnIndexes(reference, suggestion.bodyStart),
        previewRows: getPreviewRows(reference, suggestion.bodyStart),
      };

      if (scanned) showToast('PDF scanné : lecture moins fiable, contrôle obligatoire.', 'warning');

      if (!scanned && pending.allSure) {
        // Colonnes sûres : import direct, le résumé reste modifiable.
        routeImport(pending, roles);
        setStep('done');
      } else {
        setPendingImport(pending);
        setStep('confirming');
      }
    } catch (err) {
      if (pdfAbortControllerRef.current === controller) {
        console.warn('[OrderTemplatePage] Import PDF refusé ou interrompu.');
        showToast(toSafeImportErrorMessage(
          err,
          'Impossible de traiter ce PDF. Vérifie qu’il n’est pas corrompu.',
        ), 'error');
        setStep('error');
      }
    } finally {
      controller.abort();
      // Détruire la tâche de chargement libère aussi le document et son Worker,
      // sauf quand la lecture cellule par cellule en a encore besoin.
      if (loadingTask && rasterTaskRef.current !== loadingTask) await loadingTask.destroy().catch(() => undefined);
      if (pdfAbortControllerRef.current === controller) {
        pdfAbortControllerRef.current = null;
        setStatusLabel('');
        setAnalysisProgress(0);
      }
    }
  }, [canImport, disposeRasterSession, isProcessing, readLines, recognitionInput, reportRasterProgress, routeImport, showToast, templateSupplierIds]);

  // Un rôle ne peut désigner qu'une colonne : le choisir ailleurs libère l'ancienne.
  const changeColumnRole = (columnIndex: number, role: ColumnRole) => {
    setPendingImport((current) => {
      if (!current) return current;
      const roles = current.roles.map((existing, index) => {
        if (index === columnIndex) return role;
        return role !== 'ignore' && existing === role ? 'ignore' : existing;
      });
      return { ...current, roles };
    });
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    const session = rasterSessionRef.current;

    if (pendingImport.raster && session) {
      // Lecture cellule par cellule des pages suivantes, avec les colonnes confirmées.
      const { roles } = pendingImport;
      setStep('ocr');
      setStatusLabel('Lecture des pages suivantes…');
      setAnalysisProgress(0);
      try {
        const result = await withImportTimeout(
          (async () => {
            const first = await session.completeFirstPage(pendingImport.layouts[0], roles);
            const others = await session.readRemainingPages(roles, first);
            return { first, ...others };
          })(),
          IMPORT_PROCESSING_TIMEOUTS.pdfScanOcr,
          'La lecture des pages a dépassé 8 minutes et a été arrêtée.',
          () => disposeRasterSession(),
        );
        const pending: PendingImport = { ...pendingImport, layouts: [result.first, ...result.layouts], raster: false };
        if (result.wordPages.length > 0) {
          showToast(
            `Page(s) ${result.wordPages.join(', ')} sans quadrillage détecté : lues par colonnes, à contrôler.`,
            'warning',
          );
        }
        setPendingImport(pending);
        routeImport(pending, roles, result.unmatchedPages);
        setStep('done');
      } catch (err) {
        showToast(toSafeImportErrorMessage(err, 'La lecture des pages suivantes a échoué.'), 'error');
        setPendingImport(null);
        setStep('error');
      } finally {
        disposeRasterSession();
        setStatusLabel('');
        setAnalysisProgress(0);
      }
      return;
    }

    routeImport(pendingImport, pendingImport.roles);
    setStep('done');
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    e.target.value = '';
  };

  const updateRow = (id: string, field: keyof Omit<OrderTemplateRow, 'id'>, value: string) => {
    setOrderTemplateRows((prev) => prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  };

  // Retire des produits du catalogue (Calcul vente ratio) comme le fait « Créer les
  // nouveaux produits » : même fusion, mêmes états associés.
  const removeCatalogProducts = (removals: ProductWithHistory[]) => {
    if (removals.length === 0 || !selectedSupplierId) return;
    setProducts(prev => mergeTemplateProductChanges({
      products: prev,
      updates: [],
      creations: [],
      removals,
      supplierId: selectedSupplierId,
    }));
  };

  const performDeleteRow = (id: string, productToRemove?: ProductWithHistory) => {
    userEditedTemplateRef.current = true;
    if (productToRemove) removeCatalogProducts([productToRemove]);
    setOrderTemplateRows((prev) => prev.filter((row) => row.id !== id));
  };

  // Une ligne liée à un produit de Calcul vente ratio : on demande s'il faut aussi retirer
  // le produit (avec ses ratios et son historique) ou le garder.
  const deleteRow = (id: string) => {
    const row = orderTemplateRows.find((candidate) => candidate.id === id);
    const linkedId = row && selectedSupplierId
      ? linkTemplateRowsToExistingProducts([row], products, selectedSupplierId)[0].productId
      : undefined;
    const linkedProduct = linkedId
      ? products.find((product) => product.id === linkedId && product.supplierId === selectedSupplierId)
      : undefined;
    if (linkedProduct) {
      setChoicePrompt({ kind: 'row', rowId: id, productId: linkedProduct.id, productName: linkedProduct.name });
      return;
    }
    performDeleteRow(id);
  };

  const addEmptyRow = () => {
    setOrderTemplateRows((prev) => [...prev, { id: makeRowId(), article: '', storageUnit: '', packagingUnit: '' }]);
  };

  // Remet dans la trame les produits de Calcul vente ratio qui n'y figurent plus.
  const restoreCatalogProductsInTemplate = () => {
    if (!selectedSupplierId || catalogOnlyProducts.length === 0) return;
    userEditedTemplateRef.current = true;
    const restoredRows = buildTemplateRowsFromProducts(catalogOnlyProducts, selectedSupplierId);
    setOrderTemplateRows((prev) => insertRestoredTemplateRows(prev, restoredRows, products, selectedSupplierId));
  };

  const onDropFile = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && canImport && !isProcessing) void handleFile(file);
  };

  const toReviewCount = supplierStatuses.filter(status => status.state !== 'upToDate').length;
  const visibleRows = orderTemplateRows.filter(row => matchesSearch(row.article, searchText));
  const showImportPanels = !selectedSupplierId;

  const cardClass = 'mb-6 rounded-[24px] border border-[#D8AE77] bg-[#FFF7EA] p-6 shadow-[0_14px_30px_rgba(80,38,18,0.12)]';
  const primaryButtonClass = (enabled: boolean) => `rounded-lg px-4 py-2 text-sm font-semibold transition ${
    enabled
      ? 'bg-[#C86F24] text-white shadow-[0_4px_0_#8B431C] hover:bg-[#B85F1D]'
      : 'cursor-not-allowed bg-[#F4E8D8] text-[#9A806A]'
  }`;
  const secondaryButtonClass = 'rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-4 py-2 text-sm font-black text-[#6A432D] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_20%_0%,rgba(245,166,58,0.28),transparent_30%),linear-gradient(180deg,#FFF7EA_0%,#F3DDC0_46%,#C97933_100%)] text-[#2F1D14]">
      <div className="mx-auto max-w-[1080px]">
        <main className="p-4 md:p-6">
          {/* Bandeau */}
          <div className="mb-6 flex flex-col gap-4 rounded-[24px] border border-[#C89245]/55 bg-[linear-gradient(135deg,#3A2116_0%,#69331F_58%,#A85F2A_100%)] p-4 shadow-[0_18px_42px_rgba(54,24,12,0.18)] sm:flex-row sm:items-center">
            <h1 className="text-3xl font-black tracking-tight text-[#FFF7EA]">
              {selectedSupplierId ? supplierNameOf(selectedSupplierId) : 'Trames de commande'}
            </h1>
            {selectedSupplierId ? (
              <AppNavTile type="button" onClick={closeSupplierTemplate} eyebrow="Retour" icon="back" tone="dark" size="md">
                Trames
              </AppNavTile>
            ) : (
              <AppNavTile type="button" onClick={() => setView('stats')} eyebrow="Retour" icon="back" tone="dark" size="md">
                Paramètres
              </AppNavTile>
            )}
          </div>

          {showImportPanels && (
            <>
              {/* Écran 1 : un seul bouton d'import */}
              <section
                className={`${cardClass} ${isDragging ? 'ring-2 ring-[#C86F24]' : ''}`}
                onDragOver={(event) => { event.preventDefault(); if (canImport) setIsDragging(true); }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={onDropFile}
              >
                <h2 className="text-lg font-black text-[#2F1D14]">Nouvelle trame reçue ?</h2>
                <p className="mt-1 text-sm text-[#6A432D]">
                  Choisis le PDF ou dépose-le ici. Le fournisseur est reconnu tout seul.
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/pdf"
                  onChange={onFileInputChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => canImport && fileInputRef.current?.click()}
                  disabled={!canImport || isProcessing || targetPrompt !== null}
                  className={`mt-4 ${primaryButtonClass(canImport && !isProcessing && targetPrompt === null)}`}
                >
                  {isProcessing ? 'Traitement en cours…' : 'Importer un PDF'}
                </button>

                {isProcessing && (
                  <div className="mt-4 rounded-lg bg-white/60 p-3">
                    <p className="text-sm font-semibold text-[#6A432D]">{statusLabel || 'Traitement en cours…'}</p>
                    {step === 'ocr' && (
                      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#F4E8D8]">
                        <div className="h-full rounded-full bg-[#C86F24] transition-all" style={{ width: `${analysisProgress}%` }} />
                      </div>
                    )}
                  </div>
                )}

                {!isProcessing && pendingImport && !targetPrompt && (
                  <div className="mt-4 rounded-lg border border-[#E2C39B] bg-white/70 p-3 text-sm text-[#2F1D14]">
                    <p className="font-black">Colonnes de la trame</p>
                    {pendingImport.scanned && (
                      <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 font-semibold text-amber-900">
                        PDF scanné : lecture moins fiable, contrôle obligatoire.
                      </p>
                    )}
                    <p className="mt-2 text-[#6A432D]">
                      {pendingImport.scanned
                        ? 'Confirme le rôle de chaque colonne avant l’import : le PDF est scanné.'
                        : 'Confirme le rôle de chaque colonne avant l’import : l’application hésite.'}
                    </p>
                    <div className="mt-2 overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr>
                            {pendingImport.visibleColumns.map((column) => (
                              <th key={column} className="min-w-[140px] pb-2 pr-3 align-top">
                                <span className="mb-1 block font-bold text-[#8B6B54]">
                                  {pendingImport.headerTexts[column] || `Colonne ${column + 1}`}
                                </span>
                                <select
                                  value={pendingImport.roles[column] ?? 'ignore'}
                                  onChange={(event) => changeColumnRole(column, event.target.value as ColumnRole)}
                                  className="w-full rounded-md border-2 border-[#E2C39B] bg-[#FFFDF8] px-2 py-1 text-xs font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none"
                                >
                                  {COLUMN_ROLES.map((role) => (
                                    <option key={role} value={role}>{COLUMN_ROLE_LABELS[role]}</option>
                                  ))}
                                </select>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {pendingImport.previewRows.map((row, rowIndex) => (
                            <tr key={rowIndex} className="border-t border-[#E8D8C8]">
                              {pendingImport.visibleColumns.map((column) => (
                                <td key={column} className="py-1 pr-3 align-top">{row[column]}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={confirmImport}
                        disabled={!canImport || !pendingImport.roles.includes('article')}
                        className={primaryButtonClass(canImport && pendingImport.roles.includes('article'))}
                      >
                        Importer avec ces colonnes
                      </button>
                      <button type="button" onClick={cancelImport} className={secondaryButtonClass}>Annuler</button>
                    </div>
                    {!pendingImport.roles.includes('article') && (
                      <p className="mt-1 text-xs font-semibold text-[#9B3F21]">Désigne la colonne Article pour importer.</p>
                    )}
                  </div>
                )}

                {!isProcessing && targetPrompt && (
                  <div className="mt-4 rounded-lg border border-[#E2C39B] bg-white/70 p-3 text-sm text-[#2F1D14]">
                    {targetPrompt.alert ? (
                      <>
                        <p className="font-black text-[#9B3F21]">
                          Ce PDF ressemble à « {supplierNameOf(targetPrompt.alert.recognizedSupplierId)} », pas à « {supplierNameOf(targetPrompt.alert.chosenSupplierId)} ».
                        </p>
                        <p className="mt-1 text-[#6A432D]">Rien n’a été enregistré.</p>
                      </>
                    ) : targetPrompt.mode === 'recognized' && targetPrompt.supplierId ? (
                      <p className="font-black">
                        Fournisseur reconnu : « {supplierNameOf(targetPrompt.supplierId)} » ({targetPrompt.lines.length} ligne(s) lue(s)).
                      </p>
                    ) : targetPrompt.userRejected ? (
                      <p className="font-black">Choisis le fournisseur :</p>
                    ) : (
                      <p className="font-black">Je ne reconnais pas le fournisseur de ce PDF. Choisis-le :</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-3">
                      {targetPrompt.alert ? (
                        <>
                          <button
                            type="button"
                            onClick={() => finishImport(targetPrompt, targetPrompt.alert!.recognizedSupplierId as SupplierId)}
                            className={primaryButtonClass(true)}
                          >
                            Importer chez {supplierNameOf(targetPrompt.alert.recognizedSupplierId)}
                          </button>
                          <button type="button" onClick={chooseAnotherPdf} className={secondaryButtonClass}>
                            Choisir un autre PDF
                          </button>
                          {!targetPrompt.showAllSuppliers && (
                            <button
                              type="button"
                              onClick={() => setTargetPrompt({ ...targetPrompt, showAllSuppliers: true })}
                              className={secondaryButtonClass}
                            >
                              Choisir un autre fournisseur
                            </button>
                          )}
                          {targetPrompt.showAllSuppliers && supplierOptions.map(config => (
                            <button
                              key={`target-${config.id}`}
                              type="button"
                              onClick={() => chooseImportSupplier(config.id)}
                              className={secondaryButtonClass}
                            >
                              {config.name}
                            </button>
                          ))}
                        </>
                      ) : targetPrompt.mode === 'recognized' && targetPrompt.supplierId ? (
                        <>
                          <button
                            type="button"
                            onClick={() => finishImport(targetPrompt, targetPrompt.supplierId as SupplierId)}
                            className={primaryButtonClass(true)}
                          >
                            Importer chez {supplierNameOf(targetPrompt.supplierId)}
                          </button>
                          <button type="button" onClick={rejectRecognizedSupplier} className={secondaryButtonClass}>
                            Ce n’est pas lui
                          </button>
                        </>
                      ) : (
                        supplierOptions.map(config => (
                          <button
                            key={`target-${config.id}`}
                            type="button"
                            onClick={() => chooseImportSupplier(config.id)}
                            className={secondaryButtonClass}
                          >
                            {config.name}
                          </button>
                        ))
                      )}
                      {!targetPrompt.pending.raster && (
                        <button type="button" onClick={editColumnsBeforeImport} className={secondaryButtonClass}>
                          Modifier les colonnes
                        </button>
                      )}
                      <button type="button" onClick={cancelImport} className={secondaryButtonClass}>Annuler</button>
                    </div>
                  </div>
                )}
              </section>

              {/* Écran 1 : fournisseurs */}
              <section className={cardClass}>
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-lg font-black text-[#2F1D14]">Tes fournisseurs</h2>
                  <p className="text-sm font-semibold text-[#6A432D]">
                    {toReviewCount} à traiter, affichés en premier
                  </p>
                </div>
                {supplierStatuses.length === 0 ? (
                  <p className="mt-4 rounded-xl border border-dashed border-[#D8AE77] bg-white/50 p-3 text-sm font-semibold text-[#8B6B54]">
                    Aucun fournisseur.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b-2 border-[#E2C39B]">
                          <th className="pb-3 pr-4 font-black text-[#2F1D14]">Fournisseur</th>
                          <th className="pb-3 pr-4 font-black text-[#2F1D14]">Produits</th>
                          <th className="pb-3 font-black text-[#2F1D14]">Trame</th>
                        </tr>
                      </thead>
                      <tbody>
                        {supplierStatuses.map((status) => (
                          <tr key={status.supplierId} className="border-b border-[#E8D8C8]">
                            <td className="py-2 pr-4">
                              <button
                                type="button"
                                onClick={() => openSupplierTemplate(status.supplierId as SupplierId)}
                                disabled={!canImport}
                                className="text-left font-black text-[#3A2116] underline-offset-2 hover:underline disabled:opacity-50"
                              >
                                {supplierNameOf(status.supplierId)}
                              </button>
                            </td>
                            <td className="py-2 pr-4 font-semibold text-[#6A432D]">{status.productCount}</td>
                            <td className="py-2">
                              <span className={`rounded-full px-3 py-1 text-xs font-black ${TEMPLATE_STATE_CLASSES[status.state]}`}>
                                {TEMPLATE_STATE_LABELS[status.state]}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </>
          )}

          {selectedSupplierId && (
            <>
              {importQualityReport && (
                <div
                  className={`mb-6 rounded-lg border p-3 text-sm ${
                    importQualityReport.needsReview
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-900'
                  }`}
                >
                  <p className="font-black">
                    {importQualityReport.needsReview ? 'Lecture à contrôler' : 'Lecture vérifiée'} — {IMPORT_MODE_LABELS[importQualityReport.mode]}
                  </p>
                  <p className="mt-1">
                    {importQualityReport.rowCount} ligne(s) lue(s), {importQualityReport.flaggedRowCount} à contrôler
                    {importQualityReport.flaggedRowCount > 0 ? ' (surlignées, avec la raison sous l’article).' : '.'}
                    {importQualityReport.unmatchedPages.map((page) => (
                      <span key={page} className="mt-1 block font-semibold">
                        Page {page} : colonnes non reconnues, lignes à vérifier
                      </span>
                    ))}
                  </p>
                </div>
              )}

              {/* Produits : visible seulement quand la trame et Calcul vente ratio ne sont pas alignés */}
              {(hasRowsToCreate || catalogOnlyProductCount > 0) && (
                <section className={cardClass}>
                  <h2 className="mb-2 text-lg font-black text-[#2F1D14]">Produits (Vente calcul ratio)</h2>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={handleCreateProducts}
                      disabled={!canImport || (orderTemplateRows.length === 0 && !currentSupplierHasProducts)}
                      className={primaryButtonClass(canImport && (orderTemplateRows.length > 0 || currentSupplierHasProducts))}
                    >
                      {currentSupplierHasProducts ? 'Créer les nouveaux produits' : 'Créer les produits'}
                    </button>
                    {catalogOnlyProductCount > 0 ? (
                      <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-black text-amber-900">
                        {catalogOnlyProductCount} produit{catalogOnlyProductCount > 1 ? 's' : ''} {catalogOnlyProductCount > 1 ? 'restent' : 'reste'} dans Calcul vente ratio alors que {catalogOnlyProductCount > 1 ? 'ils ne sont' : 'il n\'est'} plus dans la trame.
                      </span>
                    ) : null}
                    {catalogOnlyProductCount > 0 && canImport ? (
                      <>
                        <button
                          type="button"
                          onClick={restoreCatalogProductsInTemplate}
                          className="rounded-lg border-2 border-[#2F1D14] bg-[#2F1D14] px-3 py-2 text-xs font-black text-[#FFF7EA] hover:bg-[#4A2C1D]"
                        >
                          Les garder et les remettre dans la trame
                        </button>
                        <button
                          type="button"
                          onClick={handleCreateProducts}
                          className="rounded-lg border-2 border-[#B5412D] bg-white px-3 py-2 text-xs font-black text-[#B5412D] hover:bg-[#FDECE6]"
                        >
                          Les retirer de Calcul vente ratio
                        </button>
                      </>
                    ) : null}
                  </div>
                </section>
              )}

              {/* Écran 3 : trame d'un fournisseur */}
              <section className="rounded-[24px] border border-[#D8AE77] bg-[#FFF7EA] p-6 shadow-[0_14px_30px_rgba(80,38,18,0.12)]">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <input
                    type="search"
                    value={searchText}
                    onChange={(event) => setSearchText(event.target.value)}
                    placeholder="Rechercher un produit"
                    aria-label="Rechercher un produit"
                    className="w-full max-w-xs rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-sm font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addEmptyRow}
                    disabled={!canImport}
                    className="rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase tracking-wide text-[#6A432D] transition hover:border-[#C89245] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    + Ajouter un produit
                  </button>
                </div>

                {orderTemplateRows.length === 0 ? (
                  <p className="rounded-lg bg-white/60 p-4 text-sm text-[#9A806A]">
                    Aucun produit dans cette trame. Importe un PDF depuis « Trames » ou ajoute un produit.
                  </p>
                ) : visibleRows.length === 0 ? (
                  <p className="rounded-lg bg-white/60 p-4 text-sm text-[#9A806A]">Aucun produit ne correspond à la recherche.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full table-fixed text-left text-sm">
                      <colgroup>
                        <col className="w-1/2" />
                        <col className="w-1/4" />
                        <col className="w-1/4" />
                        <col className="w-[120px]" />
                      </colgroup>
                      <thead>
                        <tr className="border-b-2 border-[#E2C39B]">
                          <th className="pb-3 pr-4 font-black text-[#2F1D14]">Produit</th>
                          <th className="pb-3 pr-4 font-black text-[#2F1D14]">Unité de stockage</th>
                          <th className="pb-3 pr-4 font-black text-[#2F1D14]">Conditionnement</th>
                          <th className="pb-3 font-black text-[#2F1D14]" />
                        </tr>
                      </thead>
                      <tbody>
                        {visibleRows.map((row) => (
                          <tr
                            key={row.id}
                            className={`border-b border-[#E8D8C8] ${flaggedRowIds.has(row.id) ? 'bg-amber-100' : ''}`}
                          >
                            <td className="py-2 pr-4">
                              <AutoGrowTextarea
                                value={row.article}
                                onChange={(e) => updateRow(row.id, 'article', e.target.value)}
                                disabled={!canImport}
                                className="min-h-[42px] w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                              />
                              {flaggedRowReasons[row.id] && (
                                <p className="mt-1 text-xs font-semibold text-amber-800">
                                  ⚠ À contrôler : {flaggedRowReasons[row.id].join(' · ')}
                                </p>
                              )}
                            </td>
                            <td className="py-2 pr-4">
                              <input
                                type="text"
                                value={row.storageUnit}
                                onChange={(e) => updateRow(row.id, 'storageUnit', e.target.value)}
                                disabled={!canImport}
                                className="w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="py-2 pr-4">
                              <input
                                type="text"
                                value={row.packagingUnit}
                                onChange={(e) => updateRow(row.id, 'packagingUnit', e.target.value)}
                                disabled={!canImport}
                                className="w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                              />
                            </td>
                            <td className="py-2">
                              <button
                                type="button"
                                onClick={() => deleteRow(row.id)}
                                disabled={!canImport}
                                className="rounded-lg border-2 border-[#E7B7A0] bg-[#FFF1EA] px-3 py-2 text-xs font-black text-[#9B3F21] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                              >
                                Supprimer
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <p className="mt-4 text-xs font-semibold text-[#8B6B54]">Tes corrections s’enregistrent toutes seules.</p>
              </section>
            </>
          )}
        </main>
      </div>
      {choicePrompt?.kind === 'row' && (
        <TemplateChoiceDialog
          title="Supprimer la ligne"
          message={`« ${choicePrompt.productName} » est dans Calcul vente ratio avec ses ratios et son historique. Faut-il le supprimer aussi (définitif) ou le garder ?`}
          onClose={() => setChoicePrompt(null)}
          actions={[
            {
              label: 'Supprimer seulement la ligne, garder le produit',
              variant: 'primary',
              onClick: () => { const prompt = choicePrompt; setChoicePrompt(null); performDeleteRow(prompt.rowId); },
            },
            {
              label: 'Supprimer la ligne ET le produit de Calcul vente ratio (définitif)',
              variant: 'dangerOutline',
              onClick: () => {
                const prompt = choicePrompt;
                setChoicePrompt(null);
                performDeleteRow(prompt.rowId, products.find((product) => product.id === prompt.productId));
              },
            },
            { label: 'Annuler', variant: 'cancel', onClick: () => setChoicePrompt(null) },
          ]}
        />
      )}
      {savePlan && (
        <TemplateSavePlanDialog
          removals={savePlan.result.removals}
          creations={savePlan.result.creations}
          existingProducts={products}
          analysis={savePlan.analysis}
          onCancel={() => setSavePlan(null)}
          onConfirm={(transfers, keptProductIds) => {
            const plan = savePlan;
            setSavePlan(null);
            commitTemplateSave(plan.result, transfers, keptProductIds);
          }}
        />
      )}
    </div>
  );
};

export default OrderTemplatePage;
