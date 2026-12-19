import React, { useState } from 'react';
import type { TemplateImportDiff } from '../../utils/orderTemplateImportDiff';
import { getRemovalSummary, type RemovalWarning } from '../../utils/orderTemplateImportReview';
import { secondaryButtonClass } from './orderTemplateStyles';

interface TemplateAbsentProductsProps {
  // Produits absents du PDF encore à décider, puis déjà décidés.
  undecided: TemplateImportDiff['removed'];
  decided: TemplateImportDiff['removed'];
  warning: RemovalWarning | null;
  productName: (productId: string) => string;
  onSetKeep: (productIds: string[], kept: boolean) => void;
  onApplyDefaults: () => void;
}

// Le bouton actif est plein, l'autre vide. Largeur fixe : les boutons restent alignés d'une ligne à l'autre.
const choiceClass = (active: boolean, filled: string, outline: string): string => (
  `w-24 rounded-lg border-2 py-1 text-xs font-black uppercase ${active ? `${filled} text-white` : `bg-white ${outline}`}`
);

// Produits du fournisseur sans ligne dans le PDF : même liste au premier import et au réimport.
const TemplateAbsentProducts: React.FC<TemplateAbsentProductsProps> = ({
  undecided, decided, warning, productName, onSetKeep, onApplyDefaults,
}) => {
  const [reviewing, setReviewing] = useState(false);
  const allIds = undecided.map(item => item.productId);

  // Nom à gauche (il passe à la ligne s'il est long), boutons dans une colonne de largeur fixe à droite.
  const renderRows = (items: TemplateImportDiff['removed'], isDecided: boolean) => (
    <ul className="mt-1 text-sm">
      {items.map(item => (
        <li key={item.productId} className="grid grid-cols-[minmax(0,1fr)_12.5rem] items-center gap-2 border-t border-[#E2C39B] py-1">
          <span className="break-words">{productName(item.productId)}</span>
          <span className="flex gap-2">
            <button
              type="button"
              onClick={() => onSetKeep([item.productId], false)}
              aria-pressed={isDecided && !item.kept}
              className={choiceClass(isDecided && !item.kept, 'border-[#B5412D] bg-[#B5412D]', 'border-[#B5412D] text-[#B5412D]')}
            >
              Retirer
            </button>
            <button
              type="button"
              onClick={() => onSetKeep([item.productId], true)}
              aria-pressed={isDecided && item.kept}
              className={choiceClass(isDecided && item.kept, 'border-green-700 bg-green-700', 'border-green-700 text-green-800')}
            >
              Garder
            </button>
          </span>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {warning && (
        <p role="alert" className="mt-2 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm font-black text-amber-900">
          {warning.message}
        </p>
      )}
      {undecided.length > 0 && (
        <>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => onSetKeep(allIds, true)} className={secondaryButtonClass}>Tout garder</button>
            <button type="button" onClick={() => onSetKeep(allIds, false)} className={secondaryButtonClass}>Tout retirer</button>
            <button type="button" onClick={onApplyDefaults} className={secondaryButtonClass}>Appliquer les choix par défaut</button>
          </div>
          {renderRows(undecided, false)}
        </>
      )}
      <p className="mt-2 text-sm font-black">
        {getRemovalSummary(decided)}
        {decided.length > 0 && (
          <button type="button" onClick={() => setReviewing(current => !current)} aria-expanded={reviewing} className="ml-3 underline">
            Revoir mes choix
          </button>
        )}
      </p>
      {reviewing && decided.length > 0 && renderRows(decided, true)}
    </>
  );
};

export default TemplateAbsentProducts;
