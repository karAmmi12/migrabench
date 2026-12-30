# Mesure du témoin de compte (#316)

Mesure de diagnostic, jamais comptée, lancée une seule fois.

- Exécution : https://github.com/karAmmi12/migrabench/actions/runs/52768665054
  (branche `measure/316-account-witness`, commit
  `62ef8f0d794bde058fe798b8e7f0f3f3a375b197`, déjà dans `main`).
- Artefact GitHub : `measures-reference`, identifiant 18249136463,
  `sha256:6fe27fb3d94d754d896c4073b30c1187af06a276228bd6249de1261263ab9376`,
  19 188 560 octets, expiration le 2027-01-06T14:30:24Z.

| Fichier | Origine dans l'artefact | sha256 |
|---|---|---|
| `measure.json` | `results/diagnostic/<mesure>/`, copié tel quel | `09998e87ab234da105cd12ef58ea7a71f8675b4b094016b9b75c2413737274b1` |
| `oracle.json` | `results/diagnostic/<mesure>/`, copié tel quel | `572f3de087bad4df6c5ca920e53a877f1ef8a5f6fae0cd76dbfe4ae239a46a4c` |
| `raw.tar.xz` | `.oracle-artifacts/` : le dossier entier de cette mesure, `compose-logs.txt` et `compose-ps.txt`, recompressés | `a350dae77aed21857acb86ae6ed9032f4e547e5911520d9f548ad5d7c8ec684b` |

Les bruts sont versionnés à la demande de Karim (30/12/2026), par exception à
l'ADR 0005 qui garde les bruts lourds hors du dépôt. Les autres mesures du même
artefact (références et candidats de test du banc) ne sont pas gardées.

`comparison.json` est la sortie de `node scripts/account-witness.ts <ce
dossier>`, code 0 (`within`). Première sortie au commit `07d3d871`, arbre
propre, sur 12 sources ; recalculée avec le Dockerfile de l'image d'exécution
(13 sources, relecture de Gemini sur `f5676759`) : seule cette source s'ajoute.
Un test la recalcule et exige l'égalité. La règle de
comparaison a changé après lecture des valeurs : spec 07, « Témoin de compte »,
seconde modification du 30/12/2026.
