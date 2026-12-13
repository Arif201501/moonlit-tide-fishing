// MOONLIT TIDE — the moon moves the tide, the tide moves the fish.
// One cast = one hour of world time. Read the tide chart and sonar, pick a spot
// and bait, cast, hook on the bite, and win the tension fight without snapping.
import { SPOTS, SPECIES, BAITS, GEAR, PHASE_LABEL, phaseOf, tideAt, tideTrend,
  tideStrength, moonName, speciesWeight, pickSpecies, rollWeight, fishValue,
  fightPower, hookWindowMs } from './data.js';

const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 960, H = 540;
const q = new URLSearchParams(location.search);
const SHOT = q.get('test') === '1' ? q.get('shot') : null;
let seed = Number(q.get('seed')) || (Date.now() % 2147483647);
function rng() { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }

// ---------- save ----------
const SAVE_KEY = 'moonlit-tide-v1';
const fresh = () => ({ coins: 30, spot: 0, bait: 'worm', baitsOwned: ['worm'],
  gear: { rod: 0, reel: 0, line: 0 }, hour: 18, moonAge: 4, day: 1,
  log: {}, caught: 0, bestKg: 0, questDay: 0, quest: null, questDone: false,
  muted: false, contrast: false, calm: false, seenTutorial: false, trophies: [] });
let S = fresh();
try { const raw = localStorage.getItem(SAVE_KEY); if (raw) S = { ...fresh(), ...JSON.parse(raw) }; } catch (e) { /* private mode */ }
function save() { if (SHOT) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(S)); } catch (e) {} }

// ---------- audio (procedural) ----------
let AC = null;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (AC && AC.state === 'suspended') AC.resume(); return AC; }
function tone(f, d, type = 'sine', g = 0.12, slide = 0) {
  if (S.muted) return; const ac = audio(); if (!ac) return;
  const o = ac.createOscillator(), gn = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, ac.currentTime);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), ac.currentTime + d);
  gn.gain.setValueAtTime(g, ac.currentTime);
  gn.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d);
  o.connect(gn).connect(ac.destination); o.start(); o.stop(ac.currentTime + d);
}
function noise(d = 0.25, g = 0.1, f = 900) {
  if (S.muted) return; const ac = audio(); if (!ac) return;
  const buf = ac.createBuffer(1, ac.sampleRate * d, ac.sampleRate);
  const ch = buf.getChannelData(0); for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
  const src = ac.createBufferSource(); src.buffer = buf;
  const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = f;
  const gn = ac.createGain(); gn.gain.value = g;
  src.connect(fl).connect(gn).connect(ac.destination); src.start();
}
const sfx = {
  cast: () => { tone(500, 0.35, 'sine', 0.05, -320); },
  splash: () => noise(0.3, 0.14, 700),
  nibble: () => tone(880, 0.07, 'triangle', 0.06),
  bite: () => { tone(1180, 0.16, 'triangle', 0.14); tone(1560, 0.2, 'triangle', 0.1); },
  reel: () => tone(1400 + Math.random() * 500, 0.03, 'square', 0.018),
  snap: () => { noise(0.18, 0.2, 2400); tone(220, 0.3, 'sawtooth', 0.08, -140); },
  catch: (rare) => { [523, 659, 784, rare ? 1046 : 880].forEach((f, i) => setTimeout(() => tone(f, 0.28, 'triangle', 0.12), i * 95)); },
  coin: () => { tone(1320, 0.09, 'square', 0.05); setTimeout(() => tone(1760, 0.16, 'square', 0.05), 70); },
  deny: () => tone(180, 0.18, 'square', 0.06),
};

// ---------- game state ----------
let mode = SHOT ? 'play' : 'menu'; let helpFrom = 'play'; // menu | play | log | shop | help
let paused = false;
let phase = 'idle'; // idle | charging | flying | waiting | bite | fight | caught | lost
let msg = '', msgT = 0;
let power = 0, powerDir = 1, angle = -0.7;
let bobber = { x: 0, y: 0, vx: 0, vy: 0, depth: 0 };
let waitT = 0, biteAt = 0, nibbleAt = 0, hooked = null, hookDeadline = 0;
let fight = null, catchCard = null, rain = false, weatherT = 0;
let ripples = [], particles = [], shadows = [], tGlobal = 0, ambT = 0;
let keys = {}, pointerDown = false;
const spot = () => SPOTS[S.spot];
const phaseName = () => phaseOf(S.hour);
const tide = () => tideAt(S.hour, S.moonAge);
const waterY = () => 356 - tide() * 26; // tide visibly raises/lowers the water
const dockX = 150, dockY = 330;

function say(m, t = 3.2) { msg = m; msgT = t; }
function conditions() {
  return { spot: spot().id, phase: phaseName(), hour: S.hour, moonAge: S.moonAge,
    bait: S.bait, rain, castDepth: bobber.depth };
}
function newQuest() {
  if (S.day % 2 === 0) { S.quest = { kind: 'weight', need: 12, got: 0, reward: 70 };
    S.questDay = S.day; S.questDone = false; return; }
  const pool = SPECIES.filter(sp => sp.rarity !== 'legendary');
  const target = pool[Math.floor(rng() * pool.length)];
  S.quest = { kind: 'species', species: target.id, need: target.rarity === 'common' ? 3 : 1, got: 0,
    reward: target.rarity === 'common' ? 45 : 90 };
  S.questDay = S.day; S.questDone = false;
}
if (S.questDay !== S.day || !S.quest) newQuest();

function advanceHour() {
  S.hour += 1;
  if (S.hour >= 24) { S.hour -= 24; S.day += 1; S.moonAge = (S.moonAge + 1) % 8; newQuest();
    say(`Day ${S.day} — ${moonName(S.moonAge)}. New daily quest!`, 4); }
  weatherT -= 1;
  if (weatherT <= 0) { rain = rng() < 0.22; weatherT = 4 + Math.floor(rng() * 5);
    if (rain) say('Rain moves in — fish feed a little bolder.', 3); }
  save();
}

// ---------- actions ----------
function press() {
  audio();
  if (mode === 'menu') { mode = 'play'; if (!S.seenTutorial) { mode = 'help'; helpFrom = 'play'; } return; }
  if (mode === 'help') { mode = 'play'; S.seenTutorial = true; save(); return; }
  if (mode !== 'play' || paused) return;
  if (phase === 'idle') { phase = 'charging'; power = 0; powerDir = 1; }
  else if (phase === 'bite') hookSet();
  else if (phase === 'waiting') { phase = 'idle'; hooked = null; say('You yanked too early — the fish bolted. Wait for BITE!', 3); sfx.splash(); }
  else if (phase === 'caught' || phase === 'lost') { phase = 'idle'; catchCard = null; }
}
function release() {
  if (mode !== 'play' || paused) return;
  if (phase === 'charging') doCast();
}
function doCast() {
  phase = 'flying';
  const sp = 260 + power * 560;
  bobber.x = dockX + 46; bobber.y = dockY - 58;
  bobber.vx = Math.cos(angle) * sp; bobber.vy = Math.sin(angle) * sp;
  bobber.depth = Math.min(1, power + S.gear.rod * 0.09);
  sfx.cast();
}
function landBobber() {
  phase = 'waiting';
  bobber.y = waterY();
  advanceHour();
  hooked = pickSpecies(conditions(), rng);
  const biteSpeed = rain ? 0.8 : 1;
  biteAt = (1.8 + rng() * 3.2) * biteSpeed;      // 1.8–5s, never a long wait
  nibbleAt = Math.max(0.7, biteAt - 0.55);        // telegraph ripple first
  waitT = 0;
  sfx.splash(); ripple(bobber.x, bobber.y, 26);
}
function hookSet() {
  if (!hooked) return;
  const kg = rollWeight(hooked, rng);
  const pw = fightPower(hooked, kg);
  fight = { sp: hooked, kg, pw, stamina: 55 + pw * 95, tension: 18, dist: Math.max(0.2, 0.35 + bobber.depth * 0.55 - S.gear.rod * 0.05),
    surgeT: 0, surge: 0, state: 'rest', stateT: 0.8 + rng() * 0.8, overT: 0, reelT: 0 };
  phase = 'fight';
  say(hooked.boss ? 'Something HUGE takes the bait!' : 'Hooked! Hold to reel — release when it surges.', 2.6);
  tone(300, 0.2, 'triangle', 0.12, 260);
}
function landFish() {
  const { sp, kg } = fight;
  const value = fishValue(sp, kg);
  S.coins += value; S.caught += 1; S.bestKg = Math.max(S.bestKg, kg);
  const prev = S.log[sp.id];
  const isNew = !prev, isRecord = !prev || kg > prev.best;
  S.log[sp.id] = { count: (prev?.count || 0) + 1, best: Math.max(prev?.best || 0, kg) };
  if (sp.boss && !S.trophies.includes(sp.id)) S.trophies.push(sp.id);
  let questNote = '';
  if (S.quest && !S.questDone && (S.quest.kind === 'weight' || S.quest.species === sp.id)) {
    S.quest.got += S.quest.kind === 'weight' ? kg : 1;
    if (S.quest.got >= S.quest.need) { S.questDone = true; S.coins += S.quest.reward;
      questNote = `Quest complete! +${S.quest.reward} coins`; sfx.coin(); }
  }
  catchCard = { sp, kg, value, isNew, isRecord, questNote };
  phase = 'caught'; fight = null; hooked = null;
  sfx.catch(sp.rarity === 'epic' || sp.rarity === 'legendary');
  burst(bobber.x, waterY() - 30, sp.hue, sp.boss ? 60 : 26);
  save();
}
function loseFish(why) {
  phase = 'lost'; catchCard = { lost: why, sp: fight?.sp || hooked };
  fight = null; hooked = null; sfx.snap(); save();
}
function ripple(x, y, r) { ripples.push({ x, y, r: 4, max: r, a: 0.7 }); }
function burst(x, y, hue, n) {
  if (S.calm) n = Math.min(n, 8);
  for (let i = 0; i < n; i++) particles.push({ x, y, vx: (rng() - 0.5) * 260,
    vy: -rng() * 260 - 40, life: 0.9 + rng() * 0.6, hue });
}

// ---------- fight model ----------
// Holding reels in and builds tension; the fish surges in trait-shaped bursts.
// Correct play (release on surge) never snaps; holding through surges does.
function surgeProfile(trait, t) {
  switch (trait) {
    case 'surge': return Math.max(0, Math.sin(t * 2.4)) ** 3;
    case 'dart': return (Math.sin(t * 7) > 0.55) ? 0.9 : 0.08;
    case 'sinker': return 0.45 + 0.3 * Math.sin(t * 1.3);
    case 'floater': return 0.3 + 0.18 * Math.sin(t * 1.8 + 2);
    case 'smooth': return 0.38 + 0.12 * Math.sin(t * 1.1);
    default: return 0.18 + Math.max(0, Math.sin(t * 3.1) * Math.sin(t * 0.9)) ** 1.4; // mixed
  }
}
function updateFight(dt) {
  const f = fight; if (!f) return;
  f.surgeT += dt;
  const tired = 1 - Math.max(0, f.stamina) / (55 + f.pw * 95);
  f.surge = surgeProfile(f.sp.trait, f.surgeT) * (1 - tired * 0.55);
  const holding = pointerDown || keys[' '];
  const reelBonus = S.gear.reel * 0.11, lineBonus = S.gear.line * 0.16;
  if (holding) {
    f.dist -= dt * (0.19 + reelBonus) * (1 - f.surge * 0.75);
    f.tension += dt * (13 + f.surge * 72 * f.pw) * (1 - lineBonus * 0.5);
    f.stamina -= dt * (7 + reelBonus * 30);
    f.reelT += dt; if (f.reelT > 0.09) { f.reelT = 0; sfx.reel(); }
  } else {
    f.tension -= dt * 58;
    f.dist += dt * f.surge * 0.05 * f.pw;
    f.stamina -= dt * 1.6;
  }
  f.tension = Math.max(0, Math.min(115, f.tension));
  f.dist = Math.max(0, Math.min(1.15, f.dist));
  if (f.tension >= 100) { f.overT += dt; if (f.overT > 0.45 + lineBonus * 0.5) return loseFish('The line snapped under full tension!'); }
  else f.overT = Math.max(0, f.overT - dt * 2);
  if (f.dist >= 1.12) return loseFish('It ran too far and shook the hook.');
  if (f.dist <= 0.02 || f.stamina <= 0) return landFish();
  bobber.x = dockX + 60 + f.dist * 620;
  bobber.y = waterY() + 14 + f.surge * 10;
  if (rng() < dt * 6) ripple(bobber.x, waterY(), 30);
}

// ---------- update ----------
function update(dt) {
  tGlobal += dt;
  if (msgT > 0) msgT -= dt;
  ripples = ripples.filter(r => (r.r += dt * 46) < r.max);
  particles = particles.filter(p => { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; return p.life > 0; });
  // sonar shadows drift under the surface
  if (shadows.length < 7 && rng() < dt * 1.4) {
    const pool = SPECIES.filter(sp => speciesWeight(sp, conditions()) > 0);
    if (pool.length) { const sp = pool[Math.floor(rng() * pool.length)];
      shadows.push({ sp, x: 260 + rng() * 640, d: 0.25 + rng() * 0.7, vx: (rng() < 0.5 ? -1 : 1) * (14 + rng() * 26), ph: rng() * 9 }); }
  }
  shadows = shadows.filter(s => { s.x += s.vx * dt * (S.calm ? 0.35 : 1); return s.x > 210 && s.x < 980; });
  ambT -= dt;
  if (ambT <= 0 && AC && !S.muted) { ambT = 2.6; noise(2.4, 0.016, 420); } // water ambience
  if (mode !== 'play' || paused) return;
  if (phase === 'idle' || phase === 'charging') { if (keys['arrowleft']) angle = Math.max(-1.35, angle - dt * 0.9); if (keys['arrowright']) angle = Math.min(-0.35, angle + dt * 0.9); }
  if (phase === 'charging') {
    power += powerDir * dt * 0.85;
    if (power >= 1) { power = 1; powerDir = -1; }
    if (power <= 0) { power = 0; powerDir = 1; }
  }
  if (phase === 'flying') {
    bobber.vy += 640 * dt; bobber.x += bobber.vx * dt; bobber.y += bobber.vy * dt;
    if (bobber.y >= waterY() && bobber.vy > 0) landBobber();
    if (bobber.x > W - 24) { bobber.x = W - 24; landBobber(); }
  }
  if (phase === 'waiting') {
    waitT += dt;
    // current drags the bobber: tide direction + spot current + spring strength
    const cur = spot().current * tideStrength(S.moonAge) * (tideTrend(S.hour, S.moonAge) === 'rising' ? 1 : tideTrend(S.hour, S.moonAge) === 'falling' ? -0.7 : 0.15);
    bobber.x = Math.max(215, Math.min(W - 30, bobber.x + cur * 17 * dt));
    bobber.y = waterY() + (S.calm ? 0 : Math.sin(tGlobal * 2.4) * 2.5);
    if (waitT >= nibbleAt && nibbleAt > 0) { nibbleAt = -1; ripple(bobber.x, bobber.y, 20); sfx.nibble(); }
    if (waitT >= biteAt) {
      if (!hooked) { phase = 'idle'; say('Nothing is feeding here now — try another phase, spot or bait.', 3.6); }
      else { phase = 'bite'; hookDeadline = hookWindowMs(hooked) / 1000; waitT = 0;
        ripple(bobber.x, bobber.y, 44); sfx.bite(); }
    }
  }
  if (phase === 'bite') {
    waitT += dt; bobber.y = waterY() + 7 + Math.sin(tGlobal * 26) * 2;
    if (waitT > hookDeadline) { phase = 'idle'; hooked = null; say('Too slow — it spat the hook. Press the instant it bites!', 3.2); }
  }
  if (phase === 'fight') updateFight(dt);
}

// ---------- drawing ----------
const SKY = {
  dawn: ['#2b3a67', '#c96f4a', '#f2c184'], day: ['#7ec3e8', '#bfe6f5', '#eaf7ff'],
  dusk: ['#2e2a5e', '#b04a6e', '#f0a56b'], night: ['#060d24', '#10244a', '#1b3a63'],
};
function rr(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function panel(x, y, w, h, a = 0.78) {
  ctx.fillStyle = S.contrast ? 'rgba(0,0,0,0.92)' : `rgba(8,20,40,${a})`;
  rr(x, y, w, h, 10); ctx.fill();
  ctx.strokeStyle = S.contrast ? '#fff' : 'rgba(160,195,240,0.45)'; ctx.lineWidth = 1.2; ctx.stroke();
}
function text(str, x, y, size = 15, color = '#e8f0ff', align = 'left', bold = false) {
  ctx.font = `${bold ? 'bold ' : ''}${size}px Georgia, serif`;
  ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(str, x, y);
}
function drawFishShape(x, y, s, hue, flip = 1, alpha = 1, silhouette = false) {
  ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s); ctx.globalAlpha = alpha;
  ctx.fillStyle = silhouette ? 'rgba(10,26,48,0.75)' : `hsl(${hue} 65% 55%)`;
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-22, 0); ctx.lineTo(-40, -13); ctx.lineTo(-40, 13); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-2, -9); ctx.lineTo(8, -19); ctx.lineTo(14, -8); ctx.closePath(); ctx.fill();
  if (!silhouette) {
    ctx.fillStyle = `hsl(${hue} 70% 72%)`;
    ctx.beginPath(); ctx.ellipse(4, 3, 17, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#10203a'; ctx.beginPath(); ctx.arc(16, -3, 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
function drawScene() {
  const ph = phaseName(), sky = SKY[ph], wy = waterY();
  const g = ctx.createLinearGradient(0, 0, 0, wy);
  if (S.contrast) { /* darker sky handled by overlay below */ }
  g.addColorStop(0, sky[0]); g.addColorStop(0.65, sky[1]); g.addColorStop(1, sky[2]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, wy);
  // stars at night/dawn/dusk
  if (ph !== 'day') { ctx.fillStyle = 'rgba(255,255,255,0.8)';
    for (let i = 0; i < 90; i++) { const x = (i * 137.5) % W, y = (i * 71.3) % 240;
      ctx.globalAlpha = S.calm ? 0.5 : 0.25 + 0.55 * Math.abs(Math.sin(tGlobal * 0.8 + i)); ctx.fillRect(x, y, 2, 2); }
    ctx.globalAlpha = 1; }
  // moon with phase shadow — the star of the game
  const mx = 838, my = 186, mr = 40, age = S.moonAge / 8;
  const glow = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 3.2);
  glow.addColorStop(0, 'rgba(255,240,190,0.5)'); glow.addColorStop(1, 'rgba(255,240,190,0)');
  ctx.fillStyle = glow; ctx.fillRect(mx - 140, my - 140, 280, 280);
  ctx.fillStyle = '#f7ecc8'; ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(210,195,150,0.55)';
  [[-12, -8, 7], [10, 12, 5], [16, -16, 4], [-20, 14, 4]].forEach(([dx, dy, r]) => {
    ctx.beginPath(); ctx.arc(mx + dx, my + dy, r, 0, Math.PI * 2); ctx.fill(); });
  const illum = (1 - Math.cos(age * Math.PI * 2)) / 2; // 0 new .. 1 full
  if (illum < 0.97) {
    const dir = age < 0.5 ? 1 : -1; // waxing lit right, waning lit left
    ctx.fillStyle = sky[0]; ctx.globalAlpha = 0.94;
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#f7ecc8'; ctx.beginPath();
    for (let i = 0; i <= 24; i++) { const t = -Math.PI / 2 + (i / 24) * Math.PI;
      const x = mx + dir * mr * Math.cos(t), y = my + mr * Math.sin(t);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
    for (let i = 24; i >= 0; i--) { const t = -Math.PI / 2 + (i / 24) * Math.PI;
      ctx.lineTo(mx + dir * mr * Math.cos(t) * (1 - 2 * illum), my + mr * Math.sin(t)); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(247,236,200,0.5)'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, Math.PI * 2); ctx.stroke();
  }
  if (ph === 'day' || ph === 'dawn') { // sun
    ctx.fillStyle = '#fff3b0'; ctx.beginPath(); ctx.arc(ph === 'day' ? 140 : 300, ph === 'day' ? 84 : 238, 30, 0, Math.PI * 2); ctx.fill(); }
  // distant shore / cliff per spot
  ctx.fillStyle = ph === 'day' ? '#5d8a6a' : '#16283f';
  ctx.beginPath(); ctx.moveTo(0, wy);
  if (S.spot === 2) { ctx.lineTo(0, 150); ctx.lineTo(150, 210); ctx.lineTo(300, wy); }
  else { for (let x = 0; x <= W; x += 60) ctx.lineTo(x, wy - 26 - 22 * Math.sin(x * 0.011 + S.spot * 3)); }
  ctx.lineTo(W, wy); ctx.closePath(); ctx.fill();
  // water
  const wg = ctx.createLinearGradient(0, wy, 0, H);
  wg.addColorStop(0, ph === 'day' ? '#3d8fc4' : '#1d4e79');
  wg.addColorStop(1, ph === 'day' ? '#1c5d8f' : '#081c36');
  ctx.fillStyle = wg; ctx.fillRect(0, wy, W, H - wy);
  // moon glitter path
  ctx.fillStyle = 'rgba(255,240,190,0.35)';
  for (let i = 0; i < 26; i++) { const y = wy + 8 + i * 7, wob = S.calm ? 0 : Math.sin(tGlobal * 2 + i * 1.7) * (6 + i);
    ctx.globalAlpha = 0.32 - i * 0.01; ctx.fillRect(mx - 26 + wob, y, 52 - i, 2.4); }
  ctx.globalAlpha = 1;
  // wave lines
  ctx.strokeStyle = 'rgba(220,240,255,0.28)'; ctx.lineWidth = 1.4;
  for (let r = 0; r < 5; r++) { ctx.beginPath();
    for (let x = 0; x <= W; x += 24) { const y = wy + 12 + r * 34 + Math.sin(x * 0.03 + tGlobal * (S.calm ? 0.4 : 1.6) + r * 2) * 3;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
  // sonar shadows
  for (const s of shadows) {
    const y = wy + 34 + s.d * (H - wy - 70) + Math.sin(tGlobal * 2 + s.ph) * 4;
    drawFishShape(s.x, y, 0.55 + s.d * 0.8, s.sp.hue, s.vx > 0 ? 1 : -1, 0.5, true);
  }
  // ripples
  for (const r of ripples) { ctx.strokeStyle = `rgba(230,245,255,${0.65 * (1 - r.r / r.max)})`;
    ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, r.r * 0.32, 0, 0, Math.PI * 2); ctx.stroke(); }
  // dock + angler
  ctx.fillStyle = '#4a3421'; ctx.fillRect(28, dockY, 190, 12);
  ctx.fillRect(52, dockY, 12, H - dockY); ctx.fillRect(180, dockY, 12, H - dockY);
  ctx.strokeStyle = 'rgba(0,0,0,0.25)';
  for (let x = 40; x < 215; x += 26) { ctx.beginPath(); ctx.moveTo(x, dockY); ctx.lineTo(x, dockY + 12); ctx.stroke(); }
  const ax = dockX, ay = dockY;
  ctx.fillStyle = '#31518c'; ctx.fillRect(ax - 12, ay - 52, 24, 52);            // legs/coat
  ctx.fillStyle = '#e8b13c'; ctx.fillRect(ax - 12, ay - 52, 24, 8);             // scarf band
  ctx.fillStyle = '#c98d5f'; ctx.beginPath(); ctx.arc(ax, ay - 64, 13, 0, Math.PI * 2); ctx.fill(); // head
  ctx.fillStyle = '#7a4a21'; ctx.fillRect(ax - 18, ay - 77, 36, 6);            // hat brim
  ctx.fillRect(ax - 11, ay - 90, 22, 14);
  ctx.fillStyle = '#ffe9a8'; ctx.fillRect(ax + 12, ay - 40, 7, 10);            // lantern
  const lg = ctx.createRadialGradient(ax + 15, ay - 35, 2, ax + 15, ay - 35, 70);
  lg.addColorStop(0, 'rgba(255,220,140,0.4)'); lg.addColorStop(1, 'rgba(255,220,140,0)');
  ctx.fillStyle = lg; ctx.fillRect(ax - 60, ay - 110, 150, 150);
  // rod
  const rodLen = 118 + S.gear.rod * 12;
  const bend = phase === 'fight' ? fight.tension / 100 * 0.55 : phase === 'charging' ? power * 0.3 : 0;
  const ra = angle + 0.55 + bend;
  const tipX = ax + 10 + Math.cos(ra) * rodLen, tipY = ay - 46 + Math.sin(ra) * rodLen;
  ctx.strokeStyle = '#2c1c10'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(ax + 6, ay - 42);
  ctx.quadraticCurveTo(ax + 10 + Math.cos(angle + 0.4) * rodLen * 0.6,
    ay - 46 + Math.sin(angle + 0.4) * rodLen * 0.6, tipX, tipY); ctx.stroke();
  // line + bobber / fish
  if (['flying', 'waiting', 'bite', 'fight'].includes(phase)) {
    ctx.strokeStyle = 'rgba(240,248,255,0.75)'; ctx.lineWidth = 1.3;
    ctx.beginPath(); ctx.moveTo(tipX, tipY);
    const sag = phase === 'fight' ? 6 : 34;
    ctx.quadraticCurveTo((tipX + bobber.x) / 2, Math.max(tipY, bobber.y) + sag, bobber.x, bobber.y);
    ctx.stroke();
    if (phase === 'fight' && fight) {
      drawFishShape(bobber.x, bobber.y + 16, 0.7 + Math.min(1.3, fight.kg / 14), fight.sp.hue,
        -1, 0.95);
    } else {
      ctx.fillStyle = '#e33f4e'; ctx.beginPath(); ctx.arc(bobber.x, bobber.y, 6, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(bobber.x, bobber.y, 6, 0, Math.PI); ctx.fill();
    }
  }
  if (rain) { ctx.strokeStyle = 'rgba(190,220,255,0.5)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (let i = 0; i < (S.calm ? 30 : 90); i++) { const x = (i * 173 + tGlobal * (S.calm ? 120 : 420)) % W, y = (i * 97 + tGlobal * (S.calm ? 200 : 640)) % H;
      ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 13); } ctx.stroke(); }
  for (const p of particles) { ctx.fillStyle = `hsla(${p.hue} 85% 65% / ${Math.max(0, p.life)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.4, 0, Math.PI * 2); ctx.fill(); }
}

function drawTideChart(x, y, w, h) {
  panel(x, y, w, h);
  text('TIDE', x + 10, y + 17, 11, '#9fc0ee', 'left', true);
  const trend = tideTrend(S.hour, S.moonAge);
  text(trend === 'rising' ? '▲ rising' : trend === 'falling' ? '▼ falling' : '● slack',
    x + w - 10, y + 17, 12, trend === 'rising' ? '#8fe3a8' : trend === 'falling' ? '#ffb27a' : '#cfe0ff', 'right', true);
  ctx.strokeStyle = 'rgba(160,195,240,0.35)'; ctx.beginPath();
  ctx.moveTo(x + 8, y + h / 2 + 6); ctx.lineTo(x + w - 8, y + h / 2 + 6); ctx.stroke();
  ctx.strokeStyle = '#7fd4ff'; ctx.lineWidth = 2.2; ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const px = x + 8 + (i / 24) * (w - 16);
    const py = y + h / 2 + 6 - tideAt(S.hour - 6 + i, S.moonAge) * (h / 2 - 16);
    i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py);
  } ctx.stroke();
  const nx = x + 8 + (6 / 24) * (w - 16);
  const ny = y + h / 2 + 6 - tide() * (h / 2 - 16);
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(nx, ny, 4.5, 0, Math.PI * 2); ctx.fill();
  text('now', nx, y + h - 5, 10, '#ffe9a8', 'center');
  text('+18h', x + w - 10, y + h - 5, 10, '#7f9cc4', 'right');
}

function drawMsgOnly() {
  if (msgT > 0 && msg) {
    ctx.font = 'bold 17px Georgia, serif';
    const w = ctx.measureText(msg).width + 36;
    panel((W - w) / 2, 138, w, 36, 0.85);
    text(msg, W / 2, 161, 17, '#fff', 'center', true);
  }
}
function drawHUD() {
  // top-left: clock, moon, phase
  panel(14, 12, 252, 74);
  const hh = String(S.hour).padStart(2, '0') + ':00';
  text(`Day ${S.day} · ${hh} · ${PHASE_LABEL[phaseName()]}`, 26, 36, 17, '#fff', 'left', true);
  text(`☾ ${moonName(S.moonAge)}${rain ? ' · rain' : ''}`, 26, 57, 14, '#ffe9a8');
  text(spot().name, 26, 76, 13, '#9fc0ee');
  drawTideChart(278, 12, 218, 74);
  // top-right: coins + quest
  panel(700, 12, 246, 74);
  text(`● ${S.coins} coins`, 936, 36, 17, '#ffd95e', 'right', true);
  text(`Caught ${S.caught} · best ${S.bestKg.toFixed(1)} kg`, 936, 56, 13, '#cfe0ff', 'right');
  if (S.quest) { const qs = SPECIES.find(s => s.id === S.quest.species);
    const qlabel = S.quest.kind === 'weight'
      ? `Quest: ${Math.min(S.quest.got, S.quest.need).toFixed(1)}/${S.quest.need} kg today (+${S.quest.reward})`
      : `Quest: ${S.quest.got}/${S.quest.need} ${qs.name} (+${S.quest.reward})`;
    text(S.questDone ? 'Quest done ✓' : qlabel,
      936, 76, 12.5, S.questDone ? '#8fe3a8' : '#ffb7d5', 'right'); }
  if (phase === 'fight' || phase === 'caught' || phase === 'lost') { if (msgT > 0 && msg) {} return drawMsgOnly(); }
  // bottom-left: conditions panel (no hidden penalties — everything spelled out)
  panel(14, H - 118, 330, 104);
  const trend = tideTrend(S.hour, S.moonAge);
  const curTxt = spot().current * tideStrength(S.moonAge) > 0.75 ? 'strong current drags the bobber'
    : spot().current > 0.4 ? 'gentle current' : 'still water';
  text('CONDITIONS', 26, H - 96, 11, '#9fc0ee', 'left', true);
  text(`Tide ${trend} · ${curTxt}`, 26, H - 76, 13.5);
  text(`Depth here ${spot().depth} m · bait: ${BAITS.find(b => b.id === S.bait).name}`, 26, H - 57, 13.5);
  const feeding = SPECIES.filter(sp => speciesWeight(sp, conditions()) > 0)
    .sort((a, b) => speciesWeight(b, conditions()) - speciesWeight(a, conditions())).slice(0, 3);
  text(feeding.length ? `Feeding now: ${feeding.map(f => f.name).join(', ')}` : 'Nothing feeding — change phase/spot/bait',
    26, H - 38, 12.5, feeding.length ? '#8fe3a8' : '#ff9d9d');
  text('1/2/3 spot · B bait · L logbook · S shop', 26, H - 20, 11.5, '#7f9cc4');
  // sonar readout bottom-right
  panel(W - 246, H - 118, 232, 104);
  text('SONAR', W - 234, H - 96, 11, '#9fc0ee', 'left', true);
  const seen = [...new Map(shadows.map(s => [s.sp.id, s.sp])).values()].slice(0, 4);
  if (!seen.length) text('sweeping…', W - 234, H - 74, 13, '#7f9cc4');
  seen.forEach((sp, i) => {
    const known = !!S.log[sp.id];
    drawFishShape(W - 208, H - 80 + i * 19, 0.42, sp.hue, 1, 0.9, !known);
    text(`${known ? sp.name : `??? (${sp.rarity})`} · ${(spot().depth * (0.25 + (shadows.find(sh => sh.sp.id === sp.id)?.d || 0.5) * 0.7)).toFixed(1)}m`, W - 182, H - 75 + i * 19, 12.5,
      sp.rarity === 'legendary' ? '#ffd95e' : sp.rarity === 'epic' ? '#e3a8ff' : '#cfe0ff');
  });
  if (msgT > 0 && msg) {
    ctx.font = 'bold 17px Georgia, serif';
    const w = ctx.measureText(msg).width + 36;
    panel((W - w) / 2, 138, w, 36, 0.85);
    text(msg, W / 2, 161, 17, '#fff', 'center', true);
  }
}

const BUTTONS = [
  { label: '◀ Angle', act: () => { angle = Math.max(-1.35, angle - 0.18); } },
  { label: 'Angle ▶', act: () => { angle = Math.min(-0.35, angle + 0.18); } },
  { label: 'Spot ▸', act: () => { S.spot = (S.spot + 1) % 3; shadows = []; say(`${spot().name} — ${spot().blurb}`, 3.4); save(); } },
  { label: 'Bait ▸', act: () => cycleBait() },
  { label: 'Logbook', act: () => { mode = 'log'; } },
  { label: 'Shop', act: () => { mode = 'shop'; } },
  { label: 'Help', act: () => { helpFrom = 'play'; mode = 'help'; } },
  { label: 'Sound', act: () => { S.muted = !S.muted; say(S.muted ? 'Sound off' : 'Sound on', 1.4); save(); } },
  { label: 'Pause', act: () => { paused = !paused; } },
];
function buttonRects() {
  const bw = 88, gap = 6, total = BUTTONS.length * bw + (BUTTONS.length - 1) * gap;
  return BUTTONS.map((b, i) => ({ ...b, x: (W - total) / 2 + i * (bw + gap), y: 94, w: bw, h: 34 }));
}
function drawButtons() {
  if (mode !== 'play') return;
  const rects = ['idle', 'caught', 'lost'].includes(phase) ? buttonRects()
    : [{ label: paused ? 'Resume' : 'Pause', x: W / 2 - 52, y: 94, w: 104, h: 34,
         act: () => { paused = !paused; } }];
  for (const b of rects) {
    panel(b.x, b.y, b.w, b.h, 0.85);
    text(b.label === 'Pause' && paused ? 'Resume' : b.label, b.x + b.w / 2, b.y + 22, 14.5, '#e8f0ff', 'center', true);
  }
}
function drawAction() {
  if (phase === 'idle') {
    panel(W / 2 - 215, H - 176, 430, 44, 0.85);
    text('Hold SPACE / press & hold to charge your cast', W / 2, H - 148, 16.5, '#fff', 'center', true);
  }
  if (phase === 'charging') {
    panel(W / 2 - 190, H - 196, 380, 62, 0.88);
    text('CAST POWER — release to cast (far = deep = bigger fish)', W / 2, H - 172, 13, '#9fc0ee', 'center', true);
    ctx.fillStyle = 'rgba(255,255,255,0.15)'; rr(W / 2 - 160, H - 162, 320, 18, 9); ctx.fill();
    const g = ctx.createLinearGradient(W / 2 - 160, 0, W / 2 + 160, 0);
    g.addColorStop(0, '#57d977'); g.addColorStop(0.7, '#ffd95e'); g.addColorStop(1, '#ff7a5e');
    ctx.fillStyle = g; rr(W / 2 - 160, H - 162, 320 * power, 18, 9); ctx.fill();
  }
  if (phase === 'waiting') {
    panel(W / 2 - 150, H - 176, 300, 44, 0.8);
    text('Watch the bobber…', W / 2, H - 148, 16, '#cfe0ff', 'center');
  }
  if (phase === 'bite') {
    const pulse = S.calm ? 1 : 1 + Math.sin(tGlobal * 22) * 0.06;
    ctx.save(); ctx.translate(W / 2, 210); ctx.scale(pulse, pulse);
    ctx.fillStyle = '#e33f4e'; rr(-118, -34, 236, 68, 16); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
    text('BITE! PRESS NOW!', 0, 10, 27, '#fff', 'center', true);
    ctx.restore();
  }
  if (phase === 'fight' && fight) {
    const f = fight;
    panel(W / 2 - 250, H - 118, 500, 104, 0.9);
    text(`${f.sp.boss ? '★ ' : ''}${f.sp.name} · ${f.kg.toFixed(1)} kg · ${f.sp.trait}`,
      W / 2, H - 92, 16, f.sp.boss ? '#ffd95e' : '#fff', 'center', true);
    // tension bar
    text('TENSION', W / 2 - 228, H - 66, 11, '#9fc0ee', 'left', true);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(W / 2 - 150, H - 78, 330, 16, 8); ctx.fill();
    const tc = f.tension > 82 ? '#ff4d4d' : f.tension > 58 ? '#ffb27a' : '#57d977';
    ctx.fillStyle = tc; rr(W / 2 - 150, H - 78, 330 * Math.min(1, f.tension / 100), 16, 8); ctx.fill();
    ctx.strokeStyle = '#ff4d4d'; ctx.beginPath();
    ctx.moveTo(W / 2 - 150 + 330, H - 82); ctx.lineTo(W / 2 - 150 + 330, H - 58); ctx.stroke();
    // stamina + distance
    text('FISH', W / 2 - 228, H - 42, 11, '#9fc0ee', 'left', true);
    ctx.fillStyle = 'rgba(255,255,255,0.14)'; rr(W / 2 - 150, H - 54, 330, 12, 6); ctx.fill();
    ctx.fillStyle = '#7fd4ff';
    rr(W / 2 - 150, H - 54, 330 * Math.max(0, f.stamina / (55 + f.pw * 95)), 12, 6); ctx.fill();
    text(f.surge > 0.55 ? '⚠ IT SURGES — RELEASE!' : 'Hold to reel in',
      W / 2, H - 24, 14.5, f.surge > 0.55 ? '#ff9d9d' : '#8fe3a8', 'center', true);
  }
  if ((phase === 'caught' || phase === 'lost') && catchCard) {
    panel(W / 2 - 235, 150, 470, 218, 0.94);
    if (phase === 'caught') {
      const c = catchCard;
      text(c.isNew ? '★ NEW SPECIES! ★' : 'CAUGHT!', W / 2, 192, 26, '#ffd95e', 'center', true);
      drawFishShape(W / 2, 238, 1.5, c.sp.hue, 1);
      text(`${c.sp.name} — ${c.kg.toFixed(2)} kg`, W / 2, 288, 21, '#fff', 'center', true);
      text(`${c.sp.rarity}${c.sp.boss ? ' · BOSS TROPHY 🏆' : ''} · sold for ${c.value} coins${c.isRecord && !c.isNew ? ' · new record!' : ''}`,
        W / 2, 314, 15, '#cfe0ff', 'center');
      if (c.questNote) text(c.questNote, W / 2, 338, 15, '#8fe3a8', 'center', true);
      text('Press to cast again', W / 2, 360, 13, '#7f9cc4', 'center');
    } else {
      text('IT GOT AWAY…', W / 2, 205, 26, '#ff9d9d', 'center', true);
      if (catchCard.sp) drawFishShape(W / 2, 248, 1.3, catchCard.sp.hue, -1, 0.55, true);
      text(catchCard.lost, W / 2, 300, 16, '#cfe0ff', 'center');
      text('Press to cast again', W / 2, 336, 13, '#7f9cc4', 'center');
    }
  }
}

function drawMenu() {
  ctx.fillStyle = 'rgba(4,10,24,0.45)'; ctx.fillRect(0, 0, W, H);
  text('MOONLIT TIDE', W / 2, 150, 64, '#ffe9a8', 'center', true);
  text('the moon moves the tide · the tide moves the fish', W / 2, 188, 19, '#cfe0ff', 'center');
  panel(W / 2 - 280, 216, 640, 168, 0.88);
  const lines = [
    '21 species across 3 spots feed only when tide, moon and hour align.',
    'Read the tide chart + sonar, choose spot and bait, cast far for deep fish,',
    'hook the instant it bites, then win the tension fight: reel when it rests,',
    'release when it surges — hold through a surge and the line snaps.',
    'Sell catches, upgrade rod / reel / line, finish daily quests,',
    'and hunt the three boss fish that only stir on spring tides.',
  ];
  lines.forEach((l, i) => text(l, W / 2 + 40, 252 + i * 22, 15.5, '#e8f0ff', 'center'));
  const pulse = 0.75 + Math.sin(tGlobal * 3) * 0.25;
  ctx.globalAlpha = pulse;
  text('— press SPACE or tap to fish —', W / 2, 448, 21, '#8fe3a8', 'center', true);
  ctx.globalAlpha = 1;
  text(`Logbook ${Object.keys(S.log).length}/21 · trophies ${S.trophies.length}/3 · H help · M mute`,
    W / 2, 492, 14, '#9fc0ee', 'center');
}
function drawHelp() {
  panel(W / 2 - 330, 92, 660, 356, 0.95);
  text('HOW TO FISH THE TIDE', W / 2, 136, 27, '#ffe9a8', 'center', true);
  const rows = [
    ['1 · READ', 'Tide chart + conditions panel tell you what feeds now. Sonar shows silhouettes.'],
    ['2 · CAST', 'Hold to charge, release to cast. ←/→ or Angle buttons aim. Far = deep = bigger fish.'],
    ['3 · HOOK', 'A ripple warns you, then BITE! Press instantly — rare fish give you less time.'],
    ['4 · FIGHT', 'Hold to reel. When it surges, RELEASE or tension snaps the line.'],
    ['', 'Each cast advances one hour. Full/new moon = spring tides: strong current, rare fish stir.'],
    ['', 'Keys: 1/2/3 spot · B bait · L logbook · S shop · P pause · C contrast · R calm · M mute · Shift+N×2 restart'],
  ];
  rows.forEach(([a, b], i) => {
    text(a, W / 2 - 300, 182 + i * 38, 15, '#8fe3a8', 'left', true);
    text(b, W / 2 - 300 + (a ? 92 : 0), 182 + i * 38, 14.5, '#e8f0ff');
  });
  text(`Tap here: contrast ${S.contrast ? 'ON' : 'off'} · calm ${S.calm ? 'ON' : 'off'} · sound ${S.muted ? 'off' : 'ON'}`, W / 2, 404, 13.5, '#9fc0ee', 'center');
  text('Press to start fishing', W / 2, 430, 16, '#ffd95e', 'center', true);
}
function drawLog() {
  panel(70, 46, W - 140, H - 92, 0.96);
  text(`LOGBOOK — ${Object.keys(S.log).length}/21 species · trophies ${S.trophies.length}/3`,
    W / 2, 84, 23, '#ffe9a8', 'center', true);
  SPOTS.forEach((sp, si) => {
    const x = 104 + si * 272;
    text(sp.name, x, 118, 15, '#9fc0ee', 'left', true);
    SPECIES.filter(s => s.spot === sp.id).forEach((s, i) => {
      const y = 148 + i * 46, rec = S.log[s.id];
      drawFishShape(x + 26, y - 5, 0.62, s.hue, 1, rec ? 1 : 0.85, !rec);
      text(rec ? s.name : '???', x + 62, y, 14.5, rec ? '#fff' : '#7f9cc4', 'left', !!rec);
      text(rec ? `${s.rarity} · ×${rec.count} · best ${rec.best.toFixed(1)}kg` :
        `${s.rarity} · ${s.phases.join('/')} · tide ${s.tide}`,
        x + 62, y + 17, 11.5, s.rarity === 'legendary' ? '#ffd95e' : '#9fc0ee');
    });
  });
  text('Tap below, L or Esc to close', W / 2, H - 66, 13, '#7f9cc4', 'center');
}
let shopSel = 0;
function shopItems() {
  const items = [];
  for (const kind of ['rod', 'reel', 'line']) {
    const tier = S.gear[kind], next = GEAR[kind][tier + 1];
    items.push({ label: `${kind.toUpperCase()}: ${GEAR[kind][tier].name}`,
      sub: next ? `→ ${next.name} · ${next.price} coins` : 'MAX tier',
      price: next?.price, act: () => { if (next && S.coins >= next.price) {
        S.coins -= next.price; S.gear[kind] += 1; sfx.coin(); save(); return true; } return false; } });
  }
  for (const b of BAITS) {
    const owned = S.baitsOwned.includes(b.id);
    items.push({ label: `BAIT: ${b.name}${S.bait === b.id ? ' (equipped)' : ''}`,
      sub: owned ? b.blurb : `${b.blurb} · ${b.price} coins`,
      price: owned ? 0 : b.price,
      act: () => { if (!owned) { if (S.coins < b.price) return false;
          S.coins -= b.price; S.baitsOwned.push(b.id); }
        S.bait = b.id; sfx.coin(); save(); return true; } });
  }
  return items;
}
function drawShop() {
  panel(W / 2 - 330, 56, 660, H - 112, 0.96);
  text(`TACKLE SHOP — ● ${S.coins} coins`, W / 2, 96, 24, '#ffd95e', 'center', true);
  text('Better line survives tension · better reel drains stamina · longer rod casts deeper',
    W / 2, 122, 13, '#9fc0ee', 'center');
  shopItems().forEach((it, i) => {
    const y = 160 + i * 50;
    if (i === shopSel) { ctx.fillStyle = 'rgba(255,217,94,0.16)'; rr(W / 2 - 300, y - 24, 600, 46, 10); ctx.fill();
      ctx.strokeStyle = '#ffd95e'; ctx.stroke(); }
    text(it.label, W / 2 - 282, y, 16.5, '#fff', 'left', true);
    text(it.sub, W / 2 - 282, y + 18, 12.5, '#9fc0ee');
    if (it.price !== undefined) text(it.price === 0 ? 'owned' : `${it.price} ●`,
      W / 2 + 282, y + 4, 15, S.coins >= it.price ? '#ffd95e' : '#ff9d9d', 'right', true);
  });
  text('Tap an item to buy/equip · ↑↓ + Enter · tap below or Esc to close', W / 2, H - 76, 13, '#7f9cc4', 'center');
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  drawScene();
  if (S.contrast) { ctx.fillStyle = 'rgba(0,0,10,0.28)'; ctx.fillRect(0, 0, W, H); }
  if (mode === 'menu') { drawMenu(); return; }
  drawHUD();
  if (mode === 'play') { drawAction(); drawButtons(); }
  if (mode === 'help') drawHelp();
  if (mode === 'log') drawLog();
  if (mode === 'shop') drawShop();
  if (paused && mode === 'play') {
    ctx.fillStyle = 'rgba(4,10,24,0.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', W / 2, H / 2, 42, '#fff', 'center', true);
    text('P or tap Resume · the tide waits for no one (except now)', W / 2, H / 2 + 36, 15, '#cfe0ff', 'center');
  }
}

// ---------- input ----------
function cycleBait() {
  const owned = BAITS.filter(b => S.baitsOwned.includes(b.id));
  const i = owned.findIndex(b => b.id === S.bait);
  S.bait = owned[(i + 1) % owned.length].id;
  say(`Bait: ${BAITS.find(b => b.id === S.bait).name}`, 1.8); save();
}
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (e.repeat) return;
  keys[e.key === ' ' ? ' ' : k] = true;
  if (e.key === ' ' || e.key === 'Enter') {
    e.preventDefault();
    if (mode === 'shop' && e.key === 'Enter') {
      if (!shopItems()[shopSel].act()) sfx.deny(); return;
    }
    pointerDown = true; press(); return;
  }
  if (k === 'arrowdown' && mode === 'shop') shopSel = Math.min(5, shopSel + 1);
  if (k === 'arrowup' && mode === 'shop') shopSel = Math.max(0, shopSel - 1);
  if (k === 'escape') { mode = mode === 'help' ? helpFrom : mode === 'menu' ? 'menu' : 'play'; paused = false; }
  if (k === 'p' && mode === 'play') paused = !paused;
  if (k === 'm') { S.muted = !S.muted; say(S.muted ? 'Sound off' : 'Sound on', 1.4); save(); }
  if (k === 'c') { S.contrast = !S.contrast; save(); }
  if (k === 'r') { S.calm = !S.calm; say(S.calm ? 'Reduced motion on' : 'Reduced motion off', 1.4); save(); }
  if (k === 'h' && ['idle','caught','lost'].includes(phase)) { if (mode === 'help') mode = helpFrom; else { helpFrom = mode; mode = 'help'; } }
  if (k === 'l' && mode !== 'menu' && ['idle','caught','lost'].includes(phase)) mode = mode === 'log' ? 'play' : 'log';
  if (k === 's' && mode !== 'menu' && ['idle','caught','lost'].includes(phase)) mode = mode === 'shop' ? 'play' : 'shop';
  if (['1', '2', '3'].includes(k) && mode === 'play' && phase === 'idle') {
    S.spot = Number(k) - 1; shadows = []; say(`${spot().name} — ${spot().blurb}`, 3.4); save();
  }
  if (k === 'b' && mode === 'play' && phase === 'idle') cycleBait();
  if (k === 'n' && e.shiftKey && phase === 'idle' && mode === 'play') {
    if (tGlobal - (window.__restartArm || -99) > 3) { window.__restartArm = tGlobal;
      say('Shift+N again within 3s to erase save and restart', 3); return; }
    const keep = { muted: S.muted, contrast: S.contrast, calm: S.calm };
    S = { ...fresh(), ...keep, seenTutorial: true }; newQuest(); phase = 'idle'; shadows = [];
    say('New save started. Tight lines!', 3); save(); }
});
addEventListener('keyup', e => {
  keys[e.key === ' ' ? ' ' : e.key.toLowerCase()] = false;
  if (e.key === ' ') { pointerDown = false; release(); }
});
cv.addEventListener('pointerdown', e => {
  e.preventDefault(); audio();
  const r = cv.getBoundingClientRect();
  const x = (e.clientX - r.left) * (W / r.width), y = (e.clientY - r.top) * (H / r.height);
  if (mode === 'play') {
    const rects = ['idle', 'caught', 'lost'].includes(phase) ? buttonRects()
      : [{ x: W / 2 - 52, y: 94, w: 104, h: 34, act: () => { paused = !paused; } }];
    const hit = rects.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
    if (hit) { hit.act(); return; }
  }
  if (mode === 'shop') {
    const items = shopItems();
    for (let i = 0; i < items.length; i++) {
      const ry = 160 + i * 50;
      if (x >= W / 2 - 300 && x <= W / 2 + 300 && y >= ry - 24 && y <= ry + 22) {
        shopSel = i; if (!items[i].act()) sfx.deny(); return;
      }
    }
  }
  if ((mode === 'log' || mode === 'shop') && y > H - 60) { mode = 'play'; return; }
  if (mode === 'help' && y > 384 && y < 416) {
    if (x < W / 2 - 110) S.contrast = !S.contrast;
    else if (x > W / 2 + 110) { S.muted = !S.muted; }
    else S.calm = !S.calm;
    save(); return;
  }
  pointerDown = true; press();
});
addEventListener('pointerup', () => { if (pointerDown) { pointerDown = false; release(); } });
cv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });

// ---------- screenshot staging (?shot=menu|cast|fight|catch) ----------
if (SHOT) {
  S = { ...fresh(), coins: 486, hour: 19, moonAge: 4, day: 3, spot: 2, bait: 'lure',
    baitsOwned: ['worm', 'dough', 'lure'], gear: { rod: 1, reel: 1, line: 1 },
    caught: 37, bestKg: 12.4, seenTutorial: true,
    log: { perch: { count: 9, best: 0.5 }, bass: { count: 4, best: 4.2 }, mackerel: { count: 7, best: 0.9 } } };
  newQuest(); S.quest = { species: 'tarpon', need: 1, got: 0, reward: 90 };
  rain = false;
  for (let i = 0; i < 6; i++) shadows.push({ sp: SPECIES[14 + (i % 2)], x: 340 + i * 105,
    d: 0.3 + (i % 3) * 0.25, vx: i % 2 ? -18 : 18, ph: i });
  if (SHOT === 'menu') mode = 'menu';
  if (SHOT === 'cast') { mode = 'play'; phase = 'waiting'; bobber = { x: 690, y: waterY(), vx: 0, vy: 0, depth: 0.8 };
    say('Dusk at Mooncliff — the sonar is alive.', 99); }
  if (SHOT === 'fight') { mode = 'play'; phase = 'fight'; S.spot = 1; S.hour = 6; S.bait = 'lure';
    const sp = SPECIES.find(s => s.id === 'tarpon');
    fight = { sp, kg: 11.8, pw: 0.78, stamina: 62, tension: 64, dist: 0.52, surgeT: 2.2, surge: 0.8, overT: 0, reelT: 0 };
    bobber = { x: 640, y: waterY() + 16, vx: 0, vy: 0, depth: 0.8 }; }
  if (SHOT === 'catch') { mode = 'play'; phase = 'caught'; S.spot = 0; S.hour = 22; S.bait = 'dough';
    S.coins = 624; S.caught = 38;
    const sp = SPECIES.find(s => s.id === 'koi');
    catchCard = { sp, kg: 2.1, value: 138, isNew: true, isRecord: true, questNote: '' };
    burst(640, waterY() - 40, sp.hue, 40); }
  if (SHOT === 'log') { mode = 'log'; }
}

// test hooks for the headless sim / QC bot
if (q.get('test') === '1') window.__moonlit = { get state() { return S; }, get phase() { return phase; },
  get mode() { return mode; }, press, release,
  setPointer: v => { pointerDown = v; }, SPECIES };

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!SHOT || SHOT === 'menu') update(dt);
  else { tGlobal += dt; ripples = ripples.filter(r => (r.r += dt * 46) < r.max);
    particles = particles.filter(p => { p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 520 * dt; return p.life > 0; }); }
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
