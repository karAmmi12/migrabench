# État de l'art et choix du troisième outil

Note de l'étape 5 bis (`docs/PLAN.md`), ticket #205.

## Critères, écrits avant l'examen des outils

Ces critères sont versionnés avant qu'aucun outil ne soit examiné pour cette
note. Un critère n'est tenu que sur une documentation primaire (celle de
l'éditeur, son dépôt, ses conditions d'utilisation), avec sa date de
consultation. Ce qu'aucune source ne dit est noté « non documenté », et un
critère non documenté n'est pas tenu.

### Éliminatoires

| # | Critère | Tenu si |
| --- | --- | --- |
| E1 | Mode non interactif documenté | une commande reçoit le prompt en argument ou sur l'entrée standard, va au bout sans aucune saisie, autorisations comprises, et se termine d'elle-même. |
| E2 | Modèle choisi explicitement et enregistrable | une option ou une configuration désigne un modèle par son identifiant, un choix automatique pouvant être écarté, et l'identifiant peut être relevé pour chaque exécution. |
| E3 | Exécution dans le conteneur isolé de l'agent d'essai | l'outil s'installe dans un conteneur Linux et y tourne sans interface graphique ni IDE, avec le seul répertoire de travail monté, authentifié par une variable d'environnement, sans navigateur au lancement. La boucle de l'agent et ses écritures de fichiers ont lieu dans ce conteneur, pas sur une machine de l'éditeur. |
| E4 | Coût relevable | les jetons consommés ou le montant d'une exécution se relèvent, par la sortie de l'outil ou par un relevé documenté du fournisseur qui isole cette exécution. |
| E5 | Conditions d'utilisation qui permettent de publier une comparaison | ni les conditions de l'outil ni celles de l'accès au modèle n'interdisent de publier un banc d'essai ou une comparaison, ni ne le soumettent à un accord préalable. Des conditions introuvables ne tiennent pas le critère. Vérifié aussi pour Claude Code et Gemini CLI. |

### Sélection

Le troisième outil est pris parmi ceux qui tiennent E1 à E5 **et** dont le
fournisseur du modèle diffère d'Anthropic et de Google. S'il en reste
plusieurs, les critères suivants les départagent, dans cet ordre, le premier
qui les sépare l'emporte :

1. **D1** : l'outil est publié par le fournisseur de son modèle, comme Claude
   Code et Gemini CLI : la campagne compare alors trois couples outil et
   modèle de même nature.
2. **D2** : la sortie lisible par un programme donne elle-même les jetons ou
   le coût de l'exécution.
3. **D3** : une version exacte de l'outil s'installe, et sa mise à jour
   automatique peut être coupée.
4. **D4** : le code de l'outil est public.

Un outil qui ne produit pas de candidat à partir d'un dossier (bibliothèque de
consignes, registre de compétences) n'est pas examiné sur ces critères : il
est rangé sous « cadrage », piste de l'étape 7.
