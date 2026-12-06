# Extrait du journal d'Ollama du run hors campagne

`ollama-extract.log` est une copie, ligne à ligne et sans changement, des lignes
du journal d'Ollama 0.40.21 (`~/migrabench-ollama.log` de la machine de Karim,
1 094 455 octets, dernière écriture le 06/12 à 22:02, serveur lancé avec
`OLLAMA_CONTEXT_LENGTH=65536 OLLAMA_NO_CLOUD=1`) qui contiennent l'un de ces
motifs : `Ollama cloud disabled`, `POST "/api/generate"`, `stopping mlx runner`,
`msg="cache hit"`. Le reste du journal porte la configuration du serveur avec
des chemins de la machine et n'est pas versionné.

Run : `20261206T132247Z`, versionné au commit `8b252b9` (branche
`control/codex-off-campaign`). Il sert à confronter les jetons de la passerelle
à ce que le serveur dit de lui-même (`tests/score/codex-real-run.test.ts`).
