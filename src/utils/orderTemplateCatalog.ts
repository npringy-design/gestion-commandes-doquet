import type { ProductWithHistory } from '../data';
import type { OrderTemplateRow, SupplierConfig } from '../types';
import { cleanImportName, getAliasKeys } from './ratioImportNames';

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
// Trame dont toutes les lignes désignent des produits supprimés : elle ne contient plus aucun produit et se
// comporte comme une absence de trame, même si ses lignes sont encore enregistrées.
export const isEmptiedTemplate = (rows: OrderTemplateRow[], products: Array<{ id: string }>): boolean => {
  if (rows.length === 0) return false;
  const ids = new Set(products.map(product => product.id));
  return rows.every(row => Boolean(row.productId) && !ids.has(row.productId as string));
};

export const resolveTemplateRowsForSupplier = (
  catalog: Record<string, OrderTemplateRow[] | undefined>,
  products: ProductWithHistory[],
  supplierId: string,
): OrderTemplateRow[] => {
  const savedRows = catalog[supplierId];
  // Une trame enregistrée vide (« Vider la trame », dernière ligne supprimée) est un
  // état voulu : seule une trame jamais enregistrée est reconstruite depuis les produits.
  const rows = Array.isArray(savedRows) ? savedRows : buildTemplateRowsFromProducts(products, supplierId);
  return isEmptiedTemplate(rows, products) ? [] : rows.map(row => ({ ...row }));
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
// une ligne nouvelle devient un produit par createProductForAddedRow.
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
}: {
  products: ProductWithHistory[];
  updates: ProductUpdate[];
  creations: ProductWithHistory[];
  removals: ProductWithHistory[];
  supplierId: string;
}): ProductWithHistory[] => {
  const updatesById = new Map(updates.map(update => [update.id, update]));
  const removedIds = new Set(removals.map(product => product.id));

  const nextProducts = products.flatMap(product => {
    if (removedIds.has(product.id)) return [];
    const update = updatesById.get(product.id);
    return [update ? { ...product, ...update } : product];
  });

  [...creations].sort(compareProductNames).forEach(creation => {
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

// Ligne ajoutée à la main dans la trame, à la sortie de la case « Produit » : elle retrouve le produit de même
// nom s'il est libre, sinon un produit est créé. Les autres lignes ne créent jamais de produit.
export const createProductForAddedRow = ({
  rows,
  rowId,
  products,
  supplierId,
  makeProductId,
}: {
  rows: OrderTemplateRow[];
  rowId: string;
  products: ProductWithHistory[];
  supplierId: string;
  makeProductId: () => string;
}): { rows: OrderTemplateRow[]; creation?: ProductWithHistory } | null => {
  const row = rows.find(candidate => candidate.id === rowId);
  if (!row || row.productId || row.origin !== 'manual') return null;
  const article = normalizeTemplateProductName(row.article);
  if (!article) return null;
  const linkedId = linkTemplateRowsToExistingProducts([row], products, supplierId)[0].productId;
  if (linkedId && rows.some(candidate => candidate.productId === linkedId)) return null;
  const link = (productId: string) => rows.map(candidate => (candidate.id === rowId ? { ...candidate, productId } : candidate));
  if (linkedId) return { rows: link(linkedId) };

  const id = makeProductId();
  const packagingUnit = row.packagingUnit.trim();
  return {
    rows: link(id),
    creation: {
      id,
      supplierId,
      name: article,
      searchName: article,
      storageUnit: row.storageUnit.trim() || undefined,
      packagingUnit,
      packaging: parseTemplatePackagingQuantity(packagingUnit),
      defaultMargin: 0,
      salesHistory: {},
    },
  };
};

// « Supprimer » une ligne : la trame est la source de Calcul vente ratio, le produit part avec sa ligne, sauf si
// une autre ligne le porte encore.
export const getProductRemovedWithRow = (
  rows: OrderTemplateRow[],
  rowId: string,
  products: ProductWithHistory[],
  supplierId: string,
): ProductWithHistory | undefined => {
  const row = rows.find(candidate => candidate.id === rowId);
  if (!row) return undefined;
  const productId = linkTemplateRowsToExistingProducts([row], products, supplierId)[0].productId;
  if (!productId || rows.some(candidate => candidate.id !== rowId && candidate.productId === productId)) return undefined;
  return products.find(product => product.id === productId && String(product.supplierId || '') === supplierId);
};
