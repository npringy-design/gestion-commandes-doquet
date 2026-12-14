// =============================================================
// Mois en cours des commandes : le mois dont l'inventaire a été importé en dernier.
//
// Les clés de mois (jan…dec) n'ont pas d'année : on ne peut donc PAS prendre « le dernier mois
// de l'année » (décembre gagnerait encore après l'import de janvier). On compare des dates :
//   1. la date d'import enregistrée (inventoryImportedAt, ISO UTC) ;
//   2. à défaut, la date de fin de la période du fichier (JJ/MM/AAAA) ;
//   3. sinon le mois n'a pas de date et compte comme le plus ancien.
// Aucune date nulle part, ou égalité parfaite entre les deux plus récents : aucun mois n'est
// déduit (undefined) et l'utilisateur doit le choisir.
// =============================================================

export interface CurrentMonthEvidence {
  months: readonly string[];
  hasInventory: (month: string) => boolean;
  importedAt: Record<string, string | undefined>;
  periodTo: Record<string, string | undefined>;
}

// JJ/MM/AAAA -> millisecondes UTC (null si invalide).
export const parseFrenchDateUtc = (value: string | undefined): number | null => {
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [day, month, year] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const check = new Date(time);
  return check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day
    ? time
    : null;
};

export const getInventoryMonthDate = (
  month: string,
  importedAt: Record<string, string | undefined>,
  periodTo: Record<string, string | undefined>,
): number | null => {
  const imported = importedAt[month] ? Date.parse(importedAt[month] as string) : NaN;
  if (Number.isFinite(imported)) return imported;
  return parseFrenchDateUtc(periodTo[month]);
};

export const resolveCurrentRatioMonth = (evidence: CurrentMonthEvidence): string | undefined => {
  const dated = evidence.months
    .filter(month => evidence.hasInventory(month))
    .map(month => ({ month, date: getInventoryMonthDate(month, evidence.importedAt, evidence.periodTo) }))
    .filter((entry): entry is { month: string; date: number } => entry.date !== null)
    .sort((a, b) => b.date - a.date);

  if (dated.length === 0) return undefined;
  if (dated.length > 1 && dated[0].date === dated[1].date) return undefined;
  return dated[0].month;
};
