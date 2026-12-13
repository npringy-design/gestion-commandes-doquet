# Rapprochement automatique de Calcul vente ratio avec l'import inventaire

## Problème

D'un mois à l'autre, l'export inventaire change le libellé des produits
(colonne « Produit »). La liaison du produit (`searchName`) se casse alors et la
vente du mois devient fausse ou nulle. La colonne « Code interne produit » est
vide : elle ne peut pas servir de clé.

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
   ml) est ramené à une unité de base (« 300 g » = « 300g », « 1 L » = « 1000ml »)
   et comparé séparément.
4. **Rapprochement automatique** (`src/utils/ratioImportMatching.ts`), pour chaque
   produit non figé dont aucun alias n'est dans l'import du mois :
   - candidats : tous les noms de l'import qui ne sont l'alias d'aucun produit du
     site, avec la même « Destination de Stock » quand elle est connue (lue sur les
     alias du produit dans les autres mois importés) ;
   - retenu si tous les mots nettoyés du nom le plus court figurent dans le plus
     long et si le grammage est identique (ou absent des deux côtés) ;
   - un seul candidat, sans candidat proche à grammage différent, et non visé par un
     autre produit : liaison automatique, alias ajouté, statut `auto` ;
   - plusieurs candidats, grammage différent ou candidat visé par deux produits :
     statut `toConfirm` (aucun alias ajouté) ;
   - aucun candidat strict mais des noms proches (au moins deux mots significatifs
     en commun, au moins 60 % des mots du libellé, emballages ignorés, « fuze tea »
     = « fuzetea ») : jusqu'à trois propositions, statut `toConfirm`. Ces noms ne
     sont jamais liés automatiquement ;
   - aucun candidat ni nom proche : `noMovement` (vente = 0, violet, sans alerte) si le produit a
     déjà eu des ventes, sinon `unlinked` (reste à lier, ambre).
5. **Recherche approchée supprimée** pour Calcul vente ratio. Seules les pages
   production gardent leur repli (paramètre explicite `approximateFallback`).
6. **Encart de revue** en haut de Calcul vente ratio, visible seulement s'il reste
   des produits à confirmer pour le mois de travail du fournisseur affiché : nom
   attendu, candidats (recalculés à l'affichage, jamais stockés), « C'est
   celui-ci », « Autre » (noms non liés), « Pas vendu ce mois ». Seul un alias
   s'ajoute : l'historique et le ratio du produit sont conservés.
7. **Diviseur automatique.** Si « Unité de stock » de l'import vaut « au Kg » alors
   que `storageUnit` de la trame n'est pas au kilo, le poids se lit dans
   `packagingUnit`, sinon dans le nom (« seau 2.75 Kg » = 2,75 ; « pièce 150 G » =
   0,15) et devient `importDivisor` seulement s'il est vide. Poids absent ou
   contradictoire : statut `divisorToConfirm`, saisie dans l'encart de revue. Un
   diviseur déjà saisi n'est jamais écrasé. Sans `storageUnit` renseigné, la règle
   ne s'applique pas.

## Déclencheurs

- import d'un inventaire (Paramètres), pour le mois importé ;
- création d'un produit depuis une trame, pour le mois de travail du fournisseur ;
- premier affichage de Calcul vente ratio sur le mois de travail, si des produits
  n'ont jamais été rapprochés. Le marqueur est le statut par produit et par mois
  (`ratioImportLinks[mois]`) : un mois déjà traité n'est pas relancé.

Toujours limité aux produits non figés pour le mois concerné, et au site courant.

## Données

Champ optionnel `ratioImportLinks` sur chaque produit (`{ [mois]: { status, alias? } }`),
dans le blob produits existant. Aucune table, aucune migration Supabase.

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
