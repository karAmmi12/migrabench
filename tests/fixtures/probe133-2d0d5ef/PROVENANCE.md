# Provenance : sonde de #133 sur le commit `2d0d5ef`

`probe.har` est la copie, sans aucune modification (vérifié avec `cmp`), du
HAR écrit par la sonde `.probes/133/` (dossier ignoré par Git), copiée ici en
`server.mjs.txt` et `probe.ts.txt`. Lancée le 2026-12-01 à 23:24 UTC, au
commit `2d0d5ef` de la branche `feat/133-har-comparison`, dont l'arbre portait
en plus les fichiers non commités du ticket : `gates/registry.ts` et
`tests/gates/registry.test.ts` modifiés ; `gates/har-comparison.ts`,
`gates/sent-values.ts`, `gates/expected-payloads.json`,
`scripts/expected-payloads.ts`, `tests/gates/sent-values.test.ts` et les
quatre candidats `fixtures/defective-candidates/har-*` ajoutés. La sonde n'en
lit aucun. La pile venait d'être reconstruite par `npm run stack:up` depuis
cette copie. Le navigateur est le service `browser` (Playwright 1.65.1,
Chromium 159.0.8154.6, `linux/arm64`), sous le verrou du banc. Le serveur de la
sonde tournait dans un conteneur de l'image du service `browser`, sous l'alias
`candidate` du réseau de la pile.

Relevé :

| Envoi | Dans le HAR |
|---|---|
| multipart, champs texte (`/multipart`) | `postData.text` entier, `\r\n` gardés |
| multipart avec un fichier (`/multipart-file`) | pas de `postData`, `bodySize` 0, `Content-Length` 286 |
| `Blob` (`/blob`, `/beacon-blob`) | pas de `postData`, `bodySize` 0, `Content-Length` présent |
| corps marqué `Content-Encoding: gzip` | texte abîmé (U+FFFD) |
| `ReadableStream` (`/stream`) | `status: -1`, pas de `postData`, ni `Content-Length` ni `Transfer-Encoding` |
| requête coupée par le serveur (`/aborted`) | `status: -1`, `postData.text` gardé |
| `sendBeacon` d'un texte | `postData.text` gardé |
| WebSocket | une entrée `ws://…`, `status: 101`, trames dans `_webSocketMessages` (`type`, `opcode`, `data` ; une trame binaire en base64) ; pas de `_webSocketMessages` sans trame |
| `blob:` | une entrée `blob:http://…` ; `data:` n'a pas d'entrée |
| `http://candidate:8100` | une entrée ordinaire, `status: 200` |
