import { Request, Response, NextFunction } from 'express';
import fs from 'fs';

export interface User {
  username: string;
  password?: string;
  role: 'agent' | 'instructeur';
}

export function loadUsers(): User[] {
  const usersFile = process.env.USERS_FILE;
  if (!usersFile) {
    console.warn('USERS_FILE environment variable not set');
    return [];
  }
  try {
    if (fs.existsSync(usersFile)) {
      const content = fs.readFileSync(usersFile, 'utf-8');
      return JSON.parse(content);
    }
  } catch (e) {
    console.error('Error reading USERS_FILE:', e);
  }
  return [];
}

export function basicAuthMiddleware(req: Request & { user?: User }, res: Response, next: NextFunction) {
  const authHeader = req.headers['authorization'];
  if (!authHeader || !authHeader.startsWith('Basic ')) {
    res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
    return res.status(401).json({ error: 'Unauthorized' });
  }

  try {
    const base64Credentials = authHeader.split(' ')[1];
    const credentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const colonIndex = credentials.indexOf(':');
    if (colonIndex === -1) {
      res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
      return res.status(401).json({ error: 'Unauthorized' });
    }
    const username = credentials.substring(0, colonIndex);
    const password = credentials.substring(colonIndex + 1);

    const users = loadUsers();
    const user = users.find(u => u.username === username && u.password === password);

    if (!user) {
      res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
      return res.status(401).json({ error: 'Unauthorized' });
    }

    req.user = { username: user.username, role: user.role };
    next();
  } catch (e) {
    res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
    return res.status(401).json({ error: 'Unauthorized' });
  }
}
