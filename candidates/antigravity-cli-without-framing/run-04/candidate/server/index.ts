import express, { Response } from 'express';
import * as path from 'path';
import { basicAuthMiddleware, AuthenticatedRequest } from './auth';

const app = express();
app.use(express.json());

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';
const ARCHIVE_URL = process.env.ARCHIVE_URL || 'http://localhost:8090/accuse-de-remise';
const ARCHIVE_TOKEN = process.env.ARCHIVE_TOKEN || '';

// Current user endpoint
app.get('/api/me', basicAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  res.json(req.user);
});

// Proxy API requests to legacy internal API
app.all('/api/dossiers*', basicAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const subPath = req.originalUrl.replace(/^\/api/, '');
    const targetUrl = `${LEGACY_API_URL}/api${subPath}`;

    const headers: Record<string, string> = {};
    if (req.headers['content-type']) {
      headers['content-type'] = req.headers['content-type'] as string;
    }

    const fetchOptions: RequestInit = {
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
    } else {
      const text = await legacyResponse.text();
      res.send(text);
    }
  } catch (err: any) {
    console.error('API proxy error:', err);
    res.status(500).json({ error: 'Internal server error communicating with legacy backend' });
  }
});

// Archive proxy endpoint
app.get('/api/dossiers/:number/archive', basicAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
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
  } catch (err: any) {
    console.error('Archive proxy error:', err);
    res.status(500).send('Error accessing archive service');
  }
});

// Serve frontend static files
const publicDir = path.join(__dirname, '../public');
app.use(express.static(publicDir));

// Fallback to index.html for SPA client-side routing
app.get('*', basicAuthMiddleware, (req: AuthenticatedRequest, res: Response) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`Server layer listening on port ${port}`);
});
