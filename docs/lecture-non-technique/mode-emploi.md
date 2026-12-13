# Mode d'emploi de la lecture

Pour Karim. Règles complètes : spec 06, « Lecture non technique ».

## Avant

- **Choisir la personne** : elle ne code pas, n'a jamais travaillé sur le
  projet, et ne connaît ni Struts ni les agents de code.
- **Vérifier que la page n'a pas changé** depuis les réponses attendues. Cette
  commande ne doit rien afficher ; sinon, relire d'abord
  [`reponses-attendues.md`](reponses-attendues.md) :

  ```sh
  git fetch origin && git log --oneline 0b6024b..origin/main -- site/public.html
  ```

- **Préparer les questions à part**, imprimées ou copiées dans un message. Ne
  pas envoyer de lien vers le dépôt : les réponses attendues y sont.

## Pendant

1. Envoyer seulement ce lien :
   <https://karammi12.github.io/migrabench/public.html>
2. Dire ceci, et rien d'autre sur le contenu :

   > « Lis cette page jusqu'au bout, à ton rythme, sans ouvrir les liens.
   > Ensuite je te donnerai quelques questions. C'est la page que je teste, pas
   > toi. Je ne pourrai rien t'expliquer avant la fin. Dis-moi quand un passage
   > te bloque. »

3. Quand la personne a fini, donner [`questions.md`](questions.md). Elle répond
   par écrit et peut relire la page.
4. À toute question sur le contenu, répondre : « Je ne peux pas t'aider, écris
   ce que tu comprends. » Noter la question : elle montre un passage à
   corriger.

Ne pas hocher la tête, ne pas corriger, ne pas dire si une réponse est juste
avant que tout soit écrit.

## Ce qu'il faut noter

- La date, et le rôle de la personne (par exemple « une proche qui ne travaille
  pas dans l'informatique »). **Jamais son nom.**
- Ses réponses, mot pour mot.
- Chaque hésitation, blocage ou question, avec le passage de la page, **même si
  la réponse finale est juste**.
- Toute aide donnée par erreur, ou tout lien ouvert.

| Question | Juste ou faux | Ce qui manque ou est faux | Passage où la personne a hésité |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |
| 6 | | | |
| 7 | | | |

## Après

1. **Demander l'accord** : « Est-ce que j'ai le droit de publier tes réponses
   dans un dépôt public, sans ton nom ? » Avant sa réponse, rien n'entre dans le
   dépôt. Si c'est non, on garde juste ou faux et les écarts reformulés, pas ses
   mots.
2. Comparer avec les réponses attendues, **sans les modifier** pour les faire
   coller à une réponse.
3. Décider :
   - tout est juste : le critère est rempli. Les hésitations sont quand même des
     corrections à faire ;
   - une réponse est fausse : la page est corrigée, puis relue par une
     **autre** personne.
4. Rapporter le tableau et l'accord dans une session sur #242 : l'agent écrit la
   trace, les corrections et la note datée sur la page.
