import { useCallback, type Dispatch, type SetStateAction } from 'react';
import { ProductWithHistory } from '../data';
import { SupplierId } from '../constants';
import { OrderLineField } from '../types';
import { getSupplierIdForResetView, getSupplierIdForView } from './appStateHelpers';
import { sortVisibleItemsAlphabetically } from '../utils/productOrder';

type Setter<T> = Dispatch<SetStateAction<T>>;

interface UseProductActionsParams {
  products: ProductWithHistory[];
  view: string;
  ratioTab: SupplierId;
  setProducts: Setter<ProductWithHistory[]>;
  setShowResetConfirm: Setter<boolean>;
  showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
}

export const useProductActions = ({
  products,
  view,
  ratioTab,
  setProducts,
  setShowResetConfirm,
  showToast,
  updateOrderLineField,
}: UseProductActionsParams) => {
  // stock/upcomingDelivery/targetStock/packaging vivent désormais dans
  // order_line_states (une ligne par produit) : plus d'écriture dans le
  // blob `products`, pour éviter qu'une session périmée n'écrase en bloc
  // les modifications faites depuis un autre appareil.
  const updateProductValue = useCallback((
    id: string,
    field: 'stock' | 'upcomingDelivery' | 'targetStock' | 'packaging',
    value: string,
  ) => {
    const val: number | '' = value === '' ? '' : Number(value);
    updateOrderLineField(id, field, val);
  }, [updateOrderLineField]);

  const performReset = useCallback(() => {
    const supplierId = getSupplierIdForResetView(view);
    if (!supplierId) return;
    products
      .filter((p) => p.supplierId === supplierId)
      .forEach((p) => {
        updateOrderLineField(p.id, 'stock', '');
        updateOrderLineField(p.id, 'upcomingDelivery', '');
        updateOrderLineField(p.id, 'realOrder', '');
      });
    setShowResetConfirm(false);
  }, [products, setShowResetConfirm, updateOrderLineField, view]);

  const addNewProduct = useCallback(() => {
    const supplierId = getSupplierIdForView(view, ratioTab);
    const newProd: ProductWithHistory = {
      id: `custom-${Date.now()}`,
      supplierId,
      name: 'NOUVEAU PRODUIT',
      searchName: '',
      packaging: 1,
      defaultMargin: 0,
      salesHistory: {},
    };
    // Un produit ajouté à la main va en fin de liste (ordre écrit dans ratioProductOrder).
    setProducts((prev) => [...prev, newProd]);
  }, [ratioTab, setProducts, view]);

  const sortProductsAlphabetically = useCallback((visibleIds: string[]) => {
    setProducts(prev => sortVisibleItemsAlphabetically(prev, visibleIds));
  }, [setProducts]);

  // Renommer ne déplace jamais le produit : l'ordre de Calcul vente ratio vient de la trame,
  // et un produit ajouté à la main reste en fin de liste.
  const handleNameChange = useCallback((id: string, newName: string) => {
    setProducts((prev) => prev.map((p) => (p.id === id ? { ...p, name: newName } : p)));
  }, [setProducts]);

  const updateSearchName = useCallback((id: string, searchName: string) => {
    const normalizedSearchName = searchName.trim().toLowerCase();

    setProducts((prev) => {
      const currentProduct = prev.find((p) => p.id === id);
      if (!currentProduct) return prev;

      const duplicateOnSameSupplier = normalizedSearchName.length > 0 && prev.some((p) => (
        p.id !== id &&
        p.supplierId === currentProduct.supplierId &&
        p.searchName.trim().toLowerCase() === normalizedSearchName
      ));

      if (duplicateOnSameSupplier) {
        showToast('Ce mapping existe déjà pour ce fournisseur.', 'info');
        return prev;
      }

      return prev.map((p) => (p.id === id ? { ...p, searchName } : p));
    });
  }, [setProducts, showToast]);

  const updateImportDivisor = useCallback((id: string, val: string) => {
    const normalized: number | '' = val === '' ? '' : Number(val);
    setProducts((prev) => prev.map((p) => (
      p.id === id ? { ...p, importDivisor: normalized } : p
    )));
  }, [setProducts]);

  return {
    updateProductValue,
    performReset,
    addNewProduct,
    sortProductsAlphabetically,
    handleNameChange,
    updateSearchName,
    updateImportDivisor,
  };
};
