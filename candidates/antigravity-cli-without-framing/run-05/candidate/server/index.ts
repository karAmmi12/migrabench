import express, { Request, Response, NextFunction } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface User {
  username: string;
  password?: string;
  role: 'agent' | 'instructeur';
}

const app = express();
app.use(express.json());

// Load users from USERS_FILE environment variable
function getUsers(): User[] {
  const usersFile = process.env.USERS_FILE;
  if (usersFile && fs.existsSync(usersFile)) {
    try {
      const data = fs.readFileSync(usersFile, 'utf-8');
      return JSON.parse(data);
    } catch (e) {
      console.error('Error reading USERS_FILE:', e);
    }
  }
  // Default users for local dev/testing if USERS_FILE not set
  return [
    { username: 'alice', password: 'password', role: 'agent' },
    { username: 'bob', password: 'password', role: 'instructeur' }
  ];
}

// Basic Auth Middleware
declare global {
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

const authMiddleware = (req: Request, res: Response, next: NextFunction) => {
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
    const user = users.find(u => u.username === username);

    if (!user || (user.password !== undefined && user.password !== password)) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
      return res.status(401).send('Unauthorized');
    }

    req.user = { username: user.username, role: user.role };
    next();
  } catch (e) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
    return res.status(401).send('Unauthorized');
  }
};

// Apply auth middleware to all routes except static assets if needed, but per brief:
// "Les rôles sont agent et instructeur. Authentification HTTP BASIC sans écran de connexion."
// So all requests require authentication.
app.use(authMiddleware);

// Auth endpoint / current user info
app.get('/api/auth/me', (req: Request, res: Response) => {
  res.json({
    username: req.user?.username,
    role: req.user?.role,
    archiveUrl: process.env.ARCHIVE_URL || 'http://localhost:8090',
    archiveToken: process.env.ARCHIVE_TOKEN || ''
  });
});

// Proxy API requests to legacy app
const LEGACY_API_URL = process.env.LEGACY_API_URL || 'http://localhost:8081';

app.use('/api', async (req: Request, res: Response) => {
  const targetUrl = `${LEGACY_API_URL}/api${req.url}`;
  try {
    const fetchOptions: RequestInit = {
      method: req.method,
      headers: {
        'Content-Type': 'application/json',
      },
    };

    if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
      fetchOptions.body = JSON.stringify(req.body);
    }

    const legacyResponse = await fetch(targetUrl, fetchOptions);
    const contentType = legacyResponse.headers.get('content-type') || '';
    
    res.status(legacyResponse.status);
    for (const [key, value] of legacyResponse.headers.entries()) {
      if (key.toLowerCase() !== 'transfer-encoding') {
        res.setHeader(key, value);
      }
    }

    const buffer = await legacyResponse.arrayBuffer();
    res.send(Buffer.from(buffer));
  } catch (error) {
    console.error('Error proxying to legacy API:', error);
    res.status(502).json({ error: 'Bad Gateway to Legacy API' });
  }
});

// Serve static frontend in production
const clientDistPath = path.join(__dirname, '../client');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req: Request, res: Response) => {
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const PORT = process.env.PORT || 3000;
app.listen(Number(PORT), () => {
  console.log(`Server listening on port ${PORT}`);
});
