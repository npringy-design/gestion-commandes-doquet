# Refonte de la page Trame commande : plan du lot 0

Statut : plan proposé le 15/12/2026, **validé le 15/12/2026 avec corrections** (voir §11). Le lot 1 est réalisé (§12). Le brief est dans
[REFONTE_TRAME_COMMANDE_BRIEF.md](REFONTE_TRAME_COMMANDE_BRIEF.md).

Les essais ci-dessous ont été faits en lecture seule sur les trames et produits de **TEST** (trois sites :
`hippo_thillois`, `hippo_st_thibault`, `au_bureau_montevrain`), avec un script jetable hors du dépôt qui
réutilise `cleanImportName`, `compareImportNames`, `getNameGrammage` et `parseAliases` de
`src/utils/ratioImportNames.ts`. Le script n'est pas conservé : le lot 1 le remplace par du code testé.

## 1. Ce qui existe aujourd'hui

`src/pages/OrderTemplatePage.tsx` (1 277 lignes) fait tout : lecture du PDF, choix des colonnes, tableau
modifiable, enregistrement automatique, « Créer les nouveaux produits », « Vider le tableau ».

- Le fournisseur est celui de l'onglet ouvert (`ratioTab`). C'est la cause de l'ancien bug de trames
  enregistrées sous le mauvais fournisseur (corrigé par `6bf697a`, données polluées jamais nettoyées en PROD
  avant le 15/12/2026).
- L'import remplace le tableau de travail ; les produits ne sont créés, mis à jour ou retirés qu'au clic sur
  « Créer les nouveaux produits » (`synchronizeOrderTemplateProducts`, `analyzeTemplateChanges`,
  `commitTemplateSave`, `TemplateSavePlanDialog`).
- Le rapprochement actuel (`linkTemplateRowsToExistingProducts`) compare le nom de la ligne au nom du produit
  et à ses alias, **seulement chez le fournisseur ouvert**.
- Le rôle des colonnes mémorisé est rangé par fournisseur dans le navigateur
  (`loadStoredColumnMapping(supplierId)`, stockage local, pas dans la base).
- Commandes ne lit pas la trame. Vente ratio la lit (`RatiosPage.tsx:139`) pour le nom affiché et « hors trame ».

## 2. Source des produits

- Toute lecture et tout comptage utilisent la liste reconstruite par l'application (`products`, issue de
  `reconstructGranularRatioProducts`) : ordre `ratioProductOrder`, ligne `ratioProduct:<id>` prioritaire,
  sinon clé `products`, marqueurs de suppression respectés. Aucun nouveau code ne lit les clés `ratioProduct:`
  seules, et la clé `products` n'est ni supprimée ni ignorée.
- Chiffres PROD relus en lecture seule le 15/12/2026, avec cette méthode : Thillois 262 produits (242 avec clé
  propre, 20 uniquement dans `products`), Montévrain 360 (347 + 13), Saint-Thibault 321 (317 + 4), donc 37 au
  total. À Thillois : 46 produits `doquet` (C10) et 50 `vins`. Aucun identifiant de l'ordre n'est introuvable.
- **Correctif de lecture : aucun n'est nécessaire.** Les lots 1 à 4 ne lisent que `products` (liste
  reconstruite). Effet de bord connu et voulu : quand un de ces 37 produits est modifié par un enregistrement,
  la persistance (`useAppStatePersistence.ts`, effet sur `products`) écrit sa ligne `ratioProduct:<id>`, donc il
  prend sa propre clé ; quand il est retiré, elle écrit un marqueur `deleted: true`, qui l'empêche de revenir
  depuis `products`.
- **Donner leur propre clé aux 37 produits (non exécuté, opération à part, accord écrit requis).** Méthode
  proposée :
  1. export hors dépôt de la clé `products` et de `ratioProductOrder` des trois sites, avec md5 ;
  2. essai à blanc (`select`) : liste des 37 identifiants et des clés `ratioProduct:<id>` à créer,
     vérification qu'aucune n'existe déjà (ni valeur, ni marqueur) ;
  3. par site, un seul `insert … on conflict do nothing` copiant chaque objet produit tel quel depuis
     `products` (aucune transformation), gardé par le md5 de `products` et les identifiants attendus ;
  4. contrôle : liste reconstruite identique avant et après (262, 360, 321 produits, même ordre), empreinte du
     reste de `app_state` et de `order_line_states` inchangée ;
  5. retour arrière : suppression de ces seules clés, gardée par leur md5.
  La clé `products` n'est jamais réécrite. Cette copie est indépendante des lots 1 à 4 et peut se faire avant
  ou après ; l'ordre conseillé est après le lot 4, une fois l'import validé.

## 3. Règle de reconnaissance du fournisseur

### 3.1 Ce que la règle compare

Pour chaque fournisseur actif du site (configuration `supplierConfigs`, aucun nom en dur), on construit sa
**connaissance** :

- le nom et chaque alias (`searchName`, séparés par `||`) de ses produits de la liste reconstruite ;
- les lignes de sa trame enregistrée (article, code source), **sauf** les lignes qui pointent vers un produit
  d'un autre fournisseur ou vers un produit supprimé ou inconnu : ce sont justement les lignes polluées, elles
  ne doivent jamais servir à reconnaître un fournisseur. Les lignes sans produit (importées, produits jamais
  créés) comptent.

### 3.2 Comparaison d'une ligne du PDF avec un fournisseur

Quatre niveaux, du plus sûr au moins sûr :

| Niveau | Condition |
|---|---|
| **Sûr** | même code source qu'une ligne de la trame, **ou** même texte après `cleanImportName` (casse, accents, ponctuation, espaces, `-p`, `(surg)`, codes d'opération) que le nom, un alias ou un article de trame d'un seul produit |
| **Probable** | mêmes mots significatifs (ensemble égal, emballage et grammage exclus), **même contenance lue des deux côtés**, un seul candidat de ce niveau, et aucune autre ligne du PDF ne revendique le même produit |
| **À confirmer** | une proposition existe mais un doute subsiste : contenance absente d'un côté, mots en plus, plusieurs candidats, produit revendiqué par deux lignes, nom et alias de contenances différentes ; ou aucun rapprochement alors que des produits existants ne sont pas encore reliés (premier import, §4) |
| **Aucun** | rien de comparable, ou format différent |

Garde-fous de format (le brief : « 25cl, 33cl, 1l, fût et bouteille sont des produits différents »), corrigés
le 15/12/2026 :

- un candidat n'est écarté que si **les deux formats sont lus et différents** : deux contenances différentes
  (33 cl contre 25 cl, 20 L contre 30 L), ou fût contre bouteille ;
- « fût » présent d'un seul côté (l'autre n'a ni fût ni bouteille) : le candidat reste, en **« à confirmer »**,
  jamais « aucun » ;
- contenance lue d'un seul côté : « à confirmer », jamais « probable » ;
- un « L » seul après un mot de bouteille (« PET L ») se lit comme **un litre** ;
- si le nom du produit et son alias donnent des contenances différentes, **le nom du produit prime** : la
  ligne est comparée à la contenance du nom et reste « à confirmer » ;
- deux lignes du PDF qui visent le même produit : la revendication la plus forte (ligne sûre, sinon score
  strictement le plus haut) garde sa proposition, les autres passent en « à confirmer » sans présélection ;
  à égalité, aucune ne garde de présélection.

Ordre des propositions d'une ligne (correction C) : d'abord les candidats dont **tous les mots significatifs
sont retrouvés dans la ligne** (mots collés du PDF recollés : « fuze tea » / « fuzetea »), **contenance
identique en premier** ; puis `getNameSimilarity` avec le vocabulaire du PDF ; puis un mot rare du PDF en
commun ; en dernier, au premier import, les plus proches par ressemblance sans contrainte de contenance.
Égalité parfaite entre les deux meilleurs : **aucune présélection**. **Seul un candidat du premier groupe
(tous les mots retrouvés) est présélectionné** ; les candidats de ressemblance sont listés et jamais
présélectionnés (écart par rapport au texte de validation, voir §12 : sans cela, « Bière blonde Brooklyn
IPA » aurait été présélectionnée vers une autre bière blonde).

Le niveau « probable » n'est pas utilisé pour déplacer un historique tout seul : il pré-remplit une
proposition que l'utilisateur voit (écrans 2 et 2 bis).

### 3.3 Décision

Seules les lignes « sûr » et « probable » comptent. Pour chaque fournisseur : `couverture` = lignes reconnues
÷ lignes du PDF.

- **Reconnu** si le meilleur fournisseur a au moins **3 lignes** reconnues, une couverture d'au moins **60 %**,
  et que le deuxième a au plus **la moitié** des lignes du premier.
- Sinon **incertain** : on demande le fournisseur (liste classée avec les couvertures), sans en présélectionner.
- « Ce n'est pas lui » retire ce fournisseur du résultat et affiche la liste.
- **Alerte** (fournisseur choisi à la main, contenu d'un autre) : un autre fournisseur est reconnu selon la
  règle ci-dessus **et** le fournisseur choisi couvre moins de **20 %** des lignes. Si aucun fournisseur n'est
  reconnu, pas d'alerte (premier import d'un fournisseur). Rien n'est enregistré tant que l'utilisateur n'a pas
  choisi entre : importer chez le bon fournisseur, choisir un autre PDF, ou changer le fournisseur de ces
  produits.

Les trois seuils (3 lignes, 60 %, moitié ; alerte 20 %) sont des constantes nommées, à valider. Les essais
ci-dessous montrent un grand écart entre les cas francs (73 % à 100 %) et les cas faux (0 % à 3 %), et les
cas dégradés tombent en « incertain » (52 %, 36 %), donc les seuils ne sont pas serrés.

### 3.4 Essais sur TEST

PDF simulé = les lignes (article et code) d'une trame réelle de TEST.

| PDF essayé | Site comparé | Résultat |
|---|---|---|
| Trame C10 de Thillois (49 lignes) | Thillois | **Reconnu : C10**, 49 sûres (100 %) ; B.O.F 0 % |
| Trame B.O.F de Thillois (25 lignes) | Thillois | **Reconnu : B.O.F**, 25 sûres (100 %) |
| Les 8 premières lignes B.O.F | Thillois | **Reconnu : B.O.F**, 8 sûres (100 %) |
| Même B.O.F, sans codes, en MAJUSCULES sans accents | Thillois | **Reconnu : B.O.F**, 25 sûres (100 %) |
| Trame « domafrais » de Saint-Thibault (33 lignes, contenu B.O.F : « Beurre doux plaque 250 g », code 190004…) | Thillois | **Reconnu : B.O.F**, 24 lignes sûres par le code (73 %). C'est exactement le cas que l'écran d'alerte attrape : Saint-Thibault TEST range ce contenu sous l'identifiant `domafrais` (« Domafrais Viandes » dans la configuration des autres sites) |
| Trame Pomona Episaveurs de Saint-Thibault (80 lignes) | Thillois | **Incertain**, 0 % partout : aucun fournisseur de Thillois ne la connaît, on demande |
| Trame Surgelé de Saint-Thibault (56 lignes) | Thillois | **Incertain**, 0 % |
| Trame C10 de Thillois (49 lignes) | Saint-Thibault | **Incertain**, 0 % : C10 n'y a aucun produit ni trame |
| Trame Surgelé de Saint-Thibault (56 lignes) | Saint-Thibault | **Reconnu : Surgelé**, 56 sûres ; « Domafrais » 2 % (un code en commun) ignoré |
| Trame Pomona Episaveurs (80 lignes, aucun produit) | Saint-Thibault | **Reconnu : Pomona Episaveurs**, 80 sûres, grâce aux lignes de trame sans produit |
| B.O.F dégradé : 1 ligne sur 2 remplacée par un produit inconnu | Thillois | **Incertain** (B.O.F 52 %) |
| B.O.F très dégradé : 2 lignes sur 3 inconnues | Thillois | **Incertain** (B.O.F 36 %) |
| Trame « vins » **polluée** (simulation : 20 lignes de C10 rangées sous « vins ») + PDF C10 | Thillois | les 20 lignes polluées sont **ignorées** (connaissance utile de « vins » = 0), **reconnu : C10** |
| PDF C10 (49 lignes) contre 21 produits saisis à la main, noms courts de `src/data.ts` | simulation | **Incertain** (4 lignes probables au mieux sur 49) : on demande le fournisseur |

Le dernier cas montre le comportement voulu pour un fournisseur saisi à la main : la règle ne le devine pas,
l'utilisateur le choisit (un seul choix), puis l'écran 2 bis traite les produits.

### 3.5 Ce que la règle ne sait pas reconnaître

- **Un fournisseur sans produit ni trame** (ex. « Richard Vins » à Thillois TEST, tous les fournisseurs vides
  de Montévrain TEST sauf C10 et Surgelé) : rien à comparer, donc « incertain », on demande. Le nom du
  fournisseur dans l'en-tête du PDF n'est pas utilisé (deux fournisseurs « Domafrais » partageraient le même mot).
- **Un fournisseur saisi à la main avec des noms courts** : « incertain », voir ci-dessus.
- **Un PDF qui ne couvre qu'une petite partie du catalogue** (moins de 60 % de lignes connues, ou moins de
  3 lignes) : « incertain ».
- **Une trame polluée entièrement faite de lignes sans produit** : ces lignes comptent, donc la règle
  confirmerait le mauvais fournisseur si on réimporte le même PDF sous le mauvais nom. Exemple réel sur TEST :
  Saint-Thibault, « Domafrais » (33 lignes B.O.F, aucune ligne rattachée à un produit). Mitigation :
  ces trames sont classées « À réimporter » (voir §5), et si plusieurs fournisseurs se partagent le même
  contenu, le deuxième dépasse la moitié du premier : « incertain ».
- **Deux fournisseurs qui vendent les mêmes articles avec les mêmes codes** : égalité, « incertain ».
- **Un PDF scanné lu par OCR** : si la lecture est trop fautive, les noms ne sont plus « sûrs » ; la
  confirmation des colonnes reste obligatoire comme aujourd'hui.
- **Un produit renommé par le fournisseur sans code source** : au mieux « à confirmer ».

Point technique à prévoir au lot 1 : la reconnaissance a besoin des lignes, donc des rôles de colonnes, alors
que le rôle mémorisé est aujourd'hui rangé par fournisseur. Le lot 1 essaie d'abord la suggestion automatique
(en-têtes) ; si elle n'est pas sûre, il essaie le rôle mémorisé de chaque fournisseur dont les en-têtes
correspondent ; si rien n'est sûr, il demande les rôles (comme aujourd'hui), puis mémorise pour le fournisseur
retenu.

## 4. Règle de rapprochement des produits (écrans 2 et 2 bis)

Les niveaux « sûr / probable / à confirmer / aucun » du §3.2 s'appliquent aux produits du fournisseur retenu.
Un produit relié garde son identifiant, donc historique, ratio, stock et liaison d'inventaire ; son nom
affiché n'est pas réécrit (règle actuelle), la trame montre le nom du PDF.

**Mémorisation (correction D).** Le libellé du PDF n'est **jamais** ajouté à `searchName`, qui sert au
rapprochement de l'import d'inventaire. La correspondance est mémorisée par la **ligne de la trame**
enregistrée : `productId`, code source et article du PDF. Au réimport, le même code source ou le même article
donne « sûr » (testé). Limites, acceptées : un PDF sans code dont l'article est ensuite renommé par le
fournisseur retombe en « à confirmer » ; si l'utilisateur modifie l'article de la ligne à l'écran 3, la
mémoire du texte change (le code source, lui, reste). Si ces limites se révèlent gênantes à l'usage, une
solution de repli (table de correspondances dédiée dans une clé propre) sera proposée avant de coder.

### 4.1 Essais sur les noms courts

Premier essai du lot 0 (21 produits saisis à la main de `src/data.ts` contre 49 lignes C10 de TEST) : 0 sûr,
0 à 4 probables, 8 à 12 à confirmer, 33 à 41 sans correspondance. Il est remplacé par l'essai du lot 1 (§12),
fait avec les 46 produits C10 réels de PROD (lecture seule) et les règles corrigées ; ses lignes détaillées ne
sont volontairement pas enregistrées dans le dépôt.

### 4.2 Pièges de format essayés (premier jeu du lot 0, règles d'avant correction)

| Ligne du PDF | Résultat |
|---|---|
| Bière 1664 blanche **bouteille 33 cl** | Aucun (le produit existant est un fût 20 L) |
| Bière 1664 blanche **fût 30 L** | Aucun (existant : fût 20 L) |
| Bière 1664 blanche fût 20 L | Sûr |
| Coca cola VC bouteille **25 cl** | À confirmer, jamais présélectionné (les produits 33 cl sont écartés) |
| Coca cola VC bouteille **100 cl** | Aucun |
| Coca cola VC bouteille 33 cl | Sûr |
| Coca cola **light** VC bouteille 33 cl | À confirmer « Coca cola VC bouteille 33 cl » (un mot en plus) |
| Dioxyde de carbone CO2 **10 kg** | Aucun (existant : 5 kg) |

Limite constatée : « Coca cola VC bouteille 25 cl » propose Fanta, Fuzetea et Sprite 25 cl parce que « COCA COLA »
figure à la fin de leur libellé (marque). Ce candidat n'est jamais présélectionné : c'est une proposition à
écarter dans la liste, pas une erreur silencieuse.

### 4.3 Écran 2 bis : un seul tableau

Colonnes : ligne du PDF, produit existant proposé (liste modifiable : tous les produits du fournisseur,
« Nouveau produit », « Aucun »), niveau. Ordre : « à confirmer » d'abord, puis « probable », puis « nouveau ».
Les « sûr » ne sont qu'un nombre. Les produits existants sans correspondance sont listés dessous avec
« Garder » coché par défaut (premier import seulement). Une seule validation pour tout : les lignes
« à confirmer » sont bloquantes tant qu'elles ne sont pas acceptées ou changées (un bouton « Accepter les
propositions » évite de cliquer ligne par ligne). **Validé** : « à confirmer » bloque l'enregistrement, « probable »
ne bloque pas ; « Accepter les propositions » n'accepte que les lignes qui ont une proposition présélectionnée
(testé : `acceptPreselectedProposals`). **Correction A** : au premier import, une ligne sans correspondance
n'est jamais créée en silence tant qu'il reste des produits existants non reliés ; elle est « à confirmer »
avec les plus proches candidats (jamais présélectionnés) et le choix « Nouveau produit », les produits non
reliés restant visibles à côté. Au réimport (écran 2), une ligne sans correspondance reste un nouveau produit.

Écran 2 (fournisseur déjà importé) : mêmes niveaux, mais le code source et l'article de chaque ligne de
trame déjà enregistrée rendent presque tout « sûr » ; la question « même produit ? » ne reste que pour un « à confirmer »
face à un produit retiré (renommage sans code).

## 5. États de l'écran 1

Définition : « Pas de trame » = aucune trame enregistrée **ou trame enregistrée vide** (correction E ; la page
affiche alors une reconstruction en lecture seule, sans écrire). « À réimporter » = trame enregistrée avec au moins une ligne vers un produit d'un autre
fournisseur ou vers un produit supprimé ou inconnu. « À jour » = le reste. Le compte de produits est celui de
la liste reconstruite.

Résultat sur TEST :

| Site | Fournisseur | Produits | État |
|---|---|---|---|
| Thillois | C10 | 49 | À jour (49 lignes, toutes rattachées) |
| Thillois | B.O.F | 25 | À jour (25 lignes) |
| Thillois | les six autres | 0 | Pas de trame (trame vide enregistrée) |
| Saint-Thibault | Surgelé | 56 | À jour (56 lignes) |
| Saint-Thibault | Viandes, Domafrais, Pomona Episaveurs, Pomona Terre Azur | 0 | **À réimporter** (10, 33, 80 et 29 lignes, aucune rattachée à un produit) |
| Saint-Thibault | C10 | 0 | Pas de trame (trame vide enregistrée) |
| Montévrain | tous | 117 C10, 59 Surgelé, 0 ailleurs | Pas de trame |

**Validé** : la définition du brief (« lignes vers un autre fournisseur ou vers des produits supprimés »)
ne couvre pas les lignes **sans produit** (trame importée mais « Créer les nouveaux produits » jamais cliqué,
cas des quatre trames de Saint-Thibault TEST). Proposition : les compter aussi dans « À réimporter », car avec
la nouvelle page l'enregistrement crée trame et produits ensemble ; une trame sans produits est un état
incomplet. Sans cet ajout, ces quatre trames s'afficheraient « À jour » avec 0 produit.

Remarque : Saint-Thibault TEST n'a aucune clé `supplierConfigs`. Le lot 2 vérifie la liste affichée dans ce cas
(configuration par défaut de l'application) et ne code aucun nom de fournisseur.

## 6. Retour à la trame d'avant

Pourquoi le marqueur ne suffit pas : `createRatioProductTombstone` ne garde que `{ deleted: true, productId }`
(`ratioProductPersistenceModel.ts:23`). Un produit retiré perd donc, côté base, son nom, ses unités, son
historique de ventes (`salesHistory`), ses `ratioSnapshots`, ses liaisons (`ratioImportLinks`, `ratioOrigins`),
et sa ligne `order_line_states` (stock, livraison attendue, stock cible, colisage) est supprimée avec lui
(`deleteOrderLineForProduct`). La clé `products` ne peut pas servir de secours : elle n'est jamais réécrite et
ne contient pas les produits plus récents.

Proposition : un **journal de l'import**, écrit avant toute modification, rangé dans une nouvelle clé
`app_state` par site, `orderTemplateImportBackup`, une entrée par fournisseur, remplacée à chaque import (un seul
niveau de retour) :

- la trame d'avant (lignes, ou « jamais enregistrée ») ;
- l'objet produit **complet** de chaque produit modifié ou retiré par l'import ;
- les identifiants des produits créés par l'import ;
- l'état `order_line_states` de chaque produit modifié ou retiré ;
- la position de ces produits dans `ratioProductOrder`, la date et l'import concerné.

« Revenir à la trame d'avant » : demande confirmation (en indiquant que les modifications faites depuis
l'import sont perdues et combien de produits créés seront supprimés, avec un avertissement s'ils ont déjà reçu
des données), puis restaure la trame, remet les produits retirés avec le même identifiant (leur ligne
`ratioProduct:<id>` remplace le marqueur), remet les produits modifiés à leur objet d'avant, retire les produits
créés (marqueur), rétablit stock et colisage, remet l'ordre. Le journal est ensuite vidé.

Précisions :

- Pas de migration Supabase : `app_state` est une table clé/valeur, aucune contrainte sur les clés dans
  `supabase/migrations`. Mais une nouvelle clé doit être déclarée dans la liste des clés synchronisées
  (`appStateSyncModel.ts`), la persistance (`useAppStatePersistence.ts`, `appStatePersistenceModel.ts`) et la
  synchronisation cloud (`useCloudSync.ts`, `useAppState.ts`), avec leurs tests ; à tester sur Supabase TEST
  avant toute promotion.
- Ordre d'écriture à l'enregistrement : journal d'abord, puis produits, états de commande et trame. Si
  l'enregistrement s'interrompt, le journal permet de revenir.
- Taille : un produit pèse quelques ko (douze mois de ventes et instantanés) ; 50 produits touchés donnent
  quelques centaines de ko, acceptable pour une ligne `jsonb`. À mesurer sur TEST au lot 3.
- Limite : un seul retour par fournisseur (le dernier import) ; un nouvel import remplace le journal.

## 7. Fichiers touchés, par lot

**Lot 1 : reconnaissance et différences (aucun changement visible).**
Réalisé (§12). Nouveaux : `src/utils/orderTemplateSupplierRecognition.ts` (§3), `src/utils/orderTemplateProductMatching.ts`
(§4), `src/utils/orderTemplateImportDiff.ts` (nouveaux, modifiés, retirés, inchangés),
`src/utils/orderTemplateSupplierStatus.ts` (§5), `scripts/helpers/load-order-template-modules.mjs`, et les tests `scripts/test-order-template-recognition.mjs`,
`scripts/test-order-template-matching.mjs`, `scripts/test-order-template-diff.mjs`. Modifié : `package.json`
(scripts et `verify`). `ratioImportNames.ts` reste inchangé. La page n'est pas touchée.
Les tests reprennent les cas du §3.4 et §4.2 avec des données écrites dans le test (pas de copie de la base).

**Lot 2 : écrans 1 et 3.**
`src/pages/OrderTemplatePage.tsx` devient un conteneur léger (moins de 500 lignes), avec de nouveaux composants
`src/components/orderTemplate/TemplateSupplierList.tsx` (écran 1) et `TemplateSupplierEditor.tsx` (écran 3).
Le bouton « Importer un PDF » de l'écran 1 utilise la reconnaissance du lot 1 puis le flux d'import actuel
(colonnes, tableau, « Créer les nouveaux produits »), qui reste en place jusqu'au lot 3 pour que TEST reste
utilisable entre deux lots. `AppRouter.tsx` : aucun changement de props attendu. Tests : mise à jour de
`scripts/test-order-template-catalog.mjs` si une fonction déplacée.

**Lot 3 : écrans 2 et 2 bis, enregistrement unique.**
Nouveaux : `TemplateImportReview.tsx` (écran 2), `TemplateFirstImportMatching.tsx` (écran 2 bis),
`TemplateSupplierAlert.tsx`, `src/utils/orderTemplateImportPlan.ts` (plan d'enregistrement unique : trame,
produits créés, modifiés, retirés, gardés, alias à mémoriser), `src/utils/orderTemplateImportJournal.ts`
(journal du §6, écriture seulement) ; plomberie de la clé `orderTemplateImportBackup` (fichiers du §6).
Réutilisés : `mergeTemplateProductChanges`, `transferProductHistory`, `insertRestoredTemplateRows`. **Début du lot 3 : correction de
l'alias « oignon crispy » dans `src/data.ts`** (validé), avant tout rapprochement.

**Lot 4 : retour, suppression de l'ancien code, documentation.**
Ajout de la restauration du journal et du bouton « Revenir à la trame d'avant ». Suppression de « Vider le
tableau », « Créer les nouveaux produits » et du code devenu inutile : `handleCreateProducts`, `clearAll`,
`performClear`, `TemplateSavePlanDialog.tsx`, `TemplateChoiceDialog.tsx` (variante « clear »),
`synchronizeOrderTemplateProducts`, `analyzeTemplateChanges` (si plus appelées), tests associés
(`test-template-keep-removed.mjs`…) remplacés par ceux du nouveau flux. Documentation :
`docs/TRAMES_COMMANDE_MODIFICATIONS_AUTOMATIQUES.md`, `docs/SUIVI_QUALITE_2026.md`,
`TEST_ENVIRONMENT_CHANGELOG.md`. **Validé** : l'ancienne trame unique `orderTemplateRows` (migration unique
déjà signalée) reste hors périmètre, sans suppression.

## 8. Risques

**Commandes** (lit produits et `order_line_states`, pas la trame) :

- créer ou retirer des produits change les lignes de commande : c'est le comportement actuel de « Créer les
  nouveaux produits », mais il devient le résultat de **tout** enregistrement ; d'où l'écran 2 limité aux
  nouveaux / modifiés / retirés et « Garder » sur chaque retrait ;
- un produit relié garde son identifiant : stock, livraison attendue, stock cible et colisage restent ;
- colisage : l'enregistrement reprend `updateOrderLineField(id, 'packaging', …)` comme aujourd'hui ;
- écritures non transactionnelles (plusieurs clés et tables) : journal écrit en premier, plan construit
  entièrement en mémoire avant la moindre écriture.

**Vente ratio** (lit la trame pour le nom affiché et « hors trame », les produits pour les ratios) :

- une trame cohérente fait disparaître « hors trame » pour les produits reliés ; les fournisseurs « Pas de
  trame » gardent le comportement actuel ;
- les produits retirés disparaissent de la page : d'où « Garder » ; les mois figés gardent leurs instantanés
  (`ratioSnapshots`), ce que le journal copie pour le retour ;
- la mémorisation passe par la ligne de trame, pas par `searchName` : le rapprochement automatique de
  l'import d'inventaire n'est pas touché ;
- les 37 produits sans clé `ratioProduct:` : lus normalement (liste reconstruite), voir §2.

**Autres** : le rôle des colonnes mémorisé reste local au navigateur (inchangé, §3.5) ; un PDF scanné reste
soumis à la confirmation obligatoire ; aucune règle métier de calcul n'est modifiée.

## 9. Anomalies relevées, à garder sans correction pour l'instant

- `hippo_thillois` : les produits « café » (clé propre et clé `products`) et « NOUVEAU PRODUIT » (clé
  `products` seulement) ont le fournisseur `c10`, qui n'existe pas dans la configuration (le fournisseur
  s'appelle `doquet`, nom affiché « C10 »). Relevé en PROD le 15/12/2026, aucun autre site concerné. Ces deux
  produits n'apparaîtront dans la liste d'aucun fournisseur à l'écran 1 ; ils restent comptés dans le total du
  site. À traiter à part.
- Alias « oignon crispy » : un produit Pomona Episaveurs porte `searchName` « Crispy bacon tranche entière kg
  Hippo (surg) -p » (`src/data.ts:496`), ce qui bloque le nom du crispy bacon. Le rapprochement le verrait
  comme alias « sûr » ; **correction validée au début du lot 3**.
- TEST : les trames de Saint-Thibault « Domafrais » (33 lignes) contiennent des articles B.O.F, sans produit
  rattaché (§3.4 et §5). Illustration réelle du contenu rangé sous le mauvais fournisseur.

## 10. Points soumis à validation (réponse du 15/12/2026)

1. Règle de reconnaissance et seuils (3 lignes, 60 %, moitié, alerte sous 20 %) : **validé**.
2. Niveaux « sûr / probable / à confirmer » : **validé avec les corrections B et C** (§3.2).
3. Lignes sans produit comptées dans « À réimporter » : **validé**.
4. « À confirmer » bloque l'enregistrement, « probable » ne bloque pas ; « Accepter les propositions »
   n'accepte que les lignes ayant une proposition présélectionnée : **validé**.
5. Journal de retour dans la clé `orderTemplateImportBackup` (§6) : **validé**.
6. Ancienne trame unique `orderTemplateRows` hors périmètre : **validé**.
7. Copie des 37 produits **après le lot 4**, avec accord écrit ; alias « oignon crispy » corrigé dans
   `src/data.ts` **au début du lot 3** : **validé**.

## 11. Corrections de validation intégrées

- **A** pas de doublon au premier import (§4.3, mode `first` du code) ;
- **B** formats : écart seulement si les deux formats sont lus et différents ; « fût » absent d'un côté :
  « à confirmer » ; le nom du produit prime sur l'alias (§3.2) ;
- **C** ordre des propositions : tous les mots retrouvés et même contenance d'abord, puis
  `getNameSimilarity` avec le vocabulaire du PDF ; égalité : aucune présélection (§3.2) ;
- **D** mémorisation par la ligne de trame et non par `searchName` (§4) ;
- **E** trame enregistrée vide : « Pas de trame » (§5).

## 12. Lot 1 : réalisé

Code (aucun changement visible, la page n'est pas touchée) : `orderTemplateProductMatching.ts`,
`orderTemplateSupplierRecognition.ts`, `orderTemplateImportDiff.ts`, `orderTemplateSupplierStatus.ts` ;
tests `test:order-template-matching`, `test:order-template-recognition`, `test:order-template-diff`
(exemples fictifs), ajoutés à `npm run verify`.

Essai du §4.1 refait avec les 46 produits C10 de hippo_thillois en PROD (liste reconstruite, `select`
seulement) contre les 49 lignes C10 de TEST, en mode premier import : **4 sûres, 9 probables, 36 à confirmer**
(29 avec proposition présélectionnée, 7 sans, dont 3 sans aucun candidat), 0 « aucun », 33 produits restés
non reliés. Cas à réussir : « Sirop framboise » vers « sirop de framboise », « Boisson cranberry » vers « jus
de cranberry 1l » et « Nectar ananas PET L » vers « Jus d'ananas 1l » sont proposés (à confirmer,
présélectionnés) ; « Biere grimbergen blonde fût 20 L » et « Bière blonde 1664 5°5 fût 20 L » sont à confirmer
avec leur bon candidat présélectionné. Le tableau complet a été remis au propriétaire dans la conversation et
n'est pas enregistré dans le dépôt.

Écarts et points ouverts du lot 1 :

- présélection limitée aux candidats dont tous les mots sont retrouvés (§3.2) ; à valider ;
- « PET L » lu comme un litre (§3.2) ; à valider ;
- « Bière 1664 blanche fût 20 L » reste sans présélection : deux produits la revendiquent avec des atouts
  opposés (contenance identique contre mots identiques), l'ordre validé (C) place la contenance en premier ;
- le rôle des colonnes mémorisé par fournisseur reste à brancher au lot 2 (§3.5, dernier paragraphe).

Validation du propriétaire (lot 1) : les trois points sont **validés** (présélection limitée aux candidats dont
tous les mots sont retrouvés ; « PET L » lu comme un litre ; « Bière 1664 blanche fût 20 L » sans présélection).

## 13. Lot 2 : écrans 1 et 3 (réalisé)

- **Écran 1 « Trames de commande »** : bandeau « Retour Paramètres », carte « Nouvelle trame reçue ? » avec un
  seul bouton « Importer un PDF » (ou dépôt du PDF), tableau « Tes fournisseurs » (Fournisseur, Produits, Trame ;
  « N à traiter, affichés en premier » ; étiquettes « À réimporter », « Pas de trame », « À jour », toujours
  écrites en toutes lettres). « Vider le tableau » est supprimé.
- **Écran 3 « Trame d'un fournisseur »** : bandeau avec le nom et « Retour Trames », recherche, « Ajouter un
  produit », tableau Produit / Unité de stockage / Conditionnement, suppression de ligne avec les choix
  existants, texte « Tes corrections s'enregistrent toutes seules. » Ouvrir une trame n'écrit rien.
- **Import** : le PDF passe par la reconnaissance du lot 1. Reconnu : confirmation (« Importer chez X » ou « Ce
  n'est pas lui »). Incertain : on demande le fournisseur. Fournisseur choisi mais contenu d'un autre : alerte et
  blocage, rien n'est enregistré. Le fournisseur est transmis explicitement à tout le flux (`importWithRoles`
  reçoit `supplierId`) ; la page ne lit plus l'onglet partagé avec Vente ratio. Test
  `test:order-template-import-target`.
- **Rôle des colonnes** : suggestion des en-têtes d'abord ; sinon rôles mémorisés des fournisseurs aux en-têtes
  compatibles (celui qui fait reconnaître un fournisseur est préféré) ; sinon confirmation des colonnes ; le rôle
  retenu est mémorisé pour le fournisseur final.
- **Transitoire (retiré au lot 3)** : après un import, la trame s'ouvre à l'écran 3 avec les lignes lues et
  l'ancien enregistrement automatique ; le bloc « Produits (Vente calcul ratio) » (« Créer les nouveaux
  produits », « Les garder et les remettre ») n'apparaît que lorsqu'il y a des lignes à créer ou des produits
  absents de la trame.

## 14. À faire au lot 3 (ajouts du propriétaire)

- **Deux lignes du PDF reliées au même produit** : bloquer et demander, ne jamais en écarter une en silence.
- **Unités** : comparer avec `normalizeUnitName` ; « Kg » et « au Kg » ne sont pas une modification.

## 15. Lot 3 : vérifier avant d'enregistrer (réalisé)

- **Corrections du lot 2 (commit séparé fe9df08)** : nom du produit lisible en entier, colonne Produit = moitié du
  tableau, recherche sans accents ni majuscules, alerte « mauvais fournisseur » (« Importer chez X », « Choisir
  un autre PDF », liste complète derrière « Choisir un autre fournisseur »), « Choisis le fournisseur » après
  « Ce n'est pas lui ». **Découpage de la page (commit séparé c7d9b66)** : page de 353 lignes, écrans dans
  `components/orderTemplate/`, hooks `useOrderTemplatePdfImport`, `useTemplateWorkingTable`,
  `useTemplateProductSave`, `useOrderTemplateImportFlow`. Sans changement de comportement.
- **Alias « oignon crispy »** (`src/data.ts`, produit `pe18`) : `searchName` = « oignon crispy » (il portait le libellé
  du crispy bacon). Commit séparé.
- **Parcours** : lecture du PDF → écran de vérification directement. Fournisseur reconnu en haut avec « Ce n'est
  pas lui » (choisi à la main : « Changer de fournisseur ») ; incertain : on demande ; contenu d'un autre
  fournisseur : alerte conservée. La confirmation séparée du lot 2 disparaît.
- **Aucune écriture avant « Enregistrer la trame »** (trame, produit, stock, colisage, rôle des colonnes). « Annuler »
  ou quitter la page ne laisse aucune trace. `enterSupplier` ne reçoit plus de lignes importées ; l'enregistrement
  automatique de l'import du lot 2 est supprimé. Après succès : `enterSavedSupplier` ouvre l'écran 3 avec
  « Trame enregistrée », sans réécriture (signature de départ = lignes enregistrées).
- **Écran 2** (`TemplateImportReview`) : questions, nouveaux, modifiés, retirés (« Gardé / Retiré »), puis le nombre
  d'inchangés ; une section vide n'est pas affichée. **Écran 2 bis** (premier import) : un seul tableau, lignes sans
  proposition en premier, « Accepter les propositions », produits existants non reliés gardés par défaut. Liste de
  choix avec recherche (`TemplateLinkPicker`) limitée aux produits du fournisseur, plus « Nouveau produit ».
- **Bouton bloqué** : « Enregistrer la trame (N réponse(s) manquante(s)) ». Deux lignes reliées au même produit :
  comptées comme réponse manquante et signalées sur les lignes, jamais écartées en silence (`buildImportPlan`
  refuse aussi de construire le plan).
- **Unités** : `diffTemplateImport` et le plan comparent avec `normalizeUnitName` (« Kg » = « au Kg ») ; une unité
  absente du PDF ne modifie ni le produit ni la trame.
- **Plan d'enregistrement unique** (`orderTemplateImportPlan.ts`) : les produits reliés gardent leur identifiant
  (historique, ratio, stock, `searchName`) ; seuls les produits dont une unité change vraiment sont réécrits.
- **Journal** (`orderTemplateImportJournal.ts`) : écrit et attendu **avant** toute modification ; s'il échoue,
  l'enregistrement s'arrête et rien n'est modifié ; un échec en cours d'enregistrement est signalé (étape
  nommée), jamais affiché comme réussi. Contenu : trame d'avant (ou « jamais enregistrée »), objet produit complet
  des produits modifiés ou retirés, identifiants des produits créés, état de commande des produits touchés, ordre
  des produits du fournisseur. **Écart au §6** : une clé `app_state` par fournisseur
  (`orderTemplateImportBackup:<fournisseur>`, remplacée à chaque import) au lieu d'une clé unique, pour éviter la
  lecture-modification ; repli sur le stockage local si Supabase n'est pas configuré. La restauration (« Revenir à
  la trame d'avant ») reste au lot 4.
- **Tests** : `test:order-template-import-save` (annuler = aucune écriture, import identique deux fois = 0/0/0,
  produit relié inchangé, premier import sans retrait d'office, deux lignes → même produit bloquées, échec du
  journal = rien modifié, ordre journal puis modifications, échec en cours signalé) ; unités dans
  `test:order-template-diff`.
- **Reste** : bloc « Produits (Vente calcul ratio) » et ancien `useTemplateProductSave` (lot 4) ; « Revenir à la
  trame d'avant » (lot 4).

## 16. Corrections du lot 3 après essai à l'écran

- **Origine des lignes** (`origin: 'pdf' | 'manual'` sur chaque ligne de trame, `orderTemplateRowOrigin.ts`) : une ligne lue dans un PDF
  est « pdf » ; une ligne gardée ou saisie à la main est « manual ». Les lignes déjà enregistrées sans ce champ comptent « manual »,
  qu'elles aient un code source ou non ; après un import PDF, chaque ligne issue du PDF reçoit « pdf ».
- **Retirés par défaut** : seulement si la ligne venait d'un PDF. Sinon « Garder » est choisi par défaut, à chaque import.
- **Premier import** : aucune ligne de la trame enregistrée ne vient d'un PDF (une trame saisie à la main, ou corrigée à la main,
  reste un premier import). Une ligne sans proposition n'est jamais créée sans question.
- **Plan sans perte ni liaison silencieuse** : `buildImportPlan` n'utilise plus `synchronizeOrderTemplateProducts`. « Nouveau produit »
  crée toujours un nouveau produit (jamais relié par nom ou alias). Un article présent deux fois dans le PDF demande une réponse
  explicite pour la seconde ligne. Nombre de lignes enregistrées = lignes lues − lignes sans
  article vérifiées + lignes gardées, sinon l'enregistrement est bloqué.
- **Écrans** : premier import avec les produits existants non reliés, repliés, avec leur nombre et « Garder » / « Retirer » ; unités
  modifiées affichées avec avant et après (écrans 2 et 2 bis) ; avertissement « N produits sur M seraient retirés : le PDF est-il
  complet ? » dès 25 % des produits du fournisseur, quel que soit leur nombre (constante dans `orderTemplateImportReview.ts`).
- **Lisibilité** : « conditionnement inattendu » / « unité de stockage inattendue » ne sont plus signalés pour une unité déjà utilisée
  sur le site (produits et trames) ; message de succès unique (« Trame enregistrée : N nouveau(x), … »).
- **Aucune ligne écartée sans le dire** : une ligne lue sans article est listée (« Lignes sans article (N) », page et texte
  brut) ; une page avec du texte mais sans tableau, sans colonne article ou sans une colonne d'unité ou de code de la page de
  référence est signalée par son numéro. Dans les deux cas l'enregistrement est bloqué tant que « J'ai vérifié ces lignes »
  n'est pas coché. Limites : une page sans aucun texte n'est pas signalée ; en lecture cellule par cellule (PDF scanné), seules
  les colonnes à rôle sont lues.
- **Retraits à valider** : dès 1 produit retiré, « N produit(s) seront retirés » avec la liste et « Je valide ces retraits » ;
  la validation tombe si la liste change.
- **Page de suite sans en-tête** (essai TEST : conditions générales en page 2 lues comme 4 produits, la page étant découpée
  avec les colonnes de la page 1) : sur une page sans en-tête propre, une ligne n'est un article que si sa cellule Code a la
  forme d'un code. Si le PDF n'a aucun code, la page doit porter son propre quadrillage. Les autres lignes vont dans « Lignes
  sans article ». Une page sans aucune ligne retenue est signalée par son numéro. Limite : sans code ni quadrillage, les
  lignes d'une page de suite sont à saisir à la main.
- **Contrôle à l'écran, 4 corrections** : (A) article présent deux fois : la première occurrence garde sa proposition, seule
  la suivante est demandée ; (B) un produit proposé pour une ligne sans réponse n'est pas listé comme retiré ; (C) une seule
  liste des retraits, celle avec les boutons, le récapitulatif gardant le nombre, l'avertissement et la case ; (D) les échecs
  d'import restent affichés jusqu'à fermeture.
- **Doublons ignorés (correction du lot 4)** : sur une ligne en double, « Ne pas importer (doublon) » (ni produit, ni ligne
  de trame, compte comme répondue) ; contrôle : enregistrées + ignorées = lues + gardées ; « N ligne(s) ignorée(s) » ;
  bouton « Ignorer tous les doublons identiques » (même code et même article que la première occurrence).
- **Produits absents (réimport et premier import)**, composant `TemplateAbsentProducts` : la liste ne contient que les
  produits à décider ; « Retirer » / « Garder » en colonne fixe ; « Tout garder », « Tout retirer », « Appliquer les choix par
  défaut » ; « N retiré(s), M gardé(s) » et « Revoir mes choix ». Enregistrement bloqué tant qu'il reste à décider ; la case
  « Je valide ces retraits » est supprimée. Avertissement en bandeau, sur les retirés (avant tout choix : sur les retraits
  par défaut, lignes venues d'un PDF) ; seuil : 25 % seul, sans minimum.
- **Simplification (remplace les points précédents sur ces listes, et le §premier import)** : le PDF remplace l'ancienne
  trame. Mêmes règles pour tous les fournisseurs : même nom repris et nouveaux ajoutés sans question ; produits sortants
  listés, aucun décidé d'avance, chacun disparaît au choix ; « Tout garder » / « Tout retirer ». Plus de « choix par
  défaut », de « Revoir mes choix », de compteur ni de phrase sur l'origine. Un seul bandeau, calculé sur les produits
  sortants au départ (25 %, sans minimum), tant que la liste n'est pas vide. Aucun utilitaire supprimé.
- **Liste des fournisseurs** : « Voir la trame » (fiche existante) et « Vider la trame », avec confirmation.
- **Règle métier (Nicolas, 20/12/2026)** : la trame est la source de Vente ratio. « Vider la trame », « Supprimer » (fiche) et
  les retraits d'un import effacent le produit, ses ventes, ses ratios et son stock ; il ne reste que le marqueur technique
  de suppression. Un produit remis repart de zéro et se rattache dans Vente ratio. « Vider » vide aussi le journal d'import
  du fournisseur ; « Supprimer » en retire le produit. Après un import, « Revenir à la trame d'avant » garde sa copie
  jusqu'à l'import suivant.
- **Affichage d'une trame vidée** : une trame dont toutes les lignes désignent des produits supprimés vaut « Pas de
  trame » (étiquette, place, fiche vide), même si ses lignes sont encore enregistrées. Boutons seulement s'il y a au moins
  une ligne. « À réimporter » reste pour les lignes sans produit, celles d'un autre fournisseur ou une trame en partie supprimée.

### Page Paramètres : simplification visuelle (hors refonte, TEST uniquement)

Mise en page seule, sans changement de logique, de données ni de libellés de boutons : en-tête avec les 5 raccourcis sur une ligne sans libellés de catégorie ; colonne des mois (points et mots d'état Complet / Partiel / Vide en vert, ambre, gris) ; titre « Chiffres de [mois] » avec badge vert ou ambre ; cartes Inventaire et Production de même structure (état, actions en bas à droite, « Supprimer » en texte rouge visible seulement si importé) ; « Manuels opératoires » et « Allergènes » regroupés sous « Documents du site », une ligne par document, un seul bouton de dépôt. Fichiers : StatsPage.tsx, ManuelsSection.tsx, AllergenesSection.tsx, ManualUi.tsx. À valider à l'écran sur TEST.

### Page Taux de prise : analyse d'après le classeur de référence (hors refonte, TEST uniquement)

- Classeur de marge : colonnes facultatives « Catégorie », « Sous-famille » et « TVA » (10 ou 20) ; sans elles, import inchangé et la famille sert de catégorie.
- Ventes : COMPTE_SEUL sur les lignes à PRIX_PLU > 0. Exclus : suffixe L / LIV, « (M) » ou M, carafe, canette, « Coupe 1 boule », catégories de caisse « enfant » et « livraison ».
- Non repérables : bouteilles plastique (vente à emporter) ; plats et desserts enfants quand l'export n'a pas CATEGORIE.
- Marge : PV TTC ÷ (1 + TVA) − coût avec la carte actuelle ; sans TVA, « Marge inconnue ». Les marges saisies à la main en euros ou en % n'entrent pas dans cette analyse.
- Choix à confirmer : catégories comptées dans le TOTAL et seuil (85 %) réglés à l'écran, mémorisés sur le poste seulement.
- « Produits or » : donnée absente de l'appli, non créée.
- L'ancienne liste mensuelle reste accessible par « Détail par produit » (règles de marge inchangées).
- Reste à faire : après import de juillet à octobre et du classeur de marge complété, comparer avec le classeur de référence.

## 17. Lot 4 : retour, ancien code supprimé (réalisé)

- « Revenir à la trame d'avant » sur la trame d'un fournisseur, à partir du journal du dernier import (lu à la demande, sans
  nouvelle clé synchronisée) ; confirmation avec le nombre de produits créés qui seront supprimés ; journal vidé ensuite.
- **Écart au §6** : sur un produit modifié, seules les unités et le colisage reviennent (ventes et stock saisis depuis
  conservés).
- Supprimés : bloc « Produits (Vente calcul ratio) », « Créer les nouveaux produits », `useTemplateProductSave`,
  `TemplateSavePlanDialog`, `templateHistoryTransfer`, `synchronizeOrderTemplateProducts`, `test-template-keep-removed`.
- Conséquence : une ligne ajoutée à la main devient un produit à la sortie de la case « Produit » (lignes `origin: 'manual'`
  sans produit ; les lignes anciennes sans `origin` ne créent rien).
