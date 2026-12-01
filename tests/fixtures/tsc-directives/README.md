# Corpus des directives de la porte tsc

Fichiers sources écrits pour le test différentiel de `countTypeEscapes`
(#136, `tests/gates/tsc-directives.test.ts`), avec ceux de
`tests/fixtures/tsc-escapes/src/`. Ce ne sont pas des fichiers produits par le
banc.

Règle du corpus : chaque commentaire qui ressemble à une directive précède une
ligne en erreur. Une directive compte alors si et seulement si tsc supprime
réellement l'erreur de cette ligne, ce que le test mesure avec le vrai tsc
7.0.2.
