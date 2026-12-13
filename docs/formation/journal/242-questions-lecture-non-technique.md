# #242 · Étape 6 · S10. Lecture non technique de la page publique

## Objectif

La page publique doit être comprise sans explication orale par une personne qui
ne code pas. Cette fiche couvre la préparation de cette lecture : les questions,
les réponses attendues et le mode d'emploi, versionnés **avant** la lecture. La
lecture elle-même n'a pas eu lieu ; #242 reste ouverte.

## Notions à connaître

- **Question ouverte** : une question à laquelle on répond avec ses propres
  mots, sans choix proposés ; elle montre ce que la personne a compris. Source
  de référence, non officielle :
  [Nielsen Norman Group](https://www.nngroup.com/articles/open-ended-questions/).
- **Test avec un animateur** : on observe une personne qui utilise un service,
  avec des consignes claires et neutres. Le guide cité admet d'aider une
  personne bloquée ; la spec 06 ne le permet pas, car elle teste la page seule.
  Source : [GOV.UK Service Manual](https://www.gov.uk/service-manual/user-research/using-moderated-usability-testing).

## Ce qui a été construit

- `docs/lecture-non-technique/questions.md` : la feuille donnée à la personne
  après sa lecture.
- `docs/lecture-non-technique/reponses-attendues.md` : pour chaque question, ce
  qui est juste, ce qui est faux, et les phrases de la page qui le portent.
- `docs/lecture-non-technique/mode-emploi.md` : ce que Karim prépare, dit,
  note, et fait ensuite.
- `docs/specs/06-campagne-as-is.md` : une modification datée pour les trois
  questions reformulées.

## Les choix faits et pourquoi

- **Trois fichiers séparés** : la feuille de questions se donne telle quelle.
  Écarté : un seul fichier, qui montrerait les réponses attendues.
- **Question e sur ce qui est envoyé à Google** : la version de la spec visait
  l'outil qui tourne sur la machine, Codex, qui n'est pas mesuré (ADR 0014) ; un
  commentaire de #242 demandait de la reformuler. Écarté : la supprimer, ce qui
  perdrait la question sur les données.
- **Question f sur « non vérifié »** : « non évaluable » est le mot du
  glossaire, pas celui de la page. Écarté : ajouter le mot à la page, hors du
  ticket et moins clair.
- **Des « Faux si » écrits d'avance** : sans eux, le jugement se ferait après
  avoir lu les réponses, au risque de les arranger.
- **Pas de test permanent des citations** : la page peut être corrigée après la
  lecture, alors que les réponses attendues doivent rester celles d'avant.
  Le contrôle se lance à la main, ci-dessous.

## Difficultés rencontrées

- **Une question sur un mot absent de la page** : la spec demandait le sens de
  « non évaluable ». Une recherche dans `site/public.html` n'en trouve aucune
  occurrence. Résolution : la question reprend le mot de la page.
- **Une réponse exacte aurait été mal jugée** : à la relecture, la réponse
  attendue à la question 5 ne disait rien de la télémétrie, que la page dit
  bloquée. Résolution : elle est admise en plus, au commit `da2b6af`.

## Leçons

- Une question de compréhension s'écrit avec les mots de la page, pas avec ceux
  du glossaire : « non évaluable » le montre.
- Chercher la phrase qui porte chaque réponse attendue teste déjà les
  questions : c'est ce qui a fait reformuler la question f avant la lecture.

## Vérifier soi-même

Résultats observés au commit `da2b6af`, arbre propre.

- Les citations sont dans la page :

  ```sh
  python3 - <<'E'
  import re, html
  clean = lambda s: re.sub(r"\s+", " ", s).strip()
  page = clean(html.unescape(re.sub(r"<[^>]+>", "", open("site/public.html").read())))
  quotes = [clean(l[2:]) for l in open("docs/lecture-non-technique/reponses-attendues.md") if l.startswith("> ")]
  print(len(quotes), "citations, absentes :", [q for q in quotes if q not in page])
  print("non évaluable" in page, "non vérifié" in page)
  E
  ```

  Résultat : `22 citations, absentes : []`, puis `False True` (« non évaluable »
  absent, « non vérifié » présent).
- La page en ligne est celle du dépôt, relevé du 13/12/2026 :
  `curl -sS https://karammi12.github.io/migrabench/public.html | cmp - site/public.html`
  n'affiche rien, code 0.

## Pour aller plus loin

- La lecture, avec le
  [mode d'emploi](../../lecture-non-technique/mode-emploi.md) : réponses, écarts
  et corrections iront dans une seconde fiche de #242.
- [ADR 0014](../../adr/0014-codex-branche-non-mesure.md) : pourquoi Codex n'est
  pas mesuré.
- Limite connue : la lecture porte sur la page publique seule ; le guide garde
  son avertissement.
