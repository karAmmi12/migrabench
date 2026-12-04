# #240 · Étape 6 · S8. Page publique v1 (partie : scan de `site/`)

## Objectif

Avant de publier `site/` sur GitHub Pages, la spec de l'étape 6 exige
(condition 5) qu'un scan n'y trouve ni donnée personnelle ni secret, et
qu'un test le prouve sur une fixture qui contient une adresse fictive et un
faux jeton à chaque préfixe. Cette fiche couvre seulement cette partie de
#240, celle qui ne touche aucun chemin gelé (`gates/`, `oracle/`,
`score/`) : le scan, sa commande et sa fixture témoin. La page publique sur
la vraie campagne viendra dans une autre PR.

## Notions à connaître

- **Références de caractères HTML** : `&#64;`, `&#x40;` et `&commat;`
  s'affichent tous `@`. Le scan doit donc lire la page comme le navigateur
  la rend, pas seulement son texte brut. La table officielle des entités
  nommées : https://html.spec.whatwg.org/entities.json (relevée le 05/12).
  Comportement vérifié par une vraie exécution dans Chromium 159.0.8154.6
  (sonde `.probes/entities-240.mjs`, non versionnée) : `jeanne&#64example.org`
  donne `jeanne@example.org` (le `;` est facultatif après une entité
  numérique), alors que `&commatx` reste tel quel (il est obligatoire après
  une entité nommée).
- **Schéma d'authentification HTTP** : `Authorization: Bearer <jeton>`. Le
  nom du schéma est insensible à la casse : « It uses a case-insensitive
  token to identify the authentication scheme » (RFC 9110, section 11.1,
  https://www.rfc-editor.org/rfc/rfc9110#section-11.1). C'est pourquoi le
  scan cherche `Bearer` sans tenir compte de la casse.
- **Domaines réservés aux exemples** : `example.org` est réservé par l'IANA
  pour servir d'exemple (RFC 2606, section 3,
  https://www.rfc-editor.org/rfc/rfc2606#section-3). L'adresse fictive de la
  fixture ne peut appartenir à personne.
- **Protection des push de GitHub** : activée par défaut pour les
  utilisateurs sur les dépôts publics, elle bloque un push qui contient un
  jeton reconnu
  (https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection).
  D'après la table des motifs
  (https://docs.github.com/en/code-security/secret-scanning/introduction/supported-secret-scanning-patterns),
  elle couvre les clés Anthropic et les jetons GitHub, pas les clés Google.
  La documentation ne dit pas comment un jeton est reconnu : les faux jetons
  de la fixture sont donc courts et visiblement faux (`ghp_FAUXJETON`).
- **Non évaluable** : un contrôle qui n'a rien examiné ne réussit jamais
  (`CLAUDE.md`, « Règles de preuve »). Ici : `site/` sans fichier, aux
  fichiers tous vides, contenant un lien symbolique, ou commande lancée sans
  l'adresse du compte de campagne.

## Ce qui a été construit

- `report/site-scan.ts` : le scan, sous forme de fonctions pures.
  - Il lit tous les fichiers de `site/`, à toute profondeur et de toute
    extension, ligne par ligne, en clair puis décodés une fois (entités
    HTML, `%xx`, `\uXXXX`).
  - Il cherche les motifs fixes de la spec (`/Users/`, `/home/`, adresse
    électronique, `sk-ant`, `AIza`, `ghp_`, `github_pat_`, `Bearer`) et, si
    on les lui donne, le nom de session et l'adresse du compte de campagne.
  - Un constat donne le fichier, la ligne et le motif, et dit s'il n'a été
    vu qu'après décodage.
- `scripts/site-scan.ts` et `npm run site:scan` : le scan complet, à lancer
  sur la machine de la campagne. Il ajoute le nom de session
  (`os.userInfo()`) et l'adresse lue dans `MIGRABENCH_CAMPAIGN_ACCOUNT`, et
  refuse sans elle. Code 0 sans constat, 1 sinon.
- `tests/report/site-scan.test.ts` : le témoin de chaque motif, les cas non
  évaluables, le décodage unique, et le scan du vrai `site/` par les motifs
  fixes à chaque `npm test`.
- `tests/fixtures/site-scan-1e46fb6/` : `clean/public.html`, copie exacte de
  `site/public.html` au commit `1e46fb6`, et `leaky/public.html`, la même
  page avec un bloc de témoins. Provenance dans `PROVENANCE.md`.
- `README.md`, « Scanner `site/` » : ce que cherche le test, et la commande
  à lancer avant une publication.

## Les choix faits et pourquoi

Les choix Q1 à Q7 ont été validés par Karim en revue de conception (issue
#240, commentaires du 05/12), avec deux ajouts de sa part.

- **Hors des chemins gelés** : le scan est dans `report/`, son test dans
  `tests/report/`, plutôt que dans `gates/`. `site/` est une sortie du
  rapport, pas un verdict sur un candidat, et `gates/` sera gelé au commit de
  gel de #237.
- **Deux niveaux de motifs** : les motifs fixes dans `npm test`, ceux de
  l'environnement seulement dans `npm run site:scan`. Un seul scan partout
  ne marchait pas : en CI, l'utilisateur s'appelle `runner`, et l'adresse du
  compte de campagne n'existe que sur la machine de Karim.
- **« Nom de compte » = nom de la session de la machine**, celui que
  `redact-log` remplace par `<USER>`, plutôt que le compte GitHub. Le compte
  `karAmmi12` est public et figure 45 fois dans les liens vers le dépôt du
  `site/` actuel.
- **Nom de session sans la casse** (ajout de Karim) : il peut être
  capitalisé dans un texte, en minuscules dans un chemin. L'adresse du
  compte de campagne est cherchée de la même façon, décision prise seul :
  en pratique, une adresse ne dépend pas de la casse.
- **Décodage une seule fois**, en un seul passage, plutôt qu'un décodage
  récursif. On veut voir ce que voit la personne qui lit la page : un
  double encodage s'affiche encore encodé. L'ajout de Karim : décoder aussi
  `\uXXXX`, pour les données JSON ou JavaScript dans un `<script>`.
- **Jamais la valeur trouvée dans la sortie** : les journaux de CI sont
  publics, et afficher la valeur republierait l'adresse ou une partie du
  jeton.
- **Sous-chaînes exactes, sans liste d'exceptions**, plutôt que des formats
  complets de jetons. Un préfixe seul suffit à refuser, et une page qui a
  besoin d'un de ces motifs se corrige.
- **Fixture copiée d'une vraie page** plutôt qu'écrite à la main : c'est la
  règle des fixtures qui imitent une sortie du banc. La copie intacte sert
  de témoin propre (les deux `@media` de la page ne sont pas des adresses).
- **Liste exacte des constats attendus** dans le test, plutôt que « au
  moins un constat ». Retirer un motif, ou casser le décodage, fait échouer
  le test.
- **Nom de la fiche** : `240-scan-de-site-secrets.md`, et non le titre de
  l'issue. Cette PR ne ferme pas #240, et la partie restante aura sa propre
  fiche.

## Difficultés rencontrées

- **Échappements `\uXXXX` perdus à l'écriture de la fixture** : le shell a
  interprété les `@` du bloc de témoins écrit par heredoc, et la ligne
  `<script>` contenait un vrai `@`. Le test l'a vu : des constats « en
  clair » sur une ligne qui ne devait en donner qu'après décodage. La ligne
  a été réécrite par un script Node, qui construit la barre oblique inverse
  avec `String.fromCharCode(92)`.
- **`&hyphen;` n'est pas `-`** : le premier test de `decodeOnce` attendait
  `-`. La table du WHATWG, relue avant de coder, donne U+2010. L'attente a
  été corrigée, et la table du code ne garde que les entités qui donnent un
  caractère ASCII imprimable.
- **Témoin de la partie locale qui ne témoignait de rien** : une mutation
  qui autorise une partie locale vide ne faisait échouer aucun test, car
  `@media` n'a pas de point et ne ressemble donc pas à une adresse. Un test
  dédié a été ajouté (`@scope.example.org` sans partie locale, refusé comme
  adresse).
- **Revue des normes : identifiants en français**. `MOTIFS`, `Motif` et
  `Finding.motif` enfreignaient « Code et identifiants en anglais »
  (`CLAUDE.md`). Renommés `PATTERNS`, `Pattern` et `pattern`. La liste des
  motifs se déduit maintenant de la table des recherches, au lieu d'être
  écrite deux fois.
- **Revue des normes et revue de la spec : `site/` aux fichiers tous vides
  jugé évaluable**, alors que rien n'était examiné. C'est maintenant non
  évaluable.
- **Revue de la spec : liens symboliques ignorés sans le dire**. Le filtre
  `isFile()` les écartait, alors que Pages publie tout `site/`. Un lien
  symbolique rend maintenant le scan non évaluable.
- **Revue de la spec : entités numériques sans `;`** : `jeanne&#64example.org`
  échappait au scan alors que le navigateur affiche une adresse. Constat
  vérifié dans Chromium 159 par une sonde, puis le `;` est devenu
  facultatif après une entité numérique. Un témoin est ajouté dans
  `leaky/`.
- **Deux attentes fausses dans mes propres tests après ces corrections** :
  `&#x2Fc` se lit U+2FC, car un hexadécimal se lit tant qu'il y a des
  chiffres hexadécimaux ; et les cas « motif d'environnement vide » passaient
  un fichier vide, que la nouvelle garde attrapait d'abord. Les deux tests
  ont été corrigés.

## Leçons

- **Écrire une fixture qui contient des barres obliques inverses avec un
  script, pas avec un heredoc de shell.** La perte des `@` n'a été vue
  que parce que le test attendait une liste exacte de constats.
- **Tuer chaque garde par une mutation avant de la croire testée.** Au premier
  passage, deux mutations sur trois ont fait échouer les tests ; la
  troisième, la partie locale vide, a révélé un témoin qui ne témoignait de
  rien. Après la revue, les trois mutations des nouvelles gardes ont fait
  échouer les tests.
- **« Comme un navigateur » se vérifie dans un navigateur.** La revue a
  trouvé l'entité sans `;`, et seule une sonde dans Chromium tranchait entre
  numériques et nommées.
- **Un contrôle de contenu a aussi ses cas non évaluables** : rien de lu,
  rien que du vide, ou une entrée qu'on ne suit pas. Les deux revues ont
  trouvé ce que la conception avait couvert à moitié.

## Vérifier soi-même

```sh
npm test -- tests/report/site-scan.test.ts
```

Observé au commit `3d7ab3f`, arbre propre : `Tests  12 passed (12)`.

```sh
npm run -s site:scan
```

Observé au commit `3d7ab3f`, sans la variable :
`MIGRABENCH_CAMPAIGN_ACCOUNT is not set: the address of the campaign account cannot be looked for, the scan is not evaluable`,
code 1.

```sh
MIGRABENCH_CAMPAIGN_ACCOUNT=campagne.temoin@example.org npm run -s site:scan
```

Observé au commit `3d7ab3f`, avec une adresse fictive et le vrai nom de
session : `site/: 2 files read, no personal data and no secret (fixed patterns, session name, campaign account address)`,
code 0.

Sur une copie de `leaky/public.html` placée dans un `site/` temporaire,
`siteScanCommand` rend le code 1 et commence par :

```text
site/: 33 findings in 1 file read
site/public.html:136 path /Users/
site/public.html:136 session name
```

## Pour aller plus loin

- La suite de #240 : la page publique sur la vraie campagne (phrases de
  l'ADR 0012, compteurs en tête des profils, aucun bandeau de
  démonstration).
- #243 : la condition 5 de GitHub Pages lance `npm run site:scan` avec la
  vraie adresse du compte de campagne, sur la machine de la campagne.
- Limites connues du scan :
  - balisage au milieu d'un motif (`sk-<span>ant`) ;
  - échappements `\x40`, `\u{40}` et `\/` ;
  - motif coupé par un retour à la ligne ;
  - faux positifs possibles (`icon@2x.png`, une URL en `/home/`, un nom de
    session court et courant).
