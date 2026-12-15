// =============================================================
// utils/orderTemplateImportReview.ts
// État de l'écran de vérification d'un import de trame : liens des lignes, différences, réponses
// manquantes, lignes à afficher en premier. Module pur : rien n'est enregistré ici.
// =============================================================

import {
  diffTemplateImport,
  resolveLineLinks,
  type DiffProduct,
  type LineLink,
  type TemplateImportDiff,
} from './orderTemplateImportDiff';
import type { ImportedTemplateLine, LineMatch, MatchMode } from './orderTemplateProductMatching';

export interface ImportReviewInput {
  lines: ImportedTemplateLine[];
  matches: LineMatch[];
  // Réponses de l'utilisateur, par ligne du PDF.
  decisions: Record<number, LineLink | undefined>;
  // « Garder », par produit retiré.
  keepDecisions: Record<string, boolean>;
  mode: MatchMode;
  // Produits du fournisseur retenu.
  supplierProducts: DiffProduct[];
}

export interface ImportReviewView {
  links: Array<LineLink | undefined>;
  diff: TemplateImportDiff;
  // Lignes à afficher en « questions » : à confirmer (répondues ou non) et lignes reliées à un même produit.
  questionLineIndexes: number[];
  duplicateProductIds: string[];
  // Réponses qui manquent avant de pouvoir enregistrer (questions ouvertes + produits en double).
  missingAnswers: number;
  keptProductIds: string[];
}

export const computeImportReview = (input: ImportReviewInput): ImportReviewView => {
  const { links, unresolvedLineIndexes } = resolveLineLinks(input.matches, input.decisions);
  const diff = diffTemplateImport({
    lines: input.lines,
    links,
    products: input.supplierProducts,
    keepDecisions: input.keepDecisions,
    // Premier import : un produit existant sans correspondance n'est jamais retiré d'office.
    keepByDefault: input.mode === 'first',
  });
  const duplicates = new Set(diff.duplicateProductIds);
  const duplicateLineIndexes = input.lines.flatMap((line, lineIndex) => {
    const link = links[lineIndex];
    return line.article.trim() !== '' && link?.kind === 'product' && duplicates.has(link.productId) ? [lineIndex] : [];
  });
  const questionSet = new Set<number>([
    ...input.matches.filter(match => match.level === 'toConfirm').map(match => match.lineIndex),
    ...duplicateLineIndexes,
  ]);
  const questionLineIndexes = Array.from(questionSet).sort((left, right) => {
    const leftOpen = unresolvedLineIndexes.includes(left) ? 0 : 1;
    const rightOpen = unresolvedLineIndexes.includes(right) ? 0 : 1;
    return leftOpen - rightOpen || left - right;
  });
  return {
    links,
    diff,
    questionLineIndexes,
    duplicateProductIds: diff.duplicateProductIds,
    missingAnswers: unresolvedLineIndexes.length + diff.duplicateProductIds.length,
    keptProductIds: diff.removed.filter(item => item.kept).map(item => item.productId),
  };
};

const FIRST_IMPORT_RANK: Record<LineMatch['level'], number> = { toConfirm: 1, probable: 2, none: 3, sure: 4 };

// Premier import : un seul tableau. Les lignes sans proposition d'abord, puis celles à confirmer avec une
// proposition, puis les probables, puis les nouveaux. Les « sûrs » ne sont qu'un nombre.
export const orderFirstImportRows = (matches: LineMatch[]): { rows: LineMatch[]; sureCount: number } => {
  const rank = (match: LineMatch): number => (
    match.level === 'toConfirm' && match.preselectedProductId === undefined ? 0 : FIRST_IMPORT_RANK[match.level]
  );
  const shown = matches.filter(match => match.level !== 'sure');
  const rows = shown
    .map((match, index) => ({ match, index }))
    .sort((left, right) => rank(left.match) - rank(right.match) || left.index - right.index)
    .map(item => item.match);
  return { rows, sureCount: matches.length - shown.length };
};

// Produits du fournisseur auxquels aucune ligne du PDF n'est reliée.
export const getUnlinkedProductIds = (
  links: Array<LineLink | undefined>,
  supplierProducts: DiffProduct[],
): string[] => {
  const linked = new Set(links.flatMap(link => (link?.kind === 'product' ? [link.productId] : [])));
  return supplierProducts.filter(product => !linked.has(product.id)).map(product => product.id);
};
