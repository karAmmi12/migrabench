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

`claude-code-development.json` lance Claude Code sur le kit du candidat
d'essai (`fixtures/trial-kit/`), kit de développement de #234. La
configuration de la campagne et son kit `prompts/as-is/` viennent en S5
(#237).
