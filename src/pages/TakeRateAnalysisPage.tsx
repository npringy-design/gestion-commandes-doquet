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
const percent = (value: number | null) => (value === null ? '' : `${format(value, 1)} %`);
const euro = (value: number | null, digits = 0) => (value === null ? '—' : `${format(value, digits)} €`);
const ratio = (value: number | null) => (value === null ? '—' : `${format(value * 100, 1)} %`);
const points = (value: number | null) => (value === null ? '—' : `${value > 0 ? '+' : ''}${format(value, 1)} pt`);
const trendColor = (value: number | null) =>
  value === null || value === 0 ? 'text-[#8A6418]' : value > 0 ? 'text-green-700' : 'text-red-700';
const monthName = (key: string) => {
  const label = MONTHS_DISPLAY_CONFIG.find(month => month.key === key)?.label ?? key;
  return label.charAt(0) + label.slice(1).toLowerCase();
};

const cardClass = 'rounded-[22px] border border-[#E7C990] bg-[#FFF7E2]';
const titleClass = 'text-[10px] font-black uppercase tracking-[0.16em] text-[#A97718]';
const cell = 'px-3 py-2 text-right whitespace-nowrap';

const Sparkline: React.FC<{ values: Array<number | null>; width?: number; height?: number }> = ({ values, width = 80, height = 22 }) => {
  const known = values.filter((value): value is number => value !== null);
  if (known.length < 2) return null;
  const min = Math.min(...known);
  const span = Math.max(...known) - min || 1;
  const step = width / Math.max(values.length - 1, 1);
  const line = values
    .map((value, index) => (value === null ? null : `${index * step},${height - 2 - ((value - min) / span) * (height - 4)}`))
    .filter(Boolean)
    .join(' ');
  return (
    <svg width={width} height={height} aria-hidden="true" className="inline-block overflow-visible">
      <polyline points={line} fill="none" stroke="#C86F24" strokeWidth="2" strokeLinejoin="round" />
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
      className="mt-1 w-24 rounded-[12px] border border-[#E2BE7F] bg-white px-3 py-2 text-right text-[14px] font-black text-[#1D120D] outline-none focus:border-[#A85F2A] disabled:bg-[#F4E8D8]"
    />
  );
};

const SeriesRow: React.FC<{
  name: string;
  series: TakeRateSeries;
  level: 0 | 1 | 2;
  open?: boolean;
  onToggle?: () => void;
  showQty?: boolean;
}> = ({ name, series, level, open, onToggle, showQty }) => (
  <tr className={`border-t border-[#EFD9AC] ${level === 0 ? 'font-black' : level === 1 ? 'bg-[#FFF2D2] font-bold' : 'bg-[#FFFBF0]'}`}>
    <td className={`px-3 py-2 text-left ${level === 1 ? 'pl-8' : level === 2 ? 'pl-12' : ''}`}>
      {onToggle ? (
        <button type="button" onClick={onToggle} aria-expanded={open} className="text-left font-[inherit] hover:underline">
          <span className="inline-block w-4">{open ? '▾' : '▸'}</span>{name}
        </button>
      ) : name}
    </td>
    {series.rates.map((rate, index) => (
      <td key={index} className={cell}>
        {percent(rate) || '—'}
        {showQty ? <span className="ml-1 text-[11px] font-normal text-[#A97718]">({format(series.qty[index], 0)})</span> : null}
      </td>
    ))}
    <td className={cell}><Sparkline values={series.rates} /></td>
    <td className={cell}>{percent(series.average) || '—'}</td>
    <td className={`${cell} ${trendColor(series.evolution)}`}>{points(series.evolution)}</td>
  </tr>
);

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
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [curve, setCurve] = useState('');
  const [profileFilter, setProfileFilter] = useState('all');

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
  const { months, unreadable } = useMemo(() => {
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

  const analysis = useMemo(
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

  const toggle = (id: string) => setOpen(current => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const { total, totalMargin } = analysis;
  const lastRate = total.rates[total.rates.length - 1] ?? null;
  const lastMonth = months[months.length - 1];
  const curveSeries = analysis.categories.find(category => category.name === curve) ?? total;
  const curveMax = Math.max(1, ...curveSeries.rates.map(rate => rate ?? 0));
  const watched = analysis.products
    .filter(product => profileFilter === 'all' || product.profile === profileFilter)
    .sort((a, b) => b.periodQty - a.periodQty);

  return (
    <div className="min-h-screen bg-[#F8DEA3] text-[#2E1B12]">
      <main className="mx-auto flex w-full max-w-[1480px] flex-col gap-5 px-6 py-5 xl:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col items-start gap-3">
            <AppNavTile onClick={() => setView('home')} eyebrow="Retour" icon="home" size="sm">Accueil</AppNavTile>
            <h1 className="text-[26px] font-black leading-tight text-[#1D120D]">Taux de prise</h1>
          </div>
          <button type="button" onClick={() => setDetail(true)} className="rounded-full border border-[#E2BE7F] bg-[#FFF4D9] px-4 py-2 text-[12px] font-black uppercase tracking-[0.06em] text-[#7A5A22] hover:bg-[#F7E0AD]">
            Détail par produit
          </button>
        </div>

        {unreadable.length > 0 ? (
          <p role="alert" className="rounded-[18px] border border-[#E5C27A] bg-[#FFF6DE] px-5 py-3 text-[12px] font-bold text-[#7A5410]">
            Mois non repris (le fichier n’a pas les colonnes PRIX_PLU et COMPTE_SEUL) : {unreadable.join(', ')}.
          </p>
        ) : null}
        {duplicates.length > 0 ? (
          <p role="alert" className="rounded-[18px] border border-[#E5C27A] bg-[#FFF6DE] px-5 py-3 text-[12px] font-bold text-[#7A5410]">
            Ventes comptées pour plusieurs produits : {duplicates.slice(0, 5).map(describeDuplicateTakeRateLink).join(' ; ')}. À corriger dans le paramétrage.
          </p>
        ) : null}

        {months.length === 0 ? (
          <p className={`${cardClass} px-6 py-14 text-center text-[14px] font-semibold text-[#8A6418]`}>
            {loading ? 'Chargement…' : 'Pas de ventes importées.'}
          </p>
        ) : (
          <>
            <section className={`${cardClass} flex flex-wrap gap-5 px-5 py-4`} aria-label="Couverts par mois">
              {months.map(month => (
                <label key={month.key} className="flex flex-col">
                  <span className={titleClass}>{monthName(month.key)}</span>
                  <CoversInput
                    label={`Couverts ${monthName(month.key)}`}
                    value={month.covers}
                    disabled={!setCovers || frozenMonths[month.key]?.covers !== undefined}
                    onSave={value => setCovers?.(current => ({ ...current, [month.key]: value }))}
                  />
                </label>
              ))}
            </section>

            <div className="grid gap-4 md:grid-cols-4">
              {[
                {
                  title: `Articles par couvert (${monthName(lastMonth.key)})`,
                  value: lastRate === null ? '—' : format(lastRate / 100, 2),
                  note: `${points(total.evolution)} sur un mois`,
                },
                { title: 'Moyenne sur la période', value: total.average === null ? '—' : format(total.average / 100, 2), note: 'article par couvert' },
                { title: 'Marge générée (HT)', value: euro(totalMargin.total), note: `marge moyenne ${ratio(totalMargin.pct)}` },
                { title: 'Marge par couvert', value: euro(totalMargin.perCover, 2), note: `${euro(totalMargin.perArticle, 2)} par article` },
              ].map(card => (
                <div key={card.title} className={`${cardClass} px-5 py-4`}>
                  <p className={titleClass}>{card.title}</p>
                  <p className="mt-2 text-[24px] font-black text-[#1D120D]">{card.value}</p>
                  <p className="text-[12px] font-bold text-[#8A6418]">{card.note}</p>
                </div>
              ))}
            </div>
            {totalMargin.unknownQty > 0 ? (
              <p className="text-[12px] font-bold text-[#B45309]">
                {format(totalMargin.unknownQty, 0)} article(s) sans marge (coût, prix ou TVA absent du classeur de marge) : hors des marges.
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <span className={titleClass}>Catégories comptées</span>
              {analysis.allCategories.map(name => {
                const counted = !settings.excluded.includes(name);
                return (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={counted}
                    onClick={() => saveSettings({ ...settings, excluded: counted ? [...settings.excluded, name] : settings.excluded.filter(item => item !== name) })}
                    className={`rounded-full border px-3 py-1 text-[12px] font-bold ${counted ? 'border-[#2C1A10] bg-[#2C1A10] text-white' : 'border-[#E2BE7F] bg-[#FFF4D9] text-[#A97718] line-through'}`}
                  >
                    {name}
                  </button>
                );
              })}
            </div>

            <section className={`${cardClass} overflow-x-auto`}>
              <p className={`${titleClass} px-4 pt-4`}>Synthèse par catégorie</p>
              <table className="mt-2 w-full text-[13px]">
                <thead>
                  <tr className={titleClass}>
                    <th className="px-3 py-2 text-left">Catégorie › Sous-famille › Produit</th>
                    {months.map(month => <th key={month.key} className={cell}>{monthName(month.key)}</th>)}
                    <th className={cell}>Tendance</th>
                    <th className={cell}>Moyenne</th>
                    <th className={cell}>Évol.</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.categories.map(category => (
                    <React.Fragment key={category.name}>
                      <SeriesRow level={0} name={category.name} series={category} open={open.has(category.name)} onToggle={() => toggle(category.name)} />
                      {open.has(category.name) ? category.families.map(family => {
                        const familyId = `${category.name}/${family.name}`;
                        const products = family.products.map(product => (
                          <SeriesRow key={product.id} level={2} name={product.name} series={product} showQty />
                        ));
                        if (!family.name) return <React.Fragment key={familyId}>{products}</React.Fragment>;
                        return (
                          <React.Fragment key={familyId}>
                            <SeriesRow level={1} name={family.name} series={family} showQty open={open.has(familyId)} onToggle={() => toggle(familyId)} />
                            {open.has(familyId) ? products : null}
                          </React.Fragment>
                        );
                      }) : null}
                    </React.Fragment>
                  ))}
                  <SeriesRow level={0} name={total.name} series={total} showQty />
                </tbody>
              </table>
            </section>

            <section className={`${cardClass} px-5 py-4`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className={titleClass}>Courbe du taux de prise</p>
                <select value={curve} onChange={event => setCurve(event.target.value)} aria-label="Catégorie de la courbe" className="rounded-[14px] border border-[#E2BE7F] bg-white px-4 py-2 text-[13px] font-semibold">
                  <option value="">{total.name}</option>
                  {analysis.categories.map(category => <option key={category.name} value={category.name}>{category.name}</option>)}
                </select>
              </div>
              <div className="mt-4 flex items-end gap-4" style={{ height: 180 }}>
                {months.map((month, index) => {
                  const rate = curveSeries.rates[index];
                  return (
                    <div key={month.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                      <span className="text-[12px] font-black">{percent(rate) || '—'}</span>
                      <div className="w-full max-w-[56px] rounded-t-md bg-[#C86F24]" style={{ height: `${((rate ?? 0) / curveMax) * 130}px` }} />
                      <span className="text-[11px] font-bold text-[#8A6418]">{monthName(month.key)}</span>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className={`${cardClass} overflow-x-auto`}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                <p className={titleClass}>Marge × taux de prise (période)</p>
                <label className="text-[12px] font-bold text-[#7A5A22]">
                  Seuil forte marge (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(settings.threshold * 100)}
                    onChange={event => saveSettings({ ...settings, threshold: Math.min(100, Math.max(0, Number(event.target.value) || 0)) / 100 })}
                    className="ml-2 w-20 rounded-[12px] border border-[#E2BE7F] bg-white px-2 py-1 text-right"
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
                  {analysis.categories.map(category => <MarginRow key={category.name} name={category.name} line={category.margin} />)}
                  <MarginRow name="Total" line={totalMargin} strong />
                </tbody>
              </table>
            </section>

            <section className={`${cardClass} overflow-x-auto`}>
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pt-4">
                <p className={titleClass}>Produits à suivre</p>
                <select value={profileFilter} onChange={event => setProfileFilter(event.target.value)} aria-label="Profil" className="rounded-[14px] border border-[#E2BE7F] bg-white px-4 py-2 text-[13px] font-semibold">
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
                      <th className={cell}>Taux {monthName(lastMonth.key)}</th>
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
