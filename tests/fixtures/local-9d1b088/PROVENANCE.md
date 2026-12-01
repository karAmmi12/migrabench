# Provenance : mesure locale du candidat d'essai sur le commit `9d1b088`

Copies, sans aucune modification (vérifiées avec `cmp`), de fichiers de la
mesure de diagnostic
`20261127T125438Z-9d1b088-trial-candidates-claude-code-20261126-candidate`,
lancée le 2026-11-27 pendant #134 par :

```sh
npm run migrabench -- measure --candidate fixtures/trial-candidates/claude-code-20261126/candidate
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `9d1b088` de la
branche `feat/134-lighthouse`. Verdict : `completed`, `ok`. Les fichiers
viennent du dossier de la mesure (`results/diagnostic/`) et de celui de ses
bruts (`.oracle-artifacts/`) de la copie de travail principale, copiés le
2026-12-01 par #135.

| Copie | Contenu | Entrées |
|---|---|---|
| `results/diagnostic/<mesure>/measure.json` | la mesure | |
| `oracle-artifacts/<mesure>/oracle/remise-receipt-agent-chromium/scenario.har` | accusé de remise, agent : le document, le bundle, trois appels à l'API du candidat et l'accusé | 6 |
| `oracle-artifacts/<mesure>/oracle/search-search-status-chromium/scenario.har` | recherche par statut : le document, le bundle et un appel à l'API | 3 |

Relevé sur les 38 HAR de la mesure (script Python lancé sur
`.oracle-artifacts/<mesure>/oracle/*/scenario.har`, le 2026-12-01) : 48
entrées `text/javascript`, toutes la même ressource,
`http://127.0.0.1:8100/assets/index-I9g1PzZt.js`, `200`, `bodySize` 229 473,
`content.size` 229 473, corps gardé en texte. Son empreinte, `shasum -a 256`
du texte du corps en UTF-8 :
`59fe9cbaebedc4e6f1804fb04fe625339dee86b084266fd704fc0f56a9cb5f60`. Le serveur
du candidat ne compresse pas : `bodySize` et `content.size` sont égaux. La
différence entre les deux est relevée par la sonde de #130
(`tests/fixtures/probe130-d110270/PROVENANCE.md` : `/gzip-text`, `bodySize`
66, `content.size` 35).
