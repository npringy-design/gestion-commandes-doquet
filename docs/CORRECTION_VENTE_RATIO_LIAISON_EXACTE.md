# Correction des liaisons exactes dans Calcul vente ratio

> Complété par `docs/RAPPROCHEMENT_AUTOMATIQUE_VENTE_RATIO.md` : la recherche
> approchée par mots forts n'existe plus dans Calcul vente ratio, et `searchName`
> peut désormais contenir plusieurs alias séparés par ` || `.

## Problème corrigé

Après une sélection manuelle dans l'import inventaire, le libellé choisi était
encore soumis à la recherche approchée. Plusieurs variantes proches pouvaient
donc être additionnées malgré une liaison exacte, par exemple des steaks de
grammages différents.

## Règle appliquée

- seules les lignes dont le libellé nettoyé correspond exactement à l'un des
  alias du produit sont additionnées (nettoyage : minuscules, sans accents,
  sans « -p », « hippo », « (surg) », « \*\*\* » ni codes d'opération ; grammage
  comparé sous forme normalisée) ;
- le calcul continue de lire `Conso Théorique Qté` ;
- le diviseur KG vers unités reste appliqué après la lecture ;
- il n'existe plus de recherche automatique par mots forts : un nom qui ne
  correspond à aucun alias n'est jamais rapproché silencieusement. Le
  rapprochement se fait à l'import avec confirmation (voir le document ci-dessus).

Les doublons portant exactement le même libellé restent additionnés, car ils
représentent le même produit dans l'import.

## Non-régression

Le test `scripts/test-ratio-import-mapping.mjs` reproduit le cas observé : la
liaison manuelle du steak 15 % VBF 100 g renvoie `30,2` et n'ajoute plus les
variantes 140 g et 210 g. Il protège aussi le diviseur, l'absence de recherche
approchée côté ratio et la valeur zéro liée.

## Périmètre

- aucun changement de formule de commande ;
- aucune donnée ou table Supabase modifiée ;
- aucun mois figé recalculé automatiquement ;
- correction limitée à la lecture en direct des imports inventaire et aux
  prochains figements.
