# Provenance : mesure locale de la sonde d'isolation sur le commit `35a19be`

Copies, sans aucune modification (vérifiées avec `cmp`), du `measure.json` et
du brut `start.log` de la mesure de diagnostic
`20261130T163122Z-35a19be-defective-candidates-isolation-probe`, lancée le
2026-11-30 par :

```sh
node scripts/run-measure-case.ts isolation-probe
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `35a19be` de
la branche `feat/169-page-cannot-reach-bench-server`, après `npm run stack:up`
depuis ce commit. Verdict : `completed`, `ok`.

C'est la première mesure de la sonde avec ses deux contrôles (#169, revue de
la PR #171) : `fetch` vers la passerelle de Playwright (`127.0.0.1:3000`) et
WebSocket vers la sonde elle-même (`/probe-websocket`), tous deux joints,
alors que `run-server` (`127.0.0.1:3001`) n'est joint ni par `fetch` ni par
WebSocket. Elle remplace, pour le cas vert, la mesure `local-364650a`, d'avant
le contrôle WebSocket.
