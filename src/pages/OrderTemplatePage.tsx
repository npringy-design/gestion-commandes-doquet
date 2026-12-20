// =============================================================
// pages/OrderTemplatePage.tsx
// Page « Trames de commande » : conteneur léger qui choisit l'écran à afficher.
//  - écran 1 (TemplateSupplierList) : importer un PDF, choisir le fournisseur ;
//  - écran 3 (TemplateSupplierEditor) : la trame d'un fournisseur.
// La lecture du PDF, l'import, le tableau de travail et l'enregistrement des produits sont dans
// `hooks/` ; les écrans sont dans `components/orderTemplate/`.
// =============================================================

import React, { useCallback, useMemo, useState } from 'react';
import { SupplierId, View } from '../constants';
import AppNavTile from '../components/AppNavTile';
import { useAuth } from '../auth/AuthProvider';
import { canAccessRatiosPage } from '../lib/permissions';
import { OrderLineField, OrderLineState, OrderTemplateRow, OrderTemplatesBySupplier, SupplierConfig } from '../types';
import { ProductWithHistory } from '../data';
import { useTemplateWorkingTable, makeTemplateRowId } from '../hooks/useTemplateWorkingTable';
import { useTemplateImportRestore } from '../hooks/useTemplateImportRestore';
import { useOrderTemplateImportFlow } from '../hooks/useOrderTemplateImportFlow';
import TemplateSupplierList from '../components/orderTemplate/TemplateSupplierList';
import TemplateImportReview from '../components/orderTemplate/TemplateImportReview';
import TemplateSupplierEditor from '../components/orderTemplate/TemplateSupplierEditor';
import type { ImportQualityReport } from '../components/orderTemplate/orderTemplateTypes';
import TemplateChoiceDialog from '../components/TemplateChoiceDialog';
import {
  createProductForAddedRow,
  getProductRemovedWithRow,
  getOrderTemplateSupplierOptions,
  mergeTemplateProductChanges,
} from '../utils/orderTemplateCatalog';
import { clearSupplierTemplate, getTemplateSupplierStatus, sortTemplateSupplierStatuses } from '../utils/orderTemplateSupplierStatus';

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
  orderLineStates: Record<string, OrderLineState | undefined>;
  deleteOrderLineForProduct: (productId: string) => void;
}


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
  orderLineStates,
  deleteOrderLineForProduct,
}) => {
  const { profile } = useAuth();
  const canImport = canAccessRatiosPage(profile);
  const [importQualityReport, setImportQualityReport] = useState<ImportQualityReport | null>(null);
  // Lignes importées à contrôler, surlignées dans le tableau. Non persisté.
  const [flaggedRowIds, setFlaggedRowIds] = useState<Set<string>>(() => new Set());
  const [flaggedRowReasons, setFlaggedRowReasons] = useState<Record<string, string[]>>({});
  const supplierOptions = useMemo(
    () => getOrderTemplateSupplierOptions(supplierConfigs),
    [supplierConfigs]
  );
  const [isDragging, setIsDragging] = useState(false);
  const supplierStatuses = useMemo(() => sortTemplateSupplierStatuses(supplierOptions.map(config => (
    getTemplateSupplierStatus({ supplierId: config.id, products, templatesBySupplier: orderTemplatesBySupplier })
  ))), [orderTemplatesBySupplier, products, supplierOptions]);
  const supplierNameOf = (supplierId: string): string => supplierConfigs[supplierId]?.name || supplierId;


  const templateSupplierIds = useMemo(
    () => supplierOptions.map(config => config.id),
    [supplierOptions],
  );

  const resetImportDisplay = useCallback(() => {
    setImportQualityReport(null);
    setFlaggedRowIds(new Set());
    setFlaggedRowReasons({});
  }, []);

  const {
    selectedSupplierId,
    userEditedTemplateRef,
    enterSavedSupplier,
    openSupplierTemplate,
    closeSupplierTemplate,
  } = useTemplateWorkingTable({
    supplierOptions,
    templateSupplierIds,
    canImport,
    supabaseLoaded,
    orderTemplateRows,
    setOrderTemplateRows,
    orderTemplatesBySupplier,
    setOrderTemplatesBySupplier,
    products,
    setProducts,
    updateOrderLineField,
    onResetImportDisplay: resetImportDisplay,
  });

  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const {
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
    setKeep, setSkippedChecked, applyDefaultRemovals,
    saveReview,
  } = useOrderTemplateImportFlow({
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
    onSaved: (message) => { resetImportDisplay(); setSavedNotice(message); },
  });

  const [choicePrompt, setChoicePrompt] = useState<
    { kind: 'row'; rowId: string; productId: string; productName: string } | null
  >(null);

  // « Vider la trame » depuis la liste : fournisseur en attente de confirmation.
  const [clearingSupplierId, setClearingSupplierId] = useState('');
  const clearingProductCount = supplierStatuses.find(status => status.supplierId === clearingSupplierId)?.productCount ?? 0;

  const restore = useTemplateImportRestore({
    canImport,
    supabaseLoaded,
    supplierId: selectedSupplierId,
    products,
    setProducts,
    setOrderTemplatesBySupplier,
    orderLineStates,
    updateOrderLineField,
    deleteOrderLineForProduct,
    enterSavedSupplier,
    onRestored: () => setSavedNotice(null),
  });

  const updateRow = (id: string, field: keyof Omit<OrderTemplateRow, 'id'>, value: string) => {
    setOrderTemplateRows((prev) => prev.map((row) => (row.id === id ? { ...row, [field]: value } : row)));
  };

  // Retire des produits du catalogue (Calcul vente ratio).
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
    if (productToRemove) {
      removeCatalogProducts([productToRemove]);
      deleteOrderLineForProduct(productToRemove.id);
      restore.forgetProduct(selectedSupplierId, productToRemove.id);
    }
    setOrderTemplateRows((prev) => prev.filter((row) => row.id !== id));
  };

  // La trame est la source de Calcul vente ratio : supprimer une ligne supprime son produit, après confirmation.
  const deleteRow = (id: string) => {
    const linkedProduct = selectedSupplierId
      ? getProductRemovedWithRow(orderTemplateRows, id, products, selectedSupplierId)
      : undefined;
    if (linkedProduct) {
      setChoicePrompt({ kind: 'row', rowId: id, productId: linkedProduct.id, productName: linkedProduct.name });
      return;
    }
    performDeleteRow(id);
  };

  // « Vider la trame » : tous les produits du fournisseur sont supprimés, comme « Tout retirer » à l'import.
  const clearSupplier = (supplierId: string) => {
    if (!canImport) return;
    const removals = products.filter(product => String(product.supplierId || '') === supplierId);
    setProducts(prev => mergeTemplateProductChanges({ products: prev, updates: [], creations: [], removals, supplierId }));
    removals.forEach(product => deleteOrderLineForProduct(product.id));
    setOrderTemplatesBySupplier(prev => clearSupplierTemplate(prev, supplierId));
    restore.forgetSupplier(supplierId);
  };

  const addEmptyRow = () => {
    setOrderTemplateRows((prev) => [...prev, { id: makeTemplateRowId(), origin: 'manual', article: '', storageUnit: '', packagingUnit: '' }]);
  };

  const commitArticle = (rowId: string) => {
    if (!canImport || !selectedSupplierId) return;
    const added = createProductForAddedRow({
      rows: orderTemplateRows,
      rowId,
      products,
      supplierId: selectedSupplierId,
      makeProductId: () => `custom-${Date.now()}-${rowId}`,
    });
    if (!added) return;
    userEditedTemplateRef.current = true;
    setOrderTemplateRows(added.rows);
    const { creation } = added;
    if (!creation) return;
    setProducts(prev => mergeTemplateProductChanges({
      products: prev, updates: [], creations: [creation], removals: [], supplierId: selectedSupplierId,
    }));
    updateOrderLineField(creation.id, 'stock', 0);
    updateOrderLineField(creation.id, 'upcomingDelivery', 0);
    updateOrderLineField(creation.id, 'targetStock', 0);
    updateOrderLineField(creation.id, 'packaging', creation.packaging);
    openNewRatioProducts(selectedSupplierId, [creation.id]);
  };

  const onDropFile = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    setIsDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file && canImport && !isProcessing) void handleFile(file);
  };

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

          {!selectedSupplierId && review && (
            <TemplateImportReview
              review={review}
              supplierProducts={products.filter(product => String(product.supplierId || '') === review.supplierId)}
              supplierNameOf={supplierNameOf}
              onChooseLink={chooseLink}
              onAcceptProposals={acceptProposals}
              onSkipLines={skipLines}
              onSetKeep={setKeep}
              onSetSkippedChecked={setSkippedChecked}
              onApplyDefaultKeeps={applyDefaultRemovals}
              onNotThisSupplier={rejectRecognizedSupplier}
              onEditColumns={editColumnsBeforeImport}
              onCancel={cancelImport}
              onSave={() => { void saveReview(); }}
            />
          )}

          {!selectedSupplierId && !review && (
            <TemplateSupplierList
              canImport={canImport}
              isProcessing={isProcessing}
              step={step}
              statusLabel={statusLabel}
              analysisProgress={analysisProgress}
              fileInputRef={fileInputRef}
              onFileInputChange={onFileInputChange}
              onDropFile={onDropFile}
              isDragging={isDragging}
              setIsDragging={setIsDragging}
              pendingImport={pendingImport}
              targetPrompt={targetPrompt}
              supplierOptions={supplierOptions}
              supplierStatuses={supplierStatuses}
              supplierNameOf={supplierNameOf}
              onOpenSupplier={(supplierId) => openSupplierTemplate(supplierId as SupplierId)}
              onClearSupplier={setClearingSupplierId}
              onChangeRole={changeColumnRole}
              onConfirmColumns={confirmImport}
              onCancelImport={cancelImport}
              onImportRecognized={importForRecognizedSupplier}
              onChooseSupplier={(supplierId) => chooseImportSupplier(supplierId as SupplierId)}
              onShowAllSuppliers={showAllSuppliers}
              onChooseAnotherPdf={chooseAnotherPdf}
              onEditColumns={editColumnsBeforeImport}
            />
          )}

          {selectedSupplierId && (
            <TemplateSupplierEditor
              key={selectedSupplierId}
              canImport={canImport}
              savedNotice={savedNotice}
              orderTemplateRows={orderTemplateRows}
              importQualityReport={importQualityReport}
              flaggedRowIds={flaggedRowIds}
              flaggedRowReasons={flaggedRowReasons}
              onRestorePrevious={restore.canRestore ? restore.askRestore : undefined}
              onArticleCommit={commitArticle}
              onUpdateRow={updateRow}
              onDeleteRow={deleteRow}
              onAddRow={addEmptyRow}
            />
          )}
        </main>
      </div>
      {choicePrompt?.kind === 'row' && (
        <TemplateChoiceDialog
          title="Supprimer la ligne"
          message={`« ${choicePrompt.productName} » disparaîtra de la trame et de Vente ratio. Ses ventes et ses ratios sont effacés définitivement.`}
          onClose={() => setChoicePrompt(null)}
          actions={[
            {
              label: 'Supprimer le produit',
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
      {clearingSupplierId !== '' && (
        <TemplateChoiceDialog
          title={`Vider la trame de ${supplierNameOf(clearingSupplierId)} ?`}
          message={`Les ${clearingProductCount} produits disparaîtront de la trame et de Vente ratio. Leurs ventes et leurs ratios sont effacés définitivement.`}
          onClose={() => setClearingSupplierId('')}
          actions={[
            {
              label: 'Vider la trame',
              variant: 'dangerOutline',
              onClick: () => {
                const supplierId = clearingSupplierId;
                setClearingSupplierId('');
                clearSupplier(supplierId);
              },
            },
            { label: 'Annuler', variant: 'cancel', onClick: () => setClearingSupplierId('') },
          ]}
        />
      )}
      {restore.confirming && (
        <TemplateChoiceDialog
          title="Revenir à la trame d’avant"
          message={restore.message}
          onClose={restore.cancelRestore}
          actions={[
            { label: 'Revenir à la trame d’avant', variant: 'dangerOutline', onClick: restore.confirmRestore },
            { label: 'Annuler', variant: 'cancel', onClick: restore.cancelRestore },
          ]}
        />
      )}
    </div>
  );
};

export default OrderTemplatePage;
