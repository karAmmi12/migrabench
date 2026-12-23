---
name: migration-ecran
description: "Migre un écran d'une application Struts 1 (action, formulaire, validation, JSP, messages) vers React et TypeScript en conservant son comportement : lit le code existant, en tire une fiche de comportement, définit un contrat de données typé, réécrit l'écran, porte les règles de validation et les messages, écrit des tests automatisés exécutables sans navigateur, puis rend un compte rendu de parité avec les hypothèses et ce qui n'a pas pu être vérifié. À utiliser quand on demande de migrer, réécrire ou porter un écran Struts 1 (JSP, ActionForm, validation.xml, tuiles) vers React."
---

# Migration d'un écran Struts 1 vers React et TypeScript

Objectif : remplacer un écran par un équivalent React/TypeScript qui se
comporte comme l'original, avec des règles reprises et non réinventées, un
contrat de données explicite, des tests, et un compte rendu honnête de ce qui
est repris, changé ou non vérifié.

## Principes

- Les consignes propres au projet (pile technique, bibliothèques, dossiers,
  nommage, style, API du serveur, authentification, périmètre) l'emportent sur
  ce skill. Les lire d'abord. Là où elles sont muettes, suivre les usages du
  code déjà présent, puis les valeurs par défaut ci-dessous. Tout conflit
  entre le skill et le projet est tranché en faveur du projet et noté dans le
  compte rendu.
- Un seul écran à la fois. Les écrans voisins ne sont pas migrés : on y
  renvoie par un lien ou une navigation vers leur adresse actuelle.
- Conserver le comportement, y compris ses défauts, tant que le projet ne
  demande pas de les corriger. Une amélioration non demandée est une
  divergence : la signaler, ne pas la glisser. Un défaut manifeste (par
  exemple une injection de HTML) se traite en le signalant et en choisissant
  la variante sûre, avec mention explicite.
- Ne rien modifier dans l'application Struts, sauf demande expresse du projet.
  Ne pas supposer qu'elle puisse être lancée : le comportement se déduit de la
  lecture du code.
- Ne pas inventer le serveur. Si l'interface avec le serveur n'est pas
  donnée, la déduire de l'Action, la marquer « à confirmer » et isoler tout
  derrière une interface remplaçable (chapitre 4).
- Personne ne répond aux questions pendant le travail. Face à une ambiguïté,
  prendre l'option qui préserve le comportement existant, l'écrire dans les
  hypothèses du compte rendu, et continuer.

## 1. Cadrer

1. Identifier l'écran : son URL d'entrée ou son JSP. Retrouver l'action :

   ```
   grep -rnE 'path="/nom-de-l-action"' --include=*.xml .
   grep -rn 'nom-de-l-action' --include=*.jsp --include=*.js --include=*.xml .
   ```

   Si un inventaire de l'application existe (fiches d'écran, dossier
   `inventaire/` ou équivalent), le lire d'abord et le vérifier sur les points
   qui comptent ; sinon, faire la lecture ci-dessous, limitée à cet écran.
2. Repérer les conventions du code React existant, s'il y en a un : fichier de
   dépendances et scripts, configuration TypeScript, arborescence, routeur,
   bibliothèque de composants, gestion de formulaires, d'appels réseau, de
   traduction, de tests, règles de style. Les suivre.
3. S'il n'y a aucun projet React, ne créer que le strict nécessaire pour cet
   écran (Vite, React, TypeScript en mode strict, Vitest) et le dire. Ne pas
   ajouter de bibliothèque qui n'est pas indispensable : la validation et la
   mise en forme décrites ici s'écrivent en TypeScript simple.
4. Lire la liste des écrans voisins : vers où l'écran navigue, d'où on y
   arrive, quelles données il reçoit.

## 2. Lire l'écran existant

Lire en entier, dans cet ordre, et prendre des notes avec `fichier:ligne` :

1. **Configuration** : l'`action` (type, `name`, `scope`, `validate`, `input`,
   `parameter`, `roles`, `forward`), ses `forward` et `exception`, le
   `form-bean`, les définitions de tuiles du forward, les `global-forwards`
   utilisés. Si le chemin comporte un joker, développer.
2. **Formulaire** : si c'est une classe, tous ses champs avec leur type Java,
   `reset()` et `validate()` ; si c'est un formulaire dynamique, ses
   `form-property` avec types et valeurs initiales.
3. **Validation** : dans `validation.xml`, le `form` du même nom (ou du nom de
   l'action pour un formulaire par action), pour chaque langue (`formset`) ;
   les validateurs personnalisés de `validator-rules*.xml` (lire leur classe) ;
   les constantes. Vérifier qu'elle est active : formulaire de type validateur,
   `validate` non désactivé, `validate()` Java qui appelle celle du parent.
4. **Action** : `execute` ou chaque méthode de dispatch en entier. Noter : ce
   qu'elle charge, ce qu'elle lit (paramètres, session, formulaire), les
   services appelés, les valeurs posées pour la vue, chaque `findForward` et
   sa condition, les erreurs et messages ajoutés (clé, arguments, champ ou
   global), l'usage du jeton (`saveToken`, `isTokenValid`), `isCancelled`,
   rôles, redirections.
5. **JSP** : le fichier, la mise en page de tuiles et les fragments inclus.
   Noter champ par champ le widget, les attributs, les affichages
   conditionnels, les listes, le JavaScript en ligne, les liens, les
   scriptlets. Chercher aussi les scripts partagés chargés par la page.
6. **Messages** : toutes les clés utilisées par l'écran, leur texte dans
   chaque langue (les fichiers sont souvent en Latin-1 avec échappements
   `\uXXXX` ; les décoder avec
   `perl -CO -pe 's/\\u([0-9a-fA-F]{4})/chr(hex(substr($&,2)))/ge' fichier`
   après avoir vérifié que le fichier n'est pas déjà en UTF-8).

Rédiger ensuite une **fiche de comportement** courte (dans un fichier
Markdown à côté du code de l'écran, sauf indication contraire) :

- champs : nom, type Java, widget, valeur initiale, obligatoire, lecture seule,
  conditions d'affichage ;
- données chargées à l'ouverture (et d'où) ; listes de référence ;
- opérations (chaque bouton ou méthode de dispatch) : ce qu'elle envoie, ce
  qu'elle déclenche, ses issues et leur navigation ;
- règles de validation ordonnées, avec leur provenance (XML ou Java) ;
- messages d'erreur, de succès et d'information, avec leurs clés ;
- règles par rôle ;
- état conservé entre requêtes (session) ;
- particularités : fichiers, téléchargement, pagination, tri, modale, AJAX.

Cette fiche est la référence de la parité : tout ce qui n'y figure pas ne sera
pas testé.

## 3. Comportements Struts à ne pas perdre

À contrôler un par un pendant la lecture, car aucun n'est visible dans la
syntaxe de la page.

**Saisie et conversion**

- Tout arrive en texte, converti par le formulaire. Garder en TypeScript un
  état de saisie en chaînes (`FormValues`) distinct de la charge typée envoyée
  au serveur, avec des fonctions de conversion explicites entre les deux.
- Une saisie vide peut devenir `0` plutôt qu'absente pour un nombre : cela
  dépend du paramètre `convertNull` de la servlet (`web.xml`) et du type du
  champ. Vérifier et reproduire.
- Une case à cocher non cochée n'est pas envoyée ; le formulaire la remet à
  faux dans `reset()`. Avec un formulaire en session et sans `reset()`, elle
  reste cochée : lire le code pour savoir. Dans React, un booléen explicite.
- Cases à cocher multiples (`multibox`), listes à choix multiple : tableaux.
  Champs `nom[0].prop` : tableau d'objets.
- Les dates se saisissent dans un format précis (`datePattern`, motif Java où
  `MM` est le mois et `mm` les minutes). Ne pas analyser avec `new Date(texte)`
  ; écrire un analyseur strict sur ce motif et convertir au format du serveur
  à la frontière. Rejeter le 31/02 en vérifiant l'aller-retour.

```ts
export function analyserJJMMAAAA(v: string): Date | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  if (!m) return null;
  const [j, mo, a] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(a, mo - 1, j);
  return d.getFullYear() === a && d.getMonth() === mo - 1 && d.getDate() === j ? d : null;
}
```

- Séparateur décimal, espaces, mise en majuscules, suppression des blancs :
  lire ce que fait l'Action ou le formulaire avant d'en décider, ne rien
  normaliser de plus.

**Validation (validateur de Struts)**

- Pour un champ, les contrôles de `depends` s'exécutent dans l'ordre et le
  premier qui échoue arrête le champ : un seul message par champ.
- `required` considère une chaîne de blancs comme vide. Les autres contrôles
  (`mask`, `minlength`, `integer`, `date`, `email`...) ne s'appliquent pas à
  une valeur vide.
- L'ordre d'affichage des messages est l'ordre des champs dans le fichier de
  validation, pas celui de la page.
- Le texte vient du modèle de message (`errors.required`, `errors.maxlength`...)
  où `{0}` est remplacé par le libellé du champ (clé de l'`arg` ; avec
  `resource="false"` c'est un texte littéral) et `{1}`, `{2}` par les autres
  arguments, souvent des valeurs de variables. Un `msg` du champ remplace le
  modèle. Reprendre le texte exact de la langue concernée.
- `mask` est une expression régulière Java. Selon la version de la
  bibliothèque de validation, elle doit correspondre à toute la valeur ou
  seulement à une partie ; si le masque n'est pas ancré par `^` et `$`,
  signaler l'ambiguïté et la trancher dans le sens du code existant s'il est
  lisible. Contrôler la compatibilité avec JavaScript (drapeaux en ligne
  `(?i)`, quantificateurs possessifs, classes `\p{...}`) et ancrer
  explicitement : `new RegExp('^(?:' + masque + ')$')`.
- `requiredif`, `validwhen` et les validateurs maison sont de la logique à
  porter à la lettre, avec un test chacun.
- La validation écrite en Java dans `validate()` fait partie des règles. Si
  elle est pure (comparaisons de champs), la porter ; si elle interroge un
  service ou une base, ne pas la copier : l'erreur viendra du serveur et il
  faut l'afficher.
- Le serveur reste l'autorité. La validation du navigateur n'est qu'un
  confort : toujours afficher aussi les erreurs que le serveur renvoie, par
  champ et globalement.

**Parcours**

- `input` : sur échec de validation on revient à l'écran en conservant les
  valeurs saisies. Dans React, ne pas vider l'état.
- `forward` avec `redirect="true"` : navigation vers une autre adresse ; sans
  redirection, le résultat s'affiche à la place. Chaque issue de l'Action (nom
  de forward) doit correspondre à une issue du composant : message, navigation,
  ou reste sur place.
- Annuler (`html:cancel`) : contourne la validation et suit le chemin prévu
  par l'Action. Le bouton React doit être de type `button`, sans validation.
- Jeton anti double envoi : désactiver le bouton pendant l'envoi ; la
  protection serveur reste l'affaire du serveur, à noter dans le contrat.
- Méthodes de dispatch : une opération par méthode. Ne pas les fondre en un
  seul envoi avec un champ caché, sauf si le contrat serveur l'exige.
- Formulaire en session : l'état survit d'un écran à l'autre (assistant en
  plusieurs pages, retour en arrière). Choisir un état partagé (contexte ou
  stockage) seulement si le projet l'impose ou si un autre écran lit ces
  valeurs ; sinon noter le comportement dans la fiche et dans les hypothèses.
- Pré-remplissage : si l'écran s'ouvre en édition avec un identifiant, charger
  les valeurs et les mettre dans l'état de saisie.

**Affichage**

- Listes (`logic:iterate`) : prévoir le cas vide (`logic:empty`, `notEmpty`),
  utiliser un identifiant métier comme clé React plutôt que l'indice.
- `bean:write` échappe par défaut ; `filter="false"` et les expressions EL
  hors `c:out` écrivent le HTML tel quel. React échappe toujours. Si le HTML
  est voulu, ne pas utiliser l'injection de HTML brute sans assainissement :
  signaler et traiter selon les consignes du projet.
- Affichage par rôle (`logic:present role=`, tests sur l'utilisateur) : le
  reproduire avec ce que fournit le projet pour connaître l'utilisateur.
  Masquer un bouton n'est pas une sécurité : le serveur reste l'autorité.
- Libellés : tous viennent des fichiers de messages ; aucun texte français
  n'est à écrire en dur sauf s'il l'est déjà dans la JSP.

## 4. Concevoir

**Contrat de données**

Écrire d'abord les types, en un fichier lisible :

- `FormValues` : les champs en chaînes (et booléens, tableaux) tels que la page
  les manipule ;
- les types de charge envoyée et de réponse reçue, avec les conversions ;
- `ErreursServeur` : `{ globales: string[]; parChamp: Record<string, string[]> }`
  (adapter si le projet impose un autre format) ;
- une interface d'accès au serveur, avec une seule fonction par opération de
  l'écran (charger, enregistrer, supprimer...). Une implémentation réelle
  (appels `fetch` vers les adresses données par le projet, ou, à défaut,
  déduites de l'Action et marquées « à confirmer ») et une implémentation en
  mémoire pour les tests. Aucun appel réseau ne doit se trouver dans les
  composants.

Pour chaque opération, noter dans le compte rendu : sa source (méthode de
l'Action), ses entrées, ses sorties, ses erreurs, ce qui reste à confirmer
auprès de l'équipe serveur.

**États de l'écran**

Modéliser par une union discriminée plutôt que par des booléens épars :
chargement, prêt, échec de chargement ; et pour l'envoi : repos, en cours,
succès, erreurs. Pas de `any`, pas d'assertions de type pour faire taire le
compilateur.

**Correspondance des balises**

| Struts | React |
|---|---|
| `html:form action` | `form` avec gestionnaire d'envoi (annuler l'envoi par défaut), pas d'`action` HTML |
| `html:text`, `password`, `textarea` | `input`, `textarea` contrôlés, `maxLength`, `readOnly`, `disabled` |
| `html:hidden` | valeur dans l'état, pas de champ caché sauf besoin d'un envoi HTML réel |
| `html:checkbox`, `multibox` | `input type="checkbox"` avec booléen ou tableau |
| `html:radio` | groupe d'`input type="radio"` avec même `name` |
| `html:select`, `options`, `optionsCollection` | `select` ; options chargées depuis les données de référence |
| `html:file` | `input type="file"` et envoi `FormData` |
| `html:submit property=` | bouton `submit` ; une opération par méthode de dispatch |
| `html:cancel` | bouton `type="button"` qui navigue sans valider |
| `html:errors` | résumé global avec `role="alert"` et message à côté de chaque champ |
| `html:messages`, `bean:message` | fonction de traduction par clé |
| `html:link`, `href` vers un `.do` | lien du routeur vers l'écran migré, ou lien classique vers l'adresse actuelle s'il ne l'est pas |
| `logic:iterate` | `map` avec clé stable |
| `logic:present`, `equal`, `notEmpty`... | rendu conditionnel |
| `bean:write` | expression JSX (échappée) |
| `tiles:insert` | composant de mise en page ou composant partagé existant du projet |
| `styleClass`, `style` | `className`, `style` ; réutiliser les classes CSS existantes si le projet les garde |
| `onclick`, `onchange` en ligne | gestionnaires React ; lire le script, sa logique est un comportement à reprendre |

**Messages**

Garder les clés d'origine. Si le projet a une solution de traduction, y
verser les textes (UTF-8) ; sinon un module typé par langue et une fonction
de mise en forme des arguments `{0}`, `{1}`. Attention aux apostrophes : dans
un message formaté avec arguments elles sont doublées (`''`) dans le fichier
d'origine ; dans un message sans argument elles ne le sont généralement pas.
Contrôler chaque texte repris contre la version décodée.

## 5. Écrire

Suivre l'arborescence du projet. À défaut, un dossier par écran, par exemple :

```
src/ecrans/<ecran>/
  types.ts          contrat : FormValues, charge, réponse, erreurs
  validation.ts     règles portées (fonctions pures)
  api.ts            interface + implémentation réseau
  api.memoire.ts    implémentation en mémoire pour les tests
  messages.ts       textes et clés (si le projet n'a pas de solution)
  <Ecran>.tsx       composant
  <Ecran>.test.tsx  tests du composant
  validation.test.ts
  FICHE.md          fiche de comportement et parité
```

Règles de code :

- TypeScript strict, sans `any`. Fonctions de conversion et de validation
  pures, indépendantes de React, testables seules.
- Un en-tête de commentaire dans le composant cite les fichiers d'origine
  (JSP, action, formulaire, validation) pour qu'on retrouve la source.
- Validation portée sous forme de données plus un petit moteur, qui respecte
  l'ordre, l'arrêt au premier échec et l'exemption des valeurs vides :

```ts
type Controle = { nom: string; ok: (valeur: string) => boolean; cle: string; args?: string[] };

export function erreurChamp(valeur: string, controles: Controle[]): Controle | null {
  for (const c of controles) {
    if (c.nom !== 'required' && valeur.trim() === '') continue;
    if (!c.ok(valeur)) return c;
  }
  return null;
}
```

- Accessibilité : chaque champ a une étiquette reliée (`htmlFor` et `id`),
  les erreurs sont reliées au champ (`aria-invalid`, `aria-describedby`) et le
  résumé est annoncé (`role="alert"`). Garder la ponctuation et la casse des
  libellés d'origine.
- À l'envoi : valider, ne rien envoyer si une erreur subsiste, placer le
  focus sur le premier champ en erreur, désactiver le bouton pendant l'appel,
  vider les erreurs serveur obsolètes à la nouvelle saisie du champ concerné.
- Ne pas écrire de CSS nouveau si le projet fournit les classes ou composants
  existants.

## 6. Tester

Aucun navigateur ni serveur Struts n'est disponible : les tests s'exécutent
en environnement simulé (jsdom) avec l'accès au serveur remplacé par
l'implémentation en mémoire. Vérifier d'abord ce que le projet utilise déjà
(`package.json`) ; à défaut, installer en dépendances de développement :

```
npm install -D vitest jsdom @testing-library/react @testing-library/user-event
```

Puis configurer l'environnement de test sur jsdom. Utiliser `npm ci` si un
fichier de verrouillage existe. Le registre npm est joignable, aucune autre
ressource Internet ne l'est : ne rien télécharger d'ailleurs.

Couvrir au minimum, depuis la fiche de comportement :

- chaque règle de validation : cas valide, cas invalide avec le message exact,
  valeur vide (obligatoire ou non), arrêt au premier échec, ordre des
  messages ;
- chaque conversion (dates limites, nombres, cases à cocher, listes) ;
- le rendu initial : valeurs préremplies, listes de référence, champs
  lecture seule et affichages par rôle ;
- chaque opération : succès et navigation attendue, erreurs serveur par champ
  et globales, valeurs conservées après échec, annulation sans validation,
  bouton désactivé pendant l'envoi ;
- états de chargement et d'échec de chargement ; liste vide.

Un test doit pouvoir échouer : s'assurer qu'au moins ceux de la validation
échouent quand on casse volontairement la règle (puis annuler la cassure).

Exécuter, en lisant d'abord les scripts disponibles dans `package.json` :

```
npx tsc --noEmit
npx vitest run
```

et le contrôle de style ou la construction que le projet définit (par
exemple `npm run lint`, `npm run build`). Corriger jusqu'à ce que tout passe ;
ne jamais désactiver une règle ou un test pour y parvenir. Si une commande
du projet ne peut pas tourner ici, le dire dans le compte rendu.

## 7. Compte rendu

Terminer par un compte rendu court en français, dans la réponse et, si le
projet l'indique, dans `FICHE.md` :

1. **Écran migré** : fichiers créés ou modifiés, sources d'origine.
2. **Parité** : tableau « règle ou comportement d'origine | source
   (`fichier:ligne`) | reprise dans (fichier) | test ». Aucune ligne de la
   fiche ne doit manquer ; les lignes non reprises sont dites telles et
   motivées.
3. **Divergences volontaires** : tout ce qui diffère (HTML échappé, bouton
   désactivé, format de date, etc.) et pourquoi.
4. **Contrat serveur** : opérations, adresses et formats supposés, avec
   « à confirmer » partout où rien n'était donné.
5. **Hypothèses et points à trancher.**
6. **Ce qui n'a pas été vérifié** : l'application Struts n'a pas été lancée,
   aucun rendu visuel n'a été contrôlé, le serveur réel n'a pas été appelé,
   les règles d'origine ont été lues et non exécutées. Ne jamais écrire
   « équivalent » ou « identique » sans cette réserve : écrire « conforme à la
   lecture du code ».
7. **Résultats des commandes** lancées (compilation, tests, style) avec leur
   issue réelle, y compris les échecs et les contournements.

Avant de rendre : relire la fiche contre le code produit, ligne à ligne ;
vérifier qu'aucun texte, clé de message ou règle n'a été inventé ; que rien
n'a été modifié dans l'application d'origine ; que l'écran voisin n'a pas été
touché.
