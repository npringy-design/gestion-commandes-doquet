import React from 'react';
import { COLUMN_ROLES, COLUMN_ROLE_LABELS, type ColumnRole } from '../../utils/orderTemplateColumnRoles';
import type { PendingImport } from './orderTemplateTypes';
import { primaryButtonClass, secondaryButtonClass } from './orderTemplateStyles';

interface TemplateColumnConfirmProps {
  pendingImport: PendingImport;
  canImport: boolean;
  onChangeRole: (columnIndex: number, role: ColumnRole) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

// Confirmation du rôle de chaque colonne du PDF (article, unité de stockage, conditionnement).
const TemplateColumnConfirm: React.FC<TemplateColumnConfirmProps> = ({ pendingImport, canImport, onChangeRole, onConfirm, onCancel }) => (
      <div className="mt-4 rounded-lg border border-[#E2C39B] bg-white/70 p-3 text-sm text-[#2F1D14]">
        <p className="font-black">Colonnes de la trame</p>
        {pendingImport.scanned && (
          <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 font-semibold text-amber-900">
            PDF scanné : lecture moins fiable, contrôle obligatoire.
          </p>
        )}
        <p className="mt-2 text-[#6A432D]">
          {pendingImport.scanned
            ? 'Confirme le rôle de chaque colonne avant l’import : le PDF est scanné.'
            : 'Confirme le rôle de chaque colonne avant l’import : l’application hésite.'}
        </p>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr>
                {pendingImport.visibleColumns.map((column) => (
                  <th key={column} className="min-w-[140px] pb-2 pr-3 align-top">
                    <span className="mb-1 block font-bold text-[#8B6B54]">
                      {pendingImport.headerTexts[column] || `Colonne ${column + 1}`}
                    </span>
                    <select
                      value={pendingImport.roles[column] ?? 'ignore'}
                      onChange={(event) => onChangeRole(column, event.target.value as ColumnRole)}
                      className="w-full rounded-md border-2 border-[#E2C39B] bg-[#FFFDF8] px-2 py-1 text-xs font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none"
                    >
                      {COLUMN_ROLES.map((role) => (
                        <option key={role} value={role}>{COLUMN_ROLE_LABELS[role]}</option>
                      ))}
                    </select>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {pendingImport.previewRows.map((row, rowIndex) => (
                <tr key={rowIndex} className="border-t border-[#E8D8C8]">
                  {pendingImport.visibleColumns.map((column) => (
                    <td key={column} className="py-1 pr-3 align-top">{row[column]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-3 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canImport || !pendingImport.roles.includes('article')}
            className={primaryButtonClass(canImport && pendingImport.roles.includes('article'))}
          >
            Importer avec ces colonnes
          </button>
          <button type="button" onClick={onCancel} className={secondaryButtonClass}>Annuler</button>
        </div>
        {!pendingImport.roles.includes('article') && (
          <p className="mt-1 text-xs font-semibold text-[#9B3F21]">Désigne la colonne Article pour importer.</p>
        )}
      </div>
);

export default TemplateColumnConfirm;
