import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { ConnectorScope } from '@/lib/agent';

/** The small rules of signing in an app, which each step uses. */

export const SCOPES: readonly ConnectorScope[] = ['read', 'read-write'];
export const CODE_LIVES_MS = 60_000;
export const ACCESS_DAYS = 30;
export const REFRESH_DAYS = 90;
export const REFRESH_PREFIX = 'acr_';

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** An error in the form apps expect (RFC 6749). */
export const oauthError = (error: string, error_description: string, status = 400) =>
  Response.json({ error, error_description }, { status, headers: { 'cache-control': 'no-store' } });

/** For a fault on this side: the app should ask again and keep what it has. */
export function tryLater(what: string, why: string): Response {
  console.error(`[oauth] ${what}: ${why}`);
  const answer = oauthError('temporarily_unavailable', 'Try again in a moment', 503);
  answer.headers.set('Retry-After', '5');
  return answer;
}

export function tooMany(retryAfterMs = 1000): Response {
  const answer = oauthError('temporarily_unavailable', 'Too many requests', 429);
  answer.headers.set('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
  return answer;
}

/** What an app asked for: only reading unless it says more, and null for anything unknown. */
export function resolveScope(asked: string | null): ConnectorScope | null {
  const words = (asked ?? '').split(/\s+/).filter(Boolean);
  if (words.some((word) => !(SCOPES as readonly string[]).includes(word))) return null;
  return words.includes('read-write') ? 'read-write' : 'read';
}

/** PKCE: the app that started signing in is the one finishing it. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  const made = Buffer.from(createHash('sha256').update(verifier).digest('base64url')), wanted = Buffer.from(challenge);
  return made.length === wanted.length && timingSafeEqual(made, wanted);
}

const THIS_COMPUTER = ['localhost', '127.0.0.1', '[::1]'];

/** Keys may only be sent over https, or to a program on the owner's own computer. */
export function isSecureRedirectUri(address: string): boolean {
  if (!URL.canParse(address) || address.includes('#')) return false;
  const { protocol, hostname } = new URL(address);
  return protocol === 'https:' || (protocol === 'http:' && THIS_COMPUTER.includes(hostname));
}

const CLAUDE = ['claude.ai', 'claude.com'];

/** Who would receive the key, for the owner to judge. `verified` means the address itself proves which app it is. */
export function describeRedirectTarget(address: string): { host: string; verified: boolean; loopback: boolean } {
  if (!URL.canParse(address)) return { host: address, verified: false, loopback: false };
  const { protocol, hostname, host, port } = new URL(address);
  return { host, verified: protocol === 'https:' && !port && CLAUDE.includes(hostname), loopback: THIS_COMPUTER.includes(hostname) };
}

const dashed = (text: string, most: number) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, most).replace(/^-+|-+$/g, '');

/** A short name for the app, taken from where its key goes, because an app can call itself anything. */
export function connectorAppFor(address: string, appName: string | null): string {
  const { verified, loopback, host } = describeRedirectTarget(address);
  if (verified) return 'claude-ai';
  const source = loopback ? `local ${appName ?? ''}` : host;
  return `${dashed(source, 28) || 'app'}-${sha256(source).slice(0, 6)}`;
}

/** The agent's name: who allowed it, and which app. `apart` tells two owners with the same first part apart. */
export function connectorAgentNameFor(email: string, apart?: string, app = 'claude-ai'): string {
  return [dashed(email.split('@')[0], 50) || 'user', ...(apart ? [sha256(apart).slice(0, 8)] : []), app].join('-');
}
