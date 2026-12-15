import React from 'react';
import type { TakeRateMarginImportSummary } from '../utils/takeRateMarginImportPlan';

type Props = {
  fileName: string;
  summary: TakeRateMarginImportSummary;
  // Libellés des mois qui seront figés automatiquement avec l'ancienne carte.
  monthsToFreeze: string[];
  onConfirm: () => void;
  onCancel: () => void;
};

const MAX_LISTED = 6;

const List: React.FC<{ title: string; items: string[] }> = ({ title, items }) => (items.length === 0 ? null : (
  <div className="mt-2">
    <p className="text-[11px] font-black uppercase tracking-[0.1em] text-[#8A5A2F]">{title}</p>
    <ul className="mt-1 list-disc pl-5 text-[12px] font-semibold text-[#4A3020]">
      {items.slice(0, MAX_LISTED).map(item => <li key={item}>{item}</li>)}
      {items.length > MAX_LISTED ? <li>… et {items.length - MAX_LISTED} autre{items.length - MAX_LISTED > 1 ? 's' : ''}</li> : null}
    </ul>
  </div>
));

// Récapitulatif affiché avant toute écriture d'un nouveau classeur de marge.
const TakeRateMarginImportDialog: React.FC<Props> = ({ fileName, summary, monthsToFreeze, onConfirm, onCancel }) => (
  <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="margin-import-title">
    <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-[#C89245]/60 bg-[#FFF7EA] p-6 shadow-2xl">
      <h2 id="margin-import-title" className="text-xl font-black text-[#3A2116]">Importer le classeur de marge ?</h2>
      <p className="mt-1 text-[12px] font-semibold text-[#6B4A32]">{fileName}</p>

      <ul className="mt-3 space-y-1 text-[13px] font-semibold text-[#3A2116]">
        <li>{summary.updated.length} produit{summary.updated.length > 1 ? 's' : ''} mis à jour (coût, prix ou famille), {summary.unchangedCount} inchangé{summary.unchangedCount > 1 ? 's' : ''}</li>
        <li>{summary.added.length} nouveau{summary.added.length > 1 ? 'x' : ''} produit{summary.added.length > 1 ? 's' : ''}</li>
        <li>{summary.renamed.length} produit{summary.renamed.length > 1 ? 's' : ''} renommé{summary.renamed.length > 1 ? 's' : ''} (liaison conservée)</li>
        <li>{summary.removed.length} produit{summary.removed.length > 1 ? 's' : ''} disparu{summary.removed.length > 1 ? 's' : ''} · {summary.lostLinks} liaison{summary.lostLinks > 1 ? 's' : ''} perdue{summary.lostLinks > 1 ? 's' : ''}</li>
        <li>
          Marges saisies à la main : {summary.manualKept.length} conservée{summary.manualKept.length > 1 ? 's' : ''}, {summary.manualLost.length} perdue{summary.manualLost.length > 1 ? 's' : ''} (produit disparu)
        </li>
        {summary.cashLinks.products > 0 ? (
          <li>
            Colonne « Libellé caisse » ({summary.cashLinks.products} produit{summary.cashLinks.products > 1 ? 's' : ''}) :{' '}
            {summary.cashLinks.added} liaison{summary.cashLinks.added > 1 ? 's' : ''} ajoutée{summary.cashLinks.added > 1 ? 's' : ''},{' '}
            {summary.cashLinks.replaced} remplacée{summary.cashLinks.replaced > 1 ? 's' : ''},{' '}
            {summary.cashLinks.removed} retirée{summary.cashLinks.removed > 1 ? 's' : ''}
          </li>
        ) : null}
      </ul>

      <List title="Liaisons de caisse modifiées" items={summary.cashLinks.details} />
      <List title="Mis à jour" items={summary.updated.map(item => `${item.label} : ${item.changes.join(', ')}`)} />
      <List title="Nouveaux" items={summary.added} />
      <List title="Renommés" items={summary.renamed.map(item => `${item.from} → ${item.to}`)} />
      <List title="Disparus" items={summary.removed.map(item => (item.links.length > 0 ? `${item.label} (liaisons perdues : ${item.links.join(', ')})` : item.label))} />
      <List title="Marges saisies à la main conservées" items={summary.manualKept} />
      <List title="Marges saisies à la main perdues" items={summary.manualLost} />

      <p className="mt-4 rounded-xl border border-[#E5C27A] bg-[#FFF6DE] px-3 py-2 text-[12px] font-semibold text-[#7A5410]">
        Les mois qui ont déjà des ventes{monthsToFreeze.length > 0 ? ` (${monthsToFreeze.join(', ')})` : ''} sont figés automatiquement avec l'ancienne carte au moment de confirmer.
      </p>

      <div className="mt-5 flex flex-col gap-2 sm:flex-row">
        <button type="button" onClick={onConfirm} className="min-h-[44px] flex-1 rounded-2xl bg-[#A85F2A] px-4 py-2 text-sm font-black text-white hover:bg-[#8F4E22]">
          Importer
        </button>
        <button type="button" onClick={onCancel} className="min-h-[44px] flex-1 rounded-2xl border-2 border-[#C89245]/60 bg-white px-4 py-2 text-sm font-black text-[#3A2116] hover:bg-[#FFF1D6]">
          Annuler
        </button>
      </div>
    </div>
  </div>
);

export default TakeRateMarginImportDialog;
