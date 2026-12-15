# Architecture d'ensemble

Cette page explique comment l'application est construite. Elle a été relue contre le code (décembre 2026).

## En une phrase

Une application web (React, TypeScript, Vite) hébergée sur Vercel, qui lit et écrit ses données dans Supabase. Chaque restaurant (« site ») a ses propres données.

## Les trois blocs

1. **Le navigateur** (dossier `src/`) : toutes les pages et tous les calculs.
2. **Supabase** (dossier `supabase/`) : la base de données, les comptes utilisateurs et les droits d'accès.
3. **Quelques fonctions serveur Vercel** (dossier `api/`) : uniquement la gestion des comptes (créer, lister, modifier, désactiver, supprimer un utilisateur, valider un changement de mot de passe). Elles seules utilisent la clé secrète Supabase (`SUPABASE_SERVICE_ROLE_KEY`). Cette clé ne doit jamais être dans le navigateur.

## Comment l'écran est construit

- `src/main.tsx` démarre l'application, `src/App.tsx` assemble les gardes (bandeau TEST, connexion réseau, anomalies de commande, indicateur de sauvegarde).
- `src/hooks/useAppState.ts` porte l'état commun à toutes les pages : produits, stocks, imports, mois, fournisseurs. Les autres fichiers de `src/hooks/` s'occupent du chargement depuis Supabase, de la sauvegarde, de la file d'attente et du temps réel.
- `src/components/AppRouter.tsx` choisit la page à afficher. Il n'y a pas d'adresse par page : la page courante est une valeur interne (`view`).
- Les pages sont dans `src/pages/`. Les vues : accueil, fournisseurs, commande fournisseur, trame de commande, calcul vente ratio, statistiques (imports), prévisions journalières, fiche de préparation, calcul production, taux de prise, mix produit, coût matière, paramètres fournisseurs, gestion des utilisateurs, tableau de bord administrateur, tutoriels.
- Les calculs et règles métier sont dans `src/utils/` (par exemple `ratioReadiness.ts`, `ratioImportMatching.ts`, `csvHelpers.ts`). Chaque règle importante a un test dans `scripts/`.
- Le dossier `dashboard_cm/` contient l'interface de la page Coût matière.

## Les sites (restaurants)

- Trois sites sont déclarés dans `src/constants.ts` : `hippo_thillois`, `hippo_st_thibault`, `au_bureau_montevrain`.
- Le site courant vient de la variable `VITE_SITE_ID` (ou du choix fait à l'écran pour les comptes qui ont plusieurs sites). Par défaut : `hippo_thillois`.
- Toute donnée métier est rangée avec son `site_id`. Une donnée d'un site n'est jamais écrite sur un autre. Voir aussi `docs/MULTISITE.md`.

## Les données dans Supabase

| Table | Rôle |
|---|---|
| `app_state` | Presque toutes les données métier, sous forme « site + nom de clé + valeur ». Exemples de clés : `covers`, `inventory`, `salesHtByMonth`, `costMatterByMonth`, `supplierConfigs`, `orderTemplateRows`, `orderTemplatesBySupplier`. |
| `order_line_states` | Une ligne par produit et par site : stock, livraison à venir, stock cible, conditionnement, marge, commande réelle. Elle est mise à jour en temps réel entre appareils. |
| `profiles`, `user_site_access` | Comptes, rôle et sites autorisés. |
| `fiches_manuels`, `fiches_operatoires`, `allergenes_documents`, `allergenes_plats` | Manuels opératoires et allergènes (recherche de l'accueil). |

Les produits de Calcul vente ratio sont enregistrés **un par un** dans `app_state` : une clé `ratioProduct:<identifiant>` par produit, et une clé `ratioProductOrder` pour l'ordre d'affichage. Un produit supprimé laisse un marqueur « supprimé » sur sa clé, pour que l'ancien bloc `products` (encore lu pour compatibilité) ne le fasse pas réapparaître. Détails : `docs/SAUVEGARDE_GRANULAIRE_VENTE_RATIO.md`.

Toutes les tables ont la sécurité par ligne (RLS) activée. Le schéma et les retours arrière sont dans `supabase/migrations/` et `supabase/rollbacks/`. Les anciens scripts sont archivés dans `supabase/legacy/` et ne se rejouent plus. Voir `docs/BASELINE_SUPABASE_2026.md`.

## Droits des utilisateurs

Six rôles, du plus fort au plus faible : `super_admin`, `global_admin`, `director`, `manager_plus`, `manager`, `commande`. Les droits par page sont dans `src/lib/permissions.ts` (par exemple, seuls les directeurs et au-dessus règlent les fournisseurs). Les droits sont aussi contrôlés côté Supabase (RLS) et côté `api/`.

## Temps réel

Le navigateur écoute les changements de `app_state` (pour le site courant) et de `order_line_states`. Deux personnes sur le même fournisseur voient donc les modifications de l'autre.

## Sauvegarde

Voir `docs/SAUVEGARDE.md`.

## Deux environnements

TEST (Vercel `gestion-commande-test`, Supabase TEST) et PRODUCTION (Vercel `gestion-commandes-doquet`, Supabase PROD), toujours séparés. Voir `docs/PROCEDURE_TEST_PUIS_PROD.md`.

## Vérification automatique

`npm run verify` enchaîne la vérification des types, une cinquantaine de tests, les contrôles de sécurité et de migrations, la construction de l'application et la recherche de secrets. La même vérification tourne sur GitHub à chaque envoi (`.github/workflows/verify.yml`).
