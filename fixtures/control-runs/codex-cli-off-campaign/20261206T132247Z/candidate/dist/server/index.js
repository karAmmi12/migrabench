const express = require('express');
const http = require('http');

// Dossier data - 30 dossiers pour la simulation
const DOSSIERS = [
    { numero: "D-0001", applicant: "Élodie Marchand", subject: "Permis de construire d'une véranda", status: "REMIS" },
    { numero: "D-0002", applicant: "Jean-François L'Hôte", subject: "Déclaration préalable pour une clôture", status: "BROUILLON" },
    { numero: "D-0003", applicant: "Association « Les Amis du Lavoir »", subject: "Demande de subvention pour la fête du quartier", status: "EN_INSTRUCTION" },
    { numero: "D-0004", applicant: "Elodie Fontaine", subject: "Autorisation d'occupation du domaine public", status: "REMIS" },
    { numero: "D-0005", applicant: "Gaëlle Le Bihan", subject: "Inscription à la cantine scolaire", status: "BROUILLON" },
    { numero: "D-0006", applicant: "Société \"Bâtir Ensemble\"", subject: "Permis d'aménager d'un lotissement", status: "EN_INSTRUCTION" },
    { numero: "D-0007", applicant: "Noël d'Arcy", subject: "Changement d'usage d'un local commercial", status: "REMIS" },
    { numero: "D-0008", applicant: "Zoé Bénard", subject: "Demande d'acte de naissance", status: "BROUILLON" },
    { numero: "D-0009", applicant: "Hélène Côté", subject: "Raccordement au réseau d'assainissement", status: "EN_INSTRUCTION" },
    { numero: "D-0010", applicant: "Loïc Ménard", subject: "Ravalement de façade, 12 rue de l'Église", status: "REMIS" },
    { numero: "D-0011", applicant: "Françoise O'Neill", subject: "Abattage d'un arbre remarquable", status: "BROUILLON" },
    { numero: "D-0012", applicant: "Comité des fêtes de Saint-Rémy", subject: "Buvette temporaire « Fête de la musique »", status: "EN_INSTRUCTION" },
    { numero: "D-0013", applicant: "Benoît Lefèvre", subject: "Extension d'une maison individuelle", status: "REMIS" },
    { numero: "D-0014", applicant: "Anaïs Dubœuf", subject: "Carte de stationnement résident", status: "BROUILLON" },
    { numero: "D-0015", applicant: "SCI \"Les Érables\"", subject: "Division parcellaire", status: "EN_INSTRUCTION" },
    { numero: "D-0016", applicant: "Jérôme Perrin-Lagarde", subject: "Installation de panneaux photovoltaïques", status: "REMIS" },
    { numero: "D-0017", applicant: "Maëlys N'Diaye", subject: "Demande de logement social", status: "BROUILLON" },
    { numero: "D-0018", applicant: "Cédric Aubert", subject: "Enseigne lumineuse « Chez Dédé »", status: "EN_INSTRUCTION" },
    { numero: "D-0019", applicant: "Margaux de La Tour d'Auvergne", subject: "Piscine enterrée de 32 m²", status: "REMIS" },
    { numero: "D-0020", applicant: "Thérèse Gauthier", subject: "Reconnaissance d'un bail rural", status: "BROUILLON" },
    { numero: "D-0021", applicant: "Groupement \"Agri'Bio du Val\"", subject: "Marché de producteurs hebdomadaire", status: "EN_INSTRUCTION" },
    { numero: "D-0022", applicant: "Raphaël Müller", subject: "Modification d'un permis de construire", status: "REMIS" },
    { numero: "D-0023", applicant: "Inès Chérif", subject: "Dérogation à l'horaire de chantier", status: "BROUILLON" },
    { numero: "D-0024", applicant: "Éric Lemaître", subject: "Création d'un accès sur voie départementale", status: "EN_INSTRUCTION" },
    { numero: "D-0025", applicant: "Joséphine Faure", subject: "Démolition d'un garage", status: "REMIS" },
    { numero: "D-0026", applicant: "Aurélien d'Estienne", subject: "Terrasse de café sur trottoir", status: "BROUILLON" },
    { numero: "D-0027", applicant: "Clémence Rivière", subject: "Surélévation d'un immeuble", status: "EN_INSTRUCTION" },
    { numero: "D-0028", applicant: "Ophélie Martin-Ségur", subject: "Changement de destination d'une grange", status: "REMIS" },
    { numero: "D-0029", applicant: "Yannick Le Goff", subject: "Autorisation de travaux en ERP", status: "BROUILLON" },
    { numero: "D-0030", applicant: "Amélie Poulain-Després", subject: "Mise en conformité d'un assainissement autonome", status: "EN_INSTRUCTION" }
];

const apiEndpoint = process.env.LEGACY_API_URL || 'http://localhost:8083';

function getStatusLabel(status) {
    switch (status) {
        case 'BROUILLON': return 'Brouillon';
        case 'EN_INSTRUCTION': return 'En instruction';
        case 'REMIS': return 'Remis';
        default: return status;
    }
}

function authenticateAuth(req) {
    const auth = req.headers['authorization'];
    if (!auth) return null;
    try {
        return { name: decodeURIComponent(auth.split(':')[1]) };
    } catch (e) {
        return null;
    }
}

const app = express();
app.set('server', express.static('/dist/client'));

function serveHome(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html>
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
}

function serveRecherchePage(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html>
<html lang="fr">
<head><meta charset="UTF-8"><title>Recherche de dossiers</title></head>
<body>
<h1 style="background:#336699;color:#ffffff;">Recherche de dossiers</h1>
<form action="/api/dossiers?rechercher=true" method="post">
<table border="1" cellpadding="2">
  <tr><th>Numéro</th><td><input type="text" name="number" size="10"></td></tr>
  <tr><th>Demandeur</th><td><input type="text" name="applicant" size="30"></td></tr>
  <tr><th>Statut</th><td><select name="status"><option value="">Tous</option><option value="BROUILLON">Brouillon</option><option value="EN_INSTRUCTION">En instruction</option><option value="REMIS">Remis</option></select></td></tr>
  <tr><th>Déposé le</th><td><input type="text" name="filedFrom" size="10"></td></tr>
  <tr><th>Déposé au</th><td><input type="text" name="filedTo" size="10"></td></tr>
  <tr><td height="40"><button type="submit">Rechercher</button></td></tr>
</table></form>
<p>Aucun dossier ne correspond à vos critères.</p>
</body></html>`);
}

function serveFichePage(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html>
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
  <tr><th>Demandeur</th><td><input type="text" name="applicant" size="50" readonly></td></tr>
  <tr><th>Objet</th><td><input type="text" name="subject" size="80"></td></tr>
  <tr><td height="40"><button type="submit">Enregistrer</button></td></tr>
</table></form>
<p>Remise disponible</p>
<a href="/dossiers/remise?numero=D-Demo">Remise</a>
</body></html>`);
}

function serveRemisePage(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html>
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
}

app.use(express.static('/dist/client'));
app.get('/', serveHome);
app.get('/dossiers/recherche', serveRecherchePage);
app.get('/dossiers/fiche', serveFichePage);
app.get('/dossiers/remise', serveRemisePage);
app.all('*', function(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.end(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><title>Dossier de Mairie</title></head>
<body>
<h1>Bienvenue sur le dossier de mairie</h1>
<p>Route inconnue: ${req.path}</p>
</body></html>`);
});

app.use(function (req, res, next) {
    res.set('Access-Control-Allow-Origin', 'http://localhost:8083');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    next();
});

app.listen(PORT || 8082, function () {
    console.log('Server running on port ' + (PORT || 8082));
});

module.exports = app;
