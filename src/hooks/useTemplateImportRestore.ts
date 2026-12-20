// « Revenir à la trame d'avant » pour la trame ouverte : lit le journal du dernier import, demande
// confirmation, puis remet produits, états de commande et trame. Le journal est vidé ensuite.
import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { useToast } from '../components/Toast';
import type { SupplierId } from '../constants';
import type { OrderLineField, OrderLineState, OrderTemplateRow, OrderTemplatesBySupplier } from '../types';
import type { ProductWithHistory } from '../data';
import { buildTemplateRowsFromProducts } from '../utils/orderTemplateCatalog';
import { getImportJournalKey, type ImportJournal } from '../utils/orderTemplateImportJournal';
import {
  getOrderLineRestores,
  parseImportJournal,
  purgeFromImportJournal,
  restoreProducts,
  restoreTemplates,
  summarizeRestore,
} from '../utils/orderTemplateImportRestore';
import { readJournalValue, writeJournalValue } from '../utils/orderTemplateJournalStore';

interface RestoreOptions {
  canImport: boolean;
  supabaseLoaded: boolean;
  supplierId: SupplierId | '';
  products: ProductWithHistory[];
  setProducts: Dispatch<SetStateAction<ProductWithHistory[]>>;
  setOrderTemplatesBySupplier: Dispatch<SetStateAction<OrderTemplatesBySupplier>>;
  orderLineStates: Record<string, OrderLineState | undefined>;
  updateOrderLineField: (productId: string, field: OrderLineField, value: number | '') => void;
  deleteOrderLineForProduct: (productId: string) => void;
  enterSavedSupplier: (supplierId: SupplierId, rows: OrderTemplateRow[]) => void;
  onRestored: () => void;
}

export const useTemplateImportRestore = ({
  canImport, supabaseLoaded, supplierId, products, setProducts, setOrderTemplatesBySupplier, orderLineStates,
  updateOrderLineField, deleteOrderLineForProduct, enterSavedSupplier, onRestored,
}: RestoreOptions) => {
  const { showToast } = useToast();
  const [loaded, setLoaded] = useState<ImportJournal | null>(null);
  const [confirming, setConfirming] = useState(false);
  const journal = canImport && loaded && loaded.supplierId === supplierId ? loaded : null;

  useEffect(() => {
    setConfirming(false);
    setLoaded(null);
    if (!supplierId || !supabaseLoaded) return undefined;
    let active = true;
    void readJournalValue(supplierId).then(value => {
      if (active) setLoaded(parseImportJournal(value, supplierId));
    });
    return () => { active = false; };
  }, [supplierId, supabaseLoaded]);

  // Journal vidé : plus de retour possible pour ce fournisseur, et plus de copie de ses produits.
  const forgetSupplier = (target: string) => {
    const emptied = { version: 1, supplierId: target, restoredAt: new Date().toISOString() };
    void writeJournalValue(getImportJournalKey(target), emptied, emptied.restoredAt);
  };

  const forgetProduct = (target: string, productId: string) => {
    void readJournalValue(target).then(value => {
      const current = parseImportJournal(value, target);
      if (!current) return;
      const purged = purgeFromImportJournal(current, [productId]);
      setLoaded(purged);
      void writeJournalValue(getImportJournalKey(target), purged, new Date().toISOString());
    });
  };

  const confirmRestore = () => {
    if (!journal || !supplierId) return;
    const restored = restoreProducts(products, journal);
    const created = new Set(journal.createdProductIds);
    setProducts(prev => restoreProducts(prev, journal));
    getOrderLineRestores(products, journal).forEach(item => updateOrderLineField(item.productId, item.field, item.value));
    products.filter(product => created.has(product.id)).forEach(product => deleteOrderLineForProduct(product.id));
    setOrderTemplatesBySupplier(prev => restoreTemplates(prev, journal));
    enterSavedSupplier(supplierId, journal.previousRows ?? buildTemplateRowsFromProducts(restored, supplierId));
    setLoaded(null);
    setConfirming(false);
    onRestored();
    showToast('✓ Trame d’avant rétablie', 'success');
    forgetSupplier(supplierId);
  };

  let message = '';
  if (journal) {
    const summary = summarizeRestore(products, orderLineStates, journal);
    message = `Import du ${new Date(journal.importedAt).toLocaleString('fr-FR')}. Les modifications faites sur cette trame depuis seront perdues. ${summary.createdCount} produit(s) créé(s) par cet import seront supprimés.`;
    if (summary.createdWithDataCount > 0) {
      message += ` Attention : ${summary.createdWithDataCount} d’entre eux ont déjà reçu des données (ventes, liaisons ou stock).`;
    }
  }

  return {
    canRestore: journal !== null,
    confirming: confirming && journal !== null,
    message,
    askRestore: () => setConfirming(true),
    cancelRestore: () => setConfirming(false),
    confirmRestore,
    forgetSupplier,
    forgetProduct,
  };
};
