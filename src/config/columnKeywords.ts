// =============================================================
// config/columnKeywords.ts
// UNIQUE endroit où compléter les mots-clés de détection des colonnes.
//
// Règles d'écriture : minuscules, sans accents, sans ponctuation
// (« unité de stock » s'écrit « unite de stock »). Les comparaisons
// normalisent de la même façon les intitulés lus dans les fichiers.
// Ajouter un mot ici suffit : aucun autre fichier n'est à modifier.
// =============================================================

// --- Import de la trame de commande (PDF de tout fournisseur) ---------------
export const TEMPLATE_COLUMN_KEYWORDS = {
  // Un mot de l'intitulé qui COMMENCE par l'un de ces débuts convient
  // (« articles » pour « article »).
  articleStems: ['article', 'designation', 'libelle', 'produit', 'description'],
  // Conditionnement : débuts de mot, puis abréviations courtes exigeant le mot entier.
  packagingStems: ['conditionnement', 'colisage'],
  packagingExactWords: ['cond', 'uc'],
  // Unité de stockage : expressions contenues dans l'intitulé, puis mots entiers.
  // « Unité de conditionnement » reste un conditionnement : il l'emporte.
  storagePhrases: ['unite de stock', 'unite de stockage', 'unite de commande'],
  storageExactWords: ['unite', 'unites'],
  // Intitulé d'une colonne de codes (sert à repérer le début des produits).
  codeHeaderWords: ['code'],
};

// --- Import inventaire (Calcul vente ratio) ---------------------------------
// Chaque liste : égalité exacte d'abord, puis intitulé contenant le mot-clé.
export const INVENTORY_COLUMN_KEYWORDS = {
  productName: [
    'libelle',
    'libelle produit',
    'libelle article',
    'designation',
    'produit',
    'article',
  ],
  // Colonne « consommation théorique » : les ventes lues pour chaque produit.
  consumptionValue: [
    'conso theorique qte',
    'conso theorique qt',
    'conso theorique quantite',
    'consommation theorique qte',
    'consommation theorique qt',
    'consommation theorique quantite',
    'conso qte',
    'conso qt',
  ],
  destination: ['destination de stock', 'destination stock'],
  stockUnit: ['unite de stock'],
  periodFrom: ['periode du'],
  periodTo: ['periode au'],
};
