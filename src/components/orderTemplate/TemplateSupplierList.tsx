import React from 'react';
import type { SupplierConfig } from '../../types';
import { getTemplateRowActions, type TemplateSupplierStatus } from '../../utils/orderTemplateSupplierStatus';
import type { ColumnRole } from '../../utils/orderTemplateColumnRoles';
import TemplateColumnConfirm from './TemplateColumnConfirm';
import TemplateSupplierAlert from './TemplateSupplierAlert';
import {
  TEMPLATE_STATE_CLASSES,
  TEMPLATE_STATE_LABELS,
  type ImportTargetPrompt,
  type PendingImport,
  type ProcessingStep,
} from './orderTemplateTypes';
import { cardClass, primaryButtonClass, secondaryButtonClass } from './orderTemplateStyles';

interface TemplateSupplierListProps {
  canImport: boolean;
  isProcessing: boolean;
  step: ProcessingStep;
  statusLabel: string;
  analysisProgress: number;
  fileInputRef: React.RefObject<HTMLInputElement | null>;
  onFileInputChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onDropFile: (event: React.DragEvent<HTMLElement>) => void;
  isDragging: boolean;
  setIsDragging: (value: boolean) => void;
  pendingImport: PendingImport | null;
  targetPrompt: ImportTargetPrompt | null;
  supplierOptions: SupplierConfig[];
  supplierStatuses: TemplateSupplierStatus[];
  supplierNameOf: (supplierId: string) => string;
  onOpenSupplier: (supplierId: string) => void;
  onClearSupplier: (supplierId: string) => void;
  onChangeRole: (columnIndex: number, role: ColumnRole) => void;
  onConfirmColumns: () => void;
  onCancelImport: () => void;
  onImportRecognized: () => void;
  onChooseSupplier: (supplierId: string) => void;
  onShowAllSuppliers: () => void;
  onChooseAnotherPdf: () => void;
  onEditColumns: () => void;
}

// Écran 1 : importer un PDF et choisir la trame d'un fournisseur.
const TemplateSupplierList: React.FC<TemplateSupplierListProps> = ({
  canImport, isProcessing, step, statusLabel, analysisProgress, fileInputRef, onFileInputChange, onDropFile,
  isDragging, setIsDragging, pendingImport, targetPrompt, supplierOptions, supplierStatuses, supplierNameOf,
  onOpenSupplier, onClearSupplier, onChangeRole, onConfirmColumns, onCancelImport, onImportRecognized, onChooseSupplier,
  onShowAllSuppliers, onChooseAnotherPdf, onEditColumns,
}) => {
  const toReviewCount = supplierStatuses.filter(status => status.state !== 'upToDate').length;
  return (
    <>
      <section
        className={`${cardClass} ${isDragging ? 'ring-2 ring-[#C86F24]' : ''}`}
        onDragOver={(event) => { event.preventDefault(); if (canImport) setIsDragging(true); }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={onDropFile}
      >
        <h2 className="text-lg font-black text-[#2F1D14]">Nouvelle trame reçue ?</h2>
        <p className="mt-1 text-sm text-[#6A432D]">
          Choisis le PDF ou dépose-le ici. Le fournisseur est reconnu tout seul.
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf"
          onChange={onFileInputChange}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => canImport && fileInputRef.current?.click()}
          disabled={!canImport || isProcessing || targetPrompt !== null}
          className={`mt-4 ${primaryButtonClass(canImport && !isProcessing && targetPrompt === null)}`}
        >
          {isProcessing ? 'Traitement en cours…' : 'Importer un PDF'}
        </button>

        {isProcessing && (
          <div className="mt-4 rounded-lg bg-white/60 p-3">
            <p className="text-sm font-semibold text-[#6A432D]">{statusLabel || 'Traitement en cours…'}</p>
            {step === 'ocr' && (
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#F4E8D8]">
                <div className="h-full rounded-full bg-[#C86F24] transition-all" style={{ width: `${analysisProgress}%` }} />
              </div>
            )}
          </div>
        )}

        {!isProcessing && pendingImport && !targetPrompt && (
          <TemplateColumnConfirm
            pendingImport={pendingImport}
            canImport={canImport}
            onChangeRole={onChangeRole}
            onConfirm={onConfirmColumns}
            onCancel={onCancelImport}
          />
        )}

        {!isProcessing && targetPrompt && (
          <TemplateSupplierAlert
            targetPrompt={targetPrompt}
            supplierOptions={supplierOptions}
            supplierNameOf={supplierNameOf}
            onImportRecognized={onImportRecognized}
            onChooseSupplier={onChooseSupplier}
            onShowAllSuppliers={onShowAllSuppliers}
            onChooseAnotherPdf={onChooseAnotherPdf}
            onEditColumns={onEditColumns}
            onCancel={onCancelImport}
          />
        )}
      </section>

      <section className={cardClass}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-black text-[#2F1D14]">Tes fournisseurs</h2>
          <p className="text-sm font-semibold text-[#6A432D]">
            {toReviewCount} à traiter, affichés en premier
          </p>
        </div>
        {supplierStatuses.length === 0 ? (
          <p className="mt-4 rounded-xl border border-dashed border-[#D8AE77] bg-white/50 p-3 text-sm font-semibold text-[#8B6B54]">
            Aucun fournisseur.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b-2 border-[#E2C39B]">
                  <th className="pb-3 pr-4 font-black text-[#2F1D14]">Fournisseur</th>
                  <th className="pb-3 pr-4 font-black text-[#2F1D14]">Produits</th>
                  <th className="pb-3 pr-4 font-black text-[#2F1D14]">Trame</th>
                  <th className="w-[19rem] pb-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {supplierStatuses.map((status) => (
                  <tr key={status.supplierId} className="border-b border-[#E8D8C8]">
                    <td className="py-2 pr-4">
                      <button
                        type="button"
                        onClick={() => onOpenSupplier(status.supplierId)}
                        disabled={!canImport}
                        className="text-left font-black text-[#3A2116] underline-offset-2 hover:underline disabled:opacity-50"
                      >
                        {supplierNameOf(status.supplierId)}
                      </button>
                    </td>
                    <td className="py-2 pr-4 font-semibold text-[#6A432D]">{status.productCount}</td>
                    <td className="py-2 pr-4">
                      <span className={`rounded-full px-3 py-1 text-xs font-black ${TEMPLATE_STATE_CLASSES[status.state]}`}>
                        {TEMPLATE_STATE_LABELS[status.state]}
                      </span>
                    </td>
                    <td className="py-2">
                      {/* Deux emplacements de largeur fixe : les boutons restent alignés d'une ligne à l'autre. */}
                      <div className="grid w-[19rem] grid-cols-2 gap-2">
                        {getTemplateRowActions(status).canView ? (
                          <button
                            type="button"
                            onClick={() => onOpenSupplier(status.supplierId)}
                            disabled={!canImport}
                            className={secondaryButtonClass}
                          >
                            Voir la trame
                          </button>
                        ) : <span />}
                        {getTemplateRowActions(status).canClear ? (
                          <button
                            type="button"
                            onClick={() => onClearSupplier(status.supplierId)}
                            disabled={!canImport}
                            className={secondaryButtonClass}
                          >
                            Vider la trame
                          </button>
                        ) : <span />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
};

export default TemplateSupplierList;
