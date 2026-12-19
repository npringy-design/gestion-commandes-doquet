import React from 'react';
import type { TemplateImportDiff } from '../../utils/orderTemplateImportDiff';
import { secondaryButtonClass } from './orderTemplateStyles';

interface TemplateAbsentProductsProps {
  items: TemplateImportDiff['removed'];
  productName: (productId: string) => string;
  onSetKeep: (productIds: string[], kept: boolean) => void;
}

// « Retirer » / « Garder » : le bouton actif est plein, l'autre vide.
const choiceClass = (active: boolean, filled: string, outline: string): string => (
  `rounded-lg border-2 px-3 py-1 text-xs font-black uppercase ${active ? `${filled} text-white` : `bg-white ${outline}`}`
);

// Produits du fournisseur sans ligne dans le PDF : même liste au premier import et au réimport.
const TemplateAbsentProducts: React.FC<TemplateAbsentProductsProps> = ({ items, productName, onSetKeep }) => {
  const allIds = items.map(item => item.productId);
  return (
    <>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" onClick={() => onSetKeep(allIds, true)} className={secondaryButtonClass}>Tout garder</button>
        <button type="button" onClick={() => onSetKeep(allIds, false)} className={secondaryButtonClass}>Tout retirer</button>
      </div>
      <ul className="mt-1 text-sm">
        {items.map(item => (
          <li key={item.productId} className="flex flex-wrap items-center gap-2 py-1">
            <span className="break-words">{productName(item.productId)}</span>
            <span className="flex gap-1">
              <button
                type="button"
                onClick={() => onSetKeep([item.productId], false)}
                aria-pressed={!item.kept}
                className={choiceClass(!item.kept, 'border-[#B5412D] bg-[#B5412D]', 'border-[#B5412D] text-[#B5412D]')}
              >
                Retirer
              </button>
              <button
                type="button"
                onClick={() => onSetKeep([item.productId], true)}
                aria-pressed={item.kept}
                className={choiceClass(item.kept, 'border-green-700 bg-green-700', 'border-green-700 text-green-800')}
              >
                Garder
              </button>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
};

export default TemplateAbsentProducts;
