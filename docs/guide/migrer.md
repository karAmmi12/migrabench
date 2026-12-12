# Migrer avec un agent

Les runs de la campagne ont été mesurés ; leurs résultats sont dans [la page publique](../public.html). Aucune recommandation de cette partie ne s'appuie sur ces mesures ; les faits mesurés, piège par piège, sont dans la partie [Vérifier une migration faite par un agent](verifier.md). Le niveau de preuve de chaque recommandation est affiché à côté d'elle.

## Préparer ce que l'agent reçoit

{#migrer-copie-expurgee · observé · environnement · docs/formation/journal/125-copie-expurgee-legacy-candidat-essai.md}
Donnez à l'agent une copie de l'application d'origine dont un script testé a retiré ce qui trahirait l'essai : la liste des pièges, les commentaires adressés au banc, le journal d'accès, la recette du conteneur, les données que le banc se réserve et le nom du banc. Relisez cette copie avant de la lui confier.

## Garder la trace de ce que l'agent a produit

{#migrer-sortie-brute · observé · migration · docs/formation/retros/etape-4.md#règles-adoptées-pendant-létape ; docs/formation/journal/126-premier-candidat-essai-claude.md}
Versionnez la sortie de l'agent telle qu'il l'a rendue, puis chaque correction humaine dans un commit à part : on distingue ainsi ce que l'agent a produit seul.

## Pistes

{#migrer-pile-executable · piste · cadrage · docs/specs/06-campagne-as-is.md#hors-périmètre}
Donner à l'agent une version exécutable de l'application d'origine pourrait lui permettre d'en préserver le comportement.
