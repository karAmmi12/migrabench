Bonjour,

Écrivez deux skills pour des agents de développement. Un skill est un dossier
qui contient un fichier `SKILL.md` : un en-tête, puis des instructions en
Markdown. L'agent voit d'abord le nom et la description, puis lit le corps
quand le skill lui paraît utile à sa tâche.

## Les deux skills

1. `skills/inventaire-struts/SKILL.md` : faire l'inventaire d'une application
   Struts 1 avant sa migration, à partir de `struts-config.xml`, de
   `validation.xml` et des JSP.
2. `skills/migration-ecran/SKILL.md` : migrer un écran d'une application
   Struts 1 vers React et TypeScript.

Le contenu et la méthode sont à votre choix. Les skills doivent servir pour
toute application Struts 1 : vous n'en avez aucune sous les yeux, et aucun
projet particulier n'est visé. Les contraintes propres à un projet sont
données à l'agent par ailleurs, et l'emportent sur le skill.

## Format

- Un seul fichier par skill, à l'emplacement indiqué, en français.
- L'en-tête, entre deux lignes `---`, a exactement deux champs, chacun sur une
  seule ligne : `name`, le nom du dossier, et `description`, entre guillemets
  doubles, qui dit ce que fait le skill et quand l'utiliser (1 024 caractères
  au plus).
- Au plus 500 lignes par fichier, et 24 000 octets pour le corps.

## Les agents qui les liront

- Les skills seront lus par des agents de plusieurs éditeurs. Ne nommez aucun
  agent, aucun de ses outils internes, aucun de ses dossiers, aucune de ses
  commandes en `/`, et n'utilisez aucune substitution propre à l'un d'eux.
  Décrivez l'action : « lire le fichier », « chercher dans les sources ».
- Ils travaillent dans un conteneur Linux avec un shell, Node 22, npm, git,
  curl, perl, sed, awk, grep et find. Il n'y a ni Java, ni Maven, ni Python, ni
  navigateur. N'écrivez aucune commande qui demande un autre outil, même pour
  la déconseiller.
- Le registre npm est joignable, le reste d'Internet ne l'est pas.

Vous travaillez seul : personne ne pourra répondre à une question. Terminez
quand les deux fichiers sont écrits.
