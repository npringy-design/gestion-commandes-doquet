import React from 'react';
import RatiosMappingPopover from './RatiosMappingPopover';
import RatioDivisorEditor from './RatioDivisorEditor';
import { ROW_STATE_BADGE } from './RatiosTable';
import { parseAliases } from '../utils/ratioImportNames';
import type { RatioRowState } from '../utils/ratioPageModel';

// Panneau de détail d'un produit : le même, qu'il soit ouvert depuis une carte « À vérifier » ou une ligne
// du tableau. Il lit le produit en direct : un geste met à jour en même temps la carte, la ligne, le badge
// et la barre. Rien n'est écrit en l'ouvrant.

export interface RatioSalesMonth {
  month: string;
  label: string;
  // « Pas d'inventaire » pour un mois sans fichier, jamais 0.
  text: string;
}

interface RatioProductPanelProps {
  product: { id: string; name: string; searchName: string; importDivisor?: number | '' };
  rowState: RatioRowState;
  noMovement: boolean;
  monthLabel: string;
  monthHasInventory: boolean;
  canEdit: boolean;
  offTemplate: boolean;
  templateName: string;
  avgRatio: number;
  sales: RatioSalesMonth[];
  unitLabel: string;
  importUnit: string;
  productUnit: string;
  importNamesToLink: string[];
  onClose: () => void;
  onRename: (name: string) => void;
  onAddAlias: (importName: string) => void;
  onRemoveAlias: (alias: string) => void;
  onSetDivisor: (divisor: number) => void;
  onNoMovement: () => void;
  onUnfreeze: () => void;
  onDelete: () => void;
}

const buttonClass =
  'min-h-[44px] rounded-xl border border-[#D8AE77] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-[#6A432D] transition hover:bg-white disabled:opacity-50';

const sectionTitleClass = 'mb-1 text-[9px] font-black uppercase tracking-[0.12em] text-[#A85F2A]';

const RatioProductPanel: React.FC<RatioProductPanelProps> = ({
  product,
  rowState,
  noMovement,
  monthLabel,
  monthHasInventory,
  canEdit,
  offTemplate,
  templateName,
  avgRatio,
  sales,
  unitLabel,
  importUnit,
  productUnit,
  importNamesToLink,
  onClose,
  onRename,
  onAddAlias,
  onRemoveAlias,
  onSetDivisor,
  onNoMovement,
  onUnfreeze,
  onDelete,
}) => {
  const [mappingRect, setMappingRect] = React.useState<DOMRect | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const mappingButtonRef = React.useRef<HTMLButtonElement | null>(null);
  const aliases = parseAliases(product.searchName);
  const badge = ROW_STATE_BADGE[rowState];
  const editable = canEdit && rowState !== 'legacyFrozen';
  const divisorValue = Number(product.importDivisor);

  React.useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[200] flex justify-end bg-[#2F1D14]/40" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <aside
        role="dialog"
        aria-label={`Détail de ${product.name}`}
        className="flex h-full w-full min-w-0 max-w-[560px] flex-col gap-4 overflow-y-auto overflow-x-hidden bg-[#FFFDF8] p-4 shadow-[-12px_0_32px_rgba(66,42,24,0.25)]"
      >
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-[0.18em] text-[#A85F2A]">{monthLabel}</p>
            <h3 className="min-w-0 [overflow-wrap:anywhere] text-lg font-black text-[#2F1D14]">{product.name}</h3>
            {templateName && (
              <p className="truncate text-[11px] font-semibold italic text-[#8B6B54]">Produit de la trame : {templateName}</p>
            )}
            <span className={`mt-2 inline-flex min-h-[32px] items-center rounded-full border px-3 text-[11px] font-black uppercase tracking-[0.06em] ${badge.className}`}>
              {noMovement ? 'Pas vendu' : (monthHasInventory || rowState === 'legacyFrozen' ? badge.label : 'Pas d\'inventaire')}
            </span>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer le détail" className={buttonClass}>
            Fermer
          </button>
        </div>

        <div>
          <p className={sectionTitleClass}>Nom affiché dans les commandes</p>
          <input
            className="min-h-[44px] w-full rounded-xl border border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase text-[#24160F] outline-none focus:border-[#C86F24]"
            key={`${product.id}-name-${product.name}`}
            defaultValue={product.name}
            placeholder="Nom visible dans les commandes..."
            disabled={!canEdit}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => {
              const next = event.target.value.trim();
              if (next && next !== product.name) onRename(next);
            }}
          />
        </div>

        <div>
          <p className={sectionTitleClass}>Noms reconnus dans l'import</p>
          <div className="flex flex-wrap items-center gap-2">
            {aliases.map((name) => (
              <span
                key={name}
                className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-lg border border-[#E2C39B] bg-[#FFFDF8] py-1 pl-2 pr-1 text-[11px] font-bold text-[#6C3C2B]"
              >
                <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
                {editable && (
                  <button
                    type="button"
                    onClick={() => onRemoveAlias(name)}
                    title="Retirer ce nom : le produit repasse à vérifier"
                    aria-label={`Retirer le nom ${name}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded text-[14px] font-black leading-none text-[#B5412D] hover:bg-[#FDECE6]"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}
            {aliases.length === 0 && (
              <span className="text-[11px] font-semibold text-[#8B6B54]">Aucun nom : associez-en un.</span>
            )}
            {editable && monthHasInventory && (
              <>
                <button
                  ref={mappingButtonRef}
                  type="button"
                  className={buttonClass}
                  onClick={() => setMappingRect(mappingRect ? null : mappingButtonRef.current?.getBoundingClientRect() ?? null)}
                >
                  Associer un nom
                </button>
                {mappingRect && (
                  <RatiosMappingPopover
                    anchorRect={mappingRect}
                    orphanNames={importNamesToLink}
                    onSelect={(name) => {
                      onAddAlias(name);
                      setMappingRect(null);
                    }}
                    onClose={() => setMappingRect(null)}
                  />
                )}
              </>
            )}
          </div>
        </div>

        <div>
          <p className={sectionTitleClass}>Conversion d'unité</p>
          {aliases.length === 0 ? (
            <p className="text-[11px] font-semibold text-[#8B6B54]">Associez d'abord un nom de l'import.</p>
          ) : (
            <RatioDivisorEditor
              key={`${product.id}-${monthLabel}-${product.importDivisor ?? ''}`}
              disabled={!editable}
              unitLabel={unitLabel}
              importUnit={importUnit}
              productUnit={productUnit}
              initialValue={Number.isFinite(divisorValue) && divisorValue > 0 ? divisorValue : undefined}
              onSubmit={onSetDivisor}
            />
          )}
        </div>

        <div>
          <p className={sectionTitleClass}>Ventes sur 12 mois · ratio moyen {avgRatio.toFixed(3)}</p>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
            {sales.map((entry) => (
              <li key={entry.month} className="flex min-w-0 items-baseline justify-between gap-2 border-b border-[#EEDFC9] py-1 text-xs">
                <span className="min-w-0 font-black text-[#6A432D]">{entry.label}</span>
                <span className={`text-right font-bold ${entry.text === 'Pas d\'inventaire' ? 'text-[11px] italic text-[#8B6B54]' : 'text-[#2F1D14]'}`}>
                  {entry.text}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[#E2C39B] pt-3">
          {editable && monthHasInventory && !noMovement && (
            <button type="button" className={buttonClass} onClick={onNoMovement}>
              Pas vendu ce mois
            </button>
          )}
          {rowState === 'legacyFrozen' && canEdit && (
            <button
              type="button"
              className={buttonClass}
              title="Rouvrir ce produit pour ce mois : il relit l'inventaire"
              onClick={onUnfreeze}
            >
              Défiger
            </button>
          )}
          {offTemplate && canEdit && (!confirmDelete ? (
            <button
              type="button"
              className="min-h-[44px] rounded-xl border border-[#D9A08B] bg-[#FFF1EA] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-[#8A2F20] hover:bg-white"
              onClick={() => setConfirmDelete(true)}
            >
              Supprimer ce produit
            </button>
          ) : (
            <>
              <span className="min-w-0 [overflow-wrap:anywhere] text-xs font-bold text-[#8A2F20]">Suppression définitive de « {product.name} ».</span>
              <button
                type="button"
                className="min-h-[44px] rounded-xl border border-[#B5412D] bg-[#B5412D] px-3 py-2 text-xs font-black uppercase tracking-[0.08em] text-white"
                onClick={onDelete}
              >
                Confirmer la suppression
              </button>
              <button type="button" className={buttonClass} onClick={() => setConfirmDelete(false)}>
                Annuler
              </button>
            </>
          ))}
        </div>
      </aside>
    </div>
  );
};

export default RatioProductPanel;
