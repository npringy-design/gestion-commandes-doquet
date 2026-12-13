import React, { useState } from 'react';
import type { AiSuggestion } from '../utils/aiLinkSuggestions';

export interface AiSuggestionRow extends AiSuggestion {
  productId: string;
  productName: string;
  // Diviseur applicable : import au kilo et produit sans diviseur saisi.
  divisorApplicable: boolean;
}

export interface AiProductChoice {
  id: string;
  name: string;
}

interface AiSuggestionsPanelProps {
  canEdit: boolean;
  loading: boolean;
  error: string | null;
  info: string | null;
  rows: AiSuggestionRow[];
  productChoices: AiProductChoice[];
  onRun: () => void;
  onAccept: (row: AiSuggestionRow, productId: string, applyDivisor: boolean) => void;
  onReject: (label: string) => void;
}

const buttonClass =
  'rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const CONFIDENCE_LABELS: Record<AiSuggestion['confidence'], string> = {
  high: 'Confiance élevée',
  medium: 'Confiance moyenne',
  low: 'Confiance faible',
};

const SuggestionRow: React.FC<{
  row: AiSuggestionRow;
  canEdit: boolean;
  productChoices: AiProductChoice[];
  onAccept: AiSuggestionsPanelProps['onAccept'];
  onReject: AiSuggestionsPanelProps['onReject'];
}> = ({ row, canEdit, productChoices, onAccept, onReject }) => {
  const [chosenId, setChosenId] = useState(row.productId);
  const [applyDivisor, setApplyDivisor] = useState(row.divisorApplicable);
  const changed = chosenId !== row.productId;

  return (
    <div className="rounded-2xl border border-[#E2C39B] bg-[#FFFDF8] p-3">
      <p className="text-sm font-black text-[#2F1D14]">{row.label}</p>
      <p className="text-[11px] font-semibold text-[#8B6B54]">
        {CONFIDENCE_LABELS[row.confidence]} · produit proposé : {row.productName}
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          value={chosenId}
          onChange={(event) => setChosenId(event.target.value)}
          disabled={!canEdit}
          className="max-w-[260px] rounded-xl border border-[#E2C39B] bg-white px-2 py-2 text-xs font-bold text-[#6A432D]"
          aria-label="Choisir un autre produit"
        >
          {productChoices.map((choice) => (
            <option key={choice.id} value={choice.id}>{choice.name}</option>
          ))}
        </select>
        {row.divisor !== null && !changed && (
          <label className="flex items-center gap-1 text-[11px] font-bold text-[#6A432D]">
            <input
              type="checkbox"
              checked={applyDivisor}
              disabled={!canEdit || !row.divisorApplicable}
              onChange={(event) => setApplyDivisor(event.target.checked)}
            />
            Diviseur proposé : {row.divisor}
            {!row.divisorApplicable && ' (non applicable)'}
          </label>
        )}
        <button
          type="button"
          disabled={!canEdit}
          onClick={() => onAccept(row, chosenId, applyDivisor && !changed && row.divisorApplicable)}
          className={buttonClass}
          aria-label="Valider la suggestion"
        >
          ✓ {changed ? 'Lier à ce produit' : 'Valider'}
        </button>
        <button type="button" onClick={() => onReject(row.label)} className={buttonClass} aria-label="Refuser la suggestion">
          ✗ Refuser
        </button>
      </div>
    </div>
  );
};

// Test réservé à un compte : rien n'est lié sans clic, et la liaison manuelle reste
// disponible quoi qu'il arrive avec le service d'IA.
const AiSuggestionsPanel: React.FC<AiSuggestionsPanelProps> = ({
  canEdit,
  loading,
  error,
  info,
  rows,
  productChoices,
  onRun,
  onAccept,
  onReject,
}) => (
  <section className="flex-none rounded-[24px] border border-[#8FB4D9] bg-[#EEF5FC] p-3 shadow-[0_10px_22px_rgba(66,42,24,0.08)]">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#2F6A9F]">Test IA · compte réservé</p>
        <p className="text-sm font-black text-[#2F1D14]">Suggestions pour les libellés non retrouvés</p>
      </div>
      <button type="button" disabled={!canEdit || loading} onClick={onRun} className={buttonClass}>
        {loading ? 'Analyse en cours…' : 'Suggestions IA'}
      </button>
    </div>
    {error && (
      <p role="alert" className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-800">
        {error}
      </p>
    )}
    {info && !error && <p className="mt-2 text-xs font-semibold text-[#6A432D]">{info}</p>}
    {rows.length > 0 && (
      <div className="mt-2 max-h-[300px] space-y-2 overflow-y-auto pr-1">
        {rows.map((row) => (
          <SuggestionRow
            key={row.label}
            row={row}
            canEdit={canEdit}
            productChoices={productChoices}
            onAccept={onAccept}
            onReject={onReject}
          />
        ))}
      </div>
    )}
  </section>
);

export default AiSuggestionsPanel;
