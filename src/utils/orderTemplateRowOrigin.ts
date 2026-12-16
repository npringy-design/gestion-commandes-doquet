// =============================================================
// utils/orderTemplateRowOrigin.ts
// Origine d'une ligne de trame : lue dans un PDF, ou saisie / gardée à la main. Elle décide de ce qu'un
// réimport peut retirer (jamais une ligne « à la main » sans qu'on le demande) et de ce qu'est un premier
// import (aucune ligne venue d'un PDF).
// =============================================================

export type TemplateRowOrigin = 'pdf' | 'manual';

interface OriginRow {
  productId?: string;
  sourceCode?: string;
  origin?: TemplateRowOrigin;
}

// Les lignes enregistrées avant ce champ : un code source prouve un PDF, sinon elles comptent « à la main ».
export const getRowOrigin = (row: OriginRow): TemplateRowOrigin => (
  row.origin ?? (typeof row.sourceCode === 'string' && row.sourceCode.trim() !== '' ? 'pdf' : 'manual')
);

export const hasPdfRows = (rows: OriginRow[] | undefined): boolean => (
  Array.isArray(rows) && rows.some(row => getRowOrigin(row) === 'pdf')
);

// Produits dont la ligne de trame vient d'un PDF : seuls ceux-là sont « retirés » par défaut au réimport.
export const getPdfProductIds = (rows: OriginRow[] | undefined): string[] => (
  Array.isArray(rows)
    ? rows.filter(row => row.productId && getRowOrigin(row) === 'pdf').map(row => row.productId as string)
    : []
);
