// =============================================================
// utils/orderTemplateImportDiff.ts
// Différences entre un PDF de trame et le fournisseur retenu : nouveaux, modifiés, retirés,
// inchangés (simple nombre). Module pur : rien n'est enregistré ici.
// =============================================================

import { normalizeUnitName } from './ratioImportNames';
import type { ImportedTemplateLine, LineMatch } from './orderTemplateProductMatching';

// « skip » : doublon du PDF que l'utilisateur ne veut pas importer (ni produit, ni ligne de trame).
export type LineLink = { kind: 'product'; productId: string } | { kind: 'new' } | { kind: 'skip' };

export interface DiffProduct {
  id: string;
  name: string;
  storageUnit?: string;
  packagingUnit?: string;
}

export interface ResolvedLinks {
  // undefined : question restée sans réponse.
  links: Array<LineLink | undefined>;
  unresolvedLineIndexes: number[];
}

const NEW_LINK: LineLink = { kind: 'new' };

// Liens des lignes du PDF avec les produits. « Sûr » et « probable » : le produit proposé.
// « Aucun » : nouveau produit. « À confirmer » : la décision de l'utilisateur, sinon question ouverte.
// Une ligne vide n'est jamais traitée.
export const resolveLineLinks = (
  matches: LineMatch[],
  decisions: Record<number, LineLink | undefined> = {},
): ResolvedLinks => {
  const links: Array<LineLink | undefined> = matches.map(match => {
    const decision = decisions[match.lineIndex];
    if (match.level === 'sure' || match.level === 'probable') {
      if (decision) return decision;
      return match.preselectedProductId ? { kind: 'product', productId: match.preselectedProductId } : NEW_LINK;
    }
    if (match.level === 'none') return decision ?? NEW_LINK;
    return decision;
  });
  const unresolvedLineIndexes = matches
    .filter((match, index) => match.level === 'toConfirm' && links[index] === undefined)
    .map(match => match.lineIndex);
  return { links, unresolvedLineIndexes };
};

// « Accepter les propositions » : seulement les lignes à confirmer qui ont une proposition présélectionnée.
export const acceptPreselectedProposals = (
  matches: LineMatch[],
  decisions: Record<number, LineLink | undefined>,
): Record<number, LineLink | undefined> => {
  const next = { ...decisions };
  matches.forEach(match => {
    if (match.level !== 'toConfirm' || next[match.lineIndex] !== undefined) return;
    if (match.preselectedProductId) next[match.lineIndex] = { kind: 'product', productId: match.preselectedProductId };
  });
  return next;
};

export interface ModifiedLine {
  lineIndex: number;
  productId: string;
  changes: Array<'storageUnit' | 'packagingUnit'>;
}

export interface RemovedProduct {
  productId: string;
  // « Garder » : coché par défaut au premier import (keepByDefault), sinon décidé par l'utilisateur.
  kept: boolean;
}

export interface TemplateImportDiff {
  added: number[];
  modified: ModifiedLine[];
  removed: RemovedProduct[];
  unchangedCount: number;
  unresolvedLineIndexes: number[];
  // Deux lignes du PDF reliées au même produit (un seul est conservé à l'enregistrement).
  duplicateProductIds: string[];
}

// « Kg » et « au Kg » sont la même unité : ce n'est pas une modification.
export const sameUnit = (left: string | undefined, right: string | undefined): boolean => normalizeUnitName(left) === normalizeUnitName(right);

export const hasUnit = (value: string | undefined): boolean => (value ?? '').trim() !== '';

export const diffTemplateImport = (input: {
  lines: ImportedTemplateLine[];
  links: Array<LineLink | undefined>;
  products: DiffProduct[];
  // « Garder » choisi par produit retiré ; absent : keepByDefault (vrai au premier import).
  keepDecisions?: Record<string, boolean>;
  keepByDefault?: boolean;
  // « Garder » par défaut, produit par produit (prioritaire sur keepByDefault) : vrai pour un produit dont la
  // ligne n'est pas venue d'un PDF.
  keepByDefaultFor?: (productId: string) => boolean;
}): TemplateImportDiff => {
  const productsById = new Map(input.products.map(product => [product.id, product]));
  const added: number[] = [];
  const modified: ModifiedLine[] = [];
  const unresolvedLineIndexes: number[] = [];
  const linkedCount = new Map<string, number>();
  let unchangedCount = 0;

  input.lines.forEach((line, lineIndex) => {
    if (line.article.trim() === '') return;
    const link = input.links[lineIndex];
    if (link === undefined) { unresolvedLineIndexes.push(lineIndex); return; }
    if (link.kind === 'skip') return;
    if (link.kind === 'new') { added.push(lineIndex); return; }
    const product = productsById.get(link.productId);
    if (!product) { added.push(lineIndex); return; }
    linkedCount.set(link.productId, (linkedCount.get(link.productId) ?? 0) + 1);
    const changes: ModifiedLine['changes'] = [];
    // Une unité absente du PDF n'est pas une information : elle ne modifie jamais le produit.
    if (hasUnit(line.storageUnit) && !sameUnit(line.storageUnit, product.storageUnit)) changes.push('storageUnit');
    if (hasUnit(line.packagingUnit) && !sameUnit(line.packagingUnit, product.packagingUnit)) changes.push('packagingUnit');
    if (changes.length > 0) modified.push({ lineIndex, productId: link.productId, changes });
    else unchangedCount += 1;
  });

  const removed = input.products
    .filter(product => !linkedCount.has(product.id))
    .map((product): RemovedProduct => ({
      productId: product.id,
      kept: input.keepDecisions?.[product.id]
        ?? (input.keepByDefaultFor ? input.keepByDefaultFor(product.id) : input.keepByDefault === true),
    }));

  return {
    added,
    modified,
    removed,
    unchangedCount,
    unresolvedLineIndexes,
    duplicateProductIds: Array.from(linkedCount.entries()).filter(([, count]) => count > 1).map(([id]) => id),
  };
};
