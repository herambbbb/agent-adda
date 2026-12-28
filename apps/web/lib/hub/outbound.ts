import { lookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

/**
 * Requests to an address the owner typed in. The server can reach things the
 * internet cannot, so it only ever connects to public addresses. The check is
 * made on the address being connected to, not beforehand, so a name that
 * changes its answer in between gains nothing.
 */
const closed = new BlockList();
// Set aside by IANA: private, local, shared, documentation, test and multicast.
for (const range of ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3']) {
  const [from, bits] = range.split('/');
  closed.addSubnet(from, Number(bits), 'ipv4');
}
// All public IPv6 is in 2000::/3. Inside it, these carry an IPv4 address or are set aside.
const open6 = new BlockList();
open6.addSubnet('2000::', 3, 'ipv6');
for (const [from, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) closed.addSubnet(from, bits, 'ipv6');

export function isPublicAddress(ip: string): boolean {
  const kind = isIP(ip);
  if (kind === 4) return !closed.check(ip, 'ipv4');
  return kind === 6 && open6.check(ip, 'ipv6') && !closed.check(ip, 'ipv6');
}

/** Only for tests on one machine. */
const anywhere = () => process.env.ALLOW_PRIVATE_ADDRESSES === 'true';
const allowed = (ip: string) => anywhere() || isPublicAddress(ip);

function parse(address: string): URL | null {
  if (!URL.canParse(address)) return null;
  const url = new URL(address), host = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && anywhere())) return null;
  // A number is not looked up, so it is checked here.
  return isIP(host) && !allowed(host) ? null : url;
}

/** Every address the name has must be public. */
function publicLookup(host: string, options: object, done: (error: Error | null, found: LookupAddress[]) => void) {
  lookup(host, { ...options, all: true }, (error, found) => {
    if (error) return done(error, []);
    done(found.length && found.every((a) => allowed(a.address)) ? null : new Error('not a public address'), found);
  });
}

/** Whether the server would send to this address. */
export async function canSendTo(address: string): Promise<boolean> {
  const url = parse(address);
  if (!url) return false;
  const host = url.hostname.replace(/^\[|\]$/g, '');
  return !!isIP(host) || new Promise((resolve) => publicLookup(host, {}, (error) => resolve(!error)));
}

/** Sends a POST and returns the status. The answer's text is never read, and a redirect is not followed. */
export function post(address: string, body: string, headers: Record<string, string>, limitMs = 10_000): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = parse(address);
    if (!url) return reject(new Error('not a public https address'));
    const request = (url.protocol === 'https:' ? https : http).request(url, {
      method: 'POST',
      headers: { ...headers, 'content-length': Buffer.byteLength(body) },
      signal: AbortSignal.timeout(limitMs),
      lookup: (host, options, done) => publicLookup(host, options, (error, found) => {
        const reply = done as (error: Error | null, address: string | LookupAddress[], family?: number) => void;
        if (error || options.all) reply(error, found); else reply(null, found[0].address, found[0].family);
      }),
    }, (response) => {
      response.destroy();
      resolve(response.statusCode ?? 0);
    });
    request.on('error', reject);
    request.end(body);
  });
}
