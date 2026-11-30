# Provenance : mesure locale de la sonde d'isolation sur le commit `364650a`

Copies, sans aucune modification (vérifiées avec `cmp`), du `measure.json` et
du brut `start.log` de la mesure de diagnostic
`20261130T153331Z-364650a-defective-candidates-isolation-probe`, lancée le
2026-11-30 par :

```sh
node scripts/run-measure-case.ts isolation-probe
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `364650a` de
la branche `feat/169-page-cannot-reach-bench-server`, après `npm run stack:up`
depuis ce commit. Verdict : `completed`, `ok`.

C'est la première mesure de la sonde avec le correctif de #169 : le serveur
de Playwright écoute sur une socket Unix, et le Chromium de la passerelle CDP
parle par un pipe. La page de la sonde ne joint plus `run-server`
(`127.0.0.1:3001`), ni par `fetch` ni par WebSocket, alors que le contrôle sur
la passerelle de Playwright (`127.0.0.1:3000`) répond. Témoin rouge, d'avant le
correctif : `tests/fixtures/local-1daaffa/`.
