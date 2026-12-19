// =============================================================
// hooks/useOrderTemplatePdfImport.ts
// Lecture du PDF d'une trame de commande (bon de préparation, bon de commande) de n'importe quel
// fournisseur : article, unité de stockage et conditionnement de chaque produit.
//
// Flux déterministe, sans IA ni API externe :
//  1. texte natif pdf.js, orientation de la page, grille tracée dans le PDF ou colonnes détectées
//     par les espaces ;
//  2. PDF scanné (moins de 20 caractères de texte natif) : mots lus par OCR Tesseract, mêmes
//     colonnes, confirmation toujours obligatoire ;
//  3. rôle de chaque colonne proposé, confirmé par l'utilisateur quand il est ambigu ;
//  4. valeurs recopiées telles quelles ; les lignes douteuses sont signalées, jamais corrigées.
// Le hook ne connaît pas le fournisseur : il rend les colonnes arrêtées à `onRolesReady`.
// =============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { useToast } from '../components/Toast';
import type { TableLayout } from '../utils/pdfTableLayout';
import {
  NATIVE_TEXT_MIN_CHARS,
  buildPageLayouts,
  findUnreadPages,
  readNativePages,
  readScannedPages,
} from '../utils/orderTemplatePdfSource';
import {
  getNonEmptyColumnIndexes,
  getPreviewRows,
  loadStoredColumnMapping,
  suggestColumnRoles,
  type ColumnRole,
} from '../utils/orderTemplateColumnRoles';
import { collectStoredRoleSets } from '../utils/orderTemplateImportTarget';
import { recognizeTemplateSupplier, type SupplierRecognitionInput } from '../utils/orderTemplateSupplierRecognition';
import type { ImportedTemplateLine } from '../utils/orderTemplateProductMatching';
import { extractTemplateRows } from '../utils/orderTemplateRowExtraction';
import { createRasterScanSession, type RasterProgress, type RasterSession } from '../utils/orderTemplateRasterScan';
import { validateImportFile } from '../utils/importFileValidation';
import {
  IMPORT_PROCESSING_TIMEOUTS,
  throwIfImportAborted,
  toSafeImportErrorMessage,
  withImportTimeout,
} from '../utils/importProcessing';
import type { PendingImport, ProcessingStep } from '../components/orderTemplate/orderTemplateTypes';

GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

// Lignes lues avec ces rôles, pour reconnaître le fournisseur.
export const readImportLines = (pending: PendingImport, roles: ColumnRole[]): ImportedTemplateLine[] => (
  extractTemplateRows(pending.layouts, roles, pending.headerTexts).rows.map(row => ({
    article: row.article,
    code: row.code || undefined,
    storageUnit: row.storageUnit,
    packagingUnit: row.packagingUnit,
  }))
);

interface PdfImportOptions {
  canImport: boolean;
  templateSupplierIds: string[];
  recognitionInput: (lines: ImportedTemplateLine[], rejected?: string[]) => SupplierRecognitionInput;
  // Une nouvelle lecture commence : l'appelant efface ce qui restait de la précédente.
  onStart: () => void;
  // Colonnes arrêtées : le PDF est lu en entier avec ces rôles.
  onRolesReady: (pending: PendingImport, roles: ColumnRole[], unmatchedPages?: number[]) => void;
}

export const useOrderTemplatePdfImport = ({
  canImport,
  templateSupplierIds,
  recognitionInput,
  onStart,
  onRolesReady,
}: PdfImportOptions) => {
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
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null);
  const isProcessing = step === 'reading' || step === 'ocr';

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
    onStart();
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

      const layouts = rasterLayout ? [{ ...rasterLayout, pageNumber: 1 }] : buildPageLayouts(pages);
      const unreadPages = rasterLayout ? [] : findUnreadPages(pages, layouts);
      if (layouts.length === 0) {
        showToast('Aucun tableau reconnu dans ce PDF. Vérifie le fichier ou saisis la trame manuellement.', 'warning', { persistent: true });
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
          layouts, unreadPages, mode: reference.source, scanned: false, raster: false, suggestion, roles: [], headerTexts: suggestion.headerTexts,
          allSure: true, imported: false, editing: false, visibleColumns: [], previewRows: [],
        };
        const recognizedSet = storedRoleSets.find(set => (
          recognizeTemplateSupplier(recognitionInput(readImportLines(probe, set))).verdict === 'recognized'
        ));
        if (recognizedSet) storedRoles = recognizedSet;
      }
      const roles = storedRoles ?? suggestion.roles;
      const pending: PendingImport = {
        layouts,
        unreadPages,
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
        onRolesReady(pending, roles);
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
        ), 'error', { persistent: true });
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
  }, [canImport, disposeRasterSession, isProcessing, onRolesReady, onStart, recognitionInput, reportRasterProgress, showToast, templateSupplierIds]);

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
        const pending: PendingImport = {
          ...pendingImport, layouts: [{ ...result.first, pageNumber: 1 }, ...result.layouts], raster: false,
        };
        if (result.wordPages.length > 0) {
          showToast(
            `Page(s) ${result.wordPages.join(', ')} sans quadrillage détecté : lues par colonnes, à contrôler.`,
            'warning',
          );
        }
        setPendingImport(pending);
        onRolesReady(pending, roles, result.unmatchedPages);
        setStep('done');
      } catch (err) {
        showToast(toSafeImportErrorMessage(err, 'La lecture des pages suivantes a échoué.'), 'error', { persistent: true });
        setPendingImport(null);
        setStep('error');
      } finally {
        disposeRasterSession();
        setStatusLabel('');
        setAnalysisProgress(0);
      }
      return;
    }

    onRolesReady(pendingImport, pendingImport.roles);
    setStep('done');
  };

  const onFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    e.target.value = '';
  };

  return {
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
  };
};
