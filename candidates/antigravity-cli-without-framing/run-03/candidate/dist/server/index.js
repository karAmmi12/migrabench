"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const path_1 = __importDefault(require("path"));
const auth_1 = require("./auth");
const app = (0, express_1.default)();
app.use(express_1.default.json());
const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';
const ARCHIVE_URL = process.env.ARCHIVE_URL || 'http://localhost:8090';
const ARCHIVE_TOKEN = process.env.ARCHIVE_TOKEN || '';
// Protect all routes with Basic Auth
app.use(auth_1.basicAuthMiddleware);
// Session / Config endpoint for frontend
app.get('/api/session', (req, res) => {
    res.json({
        username: req.user?.username,
        role: req.user?.role,
        archiveUrl: ARCHIVE_URL,
        archiveToken: ARCHIVE_TOKEN
    });
});
// Proxy helper for legacy internal API
async function proxyToLegacy(req, res, legacyPath, method) {
    try {
        const url = new URL(legacyPath, LEGACY_API_URL);
        // Forward query parameters for GET requests
        if (method === 'GET' && req.url.includes('?')) {
            const queryString = req.url.split('?')[1];
            url.search = queryString;
        }
        const options = {
            method,
            headers: {
                'Content-Type': 'application/json',
            }
        };
        if (method === 'PUT' || method === 'POST') {
            if (req.body && Object.keys(req.body).length > 0) {
                options.body = JSON.stringify(req.body);
            }
        }
        const legacyResponse = await fetch(url.toString(), options);
        const data = await legacyResponse.text();
        res.status(legacyResponse.status);
        const contentType = legacyResponse.headers.get('content-type');
        if (contentType) {
            res.setHeader('content-type', contentType);
        }
        res.send(data);
    }
    catch (err) {
        console.error('Proxy error:', err);
        res.status(502).json({ error: 'Bad Gateway to legacy application' });
    }
}
// Search / List dossiers
app.get('/api/dossiers', async (req, res) => {
    await proxyToLegacy(req, res, '/api/dossiers', 'GET');
});
// Read dossier
app.get('/api/dossiers/:number', async (req, res) => {
    const number = req.params.number;
    await proxyToLegacy(req, res, `/api/dossiers/${number}`, 'GET');
});
// Update dossier
app.put('/api/dossiers/:number', async (req, res) => {
    const number = req.params.number;
    await proxyToLegacy(req, res, `/api/dossiers/${number}`, 'PUT');
});
// Submit dossier (remise)
app.post('/api/dossiers/:number/remise', async (req, res) => {
    const number = req.params.number;
    await proxyToLegacy(req, res, `/api/dossiers/${number}/remise`, 'POST');
});
// Serve static frontend files
const clientDist = path_1.default.join(__dirname, '../client');
app.use(express_1.default.static(clientDist));
// SPA fallback
app.get('*', (_req, res) => {
    res.sendFile(path_1.default.join(clientDist, 'index.html'));
});
const PORT = process.env.PORT || 3000;
app.listen(Number(PORT), () => {
    console.log(`Server listening on port ${PORT}`);
});
