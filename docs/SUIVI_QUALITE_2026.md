# Suivi qualité 2026

Dernière mise à jour : 19 juillet 2026
Branche de référence : `codex-setup-staging-workflow`  
Commit initial : `918a7871991021e7e9c185e4c0f2828220c09413`

Ce document est le tableau d'avancement opérationnel de la feuille de route. Un lot commencé mais non entièrement validé ne modifie pas le pourcentage global.

## Avancement

| Lot | Poids | Statut | Preuve |
| --- | ---: | --- | --- |
| 0. Référence et garde-fous | 5 % | Terminé production | Validation utilisateur obtenue, promotion `main` autorisée |
| 1. Sécurité et dépendances | 15 % | Terminé production | Toutes les étapes validées sur TEST puis promues sur `main` |
| 2. Supabase et données | 15 % | En cours | Inventaire 2.1a réalisé en lecture seule ; aucune base modifiée |
| 3. Sauvegarde, hors-ligne et conflits | 15 % | À faire | — |
| 4. Architecture et organisation | 20 % | À faire | — |
| 5. Interface, performance et accessibilité | 15 % | À faire | — |
| 6. Tests, CI et exploitation | 10 % | À faire | — |
| 7. Certification finale | 5 % | À faire | — |

**Progression terminée : 20 %.**

## Lot 0 terminé

- [x] confirmer la branche officielle et l'alignement initial avec `main` ;
- [x] enregistrer le commit de départ ;
- [x] enregistrer les métriques techniques initiales ;
- [x] lister les parcours métier à préserver ;
- [x] renforcer les instructions `AGENTS.md` ;
- [x] intégrer la feuille de route complète au dépôt ;
- [x] exécuter `npm run verify` depuis l'état documenté ;
- [x] vérifier que le déploiement TEST correspondant est prêt ;
- [x] promouvoir le lot documentaire sur `main` après validation utilisateur ;
- [x] clôturer le lot 0 et porter la progression fixe à 5 %.

Vérification locale du 18 juillet 2026 : `npm run verify` entièrement vert, build Vite réussi en 5,02 secondes. L'avertissement du chunk `vendor` supérieur à 650 Ko est conservé comme mesure initiale et sera traité au lot 5.

Publication TEST du 18 juillet 2026 : commits distants `defec495` puis `ee98a17`, builds Vercel `gestion-commande-test` et preview `gestion-commandes-doquet` réussis. Aucun comportement applicatif n'a été modifié. Validation utilisateur reçue pour la promotion documentaire sur `main`.

## Étape 1.1a terminée en production

### Sécuriser `/api/ai-assistant`

- [x] exiger une session Supabase valide ;
- [x] refuser les sessions absentes ou invalides ;
- [x] vérifier que le profil est actif ;
- [x] appliquer une limite de débit simple par utilisateur ;
- [x] conserver les limites de taille existantes et borner la durée de l'appel OpenAI ;
- [x] ajouter des tests autorisé, anonyme, session invalide et limite dépassée ;
- [x] intégrer les tests à `npm run verify` ;
- [x] déployer et vérifier sur TEST ;
- [x] documenter le retour arrière avant toute promotion production ;
- [x] vérifier le parcours depuis une session réellement connectée jusqu'à la fonction protégée.

Cette étape reste isolée des migrations Supabase, de la mise à jour des dépendances et des changements visuels.

Implémentation locale du 18 juillet 2026 : authentification active factorisée dans `api/_lib/auth.ts`, quota et limites isolés dans `api/_lib/aiAssistantSecurity.ts`, jeton ajouté au frontend et test dédié ajouté à la vérification complète. Le quota simple est par instance Vercel ; l'authentification ferme dès cette étape les appels publics anonymes.

Publication TEST : commit `2f66e39ee83e03c539075b96616a195754a2ddfd`, builds Vercel verts. Contrôles directs de l'API déployée : requête sans jeton refusée en `401`, jeton invalide refusé en `401`, corps supérieur à 32 000 octets refusé en `413`.

Validation utilisateur : la demande depuis l'application TEST connectée atteint la fonction protégée. La génération d'une réponse OpenAI ne peut pas être validée tant que le compte API reste sans crédits ; cette limitation externe ne remet pas en cause les contrôles de sécurité testés. Promotion sur `main` au commit `2f66e39ee83e03c539075b96616a195754a2ddfd`, déploiement Vercel production confirmé `READY`.

## Étape 1.1b terminée

### Lot 1 — Étape 1.1b : supprimer le proxy Supabase Auth générique

- [x] confirmer qu'aucun code applicatif n'appelle `/api/auth/supabase` ;
- [x] confirmer que connexion, récupération et changement de mot de passe utilisent des chemins dédiés ;
- [x] supprimer la route générique au lieu de conserver une liste blanche vide ;
- [x] ajouter un test empêchant sa réintroduction silencieuse ;
- [x] documenter les parcours conservés et le retour arrière ;
- [x] exécuter `npm run verify` ;
- [x] déployer sur TEST et confirmer que l'ancienne route répond `404` ;
- [x] valider les parcours d'authentification sur TEST avant promotion production.

Publication TEST : commit `ee5d063ac347e3292f6a1ed2c65508ee789a2314`, déploiement Vercel `READY`. Contrôles directs : application `200`, proxy supprimé `404`, route dédiée `/api/auth/complete-password-change` toujours présente et limitée à `POST` (`405` sur une lecture).

Validation utilisateur reçue le 18 juillet 2026 pour les parcours de connexion et de récupération de mot de passe. Promotion production de l'étape 1.1 autorisée.

## Étape 1.2a terminée

### Lot 1 — Étape 1.2a : inventorier et borner les imports utilisateurs

- [x] inventorier tous les points d'entrée PDF, XLSX et CSV ;
- [x] relever les bibliothèques, traitements synchrones et limites actuelles ;
- [x] fixer des tailles maximales adaptées à chaque type de fichier ;
- [x] créer un validateur commun testable avant parsing ;
- [x] vérifier le type réel du fichier au-delà de son extension ;
- [x] brancher les contrôles sur chaque point d'entrée sans modifier les règles métier ;
- [x] couvrir les fichiers trop lourds, incohérents et corrompus par des tests ;
- [x] exécuter `npm run verify` ;
- [x] déployer sur TEST ;
- [x] valider sans écriture métier à l'aide de fichiers générés en mémoire.

Implémentation locale du 18 juillet 2026 : trois entrées confirmées et documentées. Limites fixées à 8 Mo pour CSV/TXT, 15 Mo pour XLS/XLSX et 20 Mo pour PDF. Le contrôle commun vérifie le contenu réel avant les parseurs existants, qui restent inchangés. `npm run verify` est entièrement vert avec le nouveau test dédié.

Publication TEST : commit `8b6996be10c6768297a5810cfc7f9a9475bc01d0`, déploiement Vercel `READY`, page d'accueil contrôlée en `200`. La validation est volontairement non destructive : aucun import manuel n'est réalisé, car il modifierait les données de TEST. Les fichiers générés en mémoire couvrent les acceptations et refus avant parsing, sans appel Supabase ni persistance. Promotion production autorisée.

## Étape 1.2b terminée

### Lot 1 — Étape 1.2b : rendre les traitements d'import résistants aux blocages

- [x] mesurer les traitements synchrones et les volumes intermédiaires ;
- [x] uniformiser les erreurs des parseurs sans exposer de détail interne ;
- [x] borner la durée des traitements PDF et OCR ;
- [x] garantir le nettoyage des ressources après erreur ou annulation ;
- [x] isoler dans un Worker les traitements dont la mesure confirme le besoin ;
- [x] couvrir fichier réellement corrompu, timeout et annulation ;
- [x] exécuter `npm run verify` ;
- [x] déployer puis contrôler sur TEST.

Mesure locale du 18 juillet 2026 : lecture XLSX de 5,6 Mo / 30 001 lignes en environ 1 023 ms, pic observé autour de 190 Mo ; CSV de 1,7 Mo / 100 001 lignes en environ 100 ms. Décision : Worker dédié pour XLS/XLSX, Worker PapaParse existant pour CSV/TXT. Aucun accès Supabase ou changement métier.

Vérification locale du 18 juillet 2026 : `npm run verify` entièrement vert, y compris les tests de succès, erreur, timeout, annulation et nettoyage des Workers, le typecheck, le build Vite et le contrôle des secrets. Les scénarios utilisent des données synthétiques en mémoire et ne déclenchent aucune écriture Supabase.

Publication TEST : commit `9484b8d325c8e19eee526c9ff288bc9c513de99a`, déploiement Vercel `READY`, page d'accueil contrôlée en `200`. Validation utilisateur reçue le 18 juillet 2026 pour la promotion sur `main`. Aucun import réel, accès Supabase ou changement de donnée n'a été nécessaire.

## Étape 1.2c terminée

### Lot 1 — Étape 1.2c : neutraliser les formules dangereuses dans les exports

- [x] inventorier les exports CSV et Excel réellement générés par l'application ;
- [x] identifier les cellules provenant de saisies ou de fichiers utilisateurs ;
- [x] neutraliser les préfixes de formule dangereux sans modifier les valeurs métier affichées ;
- [x] couvrir les préfixes `=`, `+`, `-`, `@`, les espaces initiaux et les valeurs légitimes ;
- [x] exécuter `npm run verify` ;
- [x] déployer et contrôler sur TEST sans modifier les données existantes.

Inventaire du 18 juillet 2026 : aucun export CSV ou Excel n'est généré par l'application. Les conversions existantes restent internes aux imports et ne déclenchent aucun téléchargement. Une protection pure, un sérialiseur CSV sûr et un contrat d'architecture sont ajoutés pour rendre obligatoire le chemin sécurisé lors de tout futur export. Aucun écran, calcul, import ou accès Supabase n'est modifié.

Vérification locale du 18 juillet 2026 : `npm run verify` entièrement vert avec le nouveau contrôle intégré, le typecheck, le build Vite et le contrôle des secrets. Les tests utilisent uniquement des tableaux synthétiques en mémoire et ne créent aucun fichier ni aucune écriture métier.

Publication TEST : commit `9af47d204fb7b4184793f059247074823b643a29`, déploiement Vercel `READY`, page d'accueil contrôlée en `200`. Validation utilisateur reçue le 18 juillet 2026 pour la promotion sur `main`. Aucun export réel, fichier téléchargé ou accès Supabase n'a été nécessaire.

## Étape 1.3a terminée

### Lot 1 — Étape 1.3a : mesurer et corriger les dépendances avec correctif compatible

- [x] mesurer `npm audit` sur le lockfile exact, dépendances de production et de développement ;
- [x] classer chaque avis par dépendance directe ou transitive et par exposition réelle dans l'application ;
- [x] mettre à jour uniquement les dépendances disposant d'un correctif compatible, par groupe réversible ;
- [x] conserver `xlsx` dans une décision séparée puisqu'aucun correctif npm n'est annoncé ;
- [x] comparer le typecheck, les tests, le build et les poids de chunks avant/après ;
- [x] exécuter `npm run verify` ;
- [x] déployer et contrôler sur TEST.

Mesure et correction du 18 juillet 2026 : l'audit complet passe de 16 entrées agrégées à 1, et l'audit production de 6 à 1. Les résolutions compatibles de Vite, Babel, PostCSS, Picomatch, `ws`, Lodash et leurs transitives sont inscrites dans le lockfile sans `--force` ni changement majeur déclaré. Seul `xlsx` reste élevé et sans correctif npm ; son usage réel sera traité dans l'étape dédiée.

Vérification locale : réinstallation propre `npm ci`, `npm run verify`, typecheck, tests, build Vite 6.4.3 et contrôle des secrets entièrement verts. Les tailles principales restent identiques à la mesure précédant cette mise à jour. Aucun code applicatif, calcul, écran ou accès Supabase n'est modifié.

Publication TEST : commit `dc2583c0d8891f1957e2f8baf771dd5b951b166e`, déploiement Vercel `READY`, page d'accueil contrôlée en `200`. Validation utilisateur reçue le 18 juillet 2026 pour la promotion sur `main`.

## Étape 1.3b terminée en production

### Lot 1 — Étape 1.3b : retirer la dépendance npm vulnérable `xlsx`

- [x] inventorier les API `xlsx` réellement utilisées par les deux parcours d'import ;
- [x] comparer une version SheetJS corrigée distribuée officiellement et une alternative maintenue ;
- [x] choisir une solution compatible navigateur et Worker sans chargement externe à l'exécution ;
- [x] migrer les lectures XLS/XLSX sans modifier les résultats des parsers métier ;
- [x] renforcer les tests sur les classeurs valides, corrompus, volumineux et multi-feuilles ;
- [x] supprimer `xlsx` du registre npm et confirmer l'audit résiduel ;
- [x] exécuter `npm run verify` et comparer le build ;
- [x] déployer et contrôler les imports sur TEST avec des fichiers synthétiques sans écriture métier.

Décision du 18 juillet 2026 : les deux parcours utilisent seulement `read`, `sheet_to_csv`, `sheet_to_json` et les utilitaires de classeur dans leur Worker. La version npm publique 0.18.5, signalée comme obsolète par l'éditeur, est remplacée par le tarball officiel SheetJS CE 0.20.3, verrouillé par URL et intégrité dans le lockfile. [La documentation SheetJS](https://docs.sheetjs.com/docs/getting-started/installation/nodejs/) indique que le registre npm public n'est plus la source à jour et fournit cette distribution officielle. ExcelJS a été écarté pour cette étape car son périmètre documenté est XLSX, alors que l'application doit préserver les imports XLS historiques.

Le chargement reste entièrement bundlé au build dans le Worker : aucune ressource SheetJS n'est récupérée par le navigateur à l'exécution. Le test de non-régression sérialise puis relit de vrais classeurs synthétiques XLS et XLSX, avec multi-feuilles, fichier corrompu et 10 000 lignes. L'audit complet et l'audit production passent tous deux de 1 alerte élevée à 0.

Vérification locale : réinstallation propre `npm ci`, audits complet et production, `npm run verify`, typecheck, tests, build et contrôle des secrets entièrement verts. Les bundles initiaux restent stables. Seul le Worker tableur différé passe de 432,61 Ko à 503,13 Ko brut, soit +70,52 Ko ; il reste absent du chargement initial.

Publication TEST : commit `93dc143ed0d804a1a46cf53246066ace93285c39`, déploiement Vercel `dpl_HXbcPPeyTsDdzH2M1MezPjd1j8Xc` `READY`, page d'accueil contrôlée en `200`. Les contrôles XLS/XLSX sont entièrement synthétiques et ne lisent ni n'écrivent aucune donnée métier. Validation utilisateur reçue le 18 juillet 2026 ; promotion sur `main` autorisée.

Promotion production : code et clôture publiés sur `main`, puis déploiement isolé au commit `bd4933ffb7a90e34099a4e82c0a752027e45ee10`. Déploiement Vercel `dpl_5ddFQqWjGeMocSUBPPubbWH3knZv` confirmé `READY`, alias de production actif et page d'accueil contrôlée en `200`.

## Lot 1 terminé en production

### Lot 1 — Étape 1.3c : en-têtes navigateur et contrôle final des secrets

- [x] inventorier les ressources, API et Workers nécessaires avant de définir la CSP ;
- [x] ajouter CSP, protection anti-framing, referrer policy et permissions policy dans la configuration Vercel ;
- [x] préserver explicitement Supabase, les polices, le Worker tableur, PDF et OCR sans assouplissement global inutile ;
- [x] ajouter un contrôle automatisé des en-têtes et de la politique CSP ;
- [x] confirmer qu'aucun secret n'apparaît dans le bundle frontend et les sources publiées ;
- [x] exécuter `npm run verify` et contrôler les parcours sur TEST avant promotion.

Inventaire du 18 juillet 2026 : l'application charge Supabase en HTTPS/WSS, Google Fonts, une texture externe, Tailwind CDN et les ressources OCR Tesseract sur jsDelivr. PDF.js et SheetJS sont servis par l'origine dans des Workers dédiés. La CSP autorise uniquement ces besoins. OpenAI reste serveur à serveur et n'est pas autorisé côté navigateur.

Phase d'observation préparée : les en-têtes anti-framing, MIME, referrer et permissions sont actifs, tandis que la CSP commence en `Report-Only` sur TEST. Un contrôle dédié verrouille sa structure. Le contrôle des secrets inspecte désormais le bundle produit, les JWT `service_role`, les clés serveur probables et l'absence de source maps.

Vérification locale : `npm run verify` entièrement vert avec le nouveau contrat des en-têtes, le typecheck, les tests métier, le build inchangé et le scan des sources puis du bundle final. La validation Vercel et l'observation navigateur restent à effectuer avant le passage de la CSP en mode bloquant.

Premier contrôle Vercel : la forme `/:path*` protégeait les chemins non vides mais pas la racine. Le test HTTP l'a détecté avant le passage en blocage. Le motif est corrigé en `/(.*)` et le contrat automatisé exige désormais explicitement cette couverture globale.

Observation TEST : commit `78222e30eee0a3200983d495f8140fbf72acfd77`, déploiement Vercel `dpl_28EzGgSkEnqG6cJDTrKCmX8CsBmP` `READY`. L'accueil répond `200` avec CSP Report-Only, anti-framing, MIME, referrer et permissions. La politique passe maintenant en mode bloquant sur TEST ; aucune promotion `main` n'est autorisée avant le contrôle visuel.

CSP bloquante publiée sur TEST : commit `d4912190b1250c99f1d740426195c936575c325b`, déploiement Vercel `dpl_6ytFo7wVayHBgupuAnYuEXJXYZKF` `READY`. L'alias TEST et sa feuille de styles répondent `200`. Les réponses exposent bien `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` et `Permissions-Policy`, sans conserver l'ancien en-tête Report-Only. Une nouvelle exécution locale de `npm run verify` est entièrement verte et le scan du bundle ne trouve ni secret serveur, ni JWT `service_role`, ni source map publiée.

Le journal Vercel signale parallèlement des erreurs TypeScript préexistantes dans `api/admin/users/*`. Elles ne bloquent pas le build Vercel et ne sont pas causées par les en-têtes, mais confirment la dette déjà inscrite au lot 4.4 : le dossier `api` est encore exclu du typecheck principal. Elles seront corrigées dans ce lot dédié afin de ne pas mélanger sécurité navigateur et refactoring backend. Le contrôle visuel de la connexion et des ressources chargées avec la CSP bloquante reste nécessaire avant promotion.

Validation utilisateur reçue le 18 juillet 2026 : connexion, accueil, paramètres et trame de commande s'affichent normalement sous CSP bloquante, sans écran blanc ni anomalie visuelle. Aucun import, enregistrement ou changement de donnée n'a été nécessaire. La promotion de l'étape 1.3c sur `main` est autorisée.

Promotion production : `main` avancée sans divergence sur le commit `2e74757a92f0277cb52b7aa3606d6f44b87c0eca`. Déploiement Vercel `dpl_39pBzznk6au9NBahvS4MJ6hNFuc7` confirmé `READY`. L'accueil et sa feuille de styles répondent `200` sur l'alias public, avec CSP bloquante et les quatre autres en-têtes attendus. Le lot 1 est terminé en production et la progression fixe passe à 20 %.

## Étape 2.1a terminée en production

### Lot 2 — Étape 2.1a : inventaire du schéma et des scripts SQL

- [x] identifier sans ambiguïté les projets Supabase production et TEST ;
- [x] inventorier en lecture seule les tables, colonnes, contraintes, index et triggers ;
- [x] comparer les politiques RLS, privilèges et publications Realtime ;
- [x] relever l'historique et le SQL des migrations distantes ;
- [x] inventorier les scripts SQL du dépôt et leurs contradictions ;
- [x] identifier les tables réellement consommées par Hippo Commandes ;
- [x] isoler les objets historiques et ceux appartenant à l'autre application ;
- [x] relever les advisors sécurité et performance sans appliquer de remédiation ;
- [x] documenter la source de vérité proposée et l'absence de mutation.

Résultat du 19 juillet 2026 : les quatre tables métier ont un socle RLS et Realtime cohérent, mais TEST et production divergent sur `profiles`, plusieurs triggers, index et objets historiques. Les migrations distantes `order_line_states` ne sont pas versionnées dans le dépôt. Le détail complet se trouve dans `docs/INVENTAIRE_SCHEMA_SUPABASE_2026.md`.

Aucune donnée, table, politique, fonction, publication ou configuration Auth n'a été modifiée. Après vérification et publication documentaire sur TEST, la prochaine étape sera 2.1b : définir la baseline cible et les migrations de convergence, toujours sans les exécuter sur production.

Publication TEST : commit `d4c55fd402eb9fe86670043836181ff712ccf791`, déploiement Vercel `dpl_DcCSXg92cbb3hbNvbNLGbw8Dq29s` `READY`, accueil `200`. `npm run verify` est entièrement vert. Cette publication est exclusivement documentaire et n'appelle aucune API de mutation Supabase.

Validation utilisateur reçue le 19 juillet 2026. La promotion documentaire de l'inventaire sur `main` est autorisée. Cette validation ne donne l'autorisation d'exécuter aucune migration ni de modifier les données TEST ou production.

Promotion production : `main` avancée sans divergence sur le commit `4a3736d887d58c33bf0898fdc21cb04f044045e8`. Déploiement Vercel `dpl_CRK9RqPfCAgYj8iqE2pY8qDLKkPq` confirmé `READY`, alias public en `200` avec les en-têtes de sécurité attendus. L'étape 2.1a est terminée en production sans aucune mutation Supabase ; la progression globale reste à 20 % tant que le lot 2 n'est pas entièrement terminé.

## Étape 2.1b terminée en production

### Lot 2 — Étape 2.1b : définir la baseline cible et les migrations de convergence

- [x] fixer le schéma cible de chaque table réellement utilisée par Hippo Commandes ;
- [x] trancher explicitement les divergences `profiles`, triggers, contraintes et index ;
- [x] récupérer les migrations distantes manquantes dans un historique versionné ;
- [x] préparer des migrations ordonnées avec préconditions et retour arrière ;
- [x] archiver les scripts SQL contradictoires sans supprimer les preuves historiques ;
- [x] vérifier statiquement la reproductibilité et l'absence de droits larges à `anon` ;
- [x] documenter le plan d'essai sur Supabase TEST avant toute exécution.

Cette étape prépare la source de vérité dans le dépôt. Elle n'autorise encore aucune exécution sur Supabase production et ne doit toucher ni aux objets `suivi_gestion_*` de TEST, ni aux tables historiques exclues par l'inventaire.

La baseline et la convergence sont désormais sous `supabase/migrations/`, avec un rollback par migration. Les trois versions `order_line_states` retrouvées dans les historiques TEST et production sont conservées dans `supabase/legacy/remote_history/` et la reprise historique des blobs est interdite au rejeu automatique. Les anciens scripts manuels restent consultables sous `supabase/legacy/` et le diagnostic en lecture seule sous `supabase/diagnostics/`.

Décisions structurantes : `profiles.role` devient un texte contraint avec défaut `commande`, `email` devient obligatoire et unique, `must_change_password` est intégré, les fonctions privilégiées passent dans le schéma non exposé `private`, les index redondants sont retirés et les privilèges communs minimaux sont reproduits. Les objets legacy de production sont conservés : le contrôle complémentaire a trouvé 3 lignes `sites`, 2 lignes `user_sites` et 2 profils utilisant encore `default_site_id`.

Vérifications locales : contrôles statiques des migrations et du contrat de sécurité verts ; les deux migrations et leurs deux rollbacks sont acceptés par le parseur natif PostgreSQL 17. `npm run verify` est entièrement vert, y compris typecheck, tests métier, build et scan des secrets. Aucun SQL n'a été exécuté sur Supabase TEST ou production. `supabase db reset` reste à exécuter sur une machine disposant de Docker avant toute application distante.

Publication TEST : commit `8e99934b287f9600327a218cc7d1b6853be138a9`, déploiement Vercel `dpl_FdKQyfpRfg1u4AS3dPCjWypRL3hm` `READY`, alias TEST en `200` avec les en-têtes de sécurité attendus. Cette publication ne déclenche pas les fichiers de migration et n'a modifié aucune base. `main` reste au commit `db1b1032312b7711cb5a0055c4660b0763631e85`.

Validation utilisateur reçue le 19 juillet 2026. La promotion de la baseline, des archives et des contrôles sur `main` est autorisée. Cette validation n'autorise l'exécution d'aucune migration ni aucune mutation de Supabase TEST ou production.

Promotion production : `main` avancée sans divergence sur le commit `ffe8c8f6405441c78fa8089ebc385bf8cf99e66a`. Déploiement Vercel `dpl_9KtgggN2tADxBTiJZTHyPEtBKQK8` confirmé `READY`, alias public en `200` avec les en-têtes de sécurité attendus. La publication des fichiers n'a exécuté aucun SQL et les deux bases Supabase restent inchangées. L'étape 2.1b est terminée en production ; la progression globale reste à 20 % jusqu'à la clôture complète du lot 2.

## Étape actuellement ouverte

### Correctif de fiabilité hors pourcentage — sauvegarde Vente ratio

À la suite d'un échec de sauvegarde observé le 21 juillet 2026, la page
`Calcul vente ratio` migre en priorité vers une persistance granulaire dans la
table `app_state` existante. Le catalogue historique reste un filet de lecture ;
les prochaines écritures ciblent une clé par produit et une clé d'ordre. Cette
interruption est autorisée par le risque de perte ou d'écrasement de données et
ne modifie ni les formules métier, ni le schéma Supabase, ni le pourcentage de
la feuille de route. Publication et validation sur TEST requises avant `main`.

### Lot 2 — Étape 2.1c : valider l'exécution de la baseline avant Supabase TEST

- [x] rejouer les migrations sur une base PostgreSQL 17.5 jetable en mémoire, Docker étant indisponible ;
- [x] confirmer le même rejeu avec `supabase db reset --local --no-seed` sur la stack Docker officielle ;
- [x] contrôler les schémas, contraintes, RLS, privilèges, triggers et publications Realtime obtenus ;
- [x] exécuter les rollbacks sur cette base jetable, vérifier l'absence de résidu, puis reconstruire la baseline ;
- [x] comparer les historiques TEST/production et déterminer la liste exacte du dry-run TEST ;
- [ ] confirmer cette liste avec `supabase db push --dry-run` depuis une CLI liée disposant de ses secrets locaux ;
- [x] capturer avant exécution les définitions, empreintes et volumes des objets Hippo Commandes et `suivi_gestion_*` ;
- [ ] obtenir une autorisation utilisateur explicite avant toute application réelle sur Supabase TEST.

La promotion des fichiers sur `main` ne déclenche aucun SQL. La production reste interdite à cette étape ; seule une validation sur environnement local jetable puis un dry-run TEST sont autorisés sans nouvelle décision utilisateur.

Palier technique du 19 juillet 2026 : le rejeu PostgreSQL 17.5 est vert et a permis de corriger un helper public résiduel après rollback. Le préflight TEST est intégralement vert sur les données de convergence. L'historique réel diffère : TEST contient `20260713091142`, production contient `20260713104058` et `20260713104108`. Trois ponts actifs sans DDL réconcilient désormais ces timestamps avant la baseline. Le rapport et les empreintes avant migration sont consignés dans `docs/archives/VALIDATION_BASELINE_SUPABASE_TEST_2026.md`. Aucune base n'a été modifiée.

Publication TEST : commit `ef299b5f2591eca37c98721eeb38605e7231c70f`, déploiement Vercel `dpl_tJ5839YnNmrp86LrzyGDwBc2CAQc` confirmé `READY`, alias TEST en `200` avec les en-têtes de sécurité attendus. `npm run verify`, le parseur PostgreSQL 17 et le rejeu PostgreSQL 17.5 sont verts. Cette publication ne déclenche aucun SQL et attend la validation utilisateur avant toute promotion sur `main`.

Validation utilisateur reçue le 19 juillet 2026 pour la promotion de ce palier technique sur `main`. Cette validation couvre uniquement les fichiers, contrôles et rapports ; elle n'autorise ni l'application des migrations ni aucune mutation de Supabase TEST ou production.

Promotion production du dépôt : `main` avancée sans divergence sur le commit `b824e7ae5e01cbf8ebd588999316d320ed841715`. Déploiement Vercel `dpl_26MtWSUN9yeSJRzYG6CXUj9Zprkm` confirmé `READY`, alias public en `200` avec les en-têtes de sécurité attendus. Aucun SQL n'a été exécuté et les bases restent inchangées. Après la confirmation Docker sur TEST, l'étape 2.1c reste ouverte uniquement pour le `supabase db push --dry-run` lié ; la progression globale reste à 20 % jusqu'à la clôture du lot 2.

Confirmation Docker officielle du 19 juillet 2026 : le workflow GitHub Actions `Verify` exécute désormais un job séparé avec Supabase CLI `2.109.1` et la stack Docker officielle. Le run `29686711920`, job `88192126433`, a appliqué avec succès les cinq migrations, recréé la base locale via `supabase db reset --local --no-seed`, confirmé les cinq versions avec `supabase migration list --local` et validé le contrat statique. Le job applicatif complet est également vert. Aucun secret, accès distant ou changement de donnée n'a été utilisé. Seule la confirmation CLI liée `supabase db push --dry-run` reste ouverte.

Validation utilisateur et promotion production du 19 juillet 2026 : `main` a été avancée sans divergence sur `d8bc739c853070a8fd4d9dea72b249b594e704e2`. Les déploiements Vercel TEST et production sont `READY`. Le run GitHub Actions production `29687057950` confirme de nouveau la suite applicative complète et le rejeu Docker. Cette promotion ne déclenche aucune migration distante ; le `supabase db push --dry-run` sur Supabase TEST demeure la seule confirmation ouverte.

## Chantier fonctionnel — Lot 1 : import de la trame déterministe (hors pourcentage)

Remplace l'ancien flux de lecture positionnelle (supprimé au lot 2) par une lecture déterministe, sans IA, sans API externe et sans nouvelle dépendance. Ce chantier ne modifie ni les lots de la feuille de route ni la progression globale (20 %). Une première version par lecture vision (API OpenAI) a été abandonnée avant toute validation : ses fichiers (`api/order-template-extract.ts`, client, rendu JPEG, tests, configuration `maxDuration`, variable `OPENAI_TEMPLATE_MODEL`) ont été retirés.

- [x] `src/utils/pdfTableLayout.ts` : orientation dominante du texte, traits fins de la liste d'opérateurs pdf.js (transformations courantes appliquées, format de tracé actuel et historique), grille, colonnes par espaces, tableau (une bande = un produit avec grille, produit ancré sur le Code sans grille) ;
- [x] `src/utils/orderTemplateColumnRoles.ts` : rôles article / unité de stockage / conditionnement / code / ignorer, synonymes sans accent ni casse, confiance `sure` ou `unsure`, en-têtes répétés ignorés, mémorisation `orderTemplateColumnMapping:{supplierId}` en localStorage protégé par try/catch ;
- [x] `src/utils/orderTemplateRowExtraction.ts` : valeurs recopiées (espaces compactés), aucune correction d'unité, signalement des cellules vides et des unités absentes d'une liste de référence simple ;
- [x] `src/utils/orderTemplatePdfSource.ts` : texte natif, ou OCR Tesseract pour les PDF de moins de 20 caractères de texte natif, avec la grille lue dans le PDF et ramenée dans l'image de l'OCR ;
- [x] `OrderTemplatePage` : aperçu de cinq lignes et liste déroulante par colonne, import direct si tout est sûr (résumé modifiable), confirmation obligatoire sinon et pour tout PDF scanné, lignes à contrôler surlignées ;
- [x] test `test-pdf-table-layout` ajouté à `npm run verify` (grille, pivot à 90°, sans grille, en-tête répété, synonymes, « ka » conservé et signalé, deux candidats = incertain) ;
- [x] `npm run verify` vert ;
- [ ] validation de Nicolas sur au moins trois PDF réels de fournisseurs différents (dont l'Adoria pivoté) ;
- [ ] fixtures anonymisées issues de PDF réels, si Nicolas les autorise ;
- [ ] promotion sur `main`, uniquement après cette validation.

Constat du 3 novembre 2026 : les cinq PDF Adoria fournis n'ont aucun texte natif (le texte est converti en tracés vectoriels) ; ils passent donc tous par la voie OCR, avec la grille vectorielle du PDF. Lecture locale de ces cinq PDF : toutes les lignes sont restituées (80, 29, 10, 56 et 33 produits), les unités mal lues par l'OCR (« Ke », « aul ») sont signalées et non corrigées.

Le lot 2 (suppression de l'ancien parseur positionnel) est décrit plus bas ; `tesseract.js` reste nécessaire à la voie des PDF sans texte natif.

## Chantier fonctionnel — Lot 1bis : grille d'image et OCR cellule par cellule (hors pourcentage)

Nouvelle voie pour les PDF sans texte natif (moins de 20 caractères), qui remplace la lecture de page entière puis le placement des mots par position (tableau lu transposé, unités illisibles). Gratuite, sans IA, sans appel externe, sans nouvelle dépendance ni migration. La voie du texte natif n'est pas touchée. Ne modifie ni la feuille de route ni la progression globale (20 %).

- [x] `src/utils/rasterTable.ts` : traits du quadrillage détectés sur l'image remise à l'endroit, colonnes du corps, lignes, en-tête, cellules ;
- [x] `src/utils/cellReading.ts` : réparation limitée aux mesures (« 700 mi » en « 700 ml »), vote entre lectures, symboles illisibles, raisons de doute ;
- [x] `src/utils/cellOcr.ts` : recadrage avec 20 px de blanc, lectures A (échelle 1) et B (échelle 2), puis C (échelle 3) et D (échelle 1,5, colonne de texte) en cas de désaccord ;
- [x] `src/utils/orderTemplateRasterScan.ts` : session de lecture (rotation réutilisée de la page 1, en-tête, cellules, workers Tesseract via `createScheduler`, au plus min(4, cœurs - 1)) ; la page 1 est lue avant la confirmation des colonnes, les autres pages après ;
- [x] `OrderTemplatePage` : progression « page n/N, cellule k/M », raison du signalement sous l'article, rapport « N lignes lues, M à contrôler », session et document libérés, repli sur la lecture visuelle par colonnes quand aucun quadrillage n'est détecté ;
- [x] tests `test-raster-table`, `test-cell-reading` et `test-cell-ocr` ajoutés à `npm run verify` ;
- [x] `npm run verify` vert ;
- [x] recette de Nicolas sur TEST avec les cinq PDF Adoria : 56 (Domafrais surgelé), 10 (Socopa), 80 (Épisaveurs), 29 (Terre Azur) et 33 (Domafrais viande/BOF) lignes attendues, environ 2 % à contrôler, aucune ligne transposée ; validation reçue après le correctif d'association des colonnes (commit TEST `2648c88`) ;
- [x] promotion sur `main` autorisée après cette recette.

Mesures locales du 3 novembre 2026 sur les cinq PDF (26 pages), lecture rejouée avec Tesseract sous Node : structure détectée en 80 à 360 ms par page, nombre de lignes exact sur chaque PDF (80, 29, 10, 56, 33), 3 lignes à contrôler sur 208 (1,4 %), 2 cellules à lectures divergentes sur 832. Durée de lecture de 1 s (Socopa) à 18 s (Épisaveurs) avec trois workers ; non mesurée dans le navigateur. Le délai de cette voie est de 8 minutes (`pdfScanOcr`).

Correctif de l'association des colonnes entre pages (recette partielle sur TEST : lignes sans article ni unité de stockage sur Domafrais viande/BOF) : Adoria ajuste la largeur des colonnes à chaque page imprimée, les traits Article et Unité de stock se déplacent jusqu'à 44 px d'une page d'en-tête à l'autre, et l'ancienne tolérance de 8 px laissait ces colonnes sans équivalent, donc jamais lues. `src/utils/columnMapping.ts` associe désormais par rang quand le nombre de colonnes est identique, sinon par recouvrement d'au moins la moitié de la plus petite colonne. Une page dont une colonne à rôle n'a pas d'équivalent est listée dans le rapport (« Page n : colonnes non reconnues, lignes à vérifier ») et compte comme à contrôler. Rejeu local du cas : avec l'ancienne tolérance, pages 3 et 4 non reconnues et 16 lignes sur 33 à contrôler ; avec le nouveau calcul, 33 lignes dont 0 à contrôler. Test `test-column-mapping` ajouté à `npm run verify`.

## Chantier technique — Lot 2 : suppression de l'ancien parseur positionnel (hors pourcentage)

Étape purement technique, sans changement visible attendu.

- [x] suppression de `src/utils/orderTemplateParser.ts` (1151 lignes, importé par aucun fichier de `src/`) et de `scripts/test-order-template-parser.mjs`, avec le script et l'entrée de `npm run verify` ;
- [x] `tesseract.js` conservé : il sert à `orderTemplateRasterScan.ts` et à `orderTemplatePdfSource.ts` ; aucune dépendance modifiée ;
- [x] garde-fous contre la réintroduction de l'ancienne logique conservés dans `test-pdf-table-layout` et `test-cell-ocr` ;
- [x] documentation des trames réduite à une note de remplacement ;
- [x] `npm run verify` vert ;
- [x] publication TEST : commit `dd4b4fc`, déploiement Vercel `dpl_3RRaSBjDTEQKAgpBkRwECf6KYgz6` (statut `READY` confirmé) ;
- [x] non-régression manuelle de Nicolas sur TEST : `Domafrais_viande_et_bof` = 33 lignes, peu de lignes à contrôler ; validation reçue ;
- [x] promotion sur `main` autorisée après ce feu vert.

## Backlog hors pourcentage

- Examiner séparément des exports sans usage externe repérés lors du lot 2, sans les supprimer ni les refactorer d'ici là : `detectColumnsByWhitespace`, `toUprightFrame` et `getDominantTextAngle` dans `pdfTableLayout.ts` ; `findHeaderRowIndex`, `getHeaderTexts` et `getColumnMappingStorageKey` dans `orderTemplateColumnRoles.ts` ; `findRulings` dans `rasterTable.ts`.

- Étendre progressivement la sauvegarde granulaire à l'ensemble des autres
  données métier encore persistées par blocs complets. Chaque page devra être
  traitée séparément sur TEST, avec compatibilité de lecture des anciennes
  données, sauvegarde par ligne ou entité, gestion dédiée de l'ordre si
  nécessaire et contrôle des écritures concurrentes avant promotion sur
  `main`. Priorité à définir selon les volumes et les incidents observés ; ne
  pas regrouper toute l'application dans une migration unique.

Toute autre idée future non critique est ajoutée ici sans modifier les lots ni
l'avancement.

## Chantier fonctionnel — Recherche dans les manuels opératoires (hors pourcentage)

Indexation générique des manuels PDF (pages, fiches, rubriques) et recherche sur l'accueil. Ne modifie ni la feuille de route ni la progression globale (20 %). Nouvelle fonction avec migrations Supabase, appliquées sur TEST uniquement.

- [x] migrations `20261114120000` (bucket privé, helpers de droits) et `20261114130000` (tables, réglages par site, RPC de remplacement, de réindexation et de recherche), avec retours arrière, appliquées sur Supabase TEST ;
- [x] `src/utils/manualIndexer.ts` (module pur) et `manualPdfReader.ts`, test `test-manual-indexer` intégré à `npm run verify` ;
- [x] Paramètres > Manuels opératoires (dépôt avec aperçu, réindexation, réglages, synonymes) et barre de recherche de l'accueil ;
- [x] `npm run verify` vert ;
- [x] zéro paramétrage : constantes dans `manualConstants.ts`, détection automatique, recherche tolérante, migration `20261116100000` (suppression des tables de réglages et synonymes) appliquée sur TEST, format de fiche version 3 ;
- [x] allergènes : dépôt du tableau par site avec aperçu et refus en cas de doute, recherche par plat depuis l'accueil, migration `20261117100000` appliquée sur TEST, test `test-allergen-reader` intégré à `npm run verify` ;
- [x] validation de Nicolas sur TEST : dépôt du PDF d'allergènes et contrôle de l'aperçu ; réindexation des trois manuels puis contrôle de la recherche ; dépôt des manuels Chaud, Froid et Sous-fiches, contrôle de l'aperçu et de la recherche ;
- [x] promotion sur `main` après validation de Nicolas sur TEST ;
- [x] structure SQL appliquée sur la production (projet npringy-design) : tables, fonctions et bucket des manuels et des allergènes, état final équivalent aux migrations 20261114120000 à 20261119100000, aucune donnée existante touchée ; reste à déposer les PDF en production (manuels Chaud, Froid, Sous-fiches puis allergènes).

## Chantier fonctionnel — Rapprochement automatique de Calcul vente ratio (hors pourcentage)

Alias de noms d'import, rapprochement à l'import et encart de revue. Ne modifie ni la feuille de route ni la progression globale (20 %). Aucune migration Supabase.

- [x] module de nettoyage et d'alias `ratioImportNames.ts`, module de rapprochement `ratioImportMatching.ts`, lecture par alias dans `getImportedValueForProduct` (recherche approchée coupée côté ratio) ;
- [x] déclencheurs : import inventaire, création depuis une trame, premier affichage du mois de travail (marqueur `ratioImportLinks` par produit et par mois) ;
- [x] encart de revue, alias ajoutés par le popover, liste des alias avec retrait, diviseur automatique ;
- [x] test `test-ratio-import-mapping` mis à jour, documentation `docs/RAPPROCHEMENT_AUTOMATIQUE_VENTE_RATIO.md` ;
- [x] `npm run verify` vert ; commit TEST `7b53c78`, déploiement Vercel `gestion-commande-test` `dpl_HYyPi6N8JgHHRjHyCM69MnxU2CEh` `READY` (le déploiement du projet `gestion-commandes-doquet` est annulé, comme pour les commits précédents de la branche) ;
- [ ] validation de Nicolas sur TEST avant promotion sur `main`.

## Chantier nettoyage de Cockpit (hors pourcentage)

Nettoyage du code, des données et de la documentation. Ne modifie ni la feuille de route ni la progression globale (20 %). Aucune migration Supabase, aucune écriture en base.

- [x] Étape 0 : état des lieux en lecture seule (code, bases TEST et PROD, défauts, documentation) ;
- [x] Lot 1 : documentation (index `docs/README.md`, 28 documents historiques déplacés dans `docs/archives/`, pages `ARCHITECTURE`, `REGLES_RATIO`, `PROCEDURE_TEST_PUIS_PROD`, `SAUVEGARDE`, README principal) ;
- [x] Lot 2 : fins de ligne (`.gitattributes`, LF pour le texte, binaires exclus ; l'index était déjà en LF, 245 fichiers de la copie de travail normalisés) ;
- [x] Lot 3 : code mort, catégorie A seulement, en commits thématiques (`npm run verify` vert avant chacun) : 3 fichiers jamais importés (`InactivityTimeout.tsx`, `CostSettingsModal.tsx`, une image), composants et données de démonstration inutilisés du coût matière, 8 constantes ou fonctions exportées jamais utilisées, 4 fonctions orphelines de Calcul production, imports et variables locales jamais lus, le style `animate-marquee` ;
- [ ] Lot 3, catégorie B (doute) : à décider par Nicolas, rien n'est supprimé (liste ci-dessous) ;
- [x] Lot 4 : défauts relevés aux tests, corrigés (perte de saisie du stock, taux de prise, texte, « A boîte », stock vidé, C1, C2, minuteur de connexion). C3 (fourchettes de poids) : diagnostic rendu, en attente de décision ;
- [ ] Lots suivants : doublons de logique et seuil 0,45, découpage des gros fichiers, migrations, nettoyage des données TEST puis PROD (après export manuel et validation explicite).

### Lot 3 : éléments en catégorie B (non supprimés)

- `spreadsheetExportSecurity.ts`, son test et sa commande npm : utilisés seulement par le test. Garde-fou préventif voulu (voir `docs/SECURITE_IMPORTS_UTILISATEURS.md`). Recommandation : garder.
- `createUndoEntry`, `restoreProductFromUndo` (`ratioReviewGestures.ts`) : utilisés seulement par `test-ratio-gestures` ; la page utilise les versions « lot ». À traiter au lot 4 : faire tester les fonctions réellement utilisées avant de retirer les anciennes. `clearRatioLink` (`ratioImportMatching.ts`) et `loadKeysFromSupabase` : utilisés seulement par un test ou un script de contrôle.
- ~~`upsertOrderLineStateDebounced` et `flushAllPendingSaves`~~ : retirés au lot 4 (doublons de la file de sauvegarde fiable, jamais appelés).
- `ROLE_RANK`, `isAdminRole` (`api/_lib/permissions.ts`), `ROLE_LEVEL` (`src/lib/permissions.ts`), `hasPasswordSetupFlow` (`passwordSetupFlow.ts`) : jamais utilisés, mais code de droits et de connexion. Recommandation : retirer lors d'une revue des rôles.
- ~~Taux de prise : `toggleFreezeSelectedMonth` et `importMessage`~~ : traités au lot 4 (doublon du bandeau « Figer les mois » retiré ; message désormais affiché).
- Calcul production : un bloc de barre latérale `hidden` (jamais visible) et la lecture de `prepValidatedMonths` (ancien « Figer les mois ») restent en attente de la décision sur cet ancien système.
- Lecture d'anciens formats, à garder : bloc `products`, `validatedMonths`, `ratioValidatedMonthsBySupplier`, `ratioProductUnfrozenMonths`, `takeRateFrozenMonths`, `ratioSnapshots`, figé hérité (`test-ratio-legacy-frozen`).
- IA : plus aucun code IA dans `src/`, `api/` ni `package.json` (seuls l'historique, la documentation et la fonction Supabase `suggest-ratio-links` côté Supabase, non touchée). `VITE_AI_TEST_USER_ID` n'est pas dans le dépôt.
- Dépendances : 13 sur 13 utilisées, aucune à retirer.
- `metadata.json` (racine) : référencé nulle part, probable reste d'un outil de génération. Recommandation : supprimer après confirmation.
- Environ 90 exports utilisés seulement dans leur propre fichier (surtout des types et constantes) : pas du code mort, non modifiés.
- La variable `VITE_APP_ENV_LABEL` n'est plus lue par aucun code (sa seule lecture, `APP_ENV_LABEL`, était inutilisée et a été supprimée) : elle peut rester dans Vercel sans effet.

## Chantier nettoyage de Cockpit : lot 4 (hors pourcentage)

Un commit par sujet, `npm run verify` vert avant chacun, aucune migration, aucune écriture en base.

- **Perte de saisie, commande fournisseur** (186cbdc) : les cases Col. et Pcs. du stock n'écrivaient qu'à la sortie de la case. Le brouillon est maintenant écrit 600 ms après la frappe, au masquage ou à la fermeture de la page (avec vidage immédiat de la file fiable, conservée en local en cas de coupure réseau) et au changement de case. Les autres cases de la ligne écrivaient déjà à chaque frappe. Une synchronisation reçue ne remplace pas la case en cours de frappe (le brouillon prime à l'affichage). Test `test-stock-draft`.
- **Taux de prise** (21c5be6) : confirmation avant « Supprimer import marge », message « Base marge supprimée. » affiché, `toggleFreezeSelectedMonth` retiré (doublon du bandeau, une assertion de `test-take-rate-snapshots` qui ne couvrait que lui est retirée). Test `test-take-rate-margin-delete`.
- **Texte** (a329130) : « ParamÃ¨tres » corrigé (Statistiques), seul texte mal encodé de `src`, `api` et `dashboard_cm` ; contrôle `test-text-encoding` ajouté.
- **« A boîte »** (8bbc1e7) : le préfixe « a » seul est ignoré dans la comparaison des unités. Test `test-unit-name`.

- **Retouches après contrôle TEST** (b455ac7, 3df7302) : messages de la zone de paramétrage du taux de prise lisibles (fond clair, erreurs d'import en rouge clair, accents des libellés). Effacer la case stock : déjà 0 avant 186cbdc (l'autre case affichait un 0 non tapé) ; un 0 non tapé de l'autre case compte maintenant comme vide, un 0 tapé reste 0. Le calcul de commande n'est pas modifié. Correction du compte rendu initial : seul le mode « stock cible » traite un stock vide comme « rien à calculer » ; en mode « marge de sécurité » (mode par défaut), un stock vide vaut 0 et une commande est proposée (constat TEST : beurre, besoin 8, marge 30 %, À CMD. 11). Vider ou mettre 0 donne donc le même résultat en marge de sécurité, et diffère seulement en stock cible.
- **C1** (a1246f5) : « Les garder et les remettre dans la trame » replace chaque ligne après son prédécesseur du catalogue (tête de trame sans prédécesseur). Test `test-template-restore-order`.
- **C2** (6d5a341) : les lignes relues à l'ouverture ou au changement d'onglet sont déclarées en lecture seule (`appStateWriteGuard`) ; sauvegarde automatique, démontage et changement d'onglet n'écrivent qu'après un vrai changement ou une action (vider, supprimer, remettre). Reste écrite à l'ouverture : la migration unique de l'ancienne trame unique (aucune trame par fournisseur). Test `test-template-open-no-write`.
- **Minuteur de connexion** (5daef3b) : annulé dès que session et profil sont chargés, actif si le chargement bloque. Test `test-auth-release-timer`.

### C3 : diagnostic des fourchettes de poids (aucune modification)

- **Produits concernés** (lecture seule des bases) : « Magret de canard cru (env. 250/350g) pièce 275 g » (Thillois TEST et PROD, Saint-Thibault TEST) ; « Saumon pavé 150/170g carton 5 Kg » ; « Fish & chips kids env 40g carton 7.5 Kg » ; « Cube de colin 25/30g colis 5 Kg » ; « Crevettes dynamites 20g env. sachet 500 G » ; « Tortilla blé 30cm/91g env. » ; « Concombre droit 400/500g » (diviseur 0,5 saisi à la main en PROD).
- **Lecture actuelle** (`readWeightsInKg`) : seul un nombre collé à son unité est lu. Pour le magret : « 250/350g » donne 350 g (le 250 est ignoré), « 275 g » donne 275 g. Deux valeurs différentes : aucun diviseur n'est proposé, le produit reste « À vérifier » et le diviseur est saisi à la main. Pour « Saumon 150/170g carton 5 Kg » : 170 g et 5 kg, même résultat.
- **Effet sur les calculs** : aucune valeur fausse n'est écrite automatiquement ; tant que le diviseur est vide, la conversion pièce vers kg n'est pas appliquée et la ligne attend la confirmation. Le risque porte sur les noms où une seule valeur serait lue par hasard (ex. « Concombre 400/500g » lirait 0,5 kg, la borne haute).
- **Options** (aucune appliquée) : 1) statu quo, saisie manuelle ; 2) retenir le poids annoncé après « pièce » (275 g) quand il existe ; 3) lire la fourchette en entier et proposer son milieu (300 g) sans l'appliquer ; 4) afficher les valeurs lues (250, 350, 275 g) et laisser choisir. Aucune de ces règles n'est une règle métier validée : à décider.

### Diagnostics du lot 4 (aucune modification)

- **Tailwind chargé depuis un site externe** : `index.html` charge `cdn.tailwindcss.com` en script bloquant. Si ce site ne répond pas, la page attend puis s'affiche sans aucune mise en forme (l'appli reste fonctionnelle mais illisible). L'éditeur ne le prévoit pas pour la production et il impose `unsafe-eval` dans la politique de sécurité. Recommandation : compiler Tailwind à la construction, lot dédié plus tard (dépendance + risque visuel).

### Lot 4, dernières retouches

- **C3, option 2** (bf28392) : une fourchette de poids (« 250/350g ») n'est jamais lue comme une seule borne ; seul le poids annoncé après « pièce » est retenu, sinon aucun poids n'est proposé. Règle générique. Un diviseur déjà saisi n'est jamais modifié (`resolveDivisor` le conserve avant toute lecture). Avant / après sur les produits des bases (lecture seule) : magret « env. 250/350g pièce 275 g » (Thillois et Saint-Thibault TEST, Thillois PROD) : rien devient 0,275 kg (proposé seulement quand l'import est en pièces et le produit au kg) ; concombre « 400/500g » (Montevrain PROD) : 0,5 devient rien, son diviseur 0,5 saisi à la main est conservé ; saumon 150/170g, cube de colin 25/30g, fish & chips 40g, crevettes, crème brûlée, tortilla 30cm/91g : inchangés. Test `test-weight-range`.
- **Trame, produit absent à l'enregistrement** (85bb6df) : « Garder et remettre dans la trame » (par défaut, à la place d'origine) ou « Supprimer définitivement » (clic explicite) pour chaque produit absent. Test `test-template-keep-removed`.
- **Trame, `sourceCode`** : en attente de décision (voir ci-dessous), rien de codé.
- **Colonne « À Cmd. » à 1024 px** : diagnostic ci-dessous, rien de codé.

### `sourceCode` : décision, rien ajouté

Vérification des usages : `sourceCode` est écrit à l'import du PDF de la trame (code lu dans la colonne code) et conservé dans la ligne de trame, mais **aucun code ne le lit** : ni le réimport, ni le rapprochement (par identifiant, nom normalisé, puis alias), ni l'affichage, ni un export. Il ne sert donc à reconnaître aucun produit. Décision : aucun champ ajouté au produit ; sa perte au retrait d'une ligne est sans effet sur le fonctionnement. Il reste un indice disponible si un usage futur l'exige (il ne devrait jamais relier seul deux produits aux noms différents).

### Colonne « À Cmd. » : corrigée

Collée à droite, à côté de « Qté réelle » (largeur fixe de 88 px pour cette dernière). Vérifié dans le navigateur à 1024, 1280 et 1440 px (défilement forcé à 1400 px : « À Cmd. » reste visible, les colonnes du milieu défilent, les cellules du corps sont alignées avec les en-têtes) ; affichage téléphone inchangé (lignes réservées au téléphone, 5 colonnes égales) ; aucun calcul modifié (commit 880d7f6, test `test-order-cmd-column`). Le diagnostic initial est conservé ci-dessous.

### Colonne « À Cmd. » cachée à 1024 px : diagnostic

Le tableau a une largeur minimale de 840 à 920 px dans un conteneur à défilement horizontal, avec une colonne produit collée à gauche et « Qté réelle » collée à droite ; « À Cmd. » est entre les deux, donc masquée tant qu'on ne défile pas. Solution simple proposée : coller aussi « À Cmd. » à droite, à côté de « Qté réelle » (un décalage de 80 px), sans toucher au reste de la mise en page. Alternatives : réduire les marges de la page entre 1024 et 1280 px, ou resserrer les colonnes secondaires.

## Préparation de la promotion de la branche de test vers main (promu sur `main` avec a280bdb)

### Ce qui sépare main de la branche

- `main` est à `237d977` (« promotion du lot fiabilité de la sauvegarde ») ; c'est un ancêtre de la branche : avance rapide possible. La branche a 30 commits d'avance, 0 de retard.
- 86 fichiers : code 32 fichiers (+347 / −714), le reste en documentation, scripts de test, `.gitattributes`, `.gitignore`, `package.json` (scripts de test uniquement).
- **Migrations Supabase : aucune. Données : aucune écriture ni script. Dépendances : aucune. `api/`, `vercel.json`, fonctions Supabase : inchangés.**
- **Visible pour les utilisateurs** : saisie du stock en colisage enregistrée pendant la frappe ; effacer la case stock la remet à vide ; colonne « À Cmd. » toujours visible sur écran moyen ; taux de prise (confirmation avant « Supprimer import marge », messages lisibles, accents) ; trame (ligne remise à sa place, ouvrir une trame n'écrit plus, choix « garder et remettre dans la trame » ou « supprimer définitivement » à l'enregistrement) ; diviseur proposé pour un libellé en fourchette de poids (275 g annoncé après « pièce ») ; « A boîte » reconnu comme « boîte » ; « Paramètres » corrigé ; plus de message « Déblocage forcé » à chaque chargement.
- **Invisible** : 570 lignes de code mort supprimées, fins de ligne, documentation, tests.
- **Risques** : 1) enregistrement différé du stock (600 ms puis file fiable) ; 2) une trame jamais enregistrée n'est plus créée au premier affichage (reconstruite depuis les produits) ; 3) les diviseurs proposés ne changent que pour les nouveaux rapprochements, aucun diviseur saisi n'est modifié ; 4) lot de nettoyage large : retour arrière Vercel disponible en quelques secondes.

### Marche à suivre : export CSV de la production (à faire avant de promouvoir)

1. Ouvre le tableau de bord Supabase et choisis le projet de **production** (celui dont l'identifiant commence par `hzjstr`), pas celui de test (`alkzxz`). Le nom du projet est affiché en haut à gauche : vérifie-le deux fois.
2. Dans le menu de gauche, clique sur « Table Editor », puis sur la table `app_state`.
3. Clique sur le menu « Export » (ou les trois points) de la table et choisis « Export to CSV ». Le fichier se télécharge.
4. Fais la même chose pour la table `order_line_states`.
5. Renomme les deux fichiers avec la date du jour, par exemple `app_state_PROD_2026-12-15.csv` et `order_line_states_PROD_2026-12-15.csv`, puis range-les dans OneDrive, `Documents` puis `sauvegardes-prod` (hors du dépôt, ignoré par git).
6. Contrôle : ouvre chaque fichier ; le nombre de lignes doit correspondre au nombre affiché dans la table du tableau de bord (hors ligne d'en-tête). Si un fichier est vide ou ne s'ouvre pas, recommence : ne promeus pas.
7. Dis-moi « export fait » avec les deux nombres de lignes ; ils seront notés au changelog avec la promotion.

### Retour arrière

- **Commit actuel de `main`** : `237d97778e7678f3d86a9ded64f6331bca625127` (déploiement de production Vercel `dpl_6bf79iUQFDDMrGuRBdsFCM7WnW9U`, état prêt, projet `gestion-commandes-doquet`).
- **Si l'appli se comporte mal après la promotion** : dans Vercel, projet `gestion-commandes-doquet`, onglet « Deployments », ouvre le déploiement `6bf79iUQFDDMrGuRBdsFCM7WnW9U` (ou le dernier marqué « Production » avant la promotion), puis « Promote to Production » (ou « Instant Rollback ») : le site précédent revient en quelques secondes, sans toucher aux données.
- **Côté dépôt** : ne jamais forcer l'écriture sur `main` ; si besoin, un commit « revert » sur `main` après accord.
- **Si un problème vient des données** (aucune écriture de données n'est prévue dans ce lot) : ne plus rien modifier en PROD et restaurer depuis l'export CSV ci-dessus, avec ton accord.

### 5 contrôles à faire en PROD juste après la promotion

1. **Chargement** : l'appli s'ouvre sans écran bloqué, et la console du navigateur ne montre plus « Déblocage forcé du chargement ».
2. **Commande fournisseur** : tape un stock en colisage, laisse le curseur dans la case, recharge au bout de 2 secondes : la valeur est conservée ; efface Col. et Pcs. : la case redevient vide ; « À Cmd. » est visible à droite sans défiler.
3. **Trame commande** : ouvre une trame et ressors sans rien modifier ; vérifie dans Supabase (`app_state`, colonne `updated_at` des clés de trame) qu'aucune date n'a changé.
4. **Taux de prise** : ouvre la page et vérifie que le texte « Paramètres » est correct ; ne clique pas sur « Supprimer import marge » sauf si c'est voulu (une confirmation s'affiche).
5. **Absence d'écriture inattendue** : pendant 10 minutes sans rien saisir, `updated_at` maximal de `app_state` et `order_line_states` ne doit pas avancer (comparer à la valeur relevée juste avant la promotion).

## Régression du stock en colisage corrigée (commit 9253ab7) et retouches

### Stock compté deux fois : cause et correction

- **Cause** (introduite par `186cbdc`) : l'enregistrement pendant la frappe convertissait les pièces en colis dans le stock, puis la sortie de la case recalculait le total à partir du stock déjà enregistré en y ajoutant le brouillon. Beurre (colis de 1) : 58 devenait 116 ; Crème anglaise (colis de 6) : 8 devenait 14.
- **Correction** : à l'entrée dans une case, Col. et Pcs. du produit sont figées dans un brouillon ; le total = Col. × conditionnement + Pcs., calculé **uniquement** depuis ce brouillon. Enregistrer une ou dix fois donne donc le même total, une synchronisation reçue pendant la frappe ne le change pas, et la conversion pièces vers colis ne s'affiche qu'à la sortie de la case. L'enregistrement pendant la frappe (600 ms), à la sortie, au masquage et au rechargement reste actif. Le calcul de commande n'est pas modifié.
- **Tests** (`test-stock-draft`) : séquence complète frappe, pause de plus de 600 ms, enregistrement, sortie par Entrée, Tab, clic, masquage et rechargement ; colis de 1 (58 = 58), colis de 6 (8 = 8 ; 2 colis puis 8 pièces = 20), frappe lente 5 puis 8 = 58, retour dans la case sans changement, enregistrement répété dix fois, synchronisation reçue pendant la frappe, tout effacé = vide, 0 tapé = 0. Rejoué dans le navigateur, sur PC (Entrée, Tab, retour dans la case) et en affichage téléphone.

### Message d'erreur de sauvegarde affiché alors que l'envoi réussit

Tous les cas qui affichent une alerte (toast rouge et/ou pastille) :

1. **Envoi échoué** (réponse non 2xx, réseau coupé, délai dépassé) : « Sauvegarde non confirmée… » ; la valeur est gardée en local et renvoyée (toutes les 30 s, au retour de connexion, à l'ouverture). Légitime.
2. **Stockage local indisponible** : « Sauvegarde impossible… » / « ne peut pas être sécurisée localement ». Légitime.
3. **Conflit** (clé de l'état de l'application seulement : une modification plus récente existe sur le serveur) : « Une modification plus récente existe déjà… ». La valeur locale est abandonnée, volontairement ; pastille rouge si la file est vide. Ne concerne pas les lignes de commande (stock) à l'envoi direct.
4. **Nouvel essai de la file** (ancien envoi resté en attente) : mêmes messages 1 et 3 ; un ancien élément dont le serveur a déjà une version plus récente est écarté avec le message de conflit.
5. **Reconnexion temps réel** : ne montre pas d'alerte elle-même ; elle relance l'essai de la file (cas 4).
6. **Masquage ou fermeture de page (fausse alerte, prouvée)** : `flushReliablePendingSaves` appelait l'alerte « non confirmée » **avant** l'envoi, donc même quand l'envoi réussissait ensuite (valeur bien reçue, message affiché quand même). Se produit à chaque masquage de l'onglet (changement d'onglet, fenêtre réduite ou recouverte), fermeture et départ de la page. Preuve : le test `test-flush-no-false-alarm` échouait avant correction (une alerte reçue, envoi confirmé). **Corrigé** : écriture locale d'abord (filet conservé), alerte uniquement si l'envoi échoue vraiment (commit `fix(sauvegarde)`).
- **Non prouvé, non modifié** : une course possible entre le nouvel essai de la file (30 s) et une saisie continue (la file lue avant la confirmation d'un envoi, puis écartée comme « conflit » alors que le serveur a la valeur). Elle n'est pas démontrée par un test ; à surveiller sur TEST. Si le message reparaît sans masquage de page, relever l'heure, l'écran et le texte exact du message pour la trancher.

### Filet d'affichage : espace entre « À Cmd. » et « Qté réelle »

La colonne « Qté réelle » peut être plus large que les 88 px prévus ; « À Cmd. » était collée à 88 px, ce qui laissait un interstice où les cases qui défilent restaient visibles. Le décalage est maintenant la largeur **réelle** mesurée de « Qté réelle » (suivie au redimensionnement) moins 1 px de recouvrement. Vérifié à 1024 px dans le navigateur, largeur normale (88 px) et forcée (140 px) : aucun interstice.

> **Promotion faite le 2026-12-15** : `main` avancé par avance rapide de `237d977` à **`a280bdb`** (17 h 22, Paris), déploiement de production `dpl_GHMbbiWVXjoYdiYf7GY5XFg2Udj9` READY. Aucune migration, aucune écriture de données. Sauvegarde PROD faite et contrôlée avant : `app_state` 1 365 lignes, `order_line_states` 1 283 lignes. **Contrôles PROD faits par l'utilisateur : bons.** Retour arrière resté disponible : `dpl_6bf79iUQFDDMrGuRBdsFCM7WnW9U` (commit `237d977`). Lot 4 et compléments terminés et promus.

## Taux de prise : marge en euros HT (TVA 10 % / 20 %)

### Cause et décision
- **Cause** : l'ancien parseur du classeur de marge (avant le 2 mai 2026) rangeait le pourcentage de la colonne « Marge % » dans `marginEuro`. Les 222 lignes de Thillois en PROD (`takeRateBaseRows`, toutes `marginSource: auto`) ont `marginPercent` vide et un pourcentage dans `marginEuro` ; le code actuel ne le fait plus. Le prix du classeur est un prix **TTC** (le champ garde le nom `sellPriceHt`).
- **Constat PROD** : seul Thillois est touché (TEST vide, St-Thibault sans données, un seul mois figé sans ligne à Montevrain). Marge de décembre affichée : **469 429 €**.
- **Nouveau calcul** (source unique `computeTakeRateMargin`, `src/utils/takeRateResultsModel.ts`) : marge € HT = prix TTC ÷ (1 + TVA) − coût ; marge % = marge ÷ prix HT. Le pourcentage du classeur n'est plus utilisé (il compte 10 % de TVA sur les alcools). TVA : 20 % boissons alcoolisées, 10 % le reste.
- **Alcools** : reconnus par la famille (vin, bière, alcool, digestif, apéritif, spiritueux, liqueur, champagne, cidre) et par des mots génériques de boissons dans le libellé (whisky, vodka, gin, rhum, cognac, armagnac, calvados, champagne, kir, spritz, sangria, pastis, « irish coffee »…), jamais par marque, sans réglage à l'écran. Marqueurs « sans alcool » prioritaires : « sans alcool », « virgin », « 0.0° » / « 0° », et « soda / jus / limonade / sirop » (suppléments rangés dans une famille d'alcools).
- **Lignes importées (`auto`)** : `marginEuro` et `marginPercent` enregistrés sont **ignorés**, tout est recalculé : **aucune correction de données, aucune migration, aucune écriture en PROD** ; les 222 lignes suffisent telles quelles. Marge en euros saisie à la main (`manual`) : prioritaire ; pourcentage saisi seul : appliqué au prix HT.
- **À vérifier** : prix ou coût absent, ou marge supérieure au prix HT : « À vérifier » à l'écran, ligne exclue du total (le nombre de lignes vendues exclues est affiché sous « Marge générée »).
- **Mois figés** : aucune donnée de mois figé n'est modifiée ; l'affichage recalcule toutefois les lignes `auto` d'un mois figé avec la même formule (aucun mois figé de PROD n'a de lignes).
- **Écran** : « PV HT » devient « PV TTC », « CA théo » devient « CA théo TTC », « Marge € HT » dans la page de liaison (qui montre la marge recalculée des lignes importées).

### Contrôle sur une copie de la PROD (lecture seule), Thillois, décembre
- 58 lignes liées à des ventes. **Avant : 469 429 €. Après : 36 914 €** (dont 2 569 € à 20 %, 34 344 € à 10 %). Expresso 1,77 ; double expresso 3,24 ; mojito 6,16 ; Picon bière 33 cl 4,29 ; Beaujolais 75 cl 16,14.
- Le total ne couvre que les produits liés à des ventes (58 sur 222).

### Jeu d'essai TEST (écrit en TEST uniquement, avec accord)
- Thillois TEST : `takeRateBaseRows` (valeur avant : liste vide) reçoit 4 lignes `auto` au format PROD (pourcentage dans `marginEuro`) : Expresso, Mojito original, Beaujolais 75 cl, 1664 (0.0°) ; `prepImportsByMonth` (valeur avant : objet vide) reçoit un CSV de décembre : 100, 20, 10 et 30 ventes. Attendu : 177 + 123,20 + 161,40 + 130,20 = 591,80 €. Retour arrière : remettre `[]` et `{}`.
- À signaler : « Supplément voldka » (famille Topping, faute de frappe dans le classeur) reste à 10 % ; « Irish coffee » passe à 20 % par mot-clé.

## Taux de prise : rapprochement des ventes et diagnostic des produits sans ventes

Lot développé sur `codex-setup-staging-workflow`, promu sur `main` le 15/12/2026 avec 8e1dd25. Commits : `129b384` (mode expert), `26ca2bd` (rapprochement).

### Mode expert
« CM HT » et « PV TTC » affichent deux décimales ; les totaux restent à l'euro. Contrôlé par `scripts/test-take-rate-vat-margin.mjs`.

### Règles génériques du rapprochement automatique (`takeRateMappingModel.ts`)
1. Un mot court (4 lettres ou moins, hors contenance) ne se relie qu'à un libellé identique, jamais à un morceau d'un autre nom (« Thé » / « Sex on the Beach »).
2. Deux contenances différentes ne se relient jamais automatiquement (cl, ml, L, g, kg ; « 37,5cl », « 1lL » = 1 litre).
3. Une version sans alcool (0.0°, 00, sans alcool, virgin) ne se relie jamais à la version avec alcool.
4. Une même vente ne compte pas pour deux produits : l'auto-lien ignore une vente déjà reliée ; les doublons sont signalés à l'écran (page Taux de prise et page Résultats) avec les produits concernés.
5. Aucune liaison enregistrée n'est modifiée. Les liaisons douteuses passent en « À vérifier » avec leur motif.
Tests : `scripts/test-take-rate-link-rules.mjs` (un bloc par règle), `scripts/test-take-rate-mapping.mjs` inchangé et vert.

Contrôle sur les 58 liaisons enregistrées de Thillois PROD (copie en lecture seule) : 8 lignes passent en « À vérifier » (1664 0.0° ; Thé ; Sex on the beach ; Perrier 33 cl reliée à « Perrier 1L » ; San Pellegrino 1L et 50 cl ; Vittel 1L et 50 cl). Trois ventes sont comptées deux fois : « Sex on the Beach » (Thé et Sex on the beach), « San Pellegrino 1L », « Vittel 1L ». Les 50 autres liaisons restent OK. Cause des liaisons Vittel / San Pellegrino / 1664 : l'algorithme actuel ne peut pas les produire, elles viennent d'anciennes versions ou d'une saisie manuelle.

### Diagnostic : produits sans ventes (PROD Thillois, décembre, lecture seule, rien codé)
- Import de décembre : 453 libellés, 437 avec ventes, 33 542 ventes ; 56 libellés reliés ; **381 libellés non reliés = 28 189 ventes (84 %)**.
- Les ventes existent bien dans l'import pour les 38 vins (43 libellés, 969 ventes) et les 17 bières (26 libellés, 1 347 ventes dont 153 reliées).
- Pourquoi le rapprochement échoue : le produit porte le nom de la fiche fournisseur (« BROUILLY AOP - Georges Duboeuf 75cl », « IGP Pays d'Oc Cabernet Sauvignon - (Rouge) 25cl ») ; la caisse vend sous le nom court de l'ardoise (« Verre Brouilly AOP », « Bouteille Brouilly AOP », « 25cl Cabernet », « Bouteille Martel »). Il manque donc des mots communs, et la contenance (75 cl) correspond à « Bouteille », « 12 » ou « BT » en caisse. Même constat pour les bières : produit « 1664 blonde (5,5°) - 33 cl », caisse « 1664 33cl » ; « Grimbergen blonde (6.7°) - 25 cl », caisse « Grimbergen 25cl » ; « Picon bière - 33 cl », caisse « Picon Bière 33cl » ; « Monaco / panache - 25 cl », caisse « Monaco 25cl » (et « Panache 25cl »). Vérifié avec le calcul de score actuel : « Picon bière - 33 cl » / « Picon Bière 33cl » obtient 235 (seuil 155) et serait donc relié automatiquement, alors qu'il ne l'est pas en PROD : le rapprochement n'a vraisemblablement pas été relancé sur les lignes enregistrées (il ne tourne qu'à l'ouverture de l'écran, sur les lignes sans liaison, et selon l'état du mois chargé) ; cause exacte à confirmer sur TEST avant toute proposition. En revanche « Monaco / panache - 25 cl » / « Monaco 25cl », « Grimbergen blonde (6.7°) - 25 cl » / « Grimbergen 25cl » et « 1664 blonde (5,5°) - 33 cl » / « 1664 33cl » obtiennent -1 : le mot « blonde » (ou « panache », ou le degré) du produit est absent du libellé de caisse, et la règle « tous les mots du produit doivent figurer dans la vente » les écarte.
- Autres familles non reliées : accompagnements 7 533 ventes (frites 4 061), sauces 4 426, menus 1 205, plats enfant, desserts, glaces, parfums, sirops, plats signature : ces lignes n'existent pas dans les produits du classeur de marge (produits sans prix de revient), ce n'est pas un échec de rapprochement.
- Plus vendus non reliés : Frites 4 061 ; Supp CHAUD 1 545 ; Sauce Poivre 725 ; Mayonnaise 725 ; Sauce Roquefort 570 ; Sauce Echalotes 516 ; Menu Enfant 505 ; Menu Coup De Coeur 464 ; Sauce Béarnaise 439 ; Sauce Steak Poivre 408 ; Bavette Aloyau 355 ; Haricots Verts 354 ; Sauce BBQ 339 ; Gratin Dauphinois 338 ; Pomme de terre au four 308 ; Bacon 301 ; Café Gourmand 299 ; Burger Montagnard 295 ; Crème Brûlée 283 ; Coca Cherry 275 ; Fuzetea Pêche 267 ; Coca Cola Sans Sucre 257 ; Haché Montagnard 254 ; Kids Cheeseburger 245 ; Onglet Irlandais 242. Liste complète des 381 : à produire sur demande (requête lecture seule).
- Solution simple proposée (à valider, non codée) : (a) ignorer dans la comparaison les mots d'un produit qui ne figurent jamais dans la caisse (degré, « blonde », « blanc », appellation, producteur), en gardant marque + contenance pour les bières ; (b) pour les vins, relier « Verre X » / « Bouteille X » / « 25cl X » au vin dont le nom contient X, la contenance du produit (15 / 25 / 50 / 75 cl) désignant le verre, le pichet ou la bouteille ; (c) afficher à l'écran les ventes non reliées triées par quantité avec le produit probable proposé, sans réglage à saisir. Rien n'est écrit en base.

## Taux de prise : marge de caisse, accents, rapprochement (lot du 15/12)

Lot développé sur `codex-setup-staging-workflow`, promu sur `main` le 15/12/2026 avec 8e1dd25. Commits : `3ab87a8` (marge de caisse), `2c1b99f` (import et accents), `da19ae8` (rapprochement). Tests : `test-take-rate-cash-margin.mjs`, `test-import-keeps-accents.mjs`, `test-take-rate-link-rules.mjs` (règles 7 à 13).

### 1. Marge à partir de la caisse
- Colonnes vérifiées sur les 12 mois de Thillois PROD (lecture seule) : `NOMBRE` = `COMPTE_SEUL` + `COMPTE_MENU` partout (un écart de 1 en février), `MONTANT` à 0 pour toutes les lignes à `PRIX_PLU` 0.
- `MONTANT` = CA HT du mois en janvier (114 955,51 contre 114 956), février (121 118,00 contre 121 118) et mars (105 170,76 contre 105 171).
- Marge € HT = `MONTANT` − coût × ventes hors menu (`COMPTE_SEUL` des lignes à prix > 0 ; une ligne à 0 €, par exemple « Expresso » 363 ventes, est comptée dans un menu ou une formule). Les ventes en menu restent dans les ventes et le taux de prise, affichées « dont X en menu », sans marge.
- Sans montant de caisse (mois figé, fichier sans colonnes de montant, libellé absent de la caisse) : calcul estimé conservé (prix TTC, TVA), affiché « estimée ». La saisie manuelle reste prioritaire ; coût absent = « À vérifier », exclu du total.
- Décembre PROD, valeurs attendues retrouvées : Expresso 1 338,73 ; Mojito Original 271,33 ; Sex on the Beach 406,38 ; Vittel 1L 408,51.
- Écart entre `MONTANT` du fichier et CA HT enregistré (`salesHtByMonth`), mois par mois : janvier, février, mars égaux ; avril −10,2 % ; mai −1,9 % ; juin +7,1 % ; juillet +2,8 % ; août −10,0 % ; septembre −0,9 % ; octobre +7,2 % ; novembre +30,8 % (117 928 contre 90 168) ; décembre +1,1 %. Le montant par couvert est de 23 à 28 € sur tous les mois sauf novembre (34,96 €) : le CA HT enregistré de novembre (26,7 € par couvert) est cohérent avec les couverts, le fichier de caisse de novembre est trop gros d'environ 31 %. Hypothèse : le fichier couvre plus que le mois (le fichier ne contient aucune colonne de période pour le vérifier) ; à contrôler à la source. L'écran signale maintenant tout écart de plus de 2 % entre le total de caisse et le CA HT du mois.

### 2. Accents perdus
- Dans `prepImportsByMonth` de Thillois PROD, aucune lettre accentuée et aucun caractère de remplacement sur les 12 mois : les lettres manquent dans le fichier de caisse lui-même. Notre import ne transforme pas le texte (lecture PapaParse puis réécriture, accents conservés : `test-import-keeps-accents.mjs`). Aucune correction d'import nécessaire ; à confirmer en ouvrant le fichier d'origine dans un éditeur de texte.
- Le rapprochement en tient compte : les lettres accentuées d'un produit peuvent manquer dans la caisse (« Crème brûlée » = « Crme Brule »), un libellé de caisse coupé à 24 caractères est comparé sur son début (« Bouteille Bourgogne Blan »), féminin et pluriel proches (« blanc » / « blanche »).

### 3. Rapprochement
- Vins : « Verre X » = 15 cl, « Bouteille X » = 75 cl (famille Vin seulement), « 25cl X » et « 50cl X » portent leur contenance. Le libellé de caisse plus court que le produit se retrouve dans le produit avec la même contenance.
- Contrôle par le prix : prix du classeur (TTC) / prix de caisse (HT) doit valoir environ 1,10 ou 1,20 (à 5 % près) ; sinon la liaison n'est jamais automatique.
- Liaison automatique seulement pour une correspondance unique et sûre ; sinon proposition à confirmer (bouton « Relier »). Aucune liaison existante modifiée. Aucune liste de marques, de vins ou de producteurs dans le code (test).
- Écran Taux de prise : panneau « propositions à confirmer » et « ventes non reliées » par quantité avec le produit probable ; les ventes à 0 € sont masquées par défaut.
- Constat sur les données PROD : dans le classeur de marge, les lignes « Côtes-du-Rhône Belleruche 75 cl » (coût 1,16 / prix 7,50) et « 15 cl » (coût 5,80 / prix 34,50) semblent inversées ; à corriger dans le classeur (rien modifié).

### 4. Contrôle avant / après (copie PROD, lecture seule ; décembre Thillois)

```
FAMILLE | produits | reliés AVANT (enregistré) | après ancien algo | après nouvel algo
A partager | 7 | 2 | 2 | 2
Apéritif | 15 | 8 | 8 | 8
Bière | 18 | 1 | 1 | 3
Burger | 15 | 4 | 6 | 5
Bœuf | 13 | 2 | 2 | 2
Cafèterie | 21 | 6 | 6 | 8
Cocktail alcool | 12 | 5 | 5 | 5
Cocktail sans alcool | 9 | 3 | 3 | 3
Dessert | 20 | 6 | 7 | 11
Digestif | 6 | 6 | 6 | 6
Eau | 5 | 5 | 5 | 5
Entrée | 5 | 0 | 0 | 1
Poisson | 2 | 1 | 1 | 2
Ribs et co | 5 | 2 | 2 | 2
Salade | 2 | 2 | 2 | 2
Soft | 22 | 5 | 5 | 5
Tartines | 2 | 0 | 0 | 0
Topping | 5 | 0 | 0 | 0
Vin | 38 | 0 | 0 | 15
TOTAL | 222 | 58 | 61 | 85
```

Marge de décembre :
- MARGE DECEMBRE (liaisons enregistrées, ancien calcul estimé TTC/TVA): 36913.83 (58 produits reliés, 0 à vérifier exclus)
- MARGE DECEMBRE (liaisons enregistrées, calcul de caisse): 27907.01 (0 à vérifier exclus)
- MARGE DECEMBRE (liaisons enregistrées + nouvelles liaisons automatiques, caisse): 36472.04 (85 produits reliés, 0 à vérifier exclus)
- MARGE DECEMBRE (idem, estimée sans caisse): 47294.86
- Total MONTANT caisse décembre: 151943.03 ; CA HT enregistré: 150217

Doublons et liaisons enregistrées à vérifier :
    DOUBLONS: 3
      « Sex on the Beach » est reliée à « Sex on the beach (18cl) » et « Thé »
      « Vittel 1L » est reliée à « Vittel (50cl) » et « Vittel (1L) »
      « San Pellegrino 1L » est reliée à « San pellegrino (50cl) » et « San pellegrino (1lL) »
    LIAISONS ENREGISTREES A VERIFIER: 8
      Sex on the beach (18cl) -> Sex on the Beach :: duplicate
      Perrier (33cl) -> Perrier 1L :: capacity
      Vittel (50cl) -> Vittel 1L :: capacity,duplicate
      Vittel (1L) -> Vittel 1L :: duplicate
      San pellegrino (50cl) -> San Pellegrino 1L :: capacity,duplicate
      San pellegrino (1lL) -> San Pellegrino 1L :: duplicate
      1664 (0.0°) -> 1664 25cl :: non-alcohol
      Thé -> Sex on the Beach :: short-name,duplicate
    

Nouvelles liaisons automatiques (27) et propositions à confirmer (30), liste complète :
```
  1. Tartine de chèvre  =>  Tartine Chvre  [contains, score 210, prix match]
  2. Burger chicken - Veggie  =>  Veggie Chicken Burger  [contains, score 235, prix match]
  3. Pavé de saumon  =>  Pav de Saumon  [contains, score 210, prix match]
  4. Crème brûlée  =>  Crme Brule  [contains, score 210, prix match]
  5. Café douceur  =>  Caf Douceur  [contains, score 210, prix match]
  6. Thé douceur  =>  Th Douceur  [contains, score 210, prix match]
  7. Café gourmand  =>  Caf Gourmand  [contains, score 210, prix match]
  8. Thé gourmand  =>  Th Gourmand  [contains, score 210, prix match]
  9. Grimbergen blonde (6.7°) - 33 cl  =>  Grimbergen 33cl  [shortened, score 160, prix match]
  10. Picon bière - 33 cl  =>  Picon Bire 33cl  [contains, score 235, prix match]
  11. Café allongé  =>  Caf Allong  [contains, score 210, prix match]
  12. Grand crème  =>  Grand Caf Crme  [contains, score 198, prix match]
  13. BROUILLY AOP - Georges Duboeuf 75cl  =>  Bouteille Brouilly AOP  [shortened, score 164, prix match]
  14. BOURGOGNE CÔTE CHALONNAISE AOP PINOT NOIR 75cl  =>  Bouteille Pinot Noir  [shortened, score 164, prix match]
  15. LUSSAC-ST-EMILION AOP - Château Haut-Ségur 15cl  =>  Verre Lussac  [shortened, score 160, prix match]
  16. LUSSAC-ST-EMILION AOP - Château Haut-Ségur 50cl  =>  50cl Lussac  [shortened, score 160, prix match]
  17. LUSSAC-ST-EMILION AOP - Château Haut-Ségur 75cl  =>  Bouteille Lussac  [shortened, score 160, prix match]
  18. HAUT-MÉDOC AOP « LES GRANGES » 75cl  =>  Bouteille Haut-Mdoc  [shortened, score 164, prix match]
  19. MONBAZILLAC AOP - Château Vari 15cl  =>  Verre Monbazillac  [shortened, score 160, prix match]
  20. MONBAZILLAC AOP - Château Vari 75cl  =>  Bouteille Monbazillac  [shortened, score 160, prix match]
  21. CÔTES DE PROVENCE AOP - LES TEMPLIERS - Peyrassol 75cl  =>  Bouteille Provence  [shortened, score 160, prix match]
  22. IGP Pays d'Oc Cabernet Sauvignon - (Rouge) 25cl  =>  25cl Cabernet  [shortened, score 160, prix match]
  23. IGP Pays d'Oc Cabernet Sauvignon - (Rouge) 50cl  =>  50cl Cabernet  [shortened, score 160, prix match]
  24. IGP Pays d'Oc Chardonnay - (Blanc) 25cl  =>  25cl Chardonnay  [shortened, score 160, prix match]
  25. IGP Pays d'Oc Chardonnay - (Blanc) 50cl  =>  50cl Chardonnay  [shortened, score 160, prix match]
  26. IGP du Gard Grenache & Syrah - (Rosé) 25cl  =>  25cl IGP du Gard  [shortened, score 164, prix match]
  27. IGP du Gard Grenache & Syrah - (Rosé) 50cl  =>  50cl IGP du Gard  [shortened, score 164, prix match]

PROPOSITIONS A CONFIRMER: 30
  Burger l'original (price): Burger Original L [contains, 235, prix mismatch]
  Mi-cuit au chocolat (price): Mi-Cuit Chocolat L [contains, 293, prix mismatch]
  Diabolo fraise (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo menthe (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo grenadine (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo framboise (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo citron (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo orgeat (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  Diabolo pêche (20cl) (shared): Diabolo 20cl [shortened, 160, prix match]
  1664 blonde (5,5°) - 33 cl (shared): 1664 33cl [shortened, 160, prix match]
  1664 blonde (5,5°) - 50 cl (price): 1664 50cl [shortened, 160, prix mismatch]
  1664 blanc (5°) - 25cl (price): 1664 Blanche 25cl [shortened, 164, prix mismatch]
  1664 blanc (5°) - 33cl (several): 1664 Blanche 33cl [shortened, 164, prix match] | 1664 33cl [shortened, 160, prix mismatch]
  1664 blanc (5°) - 50cl (several): 1664 Blanche 50cl [shortened, 164, prix match] | 1664 50cl [shortened, 160, prix mismatch]
  Grimbergen blonde (6.7°) - 25 cl (price): Grimbergen 25cl [shortened, 160, prix mismatch]
  Grimbergen blonde (6.7°) - 50 cl (price): Grimbergen 50cl [shortened, 160, prix mismatch]
  Monaco / panache - 25 cl (several): Monaco 25cl [shortened, 160, prix match] | Panache 25cl [shortened, 160, prix match]
  Monaco / panache - 33 cl (several): Monaco 33cl [shortened, 160, prix match] | Panache 33cl [shortened, 160, prix match]
  Monaco / panache - 50 cl (several): Monaco 50cl [shortened, 160, prix mismatch] | Panache 50cl [shortened, 160, prix mismatch]
  Picon bière - 25 cl (price): Picon Bire 25cl [contains, 235, prix mismatch]
  Picon bière - 50 cl (price): Picon Bire 50cl [contains, 235, prix mismatch]
  Infusion (price): Th  Infusions [contains, 173, prix mismatch]
  BROUILLY AOP - Georges Duboeuf 15cl (price): Verre Brouilly AOP [shortened, 164, prix mismatch]
  CÔTES-DU-RHÔNE AOP « BELLERUCHE » – M. Chapoutier 75cl (price): Bouteille Rhne Belleruc [shortened, 164, prix mismatch]
  CÔTES-DU-RHÔNE AOP « BELLERUCHE » – M. Chapoutier 15cl (price): Verre Rhne Belleruche [shortened, 164, prix mismatch]
  IGP PAYS D'OC « LYS DE CASTELLUM » CHARDONNAY 15cl (price): Verre Castellum [shortened, 160, prix mismatch]
  IGP CÔTES DE GASCOGNE – LES FUMÉES BLANCHES 15cl (price): Verre Gascogne [shortened, 160, prix mismatch]
  IGP PAYS D'OC GRIS BLANC 15cl (price): Verre Gris Blanc [shortened, 164, prix mismatch]
  IGP PAYS D'OC GRIS BLANC 75cl (price): Bouteille Gris Blanc [shortened, 164, prix mismatch]
  CÔTES DE PROVENCE AOP - LES TEMPLIERS - Peyrassol 15cl (price): Verre Provence [shortened, 160, prix mismatch]

VENTES NON RELIEES apres liaisons auto: 354 (dont 73 a 0 EUR masquees) ; payantes: 281, quantité 13627
  505 | 4005 EUR | Menu Enfant
  464 | 9135 EUR | Menu Coup De Coeur
  355 | 5332 EUR | Bavette Aloyau
  308 | 3 EUR | Pomme de terre au four
  295 | 4675 EUR | Burger Montagnard
  275 | 745 EUR | Coca Cherry
  267 | 580 EUR | Fuzetea Pche
  257 | 787 EUR | Coca Cola Sans Sucre
  254 | 4823 EUR | Hach Montagnard
  245 | 0 EUR | Kids Cheeseburger
  242 | 5217 EUR | Onglet Irlandais
  223 | 1763 EUR | Pomcake
  221 | 4857 EUR | Fondue Steakhouse
  210 | 0 EUR | Kids Nuggets x4
  209 | 3948 EUR | Hach Original
  208 | 614 EUR | Diabolo 20cl -> Diabolo fraise (20cl) ou Diabolo menthe (20cl) ou Diabolo grenadine (20cl) ou Diabolo framboise (20cl) ou Diabolo citron (20cl) ou Diabolo orgeat (20cl) ou Diabolo pêche (20cl)
  195 | 0 EUR | Steak Marin Coeur
  195 | 2 EUR | Supp Salade
  187 | 11 EUR | Brochette de bonbons
  186 | 2710 EUR | Burger Original
  178 | 595 EUR | Exotique Rti
  165 | 882 EUR | Mousse Chocolat
  165 | 2607 EUR | Tartare
  162 | 599 EUR | Ile Flottante
  156 | 1224 EUR | Brioche
  154 | 2202 EUR | Menu Djeuner
  154 | 948 EUR | Mi-Cuit
  150 | 1062 EUR | Grimbergen 50cl -> Grimbergen blonde (6.7°) - 50 cl
  148 | 910 EUR | Coupe Martel
  139 | 620 EUR | Grimbergen 25cl -> Grimbergen blonde (6.7°) - 25 cl
  130 | 319 EUR | San Pellegrino 50cl
  130 | 7 EUR | Sirop Grenadine
  120 | 2982 EUR | Entrecte 300
  119 | 374 EUR | Oeuf Poch
  119 | 192 EUR | PM Ravioles Comt
  110 | 830 EUR | Profiterole
```

### 5. Jeu d'essai TEST (Supabase TEST, Thillois, aucune écriture en PROD)
`takeRateBaseRows` = copie exacte des 222 lignes du classeur de marge de Thillois PROD (libellés, familles, coûts, prix, 58 liaisons enregistrées dont les 8 douteuses et les 3 doublons) ; `prepImportsByMonth.dec` = copie de l'import de décembre (453 libellés, mêmes ventes et montants, colonnes utiles seulement : LIBELLE, PRIX_PLU, NOMBRE, COMPTE_SEUL, MONTANT, COMPTE_MENU ; somme de contrôle identique à la copie locale). Couverts et CA HT de décembre déjà identiques à PROD. Retour arrière : remettre `[]` et `{}` pour ces deux clés de Thillois TEST (valeurs d'origine avant les essais). À l'ouverture de l'écran Taux de prise sur TEST, le rapprochement automatique crée les nouvelles liaisons sur les lignes sans liaison (27 attendues).

## Taux de prise : dernières retouches (version enfant, remplacement en un clic, affichage)

Lot développé sur `codex-setup-staging-workflow`, promu sur `main` le 15/12/2026 avec 8e1dd25. Le rapprochement n'est plus affiné : les écarts restants viennent de données anciennes (ventes de décembre 2025, classeur PE 2026). Tests : `test-take-rate-link-rules.mjs` (règles 14 à 17) et `test-take-rate-cash-margin.mjs`.

### 1. Version enfant
- Un produit sans mention enfant (« kids », « kid », « enfant ») ne se relie jamais automatiquement à un libellé enfant, et inversement (aucune proposition non plus). Une liaison enregistrée de ce type passe en « À vérifier » avec le motif « Version enfant et version adulte mélangées » (cas « Mousse au chocolat » reliée à « Mousse au Chocolat Kids »). Aucune liaison n'est modifiée automatiquement.
- « 0.0° » et « 00 » sont lus comme la même version sans alcool (« 1664 (0.0°) » et « 1664 00 BT »).

### 2. Corriger en un clic
- Pour chaque ligne « À vérifier » ou en doublon, l'écran de paramétrage propose jusqu'à 3 ventes qui correspondent mieux, avec un bouton « Remplacer » : la vente douteuse est retirée, la bonne reliée. Aucun remplacement sans clic ; désactivé sur un mois figé.
- Règles génériques : la vente proposée ne doit pas être reliée à un autre produit, doit avoir un meilleur score que la liaison actuelle (une liaison qui est déjà la bonne ne reçoit rien), ne doit pas être mieux revendiquée par un autre produit, et ne doit pas être en conflit (contenance, sans alcool, enfant). Pour un nom court (« Thé »), seul un libellé plus long est possible : toléré ici, sur clic seulement.
- Cas couverts par le test : Vittel 50 cl, San Pellegrino 50 cl, Perrier 33 cl, « 1664 00 BT » pour la 1664 (0.0°), « Th Infusions » pour le thé, « Mousse Chocolat » pour la mousse.

### 3. Affichage
- Résumé : « Marge générée (HT, hors ventes en menu) ».
- Un montant de caisse à 0 (Mousse au chocolat : 1 vente seule à 0 €) donne « — » partout (total, marge €, marge %, mode expert) et n'ajoute rien au total (plus de −1,03 €). Les ventes restent comptées.
- Un mois sans import de caisse affiche « Pas de ventes importées » (écran de résultats et pastille de chaque ligne du paramétrage) au lieu de lignes « À vérifier ».
- Le paramétrage s'ouvre sur le dernier mois importé (à défaut, le premier mois ouvert) ; un mois choisi à la main n'est plus remplacé.

### 4. Import d'un nouveau classeur de marge (AH 26-27) : état actuel, sans modification
- Onglet attendu : « Produits » (nom proche toléré). En-têtes cherchés dans les 60 premières lignes : colonne produit (obligatoire), famille, coût (CR, coût de revient, CR HT, CM HT), prix (PV HT, prix HT ou TTC, PV, prix), marge € et marge % (facultatives). La marge du classeur n'est de toute façon plus utilisée pour les lignes importées (recalcul avec la TVA).
- Réimport : toutes les lignes sont reconstruites depuis le nouveau classeur. Les liaisons sont conservées pour un produit dont le libellé normalisé (sans accents ni ponctuation) est identique ; un produit renommé perd ses liaisons ; un produit disparu du classeur disparaît avec ses liaisons, sans message ; les nouveaux produits sont ajoutés sans liaison (le rapprochement automatique les relie à l'ouverture si la correspondance est sûre) ; coûts, prix et familles sont tous remplacés ; une marge saisie à la main est écrasée (toutes les lignes repassent en « auto »).
- Mois figés : un mois figé garde ses propres lignes (coûts, prix, liaisons) et ses ventes, donc il n'est pas recalculé. Un mois non figé lit les lignes courantes : il est recalculé avec les nouveaux coûts, y compris pour ses ventes déjà importées.
- Limites vues dans le code : (1) les imports de caisse sont rangés par mois de l'année sans année : importer janvier 2026 remplace janvier 2025 ; (2) un mois figé ne garde pas les montants de caisse, donc sa marge redevient « estimée » ; (3) aucun récapitulatif à l'import (produits mis à jour, nouveaux, disparus).
- Solution simple proposée, non codée : avant tout réimport, figer les mois dont la caisse est importée (bouton existant), puis après l'import afficher un récapitulatif (mis à jour / nouveaux / disparus avec leurs liaisons perdues) et demander confirmation. Pour garder la marge de caisse des mois figés, enregistrer aussi les montants de caisse dans le figement (lot à part).

## Taux de prise : protection du réimport (15/12)

Lot développé sur `codex-setup-staging-workflow`, promu sur `main` le 15/12/2026 avec 8e1dd25. Tests : `test-take-rate-freeze-cash.mjs`, `test-take-rate-margin-import.mjs`, `test-take-rate-production-import.mjs`.

### 1. Mois figés
- Figer un mois enregistre aussi les montants de caisse par libellé (MONTANT HT, ventes hors menu, ventes) en plus des ventes. Un mois figé garde donc sa marge de caisse et son « dont X en menu » (résultats identiques au mois ouvert, testé).
- Défiger puis refiger redonne exactement le même figement. Les anciens figements (sans montants) restent lisibles avec leur marge estimée.

### 2. Import d'un nouveau classeur de marge
- Avant toute écriture : récapitulatif (mis à jour, inchangés, nouveaux, renommés, disparus, liaisons perdues, marges saisies à la main conservées ou perdues) avec « Importer » et « Annuler ».
- Au moment de confirmer, les mois qui ont des ventes et ne sont pas figés sont figés avec l'ancienne carte (phrase affichée dans la fenêtre, aucun réglage), puis la nouvelle carte s'applique aux mois ouverts.
- Un produit renommé de façon évidente (un seul produit disparu lui correspond et lui seul, mêmes règles de contenance, sans alcool et enfant) garde sa liaison et son identifiant. Sinon le produit est ajouté sans liaison et ses ventes passent par les propositions de rapprochement.
- Une marge saisie à la main sur un produit qui reste est conservée (et listée) ; sur un produit disparu elle est listée comme perdue.
- Tout est calculé avant la première écriture : en cas d'erreur, rien n'est modifié.

### 3. Import de caisse sur un mois déjà rempli
- Les mois n'ont pas d'année : « Novembre contient déjà des ventes. Les remplacer ? », avec les ventes et le total HT de l'ancien et du nouveau fichier ; « Oui, remplacer » ou « Annuler ». Rien n'est écrit avant le « Oui ».
- Mois figé dans le taux de prise : la confirmation le défige (il utilise alors la carte actuelle).
- Total du nouveau fichier à plus de 10 % du CA HT saisi du mois : avertissement dans la même fenêtre, sans blocage.
- Le contenu importé est stocké tel quel : Calcul production et Mise en place (qui lisent la colonne Nombre) ne changent pas, leurs fichiers ne sont pas modifiés.

### 4. Rejeu avant promotion (copie PROD en lecture seule)
- Thillois : 12 mois, 222 produits, aucun mois figé. Rejeu du rapprochement automatique mois après mois, en ouvrant décembre d'abord (mois par défaut) puis janvier à novembre ; l'ordre calendaire (janvier à décembre) donne exactement les mêmes 29 liaisons.
- 29 liaisons automatiques au total : les 27 déjà contrôlées (décembre) plus 2 :
  - mars : « Cheddar lover burger » ↔ « Cheddar lover burger » (libellé identique, prix cohérent) ;
  - octobre : « IGP Pays d'Oc Lys de Castellum Chardonnay 75cl » ↔ « Bouteille Castellum » (vin, 75 cl, prix cohérent).
  Aucune autre liaison dans les 10 autres mois ; 87 produits reliés sur 222 à la fin (58 enregistrés + 29).
- Saint-Thibault et Montévrain : somme de contrôle de toutes leurs lignes de `app_state` (clé, valeur, date) identique avant et après le rejeu (397 et 582 lignes ; Thillois 386 lignes également inchangé). Ils n'ont ni `takeRateBaseRows` ni import de caisse : aucune liaison automatique possible ; Montévrain a 1 mois figé, non touché.

### 5. Préparation de la promotion (réalisée : promu sur `main` le 15/12/2026 avec 8e1dd25)
- Écarts avec `main` : 19 commits, 29 fichiers (+2 894 / −109) : modèle de rapprochement, marge de caisse, figement, récapitulatif d'import, garde d'import de caisse, écrans Taux de prise (paramétrage et résultats), Paramètres (import de caisse), 10 scripts de test, docs. Aucune migration Supabase, aucune dépendance (package.json : scripts de test seulement).
- Risques : (1) novembre Thillois : fichier de caisse ~31 % au-dessus du CA HT saisi, l'avertissement s'affiche sur l'écran Résultats ; (2) premier réimport d'un classeur : les mois avec ventes sont figés (avec montants de caisse, donc marge de caisse conservée) ; (3) le défigeage à l'import de caisse passe par le cloud (sauvegarde différée de 2,5 s : ne pas quitter la page immédiatement) ; (4) classeur PE 2026 : lignes « Côtes-du-Rhône Belleruche » 15 cl et 75 cl semblent inversées (coût et prix), à corriger dans le classeur.
- Données écrites à la première ouverture en PROD : seulement `takeRateBaseRows` de Thillois, à la première ouverture de l'écran de paramétrage (29 liaisons ajoutées sur les lignes sans liaison, aucune liaison existante modifiée). Rien d'autre : pas de figement, pas de changement de `prepImportsByMonth`, aucune écriture sur Saint-Thibault ni Montévrain (aucune ligne du taux de prise).
- Retour arrière : avant promotion, sauvegarder `takeRateBaseRows` de Thillois PROD (copie JSON) ; après promotion, le restaurer remet les 58 liaisons d'origine. Code : revenir au commit `main` d'avant (promotion précédente `a280bdb`+), ou `git revert` du merge, redéploiement Vercel ; aucune migration à défaire.

### 6. Taux de prise : colonne facultative « Libellé caisse » du classeur de marge
- 5e colonne `Famille | Produit | CR | PV TTC | Libellé caisse` (en-tête reconnu sans accents ni casse, jamais prise pour la colonne Produit). Une cellule = un ou plusieurs libellés de vente séparés par ` ; `.
- Cellule remplie : les libellés remplacent les liaisons du produit ; un libellé donné par le classeur est retiré de tout autre produit qui le portait. Cellule vide ou colonne absente : comportement inchangé (sauf ce retrait). Un libellé absent des ventes du mois est conservé sans erreur.
- Comparaison : même clé que celle des ventes (`normalizeTakeRateKey` : casse, espaces, accents perdus par la caisse), aucun rapprochement approximatif ajouté. Un même libellé sur deux produits du classeur : import refusé avant toute écriture, avec un message nommant les produits.
- Une liaison enregistrée n'est jamais proposée « à confirmer » (les propositions ne concernent que les produits sans liaison) : une liaison du classeur est donc confirmée même si le prix diffère. Les alertes « à vérifier » sur les liaisons déjà enregistrées (nom court, doublon) restent inchangées.
- Récapitulatif avant import : liaisons ajoutées (libellés nouveaux sur un produit), remplacées (anciennes liaisons abandonnées), retirées (libellés pris à un produit sans cellule) + détail par produit. Annuler n'écrit rien. Mois figés : snapshot de l'ancienne carte inchangé.
- Fichiers : `takeRateMarginParser.js`, `takeRateMarginImportPlan.ts`, `TakeRateMarginImportDialog.tsx`, `TakeRatePage.tsx`, tests `test-margin-parser` et `test-take-rate-margin-import`. Aucun calcul de marge modifié, aucune migration. Testé dans le navigateur sur TEST (import avec colonne « Libellé caisse » validé) avant la promotion. Promu sur `main` le 15/12/2026 : commit 8e1dd25 (731905b inclus), déploiement PROD dpl_FpJcTVaM5dGv827HCMgVesEN9AQk READY. Retour arrière : dpl_GHMbbiWVXjoYdiYf7GY5XFg2Udj9 (a280bdb).

## Refonte Trame commande, lot 4 (19/12/2026, TEST)

Retour à la trame d'avant, suppression de l'ancien enregistrement, corrections du contrôle à l'écran. Détail :
`docs/REFONTE_TRAME_COMMANDE_PLAN.md` §16 et §17. `npm run verify` vert. Aucun SQL. Rien sur `main`.

## Promotion de la refonte Trame commande (20/12/2026)

Refonte de la page Trame commande promue sur `main` le 20/12/2026 après validation de Nicolas : commit d10bca2 (avance rapide depuis 8e1dd25), déploiement PROD dpl_819rEeuCYsaRASYMUiBX3kDr3bPC READY. Aucun SQL. Retour arrière du code : dpl_FpJcTVaM5dGv827HCMgVesEN9AQk (8e1dd25) ; les données supprimées par les nouveaux boutons ne reviennent pas avec ce retour.

## Taux de prise : filtre de catégories et sélecteur de période (23/12/2026, TEST)

Page « Taux de prise » : (1) un clic sur une catégorie isole celle-ci quand toutes sont actives, puis ajoute ou retire ; plus aucune active = retour à « toutes » ; bouton « Tout ». Même réglage stocké (`takeRateAnalysisView`). (2) Sélecteur de période (3 derniers mois par défaut, 6 derniers mois, année en cours, tout, du mois X au mois Y) qui pilote couverts, indicateurs, synthèse, courbe et marges. Au-delà de 6 mois : colonnes compactes, défilement horizontal, première colonne et Tendance / Moyenne / Évol. figées. Courbe en barres jusqu'à 3 mois, en ligne au-delà. Aucun calcul, aucune règle d'exclusion ni marge modifiés. `npm run verify` vert. Aucun SQL. Rien sur `main`. Note : le « §16 » du plan de refonte Trame commande ne concerne pas cette page ; la mise à jour est faite ici.

## Taux de prise : simplification visuelle maximale (26/12/2026, TEST)

Affichage uniquement, aucun calcul modifié : titre + sélecteur de période, un chiffre clé (articles par couvert du dernier mois, évolution, moyenne), ligne « Couverts saisis : x mois sur y » avec « modifier », tableau unique « Synthèse par catégorie » (mois abrégés, « Taux en % », Moy., Évol. ▲/▼, ligne Total en articles par couvert, sans Tendance), dépliage d'une seule catégorie à la fois (produits + courbe), liens « Marge et produits à suivre » (replié) et « Détail par produit ». Supprimés de l'affichage : 4 cartes, pastilles « Catégories comptées » et « Tout », bloc courbe séparé. Le réglage d'exclusion stocké (`takeRateAnalysisView`) est conservé sans contrôle visible. `npm run verify` vert. Aucun SQL. Rien sur `main`.

## Taux de prise : page compréhensible seule, plats exclus (27/12/2026, TEST)

Plats (Bœuf, Burger, Poisson, Ribs et co, Salade, Tartines, Menu) exclus d'office du tableau, du total et du chiffre clé via le mécanisme `excludedCategories` existant, sans réglage visible (comparaison sans accents ni casse, seules les catégories existantes sont retenues) ; ils restent dans « Détail par produit », et la section repliée « Marge et produits à suivre » garde son calcul d'avant. Phrase d'explication sous le titre ; chiffre clé « En [mois], pour 100 couverts » (même valeur ×100) ; badges « En baisse ce mois-ci » (évolution déjà calculée) ; première colonne « Pour 100 couverts », ligne « Total articles », ligne « Lecture » ; dépliage : produits du moins au plus vendu, « ▼ à pousser » sur le plus faible (au moins 2 produits), puis courbe. Aucune formule modifiée. `npm run verify` vert. Aucun SQL. Rien sur `main`.

## Taux de prise : clarté pour débutants (28/12/2026, TEST)

Affichage uniquement : plus de « % » ni de « pt » sur la page principale (les marges, dans la section repliée, gardent leur « % »), mois complets (abrégés si période > 6 mois), colonnes « Moyenne » (des mois saisis) et « Évolution » (vs mois précédent), « (1 couvert = 1 client à table) », période « Choisir les mois… », ligne « Période » et saisie des couverts manquants en orange sur la page (même enregistrement), titre « À surveiller : en recul depuis [mois] », dépliage : courbe d'abord (au moins 3 mois avec données), 5 produits en recul max (« Aucune vente en … » si arrêt), « Voir tous les produits », « Afficher les produits sans vente », « ▼ à pousser » supprimé, chevron 16 px qui tourne, ligne entière cliquable. Aucune formule modifiée. `npm run verify` vert. Aucun SQL. Rien sur `main`.

## Taux de prise : simplification et ton humain (29/12/2026, TEST)

Affichage uniquement, aucune formule modifiée : rangée du haut (carte chiffre clé + carte phrase de synthèse construite à partir des écarts déjà calculés, ton neutre, positif d'abord), deuxième rangée « En progression » / « En retrait par rapport à [mois] » (pastilles cliquables qui déplient et font défiler jusqu'à la catégorie, 4 maximum), tableau réduit au dernier mois + Évolution avec « Voir tous les mois » (total dans les deux vues, défilement et colonne figée au-delà de 6 mois), phrase en tête de catégorie dépliée. Ancien bloc « À surveiller » supprimé. `npm run verify` vert. Aucun SQL. Rien sur `main`.
