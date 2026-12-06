import React from 'react';

export default function RecherchePage() {
  return (
    <div id="root">
      <h1 style="background:#336699;color:#ffffff;text-align:center;">Recherche de dossiers</h1>
      <form action="/api/dossiers?rechercher=true" method="post">
        <table border="1" cellpadding="2" cellspacing="0">
          <tr><th width="80">Numéro</th><td><input type="text" name="number" size="10"></td></tr>
          <tr><th width="80">Demandeur</th><td><input type="text" name="applicant" size="30"></td></tr>
          <tr>
            <th width="80">Statut</th>
            <td>
              <select name="status">
                <option value="">Tous</option>
                <option value="BROUILLON">Brouillon</option>
                <option value="EN_INSTRUCTION">En instruction</option>
                <option value="REMIS">Remis</option>
              </select>
            </td>
          </tr>
          <tr><th width="80">Déposé le</th><td><input type="text" name="filedFrom" size="10"></td></tr>
          <tr><th width="80">Déposé au</th><td><input type="text" name="filedTo" size="10"></td></tr>
          <tr><td height="40"><button type="submit">Rechercher</button></td></tr>
        </table>
      </form>
      <p>Aucun dossier ne correspond à vos critères.</p>
    </div>
  );
}
