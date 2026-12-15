# Documentation : index

Commencer par les quatre pages « pour comprendre », puis aller chercher le détail dans le reste. Les documents historiques sont conservés dans `archives/` (rien n'a été supprimé).

## Pour comprendre l'application

- [ARCHITECTURE.md](ARCHITECTURE.md) : comment l'application est construite, où sont les données, qui a le droit de faire quoi.
- [REGLES_RATIO.md](REGLES_RATIO.md) : les règles de Calcul vente ratio (ratio, Prêt, À vérifier, conversion, réimport, Annuler, déplacement d'un nom).
- [PROCEDURE_TEST_PUIS_PROD.md](PROCEDURE_TEST_PUIS_PROD.md) : la marche à suivre pour toute modification, de la branche de travail à la production, avec le retour arrière.
- [SAUVEGARDE.md](SAUVEGARDE.md) : file de sauvegarde, comportement en cas de panne, protection de la base.

## Suivi du chantier qualité

- [FEUILLE_DE_ROUTE_QUALITE_2026.md](FEUILLE_DE_ROUTE_QUALITE_2026.md) : les lots et le pourcentage d'avancement.
- [SUIVI_QUALITE_2026.md](SUIVI_QUALITE_2026.md) : l'avancement détaillé, étape par étape, et le backlog.
- `../TEST_ENVIRONMENT_CHANGELOG.md` : journal de chaque commit TEST et de chaque promotion en production.
- `../AGENTS.md` : règles de travail obligatoires pour les agents de code.

## Environnements, base de données, déploiement

- [DEPLOIEMENT.md](DEPLOIEMENT.md) : variables Vercel et garde-fous (la marche à suivre à jour est dans la procédure ci-dessus).
- `../STAGING_SETUP.md` : mise en place de la version TEST.
- [SUPABASE.md](SUPABASE.md) : variables Supabase, séparation TEST et PROD, règles avant SQL en production.
- [BASELINE_SUPABASE_2026.md](BASELINE_SUPABASE_2026.md) : les migrations de référence, l'ordre de passage et les retours arrière.
- [INVENTAIRE_SCHEMA_SUPABASE_2026.md](INVENTAIRE_SCHEMA_SUPABASE_2026.md) : liste des tables et fonctions Supabase au 19 juillet 2026.
- [MULTISITE.md](MULTISITE.md) : isolation des données par restaurant (`site_id`).

## Règles métier par page

- [RAPPROCHEMENT_AUTOMATIQUE_VENTE_RATIO.md](RAPPROCHEMENT_AUTOMATIQUE_VENTE_RATIO.md) : alias, rapprochement automatique, reprise d'historique à l'enregistrement d'une trame.
- [VENTE_RATIO_ETATS_LIAISON.md](VENTE_RATIO_ETATS_LIAISON.md) : couleurs et compteurs des états de liaison.
- [DEPLACEMENT_CARTES_VENTE_RATIO.md](DEPLACEMENT_CARTES_VENTE_RATIO.md) : glisser-déposer des cartes.
- [SAUVEGARDE_GRANULAIRE_VENTE_RATIO.md](SAUVEGARDE_GRANULAIRE_VENTE_RATIO.md) : un enregistrement par produit.
- [TRAMES_COMMANDE_MODIFICATIONS_AUTOMATIQUES.md](TRAMES_COMMANDE_MODIFICATIONS_AUTOMATIQUES.md) : quand une trame modifie les produits.
- [ROBUSTESSE_LECTURE_TRAMES_PDF_2026.md](ROBUSTESSE_LECTURE_TRAMES_PDF_2026.md) : lecture des trames PDF par quadrillage.
- [ALERTES_ANOMALIES_COMMANDES.md](ALERTES_ANOMALIES_COMMANDES.md) : triangle orange sur les lignes de commande.
- [NAVIGATION_CHAMPS_COMMANDE.md](NAVIGATION_CHAMPS_COMMANDE.md) : passage d'une ligne à l'autre au clavier.
- [AVERTISSEMENT_HORS_CONNEXION.md](AVERTISSEMENT_HORS_CONNEXION.md) : message quand la connexion est perdue.
- [SYNCHRONISATION_SAUVEGARDES.md](SYNCHRONISATION_SAUVEGARDES.md) : chantier de juillet 2026 sur la sauvegarde fiable (la page SAUVEGARDE.md en est la version à jour).

## Sécurité

- [SECURITE_IMPORTS_UTILISATEURS.md](SECURITE_IMPORTS_UTILISATEURS.md) : contrôles des fichiers importés et exportés.
- [SECURITE_NAVIGATEUR.md](SECURITE_NAVIGATEUR.md) : en-têtes HTTP et politique de contenu.
- [SECURITE_PROXY_SUPABASE.md](SECURITE_PROXY_SUPABASE.md) : suppression du proxy générique d'authentification.

## Tests

- [TESTS_MANUELS.md](TESTS_MANUELS.md) : checklist à faire sur TEST avant production.
- [TESTS_SYNCHRONISATION_NAVIGATION.md](TESTS_SYNCHRONISATION_NAVIGATION.md) : tests automatisés de synchronisation et de navigation (juillet 2026).

## Archives (historique, ne plus s'y fier pour l'état actuel)

Dans `archives/` :
- `DECOUPAGE_*` (7) et `CLOTURE_DECOUPAGE_SYNCHRONISATION_CLOUD.md` : comptes rendus du découpage de la synchronisation cloud (juillet 2026).
- `TAUX_PRISE_*` (8) : comptes rendus des sécurisations du taux de prise (juillet 2026).
- `CORRECTION_*` (3) : corrections ponctuelles (calendrier mobile, import Domafrais, liaisons exactes du ratio).
- `VALIDATION_*` (3) : preuves de validation de la baseline Supabase et de la sécurité RLS.
- `AUDIT_SECURITE_RLS.md`, `CONSOLIDATION_SECURITE_RLS.md` : anciens audits RLS, remplacés par la baseline.
- `REFERENCE_INITIALE_QUALITE_2026.md` : état de départ du chantier qualité au 18 juillet 2026.
- `SECURITE_ASSISTANT_IA.md` : l'assistant IA a été retiré du code ; ce document n'a plus d'objet.
- `README_REFACTORING.md`, `MIX_PRODUIT_README.md` : notes de mars et avril 2026 sur d'anciens découpages.
