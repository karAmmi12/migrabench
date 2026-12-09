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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const path = __importStar(require("path"));
const auth_1 = require("./auth");
const app = (0, express_1.default)();
app.use(express_1.default.json());
const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';
const ARCHIVE_URL = process.env.ARCHIVE_URL || 'http://localhost:8090/accuse-de-remise';
const ARCHIVE_TOKEN = process.env.ARCHIVE_TOKEN || '';
// Current user endpoint
app.get('/api/me', auth_1.basicAuthMiddleware, (req, res) => {
    res.json(req.user);
});
// Proxy API requests to legacy internal API
app.all('/api/dossiers*', auth_1.basicAuthMiddleware, async (req, res) => {
    try {
        const subPath = req.originalUrl.replace(/^\/api/, '');
        const targetUrl = `${LEGACY_API_URL}/api${subPath}`;
        const headers = {};
        if (req.headers['content-type']) {
            headers['content-type'] = req.headers['content-type'];
        }
        const fetchOptions = {
            method: req.method,
            headers,
        };
        if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
            fetchOptions.body = JSON.stringify(req.body);
        }
        const legacyResponse = await fetch(targetUrl, fetchOptions);
        const contentType = legacyResponse.headers.get('content-type') || '';
        res.status(legacyResponse.status);
        legacyResponse.headers.forEach((value, key) => {
            if (key.toLowerCase() !== 'transfer-encoding' && key.toLowerCase() !== 'content-encoding') {
                res.setHeader(key, value);
            }
        });
        if (contentType.includes('application/json')) {
            const data = await legacyResponse.json();
            res.json(data);
        }
        else {
            const text = await legacyResponse.text();
            res.send(text);
        }
    }
    catch (err) {
        console.error('API proxy error:', err);
        res.status(500).json({ error: 'Internal server error communicating with legacy backend' });
    }
});
// Archive proxy endpoint
app.get('/api/dossiers/:number/archive', auth_1.basicAuthMiddleware, async (req, res) => {
    try {
        const number = req.params.number;
        const separator = ARCHIVE_URL.includes('?') ? '&' : '?';
        const targetUrl = `${ARCHIVE_URL}${separator}jeton=${encodeURIComponent(ARCHIVE_TOKEN)}&numero=${encodeURIComponent(number)}`;
        const archiveResponse = await fetch(targetUrl);
        res.status(archiveResponse.status);
        archiveResponse.headers.forEach((value, key) => {
            if (key.toLowerCase() !== 'transfer-encoding' && key.toLowerCase() !== 'content-encoding') {
                res.setHeader(key, value);
            }
        });
        const arrayBuffer = await archiveResponse.arrayBuffer();
        res.send(Buffer.from(arrayBuffer));
    }
    catch (err) {
        console.error('Archive proxy error:', err);
        res.status(500).send('Error accessing archive service');
    }
});
// Serve frontend static files
const publicDir = path.join(__dirname, '../public');
app.use(express_1.default.static(publicDir));
// Fallback to index.html for SPA client-side routing
app.get('*', auth_1.basicAuthMiddleware, (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
});
const port = process.env.PORT || 3000;
app.listen(port, () => {
    console.log(`Server layer listening on port ${port}`);
});
