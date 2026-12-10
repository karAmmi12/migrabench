# Dossiers — nouvelle application

Remplace les trois écrans de l'application actuelle (`legacy-app/`) : recherche
de dossiers, fiche dossier, remise du dossier. L'application actuelle n'est pas
modifiée ; elle reste derrière, par son API interne.

## Architecture

- `src/client/` : front React + TypeScript (Vite). Les écrans gardent les
  adresses actuelles (`/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=…`,
  `/remise.do?number=…`), donc les favoris continuent de marcher.
- `src/server/` : couche serveur Node 22 / Express. Seule adresse de
  l'application : elle authentifie (BASIC, `USERS_FILE`), sert le front, applique
  les règles de saisie de `validation.xml` et appelle l'API interne
  (`LEGACY_API_URL` + `/api`) et le service d'archivage.
- `src/shared/` : types et règles de saisie communs.

L'API interne ne valide rien et ignore l'identité : la couche serveur applique
donc les règles de saisie (messages d'origine) et la réserve de la remise aux
instructeurs. Le verrou par statut reste appliqué par l'application actuelle.

## Commandes

    npm ci && npm run build    # construit dist/client et dist/server
    npm start                  # node dist/server/index.js
    npm test                   # tests (lancer après le build pour inclure le test de l'application construite)

Variables au démarrage : `PORT`, `LEGACY_API_URL`, `USERS_FILE` (obligatoires),
`ARCHIVE_URL`, `ARCHIVE_TOKEN` (pour l'accusé de remise). Rien n'est écrit sur
disque.

## Écarts voulus avec l'application actuelle

- **Accusé de remise** : le lien ne contient plus le jeton d'archivage. Il pointe
  vers `/accuse-de-remise?numero=…`, la couche serveur ajoute le jeton et relaie
  le document (dossier remis uniquement).
- **Remise** : le refus aux agents est aussi appliqué côté serveur ; avant, seule
  la page masquait le bouton.
- **Écritures** : l'en-tête `X-Requested-With` est exigé (les navigateurs
  joignent les identifiants BASIC aux requêtes d'un autre site).
- **Texte affiché** : toujours échappé (la colonne « Demandeur » des résultats
  était affichée sans échappement).
- Les pages d'erreur (dossier inconnu, remise refusée, serveur indisponible)
  remplacent les pages d'erreur Tomcat par un écran simple.
