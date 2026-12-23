---
name: inventaire-struts
description: "Fait l'inventaire d'une application Struts 1 avant sa migration, en lecture seule : lit struts-config.xml, validation.xml, les JSP, les définitions de tuiles, les fichiers de messages et le code source des Action et ActionForm, puis produit un rapport écrit (écrans, actions, formulaires, validations réellement actives, messages, rôles, état en session, incohérences, code mort, complexité, ordre de migration proposé). À utiliser pour cartographier, chiffrer ou découper la migration d'une application Struts 1, ou pour préparer la migration d'un écran précis, avant d'écrire du code de remplacement."
---

# Inventaire d'une application Struts 1

Objectif : produire un état des lieux fidèle, vérifiable et exploitable de
l'application, sans la modifier et sans l'exécuter. Le rapport doit permettre
à quelqu'un d'autre de choisir l'ordre de migration et de migrer un écran sans
rouvrir toute l'application.

## Principes

- Les consignes propres au projet (périmètre, dossiers, nommage, format du
  rapport, éléments à ignorer) l'emportent sur ce skill. Les lire d'abord. En
  cas de conflit, suivre le projet et le noter dans le rapport.
- Lecture seule sur les sources de l'application. Écrire uniquement dans un
  dossier de sortie dédié (par défaut `inventaire/` à la racine du dépôt, sauf
  indication du projet) et placer les scripts dans un dossier de travail
  séparé, hors des sources analysées.
- Ne pas supposer que l'application peut être compilée ou lancée. Tout se
  fait par lecture du texte : le XML, les JSP et les fichiers `.java` se lisent
  et se parcourent avec les outils du shell, même sans environnement Java.
- Chaque affirmation du rapport cite sa source (`fichier:ligne`). Ce qui est
  déduit et non lu est marqué « hypothèse ».
- Personne ne répond aux questions en cours de route. Face à une ambiguïté,
  retenir l'interprétation la plus prudente, l'écrire dans « Points à
  trancher » et continuer.
- Aucun nom de classe, de chemin ou de convention ne doit être supposé : tout
  vient des fichiers de l'application.

## 1. Cadrer et localiser

1. Déterminer le périmètre : application entière, un module, ou une liste
   d'écrans. À défaut d'indication, toute l'application.
2. Repérer les dossiers de sortie de compilation, de dépendances et de copies
   déployées (ils dupliquent JSP et XML) et les exclure :

   ```
   find . -maxdepth 3 -type d | sort
   ```

3. Lister les fichiers utiles, en adaptant les exclusions à ce qui précède :

   ```
   find . -type f \( -name 'struts-config*.xml' -o -name 'validation*.xml' \
     -o -name 'validator-rules*.xml' -o -name 'tiles-defs*.xml' \
     -o -name 'web.xml' -o -name '*.properties' -o -name '*.jsp' \
     -o -name '*.jspf' -o -name '*.tag' -o -name '*.tld' -o -name '*.java' \) \
     -not -path '*/node_modules/*' -not -path './.git/*' | sort
   ```

4. Dans `web.xml`, lire : la servlet Struts (classe, paramètres `config`,
   `config/<module>` pour chaque module, motif d'URL `*.do` ou autre), les
   filtres, les `security-constraint`, les pages d'erreur, les listeners, les
   `welcome-file`. Chaque paramètre `config` désigne un fichier de
   configuration : il peut y en avoir plusieurs, un par module, et les URL
   d'un module sont préfixées par son nom.
5. Compter ce qui existe (actions, form-beans, JSP, fichiers de messages,
   modules) : ces nombres servent de contrôle à la fin.

## 2. Extraire mécaniquement

Écrire les trois scripts ci-dessous dans le dossier de travail, les lancer en
leur passant les chemins en arguments, et conserver les sorties brutes dans le
dossier de sortie (sous-dossier `brut/`) : elles servent de preuve et
évitent de tout relire. Ces scripts lisent le XML comme du texte ; ils
n'ont besoin d'aucun accès réseau et ne tentent jamais de charger la DTD.
Ils sont volontairement simples : vérifier leur sortie sur un fichier avant de
les lancer sur tout, et corriger à la main ce qu'ils ratent.

### Configuration Struts (une ligne par élément)

```perl
# usage : perl config.pl chemin/struts-config.xml
undef $/;
my $x = <>;
$x =~ s/<!--.*?-->//gs;
my $ctx = '';
while ($x =~ /<(?<f>\/?)(?<t>[\w-]+)(?<a>[^>]*)>/g) {
  my ($f, $t, $a) = ($+{f}, $+{t}, $+{a});
  my $vide = ($a =~ s/\/\s*$//);
  if ($f) {
    $ctx = '' if $t =~ /^(action|form-bean|global-forwards|global-exceptions|plug-in)$/;
    next;
  }
  my %h = $a =~ /([\w:.-]+)\s*=\s*"([^"]*)"/g;
  my $nouveau = $ctx;
  $nouveau = $h{path} if $t eq 'action';
  $nouveau = $h{name} if $t eq 'form-bean';
  $nouveau = 'GLOBAL' if $t =~ /^global-/;
  $nouveau = $h{className} if $t eq 'plug-in';
  $ctx = $nouveau unless $vide;
  next unless $t =~ /^(form-bean|form-property|action|forward|exception|set-property|message-resources|plug-in|controller|data-source)$/;
  print join("\t", $t, $nouveau, join(' ', map { "$_=$h{$_}" } sort keys %h)), "\n";
}
```

Sortie : `type  contexte  attributs`. Le contexte d'un `forward` ou d'une
`exception` est le chemin de son action (ou `GLOBAL`).

### Validations

```perl
# usage : perl validation.pl chemin/validation.xml
undef $/;
my $x = <>;
$x =~ s/<!--.*?-->//gs;
my %const = $x =~ /<constant-name>\s*(.*?)\s*<\/constant-name>\s*<constant-value>\s*(.*?)\s*<\/constant-value>/gs;
for my $c (sort keys %const) { print join("\t", 'constant', '', $c, '', $const{$c}), "\n"; }
while ($x =~ /<formset\b(?<fa>[^>]*)>(?<fb>.*?)<\/formset>/gs) {
  my ($fa, $fb) = ($+{fa}, $+{fb});
  my %fs = $fa =~ /(\w+)\s*=\s*"([^"]*)"/g;
  my $loc = join('_', grep { length } map { $fs{$_} // '' } qw(language country variant));
  $loc = 'defaut' unless length $loc;
  while ($fb =~ /<form\b(?<ga>[^>]*)>(?<gb>.*?)<\/form>/gs) {
    my ($ga, $gb) = ($+{ga}, $+{gb});
    my ($form) = $ga =~ /name\s*=\s*"([^"]*)"/;
    while ($gb =~ /<field\b(?<ha>[^>]*)>(?<hb>.*?)<\/field>/gs) {
      my ($ha, $hb) = ($+{ha}, $+{hb});
      my %fl = $ha =~ /([\w]+)\s*=\s*"([^"]*)"/g;
      my %v = $hb =~ /<var-name>\s*(.*?)\s*<\/var-name>\s*<var-value>\s*(.*?)\s*<\/var-value>/gs;
      my $vars = join(' ', map { "$_=$v{$_}" } sort keys %v);
      my $msgs = join(' ', map { s/\s+/ /gr } $hb =~ /(<msg\b[^>]*>)/g);
      my $args = join(",", map { s/\s+/ /gr } $hb =~ /<arg\b[^>]*?key\s*=\s*"([^"]*)"/g);
      print join("\t", $loc, $form, $fl{property}, $fl{depends} // '', $vars, $msgs, $args), "\n";
    }
  }
}
```

Sortie : `locale  formulaire  champ  depends  variables  msg  clés-arg`, plus
les constantes globales. Les `page`, `indexedListProperty` et les `arg`
nommés sont à relire dans le XML pour les champs concernés.

### JSP

```perl
# usage : perl jsp.pl fichier.jsp [autres.jsp ...]
for my $f (@ARGV) {
  open(my $fh, '<', $f) or next;
  local $/; my $x = <$fh>; close $fh;
  $x =~ s/<%--.*?--%>/ /gs;
  my $nb = () = $x =~ /<%(?!@)/g;
  print join("\t", $f, 0, 'SCRIPTLETS', $nb), "\n" if $nb;
  $x =~ s/<%.*?%>/[JAVA]/gs;
  while ($x =~ /<(?<t>(?:html|nested|bean|logic|tiles|c|fmt|form|display):[\w]+|form|a|script|iframe|input|select|textarea)\b(?<a>[^>]*)>/gs) {
    my ($t, $a) = ($+{t}, $+{a});
    my $l = 1 + (substr($x, 0, $-[0]) =~ tr/\n//);
    $a =~ s/\s+/ /g;
    next if $t =~ /^(c|fmt):/ && $t !~ /^c:(out|if|forEach|choose|when|url|import)$/;
    print join("\t", $f, $l, $t, $a), "\n";
  }
}
```

Sortie : `fichier  ligne  balise  attributs`. Les numéros de ligne sont
corrects, les attributs sont normalisés sur une ligne, et le code Java inséré
dans une balise apparaît comme `[JAVA]`. Pour tous les JSP :

```
find . -name '*.jsp' -not -path '*/node_modules/*' -print0 | xargs -0 perl chemin/jsp.pl > inventaire/brut/jsp.tsv
```

### Messages

Les fichiers de messages sont souvent en Latin-1 avec des échappements
`\uXXXX`. Pour les lire en UTF-8 (vérifier d'abord que le fichier n'est pas
déjà en UTF-8, sinon les accents seraient doublés) :

```
perl -CO -pe 's/\\u([0-9a-fA-F]{4})/chr(hex(substr($&,2)))/ge' ApplicationResources.properties
```

Le fichier à lire est celui que désigne `message-resources` (le nom pointé est
un chemin de classe : les points sont des séparateurs de dossiers), avec ses
variantes de langue `_fr`, `_en`, etc. Il peut y en avoir plusieurs, chacun
avec sa `key`.

### Code Java (lu comme du texte)

Les classes Action et ActionForm contiennent des règles absentes du XML. Les
chercher :

```
grep -rnE 'findForward\(|new ActionForward\(|getInputForward' --include=*.java .
grep -rnE 'extends +\w*(Action|Form)\b' --include=*.java .
grep -rnE 'public .*(validate|reset)\(ActionMapping' --include=*.java .
grep -rnE 'setAttribute\(|getAttribute\(|getParameter\(' --include=*.java .
grep -rnE 'new Action(Message|Error)\(|\.add\(|saveErrors|saveMessages|saveToken|isTokenValid|resetToken|isCancelled' --include=*.java .
grep -rnE 'isUserInRole|getRemoteUser|getUserPrincipal' --include=*.java .
grep -rnE 'FormFile|getOutputStream|getWriter|setContentType|sendRedirect' --include=*.java .
```

Puis lire en entier chaque Action et chaque ActionForm des écrans
concernés. Une Action qui renvoie `null` ou n'appelle pas `findForward` écrit
elle-même la réponse (téléchargement, JSON ou fragment HTML pour AJAX) : c'est
un point d'accès de données, pas un écran.

## 3. Règles de lecture propres à Struts 1

À appliquer en lisant, car elles changent le sens de ce que disent les
fichiers.

**Configuration**

- L'URL d'une action est son `path` suivi du suffixe de la servlet (`/x` devient
  `/x.do`), préfixé par le module le cas échéant.
- Types d'actions : une action avec `forward=` ou `include=` ou de type
  « ForwardAction » ne contient aucune logique (simple aiguillage vers un JSP).
  Avec un type « DispatchAction », « LookupDispatchAction » ou
  « MappingDispatchAction », l'attribut `parameter` donne le nom du paramètre
  de requête (ou la clé) qui désigne la méthode appelée : chaque méthode est une
  opération distincte à inventorier. Avec LookupDispatch, le libellé du bouton
  est converti en méthode via une clé de message : lire la méthode qui fait la
  correspondance.
- Les chemins avec joker (`/*Edit`) et leurs références `{1}` dans `type`,
  `name` ou `forward` définissent plusieurs actions : les développer.
- `scope` du formulaire : `session` signifie que les valeurs survivent d'une
  requête à l'autre (état caché à reproduire) ; `request` est le cas courant.
- `validate` vaut vrai par défaut. `input` désigne l'écran de retour en cas
  d'erreur de validation. `roles` restreint l'accès à l'action.
- Un `forward` peut viser un JSP, une autre action (`.do`), une définition de
  tuiles (nom sans extension, résolu dans `tiles-defs*.xml`) ou, avec
  `redirect="true"`, une redirection côté client (le cycle
  redirection puis affichage évite le double envoi). Résoudre chaque forward
  jusqu'au JSP final.
- Les `exception` et `global-exceptions` redirigent des erreurs techniques ou
  métier : à relever, ce sont des chemins d'erreur de l'application.
- Les `plug-in` (tuiles, validateur) et le `controller` (processeur de requêtes
  personnalisé, taille maximale des envois) peuvent modifier le comportement
  de tous les écrans. Un processeur ou un plug-in maison est un risque majeur :
  lire sa classe.

**Validation, la partie la plus piégeuse**

Une règle de `validation.xml` n'est active que si les quatre conditions
suivantes sont réunies :

1. le formulaire est d'un type du validateur (classes dont le nom contient
   « Validator » : ValidatorForm, ValidatorActionForm, DynaValidatorForm,
   LazyValidatorForm, ou une classe qui en hérite) ;
2. l'action qui l'utilise n'a pas `validate="false"` ;
3. le nom du `<form>` correspond au nom du form-bean, ou au chemin de l'action
   pour un ValidatorActionForm ;
4. la méthode `validate` du formulaire, si elle existe, appelle bien celle du
   parent.

Dresser, pour chaque formulaire, le tableau « validation XML » plus
« validation écrite en Java dans `validate()` » : les deux coexistent souvent.
Noter aussi : les variantes par langue (`formset` avec `language`), l'ordre des
champs (c'est l'ordre d'affichage des erreurs), la liste `depends` (les
contrôles sont enchaînés et le premier qui échoue arrête le champ), les
variables (`mask`, `minlength`, `maxlength`, `min`, `max`, `datePattern`),
les règles conditionnelles (`requiredif`, `validwhen`) et les validateurs
personnalisés déclarés dans `validator-rules*.xml` (lire leur classe : c'est
du code métier). La validation côté navigateur est active si le JSP contient
une balise de génération JavaScript du validateur ou un `onsubmit` qui appelle
une fonction `validate...Form` : la noter, elle double la validation serveur.

**JSP**

- Relever, par balise de formulaire, l'attribut `property` (c'est le champ du
  formulaire ; une notation pointée ou indexée désigne un objet imbriqué ou
  une liste), son type de champ, et les attributs `name`, `disabled`,
  `readonly`, `onchange`, `onclick`.
- Les boutons de soumission avec `property="..."` envoient le nom de la méthode
  ou de l'opération. Un bouton d'annulation correspond à un `isCancelled` côté
  Action.
- Listes déroulantes : repérer leur source (attribut `collection`, `name` ou
  `property` de `options`/`optionsCollection`) et où la liste est alimentée
  (Action, session, application) : ce sont des données de référence à exposer.
- Données lues par le JSP : attributs de requête ou de session posés par
  l'Action (`bean:write`, `logic:iterate`, expressions EL (le signe dollar suivi d'accolades)). Faire la
  liste « attribut posé par l'Action, lu par le JSP » : c'est le contrat de
  données de l'écran.
- Ne pas oublier : `bean:write` avec `filter="false"` et les expressions non
  échappées affichent du HTML brut (risque d'injection à signaler) ;
  `logic:present role=` ou `equal` sur l'utilisateur pilotent l'affichage par
  rôle ; les scriptlets (`<% ... %>`) cachent de la logique ; les `include`,
  `jsp:include` et `c:import` assemblent l'écran ; le JavaScript en ligne,
  les appels AJAX vers des `.do`, les fenêtres modales et les `window.open`
  sont des comportements propres à l'écran.
- Les liens vers d'autres écrans passent par `html:link action=` ou `forward=`,
  par un `href` contenant `.do`, par un `html:form action=` ou par un
  `form` HTML ordinaire. Pour trouver tous les appels d'un `.do` :

  ```
  grep -rhoE '[A-Za-z0-9_/.-]+\.do' --include=*.jsp --include=*.js . | sort | uniq -c | sort -rn
  ```

**Messages**

Relever les clés effectivement utilisées par chaque écran (`bean:message key=`,
`titleKey`, `altKey`, `html:errors`, clés des `arg` et `msg` du validateur,
`ActionMessage` des Action). Un message qui prend des arguments (`{0}`) suit la
syntaxe de formatage Java : l'apostrophe s'y double, il faut en tenir compte
à l'extraction. Noter les langues disponibles et les clés absentes d'une
langue.

## 4. Construire le modèle

Distinguer :

- **écran** : un JSP (ou une définition de tuiles) affiché à l'utilisateur,
  avec les actions qui l'alimentent et celles qu'il déclenche ;
- **fragment** : JSP inclus ou mise en page de tuiles, partagé ;
- **point d'accès de données** : action sans vue (téléchargement, AJAX) ;
- **orphelin** : JSP ou action que rien ne référence.

Pour chaque écran, une fiche courte :

```
### <identifiant lisible> (<URL d'entrée>)
- Vue : JSP final, mise en page (tuiles), fragments inclus
- Actions : chemin, classe, méthodes de dispatch, scope, validate, input, rôles
- Formulaire : nom, type, classe ; champs (nom, type Java, widget, obligatoire)
- Validations : XML (champ, règles, variables) et Java (résumé)
- Données en entrée : paramètres, attributs de requête ou de session lus
- Résultats : forwards (nom, cible, redirection ou non), exceptions
- Messages : clés utilisées, langues
- Particularités : upload, téléchargement, pagination, tri, JS, modale, état
  en session, jeton anti double envoi, HTML non échappé, scriptlets (nombre)
- Liens sortants : écrans atteints
- Complexité : faible, moyenne ou élevée, avec la raison
- Sources : fichiers et lignes
```

## 5. Contrôles de cohérence

Ils font souvent apparaître des erreurs que l'application cache depuis des
années. Les mener tous et noter chaque écart :

- action dont le `type` ou le `name` n'existe pas (classe absente des sources,
  form-bean non déclaré) ;
- form-bean utilisé par aucune action, action référencée par aucun JSP ni
  aucun lien (code mort probable ; le dire en « probable », une URL peut être
  appelée de l'extérieur) ;
- `forward` vers un JSP, une définition de tuiles ou une action inexistants ;
- nom de forward utilisé par `findForward` mais non déclaré, ou l'inverse ;
- champ présent dans le JSP mais absent du formulaire, ou l'inverse ;
- règle de validation sur un champ qui n'existe pas, ou formulaire de
  validation sans form-bean correspondant ;
- validations XML déclarées mais inactives (voir les quatre conditions) ;
- clé de message utilisée mais absente du fichier de messages ;
- JSP présent sur disque mais jamais atteint ;
- formulaires partagés par plusieurs actions (modifier l'un touche les autres) ;
- écrans accessibles sans rôle alors que leurs voisins en exigent.

## 6. Complexité et ordre de migration

Donner à chaque écran un niveau, avec les critères visibles. Points de
complexité typiques : nombre de champs et de listes de référence ; validations
écrites en Java ou conditionnelles ; formulaire en session ; objets imbriqués
et listes indexées ; opérations de dispatch multiples ; envoi ou téléchargement
de fichier ; JavaScript en ligne, AJAX, modales ; scriptlets ; HTML non
échappé ; tuiles et fragments partagés ; règles par rôle ; classe Action
volumineuse ou qui appelle beaucoup de services. Ne pas inventer de score
chiffré : un niveau et ses raisons suffisent.

Proposer un ordre : d'abord les éléments transverses nécessaires à tous
(mise en page, messages, authentification, composants de saisie communs),
puis les écrans simples et isolés, enfin les écrans complexes et les plus
couplés. Un écran dépend de ceux qu'il pré-remplit ou vers lesquels il
redirige : ne pas le planifier avant ses dépendances bloquantes.

## 7. Livrable

Un rapport en français `inventaire/inventaire-struts.md` (ou l'emplacement
fixé par le projet), plus les sorties brutes dans `inventaire/brut/`.
Sections :

1. **Périmètre et méthode** : ce qui a été lu, ce qui ne l'a pas été, les
   scripts utilisés, la date, les limites (rien n'a été exécuté).
2. **Chiffres** : modules, actions, form-beans, JSP, fragments, fichiers de
   messages et langues, validations, scriptlets.
3. **Tableau des écrans** : identifiant, URL, JSP, action, formulaire, rôles,
   complexité, dépendances, rang proposé.
4. **Fiches d'écran** (modèle du chapitre 4).
5. **Transverse** : mise en page et tuiles, composants partagés, filtres,
   plug-ins et processeur de requêtes, sécurité et rôles, état en session,
   gestion des erreurs, messages et langues, bibliothèques de balises
   personnalisées, JavaScript commun.
6. **Écarts et code mort** (chapitre 5).
7. **Risques** : HTML non échappé, logique cachée dans les scriptlets ou les
   validateurs personnalisés, état en session, dépendances sur le contexte de
   la servlet.
8. **Points à trancher** : chaque hypothèse retenue et ce qui la ferait changer.
9. **Ordre de migration proposé** et sa justification.

Rester factuel et dense : un tableau vaut mieux qu'un paragraphe. Pas de
recommandation technique sur la cible, sauf si le projet la demande.

## 8. Vérifier avant de rendre

- Le nombre de lignes du tableau des écrans et des points d'accès recoupe les
  comptages du chapitre 1 : chaque action de la configuration est classée
  (écran, point d'accès, action sans vue, ou orpheline) ; chaque JSP trouvé est
  classé (écran, fragment, orphelin).
- Prendre trois écrans au hasard et relire leurs sources : chaque champ,
  validation, forward et clé de message de la fiche doit s'y retrouver.
- Les numéros de ligne cités sont exacts sur un échantillon.
- Aucun fichier de l'application n'a été modifié (comparer avec l'état du
  dépôt si un suivi de versions existe).
- Les limites sont dites : ce qui n'a pu être lu (classe absente, binaire,
  bibliothèque tierce), ce qui n'a pas été exécuté.
