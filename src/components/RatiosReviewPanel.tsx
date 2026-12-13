import React, { useState } from 'react';
import RatiosMappingPopover from './RatiosMappingPopover';

export interface RatioReviewCandidate {
  name: string;
  grammageDiffers: boolean;
}

export type RatioReviewItem =
  | {
      kind: 'link';
      productId: string;
      productName: string;
      expectedName: string;
      candidates: RatioReviewCandidate[];
    }
  | {
      kind: 'divisor';
      productId: string;
      productName: string;
      expectedName: string;
    };

// Recherche IA (compte réservé, TEST) : pour chaque produit à revoir, son libellé dans l'inventaire.
export interface RatioReviewAi {
  loading: boolean;
  error: string | null;
  info: string | null;
  labelByProductId: Record<string, string>;
  // Produits déjà cherchés : sans libellé proposé, « aucun libellé trouvé (IA) ».
  searchedIds: string[];
  onRun: () => void;
  onAccept: (productId: string, label: string) => void;
}

interface RatiosReviewPanelProps {
  items: RatioReviewItem[];
  orphanNames: string[];
  monthLabel: string;
  canEdit: boolean;
  onConfirmAlias: (productId: string, importName: string) => void;
  onNoMovement: (productId: string) => void;
  onSetDivisor: (productId: string, divisor: number) => void;
  ai?: RatioReviewAi;
}

const actionButtonClass =
  'rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const DivisorEditor: React.FC<{
  disabled: boolean;
  onSubmit: (divisor: number) => void;
}> = ({ disabled, onSubmit }) => {
  const [draft, setDraft] = useState('');
  const parsed = Number(draft.replace(',', '.'));
  const isValid = draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0;

  return (
    <div className="flex items-center gap-2">
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        placeholder="÷ KG→U (ex : 0,15)"
        onChange={(event) => setDraft(event.target.value)}
        disabled={disabled}
        className="w-40 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black text-[#6A432D] outline-none focus:border-[#C86F24]"
      />
      <button
        type="button"
        disabled={disabled || !isValid}
        onClick={() => onSubmit(parsed)}
        className={actionButtonClass}
      >
        Valider le diviseur
      </button>
    </div>
  );
};

const RatiosReviewPanel: React.FC<RatiosReviewPanelProps> = ({
  items,
  orphanNames,
  monthLabel,
  canEdit,
  onConfirmAlias,
  onNoMovement,
  onSetDivisor,
  ai,
}) => {
  const [otherOpenFor, setOtherOpenFor] = useState<{ productId: string; rect: DOMRect } | null>(null);

  if (items.length === 0) return null;

  return (
    <section className="flex-none rounded-[24px] border border-[#D4922F] bg-[#FDF3E1] p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
      <div className="mb-2 flex flex-wrap items-baseline gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">À confirmer après l'import</p>
        <p className="text-sm font-black text-[#2F1D14]">
          {items.length} produit{items.length > 1 ? 's' : ''} · {monthLabel}
        </p>
        {ai && (
          <button
            type="button"
            disabled={!canEdit || ai.loading}
            onClick={ai.onRun}
            className={actionButtonClass}
          >
            {ai.loading ? 'Recherche IA…' : 'Chercher avec l\'IA'}
          </button>
        )}
      </div>
      {ai?.error && <p className="mb-2 text-xs font-bold text-red-700">{ai.error}</p>}
      {ai?.info && <p className="mb-2 text-xs font-bold text-[#6A432D]">{ai.info}</p>}

      <div className="max-h-[280px] space-y-2 overflow-y-auto pr-1">
        {items.map((item) => (
          <div key={item.productId} className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-sm font-black text-[#2F1D14]">{item.productName}</p>
                <p className="truncate text-[11px] font-semibold italic text-[#8B6B54]">
                  Nom attendu : {item.expectedName}
                </p>
              </div>
            </div>

            {item.kind === 'divisor' ? (
              <div className="mt-2">
                <p className="mb-1 text-[11px] font-bold text-[#6A432D]">
                  L'import est au kilo mais aucun poids n'est lisible (ou deux poids se contredisent) : saisissez le diviseur.
                </p>
                <DivisorEditor
                  disabled={!canEdit}
                  onSubmit={(divisor) => onSetDivisor(item.productId, divisor)}
                />
              </div>
            ) : (
              <div className="mt-2 space-y-1.5">
                {ai?.labelByProductId[item.productId] && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C86F24] bg-[#FFF1DC] px-3 py-1.5">
                    <span className="min-w-0 truncate text-xs font-bold text-[#2F1D14]">
                      {ai.labelByProductId[item.productId]}
                      <span className="ml-2 rounded-md bg-[#2F1D14] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#FFF7EA]">
                        IA
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => ai.onAccept(item.productId, ai.labelByProductId[item.productId])}
                      className={actionButtonClass}
                    >
                      C'est celui-ci
                    </button>
                  </div>
                )}
                {ai && !ai.labelByProductId[item.productId] && ai.searchedIds.includes(item.productId) && (
                  <p className="text-[11px] font-semibold italic text-[#8B6B54]">Aucun libellé trouvé (IA).</p>
                )}
                {item.candidates.map((candidate) => (
                  <div
                    key={candidate.name}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[#F4ECDD] px-3 py-1.5"
                  >
                    <span className="min-w-0 truncate text-xs font-bold text-[#6C3C2B]">
                      {candidate.name}
                      {candidate.grammageDiffers && (
                        <span className="ml-2 rounded-md bg-[#FDE2C0] px-1.5 py-0.5 text-[9px] font-black uppercase text-[#A05A28]">
                          Grammage différent
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      disabled={!canEdit}
                      onClick={() => onConfirmAlias(item.productId, candidate.name)}
                      className={actionButtonClass}
                    >
                      C'est celui-ci
                    </button>
                  </div>
                ))}
                {item.candidates.length === 0 && (
                  <p className="text-[11px] font-semibold text-[#8B6B54]">
                    Aucun nom proche dans l'import : choisissez « Autre » ou « Pas vendu ce mois ».
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={(event) => setOtherOpenFor({
                      productId: item.productId,
                      rect: event.currentTarget.getBoundingClientRect(),
                    })}
                    className={actionButtonClass}
                  >
                    Autre
                  </button>
                  <button
                    type="button"
                    disabled={!canEdit}
                    onClick={() => onNoMovement(item.productId)}
                    className={actionButtonClass}
                  >
                    Pas vendu ce mois
                  </button>
                  {otherOpenFor?.productId === item.productId && (
                    <RatiosMappingPopover
                      anchorRect={otherOpenFor.rect}
                      orphanNames={orphanNames}
                      onSelect={(name) => {
                        onConfirmAlias(item.productId, name);
                        setOtherOpenFor(null);
                      }}
                      onClose={() => setOtherOpenFor(null)}
                    />
                  )}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
};

export default RatiosReviewPanel;
