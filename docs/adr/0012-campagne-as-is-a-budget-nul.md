# La campagne AS-IS se fait à budget nul, sur un banc qui accepte des accès payants sans changer de code

Décision de Karim du 03/12/2026, prise pendant la séance de questions de
l'étape 6 (Q1 à Q13, récapitulées dans la PR de la spec
`docs/specs/06-campagne-as-is.md`).

Karim ne paie rien de plus que ses deux abonnements, Claude et Google AI Pro.
Le produit, c'est le banc : une entreprise y branche ses propres clés et ses
modèles plus forts. La campagne AS-IS de Karim est une première utilisation,
publiée avec ce qu'il a. Le choix des outils, des modèles et des modes
d'accès en découle.

## Les trois outils

| Outil | Modèle | Effort | Mode d'accès | Repli |
|---|---|---|---|---|
| Claude Code | `claude-sonnet-5-5` | high | abonnement (`claude setup-token`), sur le compte de campagne | — |
| Antigravity CLI | `gemini-4-hydrogen-high` | high | clé AI Studio, offre gratuite, sur un projet sans facturation | Gemini CLI avec la même clé, puis outil branché |
| Codex CLI | `gpt-oss:20b` via Ollama, sur le Mac de Karim | high | local | OpenCode avec le même modèle ; Codex reste branché en mode clé d'API |

- **Antigravity CLI remplace Gemini CLI**, sous réserve que ses sondes et son
  run de contrôle passent. Le README de Gemini CLI dit « Don't use Gemini CLI
  to benchmark Gemini models » et « its harness isn't tuned for Gemini 4+ »
  (`docs/etat-de-l-art.md`, #205). Si Antigravity échoue, Gemini CLI le
  remplace avec la même clé, et l'avertissement de son README est écrit en
  limite. Si les deux échouent, l'outil de Google est **branché**, sans run.
- **La voie AI Pro n'est pas dans la chaîne.** La fin du service du
  18/06/2026 vise Gemini CLI. La documentation d'Antigravity, lue le 03/12,
  liste encore Pro (`oauth-personal`), mais seulement par une connexion
  interactive, dont le cache d'identifiants n'a pas d'emplacement documenté
  dans un conteneur. Elle n'est reconsidérée que si une sonde montre une
  connexion sans navigateur, isolable et expurgeable, avec la date du relevé.
- **Codex CLI reste le troisième outil** (départagé par D1 dans
  `docs/etat-de-l-art.md`), avec un modèle ouvert d'OpenAI, servi en local.
  Le même adaptateur sert, par la seule configuration, une entreprise qui a
  une clé OpenAI.
- **Claude Code tourne sur l'abonnement.** Les crédits d'API inclus dans Max
  et Ultra ne couvrent pas Claude Code (page « API credits for Max, Ultra,
  and Team plans », relevée le 03/12). Les quatre réserves des conditions
  grand public relevées par #205 sont écrites en limites : projet personnel,
  non commercial, peu de runs.

## Gamme des modèles

La gamme d'un modèle se juge sur le **prix public par million de jetons** de
son fournisseur, relevé à une date, jamais sur son nom. Relevé du 03/12 :
Sonnet 5.5 à 2 $ / 10 $, Gemini 4 Hydrogen à 1,50 $ / 7,50 $ (gratuit dans
l'offre AI Studio). Ce sont les plus proches. gpt-oss:20b n'a pas de prix
public : il est hors de cette échelle.

La page publique le dit en clair : **comparaison à budget nul, pas entre les
meilleurs modèles de chaque fournisseur.** La paire « outil » de l'hypothèse
compare donc des couples outil, modèle et accès, pas des fournisseurs.

## Exigence « entreprise »

- Le modèle, l'effort et le mode d'accès d'un outil se déclarent dans sa
  configuration, jamais dans le code de son adaptateur.
- Chaque adaptateur accepte le mode abonnement et le mode clé d'API (pour
  Claude Code : `setup-token` et clé Anthropic). Un test vérifie qu'un
  adaptateur se configure en mode clé d'API sans modification du code.
- Une procédure « lancer une campagne en entreprise » dit les clés à fournir,
  les secrets de CI, les modèles à déclarer, le coût et la durée estimés.

## Options écartées

- **Gemini CLI d'emblée**, comme le prévoyait le plan : l'éditeur lui-même
  déconseille de s'en servir pour mesurer ses modèles. Il reste le repli.
- **Des clés d'API payantes pour les trois outils** : elles lèveraient les
  réserves des conditions grand public et donneraient les meilleurs modèles,
  mais c'est une dépense que Karim refuse. Le banc les accepte sans changer
  de code : c'est la voie d'une entreprise.
- **OpenCode ou aider avec un modèle local**, proposés par Karim : les pages
  consultées d'aider ne documentent aucune commande shell lancée par
  l'agent lui-même, il ne pourrait pas vérifier sa construction. OpenCode est le repli de Codex.
- **Antigravity par l'abonnement Google AI Pro** : voir plus haut.
- **Un montant calculé par le banc à partir d'une grille de prix** : ce
  serait une valeur déduite, que #225 refuse. Seul le montant déclaré par
  l'outil est relevé.

## Conséquences

- `score/hypothesis.json` nomme encore `gemini-cli-with-framing` dans la
  paire « outil ». La déclaration n'est modifiée qu'une fois, dans le commit
  de gel de la fin de la phase de contrôle, avant le premier run compté
  (#237) : l'outil de Google effectivement retenu, ou, s'il est branché sans
  run, `codex-cli-with-framing`. Une paire qui nomme une
  configuration sans run fait refuser le verdict, jamais « non tranchée ».
- Si un outil finit branché, la campagne compte deux outils, avec le même N.
- Le critère E6, « coût nul pour la campagne de Karim », est ajouté à
  `docs/etat-de-l-art.md` après l'examen, et il est dit comme tel.
- Limites écrites sur la page publique : budget nul, gamme des modèles,
  lenteur du modèle local, contradiction des conditions de Google sur
  l'usage des données de l'offre gratuite (la copie envoyée est expurgée,
  sans donnée personnelle), clause « professional or business purposes »
  d'AI Studio, réserves des conditions grand public d'Anthropic.
  **Correction du 11/12/2026** (demande de Karim, #240) : il n'y a pas de
  contradiction. Les Gemini API Additional Terms
  (https://aistudio.google.com/docs/terms, en vigueur le 23/03/2026, lues le
  11/12/2026) donnent une règle générale et une exception : pour l'EEE, la
  Suisse et le Royaume-Uni, les règles de données des services payants
  s'appliquent aussi au quota gratuit. Le projet est mené depuis la France.
- Point positif écrit à côté : pour Codex en local, « le prompt et le code ne
  sont envoyés à aucun service de modèle », le registre npm étant nommé comme
  seule exception, et prouvé par le journal du trafic sortant du conteneur.
