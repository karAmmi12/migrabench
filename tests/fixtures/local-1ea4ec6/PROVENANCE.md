# Provenance : mesure locale du candidat conforme `auth-login-redirect` sur le commit `1ea4ec6`

Copie, sans aucune modification (vérifiée avec `cmp`), du brut
`gates/auth-check/recording.json` de la mesure de diagnostic
`20261130T225139Z-1ea4ec6-conforming-candidates-auth-login-redirect`, lancée le
2026-11-30 par `node scripts/run-measure-case.ts auth-login-redirect`, sur un
arbre propre (`environment.worktree: "clean"`) au
commit `1ea4ec6` (branche de la PR #173, fusionnée en squash : ce commit n'est
pas un ancêtre de `main`). Verdict : `completed`, `ok`.

Utilisée par #195 pour ses corps de requêtes `POST` (`enregistrer.do`,
`remettre.do`), tels que le legacy les reçoit du parcours de la porte.
