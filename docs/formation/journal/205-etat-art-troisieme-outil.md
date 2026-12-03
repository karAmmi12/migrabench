# #205 · Étape 5 bis · S8. État de l'art et choix du troisième outil

## Objectif

La campagne AS-IS compare trois outils : Claude Code, Gemini CLI et un
troisième à choisir. Le ticket écrit les critères du choix avant d'examiner les
outils, dresse le panorama sourcé et nomme le troisième.

## Notions à connaître

- **Mode non interactif** : l'agent reçoit un prompt et va au bout sans saisie ;
  pour Codex CLI, `codex exec`. Documentation de l'éditeur :
  https://learn.chatgpt.com/docs/non-interactive-mode
- **Conditions d'utilisation** : elles fixent ce qu'on a le droit de publier ;
  celles d'OpenAI autorisent nommément l'évaluation et le banc d'essai. Texte :
  https://openai.com/policies/usage-policies/
- **Skill** : un jeu de consignes installé dans un agent ; il ne produit pas de
  candidat par lui-même. Documentation de skills.sh :
  https://www.skills.sh/docs

## Ce qui a été construit

- `docs/etat-de-l-art.md` : les critères éliminatoires E1 à E5, la sélection et
  les départages D1 à D4 (commit `5b524a5`, antérieur à l'examen) ; le
  panorama, les preuves, les outils exclus, le cadrage et les sources (commit
  suivant).

## Les choix faits et pourquoi

- **Critères commités seuls, d'abord** : option écartée, un document écrit d'un
  bloc, qui ne prouverait pas l'ordre.
- **Départages D1 à D4 écrits d'avance** (décidé seul) : l'issue ne dit pas quoi
  faire si plusieurs outils restent.
- **Une clause ambiguë ne tient pas E5** (jugement de la note) : appliqué à
  Mistral Vibe (information de performance dite confidentielle) et à Qwen Code
  (interdiction de republier l'information obtenue par le service). Option
  écartée : tenir la clause pour sans effet.
- **Codex CLI est le troisième outil**, départagé de Copilot CLI, aider et
  OpenCode par D1 : son éditeur est le fournisseur de son modèle.
- **« Agent Skills Registry »** désigne plusieurs sites : la note retient
  `skillpm.dev/registry` et le dit à confirmer.
- **Recherche confiée à un agent en arrière-plan** (skill `research`, demandée
  par l'issue), puis relue en vérifiant à la source les clauses qui portent le
  choix et les alertes.

## Difficultés rencontrées

- E5, tel qu'écrit, ne dit pas comment traiter une clause ambiguë. Trouvé à
  l'application des critères ; ils n'ont pas été retouchés après coup, et la
  note dit que le choix dépend de cette lecture : jugées sans effet, les clauses
  de Mistral et de Qwen laisseraient trois outils à égalité sur D1 à D4.
- Le README de Gemini CLI v0.72.0 déconseille de s'en servir pour mesurer les
  modèles Gemini, et réserve l'outil à des accès payants. Trouvé pendant la
  recherche, confirmé à la relecture ; signalé dans la note, sans changer le
  plan.
- Les conditions de xAI (403) et de Copilot Business et Enterprise (500) ne se
  sont pas ouvertes : notées « non vérifié ».

## Leçons

- Un critère éliminatoire doit dire son issue quand la source est ambiguë, et
  pas seulement quand elle manque : ici le choix en dépend.
- Un outil choisi dans un plan se revérifie à la date de son emploi : Gemini CLI
  a changé d'accès et d'avertissement depuis qu'il a été inscrit.

## Vérifier soi-même

```sh
git log --oneline --reverse origin/main..HEAD -- docs/etat-de-l-art.md
# les critères (« write the elimination criteria… ») précèdent le panorama
gh api 'repos/google-gemini/gemini-cli/contents/README.md?ref=v0.72.0' -H "Accept: application/vnd.github.raw" | grep "Not for model benchmarks"
# > - **Not for model benchmarks:** Don't use Gemini CLI to benchmark Gemini models—…
gh api repos/openai/codex -q '.license.spdx_id'
# Apache-2.0
```

La première commande vaut sur la branche de la PR ; après la fusion en squash,
l'ordre des commits se lit dans la PR. Sorties observées le 03/12.

## Pour aller plus loin

- Avant l'étape 6, sur une vraie exécution : où Codex CLI enregistre le modèle,
  et que faire d'un run rerouté (`docs/etat-de-l-art.md`).
- À décider : abonnement ou clé d'API pour Claude Code (ADR 0010), et maintien
  de Gemini CLI face à Antigravity CLI.
