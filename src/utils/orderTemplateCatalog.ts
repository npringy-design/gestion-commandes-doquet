import type { ProductWithHistory } from '../data';
import type { OrderTemplateRow, SupplierConfig } from '../types';
import { cleanImportName, getAliasKeys } from './ratioImportNames';
import { transferProductHistory, type HistoryTransfer } from './templateHistoryTransfer';

// Ordre d'affichage choisi dans Paramètres fournisseurs (displayOrder) en
// priorité ; les fournisseurs sans ordre défini (nouveaux, ou migrés avant
// l'ajout de ce champ) sont placés après, triés par nom.
export const getOrderTemplateSupplierOptions = (
  supplierConfigs: Record<string, SupplierConfig>,
): SupplierConfig[] => Object.entries(supplierConfigs)
  .map(([supplierId, config]) => ({ ...config, id: config.id || supplierId }))
  .filter(config => !config.isArchived)
  .sort((left, right) => {
    const leftOrder = left.displayOrder ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = right.displayOrder ?? Number.MAX_SAFE_INTEGER;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
    return left.name.localeCompare(right.name, 'fr', { sensitivity: 'base' });
  });

export const normalizeTemplateProductName = (name: string) => name.replace(/\s+/g, ' ').trim();

export const normalizeTemplateProductKey = (supplierId: string, name: string) => (
  `${supplierId}::${normalizeTemplateProductName(name).toLowerCase()}`
);

// Extrait le premier nombre trouvé dans l'unité de conditionnement
// (ex: "carton x 24" -> 24, "colis x 2.8" / "colis x 2,8" -> 2.8),
// 1 par défaut si aucun nombre n'est présent.
export const parseTemplatePackagingQuantity = (packagingUnit: string): number => {
  const match = packagingUnit.match(/(\d+(?:[.,]\d+)?)/);
  return match ? parseFloat(match[1].replace(',', '.')) : 1;
};

export const buildTemplateRowsFromProducts = (
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateRow[] => products
  .filter(product => String(product.supplierId || '') === supplierId)
  .map(product => ({
    id: `template-${product.id}`,
    productId: product.id,
    origin: 'manual' as const,
    article: product.name,
    storageUnit: product.storageUnit || '',
    packagingUnit: product.packagingUnit
      || (Number(product.packaging || 0) > 1 ? `conditionnement x ${product.packaging}` : 'pièce'),
  }));

// Remet des lignes dans la trame à leur place d'origine : chaque ligne suit, dans l'ordre du
// catalogue du fournisseur, le produit qui la précède et qui figure déjà dans la trame ; sans
// prédécesseur dans la trame, elle prend la tête de la trame. Les lignes déjà présentes ne bougent pas.
export const insertRestoredTemplateRows = (
  rows: OrderTemplateRow[],
  restoredRows: OrderTemplateRow[],
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateRow[] => {
  const catalogOrder = products
    .filter(product => String(product.supplierId || '') === supplierId)
    .map(product => product.id);
  const restoredByProductId = new Map(
    restoredRows.filter(row => row.productId).map(row => [row.productId as string, row]),
  );
  const result = [...rows];
  const unplaced = restoredRows.filter(row => !row.productId || !catalogOrder.includes(row.productId));
  catalogOrder.forEach((productId, index) => {
    const restored = restoredByProductId.get(productId);
    if (!restored || result.some(row => row.productId === productId)) return;
    let insertAt = 0;
    for (let previous = index - 1; previous >= 0; previous -= 1) {
      const previousRowIndex = result.findIndex(row => row.productId === catalogOrder[previous]);
      if (previousRowIndex >= 0) { insertAt = previousRowIndex + 1; break; }
    }
    result.splice(insertAt, 0, restored);
  });
  return [...result, ...unplaced];
};

// Produits que l'utilisateur garde au lieu de les supprimer à l'enregistrement : ils quittent la liste
// des suppressions et leurs lignes reviennent dans la trame, à leur place d'origine.
export const keepRemovedProductsInTemplate = (
  result: OrderTemplateSyncResult,
  keptProductIds: string[],
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateSyncResult => {
  const kept = new Set(keptProductIds);
  const keptProducts = result.removals.filter(product => kept.has(product.id));
  if (keptProducts.length === 0) return result;
  return {
    ...result,
    removals: result.removals.filter(product => !kept.has(product.id)),
    linkedRows: insertRestoredTemplateRows(
      result.linkedRows,
      buildTemplateRowsFromProducts(keptProducts, supplierId),
      products,
      supplierId,
    ),
  };
};

// Lignes à afficher pour un fournisseur : sa trame enregistrée, sinon une trame
// reconstruite depuis ses produits. Jamais le tableau de travail en cours, qui
// peut appartenir à un autre fournisseur après un changement d'onglet ailleurs.
export const resolveTemplateRowsForSupplier = (
  catalog: Record<string, OrderTemplateRow[] | undefined>,
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateRow[] => {
  const savedRows = catalog[supplierId];
  // Une trame enregistrée vide (« Vider la trame », dernière ligne supprimée) est un
  // état voulu : seule une trame jamais enregistrée est reconstruite depuis les produits.
  const rows = Array.isArray(savedRows) ? savedRows : buildTemplateRowsFromProducts(products, supplierId);
  return rows.map(row => ({ ...row }));
};

// L'ancienne trame unique ne se migre que tant qu'aucun fournisseur n'a de
// trame enregistrée ; ensuite le tableau de travail ne doit plus être copié.
export const shouldMigrateLegacyTemplate = (
  catalog: Record<string, OrderTemplateRow[] | undefined>,
  supplierIds: string[],
): boolean => !supplierIds.some(supplierId => catalog[supplierId]?.length);

// Index des produits d'un fournisseur par alias d'import nettoyé. Un alias porté
// par plusieurs produits est ambigu : il n'est jamais utilisé pour rattacher une ligne.
// Un produit déjà reconnu par son nom dans une autre ligne de la trame est exclu.
const buildAliasIndex = (
  supplierId: string,
  supplierProducts: ProductWithHistory[],
  rows: OrderTemplateRow[],
): Map<string, ProductWithHistory> => {
  const rowKeys = new Set(rows.map(row => normalizeTemplateProductKey(supplierId, row.article)));
  const index = new Map<string, ProductWithHistory>();
  const ambiguous = new Set<string>();

  supplierProducts.forEach(product => {
    if (rowKeys.has(normalizeTemplateProductKey(supplierId, product.name))) return;
    getAliasKeys(product.searchName).forEach(key => {
      const known = index.get(key);
      if (known && known.id !== product.id) ambiguous.add(key);
      else index.set(key, product);
    });
  });
  ambiguous.forEach(key => index.delete(key));
  return index;
};

export const linkTemplateRowsToExistingProducts = (
  rows: OrderTemplateRow[],
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateRow[] => {
  const productsById = new Map(products.map(product => [product.id, product]));
  const productsByKey = new Map(
    products
      .filter(product => String(product.supplierId || '') === supplierId)
      .map(product => [normalizeTemplateProductKey(supplierId, product.name), product]),
  );

  const productsByAlias = buildAliasIndex(
    supplierId,
    products.filter(product => String(product.supplierId || '') === supplierId),
    rows,
  );

  return rows.map(row => {
    const linked = (row.productId ? productsById.get(row.productId) : undefined)
      || productsByKey.get(normalizeTemplateProductKey(supplierId, row.article))
      || productsByAlias.get(cleanImportName(row.article));
    return linked ? { ...row, productId: linked.id } : row;
  });
};

export type ProductUpdate = {
  id: string;
  // Absent : le nom affiché n'est plus resynchronisé depuis la trame une
  // fois le produit créé (il reste modifiable librement, ex. depuis Ratios).
  name?: string;
  storageUnit?: string;
  packagingUnit: string;
  packaging: number;
};

// Prépare uniquement les mises à jour des lignes déjà rattachées à un produit.
// Cette fonction est utilisée par l'enregistrement automatique de la trame :
// une ligne nouvelle reste soumise à l'action explicite « Créer les produits ».
export const getLinkedTemplateProductUpdates = ({
  rows,
  products,
  supplierId,
}: {
  rows: OrderTemplateRow[];
  products: ProductWithHistory[];
  supplierId: string;
}): ProductUpdate[] => {
  const productsById = new Map(
    products
      .filter(product => String(product.supplierId || '') === supplierId)
      .map(product => [product.id, product]),
  );

  return rows.flatMap(row => {
    if (!row.productId) return [];
    const existing = productsById.get(row.productId);
    if (!existing) return [];

    // Le nom affiché n'est plus réécrit ici : une fois le produit créé, il
    // reste modifiable sans que la trame ne le réécrase (ex. depuis Ratios).
    const storageUnit = row.storageUnit.trim() || undefined;
    const packagingUnit = row.packagingUnit.trim();
    const packaging = parseTemplatePackagingQuantity(packagingUnit);
    const hasChanged = (existing.storageUnit || '') !== (storageUnit || '')
      || (existing.packagingUnit || '') !== packagingUnit
      || existing.packaging !== packaging;

    return hasChanged ? [{
      id: existing.id,
      storageUnit,
      packagingUnit,
      packaging,
    }] : [];
  });
};

export interface OrderTemplateSyncResult {
  linkedRows: OrderTemplateRow[];
  updates: ProductUpdate[];
  creations: ProductWithHistory[];
  removals: ProductWithHistory[];
  productIdsToOpen: string[];
  duplicateCount: number;
}

const compareProductNames = (left: ProductWithHistory, right: ProductWithHistory) => (
  normalizeTemplateProductName(left.name).localeCompare(
    normalizeTemplateProductName(right.name),
    'fr',
    { sensitivity: 'base', numeric: true },
  )
);

// Insère les créations à leur place alphabétique dans le fournisseur sans
// déplacer les produits existants des autres fournisseurs. Les mises à jour
// conservent l'identité, l'historique et les paramètres du produit.
export const mergeTemplateProductChanges = ({
  products,
  updates,
  creations,
  removals,
  supplierId,
  transfers = [],
}: {
  products: ProductWithHistory[];
  updates: ProductUpdate[];
  creations: ProductWithHistory[];
  removals: ProductWithHistory[];
  supplierId: string;
  // Reprises d'historique confirmées : le nouveau produit prend la place de l'ancien
  // (ordre conservé) avec son historique ; l'ancien disparaît ensuite.
  transfers?: HistoryTransfer[];
}): ProductWithHistory[] => {
  const updatesById = new Map(updates.map(update => [update.id, update]));
  const removedIds = new Set(removals.map(product => product.id));
  const creationsById = new Map(creations.map(creation => [creation.id, creation]));
  const replacements = new Map<string, ProductWithHistory>();
  const replacedCreationIds = new Set<string>();

  transfers.forEach(transfer => {
    const removed = products.find(product => product.id === transfer.removedId);
    const created = creationsById.get(transfer.createdId);
    if (!removed || !created || !removedIds.has(removed.id)) return;
    if (replacements.has(removed.id) || replacedCreationIds.has(created.id)) return;
    replacements.set(removed.id, transferProductHistory(removed, created));
    replacedCreationIds.add(created.id);
  });

  const nextProducts = products.flatMap(product => {
    if (removedIds.has(product.id)) {
      const replacement = replacements.get(product.id);
      return replacement ? [replacement] : [];
    }
    const update = updatesById.get(product.id);
    return [update ? { ...product, ...update } : product];
  });

  [...creations].filter(creation => !replacedCreationIds.has(creation.id)).sort(compareProductNames).forEach(creation => {
    const firstFollowingProductIndex = nextProducts.findIndex(product => (
      String(product.supplierId || '') === supplierId
      && compareProductNames(creation, product) < 0
    ));
    if (firstFollowingProductIndex >= 0) {
      nextProducts.splice(firstFollowingProductIndex, 0, creation);
      return;
    }

    let lastSupplierProductIndex = -1;
    nextProducts.forEach((product, index) => {
      if (String(product.supplierId || '') === supplierId) lastSupplierProductIndex = index;
    });
    nextProducts.splice(lastSupplierProductIndex >= 0 ? lastSupplierProductIndex + 1 : nextProducts.length, 0, creation);
  });

  return nextProducts;
};

export const synchronizeOrderTemplateProducts = ({
  rows,
  products,
  supplierId,
  makeProductId,
}: {
  rows: OrderTemplateRow[];
  products: ProductWithHistory[];
  supplierId: string;
  makeProductId: (index: number) => string;
}): OrderTemplateSyncResult => {
  const supplierProducts = products.filter(product => String(product.supplierId || '') === supplierId);
  const productsById = new Map(supplierProducts.map(product => [product.id, product]));
  const productsByKey = new Map(
    supplierProducts.map(product => [normalizeTemplateProductKey(supplierId, product.name), product]),
  );
  const productsByAlias = buildAliasIndex(supplierId, supplierProducts, rows);
  const usedProductIds = new Set<string>();
  const usedKeys = new Set<string>();
  const linkedRows: OrderTemplateRow[] = [];
  const updates: ProductUpdate[] = [];
  const creations: ProductWithHistory[] = [];
  const productIdsToOpen = new Set<string>();
  let duplicateCount = 0;

  rows.forEach((row, index) => {
    const article = normalizeTemplateProductName(row.article);
    if (!article) return;
    const key = normalizeTemplateProductKey(supplierId, article);
    const explicitlyLinkedProduct = row.productId ? productsById.get(row.productId) : undefined;
    const byNameOrId = explicitlyLinkedProduct || productsByKey.get(key);
    // Rattachement par alias d'import (après nettoyage) : le produit existant garde
    // son historique ; il n'est pas rouvert sur ses douze mois.
    const byAlias = byNameOrId ? undefined : productsByAlias.get(cleanImportName(article));
    const existing = byNameOrId || byAlias;

    if (usedKeys.has(key) || (existing && usedProductIds.has(existing.id))) {
      duplicateCount += 1;
      return;
    }
    usedKeys.add(key);

    const packagingUnit = row.packagingUnit.trim();
    const packaging = parseTemplatePackagingQuantity(packagingUnit);
    const storageUnit = row.storageUnit.trim() || undefined;

    if (existing) {
      usedProductIds.add(existing.id);
      // Une ligne nouvellement ajoutée peut retrouver par son nom un produit
      // créé lors d'un essai précédent mais encore masqué par les mois figés.
      // Elle doit alors le réactiver comme une création, sans ouvrir les autres.
      if (!explicitlyLinkedProduct && !byAlias) productIdsToOpen.add(existing.id);
      // Nom affiché non réécrit pour un produit déjà existant (voir
      // getLinkedTemplateProductUpdates) : seul un nouveau produit reçoit
      // son nom depuis le texte de la trame (ci-dessous, dans `creations`).
      updates.push({
        id: existing.id,
        storageUnit,
        packagingUnit,
        packaging,
      });
      linkedRows.push({ ...row, productId: existing.id, article, storageUnit: storageUnit || '', packagingUnit });
      return;
    }

    const id = makeProductId(index);
    productIdsToOpen.add(id);
    creations.push({
      id,
      supplierId,
      name: article,
      searchName: article,
      storageUnit,
      packagingUnit,
      packaging,
      defaultMargin: 0,
      salesHistory: {},
    });
    linkedRows.push({ ...row, productId: id, article, storageUnit: storageUnit || '', packagingUnit });
  });

  const removals = supplierProducts.filter(product => !usedProductIds.has(product.id));

  return {
    linkedRows,
    updates,
    creations,
    removals,
    productIdsToOpen: Array.from(productIdsToOpen),
    duplicateCount,
  };
};
