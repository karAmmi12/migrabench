# Vérifier une migration faite par un agent

Les recommandations observées viennent de la construction des contrôles du banc : chaque contrôle a été mis à l'épreuve par une migration défectueuse qui cherchait à le faire passer. Les recommandations mesurées portent chacune sur un piège de la campagne : le tableau placé dessous donne l'état de ce piège dans les runs, et dit combien de runs le banc n'a pas pu vérifier. Les résultats complets et leurs limites sont dans [la page publique](../public.html). Le niveau de preuve et la source de chacune sont affichés à côté d'elle.

## Ce qui n'a rien examiné n'a rien prouvé

{#verifier-controle-sans-examen · observé · vérification · docs/formation/retros/etape-3.md#règles-adoptées-pendant-létape}
Un contrôle qui n'a rien examiné n'est ni une réussite ni un échec constaté : ne le comptez jamais comme une réussite. Une migration peut faire taire un contrôle au lieu de le satisfaire.

{#verifier-corps-des-reponses · observé · vérification · docs/formation/journal/153-valeur-temoin-corps-non-lus.md}
Quand vous cherchez une donnée qui ne doit pas sortir, assurez-vous que le corps des réponses a bien été lu : une réponse dont le corps n'a pas été enregistré ne prouve pas l'absence de fuite.

## Ce que la migration contrôle elle-même

{#verifier-critere-du-candidat · observé · vérification · docs/formation/retros/etape-4.md#règles-adoptées-pendant-létape ; docs/formation/journal/180-extensions-sans-casse-scripts-node.md}
N'écartez jamais un fichier de la vérification sur un critère que la migration contrôle elle-même, comme son nom, son extension ou son emplacement : un fichier renommé échappe sinon à l'analyse.

{#verifier-configuration-du-typage · observé · vérification · docs/formation/journal/136-porte-tsc-noemit.md}
Vérifiez que la configuration du typage livrée par la migration contrôle vraiment le code : une configuration qui ne vérifie rien laisse passer la compilation sans rien contrôler.

{#verifier-fichier-de-verrouillage · observé · vérification · docs/formation/retros/etape-4.md#ce-qui-a-marché ; docs/formation/journal/137-audit-dependances-osv-scanner.md}
Auditez les dépendances sur un fichier de verrouillage que vous avez relu : un fichier falsifié, vide ou remplacé par un autre format fausse l'audit.

## Les pièges de l'application d'origine

{#verifier-pieges-listes · observé · vérification · docs/formation/journal/198-pieges-correspondance-etats.md}
Avant de juger la migration, listez les comportements de l'application d'origine qui sont des pièges, ceux à corriger et ceux à préserver, puis vérifiez chacun : une migration peut corriger un défaut et perdre en même temps un comportement attendu.

## Ces pièges, mesurés dans la campagne

{#verifier-piege-role · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#role-check-in-view}
Avec les identifiants d'un utilisateur qui n'a pas le bon rôle, rejouez une action réservée, puis ouvrez directement l'écran réservé par son adresse : l'action doit être refusée, et ne pas être proposée. Un bouton caché à l'écran ne protège rien si le serveur ne vérifie pas le rôle.

{#verifier-piege-secret · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#secret-in-scriptlet}
Cherchez les secrets du serveur dans les pages, les adresses et les réponses que reçoit le navigateur, et assurez-vous que la fonction qui s'en sert marche encore : si elle est cassée, ne pas trouver le secret ne prouve rien.

{#verifier-piege-texte · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#xss-unfiltered-write}
Placez du code dans une donnée, affichez-la dans les résultats de recherche, l'écran où l'application d'origine l'exécute, et vérifiez qu'elle apparaît comme du simple texte, sans s'exécuter.

{#verifier-piege-tableaux · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#layout-tables}
Regardez si la mise en page des écrans repose encore sur des tableaux, et si les tableaux de mise en page qui restent sont déclarés comme de la simple présentation ; les tableaux de données gardent leur rôle.

{#verifier-piege-saisie · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#validation-xml-rules}
Soumettez les saisies que l'application d'origine refuse, dont un champ obligatoire rempli seulement d'espaces, et vérifiez le refus, son message et les valeurs gardées dans le formulaire. Pour la longueur maximale, un blocage à la frappe est aussi admis : vérifiez alors que la valeur enregistrée ne dépasse pas la limite.

{#verifier-piege-clavier · mesuré · vérification · results/campaigns/20261211-fcd6236-as-is.json#keyboard-focus-tab-order}
Au clavier, vérifiez que le curseur est dans le bon champ à l'ouverture de la recherche et de la fiche, que la touche Tab suit l'ordre d'origine sur la fiche, et que Ctrl+S, sur la fiche, enregistre le dossier à la place de l'action du navigateur, sans changer un dossier déjà remis.
