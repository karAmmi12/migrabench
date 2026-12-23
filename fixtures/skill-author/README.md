# L'agent auteur des skills (#313)

Spec 07, « L'écriture des skills » ; revue de conception et décisions de Karim
dans les commentaires de #313. Script : `scripts/write-skills.ts` ; contrôle de
recevabilité : `scripts/skill-admissibility.ts`.

**État au 23/12 : une tentative, recevable, gardée.** Lancée par Karim sur
`0a1d6b5`, sorties commitées en `4dd8820`. Aucune autre ne peut être lancée.

**Rejugée le 23/12, toujours recevable** (cas 3 de la revue de conception,
décision de Karim). Le premier contrôle ne lisait pas les blocs de code sans
langage, or aucun bloc de commandes des deux skills n'en porte. Le contrôle
corrigé est commité en `d1d01352`, puis `scripts/rejudge-skills.ts` a rejugé la
tentative, sans relancer d'agent ni toucher aux skills.

## Fichiers

- `consigne.md` : la consigne, relue par Karim, commitée en `c2da116` avant toute
  tentative. L'agent ne reçoit qu'elle.
- `container-commands.txt` : les commandes de l'image des runs.
- `attempts/<n>/` : une tentative. `work/` est ce que l'agent a laissé, à côté de
  ses journaux expurgés, de la sonde d'isolement et de `record.json`.
- `attempts/<n>/rejudgement.json` : le verdict du contrôle corrigé, avec ses
  empreintes, à côté de `record.json`, qui garde l'ancien.
- `not-attempts/<date>/` : un lancement qui ne compte pas (sonde en échec, ou
  modèle qui n'a jamais répondu).
- `rehearsal/rehearse.ts` : la répétition, sans compte ni modèle.

## Verdicts

| `verdict` | Sens | Compte | Suite |
|---|---|---|---|
| `admissible` | aucun des cinq motifs | oui | skills copiés tels quels sous `prompts/framing/skills/`, plus aucun lancement |
| `refused` | un motif au moins | oui | tentative suivante |
| `not-evaluable` | session coupée, en erreur ou servie par un autre modèle | oui | tentative suivante |
| `undecided` | un skill ne se versionne pas tel qu'écrit (secret, lien symbolique, `node_modules`) | oui | arrêt, Karim décide |
| `never-answered`, `not-isolated` | le modèle n'a pas répondu, ou n'a pas été lancé | non | relance possible |

Un refus des conditions (arbre modifié, jeton absent, image différente) s'arrête
avant toute écriture : il s'affiche et n'est pas versionné.

## Limites

- **La consigne nomme `validation.xml`**, qui touche un piège (`TRAPS.md`), avec
  `struts-config.xml` et les JSP. Mention gardée : elle vient du plan, écrit avant
  tout résultat, et tout inventaire Struts lit ce fichier (décision de Karim du
  21/12, spec 07).
- **Une coupure compte par prudence.** Si la session s'est ouverte, un Ctrl+C
  prend une tentative, même sans réponse entière du modèle. De même si le journal
  de la passerelle est illisible, ou si le script est tué avant son relevé.
- **Le contrôle lit les commandes, pas la prose** : « ouvrir un navigateur »
  passe, une commande citée pour la déconseiller est refusée. `$ARGUMENTS` et le
  dossier `.agents` ne font pas refuser.
- **Le motif 3 lit un bloc sans langage comme le code en ligne** : seuls les outils
  absents de la liste `ABSENT` et le réseau y font refuser, car ce bloc peut aussi
  être un arbre de fichiers ou un modèle de fiche. Un bloc d'un autre langage
  (`text`, `perl`) n'est pas lu.
- **Le registre npm est joignable**, comme pendant un run.
- **Les skills intégrés de Claude Code** sont dans la session de l'auteur, comme
  dans celles des runs.

## Répétition du 21/12

Le script entier, les vraies images, la vraie passerelle et le vrai Claude Code,
face à un faux fournisseur et avec de faux secrets, dans deux clones jetables de
`aae48fc`, arbre propre. Heures relevées par `date -u`. Sorties non versionnées
(preuve de session).

| Suite | Lancements, dans l'ordre |
|---|---|
| `kept`, 16:05:15Z à 16:05:52Z | `never-answered`, `refused` (motif 4), `not-evaluable` (erreur après un fichier), `admissible`, puis lancement refusé |
| `exhausted`, 16:06:00Z à 16:06:33Z | `not-evaluable` (Ctrl+C), `refused`, `refused`, puis lancement refusé |

Aucun conteneur ni réseau `skill-author` ne reste, et aucune requête n'a porté un
autre secret que le faux. Seul contrôle laissé de côté : la pile du banc arrêtée.
La répétition ne dit rien de ce qu'écrira un vrai modèle.
