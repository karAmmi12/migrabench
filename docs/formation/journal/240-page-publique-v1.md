# #240 · Étape 6 · S8. Page publique v1 (partie : la page d'une campagne comptée)

## Objectif

La page publique ne savait montrer qu'une démonstration. Elle doit dire, pour
la campagne AS-IS, dans quelles conditions les outils ont été comparés, ce qui
ne se compare pas et ce que la page ne permet pas de conclure. La campagne n'a
pas encore tourné : les blocs nouveaux sont construits et testés sur les runs
de contrôle, jamais présentés comme des résultats. L'autre partie de #240, le
scan de `site/`, a sa fiche : `240-scan-de-site-secrets.md`.

## Notions à connaître

- **429 Too Many Requests** : le code HTTP d'un refus pour trop de requêtes
  dans un temps donné. Norme :
  https://www.rfc-editor.org/rfc/rfc6585.txt (section 4).
- **Journal de la passerelle** : une ligne JSON par requête, avec son heure de
  début, son statut et sa durée ; l'agent ne peut pas l'écrire. Source du
  dépôt : `docs/specs/06-campagne-as-is.md`, « La passerelle pour les trois
  outils ».
- **Run de contrôle** : un run jamais compté, qui sert à écrire les lecteurs et
  à fixer le kit. Il n'a aucune mesure du banc : ni piège ni faille. Source du
  dépôt : `GLOSSARY.md`.

## Ce qui a été construit

- `report/quota.ts` : l'attente après un refus pour quota, du premier 429 d'une
  série à la requête servie suivante.
- `report/load.ts` : le journal de la passerelle est lu au commit du banc pour
  tout outil relayé (jetons d'Antigravity, attente) ; les preuves des limites
  sont comptées dans les journaux de contrôle ; `statements` est exigé hors
  démonstration.
- `report/model.ts`, `report/public.ts` : titre d'un outil lu dans sa
  configuration, compteurs en tête, attente par run, ce qui ne se compare pas,
  limites des ADR 0012 à 0014, hypothèse « non testée à ce stade ».
- `report/technical.ts` : les deux limites de relevé réservées au lecteur
  technique (part du quota de Claude, écart de jetons avec AI Studio).
- `report/wording.ts` : les chiffres relevés à la main, chacun avec son ADR.
- `report/preview.ts`, `scripts/preview-public.ts`, `npm run report:preview` :
  l'aperçu sur les runs de contrôle, écrit dans `.probes/`.
- `tests/report/campaign-page.test.ts` : tout ce qui précède.
- ADR 0013 et spec 06 : la phrase sur Google corrigée, l'affichage décidé.

`site/` ne change pas.

## Les choix faits et pourquoi

Les points 1 à 12 de la revue de conception ont été validés par Karim le 07/12
(commentaire de #240).

- **Pas de `site/` avant la phase D.** Écarté : une page d'exemple publiable,
  qu'on aurait pu lire comme un résultat. L'aperçu va dans `.probes/`.
- **Attente sans nom d'outil dans la règle** : elle s'affiche pour tout outil
  relayé dont un run a un 429. Écarté : une règle « si Antigravity ».
- **Un 429 que rien ne suit reste hors du total**, affiché « sans reprise » ;
  un journal absent est « non mesuré ». Écarté : compter zéro.
- **Chiffres des limites** : comptés dans le journal quand il existe ; sinon
  écrits « relevés à la main », et un test exige leur présence dans l'ADR cité.
  Écarté : les taper dans la page sans lien avec leur source.
- **`gpt-6.2-sol` dit comme le journal le montre** : 24 refus et leur motif,
  qui porte sur un champ et non sur le modèle. Écarté : « Codex l'a demandé de
  lui-même », que le journal ne prouve pas.
- **`statements` obligatoire hors démonstration.** Écarté : publier les textes
  AS-IS sur toute campagne comptée (une entreprise les aurait sur la sienne),
  ou les rendre facultatifs (un oubli ferait disparaître les limites).
- **L'aperçu montre les seuls blocs que les runs de contrôle nourrissent.**
  Écarté : remplir le reste avec le profil du candidat d'essai sous le nom d'un
  outil.

## Difficultés rencontrées

- **Une phrase imposée par un ADR était fausse.** L'ADR 0013 disait Gemini 3.5
  Flash Lite « le seul » modèle gratuit au quota suffisant, alors que son
  propre constat donne le même quota à 3.1 Flash Lite. Vu à la relecture des
  textes de la page contre leurs sources ; Karim a dicté la phrase corrigée,
  et l'ADR porte une correction datée.
- **Une valeur attendue écrite avant d'être relevée.** Le test attendait
  289 463 ms ; la mesure donne 289 429 ms, confirmés par un calcul à part. La
  valeur du test a été remplacée par la mesure.
- **Une date de prix mélangée** : la page datait les deux prix du 05/12, alors
  que celui de Sonnet a été relevé le 03/12 (ADR 0012). Vu à la relecture de
  l'aperçu.
- **Une clause paraphrasée** : la page disait que les conditions « réservent »
  l'usage d'AI Studio. Remplacée par la citation exacte relevée dans
  `docs/etat-de-l-art.md`.
- **« de Antigravity »** : l'élision manquait, vue en lisant l'aperçu.
- **Le test de la page comptée n'avait pas ses preuves** : le modèle d'exemple
  partait de la démonstration, qui n'en charge pas. La page l'a refusé au lieu
  d'écrire des limites sans chiffres.

## Leçons

- **Relire chaque phrase publiée contre sa source, même quand la source est une
  décision validée** : la phrase de l'ADR 0013 a passé sa revue et contredisait
  son propre constat.
- **Un aperçu lisible attrape ce que les tests ne voient pas** : l'élision et la
  date de prix sont apparues à la lecture, avec les tests verts.
- **Une attente de test se relève avant de s'écrire**, comme tout chiffre.

## Vérifier soi-même

```sh
npx vitest run tests/report/campaign-page.test.ts
```

Observé au commit `c18ffae`, arbre propre : `Tests  26 passed (26)`.

```sh
npm run -s report:preview
```

Observé au commit `c18ffae` : le chemin de `.probes/public-preview.html`. La
page porte « Données d'exemple : runs de contrôle, jamais comptés. », et 4 min
49 s d'attente pour Antigravity sur 6 min 19 s de run.

## Pour aller plus loin

- #239 : le `report/report.json` de la campagne doit porter
  `"statements": "as-is"`, et le fichier de campagne la correction admise
  `55778c9`.
- #242 : la question e de la lecture non technique (« l'outil qui tourne sur la
  machine ») n'a plus d'objet.
- Limites connues : un run interrompu compté n'a ni attente ni jetons ; le
  motif des routes de génération de `report/quota.ts` double celui de
  `score/gateway-models.ts`, gelé, qui ne l'exporte pas ; « aucun bandeau sur la
  vraie campagne » ne se prouve que sur un modèle en mémoire tant que la phase D
  n'a pas eu lieu.
