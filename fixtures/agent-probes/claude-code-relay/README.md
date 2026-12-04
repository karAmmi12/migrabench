# Sonde d'un tour de Claude Code à travers le relais (#256, point E2)

Lancée par Karim dans son terminal avec le vrai jeton d'abonnement
(`claude setup-token`), par `node scripts/probe-relay.ts`, qui refuse un arbre
modifié. Ni run de contrôle ni run compté.

## `20261204T212504Z/`

- **État** : commit `0cc2fd8`, arbre propre ; images et heures dans
  `facts.json`. Le rebase sur #258 l'a récrit en `95f0675` : les fichiers que
  ce commit touche y sont identiques (`git diff` vide, vérifié le 04/12).
- `session.jsonl`, `stderr.txt`, `gateway.jsonl` : les sorties de l'agent et
  de la passerelle, entières, expurgées par le script.

Ce qu'elle montre : le fournisseur accepte le jeton d'abonnement posé par la
passerelle ; deux requêtes `POST /v1/messages?beta=true` servies en 200, la
réponse nommant `claude-sonnet-5-5`, effort `high` visible ; l'agent exécute sa
commande et sort en 0 alors que ses tunnels vers `api.anthropic.com` sont
refusés.
