
// =============================================================
// types.ts
//
// ✅ Correction des types number | string → number | ''
//
// Pourquoi number | '' et pas juste number ?
// Les champs de saisie (stock, packaging...) peuvent être
// visuellement vides dans l'interface. En React, un <input>
// vide renvoie "" (string vide) et pas 0. On utilise donc
// number | '' pour représenter exactement cet état :
//   - number  → une valeur saisie
//   - ''      → champ vide (l'utilisateur n'a rien saisi)
//
// Avant le calcul, on normalise toujours avec toNumber()
// depuis utils/calculations.ts, qui convertit '' en 0.
// =============================================================

import type { SupplierVisualKey } from './lib/supplierVisuals';

// Statut du rapprochement automatique d'un produit avec l'import inventaire d'un mois.
// - ok : un alias du produit figure dans l'import ;
// - auto : liaison automatique (un alias a été ajouté) ;
// - toConfirm : plusieurs candidats ou grammage différent, choix à confirmer ;
// - divisorToConfirm : diviseur kg → unités non déterminable, saisie à confirmer ;
// - noMovement : produit absent de l'import, vente = 0 sans alerte ;
// - unlinked : aucun alias trouvé, aucun candidat, aucun historique de vente.
export type RatioImportLinkStatus =
  | 'ok'
  | 'auto'
  | 'toConfirm'
  | 'divisorToConfirm'
  | 'noMovement'
  | 'unlinked';

export interface RatioImportLink {
  status: RatioImportLinkStatus;
  alias?: string;
  // Choix explicite de l'utilisateur : jamais recalculé par le rapprochement automatique.
  manual?: boolean;
}

// Origine d'un réglage de liaison : posé automatiquement (« auto ») ou validé par l'utilisateur.
// Les alias sont indexés par leur libellé nettoyé. Absent = ancienne donnée, considérée confirmée.
export type RatioOriginKind = 'auto' | 'user';

export interface RatioOrigins {
  aliases?: Record<string, RatioOriginKind>;
  divisor?: RatioOriginKind;
}

export interface Product {
  id:              string;
  name:            string;
  searchName:      string;       // Nom à rechercher dans l'import CSV
  theoNeed?:       number;
  upcomingDelivery?: number | ''; // Livraison prévue (peut être vide)
  stock?:          number | '';   // Stock actuel (peut être vide)
  targetStock?:    number | '';   // Stock cible en unités (peut être vide)
  packaging:       number | '';   // Conditionnement (peut être vide pendant la saisie)
  defaultMargin?:  number;
  supplierId?:     string;        // 'doquet' | 'vins' | 'viandes' | 'domafrais' | 'domafrais_bof'
  // Diviseur pour convertir une unité importée en pièces (ex: kg → pièces)
  importDivisor?:  number | '';
  storageUnit?:    string;        // Unité de stockage (ex: "au Kg", "carton") issue de la trame commande
  packagingUnit?:  string;        // Libellé complet du conditionnement (ex: "carton x 16")
  // Statut du rapprochement automatique avec l'import inventaire, par mois.
  ratioImportLinks?: Record<string, RatioImportLink>;
  // Origine (automatique ou validée) des alias et du diviseur : voir utils/ratioReadiness.ts.
  ratioOrigins?: RatioOrigins;
}

export interface OrderState {
  stock:           number | '';
  margin:          number;
  targetStock?:    number | '';
  upcomingDelivery: number | '';
}

// État opérationnel par produit, une ligne par produit dans Supabase
// (table order_line_states), synchronisé en temps réel indépendamment
// pour chaque produit — évite qu'une session périmée n'écrase en bloc
// les modifications faites depuis un autre appareil.
export type OrderLineField = 'stock' | 'upcomingDelivery' | 'targetStock' | 'packaging' | 'margin' | 'realOrder';

export interface OrderLineState {
  stock?:            number | '';
  upcomingDelivery?: number | '';
  targetStock?:      number | '';
  packaging?:        number | '';
  margin?:           number;
  realOrder?:        number | '';
  updatedAt?:        string;
}

export interface Calculations {
  net:            number;
  needWithMargin: number;
  realNeed:       number;
  toOrder:        number;
}

export interface DeliveryRule {
  cutoffDay:   number; // Jour du cut-off (0=Dim … 6=Sam)
  deliveryDay: number; // Jour de livraison correspondant
  cutoffTime?: string; // Heure limite "HH:mm" pour cette règle (repli sur SupplierConfig.cutoffTime si absent)
}

export interface SupplierConfig {
  id:               string;
  name:             string;
  subtitle?:        string;
  visualKey?:       SupplierVisualKey;
  deliveryDay:      number;         // Jour de livraison principal (fallback)
  cutoffDay:        number;         // Cut-off principal (fallback)
  cutoffTime:       string;         // Heure limite "HH:mm"
  deliveryRules?:   DeliveryRule[]; // Règles cutoff→livraison (prioritaire sur cutoffDay/deliveryDay)
  flexibleDelivery?: boolean;       // Livraison possible lun→sam (Plaine Maison)
  isArchived?:      boolean;
  createdAt?:       string;
  includeLimonadeForecast?: boolean;
  displayOrder?:    number;         // Ordre d'affichage choisi dans Paramètres fournisseurs
}


export type PrepCategory = 'poste_chaud' | 'poste_entree' | 'poste_dessert' | 'decongelation';

export interface PrepItem {
  id: string;
  name: string;
  searchName: string; // Peut contenir plusieurs références séparées par " || "
  importDivisor?: number | '';
  category: PrepCategory;
  isActive: boolean;
  ratioHistory: Record<string, number>;
  secondaryDlcHours: number | '';
  targetBuffer: number | '';
  notes?: string;
  baseProduction?: string;
  unitWeightGrams?: number | '';
}

export type PrepImportsByMonth = Record<string, string>;
export interface ImportPeriod { from: string; to: string; } // Dates "JJ/MM/AAAA" lues dans la colonne "Période du"/"Période au" du fichier importé
export type ImportPeriodByMonth = Record<string, ImportPeriod>;
export type PrepForecastsByDate = Record<string, number>;
export type PrepSheetStocks = Record<string, number>;

export interface PrepBatch {
  id: string;
  productId: string;
  quantity: number;
  remainingQty: number;
  producedAt: string;
  expiresAt: string;
  note?: string;
}

export interface OrderTemplateRow {
  id: string;
  productId?: string;
  sourceCode?: string;
  // D'où vient la ligne : lue dans un PDF, ou saisie / gardée à la main. Absent : « à la main », sauf si la
  // ligne a un code source (lignes enregistrées avant l'ajout de ce champ).
  origin?: 'pdf' | 'manual';
  article: string;
  storageUnit: string;
  packagingUnit: string;
}

export type OrderTemplatesBySupplier = Record<string, OrderTemplateRow[]>;
