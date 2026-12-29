import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { basicAuthMiddleware } from './auth.js';
import { apiRouter } from './api.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = process.env.PORT || 8080;

app.use(express.json());

// Apply Basic Auth to all /api routes except if needed, but brief says:
// "authentification BASIC avec les utilisateurs de USERS_FILE, sans écran de connexion."
// So all application access (including static files / UI / API) is guarded by BASIC auth.
app.use(basicAuthMiddleware);

// Mount API router
app.use('/api', apiRouter);

// Serve static frontend from dist/client
const staticPath = path.resolve(__dirname, '../client');
app.use(express.static(staticPath));

// SPA fallback for all non-api routes
app.get('*', (req, res) => {
  res.sendFile(path.join(staticPath, 'index.html'));
});

app.listen(Number(port), '0.0.0.0', () => {
  console.log(`Server listening on port ${port}`);
});
