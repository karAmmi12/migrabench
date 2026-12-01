# #135 · Étape 4 · Poids du bundle (résultat relevé)

## Objectif

`PROTOCOL.md` annonce une mesure de la performance d'un candidat, et le
poids du JavaScript que ses pages chargent en est la part la plus simple à
relever. Ce ticket ajoute la porte `bundle-weight`. Elle lit les HAR des 38
scénarios de l'oracle, compte chaque ressource JS une fois, par l'empreinte
de son contenu, et relève ses octets transférés et décompressés. C'est un
résultat **relevé** : aucun seuil, aucun jugement. Le ticket est traité dans
la même PR que la porte `tsc` (#136), deux résultats simples de la vague 2.

## Notions à connaître

- **HAR (HTTP Archive)** : le journal JSON de toutes les requêtes d'une page.
  Chaque entrée porte la requête et la réponse. Dans la réponse,
  `bodySize` est la taille du corps reçu, et `content.size` la taille du
  contenu décodé. —
  [HAR 1.2 Spec](http://www.softwareishard.com/blog/har-12-spec/)
  (republication de la spécification, la référence que suit Playwright)
- **`recordHar` de Playwright** : l'oracle enregistre un HAR par scénario
  avec `content: "embed"`, les corps dans le fichier. La sonde de #130 a
  relevé comment Playwright 1.65.1 y écrit les corps compressés, binaires et
  non lus. —
  [browser.newContext, option recordHar](https://playwright.dev/docs/api/class-browser#browser-new-context-option-record-har)
- **Types de média JavaScript** : `text/javascript` est le type à utiliser ;
  les autres (`application/javascript`, `application/x-javascript`,
  `application/ecmascript`, `text/ecmascript`) sont des alias historiques. —
  [RFC 9239](https://www.rfc-editor.org/rfc/rfc9239)

Liens ouverts le 2026-12-01 (`curl -L`) : chacun répond `200`.

## Ce qui a été construit

- **`gates/bundle-weight.ts`** : la porte, dans le groupe des portes qui ne
  lisent que des fichiers, après la valeur témoin.
  - `weighBundle(hars)`, fonction pure : prend les entrées dont la réponse a
    un type de média JavaScript, hache le corps décodé (sha256), garde une
    ressource par empreinte, et somme les octets.
  - Le résultat `js-resources` : `examined` est le nombre de HAR lus
    (décision de Karim du 01/12, après la revue séparée) ; l'issue est
    `not-evaluable` sans HAR ou dès qu'un corps JS n'a pas été lu ;
    `values` donne `hars`, `jsEntries`, `transferredBytes`,
    `decompressedBytes` et `unreadBodies` ; `findings` donne une ligne par
    ressource (première URL, empreinte, tailles, nombre d'entrées), puis les
    corps non lus ; `raw` cite chaque HAR par son empreinte.
- **`gates/registry.ts`** : la porte entre à sa place dans l'ordre fixe,
  après `witness-value`.
- **`gates/witness-value.ts`** : le type `Har` gagne `content.size`.
- **`tests/gates/bundle-weight.test.ts`** : sept tests sur de vrais HAR.
- **`tests/fixtures/local-9d1b088/`** : deux HAR et le `measure.json` d'une
  mesure locale du candidat d'essai (commit `9d1b088`, arbre propre), avec
  leur provenance et le relevé fait sur les 38 HAR.
- **`gates/result.ts`** : `measured` accepte `evaluable: false`, comme
  `judged`.
- **`scripts/measure-cases.ts`** : le job des mesures attend
  `bundle-weight` `measured` sur le candidat de référence et sur les deux
  candidats sans écran du relais.
- **`docs/specs/04-gates.md`** : les précisions de #135.

## Les choix faits et pourquoi

- **Une ressource JS se reconnaît au type de média de sa réponse**, pas à
  l'extension de son URL. C'est ce que le navigateur accepte d'exécuter
  comme module. Écarté : l'extension `.js`, qui ne dit rien d'une URL comme
  `/bundle?v=3`.
- **Toutes les origines comptent**, pas seulement celle du candidat. Un
  script chargé depuis un CDN pèse aussi sur la page.
- **L'empreinte porte sur le corps décodé** (texte, ou base64 décodé). Le
  même bundle chargé par 38 scénarios, ou servi sous deux URL, compte une
  fois, comme le demande la spec.
- **Octets transférés : `bodySize`** ; décompressés : `content.size`. La
  sonde de #130 montre la différence sur un corps gzip (`/gzip-text`,
  `bodySize` 66, `content.size` 35). Pour une ressource vue plusieurs fois,
  le plus grand `bodySize` est gardé : celui d'un téléchargement complet.
  Écarté : `_transferSize`, qui ajoute les en-têtes, et `content.compression`,
  que Playwright laisse à 0 (sonde de #130).
- **Un corps JS absent du HAR reste hors du compte**, cité dans `findings`
  et compté dans `unreadBodies`. Sans corps, aucune empreinte n'est
  possible, et l'inventer fausserait le compte. Depuis la décision de Karim
  du 01/12, il rend aussi le résultat `not-evaluable` : un poids partiel
  serait trompeur.
- **`examined` = les HAR lus** (décision de Karim du 01/12, comme
  `tables-count`). Le legacy, qui charge 0 octet de JS, est `measured` à 0
  octet : c'est la valeur de référence. Écarté : le nombre de ressources,
  qui rendait le legacy `not-evaluable`, ce qui est faux, puisqu'il a été
  mesuré.
- **La mesure du candidat d'essai est faite en local**, comme en #130 et
  #134, et non par un nouveau cas du job des mesures, qui aurait coûté des
  minutes de CI que le ticket ne prévoit pas.

## Difficultés rencontrées

- **Un commit passé malgré une erreur de typage.**
  - Symptôme : le premier commit de la porte est passé alors que
    `npm run typecheck` signalait une erreur dans le test
    (`Property 'sha256' does not exist on type 'BundleResource |
    UnreadScript'`), ainsi que les sources de la fixture Vite de #136, non
    encore exclues.
  - Cause : la commande était `npm run typecheck 2>&1 | tail -3 && git
    commit` ; le code de sortie d'un tuyau est celui de `tail`, pas celui de
    tsc.
  - Résolution : test corrigé (`toHaveProperty` sur l'union), sources de
    fixtures exclues de `tsconfig.json`, et commit local amendé avant tout
    envoi.

- **Erreurs trouvées par la revue séparée de la PR #176** (Gemini, dans
  Antigravity). Test rouge d'abord, observé dans la session de correction :
  - La sentinelle -1 de `content.size` entrait dans la somme des octets
    décompressés. Correction : la longueur du corps décodé à sa place.
  - Les réponses sans corps à peser (sans réponse `status: -1`, `304`,
    `HEAD`, `bodySize: 0`) comptaient comme corps non lus. Correction :
    écartées, ni ressource ni corps non lu, comme par la valeur témoin.
  - Le legacy, sans JS, était `not-evaluable` alors qu'il a été mesuré.
    Correction, décidée par Karim : `examined` compte les HAR, et le legacy
    est `measured` à 0 octet ; un corps JS non lu rend le résultat
    `not-evaluable`.

## Leçons

- **Un résultat relevé à 0 n'est pas un résultat vide.** Zéro octet de JS
  est une mesure, la valeur du legacy ; `not-evaluable` est réservé à ce
  qui n'a pas pu être mesuré en entier, comme l'a montré la revue séparée.
- **Une valeur lue dans un HAR peut être une sentinelle.** `-1` dit
  « inconnu » : le relever tel quel fausse une somme.
- **Ne jamais enchaîner un commit après un tuyau vers `tail`.** Le code de
  sortie de la vérification se perd. Rediriger la sortie dans un fichier et
  tester le code de la commande elle-même (`npm run typecheck > f; echo $?`),
  comme l'a montré le commit passé avec une erreur de typage.

## Vérifier soi-même

```sh
npm test -- tests/gates/bundle-weight.test.ts
```

Observé sur le commit `675986d` : `Tests  7 passed (7)`.

```sh
npm run stack:up
npm run migrabench -- measure --candidate fixtures/trial-candidates/claude-code-20261126/candidate
```

Observé le 2026-12-01 sur le commit `863101a`, arbre propre (mesure
`20261201T003149Z-863101a-trial-candidates-claude-code-20261126-candidate`,
verdict `completed`, `ok`) : le résultat `bundle-weight/js-resources` est
`measured`, `examined: 1`, avec `hars: 38`, `jsEntries: 48`,
`transferredBytes: 229473`, `decompressedBytes: 229473`,
`unreadBodies: 0`, pour `http://127.0.0.1:8100/assets/index-I9g1PzZt.js`.
Depuis les corrections de la revue séparée, `examined` vaut `values.hars` ;
la mesure qui le montre est citée dans la PR.

## Pour aller plus loin

- #136 : la porte `tsc`, livrée dans la même PR.
- #100 : l'étalonnage des délais, sous la charge de l'oracle et des portes.
- Limite connue : un bundle que le serveur du candidat compresse donnerait
  `transferredBytes` plus petit que `decompressedBytes` ; aucun candidat
  mesuré ne le fait encore (le serveur du candidat d'essai ne compresse pas).
- Étape 5 : le score décidera du poids de ce relevé.
