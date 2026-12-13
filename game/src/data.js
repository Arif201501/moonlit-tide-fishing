// MOONLIT TIDE — pure data + catch model (shared by the game and the headless sim).
// The moon drives everything: tide height, current, which species feed, and when.

export const PHASES = ['dawn', 'day', 'dusk', 'night'];
export const PHASE_LABEL = { dawn: 'Dawn', day: 'Day', dusk: 'Dusk', night: 'Night' };
// World clock: one cast advances 1 hour. 24h cycle, tide period 12h (semi-diurnal).
export function phaseOf(hour) {
  const h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 8) return 'dawn';
  if (h >= 8 && h < 17) return 'day';
  if (h >= 17 && h < 20) return 'dusk';
  return 'night';
}
// Tide height -1..1; peaks shift with the moon's age so no two days fish alike.
export function tideAt(hour, moonAge) {
  return Math.sin(((hour + moonAge * 0.8) / 12) * Math.PI * 2 - Math.PI / 2);
}
export function tideTrend(hour, moonAge) {
  const d = tideAt(hour + 0.5, moonAge) - tideAt(hour - 0.5, moonAge);
  return d > 0.04 ? 'rising' : d < -0.04 ? 'falling' : 'slack';
}
export const MOON_NAMES = ['New Moon', 'Waxing Crescent', 'First Quarter', 'Waxing Gibbous',
  'Full Moon', 'Waning Gibbous', 'Last Quarter', 'Waning Crescent'];
export function moonName(age) { return MOON_NAMES[Math.floor(((age % 8) + 8) % 8)]; }
// Full/new moon = spring tides (strong current, rare fish stir); quarters = neap (calm).
export function tideStrength(moonAge) {
  const a = ((moonAge % 8) + 8) % 8;
  return 0.55 + 0.45 * Math.abs(Math.cos((a / 8) * Math.PI * 2));
}

export const SPOTS = [
  { id: 'lake', name: 'Mirror Lake Dock', depth: 4, current: 0.25,
    blurb: 'Still water, gentle current. Panfish feed at dawn and dusk.' },
  { id: 'river', name: 'Tidal River Mouth', depth: 7, current: 1.0,
    blurb: 'The tide pushes baitfish in and out. Current drags your bobber.' },
  { id: 'cliff', name: 'Mooncliff Shore', depth: 12, current: 0.6,
    blurb: 'Deep night water under the cliff. Big silhouettes on the sonar.' },
];

// trait = fight pattern: surge (bursts), dart (fast jerks), sinker (dives deep),
// floater (stays up, steady), smooth (even pull), mixed (everything).
// phases = when it feeds; tide = preferred tide ('high'|'low'|'any'); bait = bait group it loves.
export const SPECIES = [
  // Mirror Lake
  { id:'perch', name:'Sun Perch', spot:'lake', rarity:'common', trait:'smooth', phases:['dawn','day','dusk'], tide:'any', bait:'worm', kg:[0.1,0.6], price:6, hue:42 },
  { id:'bluegill', name:'Bluegill', spot:'lake', rarity:'common', trait:'dart', phases:['day','dusk'], tide:'any', bait:'worm', kg:[0.1,0.5], price:5, hue:205 },
  { id:'carp', name:'Mirror Carp', spot:'lake', rarity:'common', trait:'sinker', phases:['dawn','dusk','night'], tide:'any', bait:'dough', kg:[0.8,3.2], price:14, hue:32 },
  { id:'pike', name:'Reed Pike', spot:'lake', rarity:'rare', trait:'dart', phases:['dawn','dusk'], tide:'low', bait:'lure', kg:[1.2,4.5], price:34, hue:120 },
  { id:'catfish', name:'Whisker Catfish', spot:'lake', rarity:'rare', trait:'sinker', phases:['night'], tide:'any', bait:'dough', kg:[2,7], price:42, hue:260 },
  { id:'koi', name:'Moon Koi', spot:'lake', rarity:'epic', trait:'floater', phases:['night'], tide:'high', bait:'dough', kg:[1,2.4], price:120, hue:350 },
  { id:'levi', name:'Old Leviathan Carp', spot:'lake', rarity:'legendary', trait:'mixed', phases:['night'], tide:'high', bait:'dough', kg:[9,16], price:400, hue:48, boss:true },
  // River Mouth
  { id:'mullet', name:'Silver Mullet', spot:'river', rarity:'common', trait:'dart', phases:['dawn','day','dusk'], tide:'rising', bait:'worm', kg:[0.3,1.1], price:9, hue:200 },
  { id:'bream', name:'Estuary Bream', spot:'river', rarity:'common', trait:'smooth', phases:['day','dusk'], tide:'any', bait:'worm', kg:[0.4,1.6], price:12, hue:160 },
  { id:'eel', name:'Glass Eel', spot:'river', rarity:'common', trait:'mixed', phases:['night'], tide:'falling', bait:'worm', kg:[0.2,0.9], price:16, hue:180 },
  { id:'bass', name:'Striped Bass', spot:'river', rarity:'rare', trait:'surge', phases:['dawn','dusk'], tide:'rising', bait:'lure', kg:[1.5,5.5], price:48, hue:215 },
  { id:'sturgeon', name:'River Sturgeon', spot:'river', rarity:'rare', trait:'sinker', phases:['day','night'], tide:'high', bait:'dough', kg:[4,11], price:85, hue:90 },
  { id:'tarpon', name:'Silver Tarpon', spot:'river', rarity:'epic', trait:'surge', phases:['dawn','night'], tide:'rising', bait:'lure', kg:[6,14], price:180, hue:190 },
  { id:'king', name:'Tide King Salmon', spot:'river', rarity:'legendary', trait:'mixed', phases:['dawn'], tide:'rising', bait:'lure', kg:[8,18], price:450, hue:8, boss:true },
  // Mooncliff
  { id:'mackerel', name:'Moon Mackerel', spot:'cliff', rarity:'common', trait:'dart', phases:['dawn','dusk','night'], tide:'any', bait:'lure', kg:[0.3,1.0], price:11, hue:230 },
  { id:'rockfish', name:'Cliff Rockfish', spot:'cliff', rarity:'common', trait:'sinker', phases:['dawn','day','dusk','night'], tide:'low', bait:'worm', kg:[0.5,2.0], price:15, hue:18 },
  { id:'squid', name:'Lantern Squid', spot:'cliff', rarity:'common', trait:'floater', phases:['night'], tide:'any', bait:'lure', kg:[0.2,0.8], price:20, hue:290 },
  { id:'grouper', name:'Shadow Grouper', spot:'cliff', rarity:'rare', trait:'sinker', phases:['night'], tide:'low', bait:'dough', kg:[3,9], price:95, hue:270 },
  { id:'tuna', name:'Bluefin Tuna', spot:'cliff', rarity:'rare', trait:'surge', phases:['day'], tide:'high', bait:'lure', kg:[8,24], price:150, hue:222 },
  { id:'oarfish', name:'Oarfish of the Deep', spot:'cliff', rarity:'epic', trait:'floater', phases:['night'], tide:'high', bait:'lure', kg:[10,22], price:320, hue:330 },
  { id:'moonwhale', name:'Moonlit Whale Shark', spot:'cliff', rarity:'legendary', trait:'mixed', phases:['night'], tide:'high', bait:'dough', kg:[40,90], price:900, hue:245, boss:true },
];
export const RARITY_W = { common: 100, rare: 26, epic: 4, legendary: 0.32 };
export const BAITS = [
  { id: 'worm', name: 'Worm', price: 0, blurb: 'Reliable. Panfish and bottom feeders.' },
  { id: 'dough', name: 'Moon Dough', price: 60, blurb: 'Carp, catfish and deep giants love it.' },
  { id: 'lure', name: 'Silver Lure', price: 140, blurb: 'Predators strike it on the move.' },
];
export const GEAR = {
  rod:  [{ name: 'Bamboo Rod', price: 0 }, { name: 'Glass Rod', price: 90 }, { name: 'Carbon Rod', price: 260 }, { name: 'Moonwood Rod', price: 600 }],
  reel: [{ name: 'Hand Reel', price: 0 }, { name: 'Spinning Reel', price: 80 }, { name: 'Baitcaster', price: 240 }, { name: 'Tide Reel', price: 550 }],
  line: [{ name: 'Cotton Line', price: 0 }, { name: 'Nylon Line', price: 70 }, { name: 'Braided Line', price: 220 }, { name: 'Silverthread', price: 500 }],
};

// Weight of a species under current conditions. 0 = not feeding now.
export function speciesWeight(sp, ctx) {
  if (sp.spot !== ctx.spot) return 0;
  if (!sp.phases.includes(ctx.phase)) return 0;
  let w = RARITY_W[sp.rarity];
  const trend = tideTrend(ctx.hour, ctx.moonAge);
  const h = tideAt(ctx.hour, ctx.moonAge);
  if (sp.tide === 'high') w *= h > 0.25 ? 2.2 : h > -0.25 ? 0.7 : 0.15;
  else if (sp.tide === 'low') w *= h < -0.25 ? 2.2 : h < 0.25 ? 0.7 : 0.15;
  else if (sp.tide === 'rising') w *= trend === 'rising' ? 2.4 : trend === 'slack' ? 0.8 : 0.2;
  else if (sp.tide === 'falling') w *= trend === 'falling' ? 2.4 : trend === 'slack' ? 0.8 : 0.2;
  if (ctx.bait === sp.bait) w *= sp.rarity === 'common' ? 1.5 : 2.6;
  else if (sp.rarity !== 'common') w *= 0.35;
  // Spring tides (full/new moon) stir the rare ones; rain wakes everything a little.
  if (sp.rarity === 'epic' || sp.rarity === 'legendary') w *= 0.5 + tideStrength(ctx.moonAge);
  if (ctx.rain) w *= 1.25;
  if (ctx.castDepth !== undefined) { // deeper cast = bigger fish bias
    const deep = ctx.castDepth > 0.66, shallow = ctx.castDepth < 0.33;
    if (deep && (sp.rarity === 'rare' || sp.rarity === 'epic' || sp.rarity === 'legendary')) w *= 1.6;
    if (shallow && sp.rarity === 'common') w *= 1.4;
  }
  return w;
}

export function pickSpecies(ctx, rng) {
  const pool = SPECIES.map(sp => ({ sp, w: speciesWeight(sp, ctx) })).filter(x => x.w > 0);
  if (!pool.length) return null;
  const total = pool.reduce((s, x) => s + x.w, 0);
  let r = rng() * total;
  for (const x of pool) { r -= x.w; if (r <= 0) return x.sp; }
  return pool[pool.length - 1].sp;
}

export function rollWeight(sp, rng) {
  const t = Math.pow(rng(), 1.6); // most fish modest, trophies rare
  return +(sp.kg[0] + t * (sp.kg[1] - sp.kg[0])).toFixed(2);
}
export function fishValue(sp, kg) {
  const mid = (sp.kg[0] + sp.kg[1]) / 2;
  return Math.max(1, Math.round(sp.price * (0.55 + 0.45 * (kg / mid))));
}
// Fight strength 0..1 from rarity + size; drives stamina and surge power.
export function fightPower(sp, kg) {
  const base = { common: 0.22, rare: 0.45, epic: 0.68, legendary: 0.9 }[sp.rarity];
  const sizeT = (kg - sp.kg[0]) / Math.max(0.01, sp.kg[1] - sp.kg[0]);
  return Math.min(1, base + sizeT * 0.18);
}
export function hookWindowMs(sp) {
  return { common: 620, rare: 460, epic: 340, legendary: 270 }[sp.rarity];
}
