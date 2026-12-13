// Headless balancing sim for MOONLIT TIDE. Imports the game's own catch model.
// Run: node tools/sim.mjs
import { SPECIES, SPOTS, phaseOf, pickSpecies, rollWeight, fishValue, speciesWeight } from '../game/src/data.js';

let seed = 20261213;
const rng = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
let fails = 0;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name} — ${detail}`); if (!ok) fails++; };

// 1) Every spot/phase/bait combo that should fish actually has a feeding pool,
//    and legendary rate with best bait in the right phase stays < 2% of casts.
let legBest = 0, legWorst = 0;
for (const spot of SPOTS) {
  for (let hour = 0; hour < 24; hour += 3) {
    for (const bait of ['worm', 'dough', 'lure']) {
      const ctx = { spot: spot.id, phase: phaseOf(hour), hour, moonAge: 4, bait, rain: false, castDepth: 0.8 };
      const pool = SPECIES.filter(sp => speciesWeight(sp, ctx) > 0);
      if (!pool.length) continue;
      let leg = 0; const N = 4000;
      for (let i = 0; i < N; i++) { const sp = pickSpecies(ctx, rng); if (sp?.rarity === 'legendary') leg++; }
      const rate = leg / N;
      if (rate > legWorst) legWorst = rate;
      if (rate > 0 && (legBest === 0 || rate < legBest)) legBest = rate;
    }
  }
}
check('legendary reachable but rare (<2% best case)', legWorst > 0 && legWorst < 0.02,
  `worst-case legendary rate ${(legWorst * 100).toFixed(2)}% of casts`);

// 2) A full day of sensible play: rotate spots, match bait to spot, ~24 casts/day.
let coins = 30, caught = 0, speciesSeen = new Set(), firstUpgradeAt = null, gearBought = 0;
const baitFor = { lake: 'worm', river: 'lure', cliff: 'lure' };
for (let cast = 0; cast < 240; cast++) {
  const hour = (18 + cast) % 24, moonAge = Math.floor(cast / 24) % 8;
  const spot = SPOTS[cast % 3];
  const ctx = { spot: spot.id, phase: phaseOf(hour), hour, moonAge, bait: baitFor[spot.id], rain: cast % 9 === 0, castDepth: 0.5 + rng() * 0.5 };
  const sp = pickSpecies(ctx, rng);
  if (!sp || rng() > 0.85) continue; // hook/fight losses: not every cast lands
  const kg = rollWeight(sp, rng);
  coins += fishValue(sp, kg); caught++; speciesSeen.add(sp.id);
  if (firstUpgradeAt === null && coins >= 30 + 70) firstUpgradeAt = caught;
  // spend on gear like a real player: line, reel, rod, then bait unlocks
  for (const price of [70, 80, 90, 60, 140, 220, 240, 260]) {
    if (gearBought < 8 && coins >= price + 40 && gearBought === [70,80,90,60,140,220,240,260].indexOf(price)) {
      coins -= price; gearBought++;
    }
  }
}
check('tier-1 upgrade affordable within ~10 catches', firstUpgradeAt !== null && firstUpgradeAt <= 12,
  `reached 100 coins after ${firstUpgradeAt} catches`);
check('variety over 240 casts', speciesSeen.size >= 12, `${speciesSeen.size}/21 species seen, ${caught} caught, ${coins} coins left after buying ${gearBought} gear/bait items`);

// 3) Fight model sanity (mirrors main.js constants): a player who releases on
//    surge never snaps; a player who holds forever always snaps.
function fightSim(releaseOnSurge, pw, trait) {
  let tension = 18, stamina = 55 + pw * 95, dist = 0.8, overT = 0;
  const surgeProfile = t => trait === 'surge' ? Math.max(0, Math.sin(t * 2.4)) ** 3
    : trait === 'dart' ? (Math.sin(t * 7) > 0.55 ? 0.9 : 0.08)
    : trait === 'sinker' ? 0.45 + 0.3 * Math.sin(t * 1.3)
    : trait === 'floater' ? 0.3 + 0.18 * Math.sin(t * 1.8 + 2)
    : trait === 'smooth' ? 0.38 + 0.12 * Math.sin(t * 1.1)
    : 0.18 + Math.max(0, Math.sin(t * 3.1) * Math.sin(t * 0.9)) ** 1.4;
  for (let t = 0; t < 120; t += 1 / 60) {
    const dt = 1 / 60;
    const tired = 1 - Math.max(0, stamina) / (55 + pw * 95);
    const surge = surgeProfile(t) * (1 - tired * 0.55);
    const holding = releaseOnSurge ? (surge < 0.55 && tension < 72) : true;
    if (holding) { dist -= dt * 0.19 * (1 - surge * 0.75); tension += dt * (13 + surge * 72 * pw); stamina -= dt * 7; }
    else { tension -= dt * 58; dist += dt * surge * 0.05 * pw; stamina -= dt * 1.6; }
    tension = Math.max(0, Math.min(115, tension));
    if (tension >= 100) { overT += dt; if (overT > 0.45) return 'snap'; } else overT = Math.max(0, overT - dt * 2);
    if (dist <= 0.02 || stamina <= 0) return 'landed';
    if (dist >= 1.12) return 'escaped';
  }
  return 'timeout';
}
for (const trait of ['surge', 'dart', 'sinker', 'floater', 'smooth', 'mixed']) {
  check(`smart play lands ${trait} (pw .8)`, fightSim(true, 0.8, trait) === 'landed', fightSim(true, 0.8, trait));
  check(`holding forever snaps vs ${trait} (pw .95)`, fightSim(false, 0.95, trait) === 'snap', fightSim(false, 0.95, trait));
}
check('smart play lands legendary (pw .95)', fightSim(true, 0.95, 'surge') === 'landed', fightSim(true, 0.95, 'surge'));

console.log(fails ? `\n${fails} FAILURES` : '\nALL SIM CHECKS PASS');
process.exit(fails ? 1 : 0);
