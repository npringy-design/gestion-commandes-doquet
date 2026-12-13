import React, { useState } from 'react';
import {
  INVENTORY_ROLE_LABELS,
  normalizeColumnText,
  type InventoryColumnChoices,
  type InventoryColumnRole,
} from '../utils/inventoryColumns';
import type { IgnoredImportLabel } from '../hooks/inventorySettingsModel';

interface InventoryImportSettingsPanelProps {
  canEdit: boolean;
  monthLabel: string;
  // Intitulés de la ligne d'en-tête détectée dans l'import du mois de travail.
  header: string[];
  // Colonnes indispensables que les mots-clés n'ont pas trouvées avec certitude.
  missingRoles: InventoryColumnRole[];
  sampleRows: string[][];
  unlinkedLabels: string[];
  ignoredLabels: IgnoredImportLabel[];
  onConfirmColumns: (choices: InventoryColumnChoices) => void;
  onIgnoreLabel: (label: string) => void;
  onReactivateLabel: (key: string) => void;
}

const buttonClass =
  'rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const InventoryImportSettingsPanel: React.FC<InventoryImportSettingsPanelProps> = ({
  canEdit,
  monthLabel,
  header,
  missingRoles,
  sampleRows,
  unlinkedLabels,
  ignoredLabels,
  onConfirmColumns,
  onIgnoreLabel,
  onReactivateLabel,
}) => {
  const [draft, setDraft] = useState<Partial<Record<InventoryColumnRole, number>>>({});
  const columnOptions = header
    .map((title, index) => ({ title: title.trim(), index }))
    .filter(option => option.title !== '');
  const allChosen = missingRoles.every(role => draft[role] !== undefined);

  const confirm = () => {
    const choices: InventoryColumnChoices = {};
    missingRoles.forEach(role => {
      const index = draft[role];
      if (index === undefined) return;
      const title = normalizeColumnText(header[index] ?? '');
      if (title) choices[role] = title;
    });
    onConfirmColumns(choices);
    setDraft({});
  };

  const hasLabelsSection = unlinkedLabels.length > 0 || ignoredLabels.length > 0;
  if (missingRoles.length === 0 && !hasLabelsSection) return null;

  return (
    <section className="flex-none space-y-2">
      {missingRoles.length > 0 && (
        <div className="rounded-[24px] border border-red-300 bg-red-50 p-3">
          <p className="text-[10px] font-black uppercase tracking-[0.18em] text-red-700">
            Colonnes de l'import à confirmer · {monthLabel}
          </p>
          <p className="mt-1 text-sm font-bold text-[#2F1D14]">
            Je n'ai pas trouvé avec certitude : {missingRoles.map(role => INVENTORY_ROLE_LABELS[role]).join(', ')}.
            Tant que ce n'est pas confirmé, aucune vente n'est lue pour ce mois. Votre choix est mémorisé pour ce
            site, sur tous les appareils.
          </p>
          <div className="mt-2 flex flex-wrap items-end gap-3">
            {missingRoles.map(role => (
              <label key={role} className="text-[11px] font-black uppercase tracking-[0.08em] text-[#6A432D]">
                {INVENTORY_ROLE_LABELS[role]}
                <select
                  disabled={!canEdit}
                  value={draft[role] ?? ''}
                  onChange={event => setDraft(prev => ({
                    ...prev,
                    [role]: event.target.value === '' ? undefined : Number(event.target.value),
                  }))}
                  className="mt-1 block w-56 rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-bold normal-case text-[#6A432D]"
                >
                  <option value="">Choisir la colonne…</option>
                  {columnOptions.map(option => (
                    <option key={option.index} value={option.index}>{option.title}</option>
                  ))}
                </select>
              </label>
            ))}
            <button type="button" disabled={!canEdit || !allChosen} onClick={confirm} className={buttonClass}>
              Confirmer ces colonnes
            </button>
          </div>
          {sampleRows.length > 0 && (
            <p className="mt-2 truncate text-[11px] font-semibold italic text-[#8B6B54]">
              Exemple de ligne : {sampleRows[0].join(' | ')}
            </p>
          )}
        </div>
      )}

      {hasLabelsSection && (
        <details className="rounded-[24px] border border-[#E2C39B] bg-[#FFFDF8] p-3">
          <summary className="cursor-pointer text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">
            Libellés de l'import · {unlinkedLabels.length} non lié{unlinkedLabels.length > 1 ? 's' : ''} ·{' '}
            {ignoredLabels.length} ignoré{ignoredLabels.length > 1 ? 's' : ''}
          </summary>
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            <div>
              <p className="mb-1 text-[11px] font-black uppercase text-[#6A432D]">Non liés à un produit</p>
              <div className="max-h-[220px] space-y-1 overflow-y-auto pr-1">
                {unlinkedLabels.map(label => (
                  <div key={label} className="flex items-center justify-between gap-2 rounded-xl bg-[#F4ECDD] px-3 py-1.5">
                    <span className="min-w-0 truncate text-xs font-bold text-[#2F1D14]">{label}</span>
                    <button type="button" disabled={!canEdit} onClick={() => onIgnoreLabel(label)} className={buttonClass}>
                      Ignorer
                    </button>
                  </div>
                ))}
                {unlinkedLabels.length === 0 && (
                  <p className="text-[11px] font-semibold text-[#8B6B54]">Aucun libellé en attente.</p>
                )}
              </div>
            </div>
            <div>
              <p className="mb-1 text-[11px] font-black uppercase text-[#6A432D]">
                Libellés ignorés (tous les mois, ce site)
              </p>
              <div className="max-h-[220px] space-y-1 overflow-y-auto pr-1">
                {ignoredLabels.map(item => (
                  <div key={item.key} className="flex items-center justify-between gap-2 rounded-xl bg-[#F4ECDD] px-3 py-1.5">
                    <span className="min-w-0 truncate text-xs font-bold text-[#2F1D14]">{item.label}</span>
                    <button type="button" disabled={!canEdit} onClick={() => onReactivateLabel(item.key)} className={buttonClass}>
                      Réactiver
                    </button>
                  </div>
                ))}
                {ignoredLabels.length === 0 && (
                  <p className="text-[11px] font-semibold text-[#8B6B54]">Aucun libellé ignoré.</p>
                )}
              </div>
            </div>
          </div>
        </details>
      )}
    </section>
  );
};

export default InventoryImportSettingsPanel;
