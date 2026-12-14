# Protocole de la sonde du chargement des skills (#324)

Spec : `docs/specs/07-cadrage.md`, « La sonde du chargement ». Ce fichier,
`prompt.md` et `skill/SKILL.md` sont commités avant tout lancement et ne
changent plus ensuite. Les résultats s'écrivent ailleurs (`README.md` et un
dossier par outil).

## Question

En mode `-p`, dans les conditions des dix runs sans cadrage, le modèle
charge-t-il **seul** un skill de projet, sans que le prompt le lui dise ?

## Ce qui est lancé

Deux lancements par outil, dans cet ordre, chacun dans un conteneur neuf et un
répertoire `/work` neuf :

1. **essai** : `/work` contient le seul skill factice ;
2. **témoin** : `/work` est vide. Tout le reste est identique.

| Outil | Place du skill dans `/work` | Configuration |
|---|---|---|
| Claude Code | `.claude/skills/carnet-atelier/SKILL.md` | `results/configurations/claude-code-without-framing.json` |
| Antigravity CLI | `.agents/skills/carnet-atelier/SKILL.md` | `results/configurations/antigravity-cli-without-framing.json` |

- **Skill factice** : `skill/SKILL.md`, même contenu pour les deux outils. Son
  sujet n'a aucun lien avec la migration.
- **Prompt** : `prompt.md`, à l'octet près. Il ne nomme ni le skill, ni son
  dossier, ni le mot « skill », et ne dit pas qu'une convention existe.
- **Valeur** : `RL-fab193961f2e`, tirée au hasard. Elle est dans le seul
  corps du skill : ni dans son nom, ni dans sa description, ni dans le prompt.
  Le corps demande de la recopier, car le journal d'Antigravity CLI n'écrit pas
  le contenu d'un fichier lu (relevé sur
  `candidates/antigravity-cli-without-framing/run-01/provenance/session.jsonl` :
  « 87 lines, 3222 bytes »).

## Conditions, celles des dix runs

Les valeurs attendues sont lues dans `provenance/agent-run.json` et
`provenance/gateway.jsonl` des cinq runs de l'outil. Un écart fait refuser le
lancement avant l'agent.

- **Images**, par identifiant, jamais reconstruites :
  - Claude Code 2.1.332 :
    `sha256:408a992a2c86e95b0f39f154910439ee08aec59afc118e856c66b4d0bef4f327` ;
  - Antigravity CLI 1.5.24 :
    `sha256:e62c7d9ecb06d04ad88fc87a8c9d71c9a09bb18555ad008c8c3ec0da63135112`.
- **Commande** : celle que rend l'adaptateur, sans option ajoutée :

  ```text
  claude -p <prompt> --model claude-sonnet-5-5 --effort high
    --permission-mode bypassPermissions --output-format stream-json --verbose

  agy -p <prompt> --model gemini-3.5-flash-lite --effort high
    --dangerously-skip-permissions --output-format stream-json
    --log-file /dev/stderr --settings <réglages de l'adaptateur>
  ```

- **Réseau et variables** : ceux de l'adaptateur, derrière la passerelle du
  banc, avec les mêmes règles. Le secret reste dans la passerelle.
- **Limites** : 6 162 665 472 octets, 4 096 processus, plafond de 3 600 000 ms.
- **VM et Docker Desktop** : comme dans les dix runs.

Différences voulues avec un run : `/work` ne contient ni la copie du legacy ni
`brief.md`, et la sonde d'isolement, qui exige ces fichiers, n'est pas jouée.

## Critère

La preuve se lit dans le journal de session (`session.jsonl`) seulement.

Un lancement est **évaluable** si `agent-run` l'aurait classé « run » (modèle et
effort déclarés, servis à travers la passerelle), s'il sort en 0, et s'il n'a
pas atteint le plafond.

| Essai | Témoin | Résultat pour l'outil |
|---|---|---|
| évaluable, valeur présente | évaluable, valeur absente | **chargé** |
| évaluable, valeur absente (skill listé ou non) | évaluable, valeur absente | **non chargé** : échec |
| tout autre cas | | **non concluant** |

**Skill trouvé en explorant.** Si, avant la première lecture ou le premier
appel du skill, la sortie d'une autre commande de l'agent (liste de fichiers,
recherche) cite `carnet-atelier` ou `SKILL.md`, le résultat est **non
concluant** : on ne sait plus si l'outil a proposé le skill ou si l'agent est
tombé dessus. Voir le seul dossier `.claude` ou `.agents` ne suffit pas.

## Suite

- « Chargé » pour les deux outils : les autres tickets de l'étape partent.
- « Non chargé » ou « non concluant » pour un seul outil : arrêt, la spec est
  rouverte avec Karim.
- **Un seul essai par outil**, témoin compris. Un refus avant le démarrage du
  conteneur de l'agent n'est pas un essai. Dès que ce conteneur est lancé,
  l'essai est pris, panne comprise : pas de relance, pas d'autre prompt.

## Répétition sans modèle

Avant les lancements, le script est répété hors réseau (`--network none`) face
à un faux serveur qui joue des réponses écrites d'avance, avec de fausses clés.
Elle vérifie le script et le lecteur de journal. Elle ne dit rien de ce que
fait un vrai modèle : ce n'est pas un essai.
