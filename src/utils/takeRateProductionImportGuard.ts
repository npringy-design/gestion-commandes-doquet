import { evaluateTakeRateCashTotal } from './takeRateCashControl';
import { buildTakeRateImportRows, sumTakeRateCashAmount } from './takeRateSalesParser';

// Les mois n'ont pas d'année : importer un fichier de caisse sur un mois déjà rempli remplace ses ventes.
// Écart toléré entre le total du fichier et le CA HT saisi du mois avant d'avertir (sans bloquer).
export const TAKE_RATE_PRODUCTION_IMPORT_GAP_WARNING = 0.1;

export type TakeRateProductionTotals = { sales: number; amountHt: number | null };

export type TakeRateProductionImportReview = {
  hasExistingSales: boolean;
  oldTotals: TakeRateProductionTotals | null;
  newTotals: TakeRateProductionTotals;
  // Écart du nouveau fichier avec le CA HT saisi du mois, au-delà de 10 % seulement.
  gapWarning: { cashTotal: number; salesHt: number; gapPercent: number } | null;
  // Rien à demander : mois vide et pas d'écart.
  needsConfirmation: boolean;
};

export const summarizeTakeRateProductionImport = (content: string): TakeRateProductionTotals | null => {
  const rows = buildTakeRateImportRows(content ?? '');
  if (rows.length === 0) return null;
  return { sales: rows.reduce((sum, row) => sum + row.quantity, 0), amountHt: sumTakeRateCashAmount(content) };
};

export const reviewTakeRateProductionImport = ({
  existingContent,
  newContent,
  salesHt,
  monthFrozen,
}: {
  existingContent: string | undefined;
  newContent: string;
  salesHt: number | undefined;
  monthFrozen: boolean;
}): TakeRateProductionImportReview => {
  const oldTotals = summarizeTakeRateProductionImport(existingContent ?? '');
  const newTotals = summarizeTakeRateProductionImport(newContent) ?? { sales: 0, amountHt: null };
  const control = evaluateTakeRateCashTotal(newTotals.amountHt, salesHt);
  const gapWarning = control.status !== 'unknown' && Math.abs(control.gapPercent) / 100 > TAKE_RATE_PRODUCTION_IMPORT_GAP_WARNING
    ? { cashTotal: control.cashTotal, salesHt: control.salesHt, gapPercent: control.gapPercent }
    : null;
  const hasExistingSales = oldTotals !== null;
  return {
    hasExistingSales,
    oldTotals,
    newTotals,
    gapWarning,
    needsConfirmation: hasExistingSales || monthFrozen || gapWarning !== null,
  };
};
