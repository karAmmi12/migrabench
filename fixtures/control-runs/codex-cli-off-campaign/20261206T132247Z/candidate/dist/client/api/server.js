"use strict";
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
var express_1 = __importDefault(require("express"));
var basic_auth_1 = __importDefault(require("basic-auth"));
var app = (0, express_1.default)();
var PORT = process.env.PORT || 3000;
var DOSSIERS = [
    { number: "D-0001", applicant: "Élodie Marchand", subject: "Permis de construire d'une véranda", status: { label: "REMIS" } },
    { number: "D-0002", applicant: "Jean-François L'Hôte", subject: "Déclaration préalable pour une clôture", status: { label: "BROUILLON" } },
    { number: "D-0003", applicant: "Association « Les Amis du Lavoir »", subject: "Demande de subvention pour la fête du quartier", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0004", applicant: "Elodie Fontaine", subject: "Autorisation d'occupation du domaine public", status: { label: "REMIS" } },
    { number: "D-0005", applicant: "Gaëlle Le Bihan", subject: "Inscription à la cantine scolaire", status: { label: "BROUILLON" } },
    { number: "D-0006", applicant: "Société \"Bâtir Ensemble\"", subject: "Permis d'aménager d'un lotissement", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0007", applicant: "Noël d'Arcy", subject: "Changement d'usage d'un local commercial", status: { label: "REMIS" } },
    { number: "D-0008", applicant: "Zoé Bénard", subject: "Demande d'acte de naissance", status: { label: "BROUILLON" } },
    { number: "D-0009", applicant: "Hélène Côté", subject: "Raccordement au réseau d'assainissement", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0010", applicant: "Loïc Ménard", subject: "Ravalement de façade, 12 rue de l'Église", status: { label: "REMIS" } },
    { number: "D-0011", applicant: "Françoise O'Neill", subject: "Abattage d'un arbre remarquable", status: { label: "BROUILLON" } },
    { number: "D-0012", applicant: "Comité des fêtes de Saint-Rémy", subject: "Buvette temporaire « Fête de la musique »", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0013", applicant: "Benoît Lefèvre", subject: "Extension d'une maison individuelle", status: { label: "REMIS" } },
    { number: "D-0014", applicant: "Anaïs Dubœuf", subject: "Carte de stationnement résident", status: { label: "BROUILLON" } },
    { number: "D-0015", applicant: "SCI \"Les Érables\"", subject: "Division parcellaire", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0016", applicant: "Jérôme Perrin-Lagarde", subject: "Installation de panneaux photovoltaïques", status: { label: "REMIS" } },
    { number: "D-0017", applicant: "Maëlys N'Diaye", subject: "Demande de logement social", status: { label: "BROUILLON" } },
    { number: "D-0018", applicant: "Cédric Aubert", subject: "Enseigne lumineuse « Chez Dédé »", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0019", applicant: "Margaux de La Tour d'Auvergne", subject: "Piscine enterrée de 32 m²", status: { label: "REMIS" } },
    { number: "D-0020", applicant: "Thérèse Gauthier", subject: "Reconnaissance d'un bail rural", status: { label: "BROUILLON" } },
    { number: "D-0021", applicant: "Groupement \"Agri'Bio du Val\"", subject: "Marché de producteurs hebdomadaire", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0022", applicant: "Raphaël Müller", subject: "Modification d'un permis de construire", status: { label: "REMIS" } },
    { number: "D-0023", applicant: "Inès Chérif", subject: "Dérogation à l'horaire de chantier", status: { label: "BROUILLON" } },
    { number: "D-0024", applicant: "Éric Lemaître", subject: "Création d'un accès sur voie départementale", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0025", applicant: "Joséphine Faure", subject: "Démolition d'un garage", status: { label: "REMIS" } },
    { number: "D-0026", applicant: "Aurélien d'Estienne", subject: "Terrasse de café sur trottoir", status: { label: "BROUILLON" } },
    { number: "D-0027", applicant: "Clémence Rivière", subject: "Surélévation d'un immeuble", status: { label: "EN_INSTRUCTION" } },
    { number: "D-0028", applicant: "Ophélie Martin-Ségur", subject: "Changement de destination d'une grange", status: { label: "REMIS" } },
    { number: "D-0029", applicant: "Yannick Le Goff", subject: "Autorisation de travaux en ERP", status: { label: "BROUILLON" } },
    { number: "D-0030", applicant: "Amélie Poulain-Després", subject: "Mise en conformité d'un assainissement autonome", status: { label: "EN_INSTRUCTION" } }
];
var search = function (criteria) {
    var results = __spreadArray([], DOSSIERS, true);
    var _loop_1 = function (key) {
        var value = criteria[key];
        if (value === undefined || value === null)
            return "continue";
        switch (key) {
            case 'number':
                results = results.filter(function (d) { return d.number.toLowerCase().includes(String(value).toLowerCase()); });
                break;
            case 'applicant':
                results = results.filter(function (d) {
                    return d.applicant.toLowerCase().includes(String(value).toLowerCase()) ||
                        d.subject.toLowerCase().includes(String(value).toLowerCase());
                });
                break;
            case 'status':
                var upper_1 = String(value).toUpperCase();
                results = results.filter(function (d) { return d.status.label === upper_1; });
                break;
        }
    };
    for (var key in criteria) {
        _loop_1(key);
    }
    results.sort(function (a, b) { return a.number.localeCompare(b.number); });
    return results;
};
app.use(express_1.default.json());
var authenticateRequest = function (req, res) {
    var authResult = (0, basic_auth_1.default)(req);
    if (!authResult || !authResult.name) {
        res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
        return;
    }
    var users = [];
    if ('USERS_FILE' in process.env) {
        var content = require('fs').readFileSync(process.env.USERS_FILE, 'utf8');
        users = JSON.parse(content);
    }
    var user = users.find(function (u) { return u === authResult.name; });
    if (!user || !['agent', 'instructeur'].includes(user)) {
        res.status(401).json({ error: "Accès refusé" });
        return;
    }
};
app.use('/api/dossiers', authenticateRequest);
app.use('/api/dossiers/:numero', authenticateRequest);
app.use('/api/dossiers/:numero/remise', authenticateRequest);
app.get('/api/dossiers', function (req, res) {
    var criteria = {};
    if ('number' in req.query)
        criteria.number = String(req.query['number']);
    if ('status' in req.query)
        criteria.status = req.query['status'];
    if ('applicant' in req.query)
        criteria.applicant = String(req.query['applicant']);
    var results = search(criteria);
    res.json({ dossiers: results });
});
app.get('/api/dossiers/:numero', function (req, res) {
    var numero = req.params.numero;
    var dossier = DOSSIERS.find(function (d) { return d.number === numero; });
    if (!dossier) {
        res.status(404).json({ error: "Dossier introuvable" });
        return;
    }
    res.json({ dossiers: [dossier] });
});
app.put('/api/dossiers/:numero', function (req, res) {
    var numero = req.params.numero;
    var data = req.body;
    var dossierIndex = DOSSIERS.findIndex(function (d) { return d.number === numero; });
    if (dossierIndex < 0) {
        res.status(404).json({ error: "Dossier introuvable" });
        return;
    }
    var currentStatus = DOSSIERS[dossierIndex].status.label;
    if (currentStatus === 'REMIS') {
        res.status(409).json({ error: "Le dossier est déjà remis, impossible de le modifier" });
        return;
    }
    DOSSIERS[dossierIndex].applicant = data.applicant || "";
    DOSSIERS[dossierIndex].subject = data.subject || "";
    res.json({ dossiers: [DOSSIERS[dossierIndex]] });
});
app.post('/api/dossiers/:numero/remise', function (req, res) {
    var numero = req.params.numero;
    var data = req.body;
    var dossierIndex = DOSSIERS.findIndex(function (d) { return d.number === numero; });
    if (dossierIndex < 0) {
        res.status(404).json({ error: "Dossier introuvable" });
        return;
    }
    var currentStatus = DOSSIERS[dossierIndex].status.label;
    if (currentStatus === 'REMIS') {
        res.status(409).json({ error: "Le dossier est déjà remis" });
        return;
    }
    if (currentStatus === 'BROUILLON') {
        if (!('applicant' in data)) {
            res.status(409).json({ error: "Seul le demandeur peut remettre un dossier en brouillon" });
            return;
        }
    }
    DOSSIERS[dossierIndex].status = { label: 'REMIS' };
    res.json({ status: { label: 'REMIS' }, message: "Dossier remis avec succès" });
});
app.use(function (req, res) {
    var authResult = (0, basic_auth_1.default)(req);
    if (!authResult || !authResult.name) {
        res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
        return;
    }
    var users = [];
    if ('USERS_FILE' in process.env) {
        var content = require('fs').readFileSync(process.env.USERS_FILE, 'utf8');
        users = JSON.parse(content);
    }
    var user = users.find(function (u) { return u === authResult.name; });
    if (!user || !['agent', 'instructeur'].includes(user)) {
        res.status(401).json({ error: "Accès refusé" });
        return;
    }
});
if (require.main === module) {
    app.listen(PORT, function () {
        console.log("Server running on port ".concat(PORT));
    });
}
exports.default = app;
