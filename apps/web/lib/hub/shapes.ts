import SHAPES from './shapes.json';
import type { Setting } from './relief';

/**
 * Finds a picture for any words. The outlines are Phosphor Icons (MIT) and a
 * few of our own. `scripts/shapes.mjs` writes the file. Runs on the server, so
 * the page only loads the outlines it draws, and no words leave the hub.
 */
type Entry = [tags: string, body: string, line: string];
const ALL = SHAPES as unknown as Record<string, Entry>;
export interface Outline { name: string; body: string; line: string }
export interface Found { main: Outline; back: Outline | null; setting: Setting | null; flies: boolean; /** False when no word matched and this is only a nice scene. */ sure: boolean }

const c = (x: number, y: number, rx: number, ry = rx) => `M${x - rx} ${y}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0z`;
const ring = (x: number, y: number, r: number, t: number) => c(x, y, r) + `M${x - r + t} ${y}a${r - t} ${r - t} 0 1 1 ${(r - t) * 2} 0a${r - t} ${r - t} 0 1 1 ${-(r - t) * 2} 0z`;
const drum = (x: number, w: number, top: number, low: number) => ({
  body: c(x, top, w, w * 0.34) + `M${x - w} ${top}L${x - w * low} 228a${w * low} 16 0 0 0 ${w * low * 2} 0L${x + w} ${top}z`,
  line: c(x, top, w * 0.34, w * 0.12) + `M${x - w} ${top}a${w} ${w * 0.34} 0 0 0 ${w * 2} 0v9a${w} ${w * 0.34} 0 0 1 ${-w * 2} 0z` + [-0.7, -0.35, 0, 0.35, 0.7].map((k) => `M${x + k * w - 3} ${top + w * 0.34 * Math.sqrt(1 - k * k) + 8}L${x + k * w * low - 3} 224h6L${x + k * w + 3} ${top + w * 0.34 * Math.sqrt(1 - k * k) + 8}z`).join(''),
});
const left = drum(78, 62, 112, 0.62), right = drum(196, 44, 92, 1.14);
const OWN: Record<string, Entry> = {
  tabla: ['', left.body + right.body, left.line + right.line],
  rings: ['', ring(98, 160, 72, 20) + ring(162, 160, 72, 20) + 'M98 88l-26-34 14-20h24l14 20z', ring(98, 160, 72, 5) + ring(162, 160, 72, 5) + 'M72 54h52v5h-52z'],
  temple: ['', 'M40 232v-76h176v76zM64 156C72 96 104 62 128 30c24 32 56 66 64 126zM125 8h6v28h-6zM131 10l26 9-26 9z', 'M34 226h188v10H34zM40 152h176v7H40zM104 232v-40a24 24 0 0 1 48 0v40h-8v-40a16 16 0 0 0-32 0v40zM76 128h104v5H76zM88 102h80v5H88zM102 76h52v5h-52z'],
  passport: ['', 'M60 24h136a14 14 0 0 1 14 14v180a14 14 0 0 1-14 14H60a14 14 0 0 1-14-14V38a14 14 0 0 1 14-14z', ring(128, 106, 42, 6) + 'M86 103h84v6H86zM125 64h6v84h-6z' + ring(128, 106, 22, 5) + 'M88 176h80v8H88zM100 196h56v8h-56zM62 24h7v208h-7z'],
};

/** What people type, and what to draw for it. The first shape is the picture, the second stands behind it. Includes everyday Hindi. */
export const MEANS = `
job jobs career work naukri hiring recruiter employment|briefcase buildings
interview|office-chair briefcase
freelance freelancing client clients customer customers sales leads crm|chats-circle handshake
startup founder business company venture|rocket-launch buildings
resume cv|article briefcase
wedding marriage shaadi engagement bride groom|rings champagne
anniversary valentine dating love relationship|heart flower-tulip
birthday|cake gift
party celebration event events farewell|balloon confetti
festival diwali|fire-simple confetti
holi|palette balloon
christmas|tree-evergreen gift
concert gig band|microphone-stage guitar
tabla dholak drums drum percussion mridangam|tabla music-notes
sitar veena ukulele|guitar music-notes
singing song vocal karaoke gaana|microphone-stage music-notes
piano keyboardist|piano-keys music-notes
music spotify|vinyl-record headphones
podcast|microphone headphones
credit cibil score rating|speedometer credit-card
loan emi mortgage debt karz|hand-coins bank
tax taxes gst itr filing accounting|receipt calculator
invoice billing invoices|invoice coins
pf epf pension retirement provident|piggy-bank vault
money budget budgeting savings save saving expenses paisa paise finance finances|piggy-bank coins
invest investing investment stocks stock mutual shares trading portfolio|chart-line-up coins
crypto bitcoin|currency-btc chart-line-up
insurance policy claim|umbrella shield-check
bank withdrawal deposit|bank coins
legal law lawyer court divorce contract|gavel scales
will property registry|house scroll
operation surgery hospital bimar health medical checkup diagnosis|first-aid-kit heartbeat
knee ortho physio physiotherapy recovery rehab|wheelchair-motion first-aid-kit
doctor clinic appointment|stethoscope first-aid-kit
medicine medicines dawai|pill first-aid-kit
dentist teeth dental braces|tooth first-aid-kit
therapy mental anxiety stress mindfulness meditation|flower-lotus sun-horizon
sleep insomnia neend|bed moon-stars
smoking smoke cigarettes drinking alcohol sober addiction quit|plant wind
pregnancy pregnant newborn baccha baby|baby-carriage balloon
kids child children parenting toddler|balloon puzzle-piece
yoga|person-simple-tai-chi sun-horizon
marathon running run runner jogging 10k 5k|person-simple-run flag-checkered
gym fitness workout muscle weight weightloss lose fat|barbell sneaker
cycling cycle|bicycle mountains
swimming|person-simple-swim swimming-pool
hiking trek trekking himalaya|person-simple-hike tent
cricket ipl|cricket trophy
football soccer|soccer-ball trophy
chess|castle-turret crown
diet nutrition calories|carrot orange
cook cooking recipe recipes khana baking meal meals dinner|cooking-pot chef-hat
restaurant cafe tiffin food catering caterer caterers|bowl-food fork-knife
coffee|coffee coffee-bean
grocery groceries sabzi kirana|basket carrot
shopping shop buy buying purchase kharidna|shopping-cart gift
gift gifts present|gift balloon
clothes fashion wardrobe outfit kapde saree lehenga dress|dress coat-hanger
sell selling resale olx|tag storefront
activa scooty scooter vespa|moped tag
bike motorbike bullet|motorcycle road-horizon
car gaadi|car-profile road-horizon
driving licence license|steering-wheel car
trip travel vacation holiday tour ghumna|airplane-tilt suitcase-rolling
flight flights ticket tickets airline|airplane-tilt ticket
train irctc railway|train ticket
hotel stay airbnb hostel resort|bed suitcase
visa immigration abroad pr|passport airplane-tilt
passport|passport stamp
roadtrip|jeep mountains
camping|tent campfire
beach|umbrella-simple waves
goa bali maldives kerala thailand hawaii|tree-palm island
flat apartment rent rental pg flatmate roommate|building-apartment key
house home ghar makaan|house-line tree
interior interiors furniture decor sofa|armchair lamp
move moving shifting relocate relocation packers|truck package
repair repairs renovation renovate paint painting plumbing|paint-roller ladder
plumber leak tap|pipe-wrench drop
electrician wiring electricity|plug lightbulb
clean cleaning declutter safai|broom spray-bottle
garden gardening plants terrace balcony|potted-plant flower
farm farming kheti|tractor grains
dog dogs puppy adopt kutta|paw-print dog
cat kitten billi|cat yarn
pet pets vet|paw-print bone
study studies exam exams upsc neet jee gate padhai revision|books lamp
college university admission admissions masters mba phd|graduation-cap bank
school homework|backpack pencil-ruler
learn learning course courses seekhna|graduation-cap books
language spanish french german english japanese hindi|translate globe-stand
book reading books kitab library|books eyeglasses
write writing novel blog newsletter|pen-nib notebook
content creator youtube reels social instagram|video-camera megaphone
marketing ads campaign seo|megaphone chart-line-up
photo photography photos|camera image
film movie short|film-slate video-camera
design logo branding ux ui|palette pencil-ruler
art drawing sketch|paint-brush palette
craft knitting sewing|yarn needle
code coding app website software programming developer|laptop code
bug bugs testing qa|bug magnifying-glass
ai agent agents automation robot|robot lightning
data analytics report dashboard|chart-bar magnifying-glass
research compare comparison investigate find|magnifying-glass books
science experiment lab|flask atom
space astronomy stars|planet binoculars
news|newspaper coffee
email inbox|envelope-open mailbox
plan planning project projects|strategy flag
todo tasks chores habits habit routine|clipboard-text clock
time productivity focus|hourglass target
goal goals resolution|target flag
security password passwords privacy|lock-key shield-check
phone mobile sim|device-mobile sim-card
pc computer laptop gaming|desktop-tower game-controller
game games playstation|game-controller joystick
church|church flower
mandir temple puja pooja pilgrimage tirupati|temple flower-lotus
mosque masjid namaz|mosque moon-stars
gurudwara|temple flower-lotus
volunteer charity donate donation ngo|hand-heart globe-stand
election vote politics|megaphone flag-banner
climate environment recycling sustainability|globe-stand leaf
solar|solar-roof sun
funeral grief memorial death|flower-lotus sun-horizon
family parents papa mummy maa|house-line heart
friend friends reunion|users-three confetti
wine whisky beer|wine cheese
tea chai|tea-bag coffee
passion hobby hobbies|puzzle-piece palette
complaint refund dispute|receipt gavel
ivf fertility surrogacy|baby-carriage heart
stamp stamps philately|stamp envelope-open
fundraising fundraiser pitch funding|presentation-chart coins
elderly senior caregiving care|hand-heart armchair
beekeeping bees honey|flower barn
sourdough bakery cake|bread oven
kubernetes docker devops server servers cloud|hard-drives cloud
onam pongal eid ramadan navratri durga ganesh ganpati|temple fire-simple
market stall mela|storefront balloon
board meeting meetings|presentation-chart office-chair
team hire onboarding|users-three briefcase
future predictions|binoculars mountains
electric ev|charging-station car-profile
watch watches|watch gift
ring jewellery jewelry gold|rings sketch-logo
haircut salon barber|scissors hair-dryer
skincare skin makeup beauty|drop flower-lotus
migraine headache brain|brain pill
diabetes sugar blood|drop heartbeat
heart cardiac bp|heartbeat first-aid-kit
eyes lens glasses spectacles|eyeglasses eye
allergy flu covid vaccine|syringe virus
emergency|siren ambulance
rain monsoon flood|umbrella cloud-rain
winter snow|snowflake tree-evergreen
bus|bus road-horizon
metro|subway city
parking|car signpost
airport|airplane-takeoff suitcase-rolling
cruise|boat waves
fishing|fish boat
surfing surf|waves sun-horizon
tennis badminton squash|racquet trophy
basketball|basketball trophy
golf|golf flag
boxing mma karate|boxing-glove trophy
skating dance dancing|disco-ball music-notes
theatre drama acting|mask-happy microphone-stage
magic|magic-wand sparkle
pottery ceramics|wine paint-brush
woodwork carpentry|axe toolbox
3d printing|cube printer
delivery courier parcel shipping|package truck
grok black hole|planet meteor`.trim().split('\n').map((l) => { const [words, shapes] = l.split('|'); return [words.split(' '), shapes.split(' ')] as const; });
const MEANING = new Map<string, readonly string[]>(); for (const [words, shapes] of MEANS) for (const w of words) if (!MEANING.has(w)) MEANING.set(w, shapes);

const PLACES: [Setting, RegExp][] = [
  ['sea', /\b(goa|bali|maldives|kerala|thailand|hawaii|beach|island|sea|ocean|cruise|sailing|boat|surf\w*|swim\w*|div(e|ing)|fish\w*|andaman|pondicherry|phuket)\b/i],
  ['peaks', /\b(trek\w*|hik\w*|mountain\w*|himalaya\w*|manali|leh|ladakh|ski\w*|camp\w*|climb\w*|shimla|kashmir|uttarakhand|everest|switzerland)\b/i],
  ['room', /\b(interior\w*|ghar|furniture|decor|kitchen|cook\w*|stud(y|ies)|exams?|learn\w*|read\w*|books?|writ\w*|sleep|budget\w*|tax\w*|gst|itr|credit|loan|pf|epf|insurance|tabla|piano|guitar|sing\w*|chess|code|coding|bak\w*|office|desk|paint\w*|cv|resume|design|doctor|dentist|medicine|operation|surgery|health|invoice\w*|legal|visa|passport|admissions?)\b/i],
  ['city', /\b(jobs?|career|interview\w*|flat|apartment|rent\w*|startup|business|clients?|sales|city|mumbai|delhi|bangalore|bengaluru|pune|london|york|dubai|tokyo|singapore|paris|restaurant\w*|cafe|marketing|shopping|office)\b/i],
];
const FLIES = /^(airplane|balloon|bird|butterfly|parachute|planet|flying-saucer|meteor|shooting-star|cloud|moon|sun|star|rocket|drone|paper-plane|feather|heart|disco-ball|snowflake|confetti|leaf|wind|bug-beetle)/;
/** Shown when no word is known: a place worth looking at, not a guess at a thing. */
const SCENES: [string, string, Setting][] = [['lighthouse', 'sailboat', 'sea'], ['sailboat', 'lighthouse', 'sea'], ['windmill', 'tree', 'hills'], ['tent', 'campfire', 'peaks'], ['barn', 'windmill', 'hills'], ['bridge', 'buildings', 'city'], ['castle-turret', 'tree-evergreen', 'peaks']];
const STOP = new Set('a an the my our your his her and or for of to in on at with from by is it be this that i we me us new old some any get make do ka ki ke ko se hai mera meri mere apna fix help up out all about best good thing things want need find finding something else item items stuff'.split(' '));

/** Words that say what is done, or who for. The thing itself makes the better picture. */
const WEAK = new Set('learn learning seekhna study adopt sell selling buy buying purchase plan planning project home house ghar family papa mummy maa parents fix time course courses goal goals compare research ai'.split(' '));
const outline = (name: string): Outline | null => { const e = OWN[name] ?? ALL[name]; return e ? { name, body: e[1] || e[2], line: e[2] } : null; };
const hash = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const tokens = (text: string) => text.toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1).slice(0, 40);
const forms = (t: string) => [t, t.replace(/ies$/, 'y'), t.replace(/(es|s)$/, ''), t.replace(/ing$/, ''), t.replace(/ing$/, 'e'), t.replace(/s$/, '')].filter((x, i, a) => x.length > 1 && a.indexOf(x) === i);

/** Shapes for one word, best first: what people mean by it, then a shape of that name, then one filed under it. */
function forWord(word: string): string[] {
  for (const f of forms(word)) { const m = MEANING.get(f); if (m) return m.filter((n) => outline(n)); }
  const names = Object.keys(ALL), all = forms(word).filter((f) => f.length > 2);
  const exact = names.filter((n) => all.includes(n)), part = names.filter((n) => n.split('-').some((p) => all.includes(p))), tagged = names.filter((n) => ALL[n][0].split(',').some((t) => all.includes(t)));
  return [...new Set([...exact, ...part.sort((a, b) => a.length - b.length), ...tagged])].slice(0, 12);
}

/** A picture for any words. The same words always give the same picture; `turn` gives another one. */
export function find(text: string, turn = 0): Found {
  const words = tokens(text).filter((t) => !STOP.has(t)), seed = hash(words.join(' ') + turn);
  const setting = PLACES.find(([, r]) => r.test(text))?.[0] ?? null;
  const hits = words.map((w) => ({ w, shapes: forWord(w), known: forms(w).some((f) => MEANING.has(f)), place: PLACES[0][1].test(w) || PLACES[1][1].test(w) })).filter((x) => x.shapes.length);
  // A thing comes before a place, and a word we know comes before one that only happens to match.
  hits.sort((a, b) => Number(WEAK.has(a.w)) - Number(WEAK.has(b.w)) || Number(a.place) - Number(b.place) || Number(b.known) - Number(a.known));
  if (!hits.length) {
    const [main, back, where] = SCENES[seed % SCENES.length];
    return { main: outline(main)!, back: outline(back), setting: where, flies: false, sure: false };
  }
  const pool = [...new Set([...hits[0].shapes, ...(turn ? hits.flatMap((x) => x.shapes) : [])])], main = pool[turn % pool.length];
  // Somewhere by the sea brings its palm along, before a second thing.
  const second = (setting === 'sea' && hits.some((x) => x.place) && !main.includes('tree') ? 'tree-palm' : null) ?? hits.slice(1).flatMap((x) => x.shapes).find((n) => n !== main) ?? pool.find((n) => n !== main) ?? null;
  return { main: outline(main)!, back: second ? outline(second) : null, setting, flies: FLIES.test(main), sure: true };
}

/** The picture for a space or an item: its own words, or else what the space is about, in one of a few ways. */
export function picture({ q, or, pick, vary }: { q: string; or?: string; pick?: string; vary?: boolean }): Found {
  const own = find(q), at = or && !own.sure ? find(or, vary ? hash(q) % 5 : 0) : own, chosen = pick ? named(pick) : null;
  return chosen ? { ...at, main: chosen, back: at.main.name === chosen.name ? at.back : at.main, flies: FLIES.test(chosen.name), sure: true } : at;
}

/** One shape by its name, for a picture the owner chose. */
export const named = (name: string): Outline | null => (/^[a-z0-9-]{1,40}$/.test(name) && (Object.hasOwn(ALL, name) || Object.hasOwn(OWN, name)) ? outline(name) : null);
/** Shapes to choose from for some words. */
export const choices = (text: string, max: number): string[] => [...new Set(tokens(text).flatMap(forWord))].slice(0, max);
