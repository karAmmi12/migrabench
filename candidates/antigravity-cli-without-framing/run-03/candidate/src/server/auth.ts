import fs from 'fs';
import { Request, Response, NextFunction } from 'express';

export interface User {
  username: string;
  password?: string;
  role: 'agent' | 'instructeur';
}

let usersCache: User[] = [];

function loadUsers(): User[] {
  const usersFile = process.env.USERS_FILE;
  if (!usersFile) {
    console.warn('USERS_FILE environment variable not set. Defaulting to empty users list.');
    return [];
  }
  try {
    const data = fs.readFileSync(usersFile, 'utf-8');
    return JSON.parse(data);
  } catch (err) {
    console.error('Failed to read USERS_FILE:', err);
    return [];
  }
}

// Load users on startup
usersCache = loadUsers();

export interface AuthenticatedRequest extends Request {
  user?: User;
}

export function basicAuthMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
    return res.status(401).send('Unauthorized');
  }

  try {
    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const [username, password] = credentials.split(':');

    // Reload users if needed or use cache
    if (usersCache.length === 0) {
      usersCache = loadUsers();
    }

    const user = usersCache.find(u => u.username === username && u.password === password);
    if (!user) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
      return res.status(401).send('Unauthorized');
    }

    req.user = { username: user.username, role: user.role };
    next();
  } catch (err) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Dossiers"');
    return res.status(401).send('Unauthorized');
  }
}
