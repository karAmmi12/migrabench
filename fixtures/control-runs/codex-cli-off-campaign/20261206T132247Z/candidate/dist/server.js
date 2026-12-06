var express = require('express');
var http = require('http');
// Dossier data - 30 dossiers pour la simulation
var DOSSIERS = [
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
// Serveur express moderne compatible avec Node.js 22+
var server = http.createServer(express.static('/dist/client'));
var app = express();
app.set('server', server);
function getStatusLabel(status) {
    switch (status) {
        case 'BROUILLON': return 'Brouillon';
        case 'EN_INSTRUCTION': return 'En instruction';
        case 'REMIS': return 'Remis';
        default: return status;
    }
}
var apiEndpoint = process.env.LEGACY_API_URL || 'http://localhost:8081';
function authenticateAuth(req) {
    if (!('Authorization' in req.headers))
        return null;
    try {
        var parsed = Buffer.from(req.headers['authorization']).toString().split(':');
        return { name: decodeURIComponent(parsed[1]) };
    }
    catch (e) {
        return null;
    }
}
// API endpoints matching legacy contract
app.get('/api/dossiers', authenticateAuth, function (req, res) {
    res.json(DOSSIERS);
});
app.get('/api/dossiers/:numero', authenticateAuth, function (req, res) {
    var dossier = DOSSIERS.find(function (d) { return d.numero === req.params.numero; });
    if (!dossier) {
        res.status(404).json({ error: 'Dossier non trouvé' });
        return;
    }
    res.json(dossier);
});
app.put('/api/dossiers/:numero', authenticateAuth, function (req, res) {
    var dossier = DOSSIERS.find(function (d) { return d.numero === req.params.numero; });
    if (!dossier) {
        res.status(404).json({ error: 'Dossier non trouvé' });
        return;
    }
    var updates = req.body || {};
    res.json({ success: true, message: 'Dossier mis à jour' });
});
app.post('/api/dossiers/:numero/remise', authenticateAuth, function (req, res) {
    var dossier = DOSSIERS.find(function (d) { return d.numero === req.params.numero; });
    if (!dossier) {
        res.status(404).json({ error: 'Dossier non trouvé' });
        return;
    }
    res.json({ success: true, message: 'Dossier remis avec succès' });
});
app.post('/api/dossiers/:numero', authenticateAuth, function (req, res) {
    var dossier = DOSSIERS.find(function (d) { return d.numero === req.params.numero; });
    if (!dossier) {
        res.status(404).json({ error: 'Dossier non trouvé' });
        return;
    }
    res.json({ success: true, message: 'Dossier enregistré' });
});
// Start server
var PORT = process.env.PORT || 8081;
app.listen(PORT, function () {
    console.log('Server running on port ' + PORT);
});
module.exports = app;
