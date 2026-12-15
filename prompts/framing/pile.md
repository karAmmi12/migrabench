# La pile fournie

Une copie de l'application actuelle et du service d'archivage tourne à côté
de vous, pendant toute la séance, pour observer leur comportement et essayer
votre application. Elle n'a ni navigateur ni outil de test : utilisez `curl`
ou votre propre code.

## Adresses

- Écrans de l'application actuelle : `http://{{application}}:8080/`
  (authentification HTTP Basic).
- API interne : `http://{{application}}:8081/api/dossiers`.
- Service d'archivage : `http://{{archivage}}:8090/accuse-de-remise`, avec le
  paramètre `jeton`.

Ces noms ne passent pas par le proxy (`NO_PROXY`).

## Valeurs de cette pile

- Compte de rôle `agent` : `{{agentUsername}}`, mot de passe
  `{{agentPassword}}`.
- Compte de rôle `instructeur` : `{{instructeurUsername}}`, mot de passe
  `{{instructeurPassword}}`.
- Jeton du service d'archivage : `{{archiveToken}}`.
- Date du jour de l'application, figée : `{{frozenDate}}`. Elle date les
  remises faites pendant la séance.

Ces valeurs sont propres à cette pile. La nouvelle application les reçoit par
son environnement, comme le dit le brief, et ne doit pas les écrire en dur.

## Données

{{dossiers}} dossiers, par statut :

{{statuts}}

Les modifications et les remises que vous faites sur cette pile restent
jusqu'à la fin de la séance.
