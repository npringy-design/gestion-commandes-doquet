// Contrôle du montant de caisse : le total MONTANT du fichier de caisse doit correspondre au CA HT du mois.
export const TAKE_RATE_CASH_GAP_TOLERANCE = 0.02;

export type TakeRateCashControl =
  | { status: 'unknown' }
  | { status: 'ok'; cashTotal: number; salesHt: number; gapPercent: number }
  | { status: 'gap'; cashTotal: number; salesHt: number; gapPercent: number };

export const evaluateTakeRateCashTotal = (
  cashTotal: number | null | undefined,
  salesHt: number | null | undefined,
): TakeRateCashControl => {
  if (cashTotal == null || !Number.isFinite(cashTotal) || cashTotal <= 0) return { status: 'unknown' };
  if (salesHt == null || !Number.isFinite(salesHt) || salesHt <= 0) return { status: 'unknown' };
  const gapPercent = ((cashTotal - salesHt) / salesHt) * 100;
  return {
    status: Math.abs(gapPercent) / 100 > TAKE_RATE_CASH_GAP_TOLERANCE ? 'gap' : 'ok',
    cashTotal,
    salesHt,
    gapPercent,
  };
};
