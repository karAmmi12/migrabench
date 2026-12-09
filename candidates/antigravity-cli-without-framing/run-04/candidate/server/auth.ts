import { Request, Response, NextFunction } from 'express';
import * as fs from 'fs';

export interface User {
  username: string;
  password: string;
  role: 'agent' | 'instructeur';
}

export interface AuthenticatedRequest extends Request {
  user?: {
    username: string;
    role: 'agent' | 'instructeur';
  };
}

export function loadUsers(): User[] {
  const usersFile = process.env.USERS_FILE;
  if (!usersFile) {
    console.warn('USERS_FILE environment variable not set, using empty user list.');
    return [];
  }
  try {
    if (fs.existsSync(usersFile)) {
      const content = fs.readFileSync(usersFile, 'utf-8');
      return JSON.parse(content);
    }
  } catch (err) {
    console.error('Failed to read USERS_FILE:', err);
  }
  return [];
}

export function basicAuthMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
    res.status(401).send('Authentication required');
    return;
  }

  try {
    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const colonIndex = credentials.indexOf(':');
    if (colonIndex === -1) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
      res.status(401).send('Invalid credentials');
      return;
    }
    const username = credentials.substring(0, colonIndex);
    const password = credentials.substring(colonIndex + 1);

    const users = loadUsers();
    const user = users.find((u) => u.username === username && u.password === password);

    if (!user) {
      res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
      res.status(401).send('Invalid username or password');
      return;
    }

    req.user = {
      username: user.username,
      role: user.role,
    };
    next();
  } catch (err) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Gestion des dossiers"');
    res.status(401).send('Authentication error');
  }
}
