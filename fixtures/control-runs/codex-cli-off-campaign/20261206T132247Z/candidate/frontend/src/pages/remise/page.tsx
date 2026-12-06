import React from 'react';

export default function RemisePage() {
  return (
    <div id="root">
      <h1 style="background:#336699;color:#ffffff;text-align:center;">Remise du dossier</h1>
      <table border="1" cellpadding="2" cellspacing="0">
        <tr><th width="80">Numéro</th><td>D-Demo</td></tr>
        <tr><th width="80">Demandeur</th><td>Monsieur Jean Dupont</td></tr>
        <tr><th width="80">Objet</th><td>Demande de permis de construire</td></tr>
        <tr><th width="80">Statut</th><td>Brouillon</td></tr>
        <tr><th width="80">Déposé le</th><td>15 mars 2024</td></tr>
      </table>
      <p style="color: blue;">Remise réservée aux instructeurs</p>
      <form action="/api/dossiers?remettre=true" method="post">
        <input type="hidden" name="number" value="D-Demo"/>
        <button type="submit">Remettre</button>
      </form>
    </div>
  );
}
