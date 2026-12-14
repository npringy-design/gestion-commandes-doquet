// =============================================================
// utils/ratioImportMatching.ts
// Rapprochement automatique des produits de Calcul vente ratio avec
// l'import inventaire du mois (alias, candidats, diviseur kg → unités).
// Fonctions pures : aucune lecture d'état, aucune écriture.
// =============================================================

import type { RatioImportLink, RatioImportLinkStatus, RatioOriginKind, RatioOrigins } from '../types';
import { readImportRows, type ImportRow } from './csvHelpers';
import {
  addAlias,
  buildImportVocabulary,
  cleanImportName,
  compareImportNames,
  getAliasKeys,
  getNameSimilarity,
  getUnitKind,
  normalizeUnitName,
  parseAliases,
  readVolumesInLiters,
  readWeightsInKg,
} from './ratioImportNames';

export interface ReconcilableProduct {
  id: string;
  name: string;
  searchName: string;
  supplierId?: string;
  importDivisor?: number | '';
  storageUnit?: string;
  packagingUnit?: string;
  salesHistory?: Record<string, number>;
  ratioSnapshots?: Record<string, unknown>;
  ratioImportLinks?: Record<string, RatioImportLink>;
  ratioOrigins?: RatioOrigins;
}

export interface ImportCandidates {
  same: string[];
  near: string[];
  // Noms proches (mots en commun) proposés quand aucun candidat strict n'existe.
  // Jamais liés automatiquement : le choix revient toujours à l'utilisateur.
  similar: string[];
}

const MAX_SIMILAR_SUGGESTIONS = 3;

export interface ReconcileOptions<P extends ReconcilableProduct> {
  month: string;
  csvByMonth: Record<string, string>;
  isProductOpen: (product: P) => boolean;
  // Ne traite que les produits sans statut pour ce mois (affichage, création).
  onlyMissing?: boolean;
  productIds?: ReadonlySet<string>;
  supplierId?: string;
}


const hasSalesEvidence = (product: ReconcilableProduct): boolean => {
  if (Object.values(product.salesHistory ?? {}).some((value) => Number(value) > 0)) return true;
  return Object.values(product.ratioSnapshots ?? {}).some((snapshot) => (
    typeof snapshot === 'object'
    && snapshot !== null
    && Number((snapshot as { salesValue?: unknown }).salesValue) > 0
  ));
};

// Produit déjà lié à un nom d'import un mois précédent (ventes ou statut de liaison).
const wasLinkedBefore = (product: ReconcilableProduct, month: string): boolean =>
  hasSalesEvidence(product)
  || Object.entries(product.ratioImportLinks ?? {}).some(([linkMonth, link]) => (
    linkMonth !== month && (link.status === 'ok' || link.status === 'auto')
  ));

// Un statut posé par le rapprochement automatique est recalculé ; seuls les choix
// de l'utilisateur (« Pas vendu ce mois », confirmations) sont conservés.
const needsReconcile = (link: RatioImportLink | undefined): boolean =>
  !link || link.status === 'unlinked' || (link.status === 'noMovement' && !link.manual);

const sameLink = (a: RatioImportLink | undefined, b: RatioImportLink | undefined): boolean =>
  a?.status === b?.status && a?.alias === b?.alias && a?.manual === b?.manual;

const hasDivisor = (product: ReconcilableProduct): boolean =>
  product.importDivisor !== '' && product.importDivisor !== undefined && Number(product.importDivisor) > 0;

type DivisorResolution =
  | { action: 'keep' }
  | { action: 'set'; divisor: number }
  | { action: 'confirm' };

const distinctOnly = (values: number[]): number | undefined => {
  const distinct = Array.from(new Set(values));
  return distinct.length === 1 ? distinct[0] : undefined;
};
const roundThousandth = (value: number): number => Math.round(value * 1000) / 1000;

// Règle 7 (générique) : dès que l'unité de la ligne d'import diffère de l'unité du produit, dans un sens
// ou dans l'autre (kg ↔ pièce, L ↔ bouteille, pièce ↔ carton…), et que la conversion est vide, le produit
// est À vérifier. Valeur proposée : poids ou volume lu dans le nom ; vide sans valeur lisible. Mêmes
// unités, ou unité inconnue d'un côté : rien ne change. Le diviseur est toujours « unités de l'import
// pour une unité du produit » (0,15 kg par pièce ; 1,818 pièce par kg).
const resolveDivisor = (product: ReconcilableProduct, matchedRows: ImportRow[]): DivisorResolution => {
  if (hasDivisor(product)) return { action: 'keep' };
  const importUnit = normalizeUnitName(matchedRows.find((row) => row.stockUnit.trim() !== '')?.stockUnit);
  const productUnit = normalizeUnitName(product.storageUnit);
  if (!importUnit || !productUnit || importUnit === productUnit) return { action: 'keep' };

  const importKind = getUnitKind(importUnit);
  const productKind = getUnitKind(productUnit);
  const fromPackagingThenName = (read: (value: string | undefined) => number[]): number | undefined => {
    const fromPackaging = read(product.packagingUnit);
    return distinctOnly(fromPackaging.length > 0 ? fromPackaging : read(product.name));
  };
  const fromImportThenProduct = (read: (value: string | undefined) => number[]): number | undefined => (
    distinctOnly(matchedRows.flatMap((row) => read(row.name))) ?? fromPackagingThenName(read)
  );

  let divisor: number | undefined;
  if (importKind === 'mass') {
    divisor = fromPackagingThenName(readWeightsInKg);
  } else if (importKind === 'volume' && productKind === 'count') {
    divisor = fromPackagingThenName(readVolumesInLiters);
  } else if (importKind === 'count' && productKind === 'mass') {
    const weight = fromImportThenProduct(readWeightsInKg);
    divisor = weight === undefined ? undefined : roundThousandth(1 / weight);
  } else if (importKind === 'count' && productKind === 'volume') {
    const volume = fromImportThenProduct(readVolumesInLiters);
    divisor = volume === undefined ? undefined : roundThousandth(1 / volume);
  }
  return divisor !== undefined && divisor > 0 ? { action: 'set', divisor } : { action: 'confirm' };
};

// Origine d'un alias ou du diviseur : enregistrée sans toucher aux autres entrées.
const mergeOrigins = (
  current: RatioOrigins | undefined,
  patch: { alias?: { name: string; origin: RatioOriginKind }; divisor?: RatioOriginKind },
): RatioOrigins => ({
  ...current,
  ...(patch.alias
    ? { aliases: { ...current?.aliases, [cleanImportName(patch.alias.name)]: patch.alias.origin } }
    : {}),
  ...(patch.divisor ? { divisor: patch.divisor } : {}),
});

const withLink = <P extends ReconcilableProduct>(
  product: P,
  month: string,
  link: RatioImportLink,
  changes: Partial<ReconcilableProduct> = {},
): P => ({
  ...product,
  ...changes,
  ratioImportLinks: { ...(product.ratioImportLinks ?? {}), [month]: link },
});

const applyDivisorResolution = <P extends ReconcilableProduct>(
  product: P,
  month: string,
  status: RatioImportLinkStatus,
  alias: string | undefined,
  resolution: DivisorResolution,
  changes: Partial<ReconcilableProduct> = {},
): P => {
  if (resolution.action === 'set') {
    // Diviseur déduit du poids : posé automatiquement, donc pas encore validé par l'utilisateur.
    return withLink(product, month, { status, alias }, {
      ...changes,
      importDivisor: resolution.divisor,
      ratioOrigins: mergeOrigins(changes.ratioOrigins ?? product.ratioOrigins, { divisor: 'auto' }),
    });
  }
  if (resolution.action === 'confirm') {
    return withLink(product, month, { status: 'divisorToConfirm', alias }, changes);
  }
  return withLink(product, month, { status, alias }, changes);
};

const rowsMatchingAliases = (rows: ImportRow[], searchName: string): ImportRow[] => {
  const keys = getAliasKeys(searchName);
  return rows.filter((row) => keys.has(row.key));
};

// Destination de stock connue d'un produit : lue sur ses alias dans un autre mois importé.
const buildDestinationLookup = (csvByMonth: Record<string, string>, month: string) => {
  const byMonth = new Map<string, Map<string, string>>();
  Object.keys(csvByMonth).forEach((otherMonth) => {
    if (otherMonth === month || !csvByMonth[otherMonth]) return;
    const keyToDestination = new Map<string, string>();
    readImportRows(csvByMonth[otherMonth]).forEach((row) => {
      if (row.destination && !keyToDestination.has(row.key)) keyToDestination.set(row.key, row.destination);
    });
    byMonth.set(otherMonth, keyToDestination);
  });

  return (searchName: string): string => {
    const keys = getAliasKeys(searchName);
    for (const keyToDestination of byMonth.values()) {
      for (const key of keys) {
        const destination = keyToDestination.get(key);
        if (destination) return destination;
      }
    }
    return '';
  };
};

const collectClaimedKeys = (products: ReconcilableProduct[]): Set<string> => {
  const claimed = new Set<string>();
  products.forEach((product) => getAliasKeys(product.searchName).forEach((key) => claimed.add(key)));
  return claimed;
};

// Noms de l'import qui ne sont l'alias d'aucun produit du site, comparés aux alias du produit.
const computeCandidates = (
  product: ReconcilableProduct,
  rows: ImportRow[],
  claimedKeys: Set<string>,
  knownDestination: string,
): ImportCandidates => {
  const aliases = parseAliases(product.searchName);
  const seen = new Set<string>();
  const same: string[] = [];
  const near: string[] = [];
  const scored: { name: string; score: number }[] = [];
  const importVocabulary = buildImportVocabulary(rows.map((row) => row.name));
  // Rejetés uniquement à cause d'un grammage différent : proposés s'ils sont les seuls.
  const grammageOnly: string[] = [];

  rows.forEach((row) => {
    if (claimedKeys.has(row.key) || seen.has(row.key)) return;
    if (knownDestination && row.destination && row.destination !== knownDestination) return;

    const matches = aliases.map((alias) => compareImportNames(alias, row.name));
    if (matches.includes('same')) {
      seen.add(row.key);
      same.push(row.name);
    } else if (matches.includes('grammageDiffers')) {
      seen.add(row.key);
      near.push(row.name);
    } else {
      const score = Math.max(0, ...aliases.map((alias) => getNameSimilarity(alias, row.name, { importVocabulary })));
      if (score > 0) {
        seen.add(row.key);
        scored.push({ name: row.name, score });
      } else if (aliases.some((alias) => (
        getNameSimilarity(alias, row.name, { importVocabulary, ignoreGrammage: true }) > 0
      ))) {
        grammageOnly.push(row.name);
      }
    }
  });

  // Le seul candidat partageant le mot fort mais pas le grammage est proposé (badge
  // « Grammage différent » dans la carte) ; jamais de liaison automatique (« similar »).
  const similar = same.length + near.length > 0
    ? []
    : scored.length > 0
      ? scored
        .sort((a, b) => b.score - a.score)
        .slice(0, MAX_SIMILAR_SUGGESTIONS)
        .map((entry) => entry.name)
      : grammageOnly.length === 1
        ? grammageOnly
        : [];

  return { same, near, similar };
};

export const getImportCandidates = <P extends ReconcilableProduct>(
  product: P,
  month: string,
  products: P[],
  csvByMonth: Record<string, string>,
): ImportCandidates => {
  const rows = readImportRows(csvByMonth[month]);
  const claimed = collectClaimedKeys(products);
  const destination = buildDestinationLookup(csvByMonth, month)(product.searchName);
  return computeCandidates(product, rows, claimed, destination);
};

export const reconcileRatioProducts = <P extends ReconcilableProduct>(
  products: P[],
  options: ReconcileOptions<P>,
): P[] => {
  const { month, csvByMonth, isProductOpen, onlyMissing, productIds, supplierId } = options;

  const targets = products.filter((product) => (
    isProductOpen(product)
    && (!supplierId || String(product.supplierId || 'doquet') === supplierId)
    && (!productIds || productIds.has(product.id))
    && (!onlyMissing || needsReconcile(product.ratioImportLinks?.[month]))
    && parseAliases(product.searchName).length > 0
  ));
  if (targets.length === 0 || !csvByMonth[month]) return products;

  const rows = readImportRows(csvByMonth[month]);
  if (rows.length === 0) return products;

  const presentKeys = new Set(rows.map((row) => row.key));
  const claimedKeys = collectClaimedKeys(products);
  const destinationOf = buildDestinationLookup(csvByMonth, month);

  type Plan =
    | { kind: 'present' }
    | { kind: 'candidates'; candidates: ImportCandidates };
  const plans = new Map<string, Plan>();
  const candidateUsage = new Map<string, number>();

  targets.forEach((product) => {
    const keys = getAliasKeys(product.searchName);
    if (Array.from(keys).some((key) => presentKeys.has(key))) {
      plans.set(product.id, { kind: 'present' });
      return;
    }
    const candidates = computeCandidates(product, rows, claimedKeys, destinationOf(product.searchName));
    plans.set(product.id, { kind: 'candidates', candidates });
    [...candidates.same, ...candidates.near].forEach((name) => {
      const key = cleanImportName(name);
      candidateUsage.set(key, (candidateUsage.get(key) ?? 0) + 1);
    });
  });

  const updates = new Map<string, P>();
  // N'enregistre une mise à jour que si elle change réellement le produit : un
  // mois déjà à jour ne provoque ni écriture ni nouveau rendu.
  const commit = (original: P, updated: P) => {
    const unchanged = updated.searchName === original.searchName
      && updated.importDivisor === original.importDivisor
      && sameLink(original.ratioImportLinks?.[month], updated.ratioImportLinks?.[month]);
    if (!unchanged) updates.set(original.id, updated);
  };
  targets.forEach((product) => {
    const plan = plans.get(product.id);
    if (!plan) return;

    if (plan.kind === 'present') {
      const presentAlias = parseAliases(product.searchName)
        .find((alias) => presentKeys.has(cleanImportName(alias)));
      const previous = product.ratioImportLinks?.[month];
      const keepAuto = previous?.status === 'auto'
        && previous.alias !== undefined
        && cleanImportName(previous.alias) === cleanImportName(presentAlias ?? '');
      commit(product, applyDivisorResolution(
        product,
        month,
        keepAuto ? 'auto' : 'ok',
        presentAlias,
        resolveDivisor(product, rowsMatchingAliases(rows, product.searchName)),
      ));
      return;
    }

    const { same, near, similar } = plan.candidates;
    // Liaison automatique réservée aux renommages : le produit doit avoir déjà été
    // lié. Une première liaison (produit venu de la trame) est toujours proposée.
    const isUnique = wasLinkedBefore(product, month)
      && same.length === 1
      && near.length === 0
      && candidateUsage.get(cleanImportName(same[0])) === 1;

    if (isUnique) {
      const alias = same[0];
      const searchName = addAlias(product.searchName, alias);
      commit(product, applyDivisorResolution(
        product,
        month,
        'auto',
        alias,
        resolveDivisor(product, rowsMatchingAliases(rows, searchName)),
        {
          searchName,
          ratioOrigins: mergeOrigins(product.ratioOrigins, { alias: { name: alias, origin: 'auto' } }),
        },
      ));
      return;
    }

    // Aucun produit n'est laissé non lié en silence : sans nom proche, il entre
    // quand même dans la revue, sauf s'il a déjà été lié un mois précédent
    // (alors « aucun mouvement »).
    const hasProposal = same.length + near.length + similar.length > 0;
    commit(product, withLink(product, month, {
      status: hasProposal || !wasLinkedBefore(product, month) ? 'toConfirm' : 'noMovement',
    }));
  });

  if (updates.size === 0) return products;
  return products.map((product) => updates.get(product.id) ?? product);
};

// Affichage en LECTURE SEULE : rapproche en mémoire, sans rien écrire, les produits qui n'ont pas
// encore de statut pour le mois de chaque fournisseur. Les produits d'entrée ne sont jamais modifiés
// (même liste si rien ne change). L'écriture n'a lieu qu'à l'import ou sur un geste de l'utilisateur.
export const reconcileProductsForDisplay = <P extends ReconcilableProduct>(
  products: P[],
  targets: { supplierId: string; month: string }[],
  csvByMonth: Record<string, string>,
  isProductOpen: (product: P, month: string) => boolean,
): P[] => targets.reduce((current, { supplierId, month }) => {
  if (!csvByMonth[month]) return current;
  const reconciled = reconcileRatioProducts(current, {
    month,
    csvByMonth,
    supplierId,
    onlyMissing: true,
    isProductOpen: (product) => isProductOpen(product, month),
  });
  return checkConversionsForDisplay(reconciled, {
    month,
    csv: csvByMonth[month],
    supplierId,
    isProductOpen: (product) => isProductOpen(product, month),
  });
}, products);

// Produit déjà lié (« ok » ou « auto ») dont l'unité de l'import diffère de celle du produit, sans
// conversion enregistrée : À vérifier en mémoire, avec la valeur proposée (ou vide). Rien n'est écrit :
// la valeur n'est enregistrée que par « Valider la conversion », puis retenue pour les mois suivants.
export const checkConversionsForDisplay = <P extends ReconcilableProduct>(
  products: P[],
  options: { month: string; csv: string; supplierId: string; isProductOpen: (product: P) => boolean },
): P[] => {
  const { month, csv, supplierId, isProductOpen } = options;
  const rows = readImportRows(csv);
  if (rows.length === 0) return products;
  let changed = false;
  const next = products.map((product) => {
    if (String(product.supplierId || 'doquet') !== supplierId || !isProductOpen(product)) return product;
    const link = product.ratioImportLinks?.[month];
    if (!link || (link.status !== 'ok' && link.status !== 'auto')) return product;
    const resolution = resolveDivisor(product, rowsMatchingAliases(rows, product.searchName));
    if (resolution.action === 'keep') return product;
    changed = true;
    if (resolution.action === 'set') {
      return {
        ...product,
        importDivisor: resolution.divisor,
        ratioOrigins: mergeOrigins(product.ratioOrigins, { divisor: 'auto' }),
      };
    }
    return withLink(product, month, { status: 'divisorToConfirm', alias: link.alias });
  });
  return changed ? next : products;
};

// « C'est celui-ci » / « Autre » : ajoute l'alias choisi et valide la liaison.
export const confirmRatioAlias = <P extends ReconcilableProduct>(
  product: P,
  month: string,
  alias: string,
  csvByMonth: Record<string, string>,
): P => {
  const searchName = addAlias(product.searchName, alias);
  const rows = readImportRows(csvByMonth[month]);
  return applyDivisorResolution(
    product,
    month,
    'ok',
    alias,
    resolveDivisor(product, rowsMatchingAliases(rows, searchName)),
    { searchName, ratioOrigins: mergeOrigins(product.ratioOrigins, { alias: { name: alias, origin: 'user' } }) },
  );
};

// « Pas vendu ce mois » : vente à 0, sans alerte.
export const markRatioNoMovement = <P extends ReconcilableProduct>(product: P, month: string): P =>
  withLink(product, month, { status: 'noMovement', manual: true });

export const confirmRatioDivisor = <P extends ReconcilableProduct>(
  product: P,
  month: string,
  divisor: number,
): P => {
  if (!Number.isFinite(divisor) || divisor <= 0) return product;
  // Valider le diviseur de la carte valide aussi l'alias proposé sur cette carte.
  const alias = product.ratioImportLinks?.[month]?.alias;
  return withLink(
    product,
    month,
    { status: 'ok', alias },
    {
      importDivisor: divisor,
      ratioOrigins: mergeOrigins(product.ratioOrigins, {
        divisor: 'user',
        ...(alias ? { alias: { name: alias, origin: 'user' as const } } : {}),
      }),
    },
  );
};

// Remet un produit « À vérifier » pour un mois (sa liaison n'est plus fiable). L'alias du statut est
// conservé (ou remplacé par `alias` : le nom que l'utilisateur vient de retirer), pour que ce nom
// reste proposé en premier choix dans la revue.
export const reopenRatioLink = <P extends ReconcilableProduct>(product: P, month: string, alias?: string): P =>
  withLink(product, month, { status: 'toConfirm', alias: alias ?? product.ratioImportLinks?.[month]?.alias });

// Retire le statut d'un mois : il sera recalculé au prochain rapprochement.
export const clearRatioLink = <P extends ReconcilableProduct>(product: P, month: string): P => {
  if (!product.ratioImportLinks?.[month]) return product;
  const next = { ...product.ratioImportLinks };
  delete next[month];
  return { ...product, ratioImportLinks: next };
};

export const getRatioImportLink = (
  product: { ratioImportLinks?: Record<string, RatioImportLink> },
  month: string,
): RatioImportLink | undefined => product.ratioImportLinks?.[month];
