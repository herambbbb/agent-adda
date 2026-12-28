// Saves a signed-in hub as the sample that /sample shows. Fill an empty test
// hub with made-up data first: everything in it becomes public.
//   HUB=http://localhost:3000 COOKIE='...' node scripts/sample.mjs
import { writeFileSync } from 'node:fs';

const { HUB = 'http://localhost:3000', COOKIE } = process.env;
if (!COOKIE) throw new Error('Set COOKIE to the cookie header of a signed-in browser');
const get = async (query) => {
  const res = await fetch(`${HUB}/api/hub/owner?${new URLSearchParams(query)}`, { headers: { cookie: COOKIE } });
  if (!res.ok) throw new Error(`${res.status}: ${await res.text()}`);
  return res.json();
};
const today = new Date();
today.setHours(0, 0, 0, 0);
const overview = await get({ today: today.toISOString() });
overview.spaces = overview.spaces.filter((s) => !s.archived_at);
const pages = [];
for (const s of overview.spaces) {
  const { items } = await get({ items: s.id, stages: s.stages.map((x) => x.id).join(','), limit: '200' });
  for (const { id } of items) pages.push(await get({ item: id }));
}
writeFileSync(new URL('../apps/web/lib/hub/sample.json', import.meta.url), `${JSON.stringify({ at: new Date().toISOString(), overview, pages })}\n`);
console.log(`${overview.spaces.length} spaces, ${pages.length} items`);
