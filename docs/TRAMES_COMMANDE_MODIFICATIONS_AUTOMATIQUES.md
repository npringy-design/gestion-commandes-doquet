# Modifications automatiques des trames de commande

## Règle métier

Une trame enregistrée est le paramétrage vivant des produits du fournisseur. Une modification d'article, d'unité de stockage ou d'unité de conditionnement sur une ligne déjà liée ne demande aucun bouton de validation.

Après une courte pause de saisie :

- la trame fournisseur est persistée ;
- le produit lié conserve le même identifiant ;
- l'unité de stockage est répercutée sur les pages qui affichent le produit ;
- le nombre extrait du conditionnement est répercuté dans la ligne de commande et ses calculs ;
- mappings manuels, historique de ventes, ratios, stocks et livraisons restent attachés au produit.

## Création et suppression

Les produits sont créés par l'enregistrement d'un import PDF (écran « Vérifier avant d'enregistrer ») ou par une ligne
ajoutée avec « Ajouter un produit » : à la sortie de la case « Produit », la ligne retrouve le produit de même nom s'il
est libre, sinon un produit est créé. Les autres lignes sans produit ne créent rien.

La trame est la source de Calcul vente ratio : « Supprimer » une ligne et « Vider la trame » effacent définitivement le
produit, ses ventes, ses ratios et son stock. Un produit remis repart de zéro.

## Revenir à la trame d'avant

Après un import, la trame du fournisseur propose « Revenir à la trame d'avant » (un seul retour, le dernier import).
Le retour remet la trame, les produits retirés (même identifiant), les unités et le colisage des produits modifiés, et
supprime les produits créés par l'import. Les ventes et le stock enregistrés depuis sur les produits conservés restent.

## Nouveau produit sur un mois figé

Lorsqu'une ligne de trame crée un nouveau produit :

- seul ce nouveau produit est automatiquement défigé sur ses douze mois ;
- il apparaît immédiatement dans `Calcul vente ratio`, à sa place alphabétique, et peut être paramétré ;
- les autres produits et les autres fournisseurs restent figés ;
- chaque mois du nouveau produit peut ensuite être refigé un à un depuis sa fiche détaillée.

Si une nouvelle ligne retrouve par son nom un produit déjà créé lors d'un essai
précédent mais encore masqué par les mois figés, ce produit n'est pas dupliqué :
ses douze mois sont ouverts de la même façon, pour lui seul.

## Non-régression

`scripts/test-order-template-catalog.mjs` vérifie la mise à jour automatique d'une ligne liée et la création d'une ligne
ajoutée ; `scripts/test-order-template-import-save.mjs` l'enregistrement d'un import et le retour à la trame d'avant ;
`scripts/test-ratio-freeze-model.mjs` l'ouverture isolée des douze mois d'un nouveau produit.
