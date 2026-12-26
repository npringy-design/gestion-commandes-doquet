// Page « Taux de prise » : analyse multi-mois d'après le classeur de référence. La liste mensuelle
// précédente reste accessible par « Détail par produit ».
import React, { useEffect, useMemo, useState } from 'react';
import { MONTHS_DISPLAY_CONFIG, View } from '../constants';
import AppNavTile from '../components/AppNavTile';
import TakeRateResultsPage from './TakeRateResultsPage';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { loadAllFromSupabase } from '../utils/supabase';
import { resolveTakeRateMonthCovers } from '../utils/takeRateSnapshot';
import { describeDuplicateTakeRateLink, findDuplicateTakeRateLinks } from '../utils/takeRateMappingModel';
import {
  hydrateTakeRateCloudRows,
  TAKE_RATE_BASE_ROWS_CLOUD_KEY,
  TAKE_RATE_FROZEN_CLOUD_KEY,
} from '../utils/takeRateCloudModel';
import {
  buildTakeRateAnalysis,
  takeRateCategoryOf,
  DEFAULT_HIGH_MARGIN_THRESHOLD,
  isExcludedTakeRateSale,
  readTakeRateAloneSales,
  TAKE_RATE_PROFILE_LABELS,
  type TakeRateAnalysisMonthInput,
  type TakeRateAnalysisRow,
  type TakeRateMarginLine,
  type TakeRateSeries,
} from '../utils/takeRateAnalysisModel';

interface Props {
  setView: (view: View) => void;
  prepImportsByMonth: Record<string, string>;
  covers: Record<string, number>;
  setCovers?: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  salesHtByMonth?: Record<string, number>;
}

type Snapshot = {
  rows?: TakeRateAnalysisRow[];
  cashByImport?: Record<string, { aloneSales?: number }>;
  salesByImport?: Record<string, number>;
  covers?: number;
};

const SETTINGS_KEY = 'takeRateAnalysisView';

const readSettings = (): { threshold: number; excluded: string[] } => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY) ?? '{}');
    return {
      threshold: typeof stored.threshold === 'number' ? stored.threshold : DEFAULT_HIGH_MARGIN_THRESHOLD,
      excluded: Array.isArray(stored.excluded) ? stored.excluded.map(String) : [],
    };
  } catch {
    return { threshold: DEFAULT_HIGH_MARGIN_THRESHOLD, excluded: [] };
  }
};

const format = (value: number, digits: number) =>
  new Intl.NumberFormat('fr-FR', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
const percent = (value: number | null) => (value === null ? '' : format(value, 1));
const euro = (value: number | null, digits = 0) => (value === null ? '—' : `${format(value, digits)} €`);
const ratio = (value: number | null) => (value === null ? '—' : `${format(value * 100, 1)} %`);
// Catégories de plats : exclues d'office du tableau, du total et du chiffre clé (visibles dans « Détail par produit »).
const DISH_CATEGORIES = ['boeuf', 'burger', 'poisson', 'ribs et co', 'salade', 'tartines', 'menu'];
const normalizeCategory = (name: string) =>
  name.toLowerCase().replace(/œ/g, 'oe').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
const signed = (value: number | null, digits: number) =>
  value === null ? '—' : `${value < 0 ? '−' : '+'}${format(Math.abs(value), digits)}`;

const monthName = (key: string) => {
  const label = MONTHS_DISPLAY_CONFIG.find(month => month.key === key)?.label ?? key;
  return label.charAt(0) + label.slice(1).toLowerCase();
};

const SHORT_MONTHS: Record<string, string> = {
  jan: 'Janv.', feb: 'Févr.', mar: 'Mars', apr: 'Avr.', may: 'Mai', jun: 'Juin',
  jul: 'Juil.', aug: 'Août', sep: 'Sept.', oct: 'Oct.', nov: 'Nov.', dec: 'Déc.',
};
const shortMonth = (key: string) => SHORT_MONTHS[key] ?? monthName(key);

type Period = 'last3' | 'last6' | 'year' | 'all' | 'custom';
const COMPACT_FROM = 6;
const AVG_W = 80;
const EVOL_W = 72;

const cardClass = 'rounded-[22px] bg-[#FFF7E2]';
const titleClass = 'text-[10px] font-black uppercase tracking-[0.16em] text-[#A97718]';
const cell = 'px-3 py-2 text-right whitespace-nowrap';

const LineChart: React.FC<{ labels: string[]; values: Array<number | null>; max: number }> = ({ labels, values, max }) => {
  const width = 800;
  const height = 200;
  const padX = 30;
  const top = 24;
  const bottom = 28;
  const step = (width - padX * 2) / Math.max(values.length - 1, 1);
  const dots = values.map((value, index) => (value === null
    ? null
    : { x: padX + index * step, y: top + (1 - value / max) * (height - top - bottom), value }));
  const known = dots.filter((dot): dot is { x: number; y: number; value: number } => dot !== null);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="mt-4 w-full" role="img" aria-label="Courbe du taux de prise">
      <polyline points={known.map(dot => `${dot.x},${dot.y}`).join(' ')} fill="none" stroke="#C86F24" strokeWidth="2.5" strokeLinejoin="round" />
      {dots.map((dot, index) => (
        <g key={index}>
          {dot ? <circle cx={dot.x} cy={dot.y} r="3.5" fill="#C86F24" /> : null}
          {dot ? <text x={dot.x} y={dot.y - 8} textAnchor="middle" fontSize="11" fontWeight="800" fill="#1D120D">{percent(dot.value)}</text> : null}
          <text x={padX + index * step} y={height - 8} textAnchor="middle" fontSize="11" fontWeight="700" fill="#8A6418">{labels[index]}</text>
        </g>
      ))}
    </svg>
  );
};

const CoversInput: React.FC<{ value: number; disabled: boolean; label: string; onSave: (value: number) => void }> = ({ value, disabled, label, onSave }) => {
  const [draft, setDraft] = useState(value > 0 ? String(value) : '');
  useEffect(() => setDraft(value > 0 ? String(value) : ''), [value]);
  const commit = () => {
    const next = Math.max(0, Math.round(Number(draft.replace(/\s/g, '').replace(',', '.')) || 0));
    setDraft(next > 0 ? String(next) : '');
    if (next !== value) onSave(next);
  };
  return (
    <input
      aria-label={label}
      inputMode="numeric"
      value={draft}
      disabled={disabled}
      placeholder="Couverts"
      onChange={event => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      className="mt-1 w-full min-w-0 rounded-[12px] border border-[#E2BE7F] bg-white px-2 py-1.5 text-right text-[14px] font-black text-[#1D120D] outline-none focus:border-[#A85F2A] disabled:bg-[#F4E8D8]"
    />
  );
};

const arrow = (value: number | null, digits: number, scale = 1, unit = '') => {
  if (value === null) return <span className="text-[#8A6418]">—</span>;
  if (Math.abs(value) < 0.05 / scale) return <span className="text-[#8A6418]">= 0</span>;
  return (
    <span className={value > 0 ? 'text-green-700' : 'text-red-700'}>
      {value > 0 ? '▲' : '▼'} {format(Math.abs(value) / scale, digits)}{unit}
    </span>
  );
};

const SeriesRow: React.FC<{
  name: string;
  series: TakeRateSeries;
  level: 0 | 2;
  open?: boolean;
  onToggle?: () => void;
  compact?: boolean;
  total?: boolean;
  tag?: string;
  single?: boolean;
  anchor?: string;
}> = ({ name, series, level, open, onToggle, compact, total, tag, single, anchor }) => {
  const digits = total ? 0 : 1;
  const scale = 1;
  const value = (rate: number | null) => (rate === null ? '—' : format(rate / scale, digits));
  const sticky = compact ? 'sticky z-10' : '';
  return (
    <tr
      id={anchor}
      onClick={onToggle}
      className={`border-t border-[#F0DDB4] ${level === 0 ? `${open ? 'bg-[#FBE9BE]' : 'bg-[#FFF7E2]'} font-bold` : 'bg-[#FFFBF0] text-[13px]'} ${onToggle ? 'cursor-pointer hover:bg-[#FBEFD0]' : ''}`}
    >
      <td className={`px-3 py-2 text-left bg-inherit ${compact ? 'sticky left-0 z-10 min-w-[230px]' : ''} ${level === 2 ? 'pl-9' : ''}`}>
        {onToggle ? (
          <button type="button" aria-expanded={open} className="flex items-center gap-2 text-left font-[inherit]">
            <span aria-hidden="true" className={`inline-block w-4 text-[16px] leading-none text-[#C86F24] transition-transform ${open ? 'rotate-90' : ''}`}>▸</span>{name}
          </button>
        ) : name}
        {tag ? <span className="ml-3 text-[12px] font-bold text-red-700">{tag}</span> : null}
      </td>
      {single
        ? <td className={cell}>{value(series.rates[series.rates.length - 1] ?? null)}</td>
        : series.rates.map((rate, index) => <td key={index} className={cell}>{value(rate)}</td>)}
      {single ? null : <td className={`${cell} bg-inherit ${sticky}`} style={compact ? { right: EVOL_W, minWidth: AVG_W } : undefined}>{value(series.average)}</td>}
      <td className={`${cell} bg-inherit ${sticky}`} style={compact ? { right: 0, minWidth: EVOL_W } : undefined}>{arrow(series.evolution, digits, scale)}</td>
    </tr>
  );
};

const MarginRow: React.FC<{ name: string; line: TakeRateMarginLine; strong?: boolean }> = ({ name, line, strong }) => (
  <tr className={`border-t border-[#EFD9AC] ${strong ? 'bg-[#FFF2D2] font-black' : ''}`}>
    <td className="px-3 py-2 text-left font-bold">{name}</td>
    <td className={cell}>{format(line.qty, 0)}</td>
    <td className={cell}>{percent(line.rate) || '—'}</td>
    <td className={cell}>{euro(line.total)}</td>
    <td className={cell}>{ratio(line.pct)}</td>
    <td className={cell}>{euro(line.perArticle, 2)}</td>
    <td className={cell}>{euro(line.perCover, 2)}</td>
    <td className={cell}>{ratio(line.highShare)}</td>
  </tr>
);

const TakeRateAnalysisPage: React.FC<Props> = ({ setView, prepImportsByMonth, covers, setCovers, salesHtByMonth }) => {
  const [rows, setRows] = useState<TakeRateAnalysisRow[]>([]);
  const [frozenMonths, setFrozenMonths] = useState<Record<string, Snapshot>>({});
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState(false);
  const [settings, setSettings] = useState(readSettings);
  const [openCat, setOpenCat] = useState('');
  const [editCovers, setEditCovers] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [showZeroProducts, setShowZeroProducts] = useState(false);
  const [showAllMonths, setShowAllMonths] = useState(false);
  const [profileFilter, setProfileFilter] = useState('all');
  const [period, setPeriod] = useState<Period>('last3');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        if (!isSupabaseConfigured()) return;
        const cloud = await loadAllFromSupabase();
        if (cancelled || !Array.isArray(cloud)) return;
        const hydrated = hydrateTakeRateCloudRows(cloud);
        if (hydrated.acceptedKeys[TAKE_RATE_BASE_ROWS_CLOUD_KEY]) setRows(hydrated.baseRows.map(toRow));
        if (hydrated.acceptedKeys[TAKE_RATE_FROZEN_CLOUD_KEY]) setFrozenMonths(hydrated.frozenMonths as Record<string, Snapshot>);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void run();
    return () => { cancelled = true; };
  }, []);

  const saveSettings = (next: typeof settings) => {
    setSettings(next);
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
  };

  // Mois qui ont des ventes ; ceux sans la colonne « Compte seul » sont signalés à part.
  const { months: allMonths, unreadable } = useMemo(() => {
    const list: TakeRateAnalysisMonthInput[] = [];
    const missing: string[] = [];
    MONTHS_DISPLAY_CONFIG.forEach(({ key }) => {
      const frozen = frozenMonths[key];
      const frozenHasSales = Object.keys(frozen?.salesByImport ?? {}).length > 0;
      // Mois figé : ses montants de caisse figés font foi ; sans eux, le fichier du mois.
      const cash = Object.entries(frozenHasSales ? frozen?.cashByImport ?? {} : {}) as Array<[string, { aloneSales?: number }]>;
      const sales = cash.length > 0
        // Libellés figés en minuscules : mis en majuscules pour reconnaître le suffixe « M ».
        ? new Map(cash.filter(([label]) => !isExcludedTakeRateSale(label.toUpperCase())).map(([label, entry]) => [label, Number(entry.aloneSales) || 0]))
        : readTakeRateAloneSales(prepImportsByMonth[key] ?? '');
      if (!sales) {
        if (frozenHasSales || prepImportsByMonth[key]?.trim()) missing.push(monthName(key));
        return;
      }
      list.push({ key, sales, covers: resolveTakeRateMonthCovers(frozen?.covers, covers[key]), rows: frozen?.rows?.map(toRow) });
    });
    return { months: list, unreadable: missing };
  }, [covers, frozenMonths, prepImportsByMonth]);

  // Période affichée : pilote le bandeau des couverts, les indicateurs, la synthèse, la courbe et les marges.
  const months = useMemo(() => {
    const currentIndex = new Date().getMonth();
    const indexOf = (key: string) => MONTHS_DISPLAY_CONFIG.findIndex(month => month.key === key);
    if (period === 'last3') return allMonths.slice(-3);
    if (period === 'last6') return allMonths.slice(-6);
    if (period === 'year') {
      const sofar = allMonths.filter(month => indexOf(month.key) <= currentIndex);
      return sofar.length > 0 ? sofar : allMonths;
    }
    if (period === 'custom') {
      const a = indexOf(customFrom || allMonths[0]?.key);
      const b = indexOf(customTo || allMonths[allMonths.length - 1]?.key);
      const [from, to] = a <= b ? [a, b] : [b, a];
      return allMonths.filter(month => indexOf(month.key) >= from && indexOf(month.key) <= to);
    }
    return allMonths;
  }, [allMonths, period, customFrom, customTo]);

  const dishCategories = useMemo(
    () => Array.from(new Set<string>(rows.map(row => takeRateCategoryOf(row)))).filter(name => DISH_CATEGORIES.includes(normalizeCategory(name))),
    [rows],
  );
  const analysis = useMemo(
    () => buildTakeRateAnalysis({ rows, months, threshold: settings.threshold, excludedCategories: [...settings.excluded, ...dishCategories] }),
    [rows, months, settings, dishCategories],
  );
  // Section repliée « Marge et produits à suivre » : inchangée, plats compris.
  const fullAnalysis = useMemo(
    () => buildTakeRateAnalysis({ rows, months, threshold: settings.threshold, excludedCategories: settings.excluded }),
    [rows, months, settings],
  );
  const duplicates = useMemo(() => findDuplicateTakeRateLinks(rows.map((row, index) => ({ ...row, id: String(index) }))), [rows]);

  if (detail) {
    return (
      <div className="relative">
        <button type="button" onClick={() => setDetail(false)} className="fixed bottom-5 right-5 z-40 rounded-full bg-[#2C1A10] px-5 py-3 text-[12px] font-black uppercase text-white shadow-lg">
          ← Retour à l’analyse
        </button>
        <TakeRateResultsPage setView={setView} prepImportsByMonth={prepImportsByMonth} covers={covers} salesHtByMonth={salesHtByMonth} />
      </div>
    );
  }

  const { total } = analysis;
  const { totalMargin } = fullAnalysis;
  const lastRate = total.rates[total.rates.length - 1] ?? null;
  const lastMonth = months[months.length - 1] ?? allMonths[allMonths.length - 1];
  const compact = showAllMonths && months.length > COMPACT_FROM;
  const colCount = showAllMonths ? months.length + 3 : 3;
  const periodLabel = months.length > 0 ? `${monthName(months[0].key)} → ${monthName(months[months.length - 1].key)}` : '';
  const coversEntered = months.filter(month => month.covers > 0).length;
  const missingCovers = months.filter(month => month.covers <= 0);
  const previousMonth = months.length >= 2 ? months[months.length - 2] : undefined;
  const monthHead = (key: string) => (compact ? shortMonth(key) : monthName(key));
  const watched = fullAnalysis.products
    .filter(product => profileFilter === 'all' || product.profile === profileFilter)
    .sort((a, b) => b.periodQty - a.periodQty);
  const hasPrevious = months.length >= 2 && total.rates[total.rates.length - 2] !== null && total.rates[total.rates.length - 1] !== null;
  const withEvolution = hasPrevious ? analysis.categories.filter(category => category.evolution !== null) : [];
  const rising = withEvolution.filter(category => (category.evolution ?? 0) >= 0.05).sort((a, b) => (b.evolution ?? 0) - (a.evolution ?? 0));
  const falling = withEvolution.filter(category => (category.evolution ?? 0) <= -0.05).sort((a, b) => (a.evolution ?? 0) - (b.evolution ?? 0));
  const joinNames = (names: string[]) => (names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`);
  const summarySentence = (() => {
    if (!lastMonth) return '';
    const last = monthName(lastMonth.key);
    if (!hasPrevious || !previousMonth) return `En ${last}, vous vendez ${format(Math.round(lastRate ?? 0), 0)} articles pour 100 couverts.`;
    const gap = Math.round(total.evolution ?? 0);
    const prev = monthName(previousMonth.key);
    const parts: string[] = [];
    if (gap === 0) parts.push(`En ${last}, vous vendez autant d'articles qu'en ${prev} pour 100 couverts.`);
    else parts.push(`En ${last}, vous vendez ${Math.abs(gap) === 1 ? '1 article' : `${format(Math.abs(gap), 0)} articles`} de ${gap > 0 ? 'plus' : 'moins'} qu'en ${prev} pour 100 couverts.`);
    if (rising.length > 0) {
      parts.push(rising.length === withEvolution.length ? 'Toutes les catégories sont en progression.' : `Belle progression sur ${joinNames(rising.slice(0, 3).map(category => category.name))}.`);
    }
    if (falling.length > 0) {
      const shown = falling.slice(0, 3).map(category => category.name);
      const others = falling.length - shown.length;
      const names = others > 0 ? `${shown.join(', ')} et ${others} autre${others > 1 ? 's' : ''}` : joinNames(shown);
      parts.push(`${names} ${falling.length === 1 ? 'est' : 'sont'} un peu en retrait.`);
    }
    return parts.join(' ');
  })();
  const jumpToCategory = (name: string, index: number) => {
    setOpenCat(name);
    setShowAllProducts(false);
    setShowZeroProducts(false);
    window.setTimeout(() => document.getElementById(`taux-cat-${index}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60);
  };
  const pills = (list: typeof falling, tone: string) => list.slice(0, 4).map(category => (
    <button
      key={category.name}
      type="button"
      onClick={() => jumpToCategory(category.name, analysis.categories.indexOf(category))}
      className={`rounded-full px-3 py-1 text-[12px] font-bold ${tone}`}
    >
      {category.name} <span className={(category.evolution ?? 0) < 0 ? 'text-red-700' : 'text-green-700'}>{signed(category.evolution, 1)}</span>
    </button>
  ));
  const readingCategory = analysis.categories[0];
  const readingRate = readingCategory ? readingCategory.rates[readingCategory.rates.length - 1] ?? null : null;
  const linkClass = 'text-[13px] font-bold text-[#C86F24] underline-offset-2 hover:underline';

  return (
    <div className="min-h-screen bg-[#F8DEA3] text-[#2E1B12]">
      <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-6 py-5 xl:px-8">
        <AppNavTile onClick={() => setView('home')} eyebrow="Retour" icon="home" size="sm">Accueil</AppNavTile>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-black leading-tight text-[#1D120D]">Taux de prise</h1>
            <p className="mt-1 max-w-[640px] text-[13px] font-semibold text-[#8A6418]">
              Pour 100 couverts (1 couvert = 1 client à table), combien de boissons, apéros, desserts et cafés sont vendus. Sert à voir sur quelles ventes il reste du potentiel.
            </p>
          </div>
          {allMonths.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <select value={period} onChange={event => setPeriod(event.target.value as Period)} aria-label="Période" className="rounded-[14px] bg-white px-4 py-2 text-[13px] font-semibold">
                <option value="last3">3 derniers mois</option>
                <option value="last6">6 derniers mois</option>
                <option value="year">Année en cours</option>
                <option value="all">Tout</option>
                <option value="custom">Choisir les mois…</option>
              </select>
              {period === 'custom' ? (
                <>
                  <select value={customFrom || allMonths[0].key} onChange={event => setCustomFrom(event.target.value)} aria-label="Premier mois" className="rounded-[14px] bg-white px-3 py-2 text-[13px] font-semibold">
                    {allMonths.map(month => <option key={month.key} value={month.key}>{monthName(month.key)}</option>)}
                  </select>
                  <span className="text-[12px] text-[#8A6418]">→</span>
                  <select value={customTo || allMonths[allMonths.length - 1].key} onChange={event => setCustomTo(event.target.value)} aria-label="Dernier mois" className="rounded-[14px] bg-white px-3 py-2 text-[13px] font-semibold">
                    {allMonths.map(month => <option key={month.key} value={month.key}>{monthName(month.key)}</option>)}
                  </select>
                </>
              ) : null}
            </div>
          ) : null}
        </div>

        {unreadable.length > 0 ? (
          <p role="alert" className="rounded-[18px] bg-[#FFF6DE] px-5 py-3 text-[12px] font-bold text-[#7A5410]">
            Mois non repris (le fichier n’a pas les colonnes PRIX_PLU et COMPTE_SEUL) : {unreadable.join(', ')}.
          </p>
        ) : null}
        {duplicates.length > 0 ? (
          <p role="alert" className="rounded-[18px] bg-[#FFF6DE] px-5 py-3 text-[12px] font-bold text-[#7A5410]">
            Ventes comptées pour plusieurs produits : {duplicates.slice(0, 5).map(describeDuplicateTakeRateLink).join(' ; ')}. À corriger dans le paramétrage.
          </p>
        ) : null}

        {allMonths.length === 0 ? (
          <p className={`${cardClass} px-6 py-14 text-center text-[14px] font-semibold text-[#8A6418]`}>
            {loading ? 'Chargement…' : 'Pas de ventes importées.'}
          </p>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-2">
              <section aria-label="Chiffre clé" className={`${cardClass} px-6 py-5`}>
                <p className="text-[44px] font-black leading-none text-[#1D120D]">{lastRate === null ? '—' : `${format(Math.round(lastRate), 0)} articles`}</p>
                <p className="mt-2 text-[14px] font-semibold text-[#2E1B12]">pour 100 couverts en {lastMonth ? monthName(lastMonth.key) : '—'}</p>
                {hasPrevious && previousMonth ? (
                  <p className={`mt-1 text-[13px] font-bold ${Math.round(total.evolution ?? 0) === 0 ? 'text-[#8A6418]' : (total.evolution ?? 0) > 0 ? 'text-green-700' : 'text-red-700'}`}>
                    {Math.round(total.evolution ?? 0) === 0 ? '=' : (total.evolution ?? 0) > 0 ? '▲' : '▼'} {signed(Math.round(total.evolution ?? 0), 0)}{' '}
                    <span className="font-semibold text-[#8A6418]">par rapport à {monthName(previousMonth.key)}</span>
                  </p>
                ) : null}
                <p className="mt-1 text-[12px] font-semibold text-[#8A6418]">moyenne de la période : {total.average === null ? '—' : format(Math.round(total.average), 0)}</p>
              </section>
              <section aria-label="En un mot" className="flex items-center rounded-[22px] bg-[#EEF6E4] px-6 py-5">
                <p className="text-[15px] leading-relaxed text-[#2E1B12]">{summarySentence}</p>
              </section>
            </div>

            {hasPrevious && previousMonth ? (
              <div className="grid gap-4 md:grid-cols-2">
                <section aria-label="En progression" className="rounded-[18px] bg-[#EEF6E4] px-5 py-4">
                  <p className="text-[13px] font-bold text-[#1D120D]">En progression</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {rising.length === 0 ? <span className="text-[13px] font-semibold text-[#8A6418]">Aucune catégorie en progression.</span> : pills(rising, 'bg-white text-[#2E1B12]')}
                  </div>
                </section>
                <section aria-label="En retrait" className="rounded-[18px] bg-[#FDF0D5] px-5 py-4">
                  <p className="text-[13px] font-bold text-[#1D120D]">En retrait par rapport à {monthName(previousMonth.key)}</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {falling.length === 0 ? <span className="text-[13px] font-semibold text-[#8A6418]">Aucune catégorie en retrait.</span> : pills(falling, 'bg-white text-[#2E1B12]')}
                  </div>
                </section>
              </div>
            ) : null}

            <section aria-label="Couverts par mois" className="flex flex-col gap-2">
              <p className="text-[13px] font-semibold text-[#8A6418]">
                Période : {months.length > 0 ? `${monthName(months[0].key)} à ${monthName(months[months.length - 1].key)}` : '—'}
                {' · '}Couverts saisis : {coversEntered} mois sur {months.length}{' '}
                <button type="button" onClick={() => setEditCovers(value => !value)} aria-expanded={editCovers} className={linkClass}>
                  {editCovers ? 'masquer' : 'modifier'}
                </button>
              </p>
              {missingCovers.map(month => (
                <div key={month.key} className="flex flex-wrap items-center gap-3 rounded-[16px] bg-orange-100 px-4 py-3 text-[13px] font-bold text-orange-800">
                  <span>Saisis les couverts de {monthName(month.key)} pour voir les résultats de ce mois</span>
                  <span className="w-28">
                    <CoversInput
                      label={`Couverts ${monthName(month.key)}`}
                      value={month.covers}
                      disabled={!setCovers || frozenMonths[month.key]?.covers !== undefined}
                      onSave={value => setCovers?.(current => ({ ...current, [month.key]: value }))}
                    />
                  </span>
                </div>
              ))}
              {editCovers ? (
                <div className={`${cardClass} grid gap-x-3 gap-y-3 px-5 py-4`} style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))' }}>
                  {months.filter(month => month.covers > 0).map(month => (
                    <label key={month.key} className="flex flex-col">
                      <span className={titleClass}>{shortMonth(month.key)}</span>
                      <CoversInput
                        label={`Couverts ${monthName(month.key)}`}
                        value={month.covers}
                        disabled={!setCovers || frozenMonths[month.key]?.covers !== undefined}
                        onSave={value => setCovers?.(current => ({ ...current, [month.key]: value }))}
                      />
                    </label>
                  ))}
                </div>
              ) : null}
            </section>

            <section className={`${cardClass} overflow-x-auto`}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                <p className={titleClass}>Synthèse par catégorie</p>
                <button type="button" onClick={() => setShowAllMonths(value => !value)} className={linkClass}>
                  {showAllMonths ? 'Masquer les autres mois' : 'Voir tous les mois'}
                </button>
              </div>
              <table className="mt-2 w-full text-[13px]">
                <thead>
                  <tr className={titleClass}>
                    <th className={`px-3 py-2 text-left bg-[#FFF7E2] ${compact ? 'sticky left-0 z-20 min-w-[230px]' : ''}`}>Pour 100 couverts</th>
                    {(showAllMonths ? months : months.slice(-1)).map(month => <th key={month.key} className={cell}>{monthHead(month.key)}</th>)}
                    {showAllMonths ? <th className={`${cell} bg-[#FFF7E2] ${compact ? 'sticky z-20' : ''}`} style={compact ? { right: EVOL_W, minWidth: AVG_W } : undefined}>Moyenne<span className="block text-[10px] font-semibold normal-case tracking-normal">des mois saisis</span></th> : null}
                    <th className={`${cell} bg-[#FFF7E2] ${compact ? 'sticky z-20' : ''}`} style={compact ? { right: 0, minWidth: EVOL_W } : undefined}>Évolution<span className="block text-[10px] font-semibold normal-case tracking-normal">vs mois précédent</span></th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.categories.map(category => {
                    const isOpen = openCat === category.name;
                    const products = category.families.flatMap(family => family.products);
                    const lastOf = (series: TakeRateSeries) => series.rates[series.rates.length - 1] ?? 0;
                    const isZero = (series: TakeRateSeries) => series.rates.every(rate => rate === null || rate < 0.05);
                    const declining = products
                      .filter(product => product.evolution !== null && product.evolution < 0)
                      .sort((x, y) => (x.evolution ?? 0) - (y.evolution ?? 0))
                      .slice(0, 5);
                    const rest = products.filter(product => !declining.includes(product) && !isZero(product)).sort((x, y) => lastOf(y) - lastOf(x));
                    const noSales = products.filter(isZero);
                    const curveMax = Math.max(1, ...category.rates.map(rate => rate ?? 0));
                    const showCurve = category.rates.filter(rate => rate !== null).length >= 3;
                    const stoppedTag = (product: TakeRateSeries) => {
                      const prev = product.rates[product.rates.length - 2];
                      return lastMonth && previousMonth && product.rates[product.rates.length - 1] === 0 && prev !== null && prev !== undefined && prev > 0
                        ? `Aucune vente en ${monthName(lastMonth.key)} (${format(prev, 1)} en ${monthName(previousMonth.key)})`
                        : undefined;
                    };
                    return (
                      <React.Fragment key={category.name}>
                        <SeriesRow single={!showAllMonths} anchor={`taux-cat-${analysis.categories.indexOf(category)}`} level={0} compact={compact} name={category.name} series={category} open={isOpen} onToggle={() => { setOpenCat(isOpen ? '' : category.name); setShowAllProducts(false); setShowZeroProducts(false); }} />
                        {isOpen ? (
                          <>
                            <tr className="bg-[#FFFBF0]">
                              <td colSpan={colCount} className="px-5 pb-1 pt-3 text-[13px] font-semibold text-[#2E1B12]">
                                {lastRate === null || category.rates[category.rates.length - 1] === null ? null : (
                                  <>
                                    {format(category.rates[category.rates.length - 1] ?? 0, 1)} pour 100 couverts en {lastMonth ? monthName(lastMonth.key) : ''}.
                                    {previousMonth && category.evolution !== null
                                      ? ` ${Math.abs(category.evolution) < 0.05 ? 'Stable' : category.evolution > 0 ? 'Hausse' : 'Baisse'}${Math.abs(category.evolution) < 0.05 ? '' : ` de ${format(Math.abs(category.evolution), 1)}`} par rapport à ${monthName(previousMonth.key)}.`
                                      : ''}
                                  </>
                                )}
                              </td>
                            </tr>
                            {showCurve ? (
                              <tr className="bg-[#FFFBF0]">
                                <td colSpan={colCount} className="px-5 pb-3 pt-2">
                                  <p className="text-[12px] font-semibold text-[#8A6418]">{category.name} : articles pour 100 couverts, par mois</p>
                                  {months.length <= 3 ? (
                                    <div className="mt-2 flex items-end gap-4" style={{ height: 160 }}>
                                      {months.map((month, index) => {
                                        const rate = category.rates[index];
                                        return (
                                          <div key={month.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                                            <span className="text-[12px] font-black">{percent(rate) || '—'}</span>
                                            <div className="w-full max-w-[56px] rounded-t-md bg-[#C86F24]" style={{ height: `${((rate ?? 0) / curveMax) * 110}px` }} />
                                            <span className="text-[11px] font-bold text-[#8A6418]">{shortMonth(month.key)}</span>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <LineChart labels={months.map(month => shortMonth(month.key))} values={category.rates} max={curveMax} />
                                  )}
                                </td>
                              </tr>
                            ) : null}
                            {declining.length === 0 ? (
                              <tr className="bg-[#FFFBF0]"><td colSpan={colCount} className="py-2 pl-9 text-[13px] font-semibold text-[#8A6418]">Aucun produit en recul.</td></tr>
                            ) : declining.map(product => <SeriesRow single={!showAllMonths} key={product.id} level={2} compact={compact} name={product.name} series={product} tag={stoppedTag(product)} />)}
                            {showAllProducts ? rest.map(product => <SeriesRow single={!showAllMonths} key={product.id} level={2} compact={compact} name={product.name} series={product} />) : rest.length > 0 ? (
                              <tr className="bg-[#FFFBF0]">
                                <td colSpan={colCount} className="py-2 pl-9">
                                  <button type="button" onClick={() => setShowAllProducts(true)} className={linkClass}>Voir tous les produits</button>
                                </td>
                              </tr>
                            ) : null}
                            {noSales.length > 0 ? (showZeroProducts ? noSales.map(product => <SeriesRow single={!showAllMonths} key={product.id} level={2} compact={compact} name={product.name} series={product} />) : (
                              <tr className="bg-[#FFFBF0]">
                                <td colSpan={colCount} className="py-2 pl-9">
                                  <button type="button" onClick={() => setShowZeroProducts(true)} className={linkClass}>Afficher les produits sans vente</button>
                                </td>
                              </tr>
                            )) : null}
                          </>
                        ) : null}
                      </React.Fragment>
                    );
                  })}
                  <SeriesRow single={!showAllMonths} level={0} compact={compact} total name="Total articles" series={total} />
                </tbody>
              </table>
            </section>
            {readingCategory && readingRate !== null && lastMonth ? (
              <p className="text-[12px] font-semibold text-[#8A6418]">
                Lecture : {format(readingRate, 1)} en {monthName(lastMonth.key).toLowerCase()} pour {readingCategory.name} = environ {format(Math.round(readingRate), 0)} ventes {readingCategory.name} pour 100 couverts.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-6">
              <button type="button" onClick={() => setShowMore(value => !value)} aria-expanded={showMore} className={linkClass}>
                {showMore ? '▾' : '▸'} Marge et produits à suivre
              </button>
              <button type="button" onClick={() => setDetail(true)} className={linkClass}>Détail par produit</button>
            </div>

            {showMore ? (
              <>
                {totalMargin.unknownQty > 0 ? (
                  <p className="text-[12px] font-bold text-[#B45309]">
                    {format(totalMargin.unknownQty, 0)} article(s) sans marge (coût, prix ou TVA absent du classeur de marge) : hors des marges.
                  </p>
                ) : null}

                <section className={`${cardClass} overflow-x-auto`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                    <p className={titleClass}>Marge × taux de prise (période : {periodLabel})</p>
                    <label className="text-[12px] font-bold text-[#7A5A22]">
                      Seuil forte marge (%)
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={Math.round(settings.threshold * 100)}
                        onChange={event => saveSettings({ ...settings, threshold: Math.min(100, Math.max(0, Number(event.target.value) || 0)) / 100 })}
                        className="ml-2 w-20 rounded-[12px] bg-white px-2 py-1 text-right"
                      />
                    </label>
                  </div>
                  <table className="mt-2 w-full text-[13px]">
                    <thead>
                      <tr className={titleClass}>
                        {['Catégorie', 'Qté', 'Taux', 'Marge totale', 'Marge %', 'Marge € / article', 'Marge € / couvert', 'Part forte marge'].map((heading, index) => (
                          <th key={heading} className={index === 0 ? 'px-3 py-2 text-left' : cell}>{heading}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {fullAnalysis.categories.map(category => <MarginRow key={category.name} name={category.name} line={category.margin} />)}
                      <MarginRow name="Total" line={totalMargin} strong />
                    </tbody>
                  </table>
                </section>

                <section className={`${cardClass} overflow-x-auto`}>
                  <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                    <p className={titleClass}>Produits à suivre</p>
                    <select value={profileFilter} onChange={event => setProfileFilter(event.target.value)} aria-label="Profil" className="rounded-[14px] bg-white px-4 py-2 text-[13px] font-semibold">
                      <option value="all">Tous les profils</option>
                      {Object.entries(TAKE_RATE_PROFILE_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                    </select>
                  </div>
                  <div className="max-h-[480px] overflow-y-auto">
                    <table className="mt-2 w-full text-[13px]">
                      <thead>
                        <tr className={titleClass}>
                          <th className="px-3 py-2 text-left">Produit</th>
                          <th className="px-3 py-2 text-left">Catégorie</th>
                          <th className="px-3 py-2 text-left">Profil</th>
                          <th className={cell}>Marge %</th>
                          <th className={cell}>Taux {lastMonth ? monthName(lastMonth.key) : ''}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {watched.map(product => (
                          <tr key={product.id} className="border-t border-[#EFD9AC]">
                            <td className="px-3 py-2 font-bold">{product.name}</td>
                            <td className="px-3 py-2 text-[#8A6418]">{product.category}</td>
                            <td className="px-3 py-2">{TAKE_RATE_PROFILE_LABELS[product.profile]}</td>
                            <td className={cell}>{ratio(product.margin?.pct ?? null)}</td>
                            <td className={cell}>{percent(product.rates[product.rates.length - 1] ?? null) || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
};

const toRow = (value: unknown): TakeRateAnalysisRow => {
  const row = (value ?? {}) as Record<string, unknown>;
  const text = (key: string) => String(row[key] ?? '');
  return {
    label: text('label'),
    family: text('family'),
    linkedImports: Array.isArray(row.linkedImports) ? row.linkedImports.map(String) : [],
    category: text('category'),
    subFamily: text('subFamily'),
    vatRate: text('vatRate'),
    costHt: text('costHt'),
    sellPriceHt: text('sellPriceHt'),
    matchedMarginLabel: text('matchedMarginLabel'),
  };
};

export default TakeRateAnalysisPage;
