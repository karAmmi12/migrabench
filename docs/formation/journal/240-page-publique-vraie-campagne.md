# #240 · Étape 6 · S8. Page publique v1 (partie : la vraie campagne)

## Objectif

Depuis #239, la page publique montre la campagne AS-IS. Elle affichait un run
dont aucun scénario n'avait réussi comme « 0 % », disait qu'il « a pu être
jugé », et mêlait l'échec constaté à ce que le banc n'avait jamais atteint. Ce
ticket fait dire à la page ce que chaque run montre, avec quel modèle, pourquoi
quand la cause est versionnée, et ce qu'elle ne permet pas de conclure. Les deux
autres parties ont leur fiche : `240-scan-de-site-secrets.md` et
`240-page-publique-v1.md`.

## Notions à connaître

- **Scénario non atteint** : un scénario qui échoue avant ses vérifications,
  parce que le chemin vers l'écran n'aboutit pas. Il compte comme un échec,
  mais se distingue d'un comportement échoué. Source du dépôt : `GLOSSARY.md`.
- **Non évaluable** : une porte qui n'a rien pu examiner. Jamais une réussite.
  Source du dépôt : `docs/adr/0008-resultats-des-portes.md`.
- **503 Service Unavailable** : le serveur ne peut pas répondre pour l'instant,
  par surcharge ou maintenance. Ce n'est pas un refus pour quota (429). Normes :
  https://www.rfc-editor.org/rfc/rfc9110.txt (section 15.6.4) et
  https://www.rfc-editor.org/rfc/rfc6585.txt (section 4).
- **Gamme d'un modèle** : jugée sur son prix public par million de jetons,
  jamais sur son nom. Source du dépôt :
  `docs/adr/0012-campagne-as-is-a-budget-nul.md`.

## Ce qui a été construit

- `report/public.ts` : tableau des scénarios run par run, modèle et gamme à côté
  des chiffres, nombre de runs derrière chaque médiane, défauts en deux listes,
  limite sur l'attente de quota, aucune recommandation d'outil.
- `report/unchecked.ts` : ce que le banc n'a pas pu vérifier, run par run.
- `report/defects.ts` : les défauts introduits, échec constaté d'un côté, non
  atteint ou non vérifié de l'autre.
- `report/load.ts`, `report/model.ts` : lecture des `evidence.json`.
- `report/wording.ts` : texte simple de chaque `evidence.json`, et gammes.
- `report/quota.ts` : compte des réponses 503, à part des refus.
- `report/technical.ts` : comptes de l'oracle en mots, défauts en deux colonnes.
- `report/guide.ts` : même décompte des pièges non vérifiés que la page.
- `tests/report/as-is-page.test.ts` : tout ce qui précède, sur la campagne.
- `site/public.html` et `site/technical.html` régénérés ; spec 06 complétée.

## Les choix faits et pourquoi

- **Tout se passe dans `report/`.** Le score est gelé : la distinction entre
  échoué et non vérifié se relit dans le profil de chaque run. Aucun état ni
  décompte du score ne change. Écarté : ajouter un champ au profil d'outil.
- **Le texte simple d'une cause est lié au constat dont il vient.** Si
  `evidence.json` change, le rapport refuse de se générer. Écarté : afficher le
  constat brut, trop technique, ou un texte libre qui pourrait s'en éloigner.
- **La gamme affichée est le prix public**, la règle de l'ADR 0012. Écarté :
  « petit » ou « grand » modèle, qui serait un jugement sans source.
- **Le modèle est dans le titre de chaque partie et l'en-tête de chaque
  tableau**, pas répété dans chaque cellule, qui deviendrait illisible.
- **Le run sans mesure de vitesse est nommé, avec sa règle** (il compte comme
  la pire valeur). Écarté : une médiane sur quatre runs, qui changerait le score.
- **Les 503 sont comptées et affichées hors des refus.** L'attente n'est pas
  recalculée : sa définition a été validée avant la campagne.

## Difficultés rencontrées

- **Une phrase ajoutée par ce ticket était fausse.** Elle disait que le non
  vérifié « compte comme moins bien ». Les revues normes et spec l'ont trouvée :
  quand l'original échoue aussi, le score dit « comme l'original ». La phrase a
  été remplacée, et chaque partie nomme ses runs non vérifiés.
- **Un « mieux que l'original » sans rien derrière.** Pour le run 01
  d'Antigravity, la porte du secret est réussie alors que ses 38 échanges sont
  des 404. Trouvé par la revue spec. La page dit maintenant que rien ne
  permettait de vérifier.
- **Des pièges dits ratés ou perdus sans constat.** La page disait que les
  droits « restent vérifiés seulement à l'écran » pour deux runs où la porte
  n'avait pas conclu, et « perdu » pour des pièges dont aucun scénario n'avait
  été atteint. Trouvé par la revue spec. Le score ne marque ce cas que pour les
  pièges à corriger ; le rapport le déduit maintenant pour les autres.
- **Un « 0 » nu restait sur la page technique.** Trouvé par la revue normes,
  remplacé par la phrase de la page publique.
- **Un modèle sans gamme connue perdait sa gamme en silence.** Trouvé par la
  revue normes. La page AS-IS refuse désormais de se générer.
- **Une limite publiée lisait mal les conditions de Google.** La page disait,
  d'après l'ADR 0012, que les règles sur les données de l'offre gratuite « se
  contredisent ». Trouvé par la revue de Karim de la PR : le texte donne une
  règle générale et une exception pour l'EEE, la Suisse et le Royaume-Uni. La
  page dit l'exception, sa source et sa date ; l'ADR porte une correction datée.
- **Un secret « mieux que l'original » jamais vérifié, encore une fois.** Pour le
  run 04 d'Antigravity, l'accusé de remise a échoué au lieu de ne pas être
  atteint : la première correction ne couvrait que le second cas, et son test
  figeait l'erreur. Trouvé par la relecture de la PR. Le rapport suit maintenant
  la marque `notEvaluable` du score, et un test compare les deux pour chaque
  piège à corriger.
- **Du vert là où il ne fallait pas.** Le chapeau des failles ignorait les points
  non vérifiés, et la sécurité du run 05 était verte malgré trois failles, parce
  que ses avis de dépendances baissent. Trouvé par la relecture. Le vert demande
  maintenant qu'aucune faille ne reste constatée, non exclue ou non vérifiée.
- **La vitesse était colorée sans seuil d'écart fixé.** Trouvé par la relecture ;
  couleur neutre, et la phrase « aucun seuil d'écart fixé » à côté.
- **Zéro scénario joué donnait « les 0 scénarios ont réussi ».** Trouvé par la
  relecture ; la phrase dit « aucun scénario n'a été joué ».
- **Un journal de passerelle non lu comptait 0 réponse 503.** Trouvé par la
  relecture ; il s'écrit « non lu », avec son run.
- **Des réponses 503 sans 429 disparaissaient.** Trouvé par la relecture ;
  elles s'affichent même sans refus pour quota.
- **Une médiane pouvait s'afficher « +∞ ».** Trouvé par la relecture ; elle
  s'écrit « non mesurée ». La revue de ce correctif a vu qu'un verdict restait
  à côté : il n'y en a plus.
- **Les conditions d'Anthropic étaient évoquées sans texte ni date.** Trouvé par
  la relecture ; citation, lien et dates, comme pour Google.
- **Des limites manquaient** : petite application, peu de runs, un seul
  navigateur, accusé non servi, types non vérifiés, effet de la passerelle.
  Trouvé par la relecture ; les runs cités viennent des mesures.
- **Cinq phrases du correctif étaient fausses ou trop étroites**, trouvées par
  la revue spec : le quota « en requêtes » (47 refus sur 48 portent sur les
  jetons), les durées « mesurées autrement », tous les chiffres « issus des
  mesures », « trois » informations manquantes au run 02, et un modèle substitué
  sans l'effort ni le modèle annexe. Chacune corrigée d'après les journaux, le
  relevé ou le glossaire.
- **La cause des types non vérifiés était écrite en dur**, trouvé par la revue
  normes : elle vient maintenant du constat de chaque mesure.
- **Deux tests d'`evidence.json` passaient sans le correctif**, trouvé par la
  revue normes : ils vérifient le message exact.
- **`evidence.json` se lisait à travers un lien symbolique**, et un JSON non
  objet donnait une erreur brute. Trouvé par la relecture ; refus par
  `ScoreError`.
- **L'ordre des outils venait de `report.json`** et pouvait se lire comme un
  classement. Trouvé par la relecture ; ordre alphabétique, écrit sur la page.
- **Un piège non vérifié dit « comme l'original »**, pour les tableaux de mise
  en page du run 01 d'Antigravity, où aucun écran n'a été atteint. Trouvé par la
  dernière relecture ; le premier correctif ne couvrait que le cas du secret. Il
  est « non vérifié » pour tous les pièges à corriger, et une recherche vide ne
  donne plus « mieux ».
- **Un outil sans aucun run complet avait « aucune » faille et aucun défaut, en
  vert.** Trouvé par la dernière relecture ; la page écrit « aucun run complet ».
  La table des composants accusait, elle, l'audit de l'original : corrigé aussi.
- **Un résultat réussi héritait du doute de son voisin.** Quand seul l'accès par
  adresse n'était pas évaluable, la requête rejouée, réussie, était dite non
  vérifiable, et « non comptée » alors qu'elle l'était. Trouvé par la dernière
  relecture ; le doute suit maintenant la cause citée par le score. Un test le
  masquait : il vidait les failles d'un run en gardant ses portes non évaluables,
  un état que le score ne produit pas.
- **Un outil sans nom lisible passait en tête du tri**, à cause d'une espace.
  Trouvé par la dernière relecture.
- **Un titre « refus pour quota » et une attente de 0 s sans aucun refus**, et
  « aucun scénario n'a réussi » quand aucun n'a été joué. Trouvé par la dernière
  relecture.

## Leçons

- **Une porte réussie ne prouve rien si elle n'a rien vu.** Le run 01 le montre :
  il faut lire ce qu'elle a examiné avant de publier « mieux ».
- **Séparer échoué et non vérifié partout, pas dans une seule liste.** La
  décision portait sur les défauts introduits ; le même mélange était dans
  quatre autres endroits de la page.
- **Relire chaque phrase générale contre le cas le plus dégradé** : la phrase
  fausse était juste pour la plupart des runs, pas pour le run 01.
- **Une phrase tirée de conditions d'utilisation cite leur texte, leur lien et
  leur date de lecture** : la « contradiction » s'était transmise d'un ADR à la
  page sans que personne ne relise la source.
- **Quand le score marque déjà un cas, le rapport le lit, il ne le redéduit
  pas** : la règle refaite dans `report/` avait oublié l'accusé en échec.
- **Une couleur est une conclusion** : le vert de la sécurité et celui de la
  vitesse disaient plus que les mesures.
- **Une phrase de lexique est une affirmation** : celle du quota paraissait
  évidente, et les journaux disaient autre chose.
- **Corriger la règle, pas le cas signalé** : le secret corrigé, le même défaut
  restait sur les tableaux et les rôles.
- **Un cas fabriqué part d'une vraie mesure et repasse par le score** : modifié
  à la main après le score, le modèle de test décrivait un état impossible.
- **Essayer chaque phrase avec zéro, rien et non lu** : trois phrases fausses
  n'apparaissaient pas sur les données de cette campagne.

## Vérifier soi-même

```sh
npx vitest run tests/report
```

Observé au commit `2a954a4`, arbre propre : `Tests  336 passed (336)`.

```sh
npm test -- --project pure
```

Observé au commit `2a954a4`, arbre propre : `Tests  2971 passed (2971)`. Les
tests qui demandent la pile n'ont pas été lancés ici.

## Pour aller plus loin

- #242 : la lecture non technique, par une vraie personne.
- Limite connue : la porte du secret réussit sans échange utile. La corriger
  toucherait `gates/`, gelé jusqu'à la fin de la campagne.
- Limite connue : `npm run site:scan` demande `MIGRABENCH_CAMPAIGN_ACCOUNT` ;
  sans elle, il se dit non évaluable. À lancer avant #243.
