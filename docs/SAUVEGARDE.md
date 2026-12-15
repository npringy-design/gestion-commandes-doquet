# Sauvegarde des données

Cette page répond à deux questions : comment l'application enregistre ce que l'on saisit, et comment protéger la base elle-même. Elle a été relue contre le code (décembre 2026).

## 1. Ce que fait l'application quand on saisit

Chaque modification est envoyée à Supabase. L'indicateur en bas d'écran dit où elle en est :

| Message | Sens |
|---|---|
| Sauvegarde en cours… | la modification attend son envoi ou la réponse de Supabase |
| Sauvegardé | Supabase a **confirmé** l'écriture (jamais affiché avant la réponse) |
| Sauvegarde en attente — nouvel essai automatique | Supabase n'a pas confirmé ; la modification est gardée sur l'appareil |
| Erreur de sauvegarde — gardez cette page ouverte | la modification n'est confirmée ni sécurisée localement |

### La file d'attente locale

Toute écriture qui échoue reste dans une file, dans le navigateur de l'appareil (`localStorage`). La file est séparée **par environnement et par site** : une écriture faite sur TEST n'est jamais rejouée sur la PROD, ni d'un restaurant à l'autre. Le code est dans `src/utils/reliableSaveQueue.ts`.

La file est rejouée automatiquement :
- **toutes les 30 secondes** tant qu'elle n'est pas vide (utile quand Supabase est en maintenance alors qu'internet fonctionne) ;
- au chargement de l'application, au retour de la connexion, au retour sur l'onglet ;
- quand la page passe en arrière-plan ou se ferme (si le navigateur le permet).

La file garde aussi les **suppressions** de lignes de commande : une suppression est rejouée jusqu'à confirmation, on ne laisse donc pas de ligne orpheline.

### Les protections

- **Alerte à la fermeture** : si des modifications ne sont pas encore confirmées, le navigateur demande confirmation avant de fermer l'onglet.
- **Pas d'écrasement par une vieille valeur** : avant de rejouer une écriture, l'application compare son horodatage à celui du serveur. Si le serveur a déjà une modification plus récente, la version du serveur est conservée (règle « la dernière écriture gagne »).
- **Saisie bloquée pendant le chargement** : tant que les données du cloud ne sont pas chargées, les pages qui peuvent écrire sont inertes avec le message « Chargement… ». Les pages sans saisie (accueil, tutoriels, fournisseurs, gestion des utilisateurs, tableau de bord) restent utilisables. Cela évite une saisie « mémorisée » mais jamais envoyée.
- **Écriture fine** : les commandes sont enregistrées ligne par ligne (`order_line_states`) et les produits de Calcul vente ratio un par un (`ratioProduct:<id>`), donc deux personnes qui modifient des produits différents ne s'écrasent pas.

### Que faire quand Supabase ne répond pas (maintenance, panne)

1. Garder la page ouverte : le message « Sauvegarde en attente » est normal.
2. Ne pas vider les données du navigateur : la file y est stockée.
3. Aucune action nécessaire : l'envoi reprend seul toutes les 30 secondes. Vérifier que « Sauvegardé » revient.
4. Si on doit fermer malgré l'alerte, la modification reste sur cet appareil. Elle sera envoyée à la prochaine ouverture de l'application, avec le même navigateur, le même environnement et le même site. Elle n'est pas visible sur les autres appareils d'ici là.

Limite connue : si Supabase ne répond pas du tout à l'ouverture, aucun délai maximum n'est prévu avant le déblocage des pages qui écrivent (elles restent bloquées jusqu'à l'échec de la requête).

## 2. Protéger la base elle-même

- L'application **n'a pas de fonction d'export complet des données**. Les exports de l'appli sont des fichiers tableur ciblés (protégés contre l'injection de formules, voir `docs/SECURITE_IMPORTS_UTILISATEURS.md`), pas des sauvegardes.
- **Avant tout SQL ou toute migration en PROD** : faire l'export manuel décrit plus bas, et vérifier qu'il est exploitable. Même règle avant toute suppression de données (nettoyage de clés, de marqueurs, de tables).
- **Restauration** : si un problème vient des données, ne plus rien modifier en PROD et restaurer à partir du dernier export manuel (voir plus bas ; il n'y a pas de sauvegarde automatique). Si le problème vient d'un déploiement, rétablir le déploiement Vercel précédent (voir `docs/PROCEDURE_TEST_PUIS_PROD.md`).
- **La production n'a aucune sauvegarde automatique** : le projet Supabase de production est sur l'offre gratuite (Free), qui n'en comprend pas. La seule sauvegarde est l'**export manuel** décrit ci-dessous. Sans export récent, une donnée perdue ou écrasée en PROD ne peut pas être restaurée.

### Export manuel avant une promotion qui touche aux données

À faire **avant chaque promotion** qui touche aux données (migration, nettoyage, suppression, changement de format de stockage) et avant tout SQL en PROD.

1. Ouvrir le tableau de bord Supabase du projet de **production** (pas celui de TEST).
2. Aller dans « Table Editor », ouvrir la table `app_state`, puis utiliser l'export de la table et choisir CSV.
3. Refaire la même chose pour la table `order_line_states` (elle contient les lignes de commande : stock, livraison à venir, stock cible, conditionnement, marge, commande réelle).
4. Ranger les deux fichiers dans OneDrive, dossier `Documents > sauvegardes-prod`, avec la date dans le nom (par exemple `app_state_PROD_2026-12-15.csv` et `order_line_states_PROD_2026-12-15.csv`).
5. Vérifier que chaque fichier s'ouvre et que son nombre de lignes correspond à celui affiché dans le tableau de bord. Noter ce contrôle dans le changelog avec la promotion.

Limites à connaître : cet export couvre les données métier de ces deux tables. Il ne couvre ni les comptes utilisateurs, ni les manuels opératoires et allergènes, ni la structure de la base (qui est dans `supabase/migrations/`). La restauration à partir d'un CSV est une opération manuelle et délicate, à préparer sur TEST avant d'en avoir besoin.
- Une table `site_backups` existe en PROD mais elle est vide et **aucun code ne l'utilise** : ce n'est pas un mécanisme de sauvegarde actif.

## 3. Où est le code

`src/utils/reliableSaveQueue.ts` (file), `src/hooks/useReliableSaveLifecycle.ts` (états, alerte de fermeture), `src/hooks/pendingSaveRetryModel.ts` (nouvel essai), `src/components/cloudLoadingGateModel.ts` (blocage au chargement), `src/components/SyncStatusIndicator.tsx` (messages), `src/utils/supabase.ts` (écritures). Tests : `test-save-reliability`, `test-save-lifecycle`, `test-reliable-sync`, `test-order-line-sync`.

Historique des chantiers : `docs/SYNCHRONISATION_SAUVEGARDES.md` et `docs/archives/` (documents de découpage).
