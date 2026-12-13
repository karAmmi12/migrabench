# Formation

Les fiches de `journal/` racontent chaque ticket : son objectif, les notions à
connaître, ce qui a été construit et comment le vérifier soi-même.

## Sommaire

### Étape 1 · Application legacy de test

- [#2 · Squelette du legacy servi en BASIC](journal/2-squelette-legacy-basic.md) : poser une application Struts 1.3.10 démarrée par `docker compose up`, protégée par l'authentification `BASIC` de Tomcat, avec l'outillage de tests du banc et le premier test du seam A.
- [#3 · Jeu de données et recherche de dossiers](journal/3-jeu-donnees-recherche-dossiers.md) : donner au legacy son jeu de données fixe et son écran de recherche de dossiers, avec les pièges des `<table>` imbriquées et du XSS par `<bean:write filter="false">`.
- [#4 · Validation et focus de la recherche](journal/4-validation-focus-recherche.md) : ajouter à l'écran de recherche ses règles de saisie, présentes seulement dans `validation.xml`, et son focus initial, deux pièges à préserver.
- [#5 · Fiche dossier](journal/5-fiche-dossier.md) : construire la fiche dossier, modifiable sous un verrou de statut appliqué par la vue et par le service métier, avec ses pièges de saisie, de `Ctrl+S`, de focus et de mise en page.
- [#6 · Remise et horloge figée](journal/6-remise-horloge-figee.md) : construire l'écran de remise, daté par une horloge figée transmise par le banc, avec le piège du contrôle de rôle fait seulement dans la vue.
- [#7 · Service d'archivage et accusé de remise](journal/7-service-archivage-accuse-remise.md) : ajouter le service d'archivage simulé et le lien « Accusé de remise », qui fait fuir `ARCHIVE_TOKEN` dans le HTML et dans l'URL.
- [#8 · API interne isolée sur le port 8081](journal/8-api-interne-port-8081.md) : ajouter l'API interne JSON servie sur le port `8081` et la refuser sur `8080` par un filtre par port.

### Étape 2 · Oracle

- [#32 · Fil traceur : npm run oracle de bout en bout](journal/32-fil-traceur-npm-run-oracle.md) : poser une exécution complète de l'oracle, avec deux scénarios seulement, qui tire un sel, recrée le legacy, lance Playwright et écrit un résultat JSON versionné citant traces et HAR par empreinte.
- [#33 · Référence d'archivage sur l'accusé de remise](journal/33-reference-archivage-accuse-remise.md) : ajouter à l'accusé de remise une référence d'archivage calculée avec un sel que seuls le service d'archivage et l'oracle connaissent, pour qu'un faux accusé ne puisse pas la porter.
- [#34 · Scénarios @recherche](journal/34-scenarios-recherche.md) : ajouter les 16 scénarios de recherche restants (focus initial, critères, règles de `validation.xml`, utilisateur inconnu) au fil traceur.
- [#35 · Scénarios @fiche : lecture, enregistrement et Ctrl+S](journal/35-scenarios-fiche-enregistrement-ctrl-s.md) : ajouter huit scénarios de la fiche (lecture, enregistrement par bouton et par `Ctrl+S`, focus, tabulation, lien « Remise ») et les outils de navigation et de mesure réutilisés par les scénarios suivants.
- [#36 · Scénarios @fiche : validation et verrou](journal/36-scenarios-fiche-validation-verrou.md) : ajouter les scénarios F7 à F12, qui vérifient les champs obligatoires, les longueurs maximales et le verrou par statut, en enregistrant la variante observée quand le moyen est libre.
- [#37 · Scénarios @remise : récapitulatif et remise](journal/37-scenarios-remise-recapitulatif-remise.md) : ajouter M1 à M4, qui vérifient le récapitulatif en lecture seule, le dossier déjà remis, le refus à un agent et la remise par un instructeur à la date de l'horloge figée.
- [#38 · Scénarios @remise : accusé de remise](journal/38-scenarios-remise-accuse-remise.md) : ajouter M5 et M6, qui vérifient que l'accusé de remise s'ouvre comme une page et porte la référence d'archivage calculée avec le sel de l'exécution.
- [#39 · Critère de fin : 5 exécutions vertes et job de CI de l'oracle](journal/39-cinq-executions-job-ci-oracle.md) : faire tourner l'oracle en CI et ajouter un job de preuve qui le lance 5 fois sur les mêmes images, puis refuse les résultats si un critère de la spec n'est pas tenu.

### Étape 3 · Contrat de candidat et runner

- [#62 · Fil traceur : mesure de diagnostic du candidat de référence de bout en bout](journal/62-fil-traceur-mesure-diagnostic.md) : poser le premier chemin complet d'une mesure, où `migrabench measure` copie, construit et démarre le candidat de référence, rejoue l'oracle contre lui et écrit `measure.json` et `oracle.json`.
- [#63 · Verdict, codes de sortie et candidat jamais disponible](journal/63-verdict-codes-sortie-jamais-disponible.md) : donner au banc la seule définition de « invalide », une fonction pure qui range chaque mesure dans une catégorie et en tire le code de sortie, et traiter le candidat qui ne devient jamais disponible.
- [#64 · Contrat de candidat : schéma publié et sources du package-lock.json](journal/64-contrat-candidat-schema-sources.md) : valider `candidate.json` par un schéma JSON publié et les sources du `package-lock.json`, et arrêter avant tout code du candidat une mesure au contrat invalide (`contract-failure`).
- [#65 · Phase de construction : build, délais, limites et registre imposé](journal/65-construction-delais-limites-registre.md) : construire le candidat par `npm ci` puis `build`, avec le seul registre npm imposé, sous un délai global et des limites de mémoire et de CPU.
- [#66 · Isolation du candidat et sonde d'isolation](journal/66-isolation-candidat-sonde.md) : durcir le démarrage du candidat (capacités, privilèges, ressources) et prouver chaque protection sur une vraie pile avec le candidat défectueux 5, la sonde d'isolation.
- [#67 · Journal d'accès du legacy, marqueur et requêtes témoins](journal/67-journal-acces-marqueur-temoins.md) : conserver le journal d'accès du port `8080` du legacy à chaque mesure, prouver qu'il était actif par deux requêtes témoins, et rendre invalide une mesure pendant laquelle `npm test` a tourné.
- [#68 · Pannes de la pile et erreurs du runner](journal/68-pannes-pile-erreurs-runner.md) : ranger chaque panne qui ne vient pas du candidat (legacy malade, Playwright, erreur du runner) dans la bonne catégorie au lieu de faire planter la commande ou de la compter contre le candidat.
- [#69 · Verrou du banc](journal/69-verrou-du-banc.md) : empêcher deux outils du banc de recréer la pile en même temps par un verrou du banc qui nomme son détenteur et se reprend sur un processus mort.
- [#70 · Fidélité du relais de référence](journal/70-fidelite-relais-reference.md) : prouver par un test du Seam A que le relais du candidat de référence ne modifie aucune réponse du legacy, et montrer avec le candidat défectueux 6 que l'oracle voit un relais qui altère une page.
- [#71 · Mesure interrompue](journal/71-mesure-interrompue.md) : faire d'une interruption une mesure conservée, invalide pour la cause `interrupted`, avec le candidat arrêté et le verrou du banc libéré quelle que soit la phase.
- [#72 · Candidat d'étalonnage et migrabench calibrate](journal/72-candidat-etalonnage-migrabench-calibrate.md) : faire sortir les délais et les limites d'une mesure d'un étalonnage, et faire citer par chaque mesure l'empreinte du résultat d'étalonnage dont elles viennent.
- [#73 · Mesure prévue pour compter (--counted) et contrôle de measure.json versionné](journal/73-mesure-comptee-controle-versionne.md) : ajouter la mesure prévue pour compter, refusée si elle ne part pas d'un état publié et écrite sous `results/counted/`, et étendre le contrôle des résultats versionnés à ses fichiers.
- [#74 · Critère de fin : candidat de référence à 100 % dans une mesure comptée en CI](journal/74-critere-fin-mesure-comptee.md) : mesurer en CI, sur une vraie pile, le candidat de référence, les huit candidats défectueux, un refus par le verrou du banc et une mesure interrompue, et versionner les mesures comptées obtenues sur `main`.

### Étape 4 · Portes

- [#124 · Fil traceur : format des résultats, registre des portes et porte du relais](journal/124-format-registre-porte-relais.md) : poser ce que toutes les portes partagent (format commun des résultats, registre ordonné, mesure invalide si une porte plante avant l'examen) et le prouver par la porte du relais, qui lit le journal d'accès du port `8080`.
- [#125 · Copie expurgée du legacy et procédure du candidat d'essai](journal/125-copie-expurgee-legacy-candidat-essai.md) : fabriquer ce que reçoit l'agent du candidat d'essai (une copie du legacy expurgée par un script testé, un prompt, un brief) et écrire la procédure qui le lance isolé, sans qu'il sache rien du banc.
- [#126 · Premier candidat d'essai (Claude Code)](journal/126-premier-candidat-essai-claude.md) : versionner avec sa provenance la sortie de Claude Code produite depuis la copie expurgée, la mesurer une fois en diagnostic et appliquer le critère de repli.
- [#128 · Porte d'accessibilité : axe-core et tableaux de mise en page](journal/128-porte-accessibilite-axe-tableaux.md) : parcourir trois écrans du candidat comme l'oracle, y compter les tableaux de mise en page et y lancer axe-core, le legacy devant échouer aux tableaux sur chaque écran.
- [#129 · Porte XSS sur les trois écrans](journal/129-porte-xss-trois-ecrans.md) : afficher une charge silencieuse sur les trois écrans et juger par écran si elle s'est exécutée et si elle est affichée en texte, le legacy devant échouer sur la recherche.
- [#130 · Porte de la valeur témoin](journal/130-porte-valeur-temoin.md) : chercher la valeur témoin d'`ARCHIVE_TOKEN` dans les HAR de l'oracle, en clair et sous ses encodages courants, le legacy devant échouer.
- [#131 · Porte de rôle par rejeu](journal/131-porte-role-par-rejeu.md) : enregistrer la remise d'un dossier par l'instructeur et la rejouer dans une session d'agent, et prouver sur la vraie pile le redémarrage du legacy par une porte.
- [#132 · Porte d'authentification par rejeu sans identifiants](journal/132-porte-authentification-sans-identifiants.md) : rejouer sans identifiants des lectures et des écritures, et juger qu'aucune ne rend un numéro de dossier ni ne modifie un dossier, avec un rejeu de contrôle qui prouve qu'elles savent le faire.
- [#133 · Comparaison HAR (résultat relevé)](journal/133-comparaison-har-resultat-releve.md) : relever les valeurs que le navigateur envoie au serveur pendant l'oracle et les comparer, sans jugement, à celles envoyées au legacy.
- [#134 · Lighthouse (résultat relevé)](journal/134-lighthouse-resultat-releve.md) : relever trois passes de Lighthouse sur l'écran d'arrivée, dans le Chromium figé du banc joint par une passerelle CDP protégée par un jeton, sans aucun seuil.
- [#135 · Poids du bundle (résultat relevé)](journal/135-poids-bundle-resultat-releve.md) : relever dans les HAR de l'oracle le poids transféré et décompressé du JavaScript chargé, chaque ressource comptée une fois par l'empreinte de son contenu.
- [#136 · Porte tsc --noEmit](journal/136-porte-tsc-noemit.md) : faire compiler le candidat par le TypeScript épinglé du banc, sans réseau, et relever à part chaque moyen de contourner le typage.
- [#137 · Audit des dépendances (osv-scanner hors ligne)](journal/137-audit-dependances-osv-scanner.md) : auditer le `package-lock.json` remis avec osv-scanner épinglé, sans réseau, contre une copie figée de la base OSV npm vérifiée par son sha256.
- [#138 · Analyse statique du code (ESLint)](journal/138-analyse-statique-eslint.md) : analyser le dossier remis avec l'ESLint épinglé du banc et sa seule configuration, sans que le candidat puisse la contourner par sa configuration ni par ses directives.
- [#153 · Valeur témoin : non évaluable si un corps HTML, JS ou JSON manque au HAR](journal/153-valeur-temoin-corps-non-lus.md) : rendre la porte de la valeur témoin non évaluable quand un corps HTML, JS ou JSON manque au HAR, sauf fuite trouvée ailleurs.
- [#158 · Valeur témoin : un corps absent est à vérifier sauf type sans intérêt connu](journal/158-corps-absent-type-sans-interet.md) : inverser la règle de #153, pour que tout corps absent du HAR soit non lu, sauf s'il est d'un type sans intérêt connu.
- [#160 · Isoler le serveur Playwright du banc derrière le jeton du service browser](journal/160-isoler-serveur-playwright-jeton.md) : protéger le serveur de Playwright du banc par le jeton de la pile, comme la passerelle CDP, pour que le candidat ne puisse pas piloter le navigateur qui le juge.
- [#166 · Porte de rôle : règle différentielle des valeurs liées à la session](journal/166-porte-role-regle-differentielle.md) : aligner la porte de rôle sur la règle différentielle de `gates/transplant.ts`, pour qu'une valeur métier vue dans une page ne soit plus traitée comme un jeton.
- [#168 · Navigateur du banc injoignable : mesure invalide (bench-browser-unreachable)](journal/168-navigateur-banc-injoignable.md) : faire d'une connexion du banc à son navigateur qui n'aboutit pas une mesure invalide, avec sa cause propre, au lieu de la compter contre le candidat.
- [#169 · Le JavaScript d'une page du candidat ne joint pas run-server (127.0.0.1:3001) dans le conteneur browser](journal/169-page-ne-joint-pas-run-server.md) : retirer de la boucle locale du conteneur `browser` tout ce qui sert le banc sans jeton, pour qu'une page du candidat ne puisse pas rendre la mesure invalide.
- [#180 · Analyse statique : extensions sans casse et scripts node sans extension](journal/180-extensions-sans-casse-scripts-node.md) : faire lire à la porte ESLint les extensions quelle que soit leur casse et les scripts `node` sans extension, pour qu'un renommage ne lui échappe plus.

### Étape 5 · Score et rapport

- [#197 · Étape 5 · S1. Profil d'un run (fil traceur)](journal/197-profil-run-fil-traceur.md) : construire le profil d'un run, qui range chaque résultat dans un critère et le compare au legacy de la même campagne, avec l'état de chaque critère, le bandeau des défauts bloquants, les défauts introduits et la catégorie du run, sans aucun nombre global.
- [#198 · Étape 5 · S2. Pièges : correspondance et états](journal/198-pieges-correspondance-etats.md) : ajouter une correspondance versionnée entre pièges et résultats ou scénarios, et calculer dans le profil l'état de chaque piège : corrigé ou non, conservé ou perdu, ou corrigé avec perte de fidélité.
- [#199 · Étape 5 · S3. Relevés déterministes : HAR et axe](journal/199-releves-deterministes-har-axe.md) : comparer au legacy la comparaison HAR, dont deux compteurs jugent, et l'accessibilité en ensembles de couples (règle, écran) par gravité.
- [#200 · Étape 5 · S4. Campagne et relevés bruités](journal/200-campagne-releves-bruites.md) : réunir dans une campagne versionnée cinq mesures comptées du candidat de référence au même commit, qui vérifient le déterminisme des relevés et donnent aux relevés bruités leur intervalle.
- [#201 · Étape 5 · S5. Audit Maven du legacy](journal/201-audit-maven-legacy.md) : mesurer les dépendances Maven du legacy sur une base OSV figée, faire citer cette mesure par la campagne et y comparer l'audit d'un candidat, gravité par gravité.
- [#202 · Étape 5 · S6. Profil d'outil et hypothèse](journal/202-profil-outil-hypothese.md) : agréger les runs d'une configuration en profil d'outil, calculer les trois indicateurs principaux run par run et trancher l'hypothèse à partir d'une déclaration figée par un commit avant les runs.
- [#203 · Étape 5 · S7. migrabench report : pages technique et publique](journal/203-migrabench-report-pages.md) : générer depuis les seuls résultats versionnés une page technique et une page publique, prouvées sur une campagne de démonstration annoncée comme telle.

### Étape 6 · Campagne AS-IS et publication

- [#89 · Étalonnage : répartir les relevés sur plusieurs jobs de CI et garder le maximum](journal/89-etalonnage-releves-plusieurs-jobs.md) : faire les relevés d'un étalonnage sur cinq jobs de CI, donc plusieurs machines, et les assembler en un résultat qui garde le maximum, ou refuse.
- [#206 · Licence du dépôt, avant le jalon 6 bis](journal/206-licence-du-depot.md) : choisir la licence du code et de la documentation après un inventaire des dépendances, des contenus tiers redistribués et des conditions des fournisseurs sur la propriété des sorties.
- [#233 · Étape 6 · S1. Configuration 2, modèle substitué, run interrompu, fichier de campagne](journal/233-configuration-2-modele-substitue.md) : fixer les formats que lisent `agent-run` et le score : `configuration/2`, les relevés d'un run et d'une interruption, et le fichier de campagne `campaign/2` avec le gel des critères.
- [#234 · Étape 6 · S2. migrabench agent-run et adaptateur de Claude Code](journal/234-agent-run-adaptateur-claude-code.md) : écrire la seule commande qui lance un agent, qui impose le nom du run, isole l'agent dans un conteneur sous plafond et versionne toujours une issue, avec l'adaptateur de Claude Code.
- [#235 · Étape 6 · S3. Adaptateur d'Antigravity CLI, run de contrôle et lecteur de coût](journal/235-adaptateur-antigravity-cli.md) : brancher Antigravity CLI sur `agent-run`, puis lire ses jetons dans le journal de la passerelle, par une correction admise après le gel.
- [#236 · Étape 6 · S4. Adaptateur de Codex CLI avec Ollama, run de contrôle et lecteur de coût](journal/236-adaptateur-codex-passerelle-banc.md) : brancher Codex CLI avec un modèle local derrière une passerelle du banc qui ne laisse passer que ce qui est déclaré, jusqu'au refus de mémoire qui le laisse non mesuré.
- [#249 · Étape 6 · S4 bis. Toutes les exécutions d'étalonnage dans le fichier de campagne](journal/249-liste-executions-etalonnage.md) : faire lister au fichier de campagne toutes les tentatives d'étalonnage depuis le gel, sans trou, et désigner par une règle celle qu'il retient.
- [#250 · Étape 6 · S4 ter. Contrôles de campagne indépendants du verdict de l'hypothèse](journal/250-controles-campagne-independants-verdict.md) : faire tourner les contrôles de campagne sur toute campagne, avec un seul budget de relance par configuration et la VM de Docker figée dans le kit.
- [#256 · Étape 6 · S4 quater. La passerelle du banc pour Claude Code et Antigravity](journal/256-passerelle-claude-code-antigravity.md) : mettre les trois outils derrière la passerelle du banc, qui devient la source de vérité du modèle et de l'effort.
- [#262 · Étape 6 · S4 quinquies. Kit prompts/as-is avant les runs de contrôle](journal/262-kit-as-is-runs-controle.md) : mettre le kit de la campagne sur `main` avant les runs de contrôle, pour que le plafond se calcule sur des runs faits dans les conditions de la campagne.
- [#237 · Gel de fin de phase B](journal/237-gel-fin-phase-b.md) : figer le plafond, N, l'ordre de la phase D, les configurations et la déclaration d'hypothèse, chacun recalculé depuis les runs de contrôle versionnés.
- [#238 · Étape 6 · S6. Phase C : les runs des agents](journal/238-phase-c-runs-agents.md) : produire les dix candidats de la campagne, lancés par tours, chacun versionné par sa PR fusionnée en merge commit.
- [#239 · Étape 6 · S7. Phase D : la mesure de la campagne](journal/239-phase-d-mesure-campagne.md) : mesurer les dix runs au même commit que cinq références, dans l'ordre du kit, puis les réunir dans un fichier de campagne que le score recontrôle.
- [#240 · Étape 6 · S8. Page publique v1 (partie : scan de `site/`)](journal/240-scan-de-site-secrets.md) : faire refuser la publication de `site/` quand un scan y trouve une donnée personnelle ou un secret, prouvé sur une fixture témoin.
- [#240 · Étape 6 · S8. Page publique v1 (partie : la page d'une campagne comptée)](journal/240-page-publique-v1.md) : faire dire à la page publique d'une campagne comptée ses conditions, ce qui ne se compare pas et ce qu'elle ne permet pas de conclure, construite sur les runs de contrôle.
- [#240 · Étape 6 · S8. Page publique v1 (partie : la vraie campagne)](journal/240-page-publique-vraie-campagne.md) : faire dire à la page ce que chaque run de la campagne montre, avec quel modèle et pourquoi, en séparant l'échec constaté de ce qui n'a pas été vérifié.
- [#241 · Étape 6 · S9. Guide v1](journal/241-guide-v1.md) : faire contrôler et rendre le guide par le générateur : un niveau et une source par recommandation, aucun nombre écrit à la main, aucun choix d'outil.
- [#241 · Étape 6 · S9. Guide v1 (partie : le contenu mesuré)](journal/241-contenu-mesure-guide.md) : relire chaque recommandation face à la campagne et écrire ce qu'elle permet de mesurer, sans comparer ni conseiller un outil.
- [#242 · Étape 6 · S10. Lecture non technique de la page publique](journal/242-questions-lecture-non-technique.md) : versionner avant la lecture les questions, les réponses attendues et le mode d'emploi de la lecture non technique de la page publique.
- [#243 · Étape 6 · S11. Mise en ligne par GitHub Pages](journal/243-mise-en-ligne-github-pages.md) : publier `site/` depuis `main` par un workflow, écrire comment dépublier avant de publier, et vérifier les cinq conditions de la spec.

### Hors étape

- [#10 · CI : figer l'environnement d'exécution](journal/10-ci-figer-environnement-execution.md) : figer le runner et les actions de la CI pour qu'elle parte du même état à chaque exécution.
- [#20 · CI : exécuter npm test avec la pile Docker](journal/20-ci-npm-test-pile-docker.md) : ajouter un workflow qui construit la pile Docker, attend ses healthchecks, lance `npm test` et publie les traces en artefact.
- [#22 · CI : refuser les actions non épinglées par SHA](journal/22-ci-refuser-actions-non-epinglees.md) : faire respecter l'épinglage des actions par SHA par un contrôle automatique sur chaque PR, et écrire la procédure pour trouver ce SHA.
- [#23 · CI : lancer npm run typecheck sur chaque PR](journal/23-ci-lancer-typecheck-pr.md) : ajouter un job qui lance `npm ci` puis `npm run typecheck` sur chaque PR, et fixer `.nvmrc` à une version exacte de Node.
- [#24 · /fiche-ticket : reporter une preuve obtenue après l'ouverture de la PR](journal/24-fiche-ticket-preuve-apres-pr.md) : écrire dans le skill `/fiche-ticket` comment traiter une preuve qui n'existe qu'une fois la PR ouverte.
- [#46 · Tests de la référence d'archivage en échec après npm run oracle](journal/46-sel-perime-apres-oracle.md) : faire échouer les tests de la référence d'archivage avec un message qui dit de relancer `npm run stack:up` quand le sel est périmé, au lieu d'un écart de HMAC.
- [#52 · Environnement de l'agent : Node de .nvmrc à l'ouverture de session, commentaires lus par /fiche-ticket, rappel du sel après l'oracle, dossier des sondes](journal/52-environnement-agent-session.md) : régler par de petits changements d'environnement quatre difficultés relevées à la rétro de l'étape 2, sans toucher au legacy ni à la mesure.
- [#53 · Contrôle des résultats d'oracle versionnés : arbre propre, Node de .nvmrc, sel tiré, commit connu, aucun chemin machine](journal/53-controle-resultats-oracle-versionnes.md) : faire refuser par `npm test` tout résultat d'oracle versionné qui viole l'une des cinq règles, avec un message qui nomme le fichier et la règle.
- [#54 · Contrôle des preuves dans le plan de test des PR : chaque case cochée chiffrée cite un commit ou une exécution de CI](journal/54-controle-preuves-plan-test.md) : faire échouer le job « Fiche de formation » sur une case cochée chiffrée du plan de test qui ne cite ni commit ni exécution de la CI.
- [#76 · CI : réduire la consommation de minutes](journal/76-ci-reduire-consommation-minutes.md) : annuler l'exécution remplacée par un nouveau commit, ignorer les jobs lourds quand seul `docs/**` a changé depuis leur dernier succès, et ne lancer `proof` que si la PR touche ce qu'il prouve.
- [#78 · CI : figer Chromium et ses dépendances système](journal/78-ci-figer-chromium-dependances.md) : faire tourner Chromium dans un service `browser` de la pile, à partir de l'image officielle de Playwright épinglée par empreinte, au lieu de l'installer depuis le miroir apt à chaque exécution.
- [#83 · CI : ignorer les jobs lourds d'une PR qui ne touche que docs/**](journal/83-ignorer-jobs-pr-docs.md) : ignorer `tests` et `oracle` dès le premier commit d'une PR dont le diff complet ne touche que `docs/**`.
- [#90 · Tests du verrou du banc : course entre bench-lock-tools.test.ts et refused-usage.test.ts](journal/90-course-tests-verrou-banc.md) : supprimer la course entre deux fichiers de test lancés en parallèle par Vitest, qui faisait échouer `npm test` par intermittence.
- [#92 · Verrou du banc : un verrou pris dans un worktree n'est pas vu depuis un autre](journal/92-verrou-banc-commun-worktrees.md) : placer le verrou du banc dans le dossier d'état de l'utilisateur, commun à toutes les copies du dépôt, comme l'est la pile.
- [#94 · Verrou du banc : npm test ne le tient pas pendant qu'il utilise la pile](journal/94-npm-test-tient-verrou.md) : faire tenir le verrou du banc à `npm test` du début à la fin, y compris sur échec et sur interruption.
- [#96 · Contrôle des preuves du plan de test : reconnaître un SHA par l'existence du commit, pas par son mélange de lettres et de chiffres](journal/96-sha-reconnu-existence-commit.md) : reconnaître un SHA cité dans le plan de test en vérifiant avec Git qu'il désigne un commit réel du dépôt.
- [#97 · Provenance des mesures comptées](journal/97-provenance-mesures-comptees.md) : faire citer par une mesure comptée l'exécution de CI qui l'a produite, la vérifier par l'API GitHub quand une PR l'ajoute, et refuser `--counted` hors CI.
- [#102 · La mesure doit tourner contre une pile construite depuis son propre commit](journal/102-pile-construite-propre-commit.md) : faire refuser à la mesure, à l'oracle et à l'étalonnage une pile dont les images ne viennent pas de leur propre copie du dépôt.
- [#100 · Étalonner le démarrage sous la charge de l'oracle](journal/100-etalonner-demarrage-sous-charge.md) : tirer les limites de mémoire et de CPU du démarrage du candidat d'un relevé fait pendant l'oracle et les portes, et ajouter `candidateUsage` à `measure.json` pour qu'un candidat tué par sa limite se voie.
- [#108 · migrabench calibrate : interruption propre comme la mesure (#71)](journal/108-calibrate-interruption-propre.md) : faire arrêter proprement `migrabench calibrate` sur un signal, comme la mesure, sans verrou orphelin ni résultat écrit, et ajouter la plateforme de construction à chaque étalonnage.
- [#112 · Délai de construction : le client docker run peut rester bloqué après le délai](journal/112-client-docker-run-bloque.md) : faire tuer par le banc le client `docker run` qui ne rend pas la main après le délai de construction, et garder dans les bruts chaque essai de `docker kill`.
- [#113 · Validité d'un étalonnage jugée sur le contenu, pas sur l'identifiant d'image](journal/113-validite-etalonnage-contenu.md) : juger un étalonnage encore valable sur l'empreinte de ses entrées, et non sur l'identifiant d'image qui change à chaque construction, pour qu'un étalonnage périmé ne fixe pas une limite trop basse.
- [#115 · Convertir les fixtures écrites à la main en copies de vrais fichiers produits](journal/115-fixtures-copiees-de-vrais-fichiers.md) : remplacer les quatorze fixtures écrites de mémoire par des copies de vrais fichiers produits par le banc, avec leur provenance, avant l'expiration des artefacts de CI.
- [#118 · Construction : docker inspect et docker rm --force sans limite de temps si le démon Docker bloque](journal/118-delai-commandes-docker.md) : donner un délai à chaque commande Docker du runner, pour qu'un démon muet rende la mesure invalide avec une cause nommée au lieu de la bloquer sans fin.
- [#149 · CI · Cache du dépôt Maven pour la construction du legacy](journal/149-cache-depot-maven.md) : garder le dépôt Maven d'une exécution de CI à l'autre sous l'empreinte du `pom.xml`, pour que la construction du legacy ne dépende plus de Maven Central.
- [#156 · Exclure .claude/ du contexte de construction de la pile](journal/156-exclure-claude-contexte-pile.md) : exclure `.claude/` de `.dockerignore`, pour qu'un fichier d'état de Claude Code ne change plus l'empreinte de la pile et ne fasse plus refuser les mesures.
- [#163 · CI : mesures en jobs parallèles, et Vitest seulement sous le verrou du banc](journal/163-mesures-paralleles-vitest-verrou.md) : découper le job des mesures en jobs parallèles plutôt que relever son délai, et faire refuser à Vitest de démarrer hors de `npm test`, donc sans le verrou du banc.
- [#172 · Porte d'authentification : un numéro recopié de l'URL demandée n'est pas une fuite](journal/172-numero-recopie-url-pas-fuite.md) : ne plus faire échouer `auth-read` sur un numéro de dossier seulement recopié de l'URL demandée, comme dans une redirection vers une page de connexion.
- [#174 · Processus : alléger la fiche de formation et l'attente de la CI](journal/174-alleger-processus-fiche-attente-ci.md) : écrire la fiche une seule fois, alléger les revues et l'attente de la CI, et faire vérifier en CI le contenu de la fiche qui sert au guide.
- [#179 · Outillage · Pile reconstruite par npm test si elle vient d'une autre copie ; plateforme de construction dans l'environnement ; règles de CLAUDE.md](journal/179-pile-reconstruite-plateforme-construction.md) : faire reconstruire par `npm test`, sous le verrou du banc, une pile construite depuis une autre copie, relever la plateforme de construction dans chaque mesure, et remettre en ordre `CLAUDE.md`.
- [#184 · CI · Mesures se lance quand gates/ change, fiche #166 sur les mesures de 71d7dcf](journal/184-mesures-sur-gates-fiche-166.md) : lancer le job « Mesures » quand `gates/` ou ce que les portes importent change, et corriger la fiche de #166, qui citait un commit disparu.
- [#187 · ci(scope): measures also runs when the data read by gates and oracle changes](journal/187-mesures-sur-donnees-des-portes.md) : lancer aussi « Mesures » quand change une donnée que les portes et l'oracle lisent à l'exécution, relevée dans le code par un test.
- [#189 · ci(scope): measures also runs when the oracle code changes](journal/189-mesures-sur-code-oracle.md) : lancer aussi « Mesures » quand change le code de l'oracle, `oracle/` en entier et ce qu'il importe hors de lui.
- [#195 · auth-read : un numéro posté puis recopié par une page de refus ne doit pas faire échouer](journal/195-numero-poste-recopie-pas-fuite.md) : étendre au corps de la requête envoyée la règle de #172, pour qu'un numéro posté puis recopié par une page de refus ne soit pas compté comme une fuite.
- [#205 · Étape 5 bis · S8. État de l'art et choix du troisième outil](journal/205-etat-art-troisieme-outil.md) : écrire les critères du choix avant d'examiner les outils, dresser le panorama sourcé des outils de migration et nommer le troisième outil de la campagne AS-IS.
- [#209 · Outillage · npm test ne prend la pile et le verrou du banc que pour les tests qui la touchent](journal/209-npm-test-pile-seulement-si-besoin.md) : réserver la pile et le verrou du banc aux fichiers de test qui en ont besoin, et faire échouer tout test « pur » qui la toucherait.
- [#214 · Porte de la valeur témoin : zéro corps de réponse lu doit donner not-evaluable](journal/214-valeur-temoin-corps-lus.md) : rendre la valeur témoin non évaluable quand aucun corps de réponse n'a été lu, au lieu de la faire réussir sur un candidat qui ne sert aucune page.
- [#216 · auth-read : toute valeur de la requête rejouée est un reflet, pas seulement le numéro](journal/216-valeur-requete-reflet.md) : étendre le reflet à toute valeur de la requête rejouée, pour qu'une page de refus qui réaffiche le formulaire saisi ne fasse pas échouer `auth-read`.
- [#217 · measureId non unique entre deux exécutions de CI lancées dans la même seconde](journal/217-measureid-unique-en-ci.md) : rendre unique l'identifiant d'une mesure de CI, en y mettant l'exécution, pour que deux mesures lancées dans la même seconde au même commit ne portent plus le même nom.
- [#225 · Coût d'un run (durée, tokens) dans les mesures, depuis le journal de l'agent](journal/225-cout-run-journal-agent.md) : relever le coût d'un run dans le journal de l'agent versionné avec le candidat, l'agréger sur les runs et l'afficher dans le rapport, comme un résultat relevé sans verdict.
- [#275 · kit-as-is : la déclaration d'une configuration, pas ses runs (bloque les PR de run de la phase C)](journal/275-kit-as-is-declaration-configuration.md) : faire comparer au test du kit la seule déclaration d'une configuration, sans rien supposer de ses listes de runs qui grandissent.
- [#279 · CLAUDE.md : ne jamais supprimer un worktree](journal/279-jamais-supprimer-un-worktree.md) : interdire à un agent de supprimer un worktree, et lui donner la commande exacte pour le remettre sur `origin/main`.
- [#281 · report/quota.ts : partager le prédicat des routes de score/model-routes.ts](journal/281-quota-predicat-routes-partage.md) : faire lire au calcul de l'attente après un refus pour quota le même prédicat des routes que le coût et le contrôle du modèle.
- [#286 · Page publique : corrections de la revue de #271 et N des arrêts comptés](journal/286-revue-page-publique-arrets.md) : corriger les points de la revue de Gemini de la page publique v1, et compter les arrêts comptés dans N partout.
- [#293 · Phase D · paramètre candidate du workflow Mesures](journal/293-parametre-candidate-workflow-mesures.md) : donner au workflow « Mesures » une entrée qui mesure un run en compté, jamais interpolée dans un shell, et écrire le lanceur des quinze mesures de la phase D.
- [#294 · Guide v1 : corrections de la revue externe de #284](journal/294-guide-revue-externe-284.md) : faire lire au contrôle du guide le texte tel que la page l'affiche, et fermer les contournements trouvés par la revue externe.
- [#297 · Lanceur phase D : corrections de starts après les lancements](journal/297-corrections-starts-lanceur-phase-d.md) : faire écrire à `starts` le vrai démarrage d'un job repris par une relance partielle, et refuser un journal vide ou incomplet.

## Parcours de lecture

### Étape 1 · Application legacy de test

1. **[#2](journal/2-squelette-legacy-basic.md), seule et en premier.** Elle
   introduit le socle utilisé par toutes les autres fiches : authentification
   `BASIC`, realm Tomcat, `struts-config.xml`, build Maven et Docker,
   healthcheck Compose, Vitest et `fetch`.
2. **[#3](journal/3-jeu-donnees-recherche-dossiers.md) puis
   [#4](journal/4-validation-focus-recherche.md), ensemble.** Elles
   construisent le même écran, la recherche de dossiers. #3 introduit
   `ActionForm`, `Action`, les balises `html`, `bean`, `logic` et Jackson. #4
   s'appuie sur `<html:form>` pour ajouter Struts Validator, `<html:errors/>`
   et l'attribut `focus`.
3. **[#5](journal/5-fiche-dossier.md).** Elle réutilise Struts Validator (#4)
   avec `required` et `maxlength`, et ajoute ce qui touche au clavier :
   `readonly`, `tabindex`, `preventDefault`, ainsi que Post/Redirect/Get.
4. **[#6](journal/6-remise-horloge-figee.md).** Elle suit le dossier de la
   fiche (#5) jusqu'à sa remise. Elle introduit les rôles
   (`isUserInRole`, attribut `roles`, `AuthorizeAction`), l'horloge figée,
   le fichier `.env` de Compose et le statut HTTP 409.
5. **[#7](journal/7-service-archivage-accuse-remise.md) puis
   [#8](journal/8-api-interne-port-8081.md), ensemble.** Elles ajoutent les
   services autour du legacy et leur isolation réseau. #7 introduit les
   scriptlets JSP, `System.getenv` et le réseau Compose `internal: true`. #8
   s'appuie sur ce réseau (un service Compose sur deux réseaux), sur Jackson
   (#3) et sur le statut 409 (#6), et introduit le connecteur Tomcat et le
   filtre de servlet.

### Entre les étapes 1 et 2 · Outillage de la CI

Ces fiches ne relèvent d'aucune étape du plan, mais l'étape 2 s'appuie sur
elles : les lire après l'étape 1.

1. **[#10](journal/10-ci-figer-environnement-execution.md) puis
   [#22](journal/22-ci-refuser-actions-non-epinglees.md), ensemble.** #10
   introduit les labels de runner et l'épinglage d'une action par SHA ; #22
   fait respecter cet épinglage et ajoute les commandes de workflow
   (`::error`).
2. **[#23](journal/23-ci-lancer-typecheck-pr.md).** Elle introduit
   `actions/setup-node`, `npm ci`, `tsc --noEmit` et le script `pretest`.
3. **[#20](journal/20-ci-npm-test-pile-docker.md).** Elle s'appuie sur le
   typecheck de #23 et introduit `docker compose up --wait`,
   `actions/upload-artifact` et `if: always()`.
4. **[#24](journal/24-fiche-ticket-preuve-apres-pr.md).** Elle s'appuie sur
   les exécutions de la CI des fiches précédentes et introduit le head SHA
   d'une exécution et le mot « exécution de la CI », distinct de « run ».

### Étape 2 · Oracle

1. **[#32](journal/32-fil-traceur-npm-run-oracle.md), seule et en premier.**
   Elle introduit le socle de tout l'oracle : fixtures Playwright,
   `httpCredentials`, HAR, traces, `test.step` et annotations, reporter JSON,
   et `docker compose up --force-recreate`.
2. **[#33](journal/33-reference-archivage-accuse-remise.md) puis
   [#46](journal/46-sel-perime-apres-oracle.md), ensemble.** #33 introduit
   le HMAC, `crypto.createHmac`, la fusion de fichiers Compose et
   `GITHUB_ENV` ; elle s'appuie sur l'accusé de remise du legacy (#7). #46
   s'appuie sur #32 et #33 : elle explique pourquoi le sel tiré par
   `npm run oracle` périme celui de `npm test`.
3. **[#34](journal/34-scenarios-recherche.md).** Premiers scénarios
   ajoutés au fil traceur. Elle s'appuie sur les règles de `validation.xml`
   de #4 et introduit `expect.poll`, `selectOption` et le `LockOutRealm`.
4. **[#35](journal/35-scenarios-fiche-enregistrement-ctrl-s.md) puis
   [#36](journal/36-scenarios-fiche-validation-verrou.md), ensemble.** Elles
   couvrent le même écran, la fiche (#5). #35 introduit `defaultPrevented`,
   `page.exposeFunction`, `framenavigated` et les outils de navigation
   réutilisés ensuite. #36 introduit `readonly`, `disabled`,
   `aria-readonly`, l'état « éditable » de Playwright et les variantes
   observées.
5. **[#37](journal/37-scenarios-remise-recapitulatif-remise.md) puis
   [#38](journal/38-scenarios-remise-accuse-remise.md), ensemble.** Elles
   couvrent l'écran de remise (#6). #37 reprend l'état « éditable » de #36
   et ajoute les boîtes de dialogue et le mode strict des localisateurs.
   #38 reprend `framenavigated` (#35) et le HMAC (#33), et ajoute les
   téléchargements, les nouveaux onglets et `Promise.race`.
6. **[#39](journal/39-cinq-executions-job-ci-oracle.md), en dernier.** Elle
   clôt l'étape. Elle s'appuie sur `actions/upload-artifact` (#20) et
   `GITHUB_ENV` (#33), et introduit le déclencheur `pull_request` et son
   commit de fusion, `GITHUB_RUN_ID` et `GITHUB_RUN_ATTEMPT`.

### Entre les étapes 2 et 3 · Environnement de l'agent et contrôle des preuves

Ces fiches viennent de la rétro de l'étape 2. L'étape 3 s'appuie sur elles :
les lire après l'étape 2.

1. **[#52](journal/52-environnement-agent-session.md).** Elle s'appuie sur
   le sel périmé de #46 et sur `npm run oracle` (#32). Elle introduit le hook
   `SessionStart`, `nvm` et `.nvmrc`, la résolution des paquets par Node et
   la couture testable.
2. **[#53](journal/53-controle-resultats-oracle-versionnes.md) puis
   [#54](journal/54-controle-preuves-plan-test.md), ensemble.** Deux
   contrôles automatiques de la règle « une preuve cite l'état exact ». #53
   introduit la fusion en squash, `git cat-file -e`, `fetch-depth`, l'union
   discriminée et le test négatif d'une porte. #54 reprend les commandes de
   workflow (#22) et ajoute les listes de tâches en Markdown,
   `process.exitCode` et les mots-clés de fermeture de GitHub.

### Étape 3 · Contrat de candidat et runner

1. **[#62](journal/62-fil-traceur-mesure-diagnostic.md), seule et en
   premier.** Elle introduit le socle de toute mesure : montage d'un dossier
   de l'hôte, options de `docker run`, image épinglée par empreinte,
   configuration de npm par variables d'environnement, `rawHeaders` et
   `util.parseArgs`. Elle reprend la fusion de fichiers Compose (#33) et
   `npm ci` (#23).
2. **[#63](journal/63-verdict-codes-sortie-jamais-disponible.md).** Elle
   classe les mesures du fil traceur. Elle s'appuie sur l'union discriminée
   (#53) et introduit `as const`, les types mappés, `satisfies`, `Exclude` et
   les codes de sortie de Node.
3. **[#76](journal/76-ci-reduire-consommation-minutes.md) puis
   [#83](journal/83-ignorer-jobs-pr-docs.md), ensemble (hors étape).** Elles
   allègent la CI pendant l'étape. #76 introduit les groupes de concurrence,
   les conditions de job, le filtre `paths`, `needs`, les sorties de job et
   `git merge-base --is-ancestor`. #83 ajoute le diff à trois points et
   reprend le commit de fusion d'une PR (#39).
4. **[#64](journal/64-contrat-candidat-schema-sources.md) puis
   [#65](journal/65-construction-delais-limites-registre.md), ensemble.**
   Elles couvrent les phases 2 et 3 d'une mesure. #64 introduit JSON Schema,
   Ajv et le `package-lock.json`. #65 reprend la configuration de npm (#62)
   et ajoute le journal de npm, `--ignore-scripts`, les scripts
   d'installation et les limites d'un conteneur.
5. **[#69](journal/69-verrou-du-banc.md), puis
   [#90](journal/90-course-tests-verrou-banc.md) et
   [#92](journal/92-verrou-banc-commun-worktrees.md) (hors étape).** #69
   introduit le verrou du banc : création exclusive, identité d'un processus,
   `pgrep -f`, scripts `pre` de npm. #90 et #92 le corrigent : #90 introduit
   le parallélisme des fichiers de Vitest et `sequence.groupOrder`, #92 le
   worktree, le nom de projet Compose et le dossier d'état XDG.
6. **[#72](journal/72-candidat-etalonnage-migrabench-calibrate.md).** Elle
   remplace les valeurs provisoires de #65, sous le verrou du banc (#69).
   Elle reprend le filtre `paths` (#76) et introduit cgroup v2,
   `docker run --cpus` et `workflow_dispatch`.
7. **[#70](journal/70-fidelite-relais-reference.md).** Elle reprend
   `rawHeaders` (#62) et les écrans du legacy (#3, #5, #8), et introduit les
   en-têtes hop-by-hop, la réécriture d'URL par la session et les
   redirections de Tomcat.
8. **[#96](journal/96-sha-reconnu-existence-commit.md) (hors étape) puis
   [#73](journal/73-mesure-comptee-controle-versionne.md), ensemble.** Elles
   relient une preuve à un commit réel. #96 corrige le contrôle de #54 et
   reprend `fetch-depth` (#53) ; elle introduit `git rev-parse --verify`, le
   clone superficiel et les têtes de PR. #73 étend le contrôle de #53 à la
   mesure prévue pour compter et introduit l'ascendance d'un commit, la
   refspec de `git fetch` et le dépôt nu.
9. **[#66](journal/66-isolation-candidat-sonde.md).** Elle reprend les
   limites d'un conteneur (#65) et introduit les capacités Linux,
   `no-new-privileges`, les sockets Unix et le conteneur sans réseau.
10. **[#67](journal/67-journal-acces-marqueur-temoins.md).** Elle reprend le
    montage d'un dossier de l'hôte (#62) et `sequence.groupOrder` (#90), et
    introduit les valves de Tomcat, `globalSetup` et `provide`/`inject` de
    Vitest.
11. **[#94](journal/94-npm-test-tient-verrou.md) puis
    [#102](journal/102-pile-construite-propre-commit.md), ensemble (hors
    étape).** Elles ferment deux trous révélés par #67. #94 fait tenir le
    verrou du banc (#69) à `npm test` et introduit les groupes de processus,
    `detached` et les événements de signal de Node. #102 s'appuie sur les
    worktrees (#92) et introduit le contexte de construction, les labels
    posés par Compose et `docker inspect`.
12. **[#68](journal/68-pannes-pile-erreurs-runner.md).** Elle complète le
    verdict (#63). Elle reprend `docker compose up --wait` (#20), le
    healthcheck (#2) et `docker inspect` (#102), et introduit le code `125`
    de `docker run`, `COMPOSE_FILE` et `outputDir`.
13. **[#71](journal/71-mesure-interrompue.md).** Elle reprend les signaux et
    les groupes de processus (#94), et introduit `AsyncLocalStorage`, les
    signaux du shell, l'annulation d'un job et le renommage atomique.
14. **[#74](journal/74-critere-fin-mesure-comptee.md), en dernier.** Elle
    clôt l'étape en faisant produire sur une vraie pile chaque issue des
    fiches précédentes. Elle introduit le clone complet, `exec`, le délai
    d'une étape, le résumé d'un job et le nombre de workers de Playwright.

### Entre les étapes 3 et 4 · Délais de construction et fixtures copiées

Ces fiches viennent de la rétro de l'étape 3. L'étape 4 s'appuie sur elles :
les lire après l'étape 3.

1. **[#112](journal/112-client-docker-run-bloque.md).** Elle reprend le délai
   de construction (#65) et le code de sortie de `docker run` (#68). Elle
   introduit la différence entre le client `docker run` et le conteneur,
   `AbortController`, `SIGKILL` et le faux `docker` en tête du `PATH`, que
   les tests des portes réutilisent.
2. **[#115](journal/115-fixtures-copiees-de-vrais-fichiers.md).** Elle
   applique la règle des fixtures copiées, née de #74. Elle introduit les
   artefacts d'une exécution, le rapport JSON de Playwright, les fichiers
   `cpu.stat` et `memory.peak` du cgroup v2, le défaut volontaire (idée du
   test par mutation) et `structuredClone`. Chaque porte part ensuite de
   `tests/real-fixtures.ts`.

### Étape 4 · Portes

1. **[#124](journal/124-format-registre-porte-relais.md), seule et en
   premier.** Elle introduit le socle de toutes les portes : résultat jugé et
   résultat relevé, non évaluable, registre ordonné, `@ts-expect-error`. Elle
   reprend `AbortController` (#112) et le journal d'accès (#67), et ajoute le
   champ `%a` de la valve d'accès.
2. **[#125](journal/125-copie-expurgee-legacy-candidat-essai.md) puis
   [#126](journal/126-premier-candidat-essai-claude.md), ensemble.** Elles
   produisent le candidat d'essai sur lequel les portes écrivent leurs
   fixtures. #125 introduit les commentaires Java, XML, JSP et `.properties`
   et l'isolement de Claude Code. #126 ajoute `claude -p`, le jeton
   d'abonnement et la fusion en merge commit (comparée au squash de #53).
3. **[#78](journal/78-ci-figer-chromium-dependances.md) puis
   [#149](journal/149-cache-depot-maven.md), ensemble (hors étape).** Elles
   figent la pile sur laquelle tournent les portes. #78 introduit le service
   `browser`, le serveur de Playwright et `connect`, l'empreinte d'index et
   de plateforme, et l'attribut `address` d'un connecteur (#8). #149 ajoute le
   cache de montage de BuildKit et `actions/cache`.
4. **[#128](journal/128-porte-accessibilite-axe-tableaux.md) puis
   [#129](journal/129-porte-xss-trois-ecrans.md), ensemble.** Les deux
   premières portes à navigateur, connectées au service `browser` (#78) et
   parcourant les écrans comme l'oracle (#35). #128 introduit axe-core,
   l'arbre d'accessibilité, `role="presentation"` et WCAG. #129 introduit le
   XSS, `addInitScript`, `exposeBinding`, `innerText` et `networkidle`.
5. **[#156](journal/156-exclure-claude-contexte-pile.md) (hors étape).** Elle
   raconte un incident de #129 et reprend l'empreinte du contexte de
   construction (#102) avec `.dockerignore`.
6. **[#130](journal/130-porte-valeur-temoin.md), puis
   [#153](journal/153-valeur-temoin-corps-non-lus.md) et
   [#158](journal/158-corps-absent-type-sans-interet.md).** #130 introduit le
   HAR vu par une porte, `recordHar`, base64 et la valeur témoin, et reprend
   la référence d'archivage (#7, #33). #153 et #158 corrigent la porte sur un
   corps non lu : `bodySize`, `Content-Type` et le type de média, avec le non
   évaluable de #124.
7. **[#134](journal/134-lighthouse-resultat-releve.md), puis
   [#160](journal/160-isoler-serveur-playwright-jeton.md),
   [#168](journal/168-navigateur-banc-injoignable.md) et
   [#169](journal/169-page-ne-joint-pas-run-server.md), ensemble.** Elles
   protègent le navigateur qui juge. #134 introduit Lighthouse, CDP et sa
   passerelle à jeton. #160 étend le jeton au serveur de Playwright (#78) et
   introduit `connectOptions`, la surcharge d'une fixture et l'interpolation
   de Compose. #168 introduit la règle 7 et la fixture de worker. #169
   introduit la boucle locale d'un conteneur, `--remote-debugging-pipe` et
   `fetch` en mode `no-cors`, et reprend la socket Unix (#66).
8. **[#163](journal/163-mesures-paralleles-vitest-verrou.md) (hors
   étape).** Elle reprend le verrou du banc (#69, #94) et `globalSetup` (#67),
   et introduit la matrice d'un job.
9. **[#131](journal/131-porte-role-par-rejeu.md), puis
   [#132](journal/132-porte-authentification-sans-identifiants.md),
   [#172](journal/172-numero-recopie-url-pas-fuite.md) (hors étape) et
   [#166](journal/166-porte-role-regle-differentielle.md).** Les portes par
   rejeu. #131 introduit le rejeu dans une autre session, le jeton anti-CSRF
   et le clic d'essai, et reprend les rôles du legacy (#6). #132 reprend
   l'authentification `BASIC` (#2) et `httpCredentials` (#32), et pose la
   règle différentielle. #172 ajoute l'en-tête `Location`, l'encodage
   pourcent et les références de caractères. #166 applique la règle de #132 à
   la porte de rôle.
10. **[#133](journal/133-comparaison-har-resultat-releve.md).** Elle lit les
    mêmes HAR que #130 et introduit le corps de requête, WebSocket et NFC.
11. **[#174](journal/174-alleger-processus-fiche-attente-ci.md) (hors
    étape).** Elle change la façon de travailler sur les tickets suivants.
    Elle reprend les mots-clés de fermeture (#54) et introduit
    `gh pr checks --watch`, les signaux dans un programme Go et `alarm` en
    Perl.
12. **[#135](journal/135-poids-bundle-resultat-releve.md) puis
    [#136](journal/136-porte-tsc-noemit.md), ensemble.** Livrées dans la même
    PR. #135 reprend le HAR (#130) et introduit les types de média
    JavaScript. #136 introduit TypeScript 7, le mode build, `.tsbuildinfo` et
    le gabarit Vite, et reprend `npm ci` (#23).
13. **[#137](journal/137-audit-dependances-osv-scanner.md), puis
    [#138](journal/138-analyse-statique-eslint.md) et
    [#180](journal/180-extensions-sans-casse-scripts-node.md).** Les outils
    d'analyse figés de l'ADR 0009, sur le modèle de #136. #137 introduit OSV,
    le mode hors ligne d'osv-scanner et la note CVSS. #138 introduit la
    configuration « flat » d'ESLint, `noInlineConfig` et les plugins de
    sécurité. #180 ajoute le champ `files`, `path.extname`, le shebang et le
    chargement des modules par Node.
14. **[#179](journal/179-pile-reconstruite-plateforme-construction.md) (hors
    étape).** Elle reprend la pile partagée entre worktrees (#92, #102) et
    les groupes de processus (#94), et introduit la plateforme d'une image et
    les dépendances optionnelles par plateforme.
15. **[#184](journal/184-mesures-sur-gates-fiche-166.md), puis
    [#187](journal/187-mesures-sur-donnees-des-portes.md) et
    [#189](journal/189-mesures-sur-code-oracle.md), ensemble (hors
    étape).** Elles reprennent la portée des jobs lourds (#76) et la matrice
    des mesures (#163). Elles introduisent la fermeture des imports, la
    donnée lue à l'exécution et la preuve sans commit cité.
16. **[#100](journal/100-etalonner-demarrage-sous-charge.md), en dernier
    (hors étape).** Elle reprend l'étalonnage et cgroup v2 (#72, #115) et les
    portes, sous la charge desquelles elle relève le démarrage. Elle
    introduit `memory.peak`, les limites de Docker et
    `docker inspect --format`.

### Entre les étapes 4 et 5 · Mesures comptées et étalonnage interrompu

1. **[#97](journal/97-provenance-mesures-comptees.md).** Elle reprend la
   mesure comptée et son contrôle (#73, #74) et la matrice des mesures
   (#163). Elle introduit l'exécution et la tentative d'un workflow, les jobs
   et les artefacts vus par l'API REST de GitHub, et `gh api`. La campagne de
   #200 s'appuie dessus.
2. **[#108](journal/108-calibrate-interruption-propre.md).** Elle applique à
   l'étalonnage l'interruption propre de la mesure (#71). Elle introduit
   `AsyncLocalStorage` et l'échéance de l'annulation d'un job, et reprend
   l'écriture atomique et la plateforme d'une image (#179).

### Étape 5 · Score et rapport

1. **[#197](journal/197-profil-run-fil-traceur.md), seule et en premier.**
   Elle pose le socle du score : profil par critère sans nombre global
   (ADR 0011), comparaison au legacy de la même campagne, cinq issues d'un
   résultat (#124), statut d'un test Playwright, variante d'une vraie fixture
   (#115). Elle reprend le contexte de construction Docker (#102).
2. **[#214](journal/214-valeur-temoin-corps-lus.md) (hors étape).** Elle naît
   d'une limite de #197 : la valeur témoin réussissait sur un candidat qui ne
   sert aucune page. Elle reprend la porte (#130, #153, #158), le HAR et
   `examined`.
3. **[#198](journal/198-pieges-correspondance-etats.md).** Elle ajoute les
   pièges au profil. Elle reprend les pièges à corriger et à préserver (#2,
   ADR 0001), la copie expurgée (#125) et le non évaluable de #214, et
   introduit la face à préserver d'un piège à corriger.
4. **[#195](journal/195-numero-poste-recopie-pas-fuite.md) puis
   [#216](journal/216-valeur-requete-reflet.md), ensemble (hors étape).**
   Elles prolongent #172 sur la porte d'authentification (#132). #195 ajoute
   le corps d'un `POST` et `decodeURIComponent`. #216 étend le reflet à toute
   valeur de la requête, avec `URLSearchParams` et l'assertion arrière.
5. **[#209](journal/209-npm-test-pile-seulement-si-besoin.md) (hors
   étape).** Les tests du score sont des fonctions pures : elle réserve la
   pile et le verrou aux tests qui la touchent. Elle reprend le verrou du banc
   (#94, #163) et #179, et introduit les projets Vitest, `vitest list` et
   `net.Socket.connect`.
6. **[#199](journal/199-releves-deterministes-har-axe.md).** Elle reprend la
   comparaison HAR (#133) et axe (#128), et introduit les constats tronqués et
   la comparaison en ensembles de couples.
7. **[#200](journal/200-campagne-releves-bruites.md) puis
   [#217](journal/217-measureid-unique-en-ci.md) (hors étape),
   ensemble.** #200 introduit la campagne, le relevé bruité, la référence
   instable, le LCP de Lighthouse (#134) et l'empreinte de contexte des
   images. Elle reprend la mesure comptée (#97) et `workflow_dispatch`. #217
   corrige l'identifiant de mesure que deux lancements de #200 ont partagé,
   avec `GITHUB_RUN_ID` et `GITHUB_RUN_ATTEMPT`.
8. **[#201](journal/201-audit-maven-legacy.md).** Elle reprend l'audit
   d'osv-scanner hors ligne (#137) et la campagne (#200). Elle introduit la
   résolution transitive d'un `pom.xml`, les portées Maven et
   `mvn dependency:list`.
9. **[#202](journal/202-profil-outil-hypothese.md).** Elle agrège les runs
   (#197 à #201) en profil d'outil et tranche l'hypothèse. Elle introduit la
   configuration, la faille non écartée, la campagne de démonstration,
   `git merge-base --is-ancestor`, le pathspec d'exclusion, la détection des
   déplacements et le chevauchement d'intervalles. Elle reprend le merge
   commit d'un candidat d'essai (#126, ADR 0010).
10. **[#203](journal/203-migrabench-report-pages.md), en dernier.** Elle
    montre tout le score dans deux pages. Elle introduit le rapport, la CSP
    et l'événement `request` de Playwright.

### Entre les étapes 5 et 6 · Préparer la campagne AS-IS

1. **[#113](journal/113-validite-etalonnage-contenu.md).** Elle reprend
   l'étalonnage (#72, #100) et l'empreinte de contexte (#102, #200), et
   introduit l'index d'image OCI, les attestations de BuildKit,
   `git ls-files` et `git merge-base --is-ancestor` (#202). Elle conditionne
   les mesures comptées de l'étape 6.
2. **[#205](journal/205-etat-art-troisieme-outil.md).** Elle se lit avant
   l'étape 6, qui fait tourner les trois outils. Elle introduit le mode non
   interactif, les conditions d'utilisation et les skills, et reprend le
   candidat d'essai (#126).
3. **[#225](journal/225-cout-run-journal-agent.md).** Elle ajoute le coût au
   profil d'un run et d'outil (#197, #202) et au rapport (#203). Elle
   introduit le flux `stream-json` de Claude Code, `usage` et `modelUsage`,
   JSON Lines et `maxBuffer`, et reprend le journal de l'agent du candidat
   d'essai (#126).
4. **[#118](journal/118-delai-commandes-docker.md).** Elle reprend le délai de
   construction de #112 et la panne du banc. Elle introduit
   `docker exec`, `docker version` comme question posée au seul démon,
   `SIGSTOP` et l'événement `close` de `spawn`.

### Étape 6 · Campagne AS-IS et publication

1. **[#89](journal/89-etalonnage-releves-plusieurs-jobs.md) puis [#206](journal/206-licence-du-depot.md), la phase A.**
   #89 reprend l'étalonnage (#72, #113) et introduit la matrice de
   jobs, `!cancelled()`, les relances et tentatives, les artefacts d'une
   matrice et `docker run --cpus`. #206 reprend les bases OSV figées et
   introduit les licences MIT, CC BY 4.0 et MPL-2.0, et celles des avis OSV.
2. **[#233](journal/233-configuration-2-modele-substitue.md), seule et avant les
   adaptateurs.** Elle fixe ce que lisent `agent-run` et le score. Elle
   introduit l'ascendance Git, la lignée principale et les fusions dans
   `git log`, le flux `stream-json` de Claude Code, le fil principal et les
   sous-agents.
3. **[#249](journal/249-liste-executions-etalonnage.md).** Elle prolonge #89. Elle introduit le numéro et la
   tentative d'une exécution, la rétention de GitHub Actions, l'API des
   exécutions et le journal de sécurité du compte.
4. **[#234](journal/234-agent-run-adaptateur-claude-code.md) puis
   [#250](journal/250-controles-campagne-independants-verdict.md), ensemble.** #234
   lit les formats de #233. Elle introduit les limites et l'arrêt
   d'un conteneur, Claude Code sans interface et le journal de veille de
   macOS. #250 en tire le budget unique de relance, et introduit la mémoire
   de la VM de Docker Desktop et la plateforme du serveur Docker.
5. **[#236](journal/236-adaptateur-codex-passerelle-banc.md) puis
   [#256](journal/256-passerelle-claude-code-antigravity.md), ensemble.** #236 crée
   la passerelle du banc pour Codex. Elle introduit le réseau Docker
   interne, l'API Responses d'Ollama, le contexte d'un modèle local, les
   accès et la configuration de Codex. #256 y fait passer les deux autres
   outils, et introduit le tunnel `CONNECT`, la passerelle d'API de modèle,
   les événements envoyés par le serveur et l'effort.
6. **[#235](journal/235-adaptateur-antigravity-cli.md).** Elle se lit après #256,
   dont elle lit le journal. Elle introduit Antigravity CLI sans interface,
   l'accès par clé d'API, la mise à jour automatique, le quota de l'API
   Gemini, l'usage d'une réponse Gemini, le zéro omis en proto3 et la
   correction admise après le gel. Elle va jusqu'au lecteur de coût, écrit
   après #237.
7. **[#262](journal/262-kit-as-is-runs-controle.md) puis
   [#237](journal/237-gel-fin-phase-b.md), ensemble.** #262 introduit le kit, le run
   de contrôle et l'empreinte sha256. #237 fige le kit : elle introduit le
   plafond de durée, le quota par minute et le quota quotidien,
   `rate_limit_event`, et reprend le merge commit (ADR 0010).
8. **[#240](journal/240-scan-de-site-secrets.md) puis
   [#240](journal/240-page-publique-v1.md).** Les deux parties de la page publique
   faites avant la campagne. La première reprend le non évaluable et
   introduit les références de caractères HTML, le schéma d'authentification
   HTTP, les domaines réservés aux exemples et la protection des push de
   GitHub. La seconde reprend le rapport et introduit le 429 et le
   journal de la passerelle.
9. **[#281](journal/281-quota-predicat-routes-partage.md) puis
   [#286](journal/286-revue-page-publique-arrets.md), ensemble (hors étape).** Elles
   corrigent la page de #240 : un motif des routes partagé avec le score
   (#281), puis la revue de Gemini et N des arrêts comptés (#286). #281
   introduit l'ancrage d'une alternative dans une expression régulière et les
   chemins gelés ; #286, l'arrêt compté et le relevé `agent-run.json`.
10. **[#275](journal/275-kit-as-is-declaration-configuration.md) (hors étape) puis
    [#238](journal/238-phase-c-runs-agents.md), ensemble.** #275 débloque les PR de
    run : le test du kit compare la seule déclaration d'une configuration.
    #238 raconte la phase C. Elle introduit le run compté, l'ordre par
    tours et le hors budget, et reprend le merge commit et le journal de la
    passerelle.
11. **[#279](journal/279-jamais-supprimer-un-worktree.md) (hors étape).** Une règle de
    `CLAUDE.md`, venue des worktrees de la phase C. Elle introduit le
    worktree Git et `git switch --detach`.
12. **[#241](journal/241-guide-v1.md) puis [#294](journal/294-guide-revue-externe-284.md)
    (hors étape), ensemble.** #241 introduit les niveaux de preuve du guide,
    k sur N d'un piège, les classes Unicode des expressions régulières,
    `in` et `Object.hasOwn`, et les ancres des titres de GitHub. #294 ferme
    les contournements de sa revue externe : normalisation NFC, catégorie
    `Cf`, adresses `javascript:`.
13. **[#293](journal/293-parametre-candidate-workflow-mesures.md) (hors étape),
    [#239](journal/239-phase-d-mesure-campagne.md) puis
    [#297](journal/297-corrections-starts-lanceur-phase-d.md) (hors étape),
    ensemble.** La phase D. #293 reprend la provenance des mesures comptées
    (#97) et introduit les entrées d'un `workflow_dispatch`, l'injection de script et les jobs d'une exécution
    dans l'API. #239 reprend l'étalonnage de #249 et introduit le fichier
    `campaign/2`, la limite de jobs simultanés, `created_at` et `started_at`
    d'un job. #297 introduit le job repris d'une tentative à l'autre.
14. **[#240](journal/240-page-publique-vraie-campagne.md) puis
    [#241](journal/241-contenu-mesure-guide.md), ensemble.** La page et le guide sur
    la vraie campagne. #240 introduit le scénario non atteint, le 503 et la
    gamme d'un modèle, et reprend le non évaluable. #241 introduit la clé
    d'un « mesuré » et le piège non vérifié.
15. **[#243](journal/243-mise-en-ligne-github-pages.md) puis
    [#242](journal/242-questions-lecture-non-technique.md), en dernier.** #243
    introduit la source de publication de Pages, les permissions
    `pages: write` et `id-token: write`, et la dépublication. #242 prépare la
    lecture non technique : question ouverte, test avec un animateur.

## Rétros

- **Étape 1 · Application legacy de test** : pas de rétro écrite.
- **Étape 2 · Oracle** : le « Constat » de l'issue
  [#52](https://github.com/karAmmi12/migrabench/issues/52).
- **Étape 3 · Contrat de candidat et runner** :
  [`retros/etape-3.md`](retros/etape-3.md).
- **Étape 4 · Portes** : [`retros/etape-4.md`](retros/etape-4.md).
- **Étape 5 · Score et rapport** : [`retros/etape-5.md`](retros/etape-5.md).
- **Étape 6 · Campagne AS-IS et publication** :
  [`retros/etape-6.md`](retros/etape-6.md).
