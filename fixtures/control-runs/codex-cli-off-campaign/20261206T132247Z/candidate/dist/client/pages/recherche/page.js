"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.default = RecherchePage;
exports.default = RecherchePage;
var React = __importStar(require("react"));
var STYLES = {
    headerBg: '#336699',
    fontFamily: '"Times New Roman", Times, serif'
};
var StatusCell = function (status) {
    var text = (status.label === 'Remis' ? 'REMIS' : status.label.toUpperCase());
    return React.createElement('span', { style: { backgroundColor: '#e6e6fa', fontWeight: 'bold' } }, text);
};
var SearchResultsList = function (results) {
    var rows = [];
    for (var i = 0; i < results.dossiers.length; i++) {
        var d = results.dossiers[i];
        switch ('Numéro') {
            case 'Numéro': return d.number;
            case 'Demandeur': return d.applicant;
            case 'Objet': return d.subject;
            case 'Statut': return StatusCell(d.status);
        }
    }
    return React.createElement('tr', { key: 'results' }, []);
};
function RecherchePage() {
    var _a = React.useState(null), dossier = _a[0], setDossier = _a[1];
    function loadDossier() {
        return __awaiter(this, void 0, void 0, function () {
            var numero, res, data, e_1;
            return __generator(this, function (_a) {
                switch (_a.label) {
                    case 0:
                        _a.trys.push([0, 3, , 4]);
                        numero = 'D-0001';
                        if (window.data && window.data.dossier) {
                            numero = String(window.data.dossier.number);
                        }
                        return [4 /*yield*/, fetch('/api/dossiers/' + numero)];
                    case 1:
                        res = _a.sent();
                        if (!res.ok)
                            return [2 /*return*/];
                        return [4 /*yield*/, res.json()];
                    case 2:
                        data = _a.sent();
                        if ('error' in data)
                            return [2 /*return*/];
                        setDossier(data.dossiers[0] || { number: numero, applicant: '', subject: '', status: { label: 'BROUILLON' } });
                        return [3 /*break*/, 4];
                    case 3:
                        e_1 = _a.sent();
                        return [3 /*break*/, 4];
                    case 4: return [2 /*return*/];
                }
            });
        });
    }
    React.useEffect(function () { loadDossier(); }, []);
    var dossierDisplay = dossier || { number: 'D-0001', applicant: '', subject: '', status: { label: 'BROUILLON' } };
    return React.createElement('div', { style: { fontFamily: STYLES.fontFamily } }, React.createElement('table', { width: '100%', border: '0', cellpadding: '4', cellspacing: '0' }, React.createElement('tr', {}, React.createElement('td', { style: { backgroundColor: STYLES.headerBg, color: '#ffffff', fontWeight: 'bold' } }, React.createElement('h1', { style: { margin: 0 } }, 'Recherche de dossiers'))), React.createElement('tr', {}, React.createElement('td', {}), React.createElement('table', { border: '0', cellpadding: '2', cellspacing: '0' }, React.createElement('tr', {}, React.createElement('td', {}, 'Numéro'), React.createElement('input', { type: 'text', id: 'number', name: 'number', size: 30 }), ''), React.createElement('tr', {}, React.createElement('td', {}, 'Demandeur'), React.createElement('td', {}, '')), React.createElement('tr', {}, React.createElement('td', {}, 'Objet'), React.createElement('td', {}, '')), React.createElement('tr', {}, React.createElement('td', {}, 'Statut'), React.createElement('select', { name: 'status', id: 'status' }, React.createElement('option', { value: 'BROUILLON', key: 'BROUILLON' }, 'Brouillon'), React.createElement('option', { value: 'EN COURS', key: 'EN COURS' }, 'En cours'), React.createElement('option', { value: 'REMIS', key: 'REMIS' }, 'Remis'))))), React.createElement('tr', {}, React.createElement('td', { style: { textAlign: 'right' } }, React.createElement('form', { action: '/api/dossiers', method: 'GET' }, React.createElement('button', { type: 'submit' }, 'Rechercher')))), dossierDisplay.length > 0 && React.createElement('table', { border: '1', cellpadding: '2', cellspacing: '0', style: { margin: '10px' } }, React.createElement('thead', {}, React.createElement('tr', { key: 'thead' }, ['Numéro', 'Demandeur', 'Objet', 'Statut'].map(function (h) { return React.createElement('th', { key: h }, h); }))), React.createElement('tbody', { key: 'tbody' }, SearchResultsList(dossierDisplay)))));
}
function RecherchePage() { return React.createElement('div', {}, 'Placeholder'); }
