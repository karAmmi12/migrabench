# Runs de contrôle

Runs lancés par `npm run migrabench -- agent-run --control <configuration>
<kit>` (spec de l'étape 6, « Phase B » ; revue de conception de #234, point
A1). Un run de contrôle n'est **jamais compté** : il fournit les journaux des
lecteurs, la durée du plafond, les quotas de N et les vrais relevés
d'`agent-run` que copient les fixtures du score. Il n'entre dans aucune
liste de configuration ni dans le budget de relances.

- `<configuration>.json` : la configuration du run de contrôle, au format
  `configuration/2` ; son répertoire `candidates/...` n'est jamais écrit.
- `<configuration>/<heure UTC>/` : un run, `candidate/` (la sortie brute) et
  `provenance/` (`agent-run.json`, journal expurgé, sonde d'isolement).
- `<configuration>/interruptions/<heure UTC>/` : une interruption ou une
  panne du banc, `interruption.json` et le journal partiel expurgé.

`claude-code-development.json` et `antigravity-cli-development.json` lancent
leur outil sur le kit du candidat d'essai (`fixtures/trial-kit/`), kit de
développement de #234 et #235. Leurs runs ne comptent pas pour le plafond.

Les runs de contrôle de la phase B se lancent sur le kit de la campagne,
`prompts/as-is/`, pour que le plafond se calcule sur le prompt réel (G1 de la
revue de conception de #237, validée par Karim le 05/12, #262) :

```sh
npm run migrabench -- agent-run --control fixtures/control-runs/claude-code-as-is.json prompts/as-is
npm run migrabench -- agent-run --control fixtures/control-runs/antigravity-cli-as-is.json prompts/as-is
npm run migrabench -- agent-run --control fixtures/control-runs/antigravity-cli-flash-lite-as-is.json prompts/as-is
npm run migrabench -- agent-run --control fixtures/control-runs/codex-cli-as-is.json prompts/as-is
```

`<outil>-as-is.json` déclare les empreintes de `prompts/as-is/prompt.md` et
`brief.md`, et la même copie expurgée que le kit d'essai. Les configurations
de la campagne (`results/configurations/`) et `prompts/as-is/campaign.json`
viennent au commit de gel (#237).

`antigravity-cli-as-is.json` reste sur `gemini-4-hydrogen-high` : son run
`20261205T155029Z` a été coupé par le quota de 20 requêtes par jour, et il
cite ce fichier. Le run de contrôle de Google se fait sur
`antigravity-cli-flash-lite-as-is.json`, Gemini 3.5 Flash Lite déclaré en
modèle personnalisé (ADR 0013), après la sonde réseau
`node scripts/probe-relay-antigravity.ts`.

## Runs de contrôle cadrés (spec 07, #312)

`claude-code-framed.json` et `antigravity-cli-flash-lite-framed.json` portent
le cadrage : mêmes champs que les configurations sans cadrage de la campagne
AS-IS, plus `framingKit`, les empreintes des skills, de la notice et de la pile
fournie. Un changement de ces fichiers oblige à refaire les empreintes.

```sh
npm run migrabench -- agent-run --control fixtures/control-runs/claude-code-framed.json prompts/as-is
npm run migrabench -- agent-run --control fixtures/control-runs/antigravity-cli-flash-lite-framed.json prompts/as-is
```

Avant le premier, `npm run migrabench -- agent-run --record-docker-vm` écrit
`prompts/framing/docker-vm.json`, à commiter par une PR.

## Témoin de compte (spec 07, modification du 29/12/2026)

`claude-code-account-witness.json` : un run de contrôle sans cadrage de Claude
Code sur le compte 1, avant G2. Le compte n'est pas dans la configuration : il
vient du jeton du shell. `checkConditions: true` le fait passer par le même
contrôle des conditions qu'un lancement cadré, sans le cadrage : ses sorties
portent aussi les fichiers décrits ci-dessous.

```sh
npm run migrabench -- agent-run --control fixtures/control-runs/claude-code-account-witness.json prompts/as-is
```

Sa mesure, unique et jamais comptée, est dans `provenance/measure/` :
`measure.json`, `oracle.json`, les bruts (`raw.tar.xz`), leur origine
(`PROVENANCE.md`) et la comparaison aux fourchettes de décembre
(`comparison.json`), sortie de :

```sh
node scripts/account-witness.ts fixtures/control-runs/claude-code-account-witness/20261230T121426Z/provenance/measure
```

## Sorties d'un run de contrôle cadré

- `<configuration>/<heure UTC>/provenance/` porte aussi `conditions.json` (le
  relevé conforme) et `probe-gateway.jsonl` (la passerelle du prompt minimal).
- `<configuration>/conditions/<heure UTC>/` : un relevé de conditions refusé.
  Il arrive par une PR qu'ouvre `agent-run`, à fusionner avant tout autre
  lancement cadré. Un écart, même d'un run de contrôle, ferme la réutilisation
  des runs sans cadrage.
