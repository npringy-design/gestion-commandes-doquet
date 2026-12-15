// =============================================================
// hooks/useTemplateWorkingTable.ts
// Tableau de travail de la trame ouverte (écran « Trame d'un fournisseur ») : ouverture sans écriture,
// enregistrement automatique des corrections, écriture au démontage et au retour. La trame ouverte est
// propre à la page : elle ne dépend pas de l'onglet fournisseur partagé avec Calcul vente ratio.
// =============================================================

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { SupplierId } from '../constants';
import type { OrderLineField, OrderTemplateRow, OrderTemplatesBySupplier, SupplierConfig } from '../types';
import type { ProductWithHistory } from '../data';
import { stableStringify } from './appStateSyncModel';
import { declareReadOnlyAppStateValue } from '../utils/appStateWriteGuard';
import {
  getLinkedTemplateProductUpdates,
  linkTemplateRowsToExistingProducts,
  resolveTemplateRowsForSupplier,
  shouldMigrateLegacyTemplate,
} from '../utils/orderTemplateCatalog';

export const makeTemplateRowId = () => `row_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
const TEMPLATE_AUTO_SAVE_DELAY_MS = 400;


// Affiche des lignes relues (trame du fournisseur) sans les écrire en base.
const declareTemplateRowsReadOnly = (rows: OrderTemplateRow[]): string => {
  const signature = stableStringify(rows);
  declareReadOnlyAppStateValue('orderTemplateRows', signature);
  return signature;
};

interface WorkingTableOptions {
  supplierOptions: SupplierConfig[];
  templateSupplierIds: string[];
  canImport: boolean;
  supabaseLoaded: boolean;
  orderTemplateRows: OrderTemplateRow[];
  setOrderTemplateRows: React.Dispatch<React.SetStateAction<OrderTemplateRow[]>>;
  orderTemplatesBySupplier: OrderTemplatesBySupplier;
  setOrderTemplatesBySupplier: React.Dispatch<React.SetStateAction<OrderTemplatesBySupplier>>;
  products: ProductWithHistory[];
  setProducts: React.Dispatch<React.SetStateAction<ProductWithHistory[]>>;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
  // Efface l'affichage du dernier import (rapport de lecture, lignes surlignées).
  onResetImportDisplay: () => void;
}

export const useTemplateWorkingTable = ({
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
  onResetImportDisplay,
}: WorkingTableOptions) => {
  // Trame ouverte (écran « Trame d'un fournisseur »). Propre à cette page : elle ne dépend pas de
  // l'onglet fournisseur partagé avec Calcul vente ratio.
  const [openedSupplierId, setOpenedSupplierId] = useState<SupplierId | ''>('');
  const selectedSupplierId: SupplierId | '' = supplierOptions.some((config) => config.id === openedSupplierId) ? openedSupplierId : '';
  // Fournisseur auquel appartient le tableau de travail affiché. Tant qu'il ne
  // correspond pas au fournisseur sélectionné, rien n'est enregistré.
  const [hydratedSupplierId, setHydratedSupplierId] = useState<SupplierId | ''>('');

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
  const enterSupplier = useCallback((supplierId: SupplierId) => {
    userEditedTemplateRef.current = false;
    const resolvedRows = resolveTemplateRowsForSupplier(orderTemplatesBySupplier, products, supplierId);
    baselineSignatureRef.current = declareTemplateRowsReadOnly(resolvedRows);
    setOrderTemplateRows(resolvedRows);
    setOpenedSupplierId(supplierId);
    setHydratedSupplierId(supplierId);
  }, [orderTemplatesBySupplier, products, setOrderTemplateRows]);

  // Ouvre la trame qui vient d'être enregistrée par l'import : ses lignes sont déjà en base, la signature de
  // départ est donc la leur et l'enregistrement automatique n'écrit rien tant que rien n'est modifié.
  const enterSavedSupplier = useCallback((supplierId: SupplierId, rows: OrderTemplateRow[]) => {
    userEditedTemplateRef.current = false;
    baselineSignatureRef.current = declareTemplateRowsReadOnly(rows);
    setOrderTemplateRows(rows);
    setOpenedSupplierId(supplierId);
    setHydratedSupplierId(supplierId);
  }, [setOrderTemplateRows]);

  const openSupplierTemplate = useCallback((supplierId: SupplierId) => {
    onResetImportDisplay();
    enterSupplier(supplierId);
  }, [enterSupplier, onResetImportDisplay]);

  const closeSupplierTemplate = useCallback(() => {
    if (selectedSupplierId && isTemplateDirty()) {
      const linkedCurrentRows = linkTemplateRowsToExistingProducts(orderTemplateRows, products, selectedSupplierId);
      setOrderTemplatesBySupplier(prev => ({ ...prev, [selectedSupplierId]: linkedCurrentRows }));
    }
    userEditedTemplateRef.current = false;
    baselineSignatureRef.current = null;
    setOpenedSupplierId('');
    setHydratedSupplierId('');
    onResetImportDisplay();
  }, [onResetImportDisplay, orderTemplateRows, products, selectedSupplierId, setOrderTemplatesBySupplier]);

  return {
    selectedSupplierId,
    userEditedTemplateRef,
    enterSupplier,
    enterSavedSupplier,
    openSupplierTemplate,
    closeSupplierTemplate,
  };
};
