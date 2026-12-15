// =============================================================
// utils/orderTemplateSupplierRecognition.ts
// Reconnaissance du fournisseur d'un PDF de trame : le PDF est comparé aux produits et aux
// trames de TOUS les fournisseurs du site, jamais à l'onglet ouvert. Module pur, sans écriture.
// Seuils proposés dans docs/REFONTE_TRAME_COMMANDE_PLAN.md (§3.3).
// =============================================================

import {
  matchImportLines,
  type ImportedTemplateLine,
  type MatchKnowledge,
  type MatchProduct,
  type MatchTemplateRow,
} from './orderTemplateProductMatching';

export const SUPPLIER_RECOGNITION_THRESHOLDS = {
  // Lignes du PDF reconnues (sûres ou probables) au minimum.
  minRecognizedLines: 3,
  // Part des lignes du PDF reconnues chez le meilleur fournisseur.
  minCoverage: 0.6,
  // Le deuxième fournisseur doit avoir au plus cette part des lignes du premier.
  secondMaxShareOfFirst: 0.5,
  // Fournisseur choisi à la main : alerte s'il couvre moins que cette part et qu'un autre est reconnu.
  alertMaxChosenCoverage: 0.2,
} as const;

export interface RecognitionProduct extends MatchProduct {
  supplierId?: string;
}

export interface SupplierRecognitionInput {
  lines: ImportedTemplateLine[];
  supplierIds: string[];
  // Liste reconstruite par l'application (jamais les seules clés ratioProduct:).
  products: RecognitionProduct[];
  templatesBySupplier: Record<string, MatchTemplateRow[] | undefined>;
  // Fournisseurs écartés par « Ce n'est pas lui ».
  rejectedSupplierIds?: string[];
}

export interface SupplierScore {
  supplierId: string;
  productCount: number;
  rowCount: number;
  // Lignes de trame ignorées : elles pointent vers un produit d'un autre fournisseur ou supprimé.
  ignoredRowCount: number;
  sure: number;
  probable: number;
  toConfirm: number;
  recognized: number;
  coverage: number;
}

export type SupplierRecognition =
  | { verdict: 'recognized'; supplierId: string; ranking: SupplierScore[] }
  | { verdict: 'uncertain'; supplierId?: undefined; ranking: SupplierScore[] };

// Connaissance d'un fournisseur : ses produits, et les lignes de sa trame SAUF celles qui pointent vers
// un produit d'un autre fournisseur ou vers un produit supprimé ou inconnu (lignes polluées).
export const buildSupplierKnowledge = (
  supplierId: string,
  products: RecognitionProduct[],
  templateRows: MatchTemplateRow[] | undefined,
): MatchKnowledge & { ignoredRowCount: number } => {
  const productsById = new Map(products.map(product => [product.id, product]));
  const own = products.filter(product => String(product.supplierId ?? '') === supplierId);
  let ignoredRowCount = 0;
  const rows = (Array.isArray(templateRows) ? templateRows : []).filter(row => {
    if (row.productId === undefined) return true;
    const owner = productsById.get(row.productId);
    const keep = owner !== undefined && String(owner.supplierId ?? '') === supplierId;
    if (!keep) ignoredRowCount += 1;
    return keep;
  });
  return { products: own, rows, ignoredRowCount };
};

const countFilledLines = (lines: ImportedTemplateLine[]): number => lines.filter(line => line.article.trim() !== '').length;

export const scoreSuppliers = (input: SupplierRecognitionInput): SupplierScore[] => {
  const rejected = new Set(input.rejectedSupplierIds ?? []);
  const filled = countFilledLines(input.lines);
  const scores = input.supplierIds
    .filter(supplierId => !rejected.has(supplierId))
    .map((supplierId): SupplierScore => {
      const knowledge = buildSupplierKnowledge(supplierId, input.products, input.templatesBySupplier[supplierId]);
      const { matches } = matchImportLines(input.lines, knowledge, { mode: 'reimport' });
      const sure = matches.filter(match => match.level === 'sure').length;
      const probable = matches.filter(match => match.level === 'probable').length;
      const toConfirm = matches.filter(match => match.level === 'toConfirm').length;
      const recognized = sure + probable;
      return {
        supplierId,
        productCount: knowledge.products.length,
        rowCount: knowledge.rows.length,
        ignoredRowCount: knowledge.ignoredRowCount,
        sure,
        probable,
        toConfirm,
        recognized,
        coverage: filled > 0 ? recognized / filled : 0,
      };
    });
  return scores.sort((left, right) => right.recognized - left.recognized);
};

const isRecognized = (ranking: SupplierScore[]): boolean => {
  const [best, second] = ranking;
  if (!best) return false;
  const { minRecognizedLines, minCoverage, secondMaxShareOfFirst } = SUPPLIER_RECOGNITION_THRESHOLDS;
  if (best.recognized < minRecognizedLines || best.coverage < minCoverage) return false;
  return !second || second.recognized <= best.recognized * secondMaxShareOfFirst;
};

export const recognizeTemplateSupplier = (input: SupplierRecognitionInput): SupplierRecognition => {
  const ranking = scoreSuppliers(input);
  if (isRecognized(ranking)) return { verdict: 'recognized', supplierId: ranking[0].supplierId, ranking };
  return { verdict: 'uncertain', ranking };
};

export type ChosenSupplierCheck =
  | { kind: 'ok'; ranking: SupplierScore[] }
  | { kind: 'alert'; recognizedSupplierId: string; chosenCoverage: number; ranking: SupplierScore[] };

// Fournisseur choisi à la main : alerte (rien n'est enregistré) quand un autre fournisseur est reconnu
// et que le fournisseur choisi couvre moins de 20 % du PDF. Aucun fournisseur reconnu : pas d'alerte.
export const checkChosenSupplier = (
  input: SupplierRecognitionInput,
  chosenSupplierId: string,
): ChosenSupplierCheck => {
  const ranking = scoreSuppliers({ ...input, rejectedSupplierIds: [] });
  if (!isRecognized(ranking)) return { kind: 'ok', ranking };
  const best = ranking[0];
  if (best.supplierId === chosenSupplierId) return { kind: 'ok', ranking };
  const chosen = ranking.find(score => score.supplierId === chosenSupplierId);
  const chosenCoverage = chosen?.coverage ?? 0;
  if (chosenCoverage < SUPPLIER_RECOGNITION_THRESHOLDS.alertMaxChosenCoverage) {
    return { kind: 'alert', recognizedSupplierId: best.supplierId, chosenCoverage, ranking };
  }
  return { kind: 'ok', ranking };
};
