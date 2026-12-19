// Types et libellés partagés par la page Trame commande et ses écrans.
import type { TableLayout } from '../../utils/pdfTableLayout';
import type { ColumnRole, ColumnRoleSuggestion } from '../../utils/orderTemplateColumnRoles';
import type { ImportedTemplateLine, LineMatch, MatchMode } from '../../utils/orderTemplateProductMatching';
import type { LineLink } from '../../utils/orderTemplateImportDiff';
import type { SupplierScore } from '../../utils/orderTemplateSupplierRecognition';
import type { NoArticleRow } from '../../utils/orderTemplateRowExtraction';
import type { TemplateSupplierState } from '../../utils/orderTemplateSupplierStatus';

export type ProcessingStep = 'idle' | 'reading' | 'ocr' | 'confirming' | 'done' | 'error';

export type ImportMode = 'grille' | 'colonnes' | 'scan';

export interface ImportQualityReport {
  mode: ImportMode;
  rowCount: number;
  flaggedRowCount: number;
  // Pages dont une colonne à rôle n'a pas été reconnue : lignes à vérifier.
  unmatchedPages: number[];
  needsReview: boolean;
}

export const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  grille: 'grille du tableau détectée',
  colonnes: 'colonnes détectées par les espaces',
  scan: 'PDF scanné (lecture visuelle)',
};

// Lecture d'un PDF en attente de confirmation des colonnes, ou déjà importée.
export interface PendingImport {
  layouts: TableLayout[];
  // Pages avec du texte dont aucun tableau n'a été tiré.
  unreadPages: number[];
  mode: ImportMode;
  scanned: boolean;
  // Page 1 seulement lue (lecture cellule par cellule) : les pages suivantes
  // seront lues après la confirmation des colonnes.
  raster: boolean;
  suggestion: ColumnRoleSuggestion;
  roles: ColumnRole[];
  headerTexts: string[];
  // Tous les rôles sont sûrs (suggestion non ambiguë ou choix mémorisé).
  allSure: boolean;
  imported: boolean;
  editing: boolean;
  visibleColumns: number[];
  previewRows: string[][];
}

// PDF lu et colonnes arrêtées : ce que l'on garde en mémoire tant que rien n'est enregistré.
export interface ImportedPdf {
  pending: PendingImport;
  roles: ColumnRole[];
  unmatchedPages: number[];
  lines: ImportedTemplateLine[];
  noArticleRows: NoArticleRow[];
  readRowCount: number;
  // Raisons de doute de chaque ligne lue (même ordre que `lines`).
  reasons: string[][];
  // Fournisseurs écartés par « Ce n'est pas lui ».
  rejected: string[];
}

// Fournisseur à choisir : reconnaissance incertaine, « Ce n'est pas lui », ou contenu d'un autre fournisseur.
export interface ImportTargetPrompt extends ImportedPdf {
  ranking: SupplierScore[];
  alert?: { chosenSupplierId: string; recognizedSupplierId: string };
  // « Ce n'est pas lui » a été cliqué : on demande le fournisseur sans dire qu'on ne le reconnaît pas.
  userRejected?: boolean;
  // Liste complète des fournisseurs, affichée seulement derrière « Choisir un autre fournisseur ».
  showAllSuppliers?: boolean;
}

// Écran de vérification (écrans 2 et 2 bis) : tout reste en mémoire jusqu'à « Enregistrer la trame ».
export interface ImportReview extends ImportedPdf {
  supplierId: string;
  // Fournisseur reconnu par le contenu du PDF (« Ce n'est pas lui » possible) ou choisi à la main.
  recognized: boolean;
  mode: MatchMode;
  // Produits dont la ligne de trame enregistrée vient d'un PDF.
  pdfProductIds: string[];
  matches: LineMatch[];
  decisions: Record<number, LineLink | undefined>;
  keepDecisions: Record<string, boolean>;
  // « J'ai vérifié ces lignes » (lignes sans article, pages non reconnues).
  skippedChecked: boolean;
  // Liste de retraits validée (getRemovalKey) ; vide : rien de validé.
  confirmedRemovalKey: string;
  saving: boolean;
  error?: string;
}

export const TEMPLATE_STATE_LABELS: Record<TemplateSupplierState, string> = {
  toReimport: 'À réimporter',
  noTemplate: 'Pas de trame',
  upToDate: 'À jour',
};

export const TEMPLATE_STATE_CLASSES: Record<TemplateSupplierState, string> = {
  toReimport: 'bg-[#F6C79B] text-[#7A3A0C]',
  noTemplate: 'bg-[#EFE2CC] text-[#6A5238]',
  upToDate: 'bg-[#DDEBCF] text-[#3F5A2D]',
};
