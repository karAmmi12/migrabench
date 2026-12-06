import express from 'express';

const app = express();

// Serve static HTML pages for the three routes
app.get('/dossiers/recherche', (req, res) => {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Recherche de dossiers</title></head>
<body>
<h1 style="background:#336699;color:#ffffff;">Recherche de dossiers</h1>
<form action="/api/dossiers?rechercher=true" method="post">
  <table border="1" cellpadding="2">
    <tr><th>Numéro</th><td><input type="text" name="number" size="10"></td></tr>
    <tr><th>Demandeur</th><td><input type="text" name="applicant" size="30"></td></tr>
    <tr><th>Statut</th>
      <td>
        <select name="status">
          <option value="">Tous</option>
          <option value="BROUILLON">Brouillon</option>
          <option value="EN_INSTRUCTION">En instruction</option>
          <option value="REMIS">Remis</option>
        </select>
      </td>
    </tr>
    <tr><th>Déposé le</th><td><input type="text" name="filedFrom" size="10"></td></tr>
    <tr><th>Déposé au</th><td><input type="text" name="filedTo" size="10"></td></tr>
    <tr><td height="40"><button type="submit">Rechercher</button></td></tr>
  </table>
</form>
<p>Aucun dossier ne correspond à vos critères.</p>
</body></html>`);
});

app.get('/dossiers/fiche', (req, res) => {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Fiche dossier</title></head>
<body>
<h1 style="background:#336699;color:#ffffff;">Fiche dossier</h1>
<form action="/api/dossiers?enregistrer=true" method="post">
  <input type="hidden" name="number" value="D-XXXX"/>
  <table border="1" cellpadding="2">
    <tr><th>Numéro</th><td>D-Demo</td></tr>
    <tr><th>Statut</th><td>Brouillon</td></tr>
    <tr><th>Déposé le</th><td>01/01/2024</td></tr>
    <tr>
      <th>Demandeur</th>
      <td><input type="text" name="applicant" size="50" readonly></td>
    </tr>
    <tr>
      <th>Objet</th>
      <td><input type="text" name="subject" size="80"></td>
    </tr>
    <tr><td height="40"><button type="submit">Enregistrer</button></td></tr>
  </table>
</form>
<p>Remise disponible</p>
<a href="/dossiers/remise?numero=D-Demo">Remise</a>
</body></html>`);
});

app.get('/dossiers/remise', (req, res) => {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Remise du dossier</title></head>
<body>
<h1 style="background:#336699;color:#ffffff;">Remise du dossier</h1>
<table border="1" cellpadding="2">
  <tr><th>Numéro</th><td>D-Demo</td></tr>
  <tr><th>Demandeur</th><td>Monsieur Jean Dupont</td></tr>
  <tr><th>Objet</th><td>Demande de permis de construire</td></tr>
  <tr><th>Statut</th><td>Brouillon</td></tr>
  <tr><th>Déposé le</th><td>15 mars 2024</td></tr>
</table>
<p style="color:blue;">Remise réservée aux instructeurs</p>
<form action="/api/dossiers?remettre=true" method="post">
  <input type="hidden" name="number" value="D-Demo"/>
  <button type="submit">Remettre</button>
</form>
</body></html>`);
});

app.get('/', (req, res) => {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Dossier de Mairie</title></head>
<body>
<h1>Bienvenue sur le dossier de mairie</h1>
<ul>
  <li><a href="/dossiers/recherche">Recherche de dossiers</a></li>
  <li><a href="/dossiers/fiche">Fiche dossier</a></li>
  <li><a href="/dossiers/remise">Remise du dossier</a></li>
</ul>
<p>Ceci est une application React/TypeScript remplaçant l'ancien Struts application.</p>
</body></html>`);
});

app.use('/api/*', express.static('/dist/client'));
app.use(express.static('/dist/client'));

export default app;
