import fs from 'fs';
export function basicAuthMiddleware(req, res, next) {
    const authHeader = req.headers['authorization'];
    if (!authHeader || !authHeader.startsWith('Basic ')) {
        res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
        return res.status(401).json({ error: 'Authentication required' });
    }
    try {
        const base64Credentials = authHeader.split(' ')[1];
        const credentials = Buffer.from(base64Credentials, 'base64').toString('ascii');
        const [username, password] = credentials.split(':');
        const usersFilePath = process.env.USERS_FILE;
        if (!usersFilePath || !fs.existsSync(usersFilePath)) {
            return res.status(500).json({ error: 'USERS_FILE not configured or missing' });
        }
        const fileContent = fs.readFileSync(usersFilePath, 'utf-8');
        const users = JSON.parse(fileContent);
        const user = users.find(u => u.username === username && u.password === password);
        if (!user) {
            res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
            return res.status(401).json({ error: 'Invalid credentials' });
        }
        req.user = {
            username: user.username,
            role: user.role,
        };
        next();
    }
    catch (err) {
        res.setHeader('WWW-Authenticate', 'Basic realm="dossiers"');
        return res.status(401).json({ error: 'Invalid authentication format' });
    }
}
