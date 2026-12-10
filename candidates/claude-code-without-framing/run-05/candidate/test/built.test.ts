import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AUTH, FakeLegacy } from './helpers.js';

/**
 * Lance l'application construite comme le fera l'hébergement
 * (`node dist/server/index.js`, configuration par l'environnement).
 * Ignoré tant que `npm run build` n'a pas été lancé.
 */
const built = existsSync('dist/server/index.js') && existsSync('dist/client/index.html');

describe.runIf(built)('application construite', () => {
  const legacy = new FakeLegacy();
  let child: ChildProcess;
  let base = '';
  let output = '';

  beforeAll(async () => {
    await legacy.start();
    const dir = mkdtempSync(path.join(tmpdir(), 'dossiers-built-'));
    const usersFile = path.join(dir, 'users.json');
    writeFileSync(usersFile, JSON.stringify([{ username: 'alice', password: 'secret-a', role: 'agent' }]));
    // Port libre pour PORT.
    const probe: Server = createServer();
    await new Promise<void>((r) => probe.listen(0, '127.0.0.1', r));
    const port = (probe.address() as AddressInfo).port;
    await new Promise((r) => probe.close(r));

    child = spawn('node', ['dist/server/index.js'], {
      env: {
        PATH: process.env.PATH,
        PORT: String(port),
        LEGACY_API_URL: legacy.url + '/',
        ARCHIVE_URL: 'http://127.0.0.1:1',
        ARCHIVE_TOKEN: 'x',
        USERS_FILE: usersFile,
      },
    });
    child.stdout!.on('data', (d) => (output += d));
    child.stderr!.on('data', (d) => (output += d));
    base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 100; i++) {
      try {
        await fetch(base);
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 50));
      }
    }
    throw new Error('Le serveur ne démarre pas : ' + output);
  });

  afterAll(async () => {
    child?.kill();
    await legacy.stop();
  });

  it('sert le front construit et l’API, derrière l’authentification', async () => {
    expect((await fetch(base)).status).toBe(401);
    const home = await fetch(base + '/', { headers: { Authorization: AUTH.agent } });
    expect(home.status).toBe(200);
    const html = await home.text();
    const asset = /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];
    expect(asset).toBeTruthy();
    const js = await fetch(base + asset, { headers: { Authorization: AUTH.agent } });
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toContain('javascript');
    const search = await fetch(base + '/api/recherche?status=REMIS', { headers: { Authorization: AUTH.agent } });
    expect(((await search.json()) as { rows: unknown[] }).rows).toHaveLength(10);
  });
});
