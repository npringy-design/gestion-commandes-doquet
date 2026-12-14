export type RatioSupplierMonthFreezeMap = Record<string, Record<string, boolean>>;
export type RatioProductMonthUnfreezeMap = Record<string, Record<string, boolean>>;

const hasOwnMonth = (months: Record<string, boolean> | undefined, month: string) =>
  !!months && Object.prototype.hasOwnProperty.call(months, month);

// Les anciens comptes ne possèdent qu'un statut global par mois. Tant qu'un
// fournisseur n'a pas reçu de valeur explicite, on conserve ce statut afin
// que la migration n'ouvre pas silencieusement un mois déjà clôturé.
export const isRatioSupplierMonthFrozen = (
  legacyMonths: Record<string, boolean>,
  supplierMonths: RatioSupplierMonthFreezeMap,
  supplierId: string,
  month: string,
): boolean => {
  const scopedMonths = supplierMonths[supplierId];
  return hasOwnMonth(scopedMonths, month)
    ? !!scopedMonths[month]
    : !!legacyMonths[month];
};

export const isRatioProductMonthFrozen = (
  legacyMonths: Record<string, boolean>,
  supplierMonths: RatioSupplierMonthFreezeMap,
  productUnfrozenMonths: RatioProductMonthUnfreezeMap,
  supplierId: string,
  productId: string,
  month: string,
): boolean => (
  isRatioSupplierMonthFrozen(legacyMonths, supplierMonths, supplierId, month) &&
  !productUnfrozenMonths[productId]?.[month]
);

export const setRatioSupplierMonthFreeze = (
  current: RatioSupplierMonthFreezeMap,
  supplierId: string,
  month: string,
  frozen: boolean,
): RatioSupplierMonthFreezeMap => ({
  ...current,
  [supplierId]: {
    ...(current[supplierId] || {}),
    [month]: frozen,
  },
});

export const setRatioProductMonthUnfrozen = (
  current: RatioProductMonthUnfreezeMap,
  productId: string,
  month: string,
  unfrozen: boolean,
): RatioProductMonthUnfreezeMap => {
  const productMonths = { ...(current[productId] || {}) };
  if (unfrozen) productMonths[month] = true;
  else delete productMonths[month];

  const next = { ...current };
  if (Object.keys(productMonths).length > 0) next[productId] = productMonths;
  else delete next[productId];
  return next;
};

export const openNewRatioProductsForMonth = (
  current: RatioProductMonthUnfreezeMap,
  productIds: string[],
  month: string,
): RatioProductMonthUnfreezeMap => productIds.reduce(
  (next, productId) => setRatioProductMonthUnfrozen(next, productId, month, true),
  current,
);

export const openNewRatioProductsForMonths = (
  current: RatioProductMonthUnfreezeMap,
  productIds: string[],
  months: readonly string[],
): RatioProductMonthUnfreezeMap => months.reduce(
  (next, month) => openNewRatioProductsForMonth(next, productIds, month),
  current,
);

export const clearRatioProductMonthOverrides = (
  current: RatioProductMonthUnfreezeMap,
  productIds: string[],
  month: string,
): RatioProductMonthUnfreezeMap => productIds.reduce(
  (next, productId) => setRatioProductMonthUnfrozen(next, productId, month, false),
  current,
);

// --- Modèle « Prêt » (protection par produit et par mois) ----------------------
// Un produit est « Prêt » pour un mois quand sa liaison avec l'import est validée
// (ok, auto ou « pas vendu ») ET que sa valeur du mois a été enregistrée par ce modèle
// (snapshot marqué ready). Un ancien snapshot sans ce marqueur ne vaut jamais « Prêt » :
// il reste régi par l'ancien figé. Rien n'est supprimé : un snapshot dont la liaison
// repasse à vérifier est simplement ignoré, puis réécrit au prochain « Prêt ».
export interface RatioReadinessProduct {
  ratioImportLinks?: Record<string, { status: string } | undefined>;
  ratioSnapshots?: Record<string, { ready?: boolean } | undefined>;
}

const READY_LINK_STATUSES: readonly string[] = ['ok', 'auto', 'noMovement'];

export const isRatioProductMonthReady = (
  product: RatioReadinessProduct,
  month: string,
): boolean => {
  const status = product.ratioImportLinks?.[month]?.status;
  return product.ratioSnapshots?.[month]?.ready === true
    && status !== undefined
    && READY_LINK_STATUSES.includes(status);
};

// Protégé = ancien figé (fournisseur + mois, sans surcharge « défigé » du produit)
// OU « Prêt ». Les deux états ne se contredisent jamais : défiger un produit ou un mois
// retire aussi le marqueur « Prêt » (voir unreadyRatioProductMonth).
export const isRatioProductMonthProtected = (
  legacyMonths: Record<string, boolean>,
  supplierMonths: RatioSupplierMonthFreezeMap,
  productUnfrozenMonths: RatioProductMonthUnfreezeMap,
  supplierId: string,
  product: RatioReadinessProduct & { id: string },
  month: string,
): boolean => (
  isRatioProductMonthFrozen(legacyMonths, supplierMonths, productUnfrozenMonths, supplierId, product.id, month)
  || isRatioProductMonthReady(product, month)
);

export const isRatioLinkStatusReady = (status: string | undefined): boolean =>
  status !== undefined && READY_LINK_STATUSES.includes(status);

// Pose ou retire le marqueur « Prêt » du snapshot d'un mois. Sans snapshot, rien à retirer ;
// on ne crée jamais de snapshot ici (c'est snapshotRatioProduct qui enregistre la valeur).
export const setRatioSnapshotReady = <P extends RatioReadinessProduct>(
  product: P,
  month: string,
  ready: boolean,
): P => {
  const snapshot = product.ratioSnapshots?.[month];
  if (!snapshot || (snapshot.ready === true) === ready) return product;
  return {
    ...product,
    ratioSnapshots: { ...product.ratioSnapshots, [month]: { ...snapshot, ready } },
  };
};
