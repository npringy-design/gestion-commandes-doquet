// =============================================================
// hooks/useTemplateProductSave.ts
// Enregistrement des produits de la trame ouverte (création, mise à jour, retrait, reprise d'historique).
// Remplacé par l'enregistrement unique de l'écran de vérification (lot 3 puis lot 4 de la refonte).
// =============================================================

import React, { useCallback, useState } from 'react';
import { useToast } from '../components/Toast';
import type { SupplierId } from '../constants';
import type { OrderLineField, OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import type { ProductWithHistory } from '../data';
import {
  keepRemovedProductsInTemplate,
  mergeTemplateProductChanges,
  synchronizeOrderTemplateProducts,
  type OrderTemplateSyncResult,
} from '../utils/orderTemplateCatalog';
import {
  analyzeTemplateChanges,
  type HistoryTransfer,
  type TemplateChangeAnalysis,
} from '../utils/templateHistoryTransfer';

interface ProductSaveOptions {
  canImport: boolean;
  selectedSupplierId: SupplierId | '';
  orderTemplateRows: OrderTemplateRow[];
  setOrderTemplateRows: React.Dispatch<React.SetStateAction<OrderTemplateRow[]>>;
  setOrderTemplatesBySupplier: React.Dispatch<React.SetStateAction<OrderTemplatesBySupplier>>;
  products: ProductWithHistory[];
  setProducts: React.Dispatch<React.SetStateAction<ProductWithHistory[]>>;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
  openNewRatioProducts: (supplierId: string, productIds: string[]) => void;
}

export const useTemplateProductSave = ({
  canImport,
  selectedSupplierId,
  orderTemplateRows,
  setOrderTemplateRows,
  setOrderTemplatesBySupplier,
  products,
  setProducts,
  updateOrderLineField,
  openNewRatioProducts,
}: ProductSaveOptions) => {
  const { showToast } = useToast();
  const [savePlan, setSavePlan] = useState<{
    result: OrderTemplateSyncResult;
    analysis: TemplateChangeAnalysis;
  } | null>(null);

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

  return { savePlan, setSavePlan, commitTemplateSave, handleCreateProducts };
};
