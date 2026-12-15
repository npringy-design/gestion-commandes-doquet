import { createTakeRateMonthSnapshot } from './takeRateSnapshot';
import { buildTakeRateCashObject, buildTakeRateImportRows, buildTakeRateSalesObject } from './takeRateSalesParser';

type SnapshotRow = object & { linkedImports?: unknown };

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
