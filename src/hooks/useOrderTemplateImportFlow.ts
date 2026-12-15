// =============================================================
// hooks/useOrderTemplateImportFlow.ts
// Import d'un PDF de trame : lecture, reconnaissance du fournisseur, confirmation ou choix du
// fournisseur, puis ouverture de la trame du fournisseur retenu. Le fournisseur est décidé ici et
// transmis explicitement : il ne dépend jamais de l'onglet partagé avec Calcul vente ratio.
// =============================================================

import { useCallback, useState } from 'react';
import { useToast } from '../components/Toast';
import type { SupplierId } from '../constants';
import type { OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import type { ProductWithHistory } from '../data';
import {
  buildStoredMapping,
  saveStoredColumnMapping,
  type ColumnRole,
} from '../utils/orderTemplateColumnRoles';
import { extractTemplateRows } from '../utils/orderTemplateRowExtraction';
import { resolveImportTarget } from '../utils/orderTemplateImportTarget';
import type { ImportedTemplateLine } from '../utils/orderTemplateProductMatching';
import { readImportLines, useOrderTemplatePdfImport } from './useOrderTemplatePdfImport';
import { makeTemplateRowId } from './useTemplateWorkingTable';
import type {
  ImportQualityReport,
  ImportTargetPrompt,
  PendingImport,
} from '../components/orderTemplate/orderTemplateTypes';

interface ImportFlowOptions {
  canImport: boolean;
  templateSupplierIds: string[];
  products: ProductWithHistory[];
  orderTemplatesBySupplier: OrderTemplatesBySupplier;
  enterSupplier: (supplierId: SupplierId, importedRows?: OrderTemplateRow[]) => void;
  setImportQualityReport: (report: ImportQualityReport | null) => void;
  setFlaggedRowIds: (ids: Set<string>) => void;
  setFlaggedRowReasons: (reasons: Record<string, string[]>) => void;
  resetImportDisplay: () => void;
}

export const useOrderTemplateImportFlow = ({
  canImport,
  templateSupplierIds,
  products,
  orderTemplatesBySupplier,
  enterSupplier,
  setImportQualityReport,
  setFlaggedRowIds,
  setFlaggedRowReasons,
  resetImportDisplay,
}: ImportFlowOptions) => {
  const { showToast } = useToast();
  const [targetPrompt, setTargetPrompt] = useState<ImportTargetPrompt | null>(null);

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
      id: makeTemplateRowId(),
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

  const recognitionInput = useCallback((lines: ImportedTemplateLine[], rejected: string[] = []) => ({
    lines,
    supplierIds: templateSupplierIds,
    products,
    templatesBySupplier: orderTemplatesBySupplier,
    rejectedSupplierIds: rejected,
  }), [orderTemplatesBySupplier, products, templateSupplierIds]);

  // Colonnes arrêtées : on reconnaît le fournisseur, puis on le fait confirmer ou choisir.
  const routeImport = useCallback((pending: PendingImport, roles: ColumnRole[], unmatchedPages: number[] = []) => {
    const lines = readImportLines(pending, roles);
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
  }, [importWithRoles, recognitionInput]);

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
    onStart: resetImportDisplay,
    onRolesReady: routeImport,
  });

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

  return {
    targetPrompt,
    setTargetPrompt,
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
    finishImport,
    rejectRecognizedSupplier,
    chooseImportSupplier,
    chooseAnotherPdf,
    cancelImport,
    editColumnsBeforeImport,
  };
};
