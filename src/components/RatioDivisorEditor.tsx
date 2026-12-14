import React, { useState } from 'react';

const actionButtonClass =
  'min-h-[44px] rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

interface RatioDivisorEditorProps {
  disabled: boolean;
  unitLabel: string;
  importUnit: string;
  productUnit: string;
  initialValue?: number;
  onSubmit: (divisor: number) => void;
}

// Conversion d'unité : « 1 kg = [valeur] pièce », validée par un bouton. Rien n'est écrit avant.
const RatioDivisorEditor: React.FC<RatioDivisorEditorProps> = ({
  disabled,
  unitLabel,
  importUnit,
  productUnit,
  initialValue,
  onSubmit,
}) => {
  const [draft, setDraft] = useState(initialValue !== undefined ? String(initialValue).replace('.', ',') : '');
  const parsed = Number(draft.replace(',', '.'));
  const isValid = draft.trim() !== '' && Number.isFinite(parsed) && parsed > 0;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-xs font-black text-[#6A432D]">1 {productUnit || 'unité du produit'} =</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        placeholder="Ex : 1,818"
        aria-label={unitLabel}
        onChange={(event) => setDraft(event.target.value)}
        disabled={disabled}
        className="min-h-[44px] w-32 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black text-[#6A432D] outline-none focus:border-[#C86F24]"
      />
      <span className="text-xs font-black text-[#6A432D]">{importUnit || 'unité du fichier'}</span>
      <button
        type="button"
        disabled={disabled || !isValid}
        onClick={() => onSubmit(parsed)}
        className={actionButtonClass}
      >
        Valider la conversion
      </button>
    </div>
  );
};

export default RatioDivisorEditor;
