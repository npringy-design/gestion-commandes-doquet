# Procédure : TEST d'abord, puis PROD

Cette page est la procédure à suivre pour toute modification. Elle remplace les passages datés de `docs/DEPLOIEMENT.md` et `STAGING_SETUP.md` (qui restent pour le détail des variables). Elle a été relue contre `AGENTS.md`, `package.json`, `.github/workflows/verify.yml` et l'historique du changelog.

## Les deux environnements

| | TEST | PRODUCTION |
|---|---|---|
| Branche Git | `codex-setup-staging-workflow` | `main` |
| Projet Vercel | `gestion-commande-test` | `gestion-commandes-doquet` |
| Base Supabase | projet « Application commande Test » | projet de production |
| Variable `VITE_APP_ENV` | `staging` (bandeau `TEST` visible) | `production` (aucun bandeau) |

Règles absolues :
- Les clés de la PROD ne vont **jamais** dans le projet Vercel TEST, et inversement.
- La clé `SUPABASE_SERVICE_ROLE_KEY` reste côté serveur Vercel, jamais dans une variable `VITE_*`.
- On ne teste jamais une modification incertaine sur la PROD.
- On ne modifie pas `main` avant la validation de la version TEST.

## Étapes pour une modification

1. **Se synchroniser.** `git fetch origin`, puis vérifier que la branche locale n'est ni en retard ni divergée par rapport à `origin/codex-setup-staging-workflow`. Si elle a divergé : s'arrêter et resynchroniser.
2. **Lire le suivi** : `TEST_ENVIRONMENT_CHANGELOG.md`, `docs/FEUILLE_DE_ROUTE_QUALITE_2026.md`, `docs/SUIVI_QUALITE_2026.md`. Ne traiter que l'étape ouverte.
3. **Travailler sur la branche** `codex-setup-staging-workflow` (pas de nouvelle branche sans raison notée).
4. **Vérifier** : `npm run verify` doit être entièrement vert. Il est obligatoire avant chaque déploiement TEST et avant chaque promotion.
5. **Envoyer sur la branche.** Vercel construit alors la version TEST (le déploiement du projet de production pour cette branche est annulé : c'est normal).
6. **Faire valider.** Pour une étape visible, l'utilisateur la teste sur la version TEST et la valide explicitement. Une étape purement technique peut être promue après preuves automatisées, seulement si le suivi l'autorise. La checklist de `docs/TESTS_MANUELS.md` sert de guide.
7. **Documenter** dans le changelog : numéro du commit TEST, déploiement Vercel, résultat de `verify`, validation reçue.
8. **Promouvoir** (seulement après validation) : avancer `main` jusqu'au commit TEST validé (avance rapide, sans nouveau commit de fusion), puis laisser Vercel déployer la production. Relancer `npm run verify` avant.
9. **Contrôler la PROD** (voir ci-dessous).
10. **Noter la promotion** dans le changelog, avec le déploiement PROD et le point de retour arrière.

## Contrôle après promotion en PROD

1. Dans Vercel, le déploiement de production du projet `gestion-commandes-doquet` est `READY`.
2. Rapide : connexion, accueil, la fonction modifiée, **aucun bandeau TEST**.
3. **Contrôle d'absence d'écriture** : après environ 10 minutes sans aucune action de l'utilisateur, lire (sans rien modifier) la base PROD et vérifier qu'aucune écriture n'a eu lieu dans `app_state` ni `order_line_states` depuis la promotion (comparer la date de dernière écriture avec l'heure de la promotion). Une écriture sans action de l'utilisateur est un défaut à traiter avant tout autre travail.
4. Noter le résultat dans le changelog.

## Retour arrière

- **Si le problème vient du code** : dans Vercel, projet `gestion-commandes-doquet`, rétablir le déploiement de production précédent (retour instantané). Chaque promotion du changelog indique l'identifiant du déploiement précédent à rétablir. Ensuite, remettre `main` sur le commit précédent seulement après décision de l'utilisateur.
- **Si le problème vient des données** : ne plus rien modifier en PROD, restaurer à partir du dernier export manuel de `app_state` et `order_line_states` (voir `docs/SAUVEGARDE.md` : la PROD n'a pas de sauvegarde automatique).

## Modifications de base de données (migrations)

- Une migration est un fichier versionné dans `supabase/migrations/`, avec son retour arrière dans `supabase/rollbacks/`. Le contrôle `npm run check:supabase-migrations` (dans `verify`) interdit notamment une table sans sécurité par ligne et les droits `anon`.
- Ordre : essai local jetable, puis `supabase db push --dry-run` sur TEST, puis application sur TEST, vérification, **puis seulement** la PROD.
- Avant toute migration ou tout SQL en PROD : **export manuel vérifié de `app_state` et `order_line_states`** (voir `docs/SAUVEGARDE.md`), SQL relu par une personne, résultat validé sur TEST. Éviter `DROP` et `DELETE` sans sauvegarde vérifiée.
- Ne pas mélanger migration, mise à jour de dépendances, interface et refonte dans le même changement.
- Après la migration, contrôler les données critiques (`app_state`, `profiles`, accès aux sites, commandes).
- Une migration SQL du dépôt peut avoir un numéro de version différent sur TEST et sur PROD (historiques distants différents). Le détail est dans `docs/BASELINE_SUPABASE_2026.md`.

## Ce qui ne doit jamais arriver

- Une écriture de test dans la base PROD.
- Un secret dans le navigateur ou dans le dépôt (`npm run check:secrets` le contrôle).
- Une promotion sans `npm run verify` vert.
- Une suppression de données sans sauvegarde préalable et sans validation explicite.
