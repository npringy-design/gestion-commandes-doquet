import React, { useState } from 'react';
import type { LineLink } from '../../utils/orderTemplateImportDiff';
import { matchesSearch } from '../../utils/orderTemplateSearch';
import { secondaryButtonClass } from './orderTemplateStyles';

export interface PickerProduct {
  id: string;
  name: string;
}

interface TemplateLinkPickerProps {
  // Réponse donnée ; undefined : pas encore de réponse.
  value: LineLink | undefined;
  // Produit proposé (présélection) tant qu'il n'y a pas de réponse.
  proposalProductId?: string;
  // Produits du fournisseur seulement.
  products: PickerProduct[];
  // Produits proposés en premier (meilleurs candidats).
  suggestedIds: string[];
  onChange: (link: LineLink) => void;
  // Doublon du PDF : propose « Ne pas importer (doublon) ».
  allowSkip?: boolean;
}

// Liste de choix avec recherche : les produits du fournisseur, plus « Nouveau produit ».
const TemplateLinkPicker: React.FC<TemplateLinkPickerProps> = ({ value, proposalProductId, products, suggestedIds, onChange, allowSkip }) => {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const nameOf = (id: string): string => products.find(product => product.id === id)?.name ?? id;
  const label = value
    ? (value.kind === 'new' ? 'Nouveau produit' : value.kind === 'skip' ? 'Ne pas importer (doublon)' : nameOf(value.productId))
    : proposalProductId ? `Proposition : ${nameOf(proposalProductId)}` : 'À choisir';
  const suggested = suggestedIds
    .map(id => products.find(product => product.id === id))
    .filter((product): product is PickerProduct => product !== undefined);
  const others = products.filter(product => !suggestedIds.includes(product.id));
  const list = [...suggested, ...others].filter(product => matchesSearch(product.name, search));
  const pick = (link: LineLink) => { onChange(link); setOpen(false); setSearch(''); };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(current => !current)}
        className={`${secondaryButtonClass} w-full text-left ${value ? '' : 'border-amber-400 bg-amber-50'}`}
        aria-expanded={open}
      >
        {label}
      </button>
      {open && (
        <div className="absolute left-0 right-0 z-20 mt-1 rounded-lg border-2 border-[#E2C39B] bg-white p-2 shadow-lg">
          <input
            type="search"
            autoFocus
            value={search}
            onChange={event => setSearch(event.target.value)}
            placeholder="Rechercher un produit"
            className="mb-2 w-full rounded border border-[#E2C39B] px-2 py-1 text-sm"
          />
          <ul className="max-h-60 overflow-y-auto text-sm">
            <li>
              <button type="button" onClick={() => pick({ kind: 'new' })} className="w-full rounded px-2 py-1 text-left font-black hover:bg-[#FFF1DC]">
                Nouveau produit
              </button>
            </li>
            {allowSkip && (
              <li>
                <button type="button" onClick={() => pick({ kind: 'skip' })} className="w-full rounded px-2 py-1 text-left font-black hover:bg-[#FFF1DC]">
                  Ne pas importer (doublon)
                </button>
              </li>
            )}
            {list.map(product => (
              <li key={product.id}>
                <button
                  type="button"
                  onClick={() => pick({ kind: 'product', productId: product.id })}
                  className="w-full rounded px-2 py-1 text-left hover:bg-[#FFF1DC]"
                >
                  {product.name}
                </button>
              </li>
            ))}
            {list.length === 0 && <li className="px-2 py-1 text-[#6A432D]">Aucun produit trouvé</li>}
          </ul>
        </div>
      )}
    </div>
  );
};

export default TemplateLinkPicker;
