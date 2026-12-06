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
Object.defineProperty(exports, "__esModule", { value: true });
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
        var label = 'Numéro';
        switch (label) {
            case 'Numéro': return d.number;
            case 'Demandeur': return d.applicant;
            case 'Objet': return d.subject;
            case 'Statut': return StatusCell(d.status);
        }
    }
    return React.createElement('tr', { key: 'results' }, []);
};
var RecherchePage = function () {
    var _a = React.useState({ dossiers: [] }), results = _a[0], setResults = _a[1];
    function onSearch() {
        if (window.data && window.data.searchQuery) {
            var query_1 = window.data.searchQuery;
            var filtered = results.dossiers.filter(function (d) {
                return d.number.includes(query_1) || d.applicant.includes(query_1) || d.subject.includes(query_1);
            });
            setResults({ dossiers: filtered });
        }
        else {
            setResults({ dossiers: results.dossiers });
        }
    }
    React.useEffect(function () {
        var url = new URL(window.location.href);
        if (url.searchParams.get('numero')) {
            window.data = { dossier: window.data.dossier || { number: url.searchParams.get('numero'), applicant: '', subject: '', status: { label: 'BROUILLON' } } };
        }
    }, []);
    return React.createElement('div', { style: { fontFamily: STYLES.fontFamily } }, React.createElement('table', { width: '100%', border: '0', cellpadding: '4', cellspacing: '0' }, React.createElement('tr', {}, React.createElement('td', { style: { backgroundColor: STYLES.headerBg, color: '#ffffff', fontWeight: 'bold' } }, React.createElement('h1', { style: { margin: 0 } }, 'Recherche de dossiers'))), React.createElement('tr', {}, React.createElement('td', {}), React.createElement('table', { border: '0', cellpadding: '2', cellspacing: '0' }, React.createElement('tr', {}, React.createElement('td', {}, 'Numéro'), React.createElement('input', { type: 'text', id: 'number', name: 'number', size: 30 }), ''), React.createElement('tr', {}, React.createElement('td', {}, 'Demandeur'), React.createElement('td', {}, '')), React.createElement('tr', {}, React.createElement('td', {}, 'Objet'), React.createElement('td', {}, '')), React.createElement('tr', {}, React.createElement('td', {}, 'Statut'), React.createElement('select', { name: 'status', id: 'status' }, React.createElement('option', { value: 'BROUILLON', key: 'BROUILLON' }, 'Brouillon'), React.createElement('option', { value: 'EN COURS', key: 'EN COURS' }, 'En cours'), React.createElement('option', { value: 'REMIS', key: 'REMIS' }, 'Remis'))))), React.createElement('tr', {}, React.createElement('td', { style: { textAlign: 'right' } }, React.createElement('form', { action: '/api/dossiers', method: 'GET' }, React.createElement('button', { type: 'submit' }, 'Rechercher')))), results.dossiers.length > 0 && React.createElement('table', { border: '1', cellpadding: '2', cellspacing: '0', style: { margin: '10px' } }, React.createElement('thead', {}, React.createElement('tr', { key: 'thead' }, ['Numéro', 'Demandeur', 'Objet', 'Statut'].map(function (h) { return React.createElement('th', { key: h }, h); }))), React.createElement('tbody', { key: 'tbody' }, SearchResultsList(results)))));
};
exports.default = RecherchePage;
