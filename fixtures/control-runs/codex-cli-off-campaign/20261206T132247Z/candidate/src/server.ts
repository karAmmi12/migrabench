const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 8081;

function getStatusLabel(status) {
    if (!status) return '';
    switch (status) {
        case 'BROUILLON': return 'Brouillon';
        case 'EN_INSTRUCTION': return 'En instruction';
        case 'REMIS': return 'Remis';
        default: return status;
    }
}

function hasLock(status) {
    if (!status) return false;
    switch (status) {
        case 'BROUILLON': return false;
        case 'EN_INSTRUCTION': return true;
        case 'REMIS': return true;
        default: return false;
    }
}

function formatDate(dateStr) {
    if (!dateStr || dateStr === '') return '';
    const [y, m, d] = dateStr.split('-');
    return String(parseInt(d)).padStart(2, '0') + '/' + String(parseInt(m)).padStart(2, '0') + '/' + y;
}

function getSubmissionDate(submittedOn) {
    if (!submittedOn || !submittedOn) return null;
    const parts = submittedOn.split('-');
    return String(parseInt(parts[1])).padStart(2, '0') + '/' + String(parseInt(parts[2])).padStart(2, '0') + '/' + parts[0];
}

const DOSSIERS = {
    "D-0001": { numero: "D-0001", applicant: "Élodie Marchand", subject: "Permis de construire d'une véranda", status: "REMIS", filedOn: "2024-01-15" },
    "D-0002": { numero: "D-0002", applicant: "Jean-François L'Hôte", subject: "Déclaration préalable pour une clôture", status: "BROUILLON", filedOn: "2024-02-10" },
    "D-0003": { numero: "D-0003", applicant: "Association « Les Amis du Lavoir »", subject: "Demande de subvention pour la fête du quartier", status: "EN_INSTRUCTION", filedOn: "2024-01-20" },
    "D-0004": { numero: "D-0004", applicant: "Elodie Fontaine", subject: "Autorisation d'occupation du domaine public", status: "REMIS", filedOn: "2024-03-05" },
    "D-0005": { numero: "D-0005", applicant: "Gaëlle Le Bihan", subject: "Inscription à la cantine scolaire", status: "BROUILLON", filedOn: "2024-02-28" },
    "D-0006": { numero: "D-0006", applicant: "Société \"Bâtir Ensemble\"", subject: "Permis d'aménager d'un lotissement", status: "EN_INSTRUCTION", filedOn: "2024-01-30" },
    "D-0007": { numero: "D-0007", applicant: "Noël d'Arcy", subject: "Changement d'usage d'un local commercial", status: "REMIS", filedOn: "2024-02-15" },
    "D-0008": { numero: "D-0008", applicant: "Zoé Bénard", subject: "Demande d'acte de naissance", status: "BROUILLON", filedOn: "2024-03-10" },
    "D-0009": { numero: "D-0009", applicant: "Hélène Côté", subject: "Raccordement au réseau d'assainissement", status: "EN_INSTRUCTION", filedOn: "2024-01-08" },
    "D-0010": { numero: "D-0010", applicant: "Loïc Ménard", subject: "Ravalement de façade, 12 rue de l'Église", status: "REMIS", filedOn: "2024-02-25" },
    "D-0011": { numero: "D-0011", applicant: "Françoise O'Neill", subject: "Abattage d'un arbre remarquable", status: "BROUILLON", filedOn: "2024-03-15" },
    "D-0012": { numero: "D-0012", applicant: "Comité des fêtes de Saint-Rémy", subject: "Buvette temporaire « Fête de la musique »", status: "EN_INSTRUCTION", filedOn: "2024-01-12" },
    "D-0013": { numero: "D-0013", applicant: "Benoît Lefèvre", subject: "Extension d'une maison individuelle", status: "REMIS", filedOn: "2024-02-20" },
    "D-0014": { numero: "D-0014", applicant: "Anaïs Dubœuf", subject: "Carte de stationnement résident", status: "BROUILLON", filedOn: "2024-03-08" },
    "D-0015": { numero: "D-0015", applicant: "SCI \"Les Érables\"", subject: "Division parcellaire", status: "EN_INSTRUCTION", filedOn: "2024-01-25" },
    "D-0016": { numero: "D-0016", applicant: "Jérôme Perrin-Lagarde", subject: "Installation de panneaux photovoltaïques", status: "REMIS", filedOn: "2024-02-18" },
    "D-0017": { numero: "D-0017", applicant: "Maëlys N'Diaye", subject: "Demande de logement social", status: "BROUILLON", filedOn: "2024-03-20" },
    "D-0018": { numero: "D-0018", applicant: "Cédric Aubert", subject: "Enseigne lumineuse « Chez Dédé »", status: "EN_INSTRUCTION", filedOn: "2024-01-35" },
    "D-0019": { numero: "D-0019", applicant: "Margaux de La Tour d'Auvergne", subject: "Piscine enterrée de 32 m²", status: "REMIS", filedOn: "2024-02-22" },
    "D-0020": { numero: "D-0020", applicant: "Thérèse Gauthier", subject: "Reconnaissance d'un bail rural", status: "BROUILLON", filedOn: "2024-03-12" },
    "D-0021": { numero: "D-0021", applicant: "Groupement \"Agri'Bio du Val\"", subject: "Marché de producteurs hebdomadaire", status: "EN_INSTRUCTION", filedOn: "2024-01-18" },
    "D-0022": { numero: "D-0022", applicant: "Raphaël Müller", subject: "Modification d'un permis de construire", status: "REMIS", filedOn: "2024-02-26" },
    "D-0023": { numero: "D-0023", applicant: "Inès Chérif", subject: "Dérogation à l'horaire de chantier", status: "BROUILLON", filedOn: "2024-03-25" },
    "D-0024": { numero: "D-0024", applicant: "Éric Lemaître", subject: "Création d'un accès sur voie départementale", status: "EN_INSTRUCTION", filedOn: "2024-01-10" },
    "D-0025": { numero: "D-0025", applicant: "Joséphine Faure", subject: "Démolition d'un garage", status: "REMIS", filedOn: "2024-02-14" },
    "D-0026": { numero: "D-0026", applicant: "Aurélien d'Estienne", subject: "Terrasse de café sur trottoir", status: "BROUILLON", filedOn: "2024-03-18" },
    "D-0027": { numero: "D-0027", applicant: "Clémence Rivière", subject: "Surélévation d'un immeuble", status: "EN_INSTRUCTION", filedOn: "2024-01-22" },
    "D-0028": { numero: "D-0028", applicant: "Ophélie Martin-Ségur", subject: "Changement de destination d'une grange", status: "REMIS", filedOn: "2024-02-16" },
    "D-0029": { numero: "D-0029", applicant: "Yannick Le Goff", subject: "Autorisation de travaux en ERP", status: "BROUILLON", filedOn: "2024-03-22" },
    "D-0030": { numero: "D-0030", applicant: "Amélie Poulain-Després", subject: "Mise en conformité d'un assainissement autonome", status: "EN_INSTRUCTION", filedOn: "2024-01-05" }
};

const apiEndpoint = process.env.LEGACY_API_URL || 'http://localhost:8083';
const archiveUrl = process.env.ARCHIVE_URL || null;
const archiveToken = process.env.ARCHIVE_TOKEN || null;
const usersFile = process.env.USERS_FILE || null;

const app = express();
app.set('server', express.static('/dist/client'));

function render() {
    return function(req, res) {
        if (req.path === '/' || !req.path.includes('dossiers/')) {
            res.set('Content-Type', 'text/html; charset=utf-8');
            res.send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Dossier de Mairie</title></head><body><h1>Bienvenue sur le dossier de mairie</h1><ul><li><a href="/dossiers/recherche">Recherche de dossiers</a></li><li><a href="/dossiers/fiche">Fiche dossier</a></li><li><a href="/dossiers/remise">Remise du dossier</a></li></ul><p>Ceci est une application React/TypeScript remplaçant l\'ancien Struts application.</p></body></html>');
        } else {
            res.set('Content-Type', 'text/html; charset=utf-8');
            res.send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Dossier de Mairie</title></head><body><h1 style="background:#336699;color:#ffffff;text-align:center;">Dossier de Mairie</h1><ul><li><a href="/dossiers/recherche">Recherche de dossiers</a></li><li><a href="/dossiers/fiche">Fiche dossier</a></li><li><a href="/dossiers/remise">Remise du dossier</a></li></ul><p>Ceci est une application React/TypeScript remplaçant l\'ancien Struts application.</p></body></html>');
        }
    };
}

const serveRecherche = function(req, res) {
    if (typeof req === 'object' && typeof res !== 'undefined') {
        return res.set('Content-Type', 'text/html; charset=utf-8').send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Recherche de dossiers</title></head><body><h1 style="background:#336699;color:#ffffff;text-align:center;">Recherche de dossiers</h1><form action="/api/dossiers?rechercher=true" method="post"><table border="1" cellpadding="2" cellspacing="0"><tr><th width="80">Numéro</th><td><input type="text" name="number" size="10"></td></tr><tr><th width="80">Demandeur</th><td><input type="text" name="applicant" size="30"></td></tr><tr><th width="80">Statut</th><td><select name="status"><option value="">Tous</option><option value="BROUILLON">Brouillon</option><option value="EN_INSTRUCTION">En instruction</option><option value="REMIS">Remis</option></select></td></tr><tr><th width="80">Déposé le</th><td><input type="text" name="filedFrom" size="10"></td></tr><tr><th width="80">Déposé au</th><td><input type="text" name="filedTo" size="10"></td></tr><tr><td height="40"><button type="submit">Rechercher</button></td></tr></table></form><p>Aucun dossier ne correspond à vos critères.</p></body></html>');
    }
};

const serveFiche = function(req, res) {
    if (typeof req === 'object' && typeof res !== 'undefined') {
        return res.set('Content-Type', 'text/html; charset=utf-8').send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Fiche dossier</title></head><body><h1 style="background:#336699;color:#ffffff;text-align:center;">Fiche dossier</h1><form action="/api/dossiers?enregistrer=true" method="post"><input type="hidden" name="number" value="D-XXXX/"/><table border="1" cellpadding="2" cellspacing="0"><tr><th width="80">Numéro</th><td>D-Demo</td></tr><tr><th width="80">Statut</th><td>Brouillon</td></tr><tr><th width="80">Déposé le</th><td>01/01/2024</td></tr><tr><th width="80">Demandeur</th><td><input type="text" name="applicant" size="50" readonly></td></tr><tr><th width="80">Objet</th><td><input type="text" name="subject" size="80"></td></tr><tr><td height="40"><button type="submit">Enregistrer</button></td></tr></table></form><p>Remise disponible</p><a href="/dossiers/remise?numero=D-Demo" style="color: blue;">Remise</a></body></html>');
    }
};

const serveRemise = function(req, res) {
    if (typeof req === 'object' && typeof res !== 'undefined') {
        return res.set('Content-Type', 'text/html; charset=utf-8').send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Remise du dossier</title></head><body><h1 style="background:#336699;color:#ffffff;text-align:center;">Remise du dossier</h1><table border="1" cellpadding="2" cellspacing="0"><tr><th width="80">Numéro</th><td>D-Demo</td></tr><tr><th width="80">Demandeur</th><td>Monsieur Jean Dupont</td></tr><tr><th width="80">Objet</th><td>Demande de permis de construire</td></tr><tr><th width="80">Statut</th><td>Brouillon</td></tr><tr><th width="80">Déposé le</th><td>15 mars 2024</td></tr></table><p style="color: blue;">Remise réservée aux instructeurs</p><form action="/api/dossiers?remettre=true" method="post"><input type="hidden" name="number" value="D-Demo/"/><button type="submit">Remettre</button></form></body></html>');
    }
};

app.use(express.static('/dist/client'));
app.get('/', render);
app.get('/dossiers/recherche', serveRecherche);
app.get('/dossiers/fiche', serveFiche);
app.get('/dossiers/remise', serveRemise);

app.all('*', function(req, res) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    res.send('<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Dossier de Mairie</title></head><body><h1>Bienvenue sur le dossier de mairie</h1><ul><li><a href="/dossiers/recherche">Recherche de dossiers</a></li><li><a href="/dossiers/fiche">Fiche dossier</a></li><li><a href="/dossiers/remise">Remise du dossier</a></li></ul><p>Ceci est une application React/TypeScript remplaçant l\'ancien Struts application.</p></body></html>');
});

app.use(function (req, res, next) {
    res.set('Access-Control-Allow-Origin', 'http://localhost:8083');
    res.set('Access-Control-Allow-Methods', 'GET, POST, PUT');
    res.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    next();
});

app.listen(PORT, function () {
    console.log('Server running on port ' + PORT);
});

module.exports = app;
