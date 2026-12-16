import React, { useState } from 'react';
import type { OrderTemplateRow } from '../../types';
import { matchesSearch } from '../../utils/orderTemplateSearch';
import AutoGrowTextarea from './AutoGrowTextarea';
import { IMPORT_MODE_LABELS, type ImportQualityReport } from './orderTemplateTypes';
import { cardClass, primaryButtonClass } from './orderTemplateStyles';

interface TemplateSupplierEditorProps {
  canImport: boolean;
  // « Trame enregistrée » après un import réussi.
  savedNotice: string | null;
  orderTemplateRows: OrderTemplateRow[];
  importQualityReport: ImportQualityReport | null;
  flaggedRowIds: Set<string>;
  flaggedRowReasons: Record<string, string[]>;
  // Bloc « Produits (Vente calcul ratio) », transitoire : retiré avec le lot 3.
  showProductsBlock: boolean;
  currentSupplierHasProducts: boolean;
  catalogOnlyProductCount: number;
  onCreateProducts: () => void;
  onRestoreCatalogProducts: () => void;
  onUpdateRow: (id: string, field: keyof Omit<OrderTemplateRow, 'id'>, value: string) => void;
  onDeleteRow: (id: string) => void;
  onAddRow: () => void;
}

// Écran 3 : la trame d'un fournisseur, modifiable, enregistrée toute seule.
const TemplateSupplierEditor: React.FC<TemplateSupplierEditorProps> = ({
  canImport, savedNotice, orderTemplateRows, importQualityReport, flaggedRowIds,
  flaggedRowReasons, showProductsBlock, currentSupplierHasProducts, catalogOnlyProductCount, onCreateProducts,
  onRestoreCatalogProducts, onUpdateRow, onDeleteRow, onAddRow,
}) => {
  const [searchText, setSearchText] = useState('');
  const visibleRows = orderTemplateRows.filter(row => matchesSearch(row.article, searchText));
  return (
  <>
          {savedNotice && (
            <div role="status" className="mb-6 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-sm font-black text-emerald-900">
              Trame enregistrée : {savedNotice}
            </div>
          )}
          {importQualityReport && (
            <div
              className={`mb-6 rounded-lg border p-3 text-sm ${
                importQualityReport.needsReview
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-300 bg-emerald-50 text-emerald-900'
              }`}
            >
              <p className="font-black">
                {importQualityReport.needsReview ? 'Lecture à contrôler' : 'Lecture vérifiée'} — {IMPORT_MODE_LABELS[importQualityReport.mode]}
              </p>
              <p className="mt-1">
                {importQualityReport.rowCount} ligne(s) lue(s), {importQualityReport.flaggedRowCount} à contrôler
                {importQualityReport.flaggedRowCount > 0 ? ' (surlignées, avec la raison sous l’article).' : '.'}
                {importQualityReport.unmatchedPages.map((page) => (
                  <span key={page} className="mt-1 block font-semibold">
                    Page {page} : colonnes non reconnues, lignes à vérifier
                  </span>
                ))}
              </p>
            </div>
          )}

          {/* Produits : visible seulement quand la trame et Calcul vente ratio ne sont pas alignés */}
          {showProductsBlock && (
            <section className={cardClass}>
              <h2 className="mb-2 text-lg font-black text-[#2F1D14]">Produits (Vente calcul ratio)</h2>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onCreateProducts}
                  disabled={!canImport || (orderTemplateRows.length === 0 && !currentSupplierHasProducts)}
                  className={primaryButtonClass(canImport && (orderTemplateRows.length > 0 || currentSupplierHasProducts))}
                >
                  {currentSupplierHasProducts ? 'Créer les nouveaux produits' : 'Créer les produits'}
                </button>
                {catalogOnlyProductCount > 0 ? (
                  <span className="rounded-full bg-amber-100 px-3 py-2 text-xs font-black text-amber-900">
                    {catalogOnlyProductCount} produit{catalogOnlyProductCount > 1 ? 's' : ''} {catalogOnlyProductCount > 1 ? 'restent' : 'reste'} dans Calcul vente ratio alors que {catalogOnlyProductCount > 1 ? 'ils ne sont' : 'il n\'est'} plus dans la trame.
                  </span>
                ) : null}
                {catalogOnlyProductCount > 0 && canImport ? (
                  <>
                    <button
                      type="button"
                      onClick={onRestoreCatalogProducts}
                      className="rounded-lg border-2 border-[#2F1D14] bg-[#2F1D14] px-3 py-2 text-xs font-black text-[#FFF7EA] hover:bg-[#4A2C1D]"
                    >
                      Les garder et les remettre dans la trame
                    </button>
                    <button
                      type="button"
                      onClick={onCreateProducts}
                      className="rounded-lg border-2 border-[#B5412D] bg-white px-3 py-2 text-xs font-black text-[#B5412D] hover:bg-[#FDECE6]"
                    >
                      Les retirer de Calcul vente ratio
                    </button>
                  </>
                ) : null}
              </div>
            </section>
          )}

          {/* Écran 3 : trame d'un fournisseur */}
          <section className="rounded-[24px] border border-[#D8AE77] bg-[#FFF7EA] p-6 shadow-[0_14px_30px_rgba(80,38,18,0.12)]">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <input
                type="search"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                placeholder="Rechercher un produit"
                aria-label="Rechercher un produit"
                className="w-full max-w-xs rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-sm font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none"
              />
              <button
                type="button"
                onClick={onAddRow}
                disabled={!canImport}
                className="rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 text-xs font-black uppercase tracking-wide text-[#6A432D] transition hover:border-[#C89245] hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                + Ajouter un produit
              </button>
            </div>

            {orderTemplateRows.length === 0 ? (
              <p className="rounded-lg bg-white/60 p-4 text-sm text-[#9A806A]">
                Aucun produit dans cette trame. Importe un PDF depuis « Trames » ou ajoute un produit.
              </p>
            ) : visibleRows.length === 0 ? (
              <p className="rounded-lg bg-white/60 p-4 text-sm text-[#9A806A]">Aucun produit ne correspond à la recherche.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full table-fixed text-left text-sm">
                  <colgroup>
                    <col className="w-1/2" />
                    <col className="w-1/4" />
                    <col className="w-1/4" />
                    <col className="w-[120px]" />
                  </colgroup>
                  <thead>
                    <tr className="border-b-2 border-[#E2C39B]">
                      <th className="pb-3 pr-4 font-black text-[#2F1D14]">Produit</th>
                      <th className="pb-3 pr-4 font-black text-[#2F1D14]">Unité de stockage</th>
                      <th className="pb-3 pr-4 font-black text-[#2F1D14]">Conditionnement</th>
                      <th className="pb-3 font-black text-[#2F1D14]" />
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr
                        key={row.id}
                        className={`border-b border-[#E8D8C8] ${flaggedRowIds.has(row.id) ? 'bg-amber-100' : ''}`}
                      >
                        <td className="py-2 pr-4">
                          <AutoGrowTextarea
                            value={row.article}
                            onChange={(e) => onUpdateRow(row.id, 'article', e.target.value)}
                            disabled={!canImport}
                            className="min-h-[42px] w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                          />
                          {flaggedRowReasons[row.id] && (
                            <p className="mt-1 text-xs font-semibold text-amber-800">
                              ⚠ À contrôler : {flaggedRowReasons[row.id].join(' · ')}
                            </p>
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          <input
                            type="text"
                            value={row.storageUnit}
                            onChange={(e) => onUpdateRow(row.id, 'storageUnit', e.target.value)}
                            disabled={!canImport}
                            className="w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="py-2 pr-4">
                          <input
                            type="text"
                            value={row.packagingUnit}
                            onChange={(e) => onUpdateRow(row.id, 'packagingUnit', e.target.value)}
                            disabled={!canImport}
                            className="w-full rounded-lg border-2 border-[#E2C39B] bg-[#FFFDF8] px-3 py-2 font-semibold text-[#2F1D14] focus:border-[#B66A2C] focus:outline-none disabled:cursor-not-allowed"
                          />
                        </td>
                        <td className="py-2">
                          <button
                            type="button"
                            onClick={() => onDeleteRow(row.id)}
                            disabled={!canImport}
                            className="rounded-lg border-2 border-[#E7B7A0] bg-[#FFF1EA] px-3 py-2 text-xs font-black text-[#9B3F21] transition hover:bg-white disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Supprimer
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="mt-4 text-xs font-semibold text-[#8B6B54]">Tes corrections s’enregistrent toutes seules.</p>
          </section>
  </>
  );
};

export default TemplateSupplierEditor;
