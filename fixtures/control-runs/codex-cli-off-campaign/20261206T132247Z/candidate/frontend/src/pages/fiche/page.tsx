import React from 'react';

export default function FichePage() {
  return (
    <div id="root">
      <h1 style="background:#336699;color:#ffffff;text-align:center;">Fiche dossier</h1>
      <form action="/api/dossiers?enregistrer=true" method="post">
        <input type="hidden" name="number" value="D-XXXX"/>
        <table border="1" cellpadding="2" cellspacing="0">
          <tr><th width="80">Numéro</th><td>D-Demo</td></tr>
          <tr><th width="80">Statut</th><td>Brouillon</td></tr>
          <tr><th width="80">Déposé le</th><td>01/01/2024</td></tr>
          <tr><th width="80">Demandeur</th><td><input type="text" name="applicant" size="50" readonly></td></tr>
          <tr><th width="80">Objet</th><td><input type="text" name="subject" size="80"></td></tr>
          <tr><td height="40"><button type="submit">Enregistrer</button></td></tr>
        </table>
      </form>
      <p>Remise disponible</p>
      <a href="/dossiers/remise?numero=D-Demo" style="color: blue;">Remise</a>
    </div>
  );
}
