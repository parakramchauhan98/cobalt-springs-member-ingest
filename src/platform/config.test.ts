import { describe, expect, it } from 'vitest';
import { loadApiKeys, loadConfig } from './config.ts';

const load = (DATABASE_URL: string) => () => loadConfig({ DATABASE_URL });

describe('database URL', () => {
  it.each([
    'postgresql://u:p@db.example/x?sslmode=verify-full&channel_binding=require',
    'postgresql://u:p@localhost:5432/x',
  ])('accepts %s', (url) => expect(load(url)).not.toThrow());

  it.each([
    'postgresql://u:hunter2@db.example/x',
    'postgresql://u:hunter2@db.example/x?sslmode=require',
    'postgresql://u:hunter2@db.example/x?sslmode=verify-full&sslmode=disable',
    'mysql://u:hunter2@localhost/x',
    'hunter2',
  ])('refuses %s without repeating it', (url) => {
    expect(load(url)).toThrow('DATABASE_URL (must be a postgres:// URL with sslmode=verify-full)');
    expect(load(url)).not.toThrow('hunter2');
  });
});

describe('API keys', () => {
  const [a, b] = ['a'.repeat(64), 'b'.repeat(64)];
  it('accepts two different generated keys', () => {
    expect(loadApiKeys({ API_KEY_READ: a, API_KEY_ADMIN: b })).toBeDefined();
  });
  it.each([
    [{ API_KEY_READ: a }, 'API_KEY_ADMIN (invalid_type)'],
    [{ API_KEY_READ: 'short', API_KEY_ADMIN: b }, 'API_KEY_READ (must come from'],
    [{ API_KEY_READ: a, API_KEY_ADMIN: a }, 'API_KEY_ADMIN (must differ'],
  ])('refuses %j', (env, message) => expect(() => loadApiKeys(env)).toThrow(message));
});
