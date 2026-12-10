# Procédure : lancer une campagne en entreprise

Source : ADR 0012 (« Exigence entreprise ») et spec de l'étape 6
(`docs/specs/06-campagne-as-is.md`, « Outils, modèles et accès » et
« `migrabench agent-run` »). La campagne AS-IS de Karim se fait à budget nul ;
une entreprise lance la même campagne avec ses propres clés et des modèles
plus forts, **sans modifier le code du banc** : tout ce qui change est écrit
dans les configurations et le kit.

Les adaptateurs des trois outils existent : Claude Code (#234), Codex CLI
(#236) et Antigravity CLI (#235).

## 1. Ce qu'il faut fournir

| Outil | Mode d'accès | Variable du shell | Refusée si présente |
|---|---|---|---|
| Claude Code | `subscription` (`claude setup-token`) | `CLAUDE_CODE_OAUTH_TOKEN`, et `MIGRABENCH_CAMPAIGN_ACCOUNT` (l'adresse du compte, expurgée des journaux) | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` |
| Claude Code | `api-key` (clé Anthropic) | `ANTHROPIC_API_KEY` | `CLAUDE_CODE_OAUTH_TOKEN`, `ANTHROPIC_AUTH_TOKEN` |
| Codex CLI | `api-key` (clé OpenAI) | `CODEX_API_KEY` | `OPENAI_API_KEY`, `CODEX_ACCESS_TOKEN` |
| Codex CLI | `subscription` (jeton d'accès Codex d'un espace ChatGPT Business ou Enterprise) | `CODEX_ACCESS_TOKEN`, et `MIGRABENCH_CAMPAIGN_ACCOUNT` | `CODEX_API_KEY`, `OPENAI_API_KEY` |
| Codex CLI | `local` (Ollama) | `MIGRABENCH_OLLAMA_LOG` (journal du serveur), `MIGRABENCH_OLLAMA_URL` si autre que `http://127.0.0.1:11434` | `CODEX_API_KEY`, `OPENAI_API_KEY`, `CODEX_ACCESS_TOKEN` |
| Antigravity CLI | `api-key` (clé d'API Gemini, gratuite d'AI Studio ou payante) | `GEMINI_API_KEY` | `AGY_ADC_AUTH`, `GOOGLE_GEMINI_BASE_URL` |

La connexion d'un compte ChatGPT individuel passe par le fichier `auth.json`
([documentation](https://developers.openai.com/codex/auth)) : elle n'est pas
branchée. **Les accès distants de Codex ne sont éprouvés avec aucun vrai
secret** : la sonde d'une entreprise les confirme au journal de la passerelle
avant le premier run compté. En clé d'API, l'API est relayée par la passerelle
(essayé avec une fausse clé sur la vraie pile,
`fixtures/agent-probes/gateway-stack/20261204-codex-api-key/`). En abonnement,
la passerelle ouvre un tunnel vers `chatgpt.com` et `auth.openai.com`, hôtes
non documentés : le modèle se lit alors dans le fichier de session écrit dans
le conteneur, **non vérifié par la passerelle**.

**Antigravity CLI : une entreprise passe par une clé d'API payante.** C'est
le même mode d'accès (`api-key`) que la clé gratuite de la campagne AS-IS,
avec une autre facturation : rien ne change dans le code ni dans la commande,
seuls le modèle, l'effort et le libellé de l'offre (`access.offer`) de la
configuration. L'abonnement Google (`oauth-personal`) est **non pris en
charge : connexion interactive et trousseau, impossibles dans le conteneur**
([documentation d'Antigravity, page « Authenticate »](https://antigravity.google/docs/install),
lue le 04/12). C'est un constat, pas un oubli. Les identifiants Google Cloud
(`AGY_ADC_AUTH`) passent par un fichier et non par une variable : ils ne sont
pas branchés non plus, puisque `agent-run` ne lit un secret que par son nom.

- Les secrets vivent dans le shell qui lance `agent-run`, jamais dans un
  fichier du dépôt. `agent-run` les passe par leur seul nom (`docker run -e
  NOM`) : leur valeur n'apparaît dans aucune ligne de commande. Pour Claude
  Code, Antigravity CLI et Codex en clé d'API, ils vont **au conteneur de la
  passerelle** ; l'agent ne reçoit qu'une valeur factice (#256). Seul le jeton
  d'abonnement de Codex va au conteneur de l'agent.
- Une variable « refusée » donnerait un autre accès que celui déclaré : en
  mode non interactif, Claude Code prend `ANTHROPIC_API_KEY` avant
  `CLAUDE_CODE_OAUTH_TOKEN` (documentation de Claude Code, page
  `authentication`, lue le 04/12). `agent-run` refuse de démarrer tant
  qu'elle est dans le shell.
- **Aucun secret de CI n'est nécessaire.** `agent-run` tourne sur un poste,
  jamais dans la CI ; les mesures de la phase D, elles, tournent dans la CI
  et n'appellent aucun modèle (`.github/workflows/` ne lit aucun secret du
  dépôt, seulement le jeton `github.token` que GitHub donne à chaque job,
  relevé le 04/12).

## 2. Ce qu'il faut déclarer

Une configuration `configuration/2` par outil, sous
`results/configurations/<configuration>.json`, commitée avec `runs: []`
avant son premier run (le score refuse une déclaration qui change ensuite) :

```json
{
  "format": "configuration/2",
  "id": "claude-code-without-framing",
  "tool": "claude-code",
  "framing": "without-framing",
  "directory": "candidates/claude-code-without-framing",
  "model": "<identifiant exact passé à l'outil>",
  "annexModels": [],
  "effort": "high",
  "access": { "mode": "api-key", "offer": "<libellé de l'offre>" },
  "kit": { "prompt": "sha256:…", "brief": "sha256:…", "copyDigest": "sha256:…" },
  "runs": [],
  "substituted": [],
  "interruptions": []
}
```

- `model` et `effort` sont passés à l'outil tels quels (`claude --model …
  --effort …`) ; le score compare `model` à ce que le journal montre, sans
  table d'alias.
- `annexModels` : les modèles que l'outil lance de lui-même pour des tâches
  annexes, **sous leur nom dans l'API**, relevés sur le run de contrôle dans
  les requêtes que le journal de la passerelle montre refusées. Au relais, un
  modèle absent de cette liste est refusé et compté ; le run n'est
  « substitué » que si la réponse du fournisseur nomme un autre modèle que
  celui demandé. **Une annexe ne se déclare pas sur ses seules requêtes
  refusées** : après l'avoir déclarée, rejouer un run de contrôle, où elle est
  servie, et relever dans le journal de la passerelle le nom que donne la
  réponse (`served`). S'il diffère du nom demandé, le mettre dans
  `servedModels` ; sinon une requête de l'agent vers cette annexe rendrait son
  run substitué, donc relancé.
- `apiModel` : le nom du modèle dans l'API quand l'outil le nomme autrement.
  Obligatoire pour Antigravity CLI (`gemini-4-hydrogen-high` est le nom de
  l'outil, `gemini-4-hydrogen` celui de l'API).
- `servedModels` (facultatif) : les autres noms que le fournisseur peut donner
  dans sa réponse, relevés sur le run de contrôle.
- `kit` : les empreintes du kit `prompts/as-is/` et de la copie expurgée du
  legacy. Toutes les configurations d'une campagne ont le même kit.
- Au relais, l'accès est celui du secret que pose la passerelle : le banc ne
  le lit plus dans le journal de l'outil. Le relais en clé d'API Anthropic
  n'est éprouvé avec aucun vrai secret.

Le kit `prompts/as-is/campaign.json` porte le plafond (`ceilingMs`), N
(`n`) et la VM de Docker (`dockerVm`), fixés avant le premier run compté :

```json
{
  "format": "kit-campaign/1",
  "ceilingMs": 0,
  "n": 0,
  "dockerVm": { "memoryBytes": 0, "desktop": "Docker Desktop …" }
}
```

- `ceilingMs` et `n` : fixés par la règle de la spec sur les runs de
  contrôle de l'entreprise.
- `dockerVm.memoryBytes` : la sortie de `docker info --format
  '{{.MemTotal}}'` ; `dockerVm.desktop` : celle de `docker version --format
  '{{.Server.Platform.Name}}'`. Relevé le 04/12 sur la machine de Karim :
  `8216887296` et `Docker Desktop 4.55.0 (213807)`.
- **Avant la phase B, désactiver les mises à jour automatiques de Docker
  Desktop**, et ne pas le mettre à jour avant la fin de la phase D. Cause
  probable d'un écart, avancée par Karim le 04/12 et non relevée à ce jour :
  une mise à jour peut changer de quelques Mo la mémoire vue par la VM, même
  avec le même réglage : `agent-run` refuserait alors tout run compté, et le kit est
  gelé. Le refus cite la version attendue et la version trouvée.
- La limite de mémoire du conteneur de l'agent est les trois quarts de
  cette VM ; chaque relevé la cite en octets (`container.memoryBytes`), avec
  la VM du lancement (`docker`). Le score refuse un lancement dont ces
  valeurs diffèrent du kit.

### Le réseau des agents

Chaque agent est sur un réseau Docker interne ; la passerelle du banc est son
seul chemin. Elle ouvre un tunnel vers le registre npm et relaie l'API du
modèle déclaré ; tout le reste est refusé et noté, **télémétrie comprise, de la
même façon pour les trois outils**. Les outils exécutés chez le fournisseur
(recherche web, lecture d'URL, exécution de code) sont refusés. Le journal de
la passerelle, versionné avec chaque run, fait foi pour le modèle et l'effort.

## 3. Lancer

Une fois par outil, l'image de son adaptateur :

```sh
npm run migrabench -- agent-run --build claude-code
```

Un run de contrôle (jamais compté), sur un arbre propre :

```sh
npm run migrabench -- agent-run --control <fichier de configuration> <dossier du kit>
```

Un run compté, depuis `origin/main`, arbre propre :

```sh
npm run migrabench -- agent-run <configuration> <run>
```

`<run>` est le prochain nom libre (`run-01`, `run-02`, …) : `agent-run`
refuse tout autre nom. Il pousse une branche et ouvre une PR en brouillon
avant de lancer l'agent, puis commite sur cette branche la sortie brute (ou
le relevé d'une interruption ou d'une panne du banc). La PR se fusionne en
merge commit (ADR 0010).

Le relevé du run cite l'image (nom, identifiant, empreinte du Dockerfile),
la version de l'outil donnée par l'image et celle lue dans le journal. Quand
l'agent ne livre rien, `agent-run` écrit `candidate/NO-DELIVERY.txt` : ce
fichier vient du banc, pas de l'agent.

Si `agent-run` a été tué sans relevé (machine éteinte, `kill -9`) :

```sh
npm run migrabench -- agent-run --recover
```

### Phase D : mesurer les runs en CI

Chaque run se mesure en compté dans le workflow « Mesures », sur `main`, par
l'entrée `candidate` (#293). Sans entrée, c'est le candidat de référence :

```sh
gh workflow run measures.yml --ref main
gh workflow run measures.yml --ref main -f candidate=candidates/<configuration>/run-NN/candidate
```

La valeur est refusée, avant tout groupe de mesures, si ce n'est pas
exactement `candidates/<configuration>/run-NN/candidate`, avec une
configuration versionnée sous `results/configurations/`, ce run dans ses
`runs`, et des dossiers présents dans l'arbre, sans lien symbolique. Le run
est mesuré à la place du candidat de référence dans le groupe `reference`,
sans verdict attendu : le job vérifie seulement que la mesure est comptée,
bien formée et pas invalide (une mesure invalide est une panne du banc). Les
six groupes tournent à chaque lancement. La mesure est dans l'artefact
`measures-reference`.

Les quinze lancements de la campagne AS-IS, dans l'ordre du kit
(`phaseD` de `prompts/as-is/campaign.json`), espacés de 65 s, depuis un arbre
propre au commit du banc :

```sh
node scripts/launch-phase-d.ts launch <commit du banc> <journal.json>
```

Le journal donne pour chaque lancement son rang, le run ou la référence,
l'exécution (`databaseId`) et sa création (`createdAt`). Le lanceur s'arrête
net si l'exécution créée n'est pas sur le commit du banc, ou si aucune
nouvelle exécution n'apparaît. Des jobs peuvent attendre en file la limite de
jobs simultanés : une fois les exécutions terminées (relances comprises),

```sh
node scripts/launch-phase-d.ts starts <journal.json>
```

ajoute pour chaque tentative la création et le démarrage réel du job
`measures / reference`, lus sur l'API (`attempts`).

## 4. Coût et durée

Aucun chiffre ci-dessous n'est une estimation calculée par le banc : ce sont
des mesures, citées avec leur source.

- **Durée d'un run de Claude Code** : 332 462 ms pour le candidat d'essai
  (Claude Code 2.1.332, `claude-sonnet-5-5`, `result.duration_ms` de
  `fixtures/trial-candidates/claude-code-20261126/provenance/session.jsonl`).
  Le plafond de la campagne en découle par la règle de la spec.
- **Coût d'un run de Claude Code** : 0,9500074 USD au prix public, déclaré
  par l'outil (`result.total_cost_usd` du même journal). En mode clé
  d'API, c'est l'ordre de ce qui est facturé ; en abonnement, le coût payé est
  celui de l'abonnement.
- **Une campagne** : 3 × N runs d'agents, puis la phase D en CI (étalonnage,
  cinq références et 3 × N mesures). Les durées des runs de contrôle de
  l'entreprise donnent la durée de ses runs ; ce document ne la devine pas.

## 5. Codex en local : le run de contrôle

Codex tourne derrière la passerelle du banc (#236). Sur la machine qui lance :

1. `ollama pull gpt-oss:20b` (14 Go, [bibliothèque](https://ollama.com/library/gpt-oss)) ;
   `agent-run` ne télécharge jamais.
2. Ollama lancé avec son contexte et sans cloud, son journal dans un fichier :

   ```sh
   OLLAMA_CONTEXT_LENGTH=65536 OLLAMA_NO_CLOUD=1 ollama serve > <journal> 2>&1
   export MIGRABENCH_OLLAMA_LOG=<journal>
   ```

La campagne AS-IS de Karim ne mesure pas Codex (ADR 0014) ; ce qui suit vaut
pour une machine qui tient le modèle.

3. `fixtures/control-runs/codex-cli-as-is.json`, commité avant le run, au
   format `configuration/2`, aux empreintes du kit `prompts/as-is/` (#262), avec

   ```json
   "localModel": { "digest": "sha256:<digest de /api/tags>", "contextLength": 65536, "minAvailableMemoryBytes": 1073741824 }
   ```

   L'empreinte se lit par `curl -s http://127.0.0.1:11434/api/tags`, ou s'écrit
   par `node scripts/fill-local-model-digest.ts <configuration>`.
   `minAvailableMemoryBytes` : la mémoire que doit encore avoir la machine, VM
   de Docker réveillée et modèle chargé. Tant qu'aucun run ne l'a mesurée, la
   marge seule, 1 073 741 824 ; ensuite, l'écart entre
   `modelServer.memory.availableAfterLoadBytes` et
   `minAvailableDuringRunBytes` du relevé d'un run de contrôle, plus cette
   marge (ADR 0014). Exemple relevé : 7 009 796 096 pour `qwen3.5:4b` sur la
   machine de Karim.
4. Puis :

   ```sh
   npm run migrabench -- agent-run --build codex-cli
   npm run migrabench -- agent-run --control fixtures/control-runs/codex-cli-as-is.json prompts/as-is
   ```

`agent-run` réveille la VM de Docker, charge le modèle, refuse s'il n'est pas
seul, à son empreinte et à son contexte, puis joue la sonde d'isolement ; il
décharge le modèle après un refus ou après le run. Après le run, le journal et celui
de la passerelle disent ce que le lecteur de coût doit confirmer : jetons en
cache et de réflexion, sens de `input_tokens`.
