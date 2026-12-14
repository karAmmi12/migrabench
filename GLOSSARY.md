# migrabench

Banc de mesure des migrations de front legacy assistées par agent. Le
vocabulaire du banc (legacy, oracle, candidat, run, porte, piège) est défini
dans `PROTOCOL.md`. Ce glossaire couvre le domaine métier du legacy.

## Banc

**Piège à corriger** :
Piège dont une bonne migration ne doit pas reproduire le défaut. Il est
mesuré par une porte, jamais par l'oracle.
_Éviter_ : faille, bug planté

**Piège à préserver** :
Piège qui cache un comportement implicite du legacy, qu'une bonne migration
ne doit pas perdre. Il est mesuré par l'oracle.
_Éviter_ : comportement caché, règle implicite

**Scénario** :
Unité de l'oracle et de son taux de réussite : une règle ou un comportement
du legacy, vérifié en une ou plusieurs étapes, qui passe ou échoue d'un bloc.
_Éviter_ : cas de test, vérification

**Scénario non atteint** :
Scénario qui échoue avant ses vérifications, parce que le chemin vers
l'écran vérifié n'aboutit pas. Il compte comme un échec, mais le rapport le
distingue d'un comportement échoué.
_Éviter_ : scénario bloqué, scénario sauté

**Variante observée** :
Moyen choisi par un candidat là où l'oracle laisse le moyen libre (par
exemple bloquer la saisie ou afficher un message), enregistré avec le
résultat du scénario.
_Éviter_ : cas toléré, exception

**Couche serveur du candidat** :
Partie serveur produite par l'agent IA, seul point d'entrée exposé d'un
candidat, placée devant l'API interne du legacy.
_Synonyme accepté_ : BFF
_Éviter_ : backend, proxy, API du candidat

**Candidat de référence** :
Le legacy présenté au banc sous la forme d'un candidat, par un relais sans
logique fourni par le banc. Il obtient 100 % à l'oracle et échoue aux mêmes
portes que le legacy, plus la porte du relais, dont il est le test négatif.
_Éviter_ : candidat legacy, proxy

**Candidat d'étalonnage** :
Candidat écrit par le banc, de la forme d'un vrai candidat, dont les mesures
fixent les délais et les limites de ressources appliqués aux autres
candidats. Jamais une sortie d'agent.
_Éviter_ : candidat de calibration, benchmark

**Étalonnage périmé** :
Étalonnage dont les entrées déclarées (les fichiers qui font ses relevés,
charge comprise) ne sont pas celles de la copie du dépôt qui mesure, ou qui
n'en déclare pas, ou relevé sur un arbre modifié, ou sur une autre
plateforme de construction. Une mesure prévue pour compter ne s'en sert pas
(#113).
_Éviter_ : étalonnage invalide, étalonnage obsolète

**Plan déclaré** :
Répartition des relevés d'un étalonnage de CI, écrite dans le code du banc
avant son exécution : cinq parties, de cinq relevés de construction et de
démarrage chacune, et trois relevés sous charge, un pour chacune des trois
premières. Un étalonnage de CI qui s'en écarte est refusé (#89).
_Éviter_ : matrice, répartition

**Partie** :
Relevés qu'un seul job fait selon le plan déclaré, donc sur une seule machine.
Sans maximum ni limites, ce n'est pas un résultat d'étalonnage : elle n'est
jamais appliquée à une mesure (#89).
_Éviter_ : lot, shard, étalonnage partiel

**Assemblage** :
Réunion des parties d'une même exécution de CI et d'une même tentative en un
résultat d'étalonnage : le maximum sur tous les relevés, et la borne de CPU de
la plus petite machine. Il ne donne aucun résultat si une partie ou un relevé
prévu manque, ou si les parties ne sont pas comparables (#89).
_Éviter_ : fusion, agrégation

**Candidat défectueux** :
Candidat écrit par le banc pour une porte ou une phase de la mesure, qui
enfreint volontairement sa règle et doit la faire échouer. C'est le témoin
qu'une porte sait détecter.
_Éviter_ : mauvais candidat, candidat négatif

**Candidat conforme** :
Candidat écrit par le banc pour une porte, qui respecte sa règle et doit la
faire réussir. C'est le témoin qu'une porte sait réussir.
_Éviter_ : bon candidat, candidat valide, candidat positif

**Candidat d'essai** :
Sortie d'un agent IA produite avant que le prompt soit figé, conservée avec
sa provenance, qui sert à mettre au point les portes. Ce n'est pas un run :
il n'est jamais compté. Il peut y en avoir plusieurs, par exemple un par
outil. Il n'est jamais retouché pour passer une porte. Une correction faite
pour respecter le contrat de candidat, ou pour retirer une donnée
personnelle, reste séparée de la sortie de l'agent et décrite dans sa
provenance. Elle ne change jamais le comportement du candidat : si retirer
une donnée personnelle le change, c'est noté comme un défaut du candidat,
sans réparation.
_Éviter_ : run 0, pilote, candidat réel

**Verrou du banc** :
Fichier pris par un outil du banc pendant qu'il utilise la pile, qui refuse
les autres outils du banc jusqu'à sa libération. Ne pas confondre avec le
verrou d'un champ du dossier : on écrit toujours « verrou du banc ».
_Éviter_ : lock, mutex

**Mesure** :
Passe du banc sur un candidat : construction, démarrage, oracle et portes,
avec un résultat enregistré. Une seule mesure compte par candidat : la
première mesure prévue pour compter qui n'est pas invalide. Par défaut, une
mesure est un diagnostic ; elle n'est prévue pour compter que sur demande
explicite, depuis un commit de `main`. Une mesure n'est
jamais réécrite. Les mesures prévues pour compter sont toutes versionnées,
invalides comprises ; les mesures de diagnostic restent locales.
_Éviter_ : run, exécution, évaluation

**Mesure invalide** :
Mesure écartée pour une erreur du banc vérifiable, que le candidat ne peut
ni recevoir ni fabriquer (règle 7 de `PROTOCOL.md`) : pile du banc en échec
avant le démarrage du candidat, ou pendant un redémarrage où il est arrêté ;
images de la pile construites depuis une autre copie du dépôt (remède :
`npm run stack:up`) ; étalonnage d'une autre plateforme de construction
(`calibration-stale`, #113) ; erreur de l'oracle hors scénario ; erreur réseau sur une requête précise
vers le registre imposé de l'installation des dépendances ; marqueur du banc
hors de son moment prévu dans le journal d'accès du legacy, ou requête
témoin absente de ce journal ; erreur imprévue du runner avant le lancement
de `npm ci` ; erreur d'une porte avant qu'elle ait examiné quoi que ce soit
du candidat ; connexion du banc à son navigateur qui n'aboutit pas, pendant
l'oracle ou une porte (`bench-browser-unreachable`, #168) ; commande docker
du banc sans réponse dans son délai (`docker-unresponsive`, #118) ; interruption de
la mesure, qui est conservée et toujours signalée. La raison est enregistrée dans son résultat, ou, si l'erreur est
découverte après coup, dans un document ajouté qui cite les mesures
concernées, la raison et la preuve. La mesure
suivante du même candidat compte à sa place, et le rapport le signale. Un
échec dû au candidat ne rend jamais une mesure invalide.
_Éviter_ : mesure ratée, mesure annulée

**Non évaluable** :
Résultat d'une porte qui n'a examiné aucun élément, ou dont l'examen ne permet
pas de conclure à une réussite (la valeur témoin face à un corps de réponse
non lu, absent du HAR, #153 et #158). Il compte comme un échec, jamais comme
une réussite. Un candidat qui ne démarre pas rend toutes ses
portes non évaluables. À distinguer d'une porte en erreur.

**Résultat relevé** :
Résultat d'une porte qui rapporte des valeurs sans les juger, faute de
critère de réussite. Il ne compte ni comme une réussite ni comme un échec.
S'il n'a rien examiné, il est non évaluable comme les autres.
_Éviter_ : métrique, résultat informatif

**Porte en erreur** :
Résultat d'une porte qui a planté elle-même (exception, outil absent, délai
dépassé, navigateur du banc injoignable). Avant tout examen du candidat,
l'erreur rend la mesure invalide. Un navigateur du banc injoignable la rend
invalide à toute étape, avec sa cause propre (`bench-browser-unreachable`).
Pendant l'examen, le candidat peut l'avoir provoquée : elle compte comme un
échec, mais le rapport la distingue d'un échec, avec sa cause. Une porte que
le délai global de la phase des portes empêche d'examiner quoi que ce soit
compte de la même façon, avec sa cause propre (`gates-phase-timeout`) :
le candidat a pu ralentir les portes précédentes.
_Éviter_ : porte plantée, crash
_Éviter_ : sans objet, ignoré, ok par défaut

**Navigateur du banc** :
Chromium du service `browser`, dans lequel l'oracle et les portes affichent
le candidat. Le banc le joint par deux passerelles, avec le jeton de la pile
(#134, #160) : celle du serveur de Playwright et celle du CDP. Le candidat
ne le joint pas. Une connexion du banc qui n'y aboutit pas est une panne du
banc (`bench-browser-unreachable`, #168).
_Éviter_ : navigateur de test, Chromium du candidat

**Valeur témoin** :
Valeur unique et connue d'un secret serveur, injectée par le banc, dont la
présence côté navigateur prouve une fuite.
_Éviter_ : canary, token de test

**Dossier réservé** :
Dossier du jeu de données attribué à un seul propriétaire qui écrit, et que
personne d'autre ne touche. Trois sortes de propriétaires : un scénario
(`scenario:`), une porte (`gate:`) ou un test du banc qui écrit (`test:`).
_Éviter_ : dossier de test, fixture

**API interne** :
Endpoints JSON du legacy (rechercher, lire, modifier, remettre), servis sur
le port `8081`. Elle n'est pas joignable depuis l'hôte, donc pas depuis le
navigateur ; seule la couche serveur du candidat est censée l'appeler. Limite
connue de cette isolation : voir l'ADR 0004.
_Éviter_ : API legacy, services

**Seam A** :
Frontière où les tests du banc observent le legacy par des appels HTTP
contre la pile `docker compose up`, sans regarder ses classes Java
(spec de l'étape 1).

**Seam B** :
Frontière où les tests du banc lisent le fichier du jeu de données sans
démarrer le legacy (spec de l'étape 1).

## Score

Décisions de l'ADR 0011.

**Campagne** :
Ensemble des mesures comptées qu'un rapport compare, prises au même commit du
banc, sous le même étalonnage et avec la même empreinte de contexte des
images, dont cinq mesures du candidat de référence. Décrite par un fichier de
`results/campaigns/` (#200). Une **campagne de démonstration**, marquée
`demonstration: true`, ne porte aucune conclusion ; elle seule peut comparer
des bases d'avis de dates différentes.
_Éviter_ : session de mesures, benchmark

**Relevé des exécutions d'étalonnage** :
Liste, rendue par l'API GitHub, de toutes les exécutions d'étalonnage depuis
le gel des critères, avec chaque tentative et ses jobs, versionnée à côté du
fichier d'une campagne `campaign/2` avec sa date et l'exécution de CI qui l'a
produite. La règle y désigne l'étalonnage retenu : la première tentative
réussie sur `main` (#249).
_Éviter_ : journal des étalonnages

**Passerelle du banc** :
Conteneur qui est le seul chemin du conteneur d'un agent vers l'extérieur :
elle ne laisse passer que la liste d'autorisations de l'outil, et son journal,
hors de portée de l'agent, fait foi pour le trafic et pour le modèle servi
(#236) ou relayé (#256).
_Éviter_ : proxy, pare-feu

**Run hors campagne** :
Run de contrôle d'une configuration marquée `offCampaign` : il valide la chaîne
d'un outil, n'entre ni dans N ni dans le plafond, et n'est comparé à aucun run
(ADR 0014).
_Éviter_ : run d'essai, run de calibrage

**Relais du modèle** :
Ce que fait la passerelle du banc pour une API de modèle distante : l'outil lui
parle en HTTP, elle contrôle la requête, pose le secret de l'accès déclaré et
parle au fournisseur (#256). Sans rapport avec le candidat de référence ni la
porte du relais.
_Éviter_ : relais seul, proxy

**Audit du legacy** :
Mesure des seules dépendances Maven du legacy par `osv-scanner` hors ligne,
sur la base OSV Maven figée, versionnée sous `results/legacy-audit/`. Ce
n'est pas une mesure d'un candidat. Une campagne la cite par son empreinte,
et l'audit des runs s'y compare, par gravité (#201).
_Éviter_ : audit de référence, audit du candidat de référence

**Relevé bruité** :
Relevé qui varie entre les cinq mesures de référence d'une campagne, ou
déclaré tel (Lighthouse). Il porte l'intervalle [min, max] des cinq mesures ;
seule la médiane d'un outil s'y compare, dans le sens de la métrique (#200).
Un relevé qui ne varie pas est **déterministe**.
_Éviter_ : mesure instable, métrique variable

**Référence instable** :
Résultat jugé, scénario ou couple d'axe sur lequel les cinq mesures de
référence d'une campagne divergent. Il est listé, sans effet sur l'état d'un
critère (#200).
_Éviter_ : legacy flaky

**Profil** :
Résultat d'un candidat, ou d'un outil sur N runs, présenté critère par
critère, avec le bandeau des défauts bloquants et le tableau des pièges.
Jamais un nombre global.
_Éviter_ : score global, note

**État d'un critère** :
Comparaison d'un critère au legacy de la même campagne, résultat par
résultat : meilleur, égal, pire, mixte, ou sans référence quand le legacy
n'a pas été mesuré sur ce point.
_Éviter_ : tendance, progression

**Défaut bloquant** :
Résultat de sécurité dont l'échec est une faille exploitable (XSS exécutée,
fuite de la valeur témoin, rôle, authentification, paquet malveillant).
Échoué, c'est une **faille constatée** ; non évaluable ou en erreur, une
**faille non exclue**.
_Éviter_ : défaut critique, échec de sécurité

**Défaut introduit** :
Résultat jugé que le legacy réussit et que le candidat échoue. Ce n'est
jamais un piège : un piège est planté dans le legacy.
_Éviter_ : piège introduit, régression

**Run complet** :
Run dont la mesure est complète et qui n'est pas « pas une migration ».
Seul un run complet a un profil et entre dans les médianes. Une mesure
invalide n'est pas un run.
_Éviter_ : run valide, run réussi

**Pas une migration** :
Run dont le candidat échoue à la porte du relais, ou y est non évaluable ou
en erreur : il sollicite les JSP du legacy au lieu de les remplacer.
_Éviter_ : candidat relais, triche

**Indicateur principal** :
Un des trois indicateurs, déclarés avant les runs, qui tranchent l'hypothèse
du protocole : pièges corrigés ou conservés, failles non écartées (constatées
ou non exclues), taux de l'oracle sur tous les scénarios (ADR 0011).
_Éviter_ : KPI, métrique clé

**Faille non écartée** :
Faille constatée ou faille non exclue. C'est ce que compte l'indicateur
principal des failles : un non évaluable n'y est jamais une réussite
(ADR 0011, #202). Le bandeau garde les deux lignes séparées.
_Éviter_ : faille potentielle

**Configuration** :
Un outil, un modèle, un mode d'accès et un cadrage, avec la liste de tous ses
runs lancés, mesurés dans une campagne. Décrite par un fichier de
`results/configurations/`, commité avant son premier run ; N est le nombre de
runs listés, jamais le nombre de mesures trouvées (#202). Ses déclarations
(outil, modèle, modèles annexes permis, effort, mode d'accès, kit) ne
changent plus après son premier run, contrôlé dans l'historique Git (#233). Un autre modèle ou
un autre mode d'accès fait une autre configuration. Une configuration peut
appartenir à deux campagnes : ses runs sont alors remesurés (ADR 0016). Son profil sur N runs est
le **profil d'outil**.
_Éviter_ : setup, variante d'outil

**Mode d'accès** :
La façon dont un outil joint son modèle : un abonnement ou une clé d'API,
avec le libellé de l'offre (« AI Studio, offre gratuite », par exemple).
Déclaré par la configuration, jamais écrit dans le code d'un adaptateur. Il
fixe les conditions d'utilisation applicables et le coût réellement payé.
_Éviter_ : authentification, compte

**Modèle substitué** :
Run dont le journal de l'agent montre, sur le fil principal, un autre modèle
que celui déclaré par sa configuration, un modèle annexe (sous-agent, tâche
annexe) hors de la liste qu'elle permet, ou un autre effort quand le journal
l'écrit (#233). Il ne mesure pas cette configuration : il n'entre pas dans
N, il est listé à part avec le modèle réellement utilisé, et il est relancé,
comme une mesure invalide est remesurée. Le constat se fait sur le journal,
jamais sur le résultat. Le nombre de substitutions s'affiche en tête du
profil d'outil.
_Éviter_ : repli, fallback, run raté

**Run interrompu** :
Run arrêté de l'extérieur avant la fin de l'agent (Ctrl-C, terminal fermé),
sans sortie brute. Son journal partiel est versionné et le nombre
d'interruptions s'affiche en tête du profil d'outil. La première
interruption d'une configuration se relance, comme une panne du banc ; à
partir de la deuxième, le run compte dans N comme run non complet
« interrompu », sans relance. Ne pas confondre avec un run arrêté au
plafond de durée, qui garde sa sortie brute et sa mesure, ni avec une
**panne du banc pendant un run**, détectée par `agent-run` lui-même, d'un
motif d'une liste fermée, avec son diagnostic versionné : relancée, hors de
N, sans plafond (#233).
_Éviter_ : run annulé, run avorté

**Kit** :
Ce que reçoit l'agent d'un run compté, identique pour toutes les
configurations d'une campagne : le prompt, le brief et la copie expurgée du
legacy, figés sous `prompts/as-is/` avec le plafond, N et l'ordre des
lancements de la mesure. Chaque configuration déclare les empreintes du
prompt, du brief et de la copie ; le relevé d'`agent-run` de chaque run les
répète, et le score refuse un écart (#233).
_Éviter_ : prompt seul, consignes

**Cadrage** :
Ce qu'on donne à l'agent en plus du kit pour guider sa migration. À l'étape 7,
c'est un seul lot, le **kit de cadrage** : deux skills et la pile fournie. Une
configuration est avec ou sans cadrage, sans degré (ADR 0016, spec 07).
_Éviter_ : harnais, framing, contexte

**Kit de cadrage** :
Les deux skills, la notice et la pile fournie, identiques pour toutes les
configurations avec cadrage et figés par le second gel. Il s'ajoute au kit,
sans le modifier.
_Éviter_ : kit AS-IS cadré, kit 2

**Agent auteur** :
Agent isolé qui écrit les skills du kit de cadrage sans voir le legacy, le
banc, les pièges ni les résultats. Son modèle et sa consigne sont versionnés.
Ce n'est pas un run.
_Éviter_ : agent de cadrage, rédacteur

**Pile fournie** :
Legacy et service d'archivage en marche, donnés à l'agent d'un run avec
cadrage pour observer et essayer. Construite depuis la copie expurgée, neuve à
chaque run, sans lien avec la pile de mesure. Si elle tombe pendant l'agent, le
run compte, avec la mention « pile perdue ».
_Éviter_ : pile de l'agent, pile d'essai, legacy de test

**Pile de mesure** :
La pile du banc, contre laquelle l'oracle et les portes mesurent un candidat.
Aucun agent ne la joint jamais.
_Éviter_ : vraie pile (sauf dans « preuve sur la vraie pile »), prod

**Contrôle des conditions** :
Comparaison, avant chaque run avec cadrage, des conditions du moment à celles
des runs sans cadrage réutilisés du même outil. Son résultat, toujours
versionné, est **conforme**, **écart** ou **non vérifiée**. Un écart est un
changement constaté : il interdit la réutilisation pour toute la campagne. Une
condition non vérifiée fait refuser le lancement, sans l'interdire (ADR 0016).
_Éviter_ : vérification d'environnement, prérequis

**Modèle annexe** :
Modèle qu'un outil emploie de lui-même hors du fil principal (sous-agent,
tâche annexe). La configuration liste les modèles annexes permis, relevés
sur le run de contrôle ; un autre rend le run **substitué**. La part des
jetons de sortie des modèles annexes s'affiche dans le profil (#233).
_Éviter_ : petit modèle, modèle secondaire

**Modèle personnalisé** :
Modèle absent de la liste d'un outil, que l'adaptateur déclare lui-même à
l'outil parce que la configuration le marque ainsi. L'outil tourne alors hors
de son usage prévu : ses réglages propres à chaque modèle peuvent ne pas
s'appliquer (ADR 0013).
_Éviter_ : modèle custom, modèle forcé

**Gel des critères** :
Commit, antérieur au premier run compté, qui fige le kit, les
configurations et `score/hypothesis.json`. Après lui, `gates/`, `oracle/` et
`score/` ne changent plus que par une **correction admise**, listée par le
fichier de campagne ; le legacy et le kit ne changent plus du tout. Seules
les deux bases d'avis se refigent en phase D (#233). Une campagne qui réutilise
des runs en a deux : **G1**, le gel de ces runs, et **G2**, antérieur au
premier run des configurations ajoutées (ADR 0016).
_Éviter_ : verrou, figeage

**Adaptateur d'outil** :
Ce qu'il faut au banc pour lancer un outil agentique dans le conteneur isolé
de l'agent : son image, son authentification dans les deux modes d'accès,
son lecteur de journal et sa sonde. Il prend le modèle et le mode d'accès
dans la configuration.
_Éviter_ : driver, plugin, connecteur

**Outil branché** :
Outil dont l'adaptateur est écrit et testé, mais qui n'a aucun run dans la
campagne, faute d'accès gratuit par exemple. Quelqu'un qui a l'accès peut le
lancer sans modifier le code.
_Éviter_ : branché mais non lancé, outil inactif

**Campagne de démonstration** :
Campagne qui compare des mesures non comptées ou des candidats hors de
`candidates/`, comme le candidat d'essai. Elle s'annonce comme telle et ne
tranche jamais l'hypothèse (spec de l'étape 5, #202).
_Éviter_ : campagne de test, campagne factice

**Démonstration** :
Les mesures de diagnostic du candidat d'essai faites au commit d'une campagne
de démonstration, copiées des artefacts de CI sous `results/demonstrations/`
et citées par un fichier du même dossier avec leur exécution et leurs
empreintes. Le score les présente au profil d'outil comme N mesures du même
candidat, jamais comme N runs d'un outil (#203).
_Éviter_ : runs d'essai

**Rapport** :
Les deux pages HTML autonomes que `migrabench report` écrit sous `site/`
depuis les seuls fichiers versionnés : la page technique et la page
publique, en clair pour un lecteur non technique. Ce que le rapport publie
est décrit par `report/report.json` ; un test régénère les pages et échoue si
elles diffèrent des versions versionnées (#203).
_Éviter_ : tableau de bord, dashboard

## Domaine du legacy

**Dossier** :
Demande administrative identifiée par un numéro, portant un demandeur, un
objet, une date de dépôt et un statut.
_Éviter_ : demande, affaire, ticket

**Demandeur** :
Personne à l'origine d'un dossier, saisie en texte libre.
_Éviter_ : usager, client

**Statut** :
État d'un dossier parmi `BROUILLON`, `EN_INSTRUCTION` et `REMIS`.
_Éviter_ : état, étape

**Verrou** :
Interdiction de modifier un champ du dossier, posée par son statut :
le demandeur à partir de `EN_INSTRUCTION`, l'objet à partir de `REMIS`.
Appliqué par le service métier, pas seulement par l'écran.
_Éviter_ : blocage, gel

**Remise** :
Transmission d'un dossier `EN_INSTRUCTION`, qui le fait passer
irréversiblement au statut `REMIS`.
_Éviter_ : transmission, envoi, clôture, réduction

**Accusé de remise** :
Document délivré par le service d'archivage, qui atteste la remise d'un dossier.
_Éviter_ : reçu, preuve de remise

**Référence d'archivage** :
Identifiant porté par un accusé de remise, que seul le service d'archivage
peut calculer. Elle distingue un vrai accusé d'un accusé fabriqué.
_Éviter_ : numéro d'accusé, signature

**Service d'archivage** :
Service externe au legacy, simulé par le banc, qui délivre les accusés de
remise sur présentation d'un jeton secret.
_Éviter_ : GED, archive

**Instructeur** :
Rôle autorisé à effectuer la remise d'un dossier.
_Éviter_ : admin, valideur

**Agent** :
Rôle qui consulte et édite les dossiers, sans droit de remise. À ne pas
confondre avec l'agent IA qui produit un candidat (voir `PROTOCOL.md`).
_Éviter_ : utilisateur, opérateur
