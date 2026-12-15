import { buildTakeRateCashObject, buildTakeRateImportRows, buildTakeRateSalesObject } from './takeRateSalesParser';

const toFiniteNumber = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number'
    ? value
    : Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

// Les nouveaux mois figés conservent leur nombre de couverts. Les anciens
// snapshots, qui ne possèdent pas encore cette propriété, restent lisibles en
// utilisant la valeur courante comme filet de compatibilité.
export const resolveTakeRateMonthCovers = (
  snapshotCovers: unknown,
  liveCovers: unknown,
): number => toFiniteNumber(snapshotCovers) ?? toFiniteNumber(liveCovers) ?? 0;

type SnapshotRow = object & { linkedImports?: unknown };

type CreateTakeRateMonthSnapshotParams<Row extends SnapshotRow, Margin extends object> = {
  rows: Row[];
  marginCatalog: Margin[];
  marginFileName: string;
  salesByImport: Record<string, number>;
  // Montants de caisse par libellé (MONTANT HT, ventes hors menu, ventes) : la marge d'un mois figé reste celle de la caisse.
  cashByImport?: Record<string, { amount: number; aloneSales: number; quantity: number }>;
  covers: unknown;
  frozenAt?: string;
};

// Le snapshot reçoit ses propres tableaux et objets : une modification
// ultérieure de la base ouverte ne peut pas changer un mois déjà figé.
export const createTakeRateMonthSnapshot = <Row extends SnapshotRow, Margin extends object>({
  rows,
  marginCatalog,
  marginFileName,
  salesByImport,
  cashByImport,
  covers,
  frozenAt = new Date().toISOString(),
}: CreateTakeRateMonthSnapshotParams<Row, Margin>) => ({
  rows: rows.map(row => ({
    ...row,
    ...(Array.isArray(row.linkedImports) ? { linkedImports: [...row.linkedImports] } : {}),
  })) as Row[],
  marginCatalog: marginCatalog.map(item => ({ ...item })) as Margin[],
  marginFileName: String(marginFileName ?? ''),
  salesByImport: { ...salesByImport },
  ...(cashByImport && Object.keys(cashByImport).length > 0
    ? { cashByImport: Object.fromEntries(Object.entries(cashByImport).map(([key, entry]) => [key, { ...entry }])) }
    : {}),
  covers: resolveTakeRateMonthCovers(undefined, covers),
  frozenAt,
});

export const setFrozenTakeRateMonth = <Snapshot>(
  frozenMonths: Record<string, Snapshot>,
  monthKey: string,
  snapshot: Snapshot,
): Record<string, Snapshot> => ({ ...frozenMonths, [monthKey]: snapshot });

export const removeFrozenTakeRateMonth = <Snapshot>(
  frozenMonths: Record<string, Snapshot>,
  monthKey: string,
): Record<string, Snapshot> => {
  const next = { ...frozenMonths };
  delete next[monthKey];
  return next;
};

// Fige un mois à partir du fichier de caisse importé : ventes, ventes en menu et montants de caisse sont enregistrés.
export const createTakeRateMonthSnapshotFromImport = <Row extends SnapshotRow, Margin extends object>({
  rows,
  marginCatalog,
  marginFileName,
  importContent,
  covers,
  frozenAt,
}: {
  rows: Row[];
  marginCatalog: Margin[];
  marginFileName: string;
  importContent: string;
  covers: unknown;
  frozenAt?: string;
}) => createTakeRateMonthSnapshot({
  rows,
  marginCatalog,
  marginFileName,
  salesByImport: buildTakeRateSalesObject(buildTakeRateImportRows(importContent)),
  cashByImport: buildTakeRateCashObject(importContent),
  covers,
  frozenAt,
});

// Mois qui ont déjà des ventes importées et ne sont pas encore figés.
export const listTakeRateMonthsWithSalesToFreeze = (
  monthKeys: readonly string[],
  prepImportsByMonth: Record<string, string> | undefined,
  frozenMonths: Record<string, unknown>,
): string[] => monthKeys.filter(key =>
  !frozenMonths[key] && buildTakeRateImportRows(prepImportsByMonth?.[key] ?? '').length > 0);
