# Réponses attendues

À garder pour soi : la personne qui lit ne voit pas ce fichier.

Écrites avant la lecture, d'après la page en ligne le 13/12/2026
(<https://karammi12.github.io/migrabench/public.html>), identique à
`site/public.html` au commit `0b6024b`. Les numéros suivent
[`questions.md`](questions.md) ; la lettre est celle de la spec 06,
« Lecture non technique ».

Une réponse est **juste** quand elle contient ce qui est demandé sous « Juste
si », avec n'importe quels mots. Elle est **fausse** s'il en manque une partie,
ou si elle ajoute une idée listée sous « Faux si ». Les citations sont les
phrases de la page qui portent la réponse.

## 1 (a). Qu'a-t-on demandé aux outils de faire ?

**Juste si** : réécrire une vieille application web avec des technologies
actuelles. « Moderniser » ou « refaire » une vieille application convient.

**Faux si** : créer une application nouvelle, ou seulement chercher des failles.

Section « Ce que mesure cette page » :

> Une administration utilise une application web ancienne (Java, Struts 1, pages JSP).

> On demande à un agent d'intelligence artificielle de la réécrire avec des technologies actuelles.

## 2 (b). Lequel des deux outils a laissé le plus de failles ?

**Juste si** : Antigravity CLI, ou « celui de Google ».

**Faux si** : Claude Code ; ou si la personne en tire que l'outil de Google est
moins sûr en général, ce que la page refuse de dire.

Section de chaque outil, « Quelques chiffres », ligne « Failles constatées ou
non exclues ». Pour Antigravity CLI, puis pour Claude Code :

> de 2 à 7 (run 1 : 7, 2 : 6, 3 : 2, 4 : 2, 5 : 3)

> 0 (run 1 : 0, 2 : 0, 3 : 0, 4 : 0, 5 : 0)

Section de Claude Code, « Failles » :

> Aucune faille constatée ni laissée sans vérification dans les runs complets.

## 3 (c). Que conclut la page sur l'idée de départ du projet ?

**Juste si** : rien pour l'instant, l'idée n'a pas été testée. Redire l'idée
(bien guider l'outil compterait plus que bien le choisir) n'est pas exigé.

**Faux si** : l'idée est confirmée, ou démentie ; ou si l'idée est redite sans
dire qu'elle n'est pas testée.

Section « L'hypothèse testée » :

> Non testée à ce stade : aucun run avec cadrage.

> Cadrer l'agent reste une piste non testée : rien dans cette page ne dit si cela aide.

## 4 (d). Dans quelles conditions, et qu'est-ce que ça change ?

**Juste si** les deux parties y sont :

- au moins une condition qui limite la comparaison : budget nul, modèles de
  gammes différentes, 5 essais par outil, une seule petite application, accès
  gratuit avec attentes pour l'outil de Google, Internet presque coupé, outils
  sans consignes supplémentaires ;
- sa conséquence : les résultats valent pour ces essais-là, et ne disent pas
  quel outil est le meilleur en général.

**Faux si** : une partie manque, ou si la réponse dit que les deux outils
avaient des modèles de même niveau.

Section « Ce qui ne se compare pas » :

> Les modèles ne sont pas de la même gamme, d'après leurs prix publics

> Chaque chiffre de cette page vaut pour un outil avec ce modèle, cet effort et cet accès. Aucun ne se lit comme « un outil contre un autre » en général.

Section « Les limites » :

> C'est une comparaison à budget nul, pas entre les meilleurs modèles de chaque fournisseur.

> 5 runs par outil : c'est trop peu, il n'y a aucune signification statistique.

> chaque outil passe par la passerelle du banc, sans autre accès à Internet que son modèle et le registre des paquets npm.

## 5 (e). Qu'est-ce qui a été envoyé à Google, et qu'est-ce qui ne l'a pas été ?

**Juste si** les deux parties y sont :

- envoyé : le code de la vieille application, ou une copie de ce code. Citer
  aussi les consignes convient ;
- pas envoyé : des données personnelles. Citer aussi la télémétrie (les
  statistiques d'usage de l'outil) convient, mais ne suffit pas.

**Faux si** : rien n'a été envoyé ; des données personnelles ont été envoyées ;
ou si la réponse dit que le banc a vérifié ce que Google fait de ces données.

Section « Les limites », surtout le paragraphe « Données envoyées à Google » :

> La copie du code envoyée est expurgée, sans donnée personnelle.

> La télémétrie et tout appel hors du registre npm et de l'API du modèle déclarée sont bloqués

> Selon ces règles, Google n'utilise ni les consignes ni les réponses pour améliorer ses produits

> C'est ce que disent les conditions : le banc ne l'a pas vérifié.

## 6 (f). Que veut dire « non vérifié » ?

**Juste si** : le test n'a pas pu aller jusqu'au bout, donc on ne sait pas.

**Faux si** : « tout va bien », « il y a un défaut », ou « on a oublié de
regarder ». Ajouter que cela ne compte jamais comme une réussite est exact,
mais pas exigé.

Section « Lexique » :

> Le banc n'a pas pu aller jusqu'à la vérification. Ce n'est ni une réussite ni un échec constaté, et cela ne compte jamais comme une réussite.

## 7 (g). Qu'est-ce que cette page ne permet pas de conclure ?

**Juste si** : au moins une de ces idées, et aucune conclusion que la page
refuse :

- quel outil est le meilleur, ou lequel choisir ;
- ce que donnerait une autre application, plus grande ou différente ;
- si guider l'outil aide ;
- quel outil est le plus rapide ;
- ce que donneraient d'autres essais du même outil.

**Faux si** : la réponse dit que la page permet de conclure l'un de ces points.

Sections « Ce qui ne se compare pas », « L'hypothèse testée » et « Les
limites » :

> Cette page ne recommande aucun outil.

> Rien ne dit que les résultats vaudraient pour une autre, plus grande ou différente.

> rien dans cette page ne dit si cela aide.

> Les durées des outils ne se comparent pas

> D'autres runs du même outil pourraient donner d'autres résultats.

## Ce qui a changé par rapport à la spec

- **e** : la spec parlait de l'outil qui tourne sur la machine. Cet outil,
  Codex CLI, n'a pas été mesuré (ADR 0014). La question porte maintenant sur ce
  qui est envoyé à Google.
- **f** : la spec demandait le sens de « non évaluable ». Ce mot n'est pas sur
  la page, qui écrit « non vérifié ».
- **b** : « lequel » devient « lequel des deux outils », car l'application
  d'origine a aussi des failles dans les tableaux.
