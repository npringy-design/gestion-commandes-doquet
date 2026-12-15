import React, { useState } from 'react';
import {
  type TakeRateLinkProposal,
  type TakeRateUnlinkedSale,
} from '../utils/takeRateMappingModel';

type Props = {
  proposals: TakeRateLinkProposal[];
  unlinkedSales: TakeRateUnlinkedSale[];
  disabled: boolean;
  onLink: (rowId: string, importLabel: string) => void;
};

const formatInt = (value: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value);
const formatAmount = (value: number) =>
  `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value)} €`;

const REASON_LABELS: Record<TakeRateLinkProposal['reason'], string> = {
  several: 'Plusieurs ventes possibles',
  shared: 'Vente aussi possible pour un autre produit',
  price: 'Prix de caisse différent du prix du classeur',
};

// Propositions de liaison à confirmer et ventes importées qu'aucun produit ne revendique (de la plus vendue à la moins vendue).
// Les ventes à 0 € (accompagnements, sauces comprises dans le plat) sont masquées par défaut.
const TakeRateUnlinkedPanel: React.FC<Props> = ({ proposals, unlinkedSales, disabled, onLink }) => {
  const [showFree, setShowFree] = useState(false);
  const [open, setOpen] = useState(false);
  const visibleSales = unlinkedSales.filter(item => showFree || !item.free);
  const hiddenFree = unlinkedSales.length - unlinkedSales.filter(item => !item.free).length;

  if (proposals.length === 0 && unlinkedSales.length === 0) return null;

  return (
    <div className="border-b border-[#E5C27A] bg-[#FFFBEF] px-4 py-2 text-[12px] text-[#5B321E] sm:px-5" data-testid="take-rate-unlinked-panel">
      <button
        type="button"
        onClick={() => setOpen(value => !value)}
        className="flex w-full items-center justify-between gap-3 text-left font-black"
        aria-expanded={open}
      >
        <span>
          {proposals.length > 0 ? `${proposals.length} proposition${proposals.length > 1 ? 's' : ''} à confirmer · ` : ''}
          {visibleSales.length} vente{visibleSales.length > 1 ? 's' : ''} non reliée{visibleSales.length > 1 ? 's' : ''}
        </span>
        <span aria-hidden>{open ? '▾' : '▸'}</span>
      </button>

      {open ? (
        <div className="mt-2 grid gap-4 lg:grid-cols-2">
          <div>
            <p className="mb-1 text-[10px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Propositions à confirmer</p>
            {proposals.length === 0 ? (
              <p className="text-[#8A6418]">Aucune proposition.</p>
            ) : (
              <ul className="space-y-2">
                {proposals.map(proposal => (
                  <li key={proposal.rowId} className="rounded-xl border border-[#EBC28A] bg-white px-3 py-2">
                    <p className="font-black">{proposal.rowLabel}</p>
                    <p className="text-[10px] font-semibold text-[#9A6A13]">{REASON_LABELS[proposal.reason]}</p>
                    <ul className="mt-1 space-y-1">
                      {proposal.candidates.map(candidate => (
                        <li key={candidate.label} className="flex items-center justify-between gap-2">
                          <span>
                            {candidate.label}
                            {candidate.priceCheck === 'mismatch' ? <span className="ml-1 text-[#B45309]">(prix différent)</span> : null}
                          </span>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => onLink(proposal.rowId, candidate.label)}
                            className="rounded-full border border-[#D8A640] bg-[#FFE8A8] px-3 py-1 text-[10px] font-black uppercase disabled:opacity-40"
                          >
                            Relier
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-[0.12em] text-[#A85F2A]">Ventes non reliées (par quantité)</p>
              {hiddenFree > 0 || showFree ? (
                <label className="flex items-center gap-1 text-[11px] font-semibold">
                  <input type="checkbox" checked={showFree} onChange={event => setShowFree(event.target.checked)} />
                  Afficher les ventes à 0 € ({hiddenFree})
                </label>
              ) : null}
            </div>
            <ul className="max-h-72 space-y-1 overflow-y-auto pr-1">
              {visibleSales.map(item => (
                <li key={item.label} className="flex items-baseline justify-between gap-2 border-b border-[#F0DDB8] py-0.5">
                  <span className="truncate">
                    {item.label}
                    {item.probableProducts.length > 0 ? (
                      <span className="ml-1 text-[#8A6418]">→ {item.probableProducts.slice(0, 2).join(' ou ')}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-black">
                    {formatInt(item.quantity)}{item.amount > 0 ? ` · ${formatAmount(item.amount)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default TakeRateUnlinkedPanel;
