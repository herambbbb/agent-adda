import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const names: Record<string, string[]> = {};
vi.mock('node:dns', () => ({
  lookup: (host: string, _options: object, done: (error: Error | null, found?: { address: string; family: number }[]) => void) =>
    names[host] ? done(null, names[host].map((address) => ({ address, family: address.includes(':') ? 6 : 4 }))) : done(new Error('not found')),
}));
const { canSendTo, isPublicAddress, post } = await import('@/lib/hub/outbound');

beforeEach(() => { delete process.env.ALLOW_PRIVATE_ADDRESSES; for (const name in names) delete names[name]; });
afterEach(() => { delete process.env.ALLOW_PRIVATE_ADDRESSES; });

describe('which addresses are public', () => {
  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '2606:4700::1111', '2a00:1450:4001::1'])('%s is', (ip) => expect(isPublicAddress(ip)).toBe(true));
  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.100.100.100', '0.0.0.0', '224.0.0.1', '255.255.255.255',
    '::1', '::', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '2002:7f00:1::', '2001:db8::1', 'example.com', '',
  ])('%s is not', (ip) => expect(isPublicAddress(ip)).toBe(false));
});

describe('where the hub will send', () => {
  it('is a public https address', async () => {
    names['hooks.example'] = ['93.184.216.34', '2606:4700::1'];
    expect(await canSendTo('https://hooks.example/wake?x=1')).toBe(true);
    expect(await canSendTo('https://8.8.8.8/')).toBe(true);
  });

  it.each([
    'http://hooks.example/', 'ftp://hooks.example/', 'hooks.example', '', 'https://nowhere.example/', 'https://127.0.0.1/', 'https://[::1]/', 'https://[::ffff:127.0.0.1]/',
    'https://2130706433/', 'https://0x7f.1/', 'https://inside.example/', 'https://mixed.example/',
  ])('is not %s', async (address) => {
    Object.assign(names, { 'hooks.example': ['93.184.216.34'], 'inside.example': ['10.0.0.5'], 'mixed.example': ['93.184.216.34', '127.0.0.1'] });
    expect(await canSendTo(address)).toBe(false);
    if (!address.includes('hooks')) await expect(post(address, '{}', {})).rejects.toThrow();
  });
});

describe('sending', () => {
  const serve = (answer: http.RequestListener) => new Promise<{ at: string; stop: () => void }>((ready) => {
    const server = http.createServer(answer).listen(0, '127.0.0.1', () => ready({ at: `http://test.example:${(server.address() as AddressInfo).port}/`, stop: () => server.close() }));
  });

  it('passes on the text and the key, and does not follow a redirect', async () => {
    process.env.ALLOW_PRIVATE_ADDRESSES = 'true';
    names['test.example'] = ['127.0.0.1'];
    const seen: string[] = [];
    const { at, stop } = await serve((request, response) => {
      let text = '';
      request.on('data', (part) => { text += part; }).on('end', () => { seen.push(`${request.method} ${request.headers.authorization} ${text}`); response.writeHead(302, { location: '/again' }).end(); });
    });
    expect(await post(at, 'wake up', { authorization: 'Bearer k' })).toBe(302);
    expect(seen).toEqual(['POST Bearer k wake up']);
    stop();
  });

  it('gives up on a service that does not answer', async () => {
    process.env.ALLOW_PRIVATE_ADDRESSES = 'true';
    names['test.example'] = ['127.0.0.1'];
    const { at, stop } = await serve(() => undefined);
    await expect(post(at, '', {}, 50)).rejects.toThrow();
    stop();
  });

  it('checks the address it connects to, not one looked up earlier', async () => {
    names['moving.example'] = ['93.184.216.34'];
    expect(await canSendTo('https://moving.example/')).toBe(true);
    names['moving.example'] = ['127.0.0.1'];
    await expect(post('https://moving.example/', '', {})).rejects.toThrow('not a public address');
  });
});
