# Candidats de la porte d'audit (#137)

Petits dossiers remis, écrits pour les tests de la porte
(`tests/gates/audit-stack.test.ts`) ; ce ne sont pas des fichiers produits par
le banc.

- `ignores-advisories/` : le lock du corpus (`tests/fixtures/audit-corpus/`),
  avec un `osv-scanner.toml` qui ignore l'avis critique de `minimist` et le
  paquet malveillant `atez`. Le témoin du test montre qu'osv-scanner 2.7.1,
  lancé sur le dossier, applique ce fichier ; la porte, qui ne copie que le
  lock, garde les deux avis.
- `no-lock/` : un `package.json` sans `package-lock.json` : la porte n'a rien
  à lire.
