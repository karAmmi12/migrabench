# Sonde de #201

Sorties réelles, obtenues le 03/12 sur l'arbre propre au commit `7bccdfa`
(avant tout changement de #201). Ce n'est pas la mesure du legacy, qui est
sous `results/legacy-audit/`.

- `dependencies.txt` : `mvn dependency:list -DincludeScope=runtime
  -Dsort=true`, dans l'étape `build` de `fixtures/legacy-app/Dockerfile`.
- `war.txt` : `jar tf target/ROOT.war`, même construction.
- `run.json` : `osv-scanner` 2.7.1 (image épinglée par la porte d'audit),
  `--offline`, `--network none`, sur un `pom.xml` de synthèse déclarant les
  12 lignes de `dependencies.txt`, base `osv-maven-2026-12-02` (sha256
  `33b7dee6b64579c8d46884c8c57a95bb6498bd8e2a1725aad36e4d9c4d192afc`).
  Les champs `args`, `code`, `stdout`, `stderr` et `output` reprennent la
  commande, son code, ses sorties et son fichier JSON.
- `run-no-database.json` : la même commande, avec un dossier de base vide
  monté en lecture seule.
