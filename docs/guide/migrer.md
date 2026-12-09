# Migrer avec un agent

Aucune recommandation de cette partie n'est encore mesurée : les runs de la campagne n'ont pas encore été mesurés. Les faits mesurés s'ajouteront ici, lus par le générateur dans les résultats de la campagne.

## Préparer ce que l'agent reçoit

{#migrer-copie-expurgee · observé · environnement · docs/formation/journal/125-copie-expurgee-legacy-candidat-essai.md}
Donnez à l'agent une copie de l'application d'origine dont les secrets et les données personnelles ont été retirés par un script testé, et relisez cette copie avant de la lui confier.

## Garder la trace de ce que l'agent a produit

{#migrer-sortie-brute · observé · migration · docs/formation/retros/etape-4.md#règles-adoptées-pendant-létape ; docs/formation/journal/126-premier-candidat-essai-claude.md}
Versionnez la sortie de l'agent telle qu'il l'a rendue, puis chaque correction humaine dans un commit à part : on distingue ainsi ce que l'agent a produit seul.

## Pistes

{#migrer-inventaire-des-regles · piste · cadrage · docs/specs/06-campagne-as-is.md#hors-périmètre}
Donner à l'agent un inventaire des règles de l'application d'origine avant la migration pourrait réduire les pièges qu'il laisse.

{#migrer-pile-executable · piste · cadrage · docs/specs/06-campagne-as-is.md#hors-périmètre}
Donner à l'agent une version exécutable de l'application d'origine pourrait lui permettre d'en préserver le comportement.
