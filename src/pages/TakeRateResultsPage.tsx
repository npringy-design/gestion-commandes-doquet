import React, { useEffect, useMemo, useState } from 'react';
import { MONTHS_DISPLAY_CONFIG, View } from '../constants';
import AppNavTile from '../components/AppNavTile';
import type { TakeRateMappingRow } from './TakeRatePage';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { loadAllFromSupabase } from '../utils/supabase';
import { resolveTakeRateMonthCovers } from '../utils/takeRateSnapshot';
import {
  buildTakeRateResultRows,
  getMaxTakeRate,
  countTakeRateRowsExcludedFromMargin,
  takeRateMarginReviewLabel,
  type TakeRateCashInfo,
  type TakeRateMarginReviewReason,
  type TakeRateSortKey,
} from '../utils/takeRateResultsModel';
import { buildTakeRateCashMap, buildTakeRateSalesMap, sumTakeRateCashAmount } from '../utils/takeRateSalesParser';
import { evaluateTakeRateCashTotal } from '../utils/takeRateCashControl';
import { describeDuplicateTakeRateLink, findDuplicateTakeRateLinks } from '../utils/takeRateMappingModel';
import {
  hydrateTakeRateCloudRows,
  TAKE_RATE_BASE_ROWS_CLOUD_KEY,
  TAKE_RATE_FROZEN_CLOUD_KEY,
} from '../utils/takeRateCloudModel';

interface TakeRateResultsPageProps {
  setView: (view: View) => void;
  prepImportsByMonth: Record<string, string>;
  covers: Record<string, number>;
  salesHtByMonth?: Record<string, number>;
}

interface TakeRateMonthSnapshot {
  rows?: TakeRateMappingRow[];
  salesByImport?: Record<string, number>;
  cashByImport?: Record<string, TakeRateCashInfo & { quantity?: number }>;
  covers?: number;
}

const formatInt = (value: number) =>
  new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value);

const formatPercent = (value: number) =>
  `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)} %`;

const formatCurrency = (value: number) =>
  `${new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value))} €`;

const formatMoney = (value: number) =>
  `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)} €`;

// Marge totale d'une ligne : « À vérifier » (avec le motif en infobulle) quand le calcul est impossible.
const renderMarginTotal = (row: { needsReview: boolean; reviewReason: TakeRateMarginReviewReason | null; marginTotal: number }) =>
  row.needsReview ? (
    <span className="font-black text-[#B45309]" title={row.reviewReason ? takeRateMarginReviewLabel(row.reviewReason) : undefined}>
      À vérifier
    </span>
  ) : row.marginTotal > 0 ? formatCurrency(row.marginTotal) : '—';

const FAMILY_PALETTE: Record<string, { bar: string; badgeBg: string; badgeText: string }> = {
  'Boeuf': { bar: '#D08A24', badgeBg: '#FBF0D8', badgeText: '#6F4B10' },
  'Burgers': { bar: '#D08A24', badgeBg: '#FBF0D8', badgeText: '#6F4B10' },
  'Belles pièces': { bar: '#D08A24', badgeBg: '#FBF0D8', badgeText: '#6F4B10' },
  'Desserts': { bar: '#BC5B86', badgeBg: '#F6E3EC', badgeText: '#6D3650' },
  'Boules de glaces': { bar: '#BC5B86', badgeBg: '#F6E3EC', badgeText: '#6D3650' },
  'Coupes glacées': { bar: '#BC5B86', badgeBg: '#F6E3EC', badgeText: '#6D3650' },
  'Boissons': { bar: '#3A78BF', badgeBg: '#E5EFFA', badgeText: '#1F4D82' },
  'Boissons chaudes': { bar: '#3A78BF', badgeBg: '#E5EFFA', badgeText: '#1F4D82' },
  'Bières à la pression': { bar: '#3A78BF', badgeBg: '#E5EFFA', badgeText: '#1F4D82' },
  'Softs': { bar: '#3A78BF', badgeBg: '#E5EFFA', badgeText: '#1F4D82' },
  'Vins': { bar: '#7565C6', badgeBg: '#ECE9FB', badgeText: '#463A8C' },
  'Sauces': { bar: '#2D9164', badgeBg: '#E5F3EC', badgeText: '#1A5F41' },
  'Garnitures': { bar: '#2D9164', badgeBg: '#E5F3EC', badgeText: '#1A5F41' },
  'Food': { bar: '#2D9164', badgeBg: '#E5F3EC', badgeText: '#1A5F41' },
  'Poissons': { bar: '#2D9164', badgeBg: '#E5F3EC', badgeText: '#1A5F41' },
  'Plats du jour': { bar: '#2D9164', badgeBg: '#E5F3EC', badgeText: '#1A5F41' },
  'Menus': { bar: '#D9A72B', badgeBg: '#FBF2DC', badgeText: '#6F4B10' },
};

const getFamilyColors = (family: string) =>
  FAMILY_PALETTE[family] ?? { bar: '#8D857C', badgeBg: '#F2EAE2', badgeText: '#554B42' };

const pageBackgroundStyle: React.CSSProperties = {
  backgroundColor: '#F8DEA3',
  backgroundImage: [
    'radial-gradient(circle at top left, rgba(244, 173, 62, 0.32), transparent 34%)',
    'radial-gradient(circle at top right, rgba(222, 121, 35, 0.22), transparent 28%)',
    'radial-gradient(circle at bottom center, rgba(255, 211, 102, 0.20), transparent 34%)',
    'linear-gradient(180deg, #FFF4C9 0%, #F8DEA3 44%, #EDBE73 100%)',
  ].join(', '),
};

const medalStyles = [
  { rank: '1er', bg: '#E9B657', color: '#5A3910' },
  { rank: '2e', bg: '#D9D3CB', color: '#4F4A44' },
  { rank: '3e', bg: '#EAA07E', color: '#6F311E' },
];

const TakeRateResultsPage: React.FC<TakeRateResultsPageProps> = ({ setView, prepImportsByMonth, covers, salesHtByMonth }) => {
  const [rows, setRows] = useState<TakeRateMappingRow[]>([]);
  const [selectedMonth, setSelectedMonth] = useState<string>(MONTHS_DISPLAY_CONFIG[new Date().getMonth()]?.key ?? 'jan');
  const [search, setSearch] = useState('');
  const [familyFilter, setFamilyFilter] = useState('all');
  const [sortBy, setSortBy] = useState<TakeRateSortKey>('takeRate');
  const [expertMode, setExpertMode] = useState(false);
  const [baseRows, setBaseRows] = useState<TakeRateMappingRow[]>([]);
  const [frozenMonths, setFrozenMonths] = useState<Record<string, TakeRateMonthSnapshot>>({});

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      try {
        let nextFrozen = {};
        let nextBaseRows: TakeRateMappingRow[] = [];

        if (isSupabaseConfigured()) {
          const cloud = await loadAllFromSupabase();
          if (Array.isArray(cloud)) {
            const hydrated = hydrateTakeRateCloudRows(cloud);
            if (hydrated.acceptedKeys[TAKE_RATE_FROZEN_CLOUD_KEY]) {
              nextFrozen = hydrated.frozenMonths;
            }
            if (hydrated.acceptedKeys[TAKE_RATE_BASE_ROWS_CLOUD_KEY]) {
              nextBaseRows = hydrated.baseRows as TakeRateMappingRow[];
            }
          }
        }

        if (cancelled) return;
        setBaseRows(nextBaseRows.map(normalizeResultRow));
        setFrozenMonths(nextFrozen && typeof nextFrozen === 'object' ? nextFrozen : {});
      } catch (_error) {
        if (!cancelled) setRows([]);
      }
    };

    void run();

    return () => {
      cancelled = true;
    };
  }, []);

  const normalizeResultRow = (row: any) => ({
    id: String(row.id ?? ''),
    label: String(row.label ?? ''),
    family: String(row.family ?? ''),
    linkedImports: Array.isArray(row.linkedImports) ? row.linkedImports.map(String) : [],
    // Valeurs brutes : le modèle distingue « absent » de « 0 » (marge « à vérifier ») et recalcule la marge HT.
    costHt: String(row.costHt ?? ''),
    sellPriceHt: String(row.sellPriceHt ?? ''),
    marginEuro: String(row.marginEuro ?? ''),
    marginPercent: String(row.marginPercent ?? ''),
    marginSource: row.marginSource === 'manual' || row.marginSource === 'auto' ? row.marginSource : '',
  });

  useEffect(() => {
    const snapshot = frozenMonths[selectedMonth];
    if (snapshot?.rows) {
      setRows(snapshot.rows.map(normalizeResultRow));
      return;
    }

    if (baseRows.length > 0) {
      setRows(baseRows.map(normalizeResultRow));
      return;
    }

    setRows([]);
  }, [baseRows, frozenMonths, selectedMonth]);

  const monthSalesMap = useMemo(
    () => {
      const frozenSales = frozenMonths[selectedMonth]?.salesByImport;
      if (frozenSales && Object.keys(frozenSales).length > 0) {
        return new Map(Object.entries(frozenSales));
      }
      return buildTakeRateSalesMap(prepImportsByMonth[selectedMonth] ?? '');
    },
    [frozenMonths, prepImportsByMonth, selectedMonth]
  );
  const monthCovers = resolveTakeRateMonthCovers(
    frozenMonths[selectedMonth]?.covers,
    covers[selectedMonth],
  );

  // Montants de caisse : seulement pour un mois non figé (un mois figé garde ses ventes et sa marge estimée).
  // Un mois figé enregistre aussi ses montants de caisse : sa marge reste celle de la caisse. Un ancien figement
  // sans montants garde sa marge estimée.
  const monthIsFrozenWithSales = Object.keys(frozenMonths[selectedMonth]?.salesByImport ?? {}).length > 0;
  const frozenCash = frozenMonths[selectedMonth]?.cashByImport;
  const frozenCashEntries: Array<[string, TakeRateCashInfo]> = monthIsFrozenWithSales && frozenCash
    ? (Object.entries(frozenCash) as Array<[string, TakeRateCashInfo]>)
    : [];
  const cashByImport = useMemo(() => {
    if (frozenCashEntries.length > 0) return new Map<string, TakeRateCashInfo>(frozenCashEntries);
    return monthIsFrozenWithSales ? undefined : buildTakeRateCashMap(prepImportsByMonth[selectedMonth] ?? '');
  }, [frozenCash, monthIsFrozenWithSales, prepImportsByMonth, selectedMonth]);
  const cashControl = useMemo(() => {
    if (frozenCashEntries.length > 0) {
      const total = frozenCashEntries.reduce((sum, [, entry]) => sum + (entry.amount ?? 0), 0);
      return evaluateTakeRateCashTotal(Math.round(total * 100) / 100, salesHtByMonth?.[selectedMonth]);
    }
    return monthIsFrozenWithSales
      ? null
      : evaluateTakeRateCashTotal(sumTakeRateCashAmount(prepImportsByMonth[selectedMonth] ?? ''), salesHtByMonth?.[selectedMonth]);
  }, [frozenCash, monthIsFrozenWithSales, prepImportsByMonth, salesHtByMonth, selectedMonth]);

  const computedRows = useMemo(() => {
    return buildTakeRateResultRows({
      rows,
      salesByImport: monthSalesMap,
      cashByImport,
      monthCovers,
      familyFilter,
      search,
      sortBy,
    });
  }, [rows, monthSalesMap, cashByImport, monthCovers, familyFilter, search, sortBy]);

  const families = useMemo(() => {
    const values = Array.from(new Set<string>(rows.map((row) => row.family.trim()).filter(Boolean)));
    return values.sort((a, b) => a.localeCompare(b, 'fr'));
  }, [rows]);

  const totalSales = computedRows.reduce((sum, row) => sum + row.sales, 0);
  const totalMargin = computedRows.reduce((sum, row) => sum + row.marginTotal, 0);
  const excludedMarginRows = countTakeRateRowsExcludedFromMargin(computedRows);
  const estimatedMarginRows = computedRows.filter((row) => row.marginMode === 'estimee' && row.sales > 0).length;
  // Une même vente reliée à plusieurs produits est comptée plusieurs fois : signalé ici avec les produits concernés.
  const duplicateLinks = useMemo(() => findDuplicateTakeRateLinks(rows), [rows]);
  const maxTakeRate = getMaxTakeRate(computedRows) || 1;
  // Mois sans fichier de caisse (ni ventes figées) : aucune vente à afficher.
  const noSalesImported = monthSalesMap.size === 0;
  return (
    <div className="min-h-screen bg-[#F8DEA3] text-[#2E1B12]" style={pageBackgroundStyle}>
      <main className="mx-auto flex min-h-screen w-full max-w-[1480px] flex-col gap-5 px-6 py-5 xl:px-8">
        <div className="flex flex-col items-start gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <AppNavTile
              onClick={() => setView('home')}
              eyebrow="Retour"
              icon="home"
              size="sm"
            >
              Accueil
            </AppNavTile>
          </div>
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.20em] text-[#A97718]">Lecture mensuelle</p>
            <h1 className="mt-2 text-[26px] font-black leading-tight text-[#1D120D]">Taux de prise</h1>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {MONTHS_DISPLAY_CONFIG.map((month) => {
            const active = selectedMonth === month.key;
            return (
              <button
                key={month.key}
                onClick={() => setSelectedMonth(month.key)}
                className={
                  active
                    ? 'rounded-[14px] bg-[#2C1A10] px-4 py-2.5 text-[12px] font-black uppercase tracking-[0.05em] text-white shadow-[inset_0_-2px_0_rgba(12,7,4,0.22)]'
                    : 'rounded-[14px] border border-[#E2BE7F] bg-[#FFF4D9] px-4 py-2.5 text-[12px] font-black uppercase tracking-[0.05em] text-[#7A5A22] transition hover:bg-[#F7E0AD]'
                }
              >
                {month.label}
              </button>
            );
          })}
        </div>

        <div className="grid gap-4 xl:grid-cols-3">
          {[
            { label: 'Couverts du mois', value: formatInt(monthCovers) },
            { label: 'Ventes suivies', value: formatInt(totalSales) },
            {
              label: 'Marge générée (HT, hors ventes en menu)',
              value: formatCurrency(totalMargin),
              note: excludedMarginRows > 0
                ? `${excludedMarginRows} ligne${excludedMarginRows > 1 ? 's' : ''} vendue${excludedMarginRows > 1 ? 's' : ''} à vérifier, exclue${excludedMarginRows > 1 ? 's' : ''} du total`
                : estimatedMarginRows > 0 && cashByImport && cashByImport.size > 0
                  ? `${estimatedMarginRows} ligne${estimatedMarginRows > 1 ? 's' : ''} à marge estimée (sans montant de caisse)`
                  : '',
            },
          ].map((item) => (
            <div key={item.label} className="rounded-[22px] border border-[#E7C990] bg-[#FFF0CC] px-5 py-4">
              <p className="text-[10px] font-black uppercase tracking-[0.14em] text-[#A97718]">{item.label}</p>
              <p className="mt-3 text-[22px] font-black text-[#1D120D]">{item.value}</p>
              {'note' in item && item.note ? (
                <p className="mt-1 text-[11px] font-bold text-[#B45309]">{item.note}</p>
              ) : null}
            </div>
          ))}
        </div>

        {cashControl && cashControl.status === 'gap' ? (
          <div role="alert" className="rounded-[18px] border border-[#E5C27A] bg-[#FFF6DE] px-5 py-3 text-[12px] font-semibold text-[#7A5410]">
            <p className="font-black">
              Le fichier de caisse du mois totalise {formatCurrency(cashControl.cashTotal)} HT, le CA HT enregistré est de {formatCurrency(cashControl.salesHt)} (écart {cashControl.gapPercent > 0 ? '+' : ''}{formatPercent(cashControl.gapPercent)}).
            </p>
            <p className="mt-1">
              Les marges ci-dessous sont calculées sur le fichier de caisse : vérifier qu'il couvre bien le mois (période du fichier) ou corriger le CA HT du mois.
            </p>
          </div>
        ) : null}

        {duplicateLinks.length > 0 ? (
          <div role="alert" className="rounded-[18px] border border-[#E5C27A] bg-[#FFF6DE] px-5 py-3 text-[12px] font-semibold text-[#7A5410]">
            <p className="font-black">
              {duplicateLinks.length} vente{duplicateLinks.length > 1 ? 's' : ''} comptée{duplicateLinks.length > 1 ? 's' : ''} pour plusieurs produits : les chiffres ci-dessous sont faussés (à corriger dans le paramétrage).
            </p>
            <ul className="mt-1 list-disc pl-5">
              {duplicateLinks.slice(0, 5).map((entry) => (
                <li key={entry.importLabel}>{describeDuplicateTakeRateLink(entry)}</li>
              ))}
              {duplicateLinks.length > 5 ? <li>… et {duplicateLinks.length - 5} autre(s)</li> : null}
            </ul>
          </div>
        ) : null}

        {computedRows.length > 0 && !noSalesImported && (
          <div>
            <p className="mb-3 text-[10px] font-black uppercase tracking-[0.16em] text-[#A97718]">Top 3 du mois</p>
            <div className="grid gap-4 xl:grid-cols-3">
              {computedRows.slice(0, 3).map((row, index) => {
                const medal = medalStyles[index];
                const colors = getFamilyColors(row.family);
                return (
                  <div key={row.id} className="rounded-[22px] border border-[#E7C990] bg-[#FFF7E2] px-5 py-4">
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span
                        className="rounded-full px-2.5 py-1 text-[10px] font-black"
                        style={{ background: medal.bg, color: medal.color }}
                      >
                        {medal.rank}
                      </span>
                      {row.family ? (
                        <span
                          className="rounded-full px-2.5 py-1 text-[10px] font-black"
                          style={{ background: colors.badgeBg, color: colors.badgeText }}
                        >
                          {row.family}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-[16px] font-black text-[#1D120D]">{row.label}</p>
                    <p className="mt-3 text-[30px] font-black leading-none text-[#1D120D]">{formatPercent(row.takeRate)}</p>
                    <div className="mt-4 flex items-center justify-between gap-3 text-[12px] text-[#8A6418]">
                      <span>{formatInt(row.sales)} ventes</span>
                      <span className="font-semibold">{renderMarginTotal(row)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={familyFilter}
              onChange={(e) => setFamilyFilter(e.target.value)}
              className="rounded-[14px] border border-[#E2BE7F] bg-[#FFF7E2] px-4 py-2.5 text-[13px] font-semibold text-[#2E1B12] outline-none"
            >
              <option value="all">Toutes les familles</option>
              {families.map((family) => (
                <option key={family} value={family}>
                  {family}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Rechercher..."
              className="w-[190px] rounded-[14px] border border-[#E2BE7F] bg-[#FFF7E2] px-4 py-2.5 text-[13px] font-semibold text-[#2E1B12] outline-none"
            />

            <span className="text-[12px] text-[#A97718]">
              {computedRows.length} produit{computedRows.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {([
              { key: 'takeRate', label: 'Taux' },
              { key: 'sales', label: 'Ventes' },
              { key: 'marginTotal', label: 'Marge' },
            ] as { key: TakeRateSortKey; label: string }[]).map((sort) => {
              const active = sortBy === sort.key;
              return (
                <button
                  key={sort.key}
                  onClick={() => setSortBy(sort.key)}
                  className={
                    active
                      ? 'rounded-full bg-[#2C1A10] px-4 py-2 text-[12px] font-black uppercase tracking-[0.06em] text-white shadow-[inset_0_-2px_0_rgba(12,7,4,0.22)]'
                      : 'rounded-full border border-[#E2BE7F] bg-[#FFF4D9] px-4 py-2 text-[12px] font-black uppercase tracking-[0.06em] text-[#7A5A22] transition hover:bg-[#F7E0AD]'
                  }
                >
                  {sort.label}
                </button>
              );
            })}

            <button
              onClick={() => setExpertMode((value) => !value)}
              className={
                expertMode
                  ? 'rounded-full border border-[#6E65C9] bg-[#EEEAFD] px-4 py-2 text-[12px] font-black uppercase tracking-[0.06em] text-[#433A8C]'
                  : 'rounded-full border border-[#E2BE7F] bg-[#FFF7E2] px-4 py-2 text-[12px] font-black uppercase tracking-[0.06em] text-[#7A5A22] transition hover:bg-[#F7E0AD]'
              }
            >
              {expertMode ? 'Expert ▾' : 'Expert ▸'}
            </button>
          </div>
        </div>

        <div className="overflow-hidden rounded-[22px] border border-[#E7C990] bg-[#FFF7E2]">
          {noSalesImported ? (
            <div className="px-6 py-14 text-center text-[14px] font-semibold text-[#8A6418]">
              Pas de ventes importées pour ce mois.
            </div>
          ) : computedRows.length === 0 ? (
            <div className="px-6 py-14 text-center text-[14px] font-semibold text-[#8A6418]">
              Aucun résultat pour ce mois ou ce filtre.
            </div>
          ) : (
            computedRows.map((row, index) => {
              const colors = getFamilyColors(row.family);
              const barWidth = maxTakeRate > 0 ? (row.takeRate / maxTakeRate) * 100 : 0;
              const isLast = index === computedRows.length - 1;

              return (
                <div
                  key={row.id}
                  className={`px-6 py-4 transition-colors hover:bg-[#FFEABF] ${!isLast ? 'border-b border-[#E7C990]' : ''}`}
                >
                  <div className="flex items-start gap-4">
                    <span className="w-7 shrink-0 pt-1 text-right text-[12px] font-semibold text-[#C59A44]">
                      {row.rank}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="truncate text-[15px] font-black text-[#1D120D]">{row.label}</span>
                        {row.family ? (
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[10px] font-black"
                            style={{ background: colors.badgeBg, color: colors.badgeText }}
                          >
                            {row.family}
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center gap-3">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#F2D59E]">
                          <div
                            className="h-1.5 rounded-full transition-all duration-500"
                            style={{ width: `${barWidth.toFixed(1)}%`, background: colors.bar }}
                          />
                        </div>
                        <span className="shrink-0 text-[12px] text-[#A97718]">
                          {formatInt(row.sales)} ventes{row.inMenu && row.inMenu > 0 ? ` · dont ${formatInt(row.inMenu)} en menu` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-start gap-6">
                      <div className="w-[86px] text-right">
                        <p className="text-[11px] uppercase tracking-[0.05em] text-[#B38A3A]">Tx prise</p>
                        <p className="mt-1 text-[18px] font-black text-[#1D120D]">{formatPercent(row.takeRate)}</p>
                      </div>

                      <div className="w-[84px] text-right">
                        <p className="text-[11px] uppercase tracking-[0.05em] text-[#B38A3A]">Marge</p>
                        <p className="mt-1 text-[14px] font-semibold text-[#8A6418]">
                          {renderMarginTotal(row)}
                        </p>
                        {row.marginMode === 'estimee' && !row.needsReview && row.marginTotal > 0 ? (
                          <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#B45309]">estimée</p>
                        ) : null}
                      </div>

                      {expertMode ? (
                        <div className="flex gap-5 border-l border-[#E7C990] pl-5">
                          {[
                            { label: 'CM HT', value: row.costHt > 0 ? formatMoney(row.costHt) : '—' },
                            { label: 'PV TTC', value: row.sellPriceHt > 0 ? formatMoney(row.sellPriceHt) : '—' },
                            {
                              label: row.marginMode === 'caisse' ? 'Marge € HT (caisse)' : `Marge € HT estimée (TVA ${Math.round(row.vatRate * 100)} %)`,
                              value: row.needsReview || row.noMargin ? '—' : formatMoney(row.marginEuro),
                            },
                            { label: 'Marge %', value: row.needsReview || row.noMargin ? '—' : formatPercent(row.marginPercent) },
                            { label: 'CA théo TTC', value: row.caTheo > 0 ? formatCurrency(row.caTheo) : '—' },
                          ].map((entry) => (
                            <div key={entry.label} className="w-[74px] text-right">
                              <p className="text-[10px] uppercase tracking-[0.06em] text-[#B38A3A]">{entry.label}</p>
                              <p className="mt-1 text-[12px] font-semibold text-[#4A3020]">{entry.value}</p>
                            </div>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>
    </div>
  );
};

export default TakeRateResultsPage;
