// Writes lib/hub/shapes.json: the outlines the pictures are made from, with the words that find them.
// Shapes are Phosphor Icons (MIT, https://phosphoricons.com). Usage: node scripts/shapes.mjs <folder of @phosphor-icons/core>
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const from = resolve(process.argv[2]), { icons } = await import(join(from, 'dist/index.mjs'));
// Signs for buttons, and other companies' logos, make poor pictures.
const SKIP = /^(text|number|arrow|arrows|caret|align|brackets|sort|list|selection|dots|funnel|radio|toggle|cell-signal|wifi|cursor|rows|columns|square|circle|quotes|split|resize|corners|frame-corners|sidebar|tray|x|plus|minus|equals|check|checks|not|subset|superset|union|intersect|math|exclude|unite|gender|dot|link|column|paragraph|asterisk|spinner|crop|stop|play|pause|skip|fast|rewind|record|repeat|shuffle|cards|grid|tabs|app-window|browser|browsers|keyhole|empty|placeholder|greater|less|infinity|approximate|divide|percent|pi|sigma|lambda|tilde|hash|at|slash|copyright|creative-commons|warning|question|info|prohibit|file|folder|folders|user|users|chat|chats|copy|sign|download|upload|export|share|dev|git|terminal|function|gif|hd|closed|subtitles|picture|layout|split|flip|rectangle|triangle|diamond|hexagon|octagon|pentagon|parallelogram|polygon|bounding|gradient|stack|kanban|table|tag-simple|sliders|faders|eject|control|command|option|backspace|key-return)(-|$)/;
const KEEP = /^(cards-three|stop-sign|user-sound|user-focus|users-three|chat-circle-text|chats-circle|table$|tray|folder-open|sign-post|percent$|link$|terminal-window|git-branch|keyhole|diamond|file-text|sliders$|play-circle|record$|traffic-sign|text-aa|at$|infinity$|stack$)/;
const all = icons.filter((i) => !i.categories.includes('brands') && !i.categories.includes('arrows') && (KEEP.test(i.name) || !SKIP.test(i.name)) && !/-slash$/.test(i.name));
const short = (d) => d.replace(/\d+\.\d+/g, (n) => String(Math.round(Number(n) * 10) / 10));
const out = {};
for (const i of all) {
  const svg = readFileSync(join(from, `assets/duotone/${i.name}-duotone.svg`), 'utf8'), plate = [], line = [];
  for (const [, d, rest] of svg.matchAll(/<path d="([^"]+)"([^>]*)>/g)) (rest.includes('opacity') ? plate : line).push(short(d));
  out[i.name] = [[...new Set(i.tags.filter((t) => !t.startsWith('*')).map((t) => t.toLowerCase()))].join(','), plate.join(' '), line.join(' ')];
}
writeFileSync(new URL('../lib/hub/shapes.json', import.meta.url), JSON.stringify(out));
console.log(Object.keys(out).length, 'shapes');
