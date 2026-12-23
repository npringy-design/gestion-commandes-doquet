import { evaluateTakeRateImportMatch } from './takeRateMappingModel';
import {
  buildTakeRateRowsFromMarginCatalog,
  type TakeRateMarginCatalogSource,
  type TakeRateMarginMappingRow,
} from './takeRateMarginRowsModel';
import { normalizeTakeRateKey } from './takeRateResultsModel';
import { createTakeRateMonthSnapshotFromImport, listTakeRateMonthsWithSalesToFreeze } from './takeRateSnapshotFromImport';

// Récapitulatif d'un réimport du classeur de marge, calculé AVANT toute écriture.
export type TakeRateMarginImportSummary = {
  // Produits du classeur déjà connus dont le coût, le prix ou la famille change.
  updated: Array<{ label: string; changes: string[] }>;
  unchangedCount: number;
  added: string[];
  // Produits absents du nouveau classeur : ils disparaissent avec leurs liaisons.
  removed: Array<{ label: string; links: string[] }>;
  lostLinks: number;
  // Produits renommés de façon évidente : ils gardent leur liaison.
  renamed: Array<{ from: string; to: string; links: number }>;
  // Marges saisies à la main : conservées pour les produits qui restent, perdues pour ceux qui disparaissent.
  manualKept: string[];
  manualLost: string[];
  // Colonne facultative « Libellé caisse » : liaisons de vente données par le classeur.
  cashLinks: {
    // Produits du classeur dont la cellule « Libellé caisse » est remplie.
    products: number;
    // Libellés ajoutés à un produit qui ne les portait pas.
    added: number;
    // Anciennes liaisons d'un produit remplacées par celles du classeur.
    replaced: number;
    // Libellés retirés d'un autre produit parce que le classeur les donne ailleurs.
    removed: number;
    details: string[];
  };
};

// Un même libellé de vente donné à deux produits du classeur : l'import est refusé.
export type TakeRateCashLabelConflict = { label: string; products: string[] };

export type TakeRateMarginImportPlan<Row extends TakeRateMarginMappingRow> = {
  rows: TakeRateMarginMappingRow[];
  summary: TakeRateMarginImportSummary;
  existingRows: Row[];
  conflicts: TakeRateCashLabelConflict[];
};

export const describeTakeRateCashLabelConflicts = (conflicts: TakeRateCashLabelConflict[]): string => {
  const first = conflicts.slice(0, 3)
    .map(conflict => `« ${conflict.label} » est donné à ${conflict.products.map(product => `« ${product} »`).join(' et à ')}`)
    .join(' ; ');
  const more = conflicts.length > 3 ? ` (et ${conflicts.length - 3} autre${conflicts.length - 3 > 1 ? 's' : ''})` : '';
  return `Import marge refusé : dans la colonne « Libellé caisse », un même libellé ne peut aller qu'à un seul produit. ${first}${more}. Rien n'a été modifié.`;
};

// Même clé que celle des ventes (casse, espaces, accents perdus par la caisse) : jamais de rapprochement approximatif.
const cashKey = (label: string): string => normalizeTakeRateKey(label);

const uniqueCashLabels = (labels: string[] | undefined): string[] => {
  const seen = new Set<string>();
  return (labels ?? []).map(label => label.trim()).filter(label => {
    const key = cashKey(label);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const findCashLabelConflicts = (catalog: TakeRateMarginCatalogSource[]): TakeRateCashLabelConflict[] => {
  const owners = new Map<string, { label: string; products: string[] }>();
  catalog.forEach(item => uniqueCashLabels(item.cashLabels).forEach(label => {
    const key = cashKey(label);
    const entry = owners.get(key) ?? { label, products: [] };
    if (!entry.products.includes(item.label)) entry.products.push(item.label);
    owners.set(key, entry);
  }));
  return Array.from(owners.values()).filter(entry => entry.products.length > 1);
};

const MIN_RENAME_SCORE = 155;

const hasManualMargin = (row: TakeRateMarginMappingRow): boolean =>
  row.marginSource === 'manual' && (String(row.marginEuro ?? '').trim() !== '' || String(row.marginPercent ?? '').trim() !== '');

const sameNumber = (left: unknown, right: unknown): boolean => {
  const a = Number(String(left ?? '').replace(',', '.'));
  const b = Number(String(right ?? '').replace(',', '.'));
  if (String(left ?? '').trim() === '' || String(right ?? '').trim() === '') return String(left ?? '').trim() === String(right ?? '').trim();
  return Number.isFinite(a) && Number.isFinite(b) ? Math.abs(a - b) < 0.005 : String(left) === String(right);
};

// Un produit du nouveau classeur est « renommé de façon évidente » quand un seul produit disparu lui correspond
// (mots communs, même contenance, sans conflit) et que lui seul lui correspond : la liaison est conservée.
// Sinon le produit est ajouté sans liaison et reste visible dans les propositions de rapprochement.
const detectRenames = (
  removed: TakeRateMarginMappingRow[],
  added: TakeRateMarginMappingRow[],
): Array<{ from: TakeRateMarginMappingRow; to: TakeRateMarginMappingRow }> => {
  const candidates = new Map<string, string[]>();
  const reverse = new Map<string, string[]>();
  removed.forEach(oldRow => added.forEach(newRow => {
    const forward = evaluateTakeRateImportMatch(oldRow.label, newRow.label, newRow.family);
    const backward = evaluateTakeRateImportMatch(newRow.label, oldRow.label, oldRow.family);
    if (Math.max(forward.score, backward.score) < MIN_RENAME_SCORE) return;
    candidates.set(oldRow.id, [...(candidates.get(oldRow.id) ?? []), newRow.id]);
    reverse.set(newRow.id, [...(reverse.get(newRow.id) ?? []), oldRow.id]);
  }));
  const pairs: Array<{ from: TakeRateMarginMappingRow; to: TakeRateMarginMappingRow }> = [];
  removed.forEach(oldRow => {
    const targets = candidates.get(oldRow.id) ?? [];
    if (targets.length !== 1) return;
    const sources = reverse.get(targets[0]) ?? [];
    if (sources.length !== 1) return;
    const newRow = added.find(item => item.id === targets[0]);
    if (newRow) pairs.push({ from: oldRow, to: newRow });
  });
  return pairs;
};

export const buildTakeRateMarginImportPlan = <Row extends TakeRateMarginMappingRow>(
  catalog: TakeRateMarginCatalogSource[],
  existingRows: Row[],
): TakeRateMarginImportPlan<Row> => {
  const built = buildTakeRateRowsFromMarginCatalog(catalog, existingRows);
  const existingById = new Map(existingRows.map(row => [row.id, row]));
  const builtIds = new Set(built.map(row => row.id));

  const removedRows = existingRows.filter(row => row.label.trim() && !builtIds.has(row.id));
  const addedRows = built.filter(row => !existingById.has(row.id));
  const renames = detectRenames(removedRows, addedRows);
  const renamedFrom = new Map(renames.map(pair => [pair.to.id, pair.from]));

  const manualKept: string[] = [];
  const updated: TakeRateMarginImportSummary['updated'] = [];
  let unchangedCount = 0;

  const conflicts = findCashLabelConflicts(catalog);
  const claimedKeys = new Set<string>();
  catalog.forEach(item => uniqueCashLabels(item.cashLabels).forEach(label => claimedKeys.add(cashKey(label))));
  const cashLinks: TakeRateMarginImportSummary['cashLinks'] = { products: 0, added: 0, replaced: 0, removed: 0, details: [] };

  // Liaisons du classeur (colonne « Libellé caisse ») : cellule remplie = elles remplacent les liaisons actuelles ;
  // un libellé donné ailleurs est retiré des autres produits ; cellule vide ou colonne absente = rien ne change.
  const applyCashLabels = (
    row: TakeRateMarginMappingRow,
    labels: string[],
    previousLinks: string[],
  ): TakeRateMarginMappingRow => {
    if (labels.length > 0) {
      const newKeys = new Set(labels.map(cashKey));
      const previousKeys = new Set(previousLinks.map(cashKey));
      const gained = labels.filter(label => !previousKeys.has(cashKey(label)));
      const lost = previousLinks.filter(label => !newKeys.has(cashKey(label)));
      cashLinks.products += 1;
      cashLinks.added += gained.length;
      cashLinks.replaced += lost.length;
      if (gained.length > 0 || lost.length > 0) {
        cashLinks.details.push(`${row.label} : ${[...gained.map(label => `+ ${label}`), ...lost.map(label => `− ${label}`)].join(', ')}`);
      }
      return { ...row, linkedImports: [...labels] };
    }
    const kept = row.linkedImports.filter(label => !claimedKeys.has(cashKey(label)));
    const taken = row.linkedImports.filter(label => claimedKeys.has(cashKey(label)));
    if (taken.length === 0) return row;
    cashLinks.removed += taken.length;
    cashLinks.details.push(`${row.label} : ${taken.map(label => `− ${label} (donné à un autre produit)`).join(', ')}`);
    return { ...row, linkedImports: kept };
  };

  const rows = built.map((builtRow, index) => {
    const labels = uniqueCashLabels(catalog[index]?.cashLabels);
    const previous = existingById.get(builtRow.id) ?? renamedFrom.get(builtRow.id);
    const row = builtRow;
    if (!previous) return applyCashLabels(row, labels, []);
    const isRename = renamedFrom.has(row.id);
    let next: TakeRateMarginMappingRow = row;
    if (isRename) next = { ...row, id: previous.id, linkedImports: previous.linkedImports.map(String) };
    if (hasManualMargin(previous)) {
      next = { ...next, marginEuro: previous.marginEuro, marginPercent: previous.marginPercent, marginSource: 'manual' };
      manualKept.push(next.label);
    }
    if (!isRename) {
      const changes: string[] = [];
      if (!sameNumber(previous.costHt, row.costHt)) changes.push(`coût ${previous.costHt || '—'} → ${row.costHt || '—'}`);
      if (!sameNumber(previous.sellPriceHt, row.sellPriceHt)) changes.push(`prix ${previous.sellPriceHt || '—'} → ${row.sellPriceHt || '—'}`);
      if (normalizeTakeRateKey(previous.family) !== normalizeTakeRateKey(row.family)) changes.push(`famille ${previous.family || '—'} → ${row.family || '—'}`);
      if ((previous.category ?? '') !== (row.category ?? '')) changes.push(`catégorie ${previous.category || '—'} → ${row.category || '—'}`);
      if ((previous.subFamily ?? '') !== (row.subFamily ?? '')) changes.push(`sous-famille ${previous.subFamily || '—'} → ${row.subFamily || '—'}`);
      if ((previous.vatRate ?? '') !== (row.vatRate ?? '')) changes.push(`TVA ${previous.vatRate || '—'} → ${row.vatRate || '—'}`);
      if (changes.length > 0) updated.push({ label: row.label, changes });
      else unchangedCount += 1;
    }
    return applyCashLabels(next, labels, next.linkedImports);
  });

  const renamedFromIds = new Set(renames.map(pair => pair.from.id));
  const removed = removedRows
    .filter(row => !renamedFromIds.has(row.id))
    .map(row => ({ label: row.label, links: row.linkedImports.map(String) }));
  const renamedToIds = new Set(renames.map(pair => pair.to.id));

  return {
    rows,
    existingRows,
    conflicts,
    summary: {
      cashLinks,
      updated,
      unchangedCount,
      added: addedRows.filter(row => !renamedToIds.has(row.id)).map(row => row.label),
      removed,
      lostLinks: removed.reduce((sum, item) => sum + item.links.length, 0),
      renamed: renames.map(pair => ({ from: pair.from.label, to: pair.to.label, links: pair.from.linkedImports.length })),
      manualKept,
      manualLost: removedRows
        .filter(row => !renamedFromIds.has(row.id) && hasManualMargin(row))
        .map(row => row.label),
    },
  };
};

type FrozenSnapshotLike = Record<string, unknown>;

// Confirmation de l'import : les mois qui ont des ventes (et ne sont pas figés) sont figés avec l'ANCIENNE carte,
// puis la nouvelle carte remplace l'ancienne. Calcul pur : rien n'est écrit tant que le résultat n'est pas appliqué.
export const applyTakeRateMarginImport = <Row extends TakeRateMarginMappingRow>({
  plan,
  frozenMonths,
  monthKeys,
  prepImportsByMonth,
  covers,
  previousMarginCatalog,
  previousMarginFileName,
}: {
  plan: TakeRateMarginImportPlan<Row>;
  frozenMonths: Record<string, FrozenSnapshotLike>;
  monthKeys: readonly string[];
  prepImportsByMonth: Record<string, string>;
  covers: Record<string, number>;
  previousMarginCatalog: object[];
  previousMarginFileName: string;
}): { baseRows: TakeRateMarginMappingRow[]; frozenMonths: Record<string, FrozenSnapshotLike>; frozenNow: string[] } => {
  const toFreeze = plan.existingRows.length === 0
    ? []
    : listTakeRateMonthsWithSalesToFreeze(monthKeys, prepImportsByMonth, frozenMonths);
  const nextFrozen: Record<string, FrozenSnapshotLike> = { ...frozenMonths };
  toFreeze.forEach(month => {
    nextFrozen[month] = createTakeRateMonthSnapshotFromImport({
      rows: plan.existingRows,
      marginCatalog: previousMarginCatalog,
      marginFileName: previousMarginFileName,
      importContent: prepImportsByMonth[month] ?? '',
      covers: covers[month],
    });
  });
  return { baseRows: plan.rows, frozenMonths: nextFrozen, frozenNow: toFreeze };
};
