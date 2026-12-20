// =============================================================
// hooks/useOrderTemplateImportFlow.ts
// Import d'un PDF de trame : lecture, reconnaissance du fournisseur, écran de vérification, puis
// enregistrement unique. Le fournisseur est décidé ici et transmis explicitement : il ne dépend jamais
// de l'onglet partagé avec Calcul vente ratio.
//
// Aucune écriture (trame, produit, stock, colisage, rôle des colonnes) avant « Enregistrer la trame » :
// tout ce qui précède vit en mémoire, « Annuler » ou quitter la page ne laisse aucune trace.
// =============================================================

import { useCallback, useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import { useToast } from '../components/Toast';
import type { SupplierId } from '../constants';
import type { OrderLineField, OrderLineState, OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import type { ProductWithHistory } from '../data';
import { buildStoredMapping, saveStoredColumnMapping, type ColumnRole } from '../utils/orderTemplateColumnRoles';
import { normalizeUnitName } from '../utils/ratioImportNames';
import { extractTemplateRows } from '../utils/orderTemplateRowExtraction';
import { mergeTemplateProductChanges } from '../utils/orderTemplateCatalog';
import { resolveImportTarget } from '../utils/orderTemplateImportTarget';
import { buildSupplierKnowledge } from '../utils/orderTemplateSupplierRecognition';
import {
  matchImportLines,
  type ImportedTemplateLine,
  type MatchMode,
} from '../utils/orderTemplateProductMatching';
import { getPdfProductIds } from '../utils/orderTemplateRowOrigin';
import { acceptPreselectedProposals, type LineLink } from '../utils/orderTemplateImportDiff';
import { applyDefaultKeeps, computeImportReview, setKeepDecisions, type ImportReviewView } from '../utils/orderTemplateImportReview';
import { buildImportPlan } from '../utils/orderTemplateImportPlan';
import {
  buildImportJournal,
  commitImportPlan,
} from '../utils/orderTemplateImportJournal';
import { writeJournalValue } from '../utils/orderTemplateJournalStore';
import { useOrderTemplatePdfImport } from './useOrderTemplatePdfImport';
import { makeTemplateRowId } from './useTemplateWorkingTable';
import type {
  ImportReview,
  ImportTargetPrompt,
  ImportedPdf,
  PendingImport,
} from '../components/orderTemplate/orderTemplateTypes';

interface ImportFlowOptions {
  canImport: boolean;
  templateSupplierIds: string[];
  products: ProductWithHistory[];
  setProducts: Dispatch<SetStateAction<ProductWithHistory[]>>;
  orderTemplatesBySupplier: OrderTemplatesBySupplier;
  setOrderTemplatesBySupplier: Dispatch<SetStateAction<OrderTemplatesBySupplier>>;
  orderLineStates: Record<string, OrderLineState | undefined>;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
  openNewRatioProducts: (supplierId: string, productIds: string[]) => void;
  deleteOrderLineForProduct: (productId: string) => void;
  // Ouvre la trame enregistrée du fournisseur (lignes déjà enregistrées : rien à réécrire).
  enterSavedSupplier: (supplierId: SupplierId, rows: OrderTemplateRow[]) => void;
  onSaved: (message: string) => void;
}

let productCounter = 0;

export const useOrderTemplateImportFlow = ({
  canImport,
  templateSupplierIds,
  products,
  setProducts,
  orderTemplatesBySupplier,
  setOrderTemplatesBySupplier,
  orderLineStates,
  updateOrderLineField,
  openNewRatioProducts,
  deleteOrderLineForProduct,
  enterSavedSupplier,
  onSaved,
}: ImportFlowOptions) => {
  const { showToast } = useToast();
  const [targetPrompt, setTargetPrompt] = useState<ImportTargetPrompt | null>(null);
  const [review, setReview] = useState<ImportReview | null>(null);

  const recognitionInput = useCallback((lines: ImportedTemplateLine[], rejected: string[] = []) => ({
    lines,
    supplierIds: templateSupplierIds,
    products,
    templatesBySupplier: orderTemplatesBySupplier,
    rejectedSupplierIds: rejected,
  }), [orderTemplatesBySupplier, products, templateSupplierIds]);

  // Ouvre l'écran de vérification pour le fournisseur retenu : rapprochement des lignes avec ses produits.
  const startReview = useCallback((imported: ImportedPdf, supplierId: string, recognized: boolean) => {
    const saved = orderTemplatesBySupplier[supplierId];
    // Mêmes règles pour tous les fournisseurs, qu'ils aient ou non déjà importé un PDF : produits au même nom
    // repris, nouveaux ajoutés sans question. Le mode « first » n'est plus utilisé.
    const mode: MatchMode = 'reimport';
    const knowledge = buildSupplierKnowledge(supplierId, products, saved);
    const matches = matchImportLines(imported.lines, knowledge, { mode }).matches;
    setTargetPrompt(null);
    setReview({
      ...imported,
      supplierId,
      recognized,
      mode,
      pdfProductIds: getPdfProductIds(saved),
      matches,
      decisions: {},
      keepDecisions: {},
      skippedChecked: false,
      saving: false,
    });
  }, [orderTemplatesBySupplier, products]);

  // Unités déjà utilisées sur le site (produits et trames) : une unité connue n'est jamais « inattendue ».
  const knownUnits = useMemo(() => {
    const units = new Set<string>();
    const add = (value: string | undefined) => { const unit = normalizeUnitName(value); if (unit) units.add(unit); };
    products.forEach(product => { add(product.storageUnit); add(product.packagingUnit); });
    Object.values(orderTemplatesBySupplier).forEach(rows => rows.forEach(row => { add(row.storageUnit); add(row.packagingUnit); }));
    return units;
  }, [orderTemplatesBySupplier, products]);

  // Colonnes arrêtées : on reconnaît le fournisseur et on arrive directement sur l'écran de vérification.
  const routeImport = useCallback((pending: PendingImport, roles: ColumnRole[], unmatchedPages: number[] = []) => {
    const extracted = extractTemplateRows(pending.layouts, roles, pending.headerTexts, knownUnits);
    const lines: ImportedTemplateLine[] = extracted.rows.map(row => ({
      article: row.article,
      code: row.code || undefined,
      storageUnit: row.storageUnit,
      packagingUnit: row.packagingUnit,
    }));
    const skippedPages = Array.from(new Set([...unmatchedPages, ...extracted.unmatchedPages, ...pending.unreadPages]))
      .sort((left, right) => left - right);
    if (lines.length === 0) {
      showToast('Aucune ligne produit trouvée avec ces colonnes. Vérifie leur rôle ou saisis la trame manuellement.', 'warning', { persistent: true });
      return;
    }
    const imported: ImportedPdf = {
      pending,
      roles,
      unmatchedPages: skippedPages,
      lines,
      noArticleRows: extracted.noArticleRows,
      readRowCount: extracted.readRowCount,
      reasons: extracted.rows.map(row => row.reasons),
      rejected: [],
    };
    const decision = resolveImportTarget(recognitionInput(lines));
    if (decision.kind === 'recognized') {
      startReview(imported, decision.supplierId, true);
      return;
    }
    setReview(null);
    setTargetPrompt({ ...imported, ranking: decision.kind === 'ask' ? decision.ranking : [] });
  }, [knownUnits, recognitionInput, showToast, startReview]);

  const {
    fileInputRef,
    step,
    setStep,
    statusLabel,
    analysisProgress,
    pendingImport,
    setPendingImport,
    isProcessing,
    handleFile,
    changeColumnRole,
    confirmImport,
    onFileInputChange,
    disposeRasterSession,
  } = useOrderTemplatePdfImport({
    canImport,
    templateSupplierIds,
    recognitionInput,
    onStart: () => undefined,
    onRolesReady: routeImport,
  });

  // « Ce n'est pas lui » : on écarte ce fournisseur et on cherche le suivant, sinon on demande.
  const rejectRecognizedSupplier = () => {
    if (!review) return;
    const rejected = [...review.rejected, review.supplierId];
    const imported: ImportedPdf = { ...review, rejected };
    const decision = resolveImportTarget(recognitionInput(review.lines, rejected));
    if (decision.kind === 'recognized') {
      startReview(imported, decision.supplierId, true);
      return;
    }
    setReview(null);
    setTargetPrompt({ ...imported, ranking: decision.kind === 'ask' ? decision.ranking : [], userRejected: true });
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
    startReview(targetPrompt, supplierId, false);
  };

  // « Importer chez [fournisseur reconnu] » depuis l'alerte.
  const importForRecognizedSupplier = () => {
    if (!targetPrompt?.alert) return;
    startReview(targetPrompt, targetPrompt.alert.recognizedSupplierId, true);
  };

  const cancelImport = () => {
    setTargetPrompt(null);
    setReview(null);
    setPendingImport(null);
    disposeRasterSession();
    setStep('idle');
  };

  // « Choisir un autre PDF » : on abandonne celui-ci et on rouvre le choix du fichier.
  const chooseAnotherPdf = () => {
    cancelImport();
    window.setTimeout(() => fileInputRef.current?.click(), 0);
  };

  // Retour au choix des colonnes.
  const editColumnsBeforeImport = () => {
    const source = targetPrompt ?? review;
    if (!source) return;
    setPendingImport({ ...source.pending, roles: source.roles, imported: false, editing: true, allSure: false });
    setTargetPrompt(null);
    setReview(null);
    setStep('confirming');
  };

  const showAllSuppliers = () => setTargetPrompt(current => (current ? { ...current, showAllSuppliers: true } : current));

  // --- Écran de vérification ---------------------------------------------------------------
  const chooseLink = (lineIndex: number, link: LineLink | undefined) => {
    setReview(current => (current ? { ...current, decisions: { ...current.decisions, [lineIndex]: link }, error: undefined } : current));
  };

  const acceptProposals = () => {
    setReview(current => (current
      ? { ...current, decisions: acceptPreselectedProposals(current.matches, current.decisions) }
      : current));
  };

  // « Ignorer tous les doublons identiques » ; chaque ligne reste modifiable ensuite.
  const skipLines = (lineIndexes: number[]) => {
    setReview(current => (current
      ? {
        ...current,
        decisions: { ...current.decisions, ...Object.fromEntries(lineIndexes.map(index => [index, { kind: 'skip' } as const])) },
        error: undefined,
      }
      : current));
  };

  const setKeep = (productIds: string[], kept: boolean) => {
    setReview(current => (current ? { ...current, keepDecisions: setKeepDecisions(current.keepDecisions, productIds, kept) } : current));
  };

  const setSkippedChecked = (checked: boolean) => {
    setReview(current => (current ? { ...current, skippedChecked: checked, error: undefined } : current));
  };

  const applyDefaultRemovals = (undecided: ImportReviewView['undecidedRemovals']) => {
    setReview(current => (current ? { ...current, keepDecisions: applyDefaultKeeps(current.keepDecisions, undecided), error: undefined } : current));
  };

  // Enregistrement unique : plan construit en mémoire, journal écrit d'abord, puis les modifications.
  const saveReview = async () => {
    if (!review || review.saving || !canImport) return;
    const supplierId = review.supplierId;
    const supplierProducts = products.filter(product => String(product.supplierId || '') === supplierId);
    const view = computeImportReview({
      lines: review.lines,
      matches: review.matches,
      decisions: review.decisions,
      keepDecisions: review.keepDecisions,
      mode: review.mode,
      supplierProducts,
      pdfProductIds: review.pdfProductIds,
    });
    if (view.missingAnswers > 0 || view.undecidedRemovals.length > 0) return;
    const stamp = Date.now();
    const built = buildImportPlan({
      supplierId,
      lines: review.lines,
      links: view.links,
      products,
      keptProductIds: view.keptProductIds,
      makeProductId: index => `custom-${stamp}-${++productCounter}-${index}`,
      makeRowId: () => makeTemplateRowId(),
      readRowCount: review.readRowCount,
      noArticleRowCount: review.noArticleRows.length,
      unmatchedPageCount: review.unmatchedPages.length,
      skippedChecked: review.skippedChecked,
    });
    if ('blocked' in built) {
      let reason = 'Des réponses manquent encore : rien n’a été enregistré.';
      if (built.blocked.unconfirmedSkipped) {
        reason = 'Des lignes ou des pages écartées n’ont pas été vérifiées : rien n’a été enregistré.';
      } else if (built.blocked.rowCountMismatch) {
        reason = 'Le nombre de lignes de la trame ne correspond pas aux lignes lues : rien n’a été enregistré.';
      }
      setReview(current => (current ? { ...current, error: reason } : current));
      return;
    }
    const { plan } = built;
    const { result } = plan;
    const journal = buildImportJournal({
      plan,
      products,
      previousRows: orderTemplatesBySupplier[supplierId],
      orderLineStates,
      importedAt: new Date().toISOString(),
    });

    setReview({ ...review, saving: true, error: undefined });
    const outcome = await commitImportPlan({
      journal,
      writeJournal: writeJournalValue,
      effects: {
        applyProducts: () => setProducts(prev => mergeTemplateProductChanges({
          products: prev,
          updates: result.updates,
          creations: result.creations,
          removals: result.removals,
          supplierId,
        })),
        applyOrderLines: () => {
          result.creations.forEach(created => {
            updateOrderLineField(created.id, 'stock', 0);
            updateOrderLineField(created.id, 'upcomingDelivery', 0);
            updateOrderLineField(created.id, 'targetStock', 0);
            updateOrderLineField(created.id, 'packaging', created.packaging);
          });
          result.updates.forEach(update => updateOrderLineField(update.id, 'packaging', update.packaging));
          result.removals.forEach(removed => deleteOrderLineForProduct(removed.id));
        },
        saveTemplate: () => setOrderTemplatesBySupplier(prev => ({ ...prev, [supplierId]: result.linkedRows })),
        openNewProducts: () => openNewRatioProducts(supplierId, result.productIdsToOpen),
        rememberColumnRoles: () => saveStoredColumnMapping(supplierId, buildStoredMapping(review.pending.headerTexts, review.roles)),
      },
    });

    if ('stage' in outcome) {
      const failure = outcome;
      const message = failure.stage === 'journal'
        ? `Rien n’a été enregistré : ${failure.message} Réessaie.`
        : `L’enregistrement s’est arrêté à l’étape « ${failure.step} » (${failure.message}). La trame n’est peut-être enregistrée qu’en partie : rouvre-la et vérifie avant de continuer.`;
      setReview(current => (current ? { ...current, saving: false, error: message } : current));
      showToast(`✗ ${message}`, 'error');
      return;
    }

    const details = `${result.creations.length} nouveau(x), ${result.updates.length} modifié(s), ${result.removals.length} retiré(s).`;
    setReview(null);
    setPendingImport(null);
    disposeRasterSession();
    setStep('done');
    enterSavedSupplier(supplierId as SupplierId, result.linkedRows);
    onSaved(details);
    showToast(`✓ Trame enregistrée : ${details}`, 'success');
  };

  return {
    targetPrompt,
    review,
    fileInputRef,
    step,
    statusLabel,
    analysisProgress,
    pendingImport,
    isProcessing,
    handleFile,
    changeColumnRole,
    confirmImport,
    onFileInputChange,
    rejectRecognizedSupplier,
    chooseImportSupplier,
    importForRecognizedSupplier,
    chooseAnotherPdf,
    cancelImport,
    editColumnsBeforeImport,
    showAllSuppliers,
    chooseLink,
    acceptProposals,
    skipLines,
    setKeep,
    setSkippedChecked,
    applyDefaultRemovals,
    saveReview,
  };
};
