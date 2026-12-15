# Refonte de la page Trame commande : brief

Brief fourni par le propriétaire le 15/12/2026, recopié tel quel. Le plan du lot 0 est dans
[REFONTE_TRAME_COMMANDE_PLAN.md](REFONTE_TRAME_COMMANDE_PLAN.md).

Cadre de travail : branche `codex-setup-staging-workflow` et version TEST uniquement, rien sur `main`,
aucune écriture en PROD. Aucune nouvelle dépendance, zéro `any`, aucun fournisseur ni logiciel en dur
dans le code.

## Objectif

Importer un PDF, vérifier, enregistrer. Aucune autre validation.

## Écran 1 : trames de commande

- Un seul bouton « Importer un PDF » (dépôt du fichier possible aussi).
- Liste des fournisseurs : nom, nombre de produits actifs, état « À jour », « À réimporter » ou
  « Pas de trame ». Ceux à traiter en premier. Un clic sur le nom ouvre sa trame.
- « À réimporter » : la trame a des lignes vers un autre fournisseur ou vers des produits supprimés.

## Écran 2 : vérifier avant d'enregistrer

- Fournisseur reconnu en comparant le PDF aux produits et trames de tous les fournisseurs du site, jamais
  d'après l'onglet ouvert. Bouton « Ce n'est pas lui ».
- Reconnaissance incertaine : demander le fournisseur, sans deviner.
- Fournisseur choisi à la main mais contenu d'un autre : écran d'alerte, rien n'est enregistré. Choix :
  importer chez le bon fournisseur, choisir un autre PDF, ou changer le fournisseur de ces produits.
- Afficher seulement les nouveaux, les modifiés et les retirés. Les inchangés : un simple nombre.
- Chaque produit retiré a un bouton « Garder ».
- Question « même produit ? » uniquement en cas de vrai doute. Si oui : même identifiant, donc historique,
  ratio et stock conservés.
- Rôle des colonnes demandé seulement si l'appli hésite, puis mémorisé comme aujourd'hui.
- Un seul bouton « Enregistrer la trame », bloqué tant qu'une question reste sans réponse. Aucune écriture
  avant ce clic.

## Écran 2 bis : premier import d'un fournisseur saisi à la main

- Les produits existants ont des noms courts (« coca cola vc », « get 27 1l »), différents de ceux du PDF.
- Pas une question par produit : un seul tableau, produit du PDF et produit existant proposé, modifiable.
  Cas incertains en premier. Une seule validation pour tout.
- Ne jamais proposer un mauvais format comme certain : 25cl, 33cl, 1l, fût et bouteille sont des produits
  différents.
- Un produit relié garde identifiant, historique, ratio, stock et liaison d'inventaire. La correspondance
  est mémorisée pour les imports suivants.
- Un produit existant sans correspondance n'est jamais retiré d'office : il est listé avec « Garder »
  choisi par défaut.

## Écran 3 : trame d'un fournisseur

- Recherche, unité de stockage et conditionnement modifiables avec enregistrement automatique,
  « Ajouter un produit », suppression d'une ligne.
- Après un import : « Revenir à la trame d'avant », qui restaure aussi les produits créés, modifiés ou
  retirés par cet import, avec leur historique.

## À supprimer

« Vider le tableau », « Créer les nouveaux produits », et le code devenu inutile.

## Source des produits

- Toujours utiliser la liste reconstruite par l'application. Ne jamais supprimer ni ignorer la clé
  `products` : 37 produits en PROD ne viennent que d'elle (hippo_thillois 20, au_bureau_montevrain 13,
  hippo_st_thibault 4).
- Donner à ces 37 produits leur propre clé `ratioProduct:<id>` (copie sans transformation) : opération à
  part, jamais exécutée sans accord écrit du propriétaire.
- Le « correctif de lecture du lot 0 » n'est pas prévu : s'il faut un correctif, il est décrit dans le plan.
- « café » et « NOUVEAU PRODUIT » (fournisseur `c10` inexistant) et l'alias « oignon crispy » : anomalies à
  garder dans le plan, sans correction pour l'instant.

## Lots, un commit chacun

0. Plan seulement, sans code : fichiers touchés ; règle et seuil de reconnaissance proposés, essayés sur
   les trames et produits de TEST avec des exemples réels, et ce qu'ils ne savent pas reconnaître ; gestion
   du retour arrière (le marqueur `deleted: true` ne garde que l'identifiant) ; risques pour Commandes et
   Vente ratio.
1. Reconnaissance du fournisseur et calcul des différences, sans changement visible, avec tests.
2. Écrans 1 et 3.
3. Écrans 2 et 2 bis, enregistrement unique.
4. Retour à la trame d'avant, suppression de l'ancien code, documentation.

Le propriétaire valide la règle de reconnaissance avant tout code. Arrêt après chaque lot : `npm run verify`
vert, déployé sur TEST, et indication de ce qu'il faut tester.
