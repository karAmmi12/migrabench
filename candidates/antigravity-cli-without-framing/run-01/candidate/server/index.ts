import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { basicAuthMiddleware, User } from './auth.js';
import { proxyToLegacy } from './proxy.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Session endpoint to get current authenticated user
app.get('/api/session', basicAuthMiddleware, (req: Request & { user?: User }, res: Response) => {
  res.json({
    username: req.user?.username,
    role: req.user?.role
  });
});

// Archive config endpoint
app.get('/api/archive-config', basicAuthMiddleware, (req: Request, res: Response) => {
  res.json({
    archiveUrl: process.env.ARCHIVE_URL || 'http://localhost:8090',
    archiveToken: process.env.ARCHIVE_TOKEN || ''
  });
});

// Proxy all /api/dossiers requests to legacy API, with basic auth on our server side
app.all('/api/dossiers*', basicAuthMiddleware, proxyToLegacy);

// Serve static frontend build
const publicDir = path.resolve(__dirname, '../public');
app.use(express.static(publicDir));

// SPA fallback
app.get('*', (req: Request, res: Response) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

app.listen(Number(PORT), () => {
  console.log(`Server running on port ${PORT}`);
});
