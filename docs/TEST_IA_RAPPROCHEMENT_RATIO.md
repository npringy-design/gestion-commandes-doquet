# Test : suggestions IA pour le rapprochement Calcul vente ratio

Statut : **test réservé à un seul compte, projet Supabase TEST uniquement.** Rien en
production tant que le test n'est pas validé.

## Principe

Pour les libellés d'inventaire **non retrouvés par le mécanisme d'alias** (`searchName`),
un bouton « Suggestions IA » propose un produit de la trame, un niveau de confiance et,
si déductible, un diviseur kg → unité. Rien n'est lié sans clic.

- ✓ : même chemin que « C'est celui-ci » (`addRatioAlias`) : le libellé est ajouté à
  `searchName`, donc retrouvé le mois suivant sans IA. Le diviseur proposé n'est appliqué
  que si l'import est au kilo et que le produit n'a pas de diviseur (case décochable).
- ✗ : la suggestion est écartée (rien n'est mémorisé).
- Liste déroulante : lier le libellé à un autre produit à relier.
- Échec, délai dépassé ou crédits épuisés : message clair, la liaison manuelle reste inchangée.

## Architecture

- `supabase/functions/suggest-ratio-links/` (Edge Function, `verify_jwt = true`) :
  - JWT vérifié auprès de Supabase Auth (401 sinon) ;
  - 403 pour tout utilisateur différent du secret `AI_TEST_USER_ID` ;
  - clé Anthropic dans le secret `ANTHROPIC_API_KEY`, jamais côté front ;
  - modèle `claude-haiku-5-5`, délai de 40 s, 100 libellés maximum par appel ;
  - reçoit uniquement libellés non liés + produits (référence locale `P1…`, nom,
    conditionnement) : ni site, ni identifiant interne ;
  - réponse validée (libellés et références connus, une proposition par libellé).
- `src/utils/aiLinkSuggestions.ts` : lots de 100 libellés envoyés l'un après l'autre.
- `src/components/AiSuggestionsPanel.tsx` + `RatiosPage.tsx` : panneau visible seulement si
  `VITE_AI_TEST_USER_ID` est défini **et** égal à l'utilisateur connecté **et** si la fonction
  répond (sonde `whoami`, sans appel Anthropic). Sans la variable : aucun bouton, aucun appel.
- `api/ai-assistant.ts` n'est pas modifié ; les autres utilisateurs ne voient aucun changement.

## Mise en place sur TEST (projet `alkzxzvrqhswvuwaohyj`)

1. Identifiant : dashboard TEST → Authentication → Users → colonne « User UID » de votre compte
   (l'UUID du projet TEST, différent de celui de la production).
2. Secrets : dashboard TEST → Edge Functions → Secrets (ou Project Settings → Edge Functions),
   ajouter `AI_TEST_USER_ID` et `ANTHROPIC_API_KEY`. En ligne de commande :
   `supabase secrets set AI_TEST_USER_ID=<uuid> ANTHROPIC_API_KEY=<clé> --project-ref alkzxzvrqhswvuwaohyj`
3. Vercel (projet `gestion-commande-test`) : variable `VITE_AI_TEST_USER_ID=<uuid>` (non secrète),
   puis redéploiement.

## Retour arrière

Supprimer la fonction `suggest-ratio-links` du projet TEST et la variable `VITE_AI_TEST_USER_ID` :
le panneau disparaît, aucune donnée n'est modifiée par la fonction elle-même.
