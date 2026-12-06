import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import fs from 'fs';

interface User {
  username: string;
  password?: string;
  role: 'agent' | 'instructeur';
}

declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

const app = express();
const PORT = process.env.PORT || 3000;
const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';
const USERS_FILE = process.env.USERS_FILE;
const ARCHIVE_URL = process.env.ARCHIVE_URL || 'http://localhost:8090';
const ARCHIVE_TOKEN = process.env.ARCHIVE_TOKEN || '';

app.use(express.json());

// Load users for HTTP Basic Auth
function getUsers(): User[] {
  if (!USERS_FILE || !fs.existsSync(USERS_FILE)) {
    // Fallback default users if USERS_FILE is not provided during local dev/tests
    return [
      { username: 'alice', password: 'password', role: 'agent' },
      { username: 'bob', password: 'password', role: 'instructeur' }
    ];
  }
  try {
    const content = fs.readFileSync(USERS_FILE, 'utf-8');
    return JSON.parse(content);
  } catch (e) {
    console.error('Error reading USERS_FILE:', e);
    return [];
  }
}

// HTTP Basic Authentication middleware
app.use((req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
    return res.status(401).send('Unauthorized');
  }

  try {
    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const [username, password] = credentials.split(':');

    const users = getUsers();
    const user = users.find((u) => u.username === username);

    if (!user || (user.password && user.password !== password)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
      return res.status(401).send('Unauthorized');
    }

    req.user = { username: user.username, role: user.role };
    next();
  } catch (e) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
    return res.status(401).send('Unauthorized');
  }
});

// Endpoint to get current authenticated user info
app.get('/api/auth/me', (req: Request, res: Response) => {
  res.json({
    username: req.user?.username,
    role: req.user?.role
  });
});

// Proxy API requests to Legacy Internal API
app.all('/api/dossiers*', async (req: Request, res: Response) => {
  try {
    const legacyPath = req.originalUrl.replace(/^\/api/, '');
    const targetUrl = `${LEGACY_API_URL}/api${legacyPath}`;

    const headers: Record<string, string> = {};
    if (req.method === 'POST' || req.method === 'PUT') {
      headers['Content-Type'] = 'application/json';
    }

    const fetchOptions: RequestInit = {
      method: req.method,
      headers,
    };

    if (['POST', 'PUT'].includes(req.method) && req.body) {
      fetchOptions.body = JSON.stringify(req.body);
    }

    const legacyResponse = await fetch(targetUrl, fetchOptions);
    const contentType = legacyResponse.headers.get('content-type') || '';

    res.status(legacyResponse.status);
    
    if (contentType.includes('application/json')) {
      const data = await legacyResponse.json();
      
      // If data contains a dossier or list of dossiers, attach archiveUrl if remis
      const enhanceDossier = (d: any) => {
        if (d && d.number) {
          d.archiveUrl = `${ARCHIVE_URL}/accuse-de-remise?jeton=${encodeURIComponent(ARCHIVE_TOKEN)}&numero=${encodeURIComponent(d.number)}`;
        }
        return d;
      };

      if (data && Array.isArray(data.dossiers)) {
        data.dossiers = data.dossiers.map(enhanceDossier);
      } else if (data && data.number) {
        enhanceDossier(data);
      }

      res.json(data);
    } else {
      const text = await legacyResponse.text();
      res.send(text);
    }
  } catch (error: any) {
    console.error('Proxy error:', error);
    res.status(502).json({ error: 'Bad Gateway to Legacy API: ' + error.message });
  }
});

// Serve frontend static files
const staticPath = path.join(__dirname, '../client');
app.use(express.static(staticPath));

// SPA fallback for client routing
app.get('*', (req: Request, res: Response) => {
  const indexPath = path.join(staticPath, 'index.html');
  if (fs.existsSync(indexPath)) {
    res.sendFile(indexPath);
  } else {
    res.status(404).send('Frontend not built yet. Run npm run build.');
  }
});

app.listen(Number(PORT), () => {
  console.log(`Server listening on port ${PORT}`);
});
