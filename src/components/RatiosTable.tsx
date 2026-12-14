import React from 'react';
import {
  filterTableRows,
  type RatioRowState,
  type RatioTableFilter,
  type RatioTableRow,
} from '../utils/ratioPageModel';

// Tableau « Tous les produits » : recherche et filtre locaux (non mémorisés, rien n'est écrit).
// Une ligne par produit du fournisseur, dans l'ordre de la page de commande ; un clic ouvre le détail.

export const ROW_STATE_BADGE: Record<RatioRowState, { label: string; className: string }> = {
  ready: { label: 'Prêt', className: 'border-[#6D8F4E] bg-[#E4F0DA] text-[#2F6B38]' },
  toReview: { label: 'À vérifier', className: 'border-[#D4922F] bg-[#FDF3E1] text-[#A05A28]' },
  legacyFrozen: { label: 'Figé (ancien)', className: 'border-[#B8AEA2] bg-[#EFE9E0] text-[#5E5247]' },
};

interface RatiosTableProps {
  rows: RatioTableRow[];
  monthHasInventory: boolean;
  selectedProductId: string | null;
  onOpen: (productId: string) => void;
}

const FILTER_LABELS: Record<RatioTableFilter, string> = {
  all: 'Tous',
  toReview: 'À vérifier',
  ready: 'Prêt',
  noMovement: 'Pas vendu',
  legacyFrozen: 'Figé',
};

const RatiosTable: React.FC<RatiosTableProps> = ({ rows, monthHasInventory, selectedProductId, onOpen }) => {
  const [search, setSearch] = React.useState('');
  const [filter, setFilter] = React.useState<RatioTableFilter>('all');
  const hasLegacyFrozen = rows.some(row => row.state === 'legacyFrozen');
  const activeFilter: RatioTableFilter = filter === 'legacyFrozen' && !hasLegacyFrozen ? 'all' : filter;
  const visibleRows = filterTableRows(rows, search, activeFilter);
  const filterOptions: RatioTableFilter[] = hasLegacyFrozen
    ? ['all', 'toReview', 'ready', 'noMovement', 'legacyFrozen']
    : ['all', 'toReview', 'ready', 'noMovement'];

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Rechercher un produit ou un nom du fichier…"
          aria-label="Rechercher un produit"
          className="min-h-[44px] min-w-0 flex-1 basis-[200px] rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-sm font-bold text-[#2F1D14] outline-none focus:border-[#C86F24]"
        />
        <select
          aria-label="Filtrer par état"
          value={activeFilter}
          onChange={(event) => setFilter(event.target.value as RatioTableFilter)}
          className="min-h-[44px] rounded-xl border border-[#D8AE77] bg-white px-3 text-sm font-black text-[#2F1D14] outline-none focus:border-[#C86F24]"
        >
          {filterOptions.map(option => (
            <option key={option} value={option}>{FILTER_LABELS[option]}</option>
          ))}
        </select>
        <span className="text-sm font-black text-[#6B4E3A]">
          {visibleRows.length} sur {rows.length} produit{rows.length > 1 ? 's' : ''}
        </span>
      </div>

      <div className="hidden items-center gap-3 px-3 text-sm font-black text-[#8A4A1E] md:grid md:grid-cols-[132px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,160px)_64px]">
        <span>État</span>
        <span className="min-w-0">Produit</span>
        <span className="min-w-0">Nom retenu</span>
        <span className="min-w-0">Conversion</span>
        <span className="text-center">Ventes</span>
      </div>

      {visibleRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D8AE77] bg-[#FFFDF8]/75 p-6 text-center text-sm font-black text-[#2F1D14]">
          Aucun produit ne correspond à la recherche.
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {visibleRows.map((row) => {
            const badge = ROW_STATE_BADGE[row.state];
            const stateLabel = row.noMovement
              ? 'Pas vendu'
              : (monthHasInventory || row.state === 'legacyFrozen' ? badge.label : 'Pas d\'inventaire');
            return (
              <li key={row.productId}>
                <button
                  type="button"
                  onClick={() => onOpen(row.productId)}
                  aria-label={`Ouvrir le détail de ${row.name}`}
                  aria-pressed={selectedProductId === row.productId}
                  className={`flex min-h-[56px] w-full min-w-0 max-w-full flex-wrap items-start gap-x-3 gap-y-1 rounded-2xl border p-3 text-left md:grid md:grid-cols-[132px_minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,160px)_64px] md:items-start md:gap-y-0 shadow-[0_6px_16px_rgba(66,42,24,0.06)] transition hover:bg-white ${selectedProductId === row.productId ? 'border-[#C86F24] bg-white' : 'border-[#D8CAB8] bg-[#FFFDF8]'}`}
                >
                  <span className={`mt-1 inline-flex min-h-[32px] w-[132px] max-w-full shrink-0 items-center justify-center rounded-full border px-3 text-sm font-black ${badge.className}`}>
                    {stateLabel}
                  </span>
                  <span className="flex min-h-[40px] min-w-0 flex-1 basis-[200px] flex-col justify-center md:basis-auto">
                    <span className="line-clamp-2 break-words text-sm font-black text-[#2F1D14]">{row.name}</span>
                    <span className="line-clamp-2 break-words text-sm font-semibold italic text-[#6B4E3A] md:hidden">
                      {row.retainedName || 'Aucun nom retenu'}
                    </span>
                  </span>
                  <span className="hidden min-h-[40px] min-w-0 items-center break-words text-sm font-semibold italic text-[#6B4E3A] md:flex">
                    {row.retainedName || '–'}
                  </span>
                  <span className="flex min-h-[40px] min-w-0 max-w-full items-center break-words text-sm font-bold text-[#6A432D]">
                    {row.conversion || '–'}
                  </span>
                  <span className="flex min-h-[40px] min-w-0 items-center justify-center text-sm font-black text-[#2F1D14]">
                    {monthHasInventory || row.state === 'legacyFrozen' ? row.salesText : '–'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};

export default RatiosTable;
