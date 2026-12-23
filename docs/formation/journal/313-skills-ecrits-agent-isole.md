# #313 · Étape 7 · S4. Skills écrits par un agent isolé

## Objectif

Le kit de cadrage de l'étape 7 contient deux skills. Karim et les agents du projet connaissent les pièges, les portes et les premiers résultats : s'ils écrivaient ces skills, ils pourraient souffler les réponses. Le ticket les fait donc écrire par un agent isolé, qui ne reçoit qu'une consigne générique, puis les fait juger par un contrôle automatique. La première tentative recevable est gardée sans retouche.

## Notions à connaître

- **Skill** : un dossier avec un `SKILL.md`, un en-tête puis des instructions. Seuls `name` et `description` sont communs aux deux outils mesurés. Norme : https://agentskills.io/specification. Claude Code : https://code.claude.com/docs/en/skills. Antigravity : https://antigravity.google/docs/skills.
- **Recevabilité** : cinq motifs de refus, et aucun autre (spec 07, « L'écriture des skills ») : fichier ou en-tête invalide, bornes dépassées, réseau ou outil absent, nom propre à un CLI d'agent, mention du banc. Elle ne dit rien de la qualité d'un skill.
- **Non évaluable** : une session coupée, en erreur ou servie par un autre modèle. Elle compte parmi les trois tentatives, mais n'est jamais gardée.
- **Sonde d'isolement** : un script joué dans le conteneur avant l'agent. Il vérifie que `/work` est vide, que ni le dépôt ni le `$HOME` ne sont visibles, et que le réseau passe par la passerelle (`runner/agent-run/isolation.ts`).
- **Merge commit** : il garde chaque commit de la branche dans l'historique de `main`, là où un squash les fond en un seul : https://git-scm.com/docs/git-merge.

## Ce qui a été construit

- `docs/specs/07-cadrage.md` : la modification du 21/12 (session coupée, fichier annexe) et la limite de la consigne.
- `fixtures/skill-author/` :
  - `consigne.md` : le seul texte que reçoit l'agent auteur ;
  - `container-commands.txt` : les commandes de l'image des runs, lues par le contrôle ;
  - `rehearsal/rehearse.ts` : la répétition face à un faux fournisseur ;
  - `attempts/1/` : la tentative de Karim (journaux expurgés, sonde, relevé et sortie brute sous `work/`) ;
  - `README.md` : verdicts, limites et répétition.
- `scripts/skill-admissibility.ts` : le contrôle de recevabilité, en fonctions pures.
- `scripts/rejudge-skills.ts` : rejuge toutes les tentatives par le contrôle corrigé, et écrit `rejudgement.json` à côté de `record.json`.
- `scripts/write-skills.ts` : une tentative, de la vérification des conditions au commit des sorties. `--check` contrôle sans lancer.
- `scripts/probe-skill-loading.ts` : `runConditions`, `containerArgs` et `secretsOf` sont partagés avec le nouveau script.
- `prompts/framing/skills/` : les deux skills gardés, `inventaire-struts` et `migration-ecran`.
- `tests/skill-admissibility.test.ts`, `tests/rejudge-skills.test.ts`, `tests/write-skills.test.ts` et `tests/runner/agent-run/reference-runs.ts` : un témoin par motif, la tentative sur l'hôte factice, et la comparaison des skills gardés à ceux de la tentative.

## Les choix faits et pourquoi

- **La consigne nomme `validation.xml`, et c'est une limite** (décision de Karim du 21/12). Ce fichier touche un piège : des règles de saisie ne sont que là (`TRAPS.md`). La mention est gardée, car elle vient du plan, écrit avant tout résultat (`1bf5501`, 02/12 ; premier run compté le 08/12), et tout inventaire d'une application Struts 1 lit ce fichier. La consigne ne dit ni ce qu'il contient, ni qu'il faut s'en méfier. Conséquence à garder en tête : que les skills parlent de `validation.xml` ne vient pas de l'auteur seul.
- **Une session coupée compte et n'est jamais gardée** (décision de Karim). Option écartée : ne pas la compter, ce qui permettrait de couper une session dont le début déplaît.
- **Le contrôle juge seul.** Option écartée : une lecture humaine qui refuse ou repêche, car Karim connaît les pièges.
- **Un fichier annexe est gardé, et soumis aux motifs de contenu** (décision de Karim). Option écartée : le refuser, ce qui aurait ajouté un motif à la liste fermée.
- **Aucun retour à l'agent entre deux tentatives.** Le script compare les empreintes de la consigne et du contrôle à celles de la première tentative, et refuse si elles ont changé.
- **La description entre guillemets doubles** est demandée par la consigne : sans eux, « : » suivi d'une espace n'est pas du YAML valide, et cette ponctuation française aurait coûté une tentative.
- **Un bloc sans langage est lu comme le code en ligne**, avec la liste fermée d'outils absents. Option écartée : le lire comme un bloc shell, où tout mot inconnu en tête de ligne fait refuser ; le modèle de fiche et l'arbre de fichiers des deux skills auraient été pris pour des commandes (« tuiles is not in the container »).
- **Un script à part**, sans changer `runner/agent-run/` ni `score/`, pour ne rien ajouter à la liste des changements de G2.
- **Fusion en merge commit** : la PR versionne des sorties brutes, et la consigne (`c2da116`) doit rester datée d'avant elles (`4dd8820`).

## Difficultés rencontrées

La session d'origine n'était pas disponible. La partie implémentation est reconstituée le 23/12 à partir des commits, des commentaires de #313 et de la répétition ; chaque puce cite sa source, et ce que ces sources ne montrent pas manque ici.

### Implémentation (21/12)

- **Un motif de trop dans la revue de conception.** Le cas 4 refusait une description sur plusieurs lignes, alors que c'est du YAML valide : c'était ajouter un motif à la liste fermée. La relecture contre la lettre de la spec l'a retiré, et le contrôle l'accepte. Sources : [revue de conception](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915483912), [arbitrages](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915805419), témoins « valid YAML » de `f4674f0`.
- **Un motif 4 trop large.** Le cas 8 refusait `$ARGUMENTS` et le dossier `.agents`, qui ne sont ni un nom d'outil ni une commande. Ils ne font plus refuser, et la limite est écrite. Sources : [arbitrages](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915805419), en-tête de `scripts/skill-admissibility.ts` en `f4674f0`.
- **« : » dans une description sans guillemets n'est pas du YAML valide.** Essayé avec Psych : « mapping values are not allowed in this context ». Cette ponctuation normale du français aurait coûté une tentative ; la consigne demande donc des guillemets doubles. Sources : [arbitrages](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915805419), `consigne.md` en `c2da116`.
- **La consigne nomme un fichier qui touche un piège**, `validation.xml`. La revue de conception ne le signalait pas. La mention est gardée sur décision de Karim, et la limite est écrite dans la spec avant toute tentative. Sources : [projet de consigne](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915483912), `3615103`.
- **La répétition était soumise au contrôle « pile du banc arrêtée ».** Un second commit le laisse de côté pour la répétition seule ; le vrai lancement le garde. Sources : `f31790d`, puis `aae48fc`, et la section « Répétition du 21/12 » du README.

### Revue (23/12)

- **La branche cassait une fois fusionnée avec `main`.**
  - *Symptôme* : dans un clone jetable fusionné avec `a50d5e3`, `tests/write-skills.test.ts` ne se chargeait plus : `The isolation probe of the runs no longer checks /work as expected`. Git n'annonçait aucun conflit, et le typecheck passait.
  - *Cause* : le script dérive sa sonde de celle des runs en remplaçant une ligne de texte, que #311 a réécrite.
  - *Résolution* : `main` fusionnée dans la branche (`fc27e58`), puis la dérivation adaptée (`c8e1a9a`). Passer un sixième argument vide n'aurait pas suffi : `${6:-…}` reprend alors le contenu attendu d'un run. La tentative 1 n'est pas touchée : elle a tourné sur `0a1d6b5`, avec l'ancienne forme.
- **Le motif 3 n'avait pas lu les blocs de commandes des skills gardés.**
  - *Symptôme* : aucun de ces blocs ne porte `sh`, `bash`, `shell` ou `console`, les seuls langages que lisait le contrôle. Il n'y avait donc lu que le code en ligne.
  - *Résolution* : la règle du cas 3 de la revue de conception, sur décision de Karim. Neuf témoins rouges (`4a02e9db`), le contrôle corrigé (`d1d01352`), puis la tentative 1 rejugée : toujours recevable (`attempts/1/rejudgement.json`).
- **La comparaison « à l'octet » passait par un décodage en UTF-8**, qui peut confondre deux suites d'octets invalides. Le test compare maintenant aussi les octets bruts (`c8e1a9a`).
- **Le README disait encore « aucune tentative lancée »** après la tentative. Corrigé dans `c8e1a9a`.
- **Trois tests de `tests/test-plan-evidence.test.ts` échouaient en local.** Le clone n'avait pas les têtes de PR. Après `npm run fetch:pull-heads`, les 28 tests passent.

## Leçons

La session d'origine n'était pas disponible : mêmes sources que ci-dessus pour la partie implémentation.

### Implémentation (21/12)

- **Relire une revue de conception contre la lettre de la spec avant de coder.** Deux cas sur les sept relus allaient plus loin que les cinq motifs. Source : [arbitrages](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915805419).
- **Essayer le format demandé avec un vrai lecteur avant de dépenser une tentative.** Psych a montré le défaut du « : » avant le lancement. Source : [arbitrages](https://github.com/karAmmi12/migrabench/issues/313#issuecomment-7915805419).
- **Répéter aussi les échecs, pas seulement le succès.** Quatre verdicts sur six (ni `undecided`, ni `not-isolated`). Les deux suites ont joué un modèle muet, un refus, une erreur, un Ctrl+C, trois tentatives prises et une tentative recevable, sans compte. Source : « Répétition du 21/12 » du README, sur `aae48fc`.
- **Une répétition écrite d'avance ne montre pas ce qu'écrira un vrai modèle.** Elle rejouait le skill de la sonde #324 ; les blocs sans langage ne sont apparus qu'avec la vraie tentative. Sources : `rehearsal/rehearse.ts` en `f31790d`, `attempts/1/` en `4dd8820`.

### Revue (23/12)

- **Tester la branche fusionnée avec `main`, pas seulement la branche.** Une fusion sans conflit a cassé un script qui dépendait du texte exact d'un autre fichier.
- **Faire échouer bruyamment une dérivation par remplacement de texte.** Le `throw` de `write-skills.ts` a montré la casse au chargement ; sans lui, la sonde aurait gardé le contrôle des runs.
- **Demander à un contrôle ce qu'il a lu, pas seulement son verdict.** « Aucun motif » ne disait pas que les blocs de commandes n'avaient pas été examinés, d'où un contrôle corrigé et un rejugement.

## Vérifier soi-même

Observé le 23/12, arbre propre : à `c8e1a9a`, sauf les deux dernières commandes, à `d1d01352`.

```sh
for s in inventaire-struts migration-ecran; do
  cmp fixtures/skill-author/attempts/1/work/skills/$s/SKILL.md prompts/framing/skills/$s/SKILL.md && echo "$s : identique"
done
```

Résultat : `inventaire-struts : identique`, puis `migration-ecran : identique`.

```sh
git log --format='%h %aI %s' -- fixtures/skill-author/consigne.md fixtures/skill-author/attempts/1/record.json
```

Résultat : `c2da1169` du 21/12 à 17:02:08 pour la consigne, `4dd8820c` du 23/12 à 15:10:21 pour la tentative.

```sh
node -e 'const r=require("./fixtures/skill-author/attempts/1/record.json");console.log(r.verdict,r.refusals.length,r.benchCommit.slice(0,7),r.model,r.effort)'
```

Résultat : `admissible 0 0a1d6b5 claude-sonnet-5-5 high`.

```sh
node scripts/rejudge-skills.ts
```

Résultat : `attempt 1: admissible -> admissible, fixtures/skill-author/attempts/1/rejudgement.json`. Relancée depuis, la commande refuse : la tentative est déjà rejugée.

```sh
npx vitest run --project pure tests/write-skills.test.ts tests/skill-admissibility.test.ts tests/skill-loading.test.ts tests/rejudge-skills.test.ts
```

Résultat : `Tests  133 passed (133)`.

## Pour aller plus loin

- ADR 0016 : le second gel et la réutilisation des runs sans cadrage.
- Spec 07, « L'écriture des skills » : la limite de l'agent auteur, même fournisseur et même modèle que l'une des configurations mesurées, à afficher à côté du verdict.
- Limite : le contrôle lit les commandes, pas la prose, et ne lit pas un bloc d'un autre langage, comme `text` ou `perl` (`fixtures/skill-author/README.md`).
