import { describe, expect, it, vi } from 'vitest';
import { authenticate } from '../src/server/auth';
import { ConfigError, parseUsers } from '../src/server/config';
import { basic } from './harness';

describe('USERS_FILE', () => {
  it('lit les utilisateurs', () => {
    expect(parseUsers('[{"username":"a","password":"p","role":"agent"}]', 'f')).toEqual([
      { username: 'a', password: 'p', role: 'agent' },
    ]);
  });

  it('refuse un fichier qui n’est pas un tableau JSON', () => {
    expect(() => parseUsers('{}', 'f')).toThrow(ConfigError);
    expect(() => parseUsers('pas du json', 'f')).toThrow(ConfigError);
  });

  it('ignore une entrée inutilisable sans empêcher les autres', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const users = parseUsers('[{"username":"x"},{"username":"a","password":"p","role":"instructeur"}]', 'f');
    expect(users.map((u) => u.username)).toEqual(['a']);
    warn.mockRestore();
  });

  it('authentifie en UTF-8 comme en ISO-8859-1', () => {
    const users = parseUsers('[{"username":"zoé","password":"é:à","role":"agent"}]', 'f');
    expect(authenticate(users, basic('zoé', 'é:à'))?.username).toBe('zoé');
    const latin1 = `Basic ${Buffer.from('zoé:é:à', 'latin1').toString('base64')}`;
    expect(authenticate(users, latin1)?.username).toBe('zoé');
    expect(authenticate(users, basic('zoé', 'é:a'))).toBeNull();
  });
});
