import React from 'react';
import './index.css';

function App() {
    return (
        <div id="root">
            <h1 style="background:#336699;color:#ffffff;text-align:center;">Dossier de Mairie</h1>
            <ul>
                <li><a href="/dossiers/recherche">Recherche de dossiers</a></li>
                <li><a href="/dossiers/fiche">Fiche dossier</a></li>
                <li><a href="/dossiers/remise">Remise du dossier</a></li>
            </ul>
            <p>Ceci est une application React/TypeScript remplaçant l'ancien Struts application.</p>
        </div>
    );
}

const root = document.getElementById('root');
if (!root) {
    root = document.createElement('div');
    root.id = 'root';
    document.body.appendChild(root);
}
React.render(<App />, root);
