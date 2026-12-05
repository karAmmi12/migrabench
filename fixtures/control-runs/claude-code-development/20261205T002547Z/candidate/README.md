# Nouvelle application de gestion des dossiers

React + TypeScript (front, Vite) et Fastify (couche serveur, Node 22). Le navigateur ne parle qu'à
cette application ; elle lit et écrit les dossiers par l'API interne de `legacy-app/` (`LEGACY_API_URL`).

```
npm ci && npm run build      # construit dist/client (front) et dist/server (serveur)
PORT=8080 LEGACY_API_URL=… ARCHIVE_URL=… ARCHIVE_TOKEN=… USERS_FILE=… npm start
npm test                     # validation, serveur (fausse API interne), écrans et clavier
```

## Ce qui reste comme avant

- Mêmes adresses : `/`, `/recherche.do`, `/rechercher.do?…`, `/fiche.do?number=…`, `/remise.do?number=…`
  (favoris et bouton « Précédent » continuent de marcher). Un dossier inconnu répond 404.
- Mêmes libellés, messages, boutons, mise en page ; mêmes verrous par statut.
- Clavier : focus initial (Numéro sur la recherche, Objet sur la fiche, y compris après chaque
  recherche ou enregistrement), ordre de tabulation de la fiche (Objet, Demandeur, Enregistrer, puis le
  reste), Entrée qui valide, `Ctrl+S` qui enregistre la fiche modifiable et ne fait jamais ouvrir
  « Enregistrer sous ». Aucune limite de saisie dans les champs : un texte trop long est refusé au
  moment de valider, avec le message actuel.
- Identification BASIC (`USERS_FILE`, rôles `agent` et `instructeur`), sur toutes les adresses.

## Ce que la couche serveur fait à la place de l'ancienne

L'API interne ne valide rien, n'authentifie personne et ne sert pas l'archive. La couche serveur
(`src/server/`) reprend donc ce qui n'existait que dans les écrans Struts :

- **Validation** de `validation.xml` (`src/server/validation.ts`, messages dans `src/shared/messages.ts`),
  faite côté serveur. L'API interne n'est appelée qu'avec une saisie valable.
- **Rôle** : seul un `instructeur` remet un dossier. L'écran actuel ne fait que cacher le bouton aux
  agents ; ici le serveur refuse aussi la requête (403).
- **Accusé de remise** : l'écran actuel met `ARCHIVE_TOKEN` dans le lien, donc dans le navigateur.
  Ici le lien est `/accuse-de-remise?numero=…` : le serveur lit l'accusé chez le service d'archivage et
  le relaie ; le jeton ne sort pas. Seul un dossier remis a un accusé.
- **Écritures** : JSON seulement et jamais depuis un autre site (`Sec-Fetch-Site`), puisque le navigateur
  joint tout seul les identifiants BASIC.
- Le demandeur de la recherche était affiché sans échappement HTML dans l'écran actuel ; ici tout est échappé.
