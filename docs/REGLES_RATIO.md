# Règles de Calcul vente ratio

Cette page décrit ce que fait la page « Calcul vente ratio » et pourquoi. Elle a été relue contre le code (décembre 2026). Les fichiers cités sont dans `src/utils/` sauf mention contraire.

## À quoi sert le ratio

Pour chaque produit et chaque mois : **ratio = ventes du mois ÷ couverts du mois**. Le ratio moyen d'un produit est la moyenne des mois où il y a eu des ventes. Il sert ensuite à prévoir les besoins.

- Les **ventes** viennent du fichier d'inventaire importé pour le mois (colonne « Conso Théorique Qté » par défaut). Si le produit a un **diviseur**, le total du fichier est divisé par ce nombre, arrondi à l'unité supérieure (par exemple 0,15 kg par pièce). Sans diviseur, le total est arrondi au millième.
- Les **couverts** viennent de la page Statistiques. Pour les fournisseurs où l'option « inclure la limonade » est active, les couverts limonade réalisés s'ajoutent.
- Aucune formule n'est modifiée par les règles ci-dessous : elles décident seulement **quelle ligne du fichier** correspond à **quel produit**, et quand une valeur est considérée sûre.

## Le lien entre un produit et le fichier

Le libellé des produits change d'un mois à l'autre dans l'export d'inventaire. Chaque produit garde donc une mémoire de ses noms (des « alias », dans `searchName`, séparés par ` || `). Le fichier est lu en additionnant les lignes dont le nom nettoyé est exactement un de ces alias. Il n'y a **plus de recherche approchée** dans cette page : seule la liaison exacte compte (la recherche approchée existe encore dans les pages de production).

Le nettoyage des noms (`ratioImportNames.ts`) : minuscules, sans accents, espaces réduits, retrait de marques d'opération (« hippo », « -p », codes OP…), grammage ramené à une unité de base.

Pour chaque produit et chaque mois, un **état de liaison** est conservé :

| État | Sens |
|---|---|
| `ok` | un alias du produit est dans le fichier |
| `auto` | le système a relié un nouveau nom automatiquement (renommage) |
| `toConfirm` | plusieurs noms possibles, grammage différent ou première liaison : à confirmer |
| `divisorToConfirm` | il faut un diviseur et il n'a pas pu être déterminé |
| `noMovement` | produit absent du fichier : vente = 0, sans alerte |
| `unlinked` | aucun nom, aucun candidat, aucun historique |

Couleurs : orange = non lié, violet = lié mais vente à 0, vert = lié avec ventes.

## Prêt et À vérifier

C'est la règle centrale (`ratioReadiness.ts`).

**Prêt** pour un mois = la liaison est validée ou sûre :
- état `ok` dont l'alias n'a **pas** été créé automatiquement, ou dont le nom est identique au nom du produit ;
- ou « Pas vendu ce mois » coché par l'utilisateur.

**À vérifier** = tout le reste :
- renommage automatique (`auto`) ;
- « pas vendu » posé par le système ;
- liaison obtenue par un alias créé automatiquement ;
- diviseur posé automatiquement sans validation.

Les anciennes données sans trace d'origine sont considérées comme confirmées (sauf si un autre mois montre un alias posé automatiquement).

Quand un produit passe en **Prêt**, sa valeur du mois est **enregistrée** (copie « figée » dans le produit). Elle n'est plus relue dans le fichier. Si sa liaison cesse d'être validée, le marqueur Prêt est retiré et le produit relit le fichier en direct ; rien n'est supprimé.

## Les cartes « À vérifier »

Une carte par produit à vérifier, dans l'ordre de la page de commande. Cinq types :
- **proposal** : des noms proches sont proposés ;
- **noClose** : aucun nom proche, choisir un nom ou « Pas vendu ce mois » ;
- **autoRename** : liaison posée par le système, à valider (l'ancien nom est affiché à côté) ;
- **systemNoMovement** : « pas vendu » posé par le système ;
- **conversion** : conversion d'unité à saisir ou confirmer.

Seule une proposition **sûre** peut être validée d'un geste (bouton « Valider », touche Entrée, « Valider les N propositions sûres ») : sans écart de grammage et pas déjà reliée à un autre produit. Sinon la ligne reste douteuse, et il faut « Valider quand même » ou choisir un autre nom.

## Les propositions

Premier rapprochement (`ratioImportMatching.ts`), pour chaque produit non Prêt dont aucun alias n'est dans le fichier :
- **Produit déjà lié un autre mois** (renommage) : si un seul nom du fichier convient (mots significatifs présents, même grammage, pas visé par un autre produit), il est relié automatiquement et marqué `auto` (donc À vérifier).
- **Première liaison** (produit venu d'une trame, jamais lié) : jamais de liaison automatique. Les candidats sont proposés à confirmer.
- Un grammage connu des deux côtés et différent (50 cl ≠ 100 cl) écarte le candidat. Un grammage absent d'un côté ne l'écarte pas.
- Plus aucun produit n'est laissé « non lié en silence » : sans liaison trouvée, il passe en `toConfirm`. Seul un produit déjà lié un mois précédent et sans aucun nom proche passe en `noMovement`.

Le rapprochement se déclenche à l'import d'un inventaire, à la création d'un produit depuis une trame, et au premier affichage de la page. Il ne touche que les produits non Prêt du mois concerné.

## La conversion d'unité

Quand l'unité de la ligne du fichier est différente de l'unité du produit (kg ↔ pièce, L ↔ bouteille, pièce ↔ carton…) et que le diviseur est vide, le produit passe À vérifier. Le diviseur proposé est lu dans le conditionnement, le nom du produit ou le nom du fichier (« seau 2.75 Kg » donne 2,75 ; « pièce 150 G » donne 0,15). Si aucune valeur lisible ou si les valeurs se contredisent : saisie à confirmer. **Un diviseur déjà saisi n'est jamais écrasé.**

La comparaison des unités (`normalizeUnitName`) ignore la casse, les accents et les préfixes « au », « à la », « à l' », « par » : « Pièce » et « pièce », « au kg » et « Kg » sont la même unité et ne déclenchent aucune conversion. Les unités inconnues d'un côté ne déclenchent rien.

## Le réimport d'un inventaire

Importer un fichier pour un mois déjà rempli (page Statistiques) pose d'abord la question « Remplacer les ventes de <mois> ? ». Tant que la réponse n'est pas « Oui », rien n'est écrit.
- Les produits **Prêt** du mois sont recalculés avec le nouveau fichier. Un produit « pas vendu » absent du fichier reste Prêt. Un produit lié dont le nom a disparu du fichier repasse **À vérifier** (il ne tombe pas à 0 sans le dire).
- Changer la colonne lue (confirmation des colonnes) recalcule aussi les valeurs des produits Prêt, sans changer leurs liaisons.
- Un mois figé reste protégé ; un avertissement rappelle de défiger puis refiger le fournisseur pour prendre en compte le nouveau fichier.

## Mois de travail et mois figé

- Le **mois de travail** d'un fournisseur est le premier mois qui a un fichier importé et qui n'est pas encore entièrement figé pour lui.
- **Figer** un mois pour un fournisseur protège ses valeurs enregistrées. Un produit peut être **défigé** seul (« Défiger » dans sa fiche). Un produit créé depuis une trame démarre ouvert sur ses douze mois.
- Pour les anciens comptes, l'ancien statut global par mois est conservé tant que le fournisseur n'a pas de valeur propre : cela évite d'ouvrir un mois clôturé sans le dire.

## Annuler

Après une proposition validée, « Autre », « Pas vendu » ou une conversion, un bouton **Annuler** reste proposé pendant **8 secondes**. Il remet exactement la copie **enregistrée** du produit d'avant le geste (à l'écran et dans la sauvegarde). Pour une validation en lot, un seul « Annuler » remet tous les produits. Depuis la correction 6.12, il ne remet plus les valeurs de commande (stock, livraison, stock cible, conditionnement) dans la fiche produit.

## Déplacer un nom d'un produit à l'autre

Un nom déjà relié à un autre produit est proposé en grisé « Déjà relié à X ».
- **Même fournisseur** : on peut le **déplacer**. Une confirmation dans la ligne demande « Ce nom est relié à X. Le déplacer ici ? ». Le nom est retiré de X (qui repasse À vérifier) et relié au produit courant, en une seule mise à jour. Un seul « Annuler » (8 s) remet les deux produits.
- **Autre fournisseur** : la liaison est directe.
- Un nom ne peut appartenir qu'à un produit par fournisseur.

## Tests qui protègent ces règles

`test-ratio-import-mapping`, `test-ratio-freeze-model`, `test-ratio-legacy-frozen`, `test-ratio-stale-state`, `test-ratio-conversion`, `test-ratio-review-cards`, `test-ratio-gestures`, `test-ratio-table`, `test-ratio-card-order`, `test-ratio-product-granular-persistence` (dossier `scripts/`). Ils tournent dans `npm run verify`.

Documents de détail : `docs/RAPPROCHEMENT_AUTOMATIQUE_VENTE_RATIO.md`, `docs/VENTE_RATIO_ETATS_LIAISON.md`, `docs/DEPLACEMENT_CARTES_VENTE_RATIO.md`.
