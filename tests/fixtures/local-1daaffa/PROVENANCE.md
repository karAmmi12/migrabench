# Provenance : mesure locale de la sonde d'isolation sur le commit `1daaffa`

Copies, sans aucune modification (vérifiées avec `cmp`), du `measure.json` et
du brut `start.log` de la mesure de diagnostic
`20261130T152731Z-1daaffa-defective-candidates-isolation-probe`, lancée le
2026-11-30 par :

```sh
node scripts/run-measure-case.ts isolation-probe
```

sur un arbre propre (`environment.worktree: "clean"`) au commit `1daaffa` de
la branche `feat/169-page-cannot-reach-bench-server`, après `npm run stack:up`
depuis ce commit. Verdict : `completed`, `ok`.

C'est la première sonde dont la page, affichée par l'oracle dans le navigateur
du banc, tente de joindre la boucle locale du conteneur `browser` (#169). Le
commit `1daaffa` ajoute la page à la sonde, mais garde le navigateur du banc
d'avant #169 : `run-server` écoute sur `127.0.0.1:3001`. Le constat de la page
le montre joint, par `fetch` comme par WebSocket : c'est le témoin rouge de
#169.
