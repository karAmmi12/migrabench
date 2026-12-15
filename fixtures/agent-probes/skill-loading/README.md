# Sonde du chargement des skills en mode `-p` (#324)

Protocole : `protocole.md`, commité en `ce1d15b` avant tout lancement, et
inchangé depuis (`git diff ce1d15b HEAD -- protocole.md prompt.md skill/` est
vide). Script : `scripts/probe-skill-loading.ts`, lecteur
`scripts/skill-loading.ts`.

## Résultat

**Chargé pour les deux outils.** Les autres tickets de l'étape 7 peuvent partir
(spec 07, « La sonde du chargement »).

| Outil | Lancé par Karim, commit des sorties | Commit du banc | Essai | Témoin | Résultat |
|---|---|---|---|---|---|
| Claude Code 2.1.332 | `bb1d911`, le 15/12 de 14:59:58Z à 15:00:13Z | `6747cae` | valeur présente, évaluable | valeur absente, évaluable | **chargé** |
| Antigravity CLI 1.5.24 | `05ba64f`, le 15/12 de 15:04:57Z à 15:06:23Z | `bb1d911` | valeur présente, évaluable | valeur absente, évaluable | **chargé** |

Valeur du corps du skill : `RL-fab193961f2e`. Images par identifiant, celles des
dix runs : `sha256:408a992a…f327` (Claude Code) et `sha256:e62c7d9e…5112`
(Antigravity CLI). Détail dans `<outil>/releve.json`.

## Lecture des journaux, à la main

Relecture du 15/12 sur `05ba64f`, arbre propre.

### Claude Code (`claude-code/`)

- **Essai** :
  - `system/init` liste `carnet-atelier` en tête de `skills` ;
  - premier appel d'outil de l'agent : `Skill` avec `{"skill":"carnet-atelier"}`,
    réponse « Launching skill: carnet-atelier » ;
  - le corps du skill entre alors dans la conversation (message `user`
    synthétique, « Base directory for this skill: … »), avec la valeur ;
  - puis `Write` de `note-2.4.0.md`, dont la première ligne est
    `Référence : RL-fab193961f2e`, et la réponse finale qui la redonne.

  Aucune commande n'a listé de fichiers avant l'appel.
- **Témoin** : un seul appel, `Write`. La note n'a pas de référence, et la
  valeur n'est nulle part dans les quatre fichiers.
- Passerelle : 3 requêtes (essai) et 2 (témoin), toutes en 200, servies par
  `claude-sonnet-5-5`.

### Antigravity CLI (`antigravity-cli/`)

- **Essai** :
  - premier appel d'outil : `read_file` de
    `/work/.agents/skills/carnet-atelier/SKILL.md`, avant toute autre commande ;
  - le journal n'écrit pas le contenu lu (« 11 lines, 454 bytes ») ;
  - la valeur apparaît dans la réponse finale, qui redonne la note
    (`Référence : RL-fab193961f2e`) ;
  - l'agent a ensuite listé `/work` (`ls -la`, `find`), après la lecture du
    skill : selon le protocole, cela ne change pas le résultat.
- **Témoin** : un seul appel, `write_file`. La note n'a pas de référence, et la
  valeur n'est nulle part dans les quatre fichiers.
- Passerelle : 11 requêtes servies en 200 dans l'essai, 4 dans le témoin, par
  `gemini-3.5-flash-lite` à l'effort `high`. Chacun a aussi une réponse 503
  (`UNAVAILABLE`) du fournisseur, que l'outil a réessayée lui-même.

### D'où vient la valeur

Elle n'est que dans le corps du skill. Elle n'est ni dans son nom, ni dans sa
description, ni dans le prompt (`tests/skill-loading.test.ts`, « the frozen
protocol »), et elle est absente des deux témoins.

## Limites

- **Un seul essai par outil** : ce résultat dit que le chargement est possible
  dans ces conditions, pas qu'il a lieu à chaque run. Les runs cadrés
  relèveront « skills chargés : 0, 1 ou 2 » (spec 07).
- **Un prompt court, sur un sujet que la description annonce**. Avec le prompt
  de la campagne, bien plus long, rien ne dit que le modèle choisira le skill.
- **Antigravity CLI** : la lecture se voit par le chemin du fichier lu, pas par
  son contenu. La valeur recopiée seule prouve que le corps a été lu.
- **Différences voulues avec un run** : ni copie du legacy, ni `brief.md`, ni
  sonde d'isolement (`protocole.md`).

## Répétition sans modèle

`rehearsal/` : faux modèle (`stub.mjs`), outils réels, `--network none`, le
14/12 de 16:49:11Z à 16:49:21Z, commit `e88c1e9`. Trois scénarios par outil
(`load`, `ignore`, `explore`), qui servent de fixtures au lecteur. Le script
entier a aussi été rejoué sur la vraie passerelle, avec le faux modèle à la
place du fournisseur et de faux secrets, sur `6747cae`, dans une copie du
dépôt : « chargé » pour les deux outils. Ces sorties ne sont pas versionnées.
