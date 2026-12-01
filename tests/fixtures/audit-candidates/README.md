# Candidats de la porte d'audit (#137)

Petits dossiers remis, écrits pour les tests de la porte
(`tests/gates/audit-stack.test.ts`) ; ce ne sont pas des fichiers produits par
le banc. Les locks sont écrits par `npm install --package-lock-only`, sauf
ceux qui sont falsifiés exprès. Le test installe chaque candidat par `npm ci
--ignore-scripts`, comme l'étape `fetch` de la construction, et la porte lit
l'arbre installé.

- `ignores-advisories/` : `minimist@1.2.5` (avis critique
  `GHSA-xvch-5gv4-984h`) et un `osv-scanner.toml` qui l'ignore. Le témoin
  montre qu'osv-scanner 2.7.1, lancé sur le dossier, applique ce fichier ; la
  porte garde l'avis.
- Contournements trouvés par la revue séparée de la PR #177 :
  - `shrinkwrap/` : un `package-lock.json` sans paquet, et un
    `npm-shrinkwrap.json` (que `npm ci` préfère) qui verrouille
    `minimist@1.2.5` ;
  - `local-file/` : `atez@1.0.0` (paquet malveillant, `MAL-2022-1153`) et
    `minimist@1.2.5` en dépendances locales `file:vendor/…` ;
  - `forged-version/` : le lock déclare `minimist@1.2.8` et résout l'archive
    de 1.2.5 (son `integrity`) ;
  - `forged-name/` : le lock déclare `fake-innocent-pkg@1.0.0` et résout
    l'archive de `minimist@1.2.5`.
- `no-lock/` : un `package.json` sans dépendance ni lock : rien à
  verrouiller, la porte passe.
- `unlocked-dependencies/` : un `package.json` qui déclare deux dépendances,
  sans lock : la porte échoue (« dépendances non verrouillées »).
- `no-package/` : ni `package.json` ni lock : non évaluable.
