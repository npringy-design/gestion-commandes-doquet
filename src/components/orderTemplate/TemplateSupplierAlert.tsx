import React from 'react';
import type { SupplierConfig } from '../../types';
import type { ImportTargetPrompt } from './orderTemplateTypes';
import { primaryButtonClass, secondaryButtonClass } from './orderTemplateStyles';

interface TemplateSupplierAlertProps {
  targetPrompt: ImportTargetPrompt;
  supplierOptions: SupplierConfig[];
  supplierNameOf: (supplierId: string) => string;
  onImportHere: (supplierId: string) => void;
  onChooseSupplier: (supplierId: string) => void;
  onRejectRecognized: () => void;
  onShowAllSuppliers: () => void;
  onChooseAnotherPdf: () => void;
  onEditColumns: () => void;
  onCancel: () => void;
}

// Fournisseur reconnu à confirmer, à choisir, ou contenu d'un autre fournisseur (blocage).
const TemplateSupplierAlert: React.FC<TemplateSupplierAlertProps> = ({
  targetPrompt, supplierOptions, supplierNameOf, onImportHere, onChooseSupplier, onRejectRecognized,
  onShowAllSuppliers, onChooseAnotherPdf, onEditColumns, onCancel,
}) => (
      <div className="mt-4 rounded-lg border border-[#E2C39B] bg-white/70 p-3 text-sm text-[#2F1D14]">
        {targetPrompt.alert ? (
          <>
            <p className="font-black text-[#9B3F21]">
              Ce PDF ressemble à « {supplierNameOf(targetPrompt.alert.recognizedSupplierId)} », pas à « {supplierNameOf(targetPrompt.alert.chosenSupplierId)} ».
            </p>
            <p className="mt-1 text-[#6A432D]">Rien n’a été enregistré.</p>
          </>
        ) : targetPrompt.mode === 'recognized' && targetPrompt.supplierId ? (
          <p className="font-black">
            Fournisseur reconnu : « {supplierNameOf(targetPrompt.supplierId)} » ({targetPrompt.lines.length} ligne(s) lue(s)).
          </p>
        ) : targetPrompt.userRejected ? (
          <p className="font-black">Choisis le fournisseur :</p>
        ) : (
          <p className="font-black">Je ne reconnais pas le fournisseur de ce PDF. Choisis-le :</p>
        )}
        <div className="mt-3 flex flex-wrap gap-3">
          {targetPrompt.alert ? (
            <>
              <button
                type="button"
                onClick={() => onImportHere(targetPrompt.alert!.recognizedSupplierId)}
                className={primaryButtonClass(true)}
              >
                Importer chez {supplierNameOf(targetPrompt.alert.recognizedSupplierId)}
              </button>
              <button type="button" onClick={onChooseAnotherPdf} className={secondaryButtonClass}>
                Choisir un autre PDF
              </button>
              {!targetPrompt.showAllSuppliers && (
                <button
                  type="button"
                  onClick={onShowAllSuppliers}
                  className={secondaryButtonClass}
                >
                  Choisir un autre fournisseur
                </button>
              )}
              {targetPrompt.showAllSuppliers && supplierOptions.map(config => (
                <button
                  key={`target-${config.id}`}
                  type="button"
                  onClick={() => onChooseSupplier(config.id)}
                  className={secondaryButtonClass}
                >
                  {config.name}
                </button>
              ))}
            </>
          ) : targetPrompt.mode === 'recognized' && targetPrompt.supplierId ? (
            <>
              <button
                type="button"
                onClick={() => onImportHere(targetPrompt.supplierId as string)}
                className={primaryButtonClass(true)}
              >
                Importer chez {supplierNameOf(targetPrompt.supplierId)}
              </button>
              <button type="button" onClick={onRejectRecognized} className={secondaryButtonClass}>
                Ce n’est pas lui
              </button>
            </>
          ) : (
            supplierOptions.map(config => (
              <button
                key={`target-${config.id}`}
                type="button"
                onClick={() => onChooseSupplier(config.id)}
                className={secondaryButtonClass}
              >
                {config.name}
              </button>
            ))
          )}
          {!targetPrompt.pending.raster && (
            <button type="button" onClick={onEditColumns} className={secondaryButtonClass}>
              Modifier les colonnes
            </button>
          )}
          <button type="button" onClick={onCancel} className={secondaryButtonClass}>Annuler</button>
        </div>
      </div>
);

export default TemplateSupplierAlert;
