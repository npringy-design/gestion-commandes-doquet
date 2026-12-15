// Types et libellés partagés par la page Trame commande et ses écrans.
import type { TableLayout } from '../../utils/pdfTableLayout';
import type { ColumnRole, ColumnRoleSuggestion } from '../../utils/orderTemplateColumnRoles';
import type { ImportedTemplateLine } from '../../utils/orderTemplateProductMatching';
import type { SupplierScore } from '../../utils/orderTemplateSupplierRecognition';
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

// PDF lu, colonnes arrêtées, fournisseur pas encore décidé : l'import attend sa confirmation.
export interface ImportTargetPrompt {
  pending: PendingImport;
  roles: ColumnRole[];
  unmatchedPages: number[];
  lines: ImportedTemplateLine[];
  // Fournisseurs écartés par « Ce n'est pas lui ».
  rejected: string[];
  // recognized : fournisseur reconnu, à confirmer ; ask : reconnaissance incertaine, on demande.
  mode: 'recognized' | 'ask';
  supplierId?: string;
  ranking: SupplierScore[];
  alert?: { chosenSupplierId: string; recognizedSupplierId: string };
  // « Ce n'est pas lui » a été cliqué : on demande le fournisseur sans dire qu'on ne le reconnaît pas.
  userRejected?: boolean;
  // Liste complète des fournisseurs, affichée seulement derrière « Choisir un autre fournisseur ».
  showAllSuppliers?: boolean;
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
