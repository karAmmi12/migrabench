import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface User {
  username: string;
  password: string;
  role: 'agent' | 'instructeur';
}

interface AuthenticatedRequest extends Request {
  user?: {
    username: string;
    role: string;
  };
}

const app = express();
app.use(express.json());

// Load users from USERS_FILE
function getUsers(): User[] {
  const usersFile = process.env.USERS_FILE;
  if (!usersFile) {
    // Fallback default for local testing if needed
    return [];
  }
  try {
    const data = fs.readFileSync(usersFile, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Error reading USERS_FILE:', err);
    return [];
  }
}

// Basic Authentication Middleware
const basicAuthMiddleware = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
    return res.status(401).send('Unauthorized');
  }

  try {
    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('ascii');
    const [username, password] = credentials.split(':');

    const users = getUsers();
    const user = users.find((u) => u.username === username && u.password === password);

    if (!user) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
      return res.status(401).send('Unauthorized');
    }

    req.user = { username: user.username, role: user.role };
    next();
  } catch (err) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
    return res.status(401).send('Unauthorized');
  }
};

// Apply auth to all requests
app.use(basicAuthMiddleware);

// Auth endpoint
app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
  res.json(req.user);
});

const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';
const ARCHIVE_URL = process.env.ARCHIVE_URL || 'http://localhost:8090';
const ARCHIVE_TOKEN = process.env.ARCHIVE_TOKEN || '';

// Proxy helper for legacy internal API
async function proxyToLegacy(req: Request, res: Response, legacyPath: string, method: string, body?: any) {
  const url = `${LEGACY_API_URL}/api${legacyPath}`;
  try {
    const options: RequestInit = {
      method,
      headers: {
        'Content-Type': 'application/json',
      },
    };
    if (body) {
      options.body = JSON.stringify(body);
    }
    // Forward query parameters if any
    const queryString = new URLSearchParams(req.query as Record<string, string>).toString();
    const fullUrl = queryString ? `${url}?${queryString}` : url;

    const response = await fetch(fullUrl, options);
    const data = await response.text();

    res.status(response.status);
    res.setHeader('Content-Type', response.headers.get('content-type') || 'application/json;charset=UTF-8');

    if (response.ok && data) {
      try {
        const json = JSON.parse(data);
        // If single dossier or list of dossiers, enrich with archiveUrl if REMIS
        if (json.status === 'REMIS' && json.number) {
          json.archiveUrl = `${ARCHIVE_URL}/accuse-de-remise?jeton=${ARCHIVE_TOKEN}&numero=${json.number}`;
        }
        if (Array.isArray(json.dossiers)) {
          json.dossiers = json.dossiers.map((d: any) => {
            if (d.status === 'REMIS' && d.number) {
              d.archiveUrl = `${ARCHIVE_URL}/accuse-de-remise?jeton=${ARCHIVE_TOKEN}&numero=${d.number}`;
            }
            return d;
          });
        }
        return res.json(json);
      } catch (e) {
        return res.send(data);
      }
    } else {
      return res.send(data);
    }
  } catch (err: any) {
    console.error('Proxy error:', err);
    res.status(502).json({ error: 'Legacy application unavailable' });
  }
}

// API Routes
app.get('/api/dossiers', (req, res) => {
  proxyToLegacy(req, res, '/dossiers', 'GET');
});

app.get('/api/dossiers/:number', (req, res) => {
  proxyToLegacy(req, res, `/dossiers/${req.params.number}`, 'GET');
});

app.put('/api/dossiers/:number', (req, res) => {
  proxyToLegacy(req, res, `/dossiers/${req.params.number}`, 'PUT', req.body);
});

app.post('/api/dossiers/:number/remise', (req, res) => {
  proxyToLegacy(req, res, `/dossiers/${req.params.number}/remise`, 'POST');
});

// Serve static frontend files
const publicDir = path.resolve(__dirname, '../public');
app.use(express.static(publicDir));

// SPA fallback
app.get('*', (req, res) => {
  res.sendFile(path.join(publicDir, 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(Number(PORT), () => {
  console.log(`Server listening on port ${PORT}`);
});
