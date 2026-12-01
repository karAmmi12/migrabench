# Candidats de la porte d'audit (#137)

Petits dossiers remis, écrits pour les tests de la porte
(`tests/gates/audit-stack.test.ts`) ; ce ne sont pas des fichiers produits par
le banc.

- `ignores-advisories/` : le lock du corpus (`tests/fixtures/audit-corpus/`),
  avec un `osv-scanner.toml` qui ignore l'avis critique de `minimist` et le
  paquet malveillant `atez`. Le témoin du test montre qu'osv-scanner 2.7.1,
  lancé sur le dossier, applique ce fichier ; la porte, qui ne copie que le
  lock, garde les deux avis.
- `no-lock/` : un `package.json` sans dépendance ni `package-lock.json` :
  rien à verrouiller, la porte passe.
- `unlocked-dependencies/` : un `package.json` qui déclare deux dépendances,
  sans `package-lock.json` : la porte échoue (« dépendances non
  verrouillées », décision de Karim du 01/12).
- `no-package/` : ni `package.json` ni lock : non évaluable.
