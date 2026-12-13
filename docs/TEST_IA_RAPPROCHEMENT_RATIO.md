# Test : suggestions IA pour le rapprochement Calcul vente ratio

Statut : **test réservé à un seul compte, projet Supabase TEST uniquement.** Rien en
production tant que le test n'est pas validé.

## Principe

Sens unique : pour chaque produit de la trame « à revoir » (bloc « À confirmer après l'import »),
le bouton « Chercher avec l'IA » cherche son libellé **parmi ceux de l'inventaire** (jamais l'inverse).
Rien n'est lié sans clic.

- Un libellé trouvé s'affiche comme un candidat de plus dans la carte du produit, en premier, marqué
  « IA », avec le même bouton « C'est celui-ci » (`addRatioAlias` : le libellé est ajouté à
  `searchName`, donc retrouvé le mois suivant sans IA). Aucun panneau séparé.
- Règles : conditionnement, variante et contenance identiques, sinon la carte affiche
  « Aucun libellé trouvé (IA) ». Seules les correspondances certaines (confiance haute) sont gardées.
  Plus de diviseur proposé.
- Échec, délai dépassé ou crédits épuisés : message clair, la liaison manuelle reste inchangée.

## Architecture

- `supabase/functions/suggest-ratio-links/` (Edge Function, `verify_jwt = true`) :
  - JWT vérifié auprès de Supabase Auth (401 sinon) ;
  - 403 pour tout utilisateur différent du secret `AI_TEST_USER_ID` ;
  - clé Anthropic dans le secret `ANTHROPIC_API_KEY`, jamais côté front ;
  - modèle `claude-sonnet-5-5`, délai de 40 s, 25 produits et 600 libellés maximum par appel ;
  - reçoit uniquement des produits à revoir (référence locale `P1…`, noms, conditionnement) et
    des libellés d'inventaire non liés : ni site, ni identifiant interne ;
  - réponse validée (produit et libellé connus à l'identique, une proposition par produit).
- `src/utils/aiLinkSuggestions.ts` : lots de 25 produits envoyés l'un après l'autre, avec la liste complète des libellés.
- `RatiosReviewPanel.tsx` + `RatiosPage.tsx` : bouton visible seulement si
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
le bouton disparaît, aucune donnée n'est modifiée par la fonction elle-même.
