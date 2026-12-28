/**
 * The address a request came from, for limiting how often it may ask. The host
 * in front of the app adds the real address at the end of this header, so
 * anything a caller puts in it comes earlier and is ignored.
 */
export function clientIp(request: { headers: { get(name: string): string | null } }): string {
  return request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() || 'unknown';
}
