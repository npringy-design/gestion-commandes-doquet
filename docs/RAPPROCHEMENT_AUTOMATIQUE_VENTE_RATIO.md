# Rapprochement automatique de Calcul vente ratio avec l'import inventaire

## Problème

D'un mois à l'autre, l'export inventaire change le libellé des produits
(colonne « Produit »). La liaison du produit (`searchName`) se casse alors et la
vente du mois devient fausse ou nulle. La colonne « Code interne produit » est
vide : elle ne peut pas servir de clé. Les produits créés depuis une trame
portent en plus un vocabulaire différent de celui de l'inventaire.

## Règles appliquées

1. **Formule inchangée.** La colonne « Conso Théorique Qté », les couverts et le
   diviseur appliqué après lecture ne changent pas.
2. **Mémoire des noms (alias).** Chaque nom d'import validé s'ajoute à
   `searchName`, séparé par ` || ` (aucune table, aucune migration). La lecture
   additionne les lignes dont le nom nettoyé est exactement celui d'un alias ;
   une ligne correspondant à deux alias n'est comptée qu'une fois.
3. **Nettoyage commun** (`src/utils/ratioImportNames.ts`) : minuscules, sans
   accents, espaces réduits ; retrait de « -p », « hippo », « (surg) »,
   « \*\*\* » et des codes d'opération (OP1112, AH26). Le grammage (g, kg, cl, l,
   ml) est ramené à une unité de base (1 L = 100 cl = 1000 ml ; 1 kg = 1000 g)
   et comparé séparément.
4. **Mots significatifs.** Pour comparer deux noms, on ignore en plus les mots
   d'emballage et de format (bouteille, bte, pet, vp, vc, pièce, colis, sachet,
   carton, barquette, seau, poche, boîte…). Les mots collés sont tolérés
   (« fuzetea » = « fuze tea »).
5. **Rapprochement** (`src/utils/ratioImportMatching.ts`), pour chaque produit non
   figé dont aucun alias n'est dans l'import du mois. Candidats : noms de l'import
   qui ne sont l'alias d'aucun produit du site, avec la même « Destination de
   Stock » quand elle est connue.
   - **Renommage** (le produit a déjà été lié : ventes, snapshot ou statut `ok` /
     `auto` sur un autre mois) : un seul candidat dont tous les mots significatifs
     sont présents, même grammage, non visé par un autre produit → liaison
     automatique, alias ajouté, statut `auto`.
   - **Première liaison** (produit venu d'une trame, jamais lié) : jamais de liaison
     automatique. Les candidats sont proposés à confirmer.
   - **Propositions** : d'abord les candidats stricts, sinon les 3 meilleurs noms
     proches. Score = nombre de mots significatifs communs (au moins deux, et au
     moins 60 % du nom le plus court) + 0,5 par marque commune (mot en majuscules).
     Un grammage connu des deux côtés et différent élimine le candidat ; un grammage
     absent d'un côté, ou une unité sans chiffre (« PET L »), ne l'élimine pas.
   - **Plus aucun produit non lié en silence.** Tout produit non figé sans liaison
     trouvée passe en `toConfirm`, avec ou sans proposition. Seul un produit déjà
     lié un mois précédent et sans aucun nom proche passe en `noMovement`
     (vente = 0, violet, sans alerte).
6. **Recherche approchée supprimée** pour Calcul vente ratio. Seules les pages
   production gardent leur repli (paramètre explicite `approximateFallback`).
7. **Encart de revue** en haut de Calcul vente ratio, visible seulement s'il reste
   des produits à confirmer pour le mois de travail du fournisseur affiché : nom
   attendu, propositions (recalculées à l'affichage, jamais stockées), « C'est
   celui-ci », « Autre » (noms non liés), « Pas vendu ce mois ». Seul un alias
   s'ajoute : l'historique et le ratio du produit sont conservés.
8. **Diviseur automatique.** Si « Unité de stock » de l'import vaut « au Kg » alors
   que `storageUnit` de la trame n'est pas au kilo, le poids se lit dans
   `packagingUnit`, sinon dans le nom (« seau 2.75 Kg » = 2,75 ; « pièce 150 G » =
   0,15) et devient `importDivisor` seulement s'il est vide. Poids absent ou
   contradictoire : statut `divisorToConfirm`, saisie dans l'encart de revue. Un
   diviseur déjà saisi n'est jamais écrasé. Sans `storageUnit` renseigné, la règle
   ne s'applique pas.

## Déclencheurs

- import d'un inventaire (Paramètres), pour le mois importé ;
- création d'un produit depuis une trame, pour le mois de travail du fournisseur ;
- premier affichage de Calcul vente ratio : tous les fournisseurs du site sont
  rapprochés, chacun sur son mois de travail. Le marqueur est le statut par produit
  et par mois (`ratioImportLinks[mois]`) : un mois déjà traité n'est pas relancé.
  Les statuts posés automatiquement `unlinked` et `noMovement` sont recalculés (reprise
  des versions précédentes) ; les choix de l'utilisateur (`manual`) et les statuts
  `toConfirm`, `ok`, `auto` sont conservés. Une mise à jour qui ne change rien n'écrit rien.

Toujours limité aux produits non figés pour le mois concerné, et au site courant.

## Données

Champ optionnel `ratioImportLinks` sur chaque produit
(`{ [mois]: { status, alias?, manual? } }`), dans le blob produits existant.
Aucune table, aucune migration Supabase.

## Constat : création d'un produit depuis une trame (aucune modification faite)

Code : `synchronizeOrderTemplateProducts` (`src/utils/orderTemplateCatalog.ts`) et
`OrderTemplatePage.tsx`.

- Une ligne de trame est rattachée à un produit existant **uniquement** par
  `productId` de la ligne, ou par l'égalité du nom d'article avec `product.name`
  (clé normalisée par fournisseur). Les alias de `searchName` ne sont jamais
  consultés.
- Sinon, un produit est créé avec `name = searchName = nom de l'article`, sans
  historique de ventes.
- Tout produit du fournisseur absent de la nouvelle trame est supprimé
  définitivement (après confirmation qui liste les noms), avec son historique.

Conséquence : un article renommé dans la trame crée un produit vierge et supprime
l'ancien. Un produit existant qui porte déjà un alias valide pour un nom de l'import
n'est pas détecté, et le nouveau produit ne peut pas recevoir cet alias, puisqu'il est
déjà revendiqué (il sort des candidats). Proposition à valider : à l'enregistrement
d'une trame, signaler (sans bloquer) les créations dont le nom est proche d'un produit
supprimé ou déjà lié du même fournisseur, et proposer de reprendre son historique et
ses alias. Rien n'est modifié tant que cette proposition n'est pas validée.

## Périmètre non touché

Mois figés et snapshots existants (jamais relus ni réécrits), ordre, création et
suppression des produits, formules, pages production. `snapshotRatioProduct` utilise
la correspondance par alias pour `isLinked` ; « aucun mouvement » est figé comme lié
à zéro.

## Retour arrière

Revenir au commit précédent de `codex-setup-staging-workflow`. Les alias déjà ajoutés
restent dans `searchName` ; l'ancien code les lirait comme un seul nom, donc les
produits concernés redeviendraient non liés. Pour les défaire : retirer les alias
depuis le détail de la carte (bouton ×), ou ne garder que le premier nom de
`searchName`. Le champ `ratioImportLinks` est ignoré par l'ancien code et peut rester.
