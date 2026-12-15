# Gestion Commandes (Cockpit)

Application web de gestion des commandes pour les restaurants Hippopotamus et Au Bureau. Elle sert à passer les commandes fournisseurs, importer les inventaires et les ventes, calculer les ratios de vente par couvert, suivre le coût matière et le taux de prise, et retrouver les manuels opératoires et les allergènes.

L'application est **multisite** : chaque restaurant (`hippo_thillois`, `hippo_st_thibault`, `au_bureau_montevrain`) a ses propres données, séparées par un identifiant `site_id`.

## Technologies

React 19, TypeScript, Vite, Supabase (base de données, comptes, droits), Vercel (hébergement et fonctions serveur pour la gestion des comptes), `xlsx` et `papaparse` pour les fichiers tableur et CSV, `pdfjs-dist` et `tesseract.js` pour la lecture des trames PDF, Recharts pour les graphiques.

## Lancer en local

```powershell
npm install
npm run dev
```

La commande `npm run verify` lance toute la vérification : types, tests, contrôles de sécurité et de migrations, construction et recherche de secrets. Elle doit être verte avant tout déploiement.

## Variables d'environnement

Liste des variables, sans valeur dans le dépôt :

- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_ID`, `VITE_APP_ENV` : visibles dans le navigateur ;
- `SUPABASE_SERVICE_ROLE_KEY`, `APP_BASE_URL` : serveur uniquement. La clé `SUPABASE_SERVICE_ROLE_KEY` ne doit **jamais** être exposée côté navigateur.

## Deux environnements séparés

| | Branche | Projet Vercel | Base |
|---|---|---|---|
| TEST | `codex-setup-staging-workflow` | `gestion-commande-test` | Supabase TEST |
| PRODUCTION | `main` | `gestion-commandes-doquet` | Supabase PROD |

Toute modification est faite et validée sur TEST avant d'aller sur `main`. La marche à suivre complète est dans [docs/PROCEDURE_TEST_PUIS_PROD.md](docs/PROCEDURE_TEST_PUIS_PROD.md).

## Organisation du dépôt

- `src/` : l'application (pages, composants, état, calculs) ;
- `dashboard_cm/` : interface de la page Coût matière ;
- `api/` : fonctions serveur Vercel (gestion des utilisateurs) ;
- `supabase/` : migrations actives, retours arrière, diagnostics en lecture seule, archives ;
- `scripts/` : tests automatiques et contrôles lancés par `npm run verify` ;
- `docs/` : documentation (voir l'index) ;
- `TEST_ENVIRONMENT_CHANGELOG.md` : journal des commits TEST et des promotions ;
- `AGENTS.md` : règles de travail obligatoires.

## Documentation

Tout est listé dans [docs/README.md](docs/README.md). Pour démarrer :

- [Architecture](docs/ARCHITECTURE.md) : comment l'application est construite ;
- [Règles du ratio](docs/REGLES_RATIO.md) : Prêt, À vérifier, conversion, réimport ;
- [Procédure TEST puis PROD](docs/PROCEDURE_TEST_PUIS_PROD.md) : branche, vérification, promotion, retour arrière ;
- [Sauvegarde](docs/SAUVEGARDE.md) : file de sauvegarde et protection de la base ;
- [Supabase](docs/SUPABASE.md) et [baseline des migrations](docs/BASELINE_SUPABASE_2026.md) ;
- [Tests manuels](docs/TESTS_MANUELS.md) : checklist avant production.

## Règles à retenir

- Ne jamais modifier `main` avant la validation de la version TEST.
- Ne jamais mettre les clés de la production dans le projet TEST, ni l'inverse.
- Toute migration Supabase est versionnée, testée sur TEST et accompagnée d'un retour arrière.
- Aucune suppression de données sans sauvegarde préalable et validation explicite.
