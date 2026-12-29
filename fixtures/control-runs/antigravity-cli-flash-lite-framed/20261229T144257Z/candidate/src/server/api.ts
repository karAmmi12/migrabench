import { Router } from 'express';
import { AuthenticatedRequest } from './auth.js';

export const apiRouter = Router();

// Current user info
apiRouter.get('/me', (req: AuthenticatedRequest, res) => {
  if (!req.user) {
    return res.status(401).json({ error: 'Non authentifié' });
  }
  res.json(req.user);
});

// Config for archive link
apiRouter.get('/config', (req: AuthenticatedRequest, res) => {
  const archiveUrl = process.env.ARCHIVE_URL || 'http://localhost:8090';
  const archiveToken = process.env.ARCHIVE_TOKEN || '';
  res.json({
    archiveUrl,
    archiveToken,
  });
});

// Proxy /api/dossiers and /api/dossiers/* to LEGACY_API_URL
apiRouter.all('/dossiers*', async (req: AuthenticatedRequest, res) => {
  const legacyApiUrl = process.env.LEGACY_API_URL || 'http://localhost:8081';
  // req.url is e.g. /dossiers or /dossiers/D-0001 or /dossiers/D-0001/remise
  const targetUrl = `${legacyApiUrl}/api${req.url}`;

  try {
    const fetchOptions: RequestInit = {
      method: req.method,
      headers: {
        'Accept': 'application/json',
      },
    };

    if (['PUT', 'POST', 'PATCH'].includes(req.method) && req.body) {
      fetchOptions.headers = {
        ...(fetchOptions.headers as Record<string, string>),
        'Content-Type': 'application/json',
      };
      fetchOptions.body = JSON.stringify(req.body);
    }

    const legacyRes = await fetch(targetUrl, fetchOptions);
    const data = await legacyRes.json().catch(() => ({}));
    res.status(legacyRes.status).json(data);
  } catch (err: any) {
    res.status(502).json({ error: 'Erreur de communication avec l\'application legacy' });
  }
});
