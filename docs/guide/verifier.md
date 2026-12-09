# Vérifier une migration faite par un agent

Ces recommandations viennent de ce que le banc a observé en construisant ses contrôles : chaque contrôle a été mis à l'épreuve par une migration défectueuse qui cherchait à le faire passer. Le niveau de preuve et la source de chacune sont affichés à côté d'elle.

## Ce qui n'a rien examiné n'a rien prouvé

{#verifier-controle-sans-examen · observé · vérification · docs/formation/retros/etape-3.md#règles-adoptées-pendant-létape}
Traitez un contrôle qui n'a rien examiné comme un échec, jamais comme une réussite : une migration peut faire taire un contrôle au lieu de le satisfaire.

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
