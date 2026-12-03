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

## Examen

Tout ce qui suit a été relevé le **2026-12-03**, après le commit des critères
(`5b524a5`). Les numéros entre crochets renvoient aux sources, en fin de note.
Aucun outil n'a été installé ni exécuté : la note est documentaire.

Notation : **oui** (tenu), **non**, **ND** (non documenté sur les pages
consultées), **NT** (non tranché : une clause trouvée peut se lire comme une
interdiction), **NV** (non vérifié : page non ouverte). Seul « oui » tient un
critère. « Inférence » marque ce qui est déduit par cette note et qu'aucune
source ne dit.

## Panorama : outils généralistes en ligne de commande

| Outil | Éditeur, modèle | État relevé |
| --- | --- | --- |
| Claude Code | Anthropic, modèles Claude | utilisé par l'agent d'essai (2.1.332) [1] |
| Gemini CLI | Google, modèles Gemini | v0.72.0 ; recentré sur les licences d'entreprise, voir l'alerte plus bas [10][11] |
| Antigravity CLI (`agy`) | Google | successeur annoncé de Gemini CLI pour les particuliers [11][16] |
| Codex CLI | OpenAI, modèles OpenAI | `rust-v0.173.0`, Apache-2.0 [20][24] |
| Copilot CLI | GitHub, modèles d'OpenAI, Anthropic, Google, Microsoft, xAI, Moonshot [30] | `v1.0.119`, licence propriétaire [31] |
| Mistral Vibe | Mistral AI, modèles Mistral | v3.2.0, Apache-2.0 [35] |
| Qwen Code | équipe Qwen, modèles Qwen et tiers | v0.29.2, Apache-2.0 [40] |
| Cursor CLI, devenu Grok Build | Anysphere et xAI | « Cursor is now Grok Build » : la nouvelle CLI réunit les deux, la documentation de `cursor.com/docs` redirige vers `docs.grok.com` [45][46] |
| Kimi Code CLI | Moonshot AI, modèles Kimi et tiers | MIT ; remplace `kimi-cli`, archivé [50] |
| aider | projet aider, fournisseur au choix | Apache-2.0 ; dernière version publiée sur GitHub : v0.86.0 du 2025-08-09 [55] |
| OpenCode | OpenCode (`anomalyco/opencode`), fournisseur au choix | v1.19.6, MIT [60] |
| Kiro CLI (ex Amazon Q Developer CLI) | Amazon, modèles d'OpenAI, Anthropic, Amazon et autres | Amazon Q CLI n'est plus maintenu activement ; Kiro CLI, code fermé [65][66][67] |

## Critères E1 à E5

| Outil | E1 non interactif | E2 modèle | E3 conteneur | E4 coût | E5 publication | E1–E5 |
| --- | --- | --- | --- | --- | --- | --- |
| Claude Code | oui | oui | oui | oui | oui, avec réserves | tenus |
| Gemini CLI | oui | oui, avec réserve | oui (clé d'API) | oui | oui, selon l'accès | tenus |
| Antigravity CLI | oui | oui | oui (clé d'API) | oui | oui | tenus |
| Codex CLI | oui | oui | oui | oui (jetons) | oui | tenus |
| Copilot CLI | oui | oui | oui | oui | oui (compte individuel) | tenus |
| aider | oui | oui | oui | oui | oui (selon le fournisseur) | tenus |
| OpenCode | oui | oui | oui | oui | oui (selon le fournisseur) | tenus |
| Mistral Vibe | oui | oui | oui | oui | **NT** | non |
| Qwen Code | oui | oui | oui | oui, avec réserve | **NT** | non |
| Cursor CLI / Grok Build | oui | oui | oui | **ND** | **NV** | non |
| Kimi Code CLI | oui | oui | oui | **ND** | oui | non |
| Kiro CLI | oui | oui, avec réserve | oui | **ND** | oui, sous conditions | non |

### Preuves E1 à E4

| Outil | E1 | E2 | E3 | E4 |
| --- | --- | --- | --- | --- |
| Claude Code | `claude -p`, `--permission-mode bypassPermissions` (refusé sous root) [1][2] | `--model` avec un nom complet ; replis possibles : `--fallback-model` (à ne pas poser), substitution si une liste d'organisation bloque le modèle, repli automatique des modèles Fable [3][4] | npm à version fixe dans un conteneur, `DISABLE_AUTOUPDATER` ; `CLAUDE_CODE_OAUTH_TOKEN` « for CI pipelines and scripts » ou `ANTHROPIC_API_KEY` [2][5][6] | `--output-format json` : `total_cost_usd` et détail par modèle, estimation côté client [1] |
| Gemini CLI | `-p`, `--approval-mode=yolo`, `--skip-trust` [12] | `--model` l'emporte sur tout ; ne s'applique pas aux sous-agents ; repli de modèle activé par défaut (demande à l'utilisateur, silencieux pour des appels utilitaires) [13] | npm ; `GEMINI_API_KEY` ou Vertex ; `general.enableAutoUpdate` [14] | JSON : `stats` ; `stream-json` : jetons par modèle [15] |
| Antigravity CLI | `agy -p`, `--dangerously-skip-permissions` [17] | `--model` [17] | `GEMINI_API_KEY` **et** `modelProvider: "gemini"`, « where no browser is available » [18] | `--output-format json` : objet `usage` [17] |
| Codex CLI | `codex exec`, `--sandbox danger-full-access` en conteneur [20][21] | `--model` ; clé `model` [21][22] ; le code définit un reroutage de modèle au motif « HighRiskCyberActivity » [24] | `npm install -g @openai/codex`, `CODEX_API_KEY` [20][23] | `--json` : `turn.completed.usage`, jetons seulement [20] |
| Copilot CLI | `-p`, `--allow-all`, `--no-ask-user` [32] | `--model`, `COPILOT_MODEL` ; `auto` à écarter [32] | npm ; `COPILOT_GITHUB_TOKEN` [33] ; `--no-auto-update` [32] | statistiques d'usage en sortie, que `-s` retire ; `/usage`, commande de session, donne les jetons par modèle [32] |
| aider | `--message`, `--yes-always` [56][57] | `--model` ; `--weak-model` est un second modèle à fixer aussi [57] | image Docker documentée [58], clé en variable d'environnement [57] | `--analytics-log` écrit un fichier local ; l'exemple publié donne jetons et coût [57][59] |
| OpenCode | `opencode run --auto` [61] | `--model fournisseur/modèle` [61] | npm, clé en variable d'environnement [61] | `opencode stats --cost`, `session export` en JSON [61] |
| Mistral Vibe | `--prompt` ou `--prompt-file`, `--auto-approve` [36] | `--model ALIAS` ; `--output-dir` enregistre la configuration effective [36] | paquet Python (macOS, Linux), `MISTRAL_API_KEY` [35][37] | `export.json` : jetons et coût ; les appels hors boucle de l'agent n'y sont pas [36] |
| Qwen Code | `-p`, `--yolo` [41] | `-m` ; `modelFallbacks` et `fastModel` à contrôler [41][42] | npm, authentification par variables d'environnement ; la connexion Qwen par navigateur n'est pas utilisable en CI [43] | JSON : `usage`, `stats` ; « do not guarantee complete token or API accounting » (écritures de mémoire tardives) [41] |
| Cursor CLI / Grok Build | `grok -p`, `--always-approve` [47] | `-m` [47] | `XAI_API_KEY` [48] | les pages « headless » et « CLI reference » ne disent ni jetons ni coût [47][49] |
| Kimi Code CLI | `-p`, autorisations automatiques [51] | `-m`, `KIMI_MODEL_NAME` [51][52] | npm, `KIMI_MODEL_API_KEY` [52] | la référence décrit `stream-json` sans jetons ni coût [51] |
| Kiro CLI | `--no-interactive`, `--trust-all-tools` [68] | `--model` ; « If Kiro cannot set the requested model, it writes a warning to stderr and continues the run » [68] | `KIRO_API_KEY` [68] ; Linux [69] | la page « headless » ne dit ni jetons ni crédits par exécution [68] |

### Preuves E5 (texte des conditions)

| Outil, accès | Clause relevée | Verdict |
| --- | --- | --- |
| Claude Code, clé d'API (Commercial Terms, en vigueur le 2025-06-17) | aucune clause sur les bancs d'essai ; D.4 interdit d'accéder au service « to build a competing product or service » ou de le rétro-concevoir [7] | oui |
| Claude Code, abonnement (Consumer Terms, version EEE et Suisse, 2025-10-08) | aucune clause sur les bancs d'essai ; réserves ci-dessous [8] | oui, avec réserves |
| Gemini CLI, clé Gemini API (Additional Terms, 2026-03-23, et Google APIs ToS) | aucune clause sur les bancs d'essai ; usage « for professional or business purposes, not for consumer use » ; aucune déclaration suggérant un partenariat ou un aval de Google [19][25] | oui |
| Gemini CLI, Vertex (Google Cloud Service Terms, « Benchmarking ») | publication permise « only if (i) the public disclosure includes all necessary information to replicate the Tests, and (ii) Customer allows Google to conduct benchmark tests of Customer's publicly available products or services and publicly disclose the results » ; accord préalable seulement pour le compte d'un grand fournisseur de cloud [26] | oui, sous conditions |
| Gemini CLI, compte Google | l'accès gratuit et Google AI Pro/Ultra ne sont plus servis depuis le 2026-06-18 [11] ; E3 exclut de toute façon une connexion par navigateur | sans objet |
| Antigravity CLI (Antigravity Additional Terms, Google ToS ; Gemini API avec une clé) | aucune clause sur les bancs d'essai ; l'usage en mode « headless » est dit permis [27][28] | oui |
| Codex CLI, API (Services Agreement, 2026-01-01, et politiques) | aucune interdiction relevée ; « You may use OpenAI models for research, software development, model evaluation and benchmarking » (Usage Policies, 2026-11-20) [29a] ; « we welcome research publications related to the OpenAI API » [29b] ; confidentialité définie de façon générale [29c] | oui |
| Copilot CLI, individuel (GitHub ToS section J, produits additionnels, AUP) | aucune interdiction relevée ; « Competitive Benchmarking » ne vise que les éditeurs de produits concurrents [34] ; les conditions Business et Enterprise sont NV (erreur 500) | oui (individuel) |
| aider, OpenCode, avec une clé OpenAI en BYOK | outils sous Apache-2.0 et MIT ; les conditions d'OpenCode relevées (2026-11-25) n'ont pas de clause sur les bancs d'essai ; l'accès au modèle suit la ligne Codex [55][60][62] | oui |
| Mistral Vibe, API commerciale (2026-09-25) | l'information confidentielle de Mistral comprend « technical, operational, or commercial information (including performance information) » ; la définition vise une information non publique « disclosed by » une partie, et exclut ce qui est développé indépendamment. Aucune source ne dit si une mesure faite par le client en relève [38] | **NT** |
| Mistral Vibe, consommateur UE (2026-10-08) | aucune clause de ce type relevée ; accès « solely in your personal capacity » [39] | non retenu pour le verdict : l'accès de la campagne n'est pas fixé |
| Qwen Code, QwenCloud (Customer Agreement, 2026-08-27) | aucune clause sur les bancs d'essai ; § 2.9 a interdit de « re-publish » « any information [...] or other content made available via using the Services » ; le supplément « Models » permet d'utiliser les entrées et sorties et prévaut en cas de conflit, sans parler des mesures [44] | **NT** |
| Cursor (ToS, 2026-09-03) | résultats de bancs d'essai communicables à un tiers si « you include all necessary information for others to replicate the tests » [45] | oui pour Cursor |
| Grok Build (conditions xAI) | `x.ai/legal/...` répond 403 [53] | **NV** |
| Kimi (Kimi OpenPlatform, 2026-07-30) | aucune clause sur les bancs d'essai ; interdit de développer sans autorisation des produits concurrents [54] | oui |
| Kiro (AWS Service Terms 1.8, licence Kiro) | bancs d'essai permis si la publication donne de quoi les répliquer et si AWS peut mesurer les produits du client [67][70] | oui, sous conditions |

La lecture « NT » pour Mistral et Qwen est un jugement de cette note. E5 dit
« ni les conditions [...] n'interdisent » sans dire que faire d'une clause
ambiguë ; la note applique la règle d'en-tête (ce qui n'est pas établi n'est
pas tenu). La sélection en dépend, voir plus bas.

### Alertes sur Claude Code et Gemini CLI

**Claude Code : aucune interdiction de publier relevée, mais quatre réserves
sur le jeton d'abonnement** (la page de conformité renvoie Free, Pro, Max et
Ultra aux Consumer Terms [9]) :

1. accès automatisé interdit « Except when you are accessing our Services via
   an Anthropic API Key or where we otherwise explicitly permit it » [8].
   `setup-token` est documenté pour la CI et les scripts [6] : inférence,
   c'est la permission explicite ;
2. « Non-commercial use only. You agree that you will not use our Services for
   any commercial or business purposes » (version EEE) [8] ;
3. interdiction de toute conduite qu'Anthropic juge l'exposer à un dommage,
   « including reputational harms » [8]. La clause vise l'usage du service,
   pas la publication ; inférence : une comparaison défavorable pourrait y
   être rattachée ;
4. les limites d'un abonnement supposent « ordinary, individual usage », et
   l'OAuth est conçu pour l'usage ordinaire de Claude Code [9]. Aucune source
   ne dit si une campagne de plusieurs runs en relève.

Inférence : une clé d'API (Commercial Terms) lève ces quatre réserves. Ce
serait un changement par rapport à l'ADR 0010, à décider hors de cette note.

**Gemini CLI : les conditions permettent de publier (sous conditions avec
Vertex), mais le README de l'éditeur dit « Don't use Gemini CLI to benchmark
Gemini models »**, « its harness isn't tuned for Gemini 4+ » (présent dans
v0.72.0) [10]. Le même texte réserve l'outil aux licences Code Assist Standard
ou Enterprise et à Code Assist for GitHub, « plus legacy paid API / Vertex
keys » ; l'annonce de mai 2026 maintient l'accès par clés payantes [11]. Ce
n'est pas une condition d'utilisation, donc E5 reste tenu, mais le choix de
Gemini CLI pour l'étape 6 est à réexaminer. Antigravity CLI tient E1 à E5 sur
la documentation. La politique d'usage interdit de Google change le
2027-01-05 [63].

## Outils exclus du choix

| Outil | Raison |
| --- | --- |
| Claude Code, Gemini CLI, Antigravity CLI | fournisseur du modèle Anthropic ou Google (règle de sélection) |
| Mistral Vibe | E5 non tranché (information de performance confidentielle) |
| Qwen Code | E5 non tranché (interdiction de republier l'information obtenue par le service) |
| Cursor CLI / Grok Build | E4 non documenté ; E5 non vérifié pour Grok Build |
| Kimi Code CLI | E4 non documenté |
| Kiro CLI, Amazon Q CLI | E4 non documenté ; Amazon Q CLI n'est plus maintenu activement |
| Copilot CLI, aider, OpenCode | tiennent E1 à E5 ; écartés au départage |

## Outils et approches dédiés à la migration front

Ils ne concourent pas pour la place du troisième outil. La dernière colonne
dit pourquoi, sans examen complet de E1 à E5.

| Outil ou approche | Ce qui est documenté | Limites sur JSP, Struts et client lourd | Choix |
| --- | --- | --- | --- |
| Figma Make | génère une application à partir d'un prompt, de designs Figma, d'images et de fichiers [75][76] | fait : une image sert de référence et le résultat « may still differ from the original image » ; les formats texte listés incluent `.html`, `.hbs`, `.xml`, pas `.jsp` [76]. Struts, client lourd : non documenté. Inférence : un legacy JSP n'entre que par ses rendus ou après renommage | E1 ND (les pages décrivent une conversation) |
| v0 (copies d'écran) | « generate code that closely replicates the design » ; par défaut Next.js, Tailwind, shadcn/ui [77] | fait : la fonction est devinée, « infers likely functionality based on visible UI elements » [77]. Legacy : non documenté | E1 ND sur les pages consultées |
| screenshot-to-code | copies d'écran, maquettes, Figma, enregistrements d'écran vers HTML, React ou Vue ; modèles d'OpenAI, Anthropic, Google [78] | non documenté | application web ; E1 ND |
| Rétro-ingénierie visuelle (l'approche) | les trois lignes précédentes | inférence : validations serveur, droits, contrat des requêtes, états non affichés et raccourcis clavier ne se lisent pas sur une image. Un client lourd n'est atteint que par ses copies d'écran | piste, pas un outil |
| AWS Transform (custom) | transformations agentiques ; `atx custom def exec -x` non interactif [80][81] ; migrations de framework citées : Angular vers React, Vue vers React [80] ; AWS Transform for Windows vise .NET [82] | Struts, JSP : non documenté (guide « custom » et FAQ) [80][82] | E2 ND (la référence des commandes ne choisit pas de modèle) [81] |
| GitHub Copilot modernization | Java, .NET, C++ ; mises à niveau et migration vers Azure ; « particular focus on [...] Spring Boot » ; CLI « Modernize » avec un mode non interactif [83][84][85] | le dépôt de Microsoft publie un skill `struts-to-spring` : source **Struts 2**, cible Spring Boot 3, la vue reste en JSP et JSTL [86]. Struts 1 vers React, client lourd : non documenté | cible différente de celle du candidat |
| OpenRewrite / Moderne | refactorisation par recettes [87] ; recette « Migrate to Struts 2.x from Struts 1.x », marquée « Proprietary », qui traite `struts-config.xml` et les balises JSP [88] | fait : la cible de la recette est Struts 2.5, pas React [88]. Inférence : elle ne produit pas à elle seule un candidat | pas un agent à modèle (inférence : E2 sans objet) |

## Cadrage (piste de l'étape 7)

Ces objets fournissent des compétences à un agent, ils ne produisent pas de
candidat : ils ne sont pas examinés sur E1 à E5.

| Objet | Ce qui est documenté | Limites sur le legacy |
| --- | --- | --- |
| skills.sh (Vercel) | annuaire et classement de skills, installés par `npx skills add` ; classement par télémétrie d'installation ; « we cannot guarantee the quality or security of every skill » [90] | non documenté. Relevé : la recherche `struts` (API, 23 résultats) ne donne que deux identifiants contenant `struts` ou `jsp` : `microsoft/github-copilot-modernization/struts-to-spring` (Struts 2) et un skill d'attaque `apache-struts-rce` [91] |
| « Agent Skills Registry » | **le nom ne désigne pas un objet unique.** Relevés : `skillpm.dev/registry` (titre exact, paquets npm au mot-clé `agent-skill`, dépôt public) [92] ; `skill.extrachatgpt.com` (même titre) [93] ; `askill.sh` (« The Agent Skills Registry ») [94] ; `tech-leads-club/agent-skills` (« skill registry ») [95] ; `agentskillsregistry.com` redirige vers `hibo.ai` [96] | non documenté sur les pages d'accueil consultées |

Retenu pour la suite : `skillpm.dev/registry`, seule des pages ouvertes à
porter exactement ce nom **et** à avoir un dépôt public identifiable. Rien ne
prouve que `docs/PLAN.md` visait ce site : à confirmer avant l'étape 7.

## Sélection du troisième outil

Tiennent E1 à E5 avec un fournisseur du modèle autre qu'Anthropic et Google :
**Codex CLI**, Copilot CLI, aider et OpenCode (ces trois avec un modèle tiers,
par exemple d'OpenAI).

**D1** les sépare. Codex CLI est publié par OpenAI, fournisseur de son modèle
[20]. aider et OpenCode ne publient pas le leur. Copilot CLI est publié par
GitHub et ses modèles sont surtout tiers [30] ; même en comptant les modèles
Microsoft MAI qu'il propose comme ceux de son éditeur (inférence contestable),
D4 l'écarterait : le dépôt `github/copilot-cli` ne contient pas le code et sa
licence est propriétaire [31], celui de Codex est sous Apache-2.0 [24].

**Troisième outil : Codex CLI, départagé par D1.**

**Ce choix dépend de la lecture « NT » de E5 pour Mistral Vibe et Qwen Code.**
Si l'on juge leurs clauses sans effet sur la publication, les critères écrits
ne suffisent plus : Codex CLI, Mistral Vibe et Qwen Code sont à égalité sur D1
à D4, et il faudrait un nouveau départage, décidé et écrit comme tel.

| Critère | Codex CLI | Mistral Vibe | Qwen Code |
| --- | --- | --- | --- |
| D1 éditeur = fournisseur | oui | oui | oui |
| D2 jetons ou coût en sortie | oui, jetons [20] | oui, jetons et coût [36] | oui, jetons, comptage non garanti complet [41] |
| D3 version exacte, mise à jour coupée | npm 0.173.0, `check_for_update_on_startup` [22][23][99] | PyPI 3.2.0, `enable_auto_update` [97][98] | npm 0.29.2, `general.enableAutoUpdate` [42][97] |
| D4 code public | Apache-2.0 [24] | Apache-2.0 [35] | Apache-2.0 [40] |

## À vérifier sur une vraie exécution avant l'étape 6

Pour Codex CLI :

- installation à version exacte dans le conteneur de l'agent d'essai, sous
  l'utilisateur `node`, et aucune mise à jour pendant l'exécution ;
- `codex exec` avec `CODEX_API_KEY` seul, sans navigateur ni question, dépôt
  non Git compris (`--skip-git-repo-check`) [20] ;
- écritures sans blocage avec le bac à sable retenu dans Docker ;
- **modèle relevable** : le type `Usage` et les événements de `--json`
  consultés ne montrent pas le nom du modèle [20][24] ; vérifier où il
  s'enregistre (fichier de session, donc sans `--ephemeral`) ;
- reroutage « HighRiskCyberActivity » : le détecter et décider de ce que vaut
  un run rerouté [24] ;
- jetons cumulés sur tout le run, sous-agents compris ; le coût se calcule des
  tarifs ou se relève chez le fournisseur ;
- sonde d'isolement et configuration vierge (`CODEX_HOME`) ;
- type de compte de la clé, qui fixe les conditions applicables.

Pour les deux autres outils de la campagne : trancher abonnement ou clé d'API
pour Claude Code ; pour Gemini CLI, vérifier qu'une clé payante sert encore le
modèle choisi, que sous-agents et replis n'en changent pas, ou rouvrir le choix
au profit d'Antigravity CLI. Relire toutes les conditions à la date de
publication.

## Ce qui n'a pas pu être vérifié

- Conditions de xAI (`x.ai/legal/...`) : 403.
- GitHub Generative AI Services Terms (Copilot Business et Enterprise) : 500.
- Conditions Gemini API : la page HTML demande JavaScript ; texte lu avec
  `Accept: text/markdown`.
- Conditions QwenCloud : page en JavaScript ; texte lu dans le fichier JSON de
  `terms.alicdn.com` que la page charge. Les conditions de la voie Alibaba
  Cloud ModelStudio n'ont été que survolées (recherche du mot « benchmark »).
- « ND » porte sur les seules pages citées : ce n'est pas la preuve que la
  fonction n'existe pas.
- Les conditions ont été lues pour les clauses de publication, de
  confidentialité et de restriction d'usage, avec recherche par mots-clés dans
  les textes longs ; ce n'est pas un avis juridique.

## Ajout du 03/12, après l'examen : coût nul (E6) et choix pour l'étape 6

Cette section est ajoutée **après** l'examen et la sélection ci-dessus, par
la décision de budget de Karim (ADR 0012, séance de questions de l'étape 6).
Elle ne réécrit pas l'examen : elle ajoute un critère, dit comme tel.

**E6, coût nul pour la campagne de Karim** : l'outil se lance, avec un
modèle choisi explicitement, sans autre dépense que les abonnements Claude et
Google AI Pro de Karim. Ce critère ne vaut que pour sa campagne ; une
entreprise lance les mêmes adaptateurs avec ses clés.

Relevés du 03/12 sur la documentation (aucune exécution) :

| Outil | Voie à coût nul | Ce que dit la documentation | Non vérifié |
| --- | --- | --- | --- |
| Claude Code | abonnement, `claude setup-token` | déjà prouvée par le candidat d'essai (#126). Les crédits d'API inclus dans Max et Ultra ne couvrent pas Claude Code : « Doesn't cover: Claude Code » [E6-1] | — |
| Antigravity CLI | clé AI Studio sans facturation | « This suits headless and CI runs, where no browser is available » ; il faut `GEMINI_API_KEY` **et** `modelProvider: "gemini"` [E6-2]. Gratuits : Gemini 4 Hydrogen, 3.8 Flash, 3.6 Flash ; « Gemini 4 Carbon is not available on the Free tier », de même que Neon [E6-3]. Limites de requêtes visibles seulement dans la vue AI Studio du compte [E6-4] | quota suffisant pour un run ; sens de `cache_read_tokens` |
| Antigravity CLI | Google AI Pro | `oauth-personal` couvre Free, Pro et Ultra, mais par une connexion interactive préalable ; sans navigateur, un échange manuel d'URL et de code [E6-2] | emplacement du cache d'identifiants dans un conteneur |
| Gemini CLI | clé AI Studio sans facturation | voir E3 ; l'abonnement AI Pro n'est plus servi depuis le 18/06/2026 [11] | quota |
| Codex CLI | `gpt-oss:20b` via Ollama, en local | `codex exec --oss`, `--local-provider ollama` ; « By default, Codex will use the local `gpt-oss:20b` model » [E6-5][E6-6]. gpt-oss:20b : « 14GB · 128K context window », « function calling » natif, tourne « with as little as 16GB memory » [E6-7]. Contexte recommandé : « at least 64k tokens for Codex » [E6-8] | absence de connexion et d'appel à OpenAI ; usage dans `--json` ; où le modèle est noté |

Choix pour l'étape 6 (ADR 0012) : Claude Code (`claude-sonnet-5-5`, abonnement),
Antigravity CLI (`gemini-4-hydrogen-high`, clé gratuite ; repli Gemini CLI,
puis outil branché), Codex CLI (`gpt-oss:20b` en local ; repli OpenCode, qui
documente `opencode run --auto` [E6-9]). aider est écarté : les pages consultées
décrivent des modifications de fichiers et une boucle de tests, et ne
documentent aucune commande shell lancée par l'agent lui-même [E6-10].

Gamme, jugée sur le prix public par million de jetons (entrée / sortie),
relevé le 03/12 : Sonnet 5.5, 2 $ / 10 $ [E6-11] ; Gemini 4 Hydrogen,
1,50 $ / 7,50 $ [E6-3]. gpt-oss:20b n'a pas de prix public.

Sources de cette section, consultées le 2026-12-03 :

- [E6-1] https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers
- [E6-2] https://antigravity.google/docs/install , https://antigravity.google/docs/cli/headless
- [E6-3] https://aistudio.google.com/docs/pricing (redirigé depuis `ai.google.dev/gemini-api/docs/pricing`)
- [E6-4] https://aistudio.google.com/docs/rate-limits
- [E6-5] https://learn.chatgpt.com/docs/developer-commands?surface=cli (redirigé depuis `developers.openai.com/codex/cli/reference`)
- [E6-6] https://ollama.com/blog/codex
- [E6-7] https://ollama.com/library/gpt-oss
- [E6-8] https://docs.ollama.com/integrations/codex
- [E6-9] https://opencode.ai/docs/cli/commands/
- [E6-10] https://aider.chat/docs/scripting.html , https://aider.chat/docs/config/options.html
- [E6-11] https://platform.claude.com/docs/en/about-claude/pricing

## Sources

Toutes consultées le 2026-12-03. `CC` = `https://code.claude.com/docs/en`,
`GH` = `https://docs.github.com/en`.

- [1] `CC/headless` ; `docs/candidat-essai.md` et `fixtures/trial-agent/Dockerfile` (dépôt du banc)
- [2] `CC/devcontainer`
- [3] `CC/cli-reference`
- [4] `CC/model-config`
- [5] `CC/setup`
- [6] `CC/authentication`
- [7] https://www.anthropic.com/legal/commercial-terms
- [8] https://www.anthropic.com/legal/consumer-terms
- [9] `CC/legal-and-compliance`
- [10] https://github.com/google-gemini/gemini-cli/blob/v0.72.0/README.md
- [11] https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/
- [12] https://github.com/google-gemini/gemini-cli/blob/v0.72.0/docs/cli/cli-reference.md
- [13] même dépôt et version : `docs/cli/model.md`, `docs/cli/model-routing.md`
- [14] même dépôt et version : `docs/get-started/authentication.mdx`, `docs/get-started/installation.mdx`, `docs/reference/configuration.md`
- [15] même dépôt et version : `docs/cli/headless.md`
- [16] https://antigravity.google/product/antigravity-cli
- [17] https://antigravity.google/docs/cli/headless
- [18] https://antigravity.google/docs/install
- [19] https://ai.google.dev/gemini-api/terms (redirige vers `aistudio.google.com/docs/terms`)
- [20] https://learn.chatgpt.com/docs/non-interactive-mode (depuis `developers.openai.com/codex/noninteractive`)
- [21] https://learn.chatgpt.com/docs/developer-commands?surface=cli
- [22] https://learn.chatgpt.com/docs/config-file/config-reference
- [23] https://github.com/openai/codex/blob/main/README.md
- [24] https://github.com/openai/codex (licence ; `codex-rs/protocol/src/protocol.rs` et `codex-rs/exec/src/exec_events.rs` à `rust-v0.173.0`)
- [25] https://developers.google.com/terms
- [26] https://cloud.google.com/terms/service-terms
- [27] https://antigravity.google/terms
- [28] https://policies.google.com/terms
- [29a] https://openai.com/policies/usage-policies/
- [29b] https://openai.com/policies/sharing-publication-policy/
- [29c] https://openai.com/policies/services-agreement/
- [30] `GH/copilot/reference/ai-models/supported-models`
- [31] https://github.com/github/copilot-cli (contenu du dépôt, `LICENSE.md`, dernière version)
- [32] `GH/copilot/reference/copilot-cli-reference/cli-command-reference`
- [33] `GH/copilot/how-tos/copilot-cli/set-up-copilot-cli/authenticate-copilot-cli` et `.../install-copilot-cli`
- [34] `GH/site-policy/github-terms/github-terms-of-service`, `.../github-terms-for-additional-products-and-features`, `GH/site-policy/acceptable-use-policies/github-acceptable-use-policies`
- [35] https://github.com/mistralai/mistral-vibe/tree/v3.2.0 (README, licence)
- [36] https://github.com/mistralai/mistral-vibe/blob/v3.2.0/docs/programmatic-mode.md
- [37] https://docs.mistral.ai/vibe/code/cli
- [38] https://legal.mistral.ai/terms/commercial-terms-of-service
- [39] https://legal.mistral.ai/terms/eu-consumers-terms-of-service
- [40] https://github.com/QwenLM/qwen-code/tree/v0.29.2
- [41] même dépôt et version : `docs/users/features/headless.md`
- [42] même dépôt et version : `docs/users/configuration/settings.md`
- [43] même dépôt et version : `docs/users/configuration/auth.md`, `docs/users/support/tos-privacy.md`
- [44] https://www.qwencloud.com/legal/agreement (texte : `https://terms.alicdn.com/legal-agreement/terms/common_platform_service/20260319165752650/20260319165752650.json`)
- [45] https://cursor.com/terms-of-service
- [46] https://docs.grok.com/build/whats-new
- [47] https://docs.grok.com/build/cli/headless-scripting
- [48] https://docs.grok.com/build/enterprise
- [49] https://docs.grok.com/build/cli/reference
- [50] https://github.com/MoonshotAI/kimi-code ; https://github.com/MoonshotAI/kimi-cli
- [51] https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/reference/kimi-command.md
- [52] https://github.com/MoonshotAI/kimi-code/blob/main/docs/en/configuration/env-vars.md
- [53] https://x.ai/legal/terms-of-service-enterprise ; https://x.ai/legal/terms-of-service
- [54] https://platform.kimi.ai/docs/agreement/modeluse
- [55] https://github.com/Aider-AI/aider
- [56] https://aider.chat/docs/scripting.html
- [57] https://aider.chat/docs/config/options.html
- [58] https://aider.chat/docs/install/docker.html
- [59] https://github.com/Aider-AI/aider/blob/main/aider/website/assets/sample-analytics.jsonl
- [60] https://github.com/anomalyco/opencode
- [61] https://opencode.ai/docs/cli/commands/
- [62] https://opencode.ai/legal/terms-of-service
- [63] https://policies.google.com/terms/generative-ai/use-policy
- [65] https://github.com/aws/amazon-q-developer-cli/blob/main/README.md
- [66] https://kiro.dev/docs/models/
- [67] https://kiro.dev/license/
- [68] https://kiro.dev/docs/cli/headless/
- [69] https://kiro.dev/docs/getting-started/installation/
- [70] https://aws.amazon.com/service-terms/
- [75] https://help.figma.com/hc/en-us/articles/31304412302231-Explore-Figma-Make
- [76] https://help.figma.com/hc/en-us/articles/31304529835671-Attach-files-to-a-prompt-in-the-Figma-agent-and-Figma-Make
- [77] https://v0.app/docs/screenshots
- [78] https://github.com/abi/screenshot-to-code/blob/main/README.md
- [80] https://docs.aws.amazon.com/transform/latest/userguide/custom.html
- [81] https://docs.aws.amazon.com/transform/latest/userguide/custom-command-reference.html ; `.../custom-get-started.html`
- [82] https://aws.amazon.com/transform/faq/
- [83] https://learn.microsoft.com/en-us/azure/developer/github-copilot-app-modernization/overview
- [84] https://learn.microsoft.com/en-us/azure/developer/java/migration/migrate-github-copilot-app-modernization-for-java
- [85] https://learn.microsoft.com/en-us/azure/developer/github-copilot-app-modernization/modernization-agent/overview
- [86] https://github.com/microsoft/github-copilot-modernization/tree/main/plugins/github-copilot-modernization/skills/struts-to-spring
- [87] https://docs.openrewrite.org/
- [88] https://codegenomeproject.org/recipes/org.openrewrite.java.struts.migrate2.MigrateStruts2 (cible de la redirection de `docs.moderne.io`)
- [90] https://www.skills.sh/docs ; https://www.skills.sh/docs/faq
- [91] https://skills.sh/api/search?q=struts&limit=100
- [92] https://skillpm.dev/registry/ ; https://github.com/sbroenne/skillpm
- [93] https://skill.extrachatgpt.com/
- [94] https://askill.sh/
- [95] https://github.com/tech-leads-club/agent-skills
- [96] https://agentskillsregistry.com/
- [97] https://pypi.org/pypi/mistral-vibe/3.2.0/json ; https://registry.npmjs.org/@qwen-code/qwen-code/0.29.2
- [98] https://github.com/mistralai/mistral-vibe/blob/v3.2.0/vibe/core/config/vibe_schema.py
- [99] https://registry.npmjs.org/@openai/codex/0.173.0
