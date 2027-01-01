import { updateBot, makeBotState, lineClear, buildField, stepDir, BOT_NAMES } from './bots.js';
import { CLASSES, HEAL_RANGE, HEAL_WAIT, cls, giveClasses } from './classes.js';
import { JUMP_V, AIR, topOf, inWay, over, stepHeight } from './jump.js';
import { buildCity, CITY } from './city.js';
// Authoritative game simulation + lobby room.
// One Room per lobby code. Up to 10 players.

export const MAX_PLAYERS = 10;
// Co-op is played in squads. Each squad has one key, and only that squad can take it while anyone in it is alive.
const SQUADS = [
  { name: 'RED', color: '#ff5252', shades: ['#ff5252', '#ff8a80', '#d8433f'] },
  { name: 'BLUE', color: '#40a9ff', shades: ['#40a9ff', '#8fd0ff', '#2f7fd0'] },
  { name: 'GREEN', color: '#5fe07a', shades: ['#5fe07a', '#b2f2a5', '#35a853'] },
];
const SQUAD_SIZE = 3, COOP_MAX = SQUADS.length * SQUAD_SIZE;
const CARRY_SPEED = 0.65, CARRY_BLEED = 0.5;   // carrying a downed teammate: how fast you walk, how fast they bleed
const VAULT = 170, VAULT_WALL = 14;            // the locked room one key waits in, until the lights come on
const SWARM_HP = 0.06;                         // zombies get this much more health with every swarm of the run
const SWARM_MAX = 280;                         // most zombies in one swarm
const FOLLOW_MAX = 40;                         // most zombies that follow the team into the next level (8 + 4 per player)
const KEY_HORDE = 0.25;                        // each key entered makes every swarm this much bigger
const TICK_RATE = 30;
const DT = 1 / TICK_RATE;

// World layout: play area on the left, a wall with a locked gate, escape zone on the right.
// Normal level size. The Dead City is far bigger (see city.js), so rooms carry their own size.
const W = 4800;
const H = 3000;
const GATE_X = 4500;          // left edge of the gate wall
const WALL_W = 40;
const GATE_GAP = 180;         // height of the gate opening
const CELL = 25;              // flow-field cell size

const PLAYER_R = 14;
const PLAYER_SPEED = 210;
const REVIVE_TIME = 3;
const BLEED_TIME = 30;
const KEYPAD_RANGE = 80;

const COLORS = ['#4fc3f7', '#ffb74d', '#81c784', '#f06292', '#ba68c8', '#fff176',
  '#ff8a65', '#b0bec5', '#8c9eff', '#a1887f'];

const WEAPONS = {
  pistol: { dmg: 26, rate: 0.26, speed: 950, spread: 0.035, pellets: 1, life: 0.8, pierce: 1, ammo: Infinity },
  smg: { dmg: 15, rate: 0.08, speed: 1000, spread: 0.09, pellets: 1, life: 0.7, pierce: 1, ammo: 160 },
  shotgun: { dmg: 17, rate: 0.75, speed: 850, spread: 0.32, pellets: 8, life: 0.38, pierce: 1, ammo: 30 },
  rifle: { dmg: 75, rate: 0.5, speed: 1500, spread: 0.008, pellets: 1, life: 0.9, pierce: 4, ammo: 36 },
  // Dual wield (loot-crate only): a gun in each hand, firing alternately.
  dualp: { dmg: 24, rate: 0.13, speed: 950, spread: 0.05, pellets: 1, life: 0.8, pierce: 1, ammo: 140, dual: true },
  dualsmg: { dmg: 13, rate: 0.045, speed: 1000, spread: 0.11, pellets: 1, life: 0.7, pierce: 1, ammo: 320, dual: true },
  // Loot-crate only. Flames shoot out fast, slow down (drag) and reach ~315 px,
  // passing through the crowd and setting zombies on fire.
  flamer: { dmg: 6, rate: 0.05, speed: 700, spread: 0.2, pellets: 2, life: 0.6, drag: 0.965, pierce: 99, ammo: 240, fire: true },
  magnum: { dmg: 85, rate: 0.5, speed: 1300, spread: 0.015, pellets: 1, life: 0.8, pierce: 2, ammo: 36 },
  crossbow: { dmg: 120, rate: 0.9, speed: 1100, spread: 0.005, pellets: 1, life: 0.9, pierce: 3, ammo: 24, kind: 1 },
  lmg: { dmg: 20, rate: 0.09, speed: 1100, spread: 0.07, pellets: 1, life: 0.8, pierce: 2, ammo: 200 },
  // Loot-crate only. Grenades burst on whatever they hit (never hurting survivors);
  // tesla bolts jump to nearby zombies.
  launcher: { dmg: 40, rate: 1, speed: 620, spread: 0.02, pellets: 1, life: 0.9, pierce: 1, ammo: 16, kind: 2, blast: 130 },
  tesla: { dmg: 32, rate: 0.2, speed: 1300, spread: 0.02, pellets: 1, life: 0.4, pierce: 1, ammo: 90, kind: 3, chain: 3 },
  minigun: { dmg: 15, rate: 0.045, speed: 1100, spread: 0.1, pellets: 1, life: 0.75, pierce: 2, ammo: 450 },
};
// Magazines: how many shots before a reload, and how long that takes (seconds). The crossbow loads itself between shots.
const MAGS = { pistol: [15, 1.3], smg: [32, 1.8], shotgun: [6, 2.6], rifle: [6, 2.1], dualp: [30, 2.2], dualsmg: [64, 2.6], flamer: [80, 2.6],
  magnum: [6, 2.4], lmg: [100, 3.6], launcher: [6, 3], tesla: [30, 2.2], minigun: [150, 3.8] };
const magSize = (p, type) => (MAGS[type] ? Math.round(MAGS[type][0] * (1 + 0.25 * ((p.up && p.up.mag) || 0))) : 0);
// Where a shot lands: 0 body, 1 head, 2 arm, 3 leg. Enough arm hits and it can hardly claw; enough leg hits and it crawls.
const PART_DMG = [1, 2.2, 0.8, 0.8], LIMB_BREAK = 0.4, CRAWL = 0.4;
// Crates offer better guns as you go: each level, and every 3 crates you open on it, moves you up a tier.
const CRATE_TIERS = [['smg', 'shotgun', 'magnum', 'crossbow', 'dualp'], ['rifle', 'lmg', 'dualsmg', 'flamer'], ['launcher', 'tesla', 'minigun']];
const GUN_INFO = {
  smg: 'Fast and steady', shotgun: 'Huge damage up close', magnum: 'Hits hard, goes through 2', crossbow: 'Nearly silent, goes through 3',
  dualp: 'A pistol in each hand', rifle: 'Long range, goes through 4', lmg: '200 rounds of steady fire', dualsmg: 'Sprays bullets from both hands',
  flamer: 'Burns whole crowds', launcher: 'Blasts a whole group', tesla: 'Lightning jumps between zombies', minigun: '450 rounds, very loud',
};
const LOOT_TIME = 20;   // seconds to choose what to take from a crate
const FLOOR_WEAPONS = ['smg', 'shotgun', 'rifle', 'magnum', 'crossbow', 'lmg'];
const CRATE_LABEL = { flamer: 'FLAMETHROWER', dualp: 'DUAL PISTOLS', dualsmg: 'DUAL SMGs', launcher: 'GRENADE LAUNCHER', tesla: 'TESLA GUN' };
// Do the segments a-b and c-d cross?
function segsCross(ax, ay, bx, by, cx, cy, dx, dy) {
  const o = (px, py, qx, qy, rx, ry) => Math.sign((qx - px) * (ry - py) - (qy - py) * (rx - px));
  return o(ax, ay, bx, by, cx, cy) !== o(ax, ay, bx, by, dx, dy) && o(cx, cy, dx, dy, ax, ay) !== o(cx, cy, dx, dy, bx, by);
}
const DEFLECT_DMG = { spray: 40, bile: 110, bone: 60 };
const BLAST_R = 120, CHAIN_R = 170;
const BURN_TIME = 2.5;
const BURN_DPS = 14;

const ZTYPES = {
  walker: { hp: 55, speed: 78, r: 14, dmg: 10 },
  runner: { hp: 32, speed: 158, r: 12, dmg: 7 },
  brute: { hp: 280, speed: 56, r: 22, dmg: 24 },
};
// Points per kill. Later levels are worth more (+25% per level), and quick
// kill streaks multiply them: each kill within 2.5 s of your last adds +10%, up to x2.
// Noise: how far (px) each weapon's shots carry. Idle zombies in range come to
// investigate; close to the source they go straight for you.
const NOISE = { pistol: 520, dualp: 560, smg: 600, dualsmg: 640, shotgun: 760, rifle: 700, flamer: 380,
  magnum: 780, crossbow: 110, lmg: 720, launcher: 420, tesla: 450, minigun: 820 };
const NOTICE_LIGHT = 300, NOTICE_DARK = 150;   // how close an idle zombie spots you, flashlight on / off
// Flashlight battery: 0-100, drains while the light is on (~5 minutes from full).
const BATTERY_DRAIN = 0.33, BATTERY_PICKUP = 50;
// Settings rotate level by level: each has its own obstacles and look.
const THEMES = ['deadcity', 'city', 'hospital', 'subway', 'forest'];
const THEME_NAMES = { city: 'THE STREETS', hospital: 'THE HOSPITAL', subway: 'THE SUBWAY', forest: 'THE FOREST', deadcity: 'THE DEAD CITY' };
const PING_KINDS = ['go', 'key', 'loot', 'item', 'zombie', 'boss', 'gate', 'help', 'revive'];
// Perks: after each co-op escape every survivor picks 1 of 3. They stack up to `max`
// and last for the whole run.
export const PERKS = {
  swift:     { name: 'Fleet Foot',    max: 3, desc: 'Move 10% faster' },
  trigger:   { name: 'Hair Trigger',  max: 3, desc: 'Fire 10% faster' },
  deadeye:   { name: 'Hollow Points', max: 3, desc: '+12% weapon damage' },
  tough:     { name: 'Thick Skin',    max: 3, desc: 'Take 10% less damage' },
  vamp:      { name: 'Bloodthirst',   max: 3, desc: 'Each kill heals 2 health' },
  quiet:     { name: 'Suppressor',    max: 2, desc: 'Your shots are 30% quieter' },
  battery:   { name: 'Long Life',     max: 2, desc: 'Flashlight battery lasts 35% longer' },
  medic:     { name: 'Field Medic',   max: 2, desc: 'Revive teammates 40% faster' },
  grit:      { name: 'Grit',          max: 2, desc: 'Take 50% longer to bleed out when down' },
  scavenger: { name: 'Scavenger',     max: 2, desc: 'Open crates 50% faster, grab items from further away' },
  // high risk, high reward
  bloodrush: { name: 'Bloodrush',     max: 2, desc: 'With 5+ zombies close: fire 20% faster and earn 25% more XP' },
  roll:      { name: 'On a Roll',     max: 2, desc: '10 kills without being hit: 5 seconds of double damage' },
  laststand: { name: 'Last Stand',    max: 2, desc: 'Go down fighting: keep your main gun at full speed for 6 seconds' },
  beacon:    { name: 'Light Bearer',  max: 2, desc: 'With your flashlight on or carrying a part: teammates near you do 10% more damage' },
  second:    { name: 'Second Wind',   max: 2, desc: 'Once per level, get back up by yourself 4s after going down' },
};
const PICK_TIME = 20;                // seconds to choose a perk
const pk = (p, id) => (p.perks && p.perks[id]) || 0;

const BOT_FILL = 4;                         // Last One Out: bots top the game up to this many players
const BOT_WS = { readyState: 0, send() {} }; // bots have no connection
// Power switch: one lever hides on each map. Pulling it lights the whole map, then it moves.
const POWER_TIME = 90;
const REPAIR_TIME = 4;       // seconds of holding E to repair the fuse box
const SPRINT_SPEED = 1.5, SPRINT_TIME = 4, SPRINT_REST = 7;   // seconds to run out of breath / to recover
const LAMP_MAX = { long: 2, wide: 2, rear: 1, bar: 1 };      // flashlight upgrades, kept for the whole run
const DOWN_FIRE = 1.6;        // downed players fire a pistol this much slower
const DOWN_BITE = 0.08;       // each point of zombie damage takes this many seconds off a downed player's time
const KILL_XP = { walker: 10, runner: 15, brute: 45, boss: 300 };
const xpNeed = (lv) => 100 + 60 * lv;                        // XP to fill the bar
const WIDE_BEAM_TIME = 20;   // seconds a wide-beam pickup lasts (the last 3 s flicker back to normal)
const RACE_GATE_WINDOW = 10; // seconds the gate stays open after the first player escapes
const KILL_POINTS = { walker: 10, runner: 15, brute: 50, boss: 500 };
const STREAK_WINDOW = 2.5, STREAK_STEP = 0.1, STREAK_MAX = 2;
const ZTYPE_INDEX = { walker: 0, runner: 1, brute: 2, boss: 3 };

// One boss per level. It hunts down passcode keys lying on the ground and eats them,
// and can snatch a key from a player it hits. Kill it and it bursts, dropping every key it ate.
const BOSSES = [
  { name: 'The Gorger', variant: 0 },
  { name: 'Bloated Belcher', variant: 1 },
  { name: 'The Butcher', variant: 2 },
  { name: 'Rot King', variant: 3 },
];
// Every 5th swarm of the run brings the Colossus: huge, armoured, and it sprays acid.
const BIG_EVERY = 5, BIG_R = 52, BIG_XP = 900;
const THROW_MAX = { dome: 2, frag: 3, fire: 3 };
const RAIL_EVERY = 15, RAIL_LOCK = 0.4, RAIL_CONE = 0.6, RAIL_SEE = 650, RAIL_REACH = 950, RAIL_DMG = 700, RAIL_BOSS = 170, RAIL_POP = 110, PEA_DMG = 3, PEA_GAP = 0.2, PEA_SEE = 420;
const CANNON_MAX = 4;   // steps in each of the cannon's 3 branches: p.cn = [pea shooter, railgun, support] (named in client.js CANNON)   // shoulder railgun
const OVER_MAX = 100, OVER_TIME = 40;   // overshield: soaks up everything until it's gone or runs out
const TOTEM_R = 150, TOTEM_TIME = 30, TOTEM_BLAST = 430, TOTEM_REST = 90;   // green light: reach, seconds lit, blast reach, seconds until it's back
const DOME_R = 210, DOME_TIME = 14;   // the thrown shield: how wide, and how many seconds it lasts
const BOSS_R = 30;
const BOSS_SPEED = 64;
const BOSS_DMG = 26;
const BOSS_SLAM_DMG = 18;
const BOSS_SLAM_R = 95;
// Each boss fights differently. Every boss can also bite (and swallow a carried key).
const BOSS_ATTACKS = {
  0: ['spit', 'slam', 'spit'],             // The Gorger: bile globs that leave acid pools, ground slam
  1: ['belch', 'spawn', 'belch'],          // Bloated Belcher: toxic gas cone, bursts out runners
  2: ['charge', 'hook', 'sweep'],          // The Butcher: bull charge, chain hook pull, cleaver sweep
  3: ['spikes', 'summon', 'teleport', 'spikes'], // Rot King: bone shard rings, raises the dead, teleports
  4: ['spray', 'slam', 'spray', 'charge', 'spikes', 'summon'], // The Colossus: a long acid spray to deflect, plus some of everything
};
const ATTACK_RANGE = {
  spray: [0, 720],
  spit: [0, 650], slam: [0, 130], belch: [0, 300], spawn: [0, 900],
  charge: [120, 700], hook: [150, 560], sweep: [0, 115],
  spikes: [0, 650], summon: [0, 1000], teleport: [380, 4000],
};
// Wind-up time: the boss stops and telegraphs before the attack lands.
const WINDUP = { spray: 0.9, spit: 0.6, slam: 0.75, belch: 0.8, spawn: 1.0, charge: 0.9, hook: 0.55, sweep: 0.5, spikes: 0.85, summon: 1.1, teleport: 0.8 };

// Loot upgrades. Each player keeps theirs for the whole run (they carry over between levels).
const MAX_UPGRADE = 5;
const ARMOR_TIERS = [0, 50, 100, 150]; // max armor per tier
const CRATE_OPEN_TIME = 1.2;
const CRATE_REACH = 90;   // px; past 50 there must be nothing solid in between
const UPGRADE_NAMES = { dmg: 'Damage', rate: 'Fire rate', mag: 'Magazine' };

function weaponStats(p, wname) {
  const base = WEAPONS[wname];
  const up = p.up || { dmg: 0, rate: 0, mag: 0 };
  return {
    ...base,
    dmg: base.dmg * (1 + 0.15 * up.dmg) * (1 + 0.12 * pk(p, 'deadeye')),
    rate: base.rate * (1 - 0.08 * up.rate) * (1 - 0.09 * pk(p, 'trigger')),
    ammo: base.ammo === Infinity ? Infinity : Math.round(base.ammo * (1 + 0.25 * up.mag)),
  };
}

// ---------- helpers ----------
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const dist2 = (ax, ay, bx, by) => (ax - bx) ** 2 + (ay - by) ** 2;
const r1 = (v) => Math.round(v);

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rectCircleDist2(rect, x, y) {
  const cx = clamp(x, rect.x, rect.x + rect.w);
  const cy = clamp(y, rect.y, rect.y + rect.h);
  return dist2(x, y, cx, cy);
}

function pushOutRect(e, r, rect) {
  const cx = clamp(e.x, rect.x, rect.x + rect.w);
  const cy = clamp(e.y, rect.y, rect.y + rect.h);
  const dx = e.x - cx;
  const dy = e.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return;
  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    e.x = cx + (dx / d) * r;
    e.y = cy + (dy / d) * r;
  } else {
    const left = e.x - rect.x, right = rect.x + rect.w - e.x;
    const top = e.y - rect.y, bottom = rect.y + rect.h - e.y;
    const m = Math.min(left, right, top, bottom);
    if (m === left) e.x = rect.x - r;
    else if (m === right) e.x = rect.x + rect.w + r;
    else if (m === top) e.y = rect.y - r;
    else e.y = rect.y + rect.h + r;
  }
}

function segCircle(x1, y1, x2, y2, cx, cy, r) {
  const dx = x2 - x1, dy = y2 - y1;
  const l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((cx - x1) * dx + (cy - y1) * dy) / l2 : 0;
  t = clamp(t, 0, 1);
  return dist2(x1 + dx * t, y1 + dy * t, cx, cy) <= r * r;
}

function pointInRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function cleanName(name, id) {
  const s = String(name || '').replace(/[^\p{L}\p{N} _\-.]/gu, '').trim().slice(0, 16);
  return s || `Survivor ${id}`;
}

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg));
}

// ---------- Room ----------
export class Room {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.players = new Map();
    this.hostId = null;
    this.nextId = 1;
    this.state = 'lobby'; // lobby | playing | intermission | gameover
    this.timer = null;
    // 'coop': up to 3 squads of 3; each finds its own key, and everyone escapes together, level after level.
    // 'race' (Last One Out): one key for everyone; first player through the gate wins.
    this.mode = 'coop';
    // When the host turns bots on: in co-op they fill every squad that has a real player in it, in Last One Out they fill up to BOT_FILL.
    this.bots = false;
    // Which cameras the 3D game may use: 'any', 'first' (person) or 'top' (down). The browser is always top-down.
    this.view = 'any';
    // grid info the bots use for pathfinding
    this.cell = CELL; this.dt = DT;
    this.firstMap = THEMES[0];   // the host picks which map a run starts on
    this.setSize(W, H, GATE_X);
  }

  setSize(w, h, gateX) {
    this.w = w; this.h = h; this.gateX = gateX;
    this.gw = Math.ceil(w / CELL); this.gh = Math.ceil(h / CELL);
    this.area = (w * h) / (3200 * 2000);   // compared with the original maps: scales how much is placed
    this.flow = null; this.flowQ = null;
  }

  // Voice chat: pass one small sound packet on to everyone else, or only to the speaker's squad when
  // the top bit of the first byte is set. Nothing is stored.
  voice(p, data) {
    if (data.length < 2 || data.length > 1200) return;
    const now = Date.now();
    p.vTokens = Math.min(90, (p.vTokens ?? 90) + (now - (p.vLast || now)) * 0.06);
    p.vLast = now;
    if (p.vTokens < 1) return;
    p.vTokens--;
    const squadOf = (q) => (this.mode !== 'coop' ? -1 : this.state === 'lobby' ? q.pick : q.sq);
    const only = data[0] & 0x80 ? squadOf(p) : null;
    if (only !== null && !(only >= 0)) return;   // no squad to talk to: never pass it on to everyone instead
    const out = Buffer.allocUnsafe(data.length + 2);
    out.writeUInt16BE(p.id & 0xffff, 0);
    data.copy(out, 2);
    // someone on a slow connection misses words rather than falling further and further behind
    for (const q of this.players.values()) if (q !== p && (only === null || squadOf(q) === only) && q.ws.readyState === 1 && q.ws.bufferedAmount < 48000) q.ws.send(out);
  }

  humans() { return [...this.players.values()].filter((p) => !p.bot); }

  addBots(count, pick = -1) {
    const used = new Set([...this.players.values()].map((p) => p.name));
    const names = BOT_NAMES.filter((n) => !used.has(n + ' (bot)'));
    for (; count > 0 && this.players.size < this.max; count--) {
      const id = this.nextId++;
      const taken = new Set([...this.players.values()].map((p) => p.color));
      const color = COLORS.find((c) => !taken.has(c)) || COLORS[0];
      const name = (names.splice(Math.floor(Math.random() * names.length), 1)[0] || 'Bot ' + id) + ' (bot)';
      this.players.set(id, { id, ws: BOT_WS, name, color, home: color, pick, sq: pick, input: {}, bot: makeBotState() });
    }
  }

  removeBots() {
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
  }

  get max() { return this.mode === 'coop' ? COOP_MAX : MAX_PLAYERS; }

  // ----- squads -----
  inSquad(s) { return [...this.players.values()].filter((p) => p.sq === s); }
  squadAlive(s) { return this.inSquad(s).some((p) => !p.dead); }
  keyOf(p) { return this.mode === 'race' ? this.keys[0] : this.keys.find((k) => k.sq === p.sq); }
  mayTake(p, key) { return key.sq < 0 || key.sq === p.sq || !this.squadAlive(key.sq); }
  keyName(key) { return key.sq < 0 ? 'THE' : `${SQUADS[key.sq].name} SQUAD'S`; }

  // Players keep the squad they picked; everyone else goes to the emptiest one.
  seats() {
    const people = this.humans(), n = SQUADS.map((_, s) => people.filter((p) => p.pick === s).length);
    return people.map((p) => {
      if (this.mode !== 'coop') return -1;
      if (p.pick >= 0) return p.pick;
      const s = n.indexOf(Math.min(...n));
      n[s]++;
      return s;
    });
  }

  // How many bots each squad gets: only squads with a real player in them, filled to 3. Last One Out has no squads.
  botPlan() {
    const seats = this.seats();
    if (this.mode !== 'coop') return [Math.max(0, BOT_FILL - seats.length)];
    return SQUADS.map((_, s) => { const n = seats.filter((q) => q === s).length; return n ? Math.max(0, SQUAD_SIZE - n) : 0; });
  }

  makeSquads() {
    const people = this.humans(), seats = this.seats();
    people.forEach((p, i) => { p.home ??= p.color; p.sq = seats[i]; });
    if (this.bots) this.botPlan().forEach((n, s) => this.addBots(n, this.mode === 'coop' ? s : -1));
    for (const p of this.players.values()) p.color = p.sq < 0 ? p.home : SQUADS[p.sq].shades[this.inSquad(p.sq).indexOf(p) % SQUAD_SIZE];
  }

  squadLost(s) {
    const key = this.keys.find((k) => k.sq === s && !k.entered);
    if (this.mode !== 'coop' || s < 0 || !key || this.squadAlive(s)) return;
    this.fxMsg(`${SQUADS[s].name} SQUAD IS WIPED OUT. Any squad can take their key now!`);
  }

  // ----- carrying a downed teammate -----
  carry(p) {
    if (p.carry) { this.putDown(p); return; }
    if (this.mode === 'race' || p.downed || p.dead || p.hook) return;
    const d = [...this.players.values()].filter((q) => q.downed && !q.by && dist2(p.x, p.y, q.x, q.y) < 60 * 60)
      .sort((a, b) => dist2(p.x, p.y, a.x, a.y) - dist2(p.x, p.y, b.x, b.y))[0];
    if (!d) return;
    p.carry = d.id; d.by = p.id; p.weapon = 'pistol'; p.rl = null; p.openT = 0; p.openId = null;
    this.fx.push({ k: 'carry', id: p.id, on: d.id, x: r1(p.x), y: r1(p.y) });
    this.fxMsg(`${p.name} is carrying ${d.name}`);
  }

  putDown(p) {
    const d = this.players.get(p.carry);
    p.carry = 0;
    if (p.special) p.weapon = p.special.type;
    if (!d) return;
    d.by = 0;
    for (const s of this.solids) pushOutRect(d, PLAYER_R, s);
  }

  updateCarry() {
    for (const p of this.players.values()) {
      if (!p.carry) continue;
      const d = this.players.get(p.carry);
      if (!d || !d.downed || p.downed || p.dead || p.hook) { this.putDown(p); continue; }
      p.weapon = 'pistol';
      d.x = p.x - Math.cos(p.aim) * 12; d.y = p.y - Math.sin(p.aim) * 12;
    }
  }

  // ----- the vault: a steel room that opens for good the first time the map's lights come on -----
  placeVault() {
    const h = VAULT / 2;
    for (let t = 0; t < 400; t++) {
      const room = t < 200 ? 60 : 32, c = this.freePoint(600, [...this.players.values()].map((p) => p.start), 600);
      const box = { x: c.x - h - room, y: c.y - h - room, w: VAULT + 2 * room, h: VAULT + 2 * room };
      const hits = (o) => o.x < box.x + box.w && o.x + o.w > box.x && o.y < box.y + box.h && o.y + o.h > box.y;
      if (box.x < 40 || box.y < 40 || box.x + box.w > this.gateX - 60 || box.y + box.h > this.h - 40) continue;
      if (this.mega && box.y + box.h > CITY.streetH - 40) continue;
      // never on top of something you need
      if ([...this.crates, ...this.pickups, this.power].some((o) => hits({ x: o.x - 20, y: o.y - 20, w: 40, h: 40 }))) continue;
      if (this.solids.some(hits) || this.portals.some(hits) || dist2(c.x, c.y, this.keypad.x, this.keypad.y) < 400 * 400) continue;
      const x = c.x - h, y = c.y - h, w = VAULT_WALL;
      this.vault = { x, y, w: VAULT, h: VAULT, open: false, door: { x: x + w, y: y + VAULT - w, w: VAULT - 2 * w, h: w },
        walls: [{ x, y, w: VAULT, h: w }, { x, y: y + w, w, h: VAULT - w }, { x: x + VAULT - w, y: y + w, w, h: VAULT - w }] };
      this.rebuildSolids();
      return true;
    }
    return false;
  }

  openVault() {
    const v = this.vault;
    v.open = true;
    this.rebuildSolids(); this.computeFlow();
    this.fx.push({ k: 'vault', x: r1(v.x + v.w / 2), y: r1(v.y + v.h) });
    for (const k of this.keys) if (k.hid === 'vault') { k.hid = null; k.x = r1(v.x + v.w / 2); k.y = r1(v.y + v.h / 2); this.fxMsg(`THE VAULT IS OPEN! ${this.keyName(k)} key is inside`); }
  }

  // ----- lobby -----
  addPlayer(ws, name) {
    const id = this.nextId++;
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    const p = { id, ws, name: cleanName(name, id), color, home: color, pick: -1, sq: -1, wish: -1, input: {} };
    this.players.set(id, p);
    if (this.hostId === null) this.hostId = id;
    send(ws, { t: 'joined', code: this.code, you: id });
    this.broadcastLobby();
    return p;
  }

  removePlayer(p) {
    if (!this.players.has(p.id)) return;
    this.players.delete(p.id);
    if (this.state === 'playing') { this.dropParts(p); if (p.carry) this.putDown(p); if (p.by) { const c = this.players.get(p.by); if (c) this.putDown(c); } }
    if (this.hostId === p.id) {
      const next = this.humans()[0];
      this.hostId = next ? next.id : null;
    }
    if (this.humans().length === 0) {
      this.stop();
      this.onEmpty();
      return;
    }
    if (this.state === 'lobby') this.broadcastLobby();
    else {
      // A missing player's key can now be picked up by anyone.
      this.fxMsg(`${p.name} left the game`);
      if (this.state === 'playing') { this.squadLost(p.sq); this.checkGameOver(); }
      this.broadcast({ t: 'host', hostId: this.hostId });
    }
  }

  broadcastLobby() {
    this.broadcast({
      t: 'lobby',
      code: this.code,
      hostId: this.hostId,
      max: this.max, squads: this.mode === 'coop' ? SQUADS.map((q) => ({ name: q.name, color: q.color, size: SQUAD_SIZE })) : [],
      mode: this.mode,
      bots: this.bots,
      botFill: BOT_FILL, botPlan: this.bots ? this.botPlan() : [],
      view: this.view,
      map: { id: this.firstMap, name: THEME_NAMES[this.firstMap] },
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color, sq: p.pick, cl: p.wish })),
      classes: CLASSES,
    });
  }

  broadcast(msg) {
    const s = JSON.stringify(msg);
    for (const p of this.players.values()) send(p.ws, s);
  }

  handle(p, m) {
    switch (m.t) {
      case 'input': {
        const i = p.input;
        i.up = !!m.up; i.down = !!m.down; i.left = !!m.left; i.right = !!m.right;
        i.shoot = !!m.shoot; i.interact = !!m.interact; i.sprint = !!m.sprint;
        if (Number.isFinite(m.aim)) i.aim = m.aim;
        i.part = m.part === 1 || m.part === 2 || m.part === 3 ? m.part : 0; i.on = Number.isFinite(m.on) ? m.on : 0;
        // counts your jumps, so a quick tap is never missed
        if (Number.isInteger(m.jn) && m.jn !== p.jn) { if (p.jn !== undefined) p.jumpT = 0.25; p.jn = m.jn; }
        i.mx = Number.isFinite(m.mx) ? clamp(m.mx, -1, 1) : 0;
        i.my = Number.isFinite(m.my) ? clamp(m.my, -1, 1) : 0;
        break;
      }
      case 'swap':
        // next (or previous) weapon you carry
        if (this.state === 'playing') {
          const all = ['pistol', ...p.guns.map((g) => g.type)];
          this.holdGun(p, (all.indexOf(p.weapon) + (m.d === -1 ? all.length - 1 : 1)) % all.length);
        }
        break;
      case 'squad':
        // lobby: pick a squad with room in it, or -1 to be placed automatically
        if (this.state === 'lobby' && this.mode === 'coop' && [-1, 0, 1, 2].includes(m.s)
          && (m.s < 0 || [...this.players.values()].filter((q) => q !== p && q.pick === m.s).length < SQUAD_SIZE)) { p.pick = m.s; this.broadcastLobby(); }
        break;
      case 'class':
        if (this.state === 'lobby' && (m.c === -1 || CLASSES[m.c])) { p.wish = m.c; this.broadcastLobby(); }
        break;
      case 'carry':
        if (this.state === 'playing') this.carry(p);
        break;
      case 'reload':
        if (this.state === 'playing') this.reload(p);
        break;
      case 'throw':
        if (this.state === 'playing') this.throwItem(p, m);
        break;
      case 'cannon':
        if (this.state === 'playing') this.growCannon(p, m.b);
        break;
      case 'rail':
        if (this.state === 'playing') this.lockRail(p);
        break;
      case 'nextThrow':
        if (this.state === 'playing') this.nextThrow(p);
        break;
      case 'mash':
        if (this.state === 'playing') this.mash(p);
        break;
      case 'slot':
        if (this.state === 'playing') this.holdGun(p, m.n - 1);
        break;
      case 'code':
        if (this.state === 'playing') this.tryCode(p, String(m.code || ''));
        break;
      case 'ping': {
        // A marker for the team. The client decides what was pinged (from what that
        // player can see); the server only checks it and passes it on.
        if (this.state !== 'playing' || p.escaped) break;
        const now = this.time || 0;
        if (now - (p.lastPing || -9) < 0.5) break;
        if (!Number.isFinite(m.x) || !Number.isFinite(m.y)) break;
        const kind = PING_KINDS.includes(m.kind) ? m.kind : 'go';
        p.lastPing = now;
        this.fx.push({ k: 'ping', id: p.id, x: r1(clamp(m.x, 0, this.w)), y: r1(clamp(m.y, 0, this.h)), kind,
          label: String(m.label || '').replace(/[^A-Za-z0-9 !'.\-]/g, '').slice(0, 18) });
        if (kind === 'key') this.sendBotToKey(clamp(m.x, 0, this.w), clamp(m.y, 0, this.h));
        break;
      }
      case 'light':
        if (this.state === 'playing' && !p.downed && !p.dead) p.light = !p.light;
        break;
      case 'mode':
        if (p.id === this.hostId && this.state === 'lobby' && (m.mode === 'coop' || m.mode === 'race')) {
          if (m.mode === 'coop' && this.players.size > COOP_MAX) { send(p.ws, { t: 'note', msg: `Co-op is for up to ${COOP_MAX} players.` }); break; }
          this.mode = m.mode;
          this.broadcastLobby();
        }
        break;
      case 'map':
        if (p.id === this.hostId && this.state === 'lobby') {
          this.firstMap = THEMES[(THEMES.indexOf(this.firstMap) + (m.d === -1 ? THEMES.length - 1 : 1)) % THEMES.length];
          this.broadcastLobby();
        }
        break;
      case 'view':
        if (p.id === this.hostId && this.state === 'lobby' && ['any', 'first', 'top'].includes(m.view)) {
          this.view = m.view;
          this.broadcastLobby();
        }
        break;
      case 'claim':
        if (this.state === 'playing' && p.sp > 0 && !p.loot && !p.downed && !p.dead) this.offerSkill(p);
        break;
      case 'loot':
        if ((this.state === 'playing' || this.state === 'intermission') && p.loot && Number.isInteger(m.i) && p.loot.opts[m.i]) this.takeLoot(p, m.i);
        break;
      case 'perk':
        if (this.state === 'intermission' && p.offer && p.offer.includes(m.id)) this.takePerk(p, m.id);
        break;
      case 'bots':
        if (p.id === this.hostId && this.state === 'lobby') {
          this.bots = !!m.on;
          this.broadcastLobby();
        }
        break;
      case 'start':
        if (p.id === this.hostId && this.state === 'lobby') this.startGame();
        break;
      case 'toLobby':
        if (p.id === this.hostId && this.state === 'gameover') this.backToLobby();
        break;
    }
  }

  // Someone pinged a key card: if a bot may take it, that bot now knows where it is and goes.
  sendBotToKey(x, y) {
    const key = this.keys.find((k) => !k.entered && !k.eaten && !k.hid && k.carrier === null && dist2(k.x, k.y, x, y) < 90 * 90);
    if (!key) return;
    const bot = this.standing().filter((b) => b.bot && this.mayTake(b, key)).sort((a, b) => dist2(a.x, a.y, x, y) - dist2(b.x, b.y, x, y))[0];
    if (!bot) return;
    bot.bot.mem.set('k' + key.id, { kind: 'key', ref: key, x: key.x, y: key.y });
    bot.bot.think = 0;
    this.fxMsg(`${bot.name}: on my way to that key card!`);
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ----- game lifecycle -----
  startGame() {
    this.removeBots();
    this.makeSquads();
    giveClasses([...this.players.values()]);
    this.state = 'playing';
    this.level = 0;
    this.zid = 1;
    this.kid = 1;
    for (const p of this.players.values()) {
      Object.assign(p, {
        hp: 100, downed: false, dead: false, bleed: 0, rv: 0,
        weapon: 'pistol', special: null, guns: [], sidearm: { type: 'pistol', ammo: Infinity }, rl: null, cover: null, over: 0, overT: 0, cn: [0, 0, 0], cp: 0, railT: RAIL_EVERY, peaT: 0, lock: null, th: { dome: 1, frag: 1, fire: 0 }, thSel: 'dome', thT: 0, hook: null, cd: 0, aim: 0,
        kills: 0, revives: 0, score: 0, streak: 0, lastKill: -99, escaped: 0, beamT: 0,
        battery: 100, light: true, noiseR: 0, perks: {}, offer: null, swUsed: 0, selfRv: 0,
        up: { dmg: 0, rate: 0, mag: 0 }, openT: 0, loot: null, parts: [], roll: 0, burstT: 0, lastT: 0, aura: 0,
        armorTier: cls(p).armor || 0, armor: ARMOR_TIERS[cls(p).armor || 0], hurtAt: -99,
        h: 0, vz: 0, air: false, on: null, jumpT: 0,
        xp: 0, xl: 0, sp: 0, danger: 1, stam: 1, tired: false, lamp: { long: 0, wide: 0, rear: 0, bar: 0 },
      });
    }
    this.nextLevel();
    this.stop();
    this.timer = setInterval(() => {
      // a fault in one lobby must not stop the others
      try { this.tick(); } catch (e) { if (!(this.faults = (this.faults || 0) + 1 & 63) || this.faults === 1) console.error(`Lobby ${this.code}:`, e); }
    }, 1000 / TICK_RATE);
  }

  backToLobby() {
    this.stop();
    this.state = 'lobby';
    this.zombies = [];
    this.bullets = [];
    this.removeBots();
    for (const p of this.players.values()) p.color = p.home;
    this.broadcastLobby();
  }

  nextLevel() {
    this.sentThings = null;
    if (this.level === 0) { this.swarmN = 0; this.wave = null; }
    // Swarms carry on from the last level: same count, and whoever was still chasing the team comes along.
    const follow = this.wave ? Math.min(FOLLOW_MAX, 8 + 4 * this.players.size, this.zombies.filter((z) => z.swarm && z.hp > 0).length + this.wave.toSpawn) : 0;
    this.level++;
    this.state = 'playing';
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.rng = mulberry32(this.seed);
    this.zombies = [];
    this.bullets = [];
    this.bossShots = [];
    this.hazards = [];
    this.thrown = []; this.domes = []; this.totems = [];
    for (const p of this.players.values()) p.hook = null;
    this.pickups = []; this.keys = []; this.vault = null;
    this.fx = [];
    this.levelTime = 0;
    this.tickN = 0;
    this.gateOpen = false;
    this.noises = [];
    this.placeCount = 0;     // race: how many players have escaped
    this.closeTimer = 0;     // race: seconds until the gate shuts after the first escape

    const n = this.players.size;
    this.theme = THEMES[(THEMES.indexOf(this.firstMap) + this.level - 1) % THEMES.length];
    this.mega = this.theme === 'deadcity';
    if (this.mega) this.setSize(CITY.w, CITY.h, CITY.gateX); else this.setSize(W, H, GATE_X);
    this.areas = []; this.rooms = []; this.portals = []; this.floors = []; this.cityLoot = [];
    const deep = this.mega ? CITY.streetH : this.h;   // the gate is always on the street level
    this.spawn = { x: 220, y: this.h / 2 };
    const gateY = 300 + this.rng() * (deep - 600);
    this.gate = { y: gateY };
    this.keypad = { x: this.gateX - 55, y: gateY - GATE_GAP / 2 - 60 };
    this.exitZone = { x: this.gateX + WALL_W, y: 0, w: this.w - this.gateX - WALL_W, h: deep };

    this.buildMap();

    // Players respawn at the start area. Downed/dead come back with partial health.
    let i = 0;
    for (const p of [...this.players.values()].sort((a, b) => a.sq - b.sq)) {
      const a = (i / Math.max(1, n)) * Math.PI * 2;
      // in the Dead City everyone starts in a different place
      const at = this.mega ? this.starts[(p.sq < 0 ? i : p.sq) % this.starts.length] : null;   // squads start together
      p.x = at ? at.x + (p.sq < 0 ? 0 : Math.cos(a) * 34) : this.spawn.x + Math.cos(a) * 50;
      p.y = at ? at.y + (p.sq < 0 ? 0 : Math.sin(a) * 34) : this.spawn.y + Math.sin(a) * 50;
      this.offTop(p);
      p.start = { x: p.x, y: p.y };
      if (p.loot) this.takeLoot(p, p.loot.safe);
      p.opened = 0;
      if (p.bot) p.bot = makeBotState();
      if (p.downed || p.dead) p.hp = 60;
      else p.hp = Math.min(100, p.hp + 30);
      p.battery = Math.max(p.battery, 60);   // a fresh level always starts with some charge
      p.downed = false; p.dead = false; p.bleed = 0; p.rv = 0; p.selfRv = 0; p.swUsed = 0;
      p.carry = 0; p.by = 0;
      p.keys = [];
      i++;
    }

    this.placeKeys();
    this.placePickups();
    this.placeSwitch();
    this.spawnBoss();
    this.hideKeys();
    this.placeParts();

    // Waves: calm countdown -> swarm -> cooldown -> swarm ...
    // The number never goes back to 1 during a run, and later levels give less time to get ready.
    this.wave = { state: 'calm', timer: Math.max(20, (this.mega ? 50 : 35) - 4 * (this.level - 1)), index: this.swarmN, here: 0, follow, toSpawn: 0, spawnAcc: 0 };

    // A few idle wanderers already roam the level.
    const idle = Math.round((4 + this.level * 2 + n) * 1.6) + (this.mega ? 40 : 0);
    for (let k = 0; k < idle; k++) this.spawnZombie(true);

    this.computeFlow();
    this.broadcast({
      t: 'level', view: this.view,
      lv: this.level,
      theme: this.theme,
      w: this.w, h: this.h, jump: 1, classes: CLASSES,
      seed: this.seed,
      obstacles: this.obstacles,
      wall: this.wallRects,
      door: this.door, vault: this.vault ? { x: this.vault.x, y: this.vault.y, w: this.vault.w, h: this.vault.h, wall: VAULT_WALL, color: (this.keys.find((k) => k.hid === 'vault') || {}).color } : null,
      gateX: this.gateX, wallW: WALL_W,
      keypad: this.keypad,
      exitZone: this.exitZone,
      tracks: this.theme === 'subway' ? this.tracks : [],
      spawn: this.spawn,
      areas: this.areas, rooms: this.rooms, portals: this.portals, floors: this.floors,
    });
    this.fxMsg(`Level ${this.level}: ${THEME_NAMES[this.theme]}`);
    if (this.level > 1) this.fxMsg(follow ? `${follow} ZOMBIE${follow > 1 ? 'S' : ''} FOLLOWED YOU! They join swarm ${this.swarmN + 1}` : `The dead keep coming. Swarm ${this.swarmN + 1} is next`);
    if (this.mega) {
      for (const p of this.players.values()) {
        const a = this.areas.find((r) => pointInRect(p.x, p.y, r));
        this.fx.push({ k: 'msg', id: p.id, text: `You are in: ${a ? a.name : 'THE STREETS'}. Blue stairs lead between the street and the basement` });
      }
    }
    this.fxMsg(this.mode === 'race'
      ? 'LAST ONE OUT: there is ONE key. Find it, open the gate, first one out wins!'
      : this.keys.length > 1 ? `${this.keys.length} squads, ${this.keys.length} keys. Every squad's key must be entered to open the gate` : 'Find your squad\'s key, then enter it at the gate');
    if (this.level === 1) for (const p of this.players.values()) if (CLASSES[p.cls]) this.fx.push({ k: 'msg', id: p.id, text: `You are a ${CLASSES[p.cls].name.toUpperCase()}. ${CLASSES[p.cls].desc}` });
    if (this.mode === 'coop') for (const p of this.players.values()) {
      const k = this.keyOf(p), how = k && { vault: 'locked in the VAULT. Get the power back on to open it', boss: `inside ${(this.zombies.find((z) => z.id === k.eaten) || {}).name}. Kill it`, swarm: 'carried by the swarm. Keep killing them' }[k.hid];
      if (how) this.fx.push({ k: 'msg', id: p.id, text: `You are in ${SQUADS[p.sq].name} SQUAD. Your key is ${how}` });
    }
  }

  buildMap() {
    const rng = this.rng;
    const gy = this.gate.y;
    const deep = this.mega ? CITY.streetH : this.h;
    // Gate wall with a door in the gap.
    this.wallRects = [
      { x: this.gateX, y: 0, w: WALL_W, h: gy - GATE_GAP / 2 },
      { x: this.gateX, y: gy + GATE_GAP / 2, w: WALL_W, h: deep - (gy + GATE_GAP / 2) },
    ];
    this.door = { x: this.gateX, y: gy - GATE_GAP / 2, w: WALL_W, h: GATE_GAP };

    if (this.mega) {
      const c = buildCity(this, gy);
      Object.assign(this, { obstacles: c.obstacles, areas: c.areas, rooms: c.rooms, portals: c.portals, floors: c.floors, cityLoot: c.loot, starts: c.starts });
      this.spawn = this.starts[0];
      this.rebuildSolids();
      this.reach = buildField(this, this.spawn.x, this.spawn.y);
      return;
    }

    // Keep clear areas around important spots.
    this.clearSpots = [
      { x: this.spawn.x, y: this.spawn.y, r: 220 },
      { x: this.gateX - 120, y: gy, r: 220 },
      { x: this.keypad.x, y: this.keypad.y, r: 90 },
    ];

    const obstacles = [];
    const GAP = 70;
    // Place one obstacle at (x, y) if it doesn't crowd others or block key spots.
    const put = (x, y, w, h, kind, gap = GAP) => {
      const rect = { x, y, w, h, kind };
      if (x < 40 || y < 40 || x + w > this.gateX - 40 || y + h > this.h - 40) return false;
      const overlaps = obstacles.some((o) =>
        x < o.x + o.w + gap && x + w + gap > o.x && y < o.y + o.h + gap && y + h + gap > o.y);
      if (overlaps) return false;
      if (this.clearSpots.some((s) => rectCircleDist2(rect, s.x, s.y) < s.r * s.r)) return false;
      obstacles.push({ x: r1(x), y: r1(y), w: r1(w), h: r1(h), kind });
      return true;
    };
    // Scatter `count` obstacles sized between the given width/height ranges.
    const tryPlace = (minW, maxW, minH, maxH, count, kind, gap = GAP) => {
      count = Math.round(count * this.area);
      let placed = 0;
      for (let tries = 0; tries < count * 40 && placed < count; tries++) {
        const w = minW + rng() * (maxW - minW);
        const h = minH + rng() * (maxH - minH);
        if (put(80 + rng() * (this.gateX - 160 - w), 80 + rng() * (this.h - 160 - h), w, h, kind, gap)) placed++;
      }
    };

    if (this.theme === 'hospital') {
      // Wards and operating rooms, with gurneys and cabinets in the halls.
      tryPlace(180, 360, 160, 300, 11, 'ward');
      tryPlace(44, 54, 90, 104, 14, 'bed', 55);
      tryPlace(90, 104, 44, 54, 6, 'bed', 55);
      tryPlace(28, 50, 28, 50, 16, 'cabinet', 50);
    } else if (this.theme === 'subway') {
      // Two train lines cross the station; gaps between the cars let you cross the tracks.
      this.tracks = [this.h * 0.2, this.h * 0.5, this.h * 0.8].map((y) => r1(y));
      for (const ty of this.tracks) {
        let x = 120 + rng() * 200;
        while (x < this.gateX - 400) {
          const len = 280 + rng() * 180;
          if (rng() < 0.75) put(x, ty - 38, len, 76, 'train', 40);
          x += len + 220 + rng() * 260;
        }
      }
      // Support pillars in a loose grid, then benches and turnstiles.
      for (let gx = 300; gx < this.gateX - 200; gx += 320) {
        for (let gy = 200; gy < this.h - 150; gy += 300) {
          if (rng() < 0.75) put(gx + (rng() - 0.5) * 80, gy + (rng() - 0.5) * 80, 44, 44, 'pillar', 60);
        }
      }
      tryPlace(80, 110, 24, 30, 12, 'bench', 60);
      tryPlace(24, 30, 60, 80, 6, 'turnstile', 70);
    } else if (this.theme === 'forest') {
      // Dense trees, boulders and fallen logs: lots of places for things to hide.
      tryPlace(50, 100, 50, 100, 40, 'tree', 55);
      tryPlace(40, 110, 40, 90, 12, 'rock', 60);
      tryPlace(140, 220, 26, 34, 5, 'log', 70);
      tryPlace(26, 34, 140, 220, 4, 'log', 70);
    } else {
      tryPlace(140, 380, 140, 380, 12, 'building');
      tryPlace(40, 80, 40, 80, 28, 'crate');
      tryPlace(60, 110, 60, 110, 8, 'car');
    }
    this.obstacles = obstacles;
    this.rebuildSolids();
    this.reach = null;
  }

  rebuildSolids() {
    this.solids = [...this.obstacles, ...this.wallRects];
    if (!this.gateOpen) this.solids.push(this.door);
    if (this.vault) this.solids.push(...(this.vault.open ? this.vault.walls : [this.vault]));   // shut: one solid block
    // Flow-field blocked cells.
    this.blocked = new Uint8Array(this.gw * this.gh);
    this.tops = new Float32Array(this.gw * this.gh);   // how high the thing in each blocked cell is
    for (const o of this.obstacles) if (o.top === undefined) o.top = topOf(o);
    for (const s of this.solids) {
      // every cell whose centre is within 8 px of the box
      const x0 = Math.max(0, Math.floor((s.x - 8) / CELL - 0.5) + 1), x1 = Math.min(this.gw - 1, Math.ceil((s.x + s.w + 8) / CELL - 0.5) - 1);
      const y0 = Math.max(0, Math.floor((s.y - 8) / CELL - 0.5) + 1), y1 = Math.min(this.gh - 1, Math.ceil((s.y + s.h + 8) / CELL - 0.5) - 1);
      for (let gy = y0; gy <= y1; gy++) {
        this.blocked.fill(1, gy * this.gw + x0, gy * this.gw + x1 + 1);
        for (let gx = x0; gx <= x1; gx++) this.tops[gy * this.gw + gx] = Math.max(this.tops[gy * this.gw + gx], s.top || 99);
      }
    }
    // Stairs: standing where a pad lets you out is one step from standing on that pad.
    this.links = new Map();
    for (const q of this.portals) {
      const out = Math.floor(q.ty / CELL) * this.gw + Math.floor(q.tx / CELL), from = [];
      for (let y = Math.floor(q.y / CELL); y <= Math.floor((q.y + q.h) / CELL); y++) {
        for (let x = Math.floor(q.x / CELL); x <= Math.floor((q.x + q.w) / CELL); x++) {
          if (!this.blocked[y * this.gw + x] && pointInRect((x + 0.5) * CELL, (y + 0.5) * CELL, q)) from.push(y * this.gw + x);
        }
      }
      this.links.set(out, from);
    }
  }

  freePoint(minFromSpawn, avoid = [], minApart = 0) {
    for (let t = 0; t < 400; t++) {
      const relax = t > 200 ? 0.5 : 1;
      const x = 120 + this.rng() * (this.gateX - 300);
      const y = 120 + this.rng() * (this.h - 240);
      if (dist2(x, y, this.spawn.x, this.spawn.y) < (minFromSpawn * relax) ** 2) continue;
      if (this.solids.some((s) => rectCircleDist2(s, x, y) < 40 * 40)) continue;
      if (this.reach && this.reach[Math.floor(y / CELL) * this.gw + Math.floor(x / CELL)] === -1) continue;
      if (this.portals.some((q) => dist2(x, y, q.x + 40, q.y + 36) < 130 * 130)) continue;
      if (avoid.some((a) => dist2(x, y, a.x, a.y) < (minApart * relax) ** 2)) continue;
      return { x: r1(x), y: r1(y) };
    }
    return this.mega ? { x: this.spawn.x + 40, y: this.spawn.y } : { x: r1(this.spawn.x + 300), y: r1(this.spawn.y) };
  }

  placeKeys() {
    // One passcode key per player, each with its own 4-digit code.
    this.keys = [];
    if (this.mode === 'race') {
      // One key, no owner: whoever finds it can open the gate.
      const pos = this.freePoint(1100, [], 0);
      const code = String(1000 + Math.floor(this.rng() * 9000));
      this.keys.push({ id: this.kid++, sq: -1, color: '#ffd54f', code, x: pos.x, y: pos.y, carrier: null, entered: false });
      return;
    }
    // Co-op: one key for each squad that has players in it.
    const codes = new Set();
    SQUADS.forEach((q, sq) => {
      if (!this.inSquad(sq).length) return;
      let code;
      do code = String(1000 + Math.floor(this.rng() * 9000)); while (codes.has(code));
      codes.add(code);
      const pos = this.freePoint(800, this.keys, 600);
      this.keys.push({ id: this.kid++, sq, color: q.color, code, x: pos.x, y: pos.y, carrier: null, entered: false });
    });
  }

  // Squad keys: each one is a different challenge, shuffled every level: inside the boss, locked in
  // the vault until the power is back on, or carried by the swarm.
  // The race key can turn up in a different way: lying in the open, packed in a
  // loot crate, carried by a swarm zombie, or already inside the boss.
  hideKeys() {
    const boss = this.zombies.find((z) => z.boss && !z.big);
    const crates = [...this.crates];
    if (this.mode === 'coop') {
      const ways = ['boss', 'vault', 'swarm'].sort(() => Math.random() - 0.5);
      for (const key of this.keys) {
        const way = ways.pop();
        if (way === 'boss' && boss) { key.hid = 'boss'; key.eaten = boss.id; boss.eaten.push(key.id); }
        else if (way === 'vault' && this.placeVault()) key.hid = 'vault';
        else { key.hid = 'swarm'; key.kills = 0; }
      }
      return;
    }
    for (const key of this.keys) {
      const r = Math.random();
      if (r < 0.4) continue;                                  // out in the open
      if (r < 0.65 && crates.length) {
        // a crate at a fair distance from its owner
        const s = this.spawn;
        const fair = crates.filter((c) => { const d = dist2(c.x, c.y, s.x, s.y); return d > 500 * 500 && d < 3600 * 3600; });
        const c = (fair.length ? fair : crates)[Math.floor(Math.random() * (fair.length || crates.length))];
        crates.splice(crates.indexOf(c), 1);
        key.hid = 'crate'; key.crate = c.id;
      } else if (r < 0.85 || !boss) { key.hid = 'swarm'; key.kills = 0; }
      else { key.hid = 'boss'; key.eaten = boss.id; boss.eaten.push(key.id); }
    }
  }

  dropKey(key, x, y, how) {
    const pos = { x, y };
    for (const s of this.solids) pushOutRect(pos, 14, s);
    key.hid = null; key.eaten = null;
    key.x = r1(pos.x); key.y = r1(pos.y);
    this.fx.push({ k: 'drop', x: key.x, y: key.y });
    this.fxMsg(`${this.keyName(key)} key card ${how}!`);
  }

  // Anything that steps on a stair pad comes out on the other floor.
  climb(e) {
    for (const q of this.portals) {
      if (!pointInRect(e.x, e.y, q)) continue;
      e.x = q.tx + (Math.random() - 0.5) * 20; e.y = q.ty + (Math.random() - 0.5) * 20;
      return true;
    }
    return false;
  }

  floorAt(y) { return this.mega && y > CITY.streetH ? 1 : 0; }

  spawnBoss() {
    const n = this.players.size;
    const def = BOSSES[(this.level - 1) % BOSSES.length];
    const round = Math.floor((this.level - 1) / BOSSES.length);
    let pos = this.freePoint(900, [], 0);
    // nobody should start next to it
    for (let t = 0; this.mega && t < 40 && [...this.players.values()].some((p) => dist2(p.x, p.y, pos.x, pos.y) < 900 * 900); t++) pos = this.freePoint(0, [], 0);
    const hp = (600 + 220 * n) * (1 + 0.3 * (this.level - 1));
    this.zombies.push({
      id: this.zid++, type: 'boss', boss: true,
      name: round > 0 ? `${def.name} ${'I'.repeat(round + 1)}` : def.name, variant: def.variant,
      x: pos.x, y: pos.y, r: BOSS_R, hp, maxHp: hp,
      speed: BOSS_SPEED + this.level * 2, dmg: BOSS_DMG, cd: 0, atkCd: 3, aggroT: 0, state: 'idle', stT: 0, ta: 0,
      a: 0, aggro: true, swarm: false, wa: 0, wt: 0, eaten: [],
    });
    this.fxMsg(`${this.zombies.at(-1).name} is loose. It eats passcode keys!`);
  }

  spawnBig() {
    const people = this.standing();
    if (!people.length || this.zombies.some((z) => z.big)) return;
    let pos = null;
    for (let t = 0; t < 60 && !pos; t++) {
      const p = people[Math.floor(Math.random() * people.length)];
      const s = this.spotNear(p.x, p.y, 650, 1050, 30);
      if (s && this.floorAt(s.y) === this.floorAt(p.y) && this.flow && this.flow[Math.floor(s.y / CELL) * this.gw + Math.floor(s.x / CELL)] !== -1) pos = s;
    }
    if (!pos) pos = this.freePoint(500, [], 0);
    const nth = this.swarmN / BIG_EVERY, hp = (2200 + 850 * this.players.size) * (1 + 0.35 * (nth - 1));
    this.zombies.push({
      id: this.zid++, type: 'boss', boss: true, big: true, name: nth > 1 ? `The Colossus ${'I'.repeat(Math.min(nth, 3))}` : 'The Colossus', variant: 4,
      // cr: it squeezes through doors as if it were smaller
      x: pos.x, y: pos.y, r: BIG_R, cr: 24, hp, maxHp: hp, speed: 72, dmg: 32, cd: 0, atkCd: 3, aggroT: 0, state: 'idle', stT: 0, ta: 0,
      a: 0, aggro: true, swarm: false, wa: 0, wt: 0, eaten: [],
    });
    // everyone without a shield dome gets one dropped close by
    for (const p of this.players.values()) {
      if (p.bot || p.dead || p.th.dome) continue;
      const s = this.spotNear(p.x, p.y, 50, 160, 20) || p;
      this.pickups.push({ id: this.kid++, kind: 'dome', x: r1(s.x), y: r1(s.y) });
    }
    this.fx.push({ k: 'enrage', x: r1(pos.x), y: r1(pos.y) });
    this.fxMsg('THE COLOSSUS IS HERE! Throw a shield dome and its acid flies right back');
  }

  // Killing the Colossus pays: huge XP for the whole team and a pile of loot.
  bigReward(z, killer) {
    this.fx.push({ k: 'boom', x: r1(z.x), y: r1(z.y) });
    this.noises.push({ x: z.x, y: z.y, r: 1100 });
    for (const p of this.players.values()) if (!p.dead) this.addXp(p, p === killer ? BIG_XP * 1.3 : BIG_XP);
    const top = CRATE_TIERS[2], n = this.humans().length;
    const drops = ['crate', 'crate', 'crate', top[Math.floor(Math.random() * 3)], top[Math.floor(Math.random() * 3)], 'ammo', 'ammo', 'med', 'med', 'armor', 'battery', 'dome', 'frag', 'fire', 'over'];
    for (let i = 1; i < n; i++) drops.push('crate');
    drops.forEach((kind, i) => {
      const a = (i / drops.length) * Math.PI * 2, s = this.spotNear(z.x, z.y, 30, 170, 22);
      const pos = s || { x: z.x + Math.cos(a) * 60, y: z.y + Math.sin(a) * 60 };
      if (!s) for (const o of this.solids) pushOutRect(pos, 16, o);
      if (kind === 'crate') this.crates.push({ id: this.kid++, x: r1(pos.x), y: r1(pos.y), prog: 0 });
      else this.pickups.push({ id: this.kid++, kind, x: r1(pos.x), y: r1(pos.y) });
    });
    this.fxMsg(`${z.name.toUpperCase()} IS DEAD! +${BIG_XP} XP for everyone, and look at that loot!`);
  }

  bossEat(boss, key, from) {
    key.eaten = boss.id;
    key.carrier = null;
    boss.eaten.push(key.id);
    if (from) from.keys = from.keys.filter((k) => k !== key.id);
    this.fx.push({ k: 'gulp', x: r1(boss.x), y: r1(boss.y) });
    this.fxMsg(`${boss.name} ATE ${this.keyName(key)} key! Kill it to get it back`);
  }

  // Zombie health: up with every swarm of the run and with every level.
  toughness() { return 1 + SWARM_HP * Math.max(0, this.swarmN - 1) + 0.1 * (this.level - 1); }

  addZombie(type, x, y) {
    const t = ZTYPES[type];
    const hpScale = this.toughness();
    const z = {
      id: this.zid++, type, x, y, r: t.r,
      hp: t.hp * hpScale, maxHp: t.hp * hpScale,
      speed: t.speed * (0.9 + Math.random() * 0.2), dmg: t.dmg,
      cd: 0.5, a: 0, aggro: true, swarm: false, wa: 0, wt: 0,
    };
    this.zombies.push(z);
    return z;
  }

  // A free spot at a given distance from (x, y), or null.
  spotNear(x, y, minD, maxD, r = 20) {
    for (let i = 0; i < 25; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = minD + Math.random() * (maxD - minD);
      const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (px < r || py < r || px > this.gateX - r || py > this.h - r) continue;
      if (this.solids.some((s) => rectCircleDist2(s, px, py) < (r + 4) ** 2)) continue;
      return { x: px, y: py };
    }
    return null;
  }

  updateBoss(z, standing) {
    z.aggroT -= DT;
    z.atkCd -= DT;
    const enraged = z.hp / z.maxHp < 0.4;
    if (enraged && !z.enraged) {
      z.enraged = true;
      z.speed *= 1.25;
      this.fx.push({ k: 'enrage', x: r1(z.x), y: r1(z.y) });
      this.fxMsg(`${z.name} is ENRAGED!`);
    }
    let target = null, best = Infinity;
    for (const p of standing) {
      const d = dist2(p.x, p.y, z.x, z.y);
      if (d < best) { best = d; target = p; }
    }
    const tDist = Math.sqrt(best);

    // --- attack states ---
    if (z.state === 'stun') {
      z.stT -= DT;
      if (z.stT <= 0) z.state = 'idle';
      return;
    }
    if (z.state === 'charge') {
      z.stT -= DT;
      const nx = z.x + Math.cos(z.ta) * 560 * DT, ny = z.y + Math.sin(z.ta) * 560 * DT;
      const blocked = nx < z.r || ny < z.r || nx > this.w - z.r || ny > this.h - z.r ||
        this.solids.some((s) => rectCircleDist2(s, nx, ny) < (z.cr || z.r) ** 2);
      if (blocked) {
        // Smashed into a wall: stunned and wide open for a moment.
        z.state = 'stun'; z.stT = 1.4;
        this.fx.push({ k: 'slam', x: r1(z.x), y: r1(z.y) });
        this.fxMsg(`${z.name} hit a wall and is stunned!`);
        return;
      }
      z.x = nx; z.y = ny; z.a = z.ta;
      for (const p of standing) {
        if (z.hitSet.has(p.id) || dist2(p.x, p.y, z.x, z.y) > (z.r + PLAYER_R + 4) ** 2) continue;
        z.hitSet.add(p.id);
        // thrown to the side of the charge
        const side = Math.sign((p.x - z.x) * -Math.sin(z.ta) + (p.y - z.y) * Math.cos(z.ta)) || 1;
        this.shove(p, -Math.sin(z.ta) * side * 70 + Math.cos(z.ta) * 30, Math.cos(z.ta) * side * 70 + Math.sin(z.ta) * 30);
        this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) });
        this.hurt(p, 30);
      }
      if (z.stT <= 0) { z.state = 'idle'; z.atkCd = this.bossCooldown(z); }
      return;
    }
    if (z.state === 'reel') {
      // stands still hauling the chain in
      const v = this.players.get(z.reel);
      if (v && v.hook && v.hook.by === z.id && (z.stT -= DT) > 0) { z.a = Math.atan2(v.y - z.y, v.x - z.x); return; }
      z.state = 'idle';
    }
    if (z.variant === 3 && !z.totems && tDist < 700) this.plantTotems(z);
    if (z.variant === 0 && z.aggroT > -2 && tDist < 800 && (z.dripT = (z.dripT || 0) - DT) <= 0) {
      // the Gorger drips acid wherever it walks, and the puddles spread
      z.dripT = z.enraged ? 0.9 : 1.4;
      if (this.hazards.length < 24) this.hazards.push({ kind: 'acid', x: z.x, y: z.y, r: 24, grow: 5, maxR: 78, life: 15, max: 15, dps: 12 });
    }
    if (z.state === 'spray') {
      // a hose of acid that slowly follows its target: dodge it, or throw it back with a shield
      z.stT -= DT;
      if (target) {
        let da = Math.atan2(target.y - z.y, target.x - z.x) - z.ta;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        z.ta += clamp(da, -1.1 * DT, 1.1 * DT);
      }
      z.a = z.ta;
      z.acc += DT * (z.enraged ? 24 : 17);
      while (z.acc >= 1) {
        z.acc--;
        const a = z.ta + (Math.random() - 0.5) * 0.3, v = 400 + Math.random() * 90;
        this.bossShots.push({ kind: 'spray', x: z.x + Math.cos(a) * z.r, y: z.y + Math.sin(a) * z.r, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1.7, dmg: 4, r: 8 });
      }
      if (z.stT <= 0) { z.state = 'idle'; z.atkCd = this.bossCooldown(z); }
      return;
    }
    if (z.state === 'windup') {
      z.stT -= DT;
      // Aimed attacks track the target until just before they fire.
      if (target && z.stT > 0.25 && ['spray', 'spit', 'charge', 'hook', 'belch', 'sweep'].includes(z.atk)) {
        z.ta = Math.atan2(target.y - z.y, target.x - z.x);
        z.a = z.ta;
      }
      if (z.stT <= 0) this.bossAttack(z, target, standing);
      return;
    }

    // --- movement: hunt keys, or chase players ---
    const groundKeys = z.big ? [] : this.keys.filter((k) => !k.entered && !k.eaten && !k.hid && k.carrier === null);
    let goal = null;
    if (groundKeys.length && z.aggroT <= 0 && !(target && tDist < 300)) {
      let kb = Infinity;
      for (const k of groundKeys) {
        const d = dist2(k.x, k.y, z.x, z.y);
        if (d < kb) { kb = d; goal = k; }
      }
    }
    let dirX = 0, dirY = 0;
    if (goal) {
      const l = Math.hypot(goal.x - z.x, goal.y - z.y) || 1;
      dirX = (goal.x - z.x) / l; dirY = (goal.y - z.y) / l;
      if (this.mega && l > 60) {
        // the city is full of walls, so walk a real route to the key
        if (z.pathKey !== goal.id || (z.pathT -= DT) <= 0) { z.path = buildField(this, goal.x, goal.y); z.pathKey = goal.id; z.pathT = 4; }
        const s = stepDir(this, z.path, z, goal);
        dirX = s.x; dirY = s.y;
      }
      if (l < z.r + 12) this.bossEat(z, goal, null);
    } else if (target) {
      const f = this.flowDir(z, target);
      if (f) { dirX = f.x; dirY = f.y; }
      else { dirX = (target.x - z.x) / (tDist || 1); dirY = (target.y - z.y) / (tDist || 1); }
    }
    z.x += dirX * z.speed * DT;
    z.y += dirY * z.speed * DT;
    if (dirX || dirY) z.a = Math.atan2(dirY, dirX);
    this.climb(z);

    // --- bite: hurts, and swallows a key if the victim is carrying one ---
    if (target && z.cd <= 0) {
      const reach = z.r + PLAYER_R + 8;
      if (this.canHit(z, target, best, reach)) {
        z.cd = 1.1;
        this.fx.push({ k: 'hurt', id: target.id, x: r1(target.x), y: r1(target.y) });
        const carried = this.keys.find((k) => k.carrier === target.id && !k.entered);
        if (carried && !z.big) this.bossEat(z, carried, target);
        this.hurt(target, z.dmg);
      }
    }

    // --- start a special attack ---
    const fighting = z.aggroT > 0 || tDist < 350 || groundKeys.length === 0;
    if (target && fighting && z.atkCd <= 0) {
      const options = BOSS_ATTACKS[z.variant].filter((a) => tDist >= ATTACK_RANGE[a][0] && tDist <= ATTACK_RANGE[a][1]);
      if (options.length) {
        z.atk = options[Math.floor(Math.random() * options.length)];
        z.state = 'windup';
        z.stT = WINDUP[z.atk] * (z.enraged ? 0.7 : 1);
        z.ta = Math.atan2(target.y - z.y, target.x - z.x);
        this.fx.push({ k: 'windup', x: r1(z.x), y: r1(z.y), atk: z.atk });
      }
    }
  }

  bossCooldown(z) {
    return (z.enraged ? 2.0 : 3.2) + Math.random() * 1.5;
  }

  bossAttack(z, target, standing) {
    const ta = z.ta;
    const fwd = (d) => ({ x: z.x + Math.cos(ta) * d, y: z.y + Math.sin(ta) * d });
    z.state = 'idle';
    z.atkCd = this.bossCooldown(z);
    switch (z.atk) {
      case 'spray':
        z.state = 'spray'; z.stT = 2.6; z.acc = 0; z.atkCd = 0;
        this.fx.push({ k: 'spit', x: r1(z.x), y: r1(z.y) });
        break;
      case 'spit': {
        // Lobs globs of bile that splash into acid pools.
        const n = z.enraged ? 5 : 3;
        const range = target ? Math.min(620, Math.hypot(target.x - z.x, target.y - z.y)) : 400;
        for (let i = 0; i < n; i++) {
          const a = ta + (i - (n - 1) / 2) * 0.24;
          const o = fwd(z.r);
          this.bossShots.push({ kind: 'bile', x: o.x, y: o.y, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, life: range / 380, dmg: 10, r: 9 });
        }
        this.fx.push({ k: 'spit', x: r1(z.x), y: r1(z.y) });
        break;
      }
      case 'slam': {
        this.fx.push({ k: 'slam', x: r1(z.x), y: r1(z.y) });
        for (const p of standing) {
          const d = Math.hypot(p.x - z.x, p.y - z.y);
          if (d >= (z.big ? BOSS_SLAM_R * 1.9 : BOSS_SLAM_R)) continue;
          const ux = (p.x - z.x) / (d || 1), uy = (p.y - z.y) / (d || 1);
          this.shove(p, ux * 55, uy * 55);
          this.hurt(p, BOSS_SLAM_DMG);
        }
        break;
      }
      case 'belch': {
        // A cone of lingering toxic gas.
        for (const d of [70, 140, 215]) {
          const c = fwd(d);
          this.hazards.push({ kind: 'gas', x: c.x, y: c.y, r: 60 + d * 0.12, life: 6, max: 6, dps: 11 });
        }
        this.fx.push({ k: 'belch', x: r1(z.x), y: r1(z.y), a: +ta.toFixed(2) });
        break;
      }
      case 'spawn': {
        // Pustules burst and runners crawl out.
        const n = Math.min(6, 2 + this.players.size);
        for (let i = 0; i < n; i++) {
          const s = this.spotNear(z.x, z.y, z.r + 20, z.r + 60, 12);
          if (s && this.zombies.length < 230) this.addZombie('runner', s.x, s.y);
        }
        this.fx.push({ k: 'burst', x: r1(z.x), y: r1(z.y) });
        break;
      }
      case 'charge': {
        z.state = 'charge';
        z.stT = 0.95;
        z.hitSet = new Set();
        this.fx.push({ k: 'charge', x: r1(z.x), y: r1(z.y) });
        z.atkCd = 0;
        break;
      }
      case 'hook': {
        // Chain hook: drags whoever it hits right up to the Butcher.
        const o = fwd(z.r);
        this.bossShots.push({ kind: 'hook', owner: z.id, x: o.x, y: o.y, vx: Math.cos(ta) * 760, vy: Math.sin(ta) * 760, life: 0.75, dmg: 8, r: 10 });
        this.fx.push({ k: 'hook', x: r1(z.x), y: r1(z.y) });
        break;
      }
      case 'sweep': {
        // Wide cleaver swing in front.
        this.fx.push({ k: 'sweep', x: r1(z.x), y: r1(z.y), a: +ta.toFixed(2) });
        for (const p of standing) {
          const d = Math.hypot(p.x - z.x, p.y - z.y);
          if (d > z.r + 80) continue;
          let da = Math.atan2(p.y - z.y, p.x - z.x) - ta;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          if (Math.abs(da) > 1.1) continue;
          const ux = (p.x - z.x) / (d || 1), uy = (p.y - z.y) / (d || 1);
          this.shove(p, ux * 50, uy * 50);
          this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) });
          this.hurt(p, 24);
        }
        break;
      }
      case 'spikes': {
        // Rings of bone shards in every direction.
        const rings = z.enraged ? 2 : 1, n = 14;
        for (let ring = 0; ring < rings; ring++) {
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + ring * (Math.PI / n);
            const sp = 380 + ring * 90;
            this.bossShots.push({ kind: 'bone', x: z.x + Math.cos(a) * z.r, y: z.y + Math.sin(a) * z.r, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1.7, dmg: 14, r: 7 });
          }
        }
        this.fx.push({ k: 'spikes', x: r1(z.x), y: r1(z.y) });
        break;
      }
      case 'summon': {
        // The dead rise from the ground around the survivors.
        const n = Math.min(8, 2 + this.players.size * 1.5);
        for (let i = 0; i < n; i++) {
          const p = standing[Math.floor(Math.random() * standing.length)];
          if (!p) break;
          const s = this.spotNear(p.x, p.y, 150, 240, 14);
          if (!s || this.zombies.length >= 230) continue;
          const zz = this.addZombie(Math.random() < 0.25 ? 'runner' : 'walker', s.x, s.y);
          zz.cd = 1;
          this.fx.push({ k: 'rise', x: r1(s.x), y: r1(s.y) });
        }
        this.fxMsg(`${z.name} raises the dead!`);
        break;
      }
      case 'teleport': {
        const p = standing[Math.floor(Math.random() * standing.length)];
        const s = p && this.spotNear(p.x, p.y, 170, 260, z.r);
        if (s) {
          this.fx.push({ k: 'tp', x: r1(z.x), y: r1(z.y) });
          z.x = s.x; z.y = s.y;
          z.a = Math.atan2(p.y - z.y, p.x - z.x);
          this.fx.push({ k: 'tp', x: r1(z.x), y: r1(z.y) });
          z.atkCd = 0.8; // quick follow-up
        }
        break;
      }
    }
  }

  updateBossShots() {
    const standing = this.standing();
    const pool = (x, y) => this.hazards.push({ kind: 'acid', x, y, r: 52, life: 5, max: 5, dps: 14 });
    for (const s of this.bossShots) {
      const px = s.x, py = s.y;
      s.x += s.vx * DT; s.y += s.vy * DT;
      s.life -= DT;
      const out = s.x < 0 || s.y < 0 || s.x > this.w || s.y > this.h;
      if (out || this.solids.some((r) => pointInRect(s.x, s.y, r) && !standing.some((p) => p.on === r))) {
        s.dead = true;
        if (!s.by && (s.kind === 'bile' || (s.kind === 'spray' && Math.random() < 0.12))) pool(px, py);
        continue;
      }
      if (s.by) {
        // bounced off a dome: now it hurts whatever sent it
        const z = this.zombies.find((q) => q.hp > 0 && segCircle(px, py, s.x, s.y, q.x, q.y, q.r + s.r));
        if (z) {
          s.dead = true;
          z.hp -= DEFLECT_DMG[s.kind] || 45;
          z.aggro = true;
          this.fx.push({ k: 'hit', x: r1(z.x), y: r1(z.y), a: +Math.atan2(s.vy, s.vx).toFixed(2) });
          if (z.hp <= 0) this.killZombie(z, s.by);
        } else if (s.life <= 0) s.dead = true;
        continue;
      }
      const dome = this.domeAt(s.x, s.y);
      if (dome) {
        // bounces off the dome, straight back at a boss if one is around
        dome.hp -= s.kind === 'spray' ? 0.7 : 4;
        if (s.kind === 'hook') { s.dead = true; this.fx.push({ k: 'block', x: r1(s.x), y: r1(s.y) }); continue; }
        const z = this.zombies.find((q) => q.boss && q.hp > 0 && dist2(q.x, q.y, s.x, s.y) < 900 * 900);
        const sp = Math.hypot(s.vx, s.vy) * 1.3, a = (z ? Math.atan2(z.y - s.y, z.x - s.x) : Math.atan2(s.y - dome.y, s.x - dome.x)) + (Math.random() - 0.5) * 0.15;
        s.vx = Math.cos(a) * sp; s.vy = Math.sin(a) * sp; s.by = dome.owner; s.life = 1.6;
        this.fx.push({ k: 'deflect', x: r1(s.x), y: r1(s.y) });
        continue;
      }
      for (const p of standing) {
        if (!segCircle(px, py, s.x, s.y, p.x, p.y, PLAYER_R + s.r)) continue;
        s.dead = true;
        this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) });
        if (s.kind === 'bile') pool(p.x, p.y);
        if (s.kind === 'hook') {
          const boss = this.zombies.find((z) => z.id === s.owner && z.hp > 0);
          if (boss) {
            p.hook = { by: boss.id, hp: 100, t: 4 };
            boss.state = 'reel'; boss.stT = 4; boss.reel = p.id;
            this.fx.push({ k: 'hooked', id: p.id, x: r1(p.x), y: r1(p.y) });
          }
        }
        this.hurt(p, s.dmg);
        break;
      }
      if (!s.dead && !s.by && s.life <= 0) {
        s.dead = true;
        if (s.kind === 'bile') pool(s.x, s.y);
      }
    }
    this.bossShots = this.bossShots.filter((s) => !s.dead);
    this.zombies = this.zombies.filter((z) => z.hp > 0);

    // Acid pools and gas clouds hurt anyone standing in them (armor still helps).
    for (const h of this.hazards) {
      h.life -= DT;
      if (h.grow && h.r < h.maxR) h.r = Math.min(h.maxR, h.r + h.grow * DT);
      if (h.kind === 'fire') {   // Molotov: only burns the dead
        for (const z of this.zombies) if (z.hp > 0 && dist2(z.x, z.y, h.x, h.y) < (h.r + z.r) ** 2) { z.burn = BURN_TIME; z.burnOwner = h.owner; z.aggro = true; if (z.boss) z.aggroT = 6; }
        continue;
      }
      for (const p of standing) {
        if (p.downed || dist2(p.x, p.y, h.x, h.y) > h.r * h.r || this.domeAt(p.x, p.y)) continue;
        this.hurt(p, h.dps * DT);
        p.hzT = (p.hzT || 0) - DT;
        if (p.hzT <= 0) { p.hzT = 0.6; this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) }); }
      }
    }
    this.hazards = this.hazards.filter((h) => h.life > 0);
  }

  // The fuse box: bolted to a wall somewhere, sparking. It needs a fuse, with two or more
  // people also a car battery, and then someone has to stand there and repair it.
  placeSwitch() {
    const old = this.power;
    const people = [...this.players.values()];
    const ok = (x, y) => {
      if (this.reach && this.reach[Math.floor((y + 20) / CELL) * this.gw + Math.floor(x / CELL)] === -1) return false;
      if (old && dist2(x, y, old.x, old.y) < 1200 * 1200) return false;
      if (!this.mega) return dist2(x, y, this.spawn.x, this.spawn.y) > 500 * 500;
      return people.some((p) => { const d = dist2(p.x, p.y, x, y); return d > 600 * 600 && d < 2600 * 2600; });
    };
    let pos = null;
    const walls = this.obstacles.filter((o) => o.w >= 90 && ['building', 'ward', 'train', 'bwall', 'crate', 'log', 'rock', 'tree'].includes(o.kind) && o.s !== 'bars');
    for (let t = 0; t < 300 && !pos && walls.length; t++) {
      const o = walls[Math.floor(Math.random() * walls.length)];
      const x = r1(o.x + 30 + Math.random() * (o.w - 60)), y = o.y + o.h + 14;
      if (x > this.gateX - 200 || y > this.h - 60) continue;
      if (this.solids.some((q) => q !== o && rectCircleDist2(q, x, y + 22) < 34 * 34)) continue;
      if ([...this.crates, ...this.keys, this.keypad].some((c) => dist2(c.x, c.y, x, y) < 150 * 150)) continue;
      if (ok(x, y)) pos = { x, y };
    }
    if (!pos) pos = this.freePoint(500, [...this.crates, ...this.keys, this.keypad], 200);
    this.power = { x: pos.x, y: pos.y, t: 0, prog: 0, fuse: 1, batt: this.humans().length > 1 ? 1 : 0, src: null };
  }

  // Hide the parts the fuse box needs.
  placeParts() {
    const s = this.power, people = [...this.players.values()];
    this.pickups = this.pickups.filter((k) => k.kind !== 'fuse' && k.kind !== 'carbatt');
    for (const p of people) p.parts = [];
    const near = (q) => !this.mega || people.some((p) => dist2(p.x, p.y, q.x, q.y) < 2600 * 2600);
    const spot = () => { let q = this.freePoint(300, [], 0); for (let i = 0; i < 60 && !near(q); i++) q = this.freePoint(0, [], 0); return q; };
    const boss = this.zombies.find((z) => z.boss && !z.big && z.hp > 0);
    const crates = this.crates.filter(near);
    const r = Math.random();
    if (r < 0.3 && crates.length) { s.src = 'crate'; s.crate = crates[Math.floor(Math.random() * crates.length)].id; }
    else if (r < 0.55) { s.src = 'swarm'; s.kills = 0; }
    else if (r < 0.65 && boss) s.src = 'boss';
    else { const q = spot(); this.pickups.push({ id: this.kid++, kind: 'fuse', x: q.x, y: q.y }); }
    if (s.batt) {
      // car batteries lie beside cars, where there are any
      let q = null;
      const cars = this.obstacles.filter((o) => o.kind === 'car' && near(o));
      for (let i = 0; i < 40 && !q && cars.length; i++) {
        const c = cars[Math.floor(Math.random() * cars.length)];
        const x = c.x + c.w + 26, y = r1(c.y + c.h / 2);
        if (!this.solids.some((o) => rectCircleDist2(o, x, y) < 22 * 22) && !(this.reach && this.reach[Math.floor(y / CELL) * this.gw + Math.floor(x / CELL)] === -1)) q = { x, y };
      }
      if (!q) q = spot();
      this.pickups.push({ id: this.kid++, kind: 'carbatt', x: q.x, y: q.y });
    }
  }

  dropFuse(x, y, how) {
    const pos = { x, y };
    for (const o of this.solids) pushOutRect(pos, 14, o);
    this.power.src = null;
    this.pickups.push({ id: this.kid++, kind: 'fuse', x: r1(pos.x), y: r1(pos.y) });
    this.fxMsg(`A FUSE ${how}! It fits the fuse box`);
  }

  // Someone went down or left: whatever parts they carried fall to the floor.
  dropParts(p) {
    for (const kind of p.parts || []) this.pickups.push({ id: this.kid++, kind, x: r1(p.x + (Math.random() - 0.5) * 40), y: r1(p.y + (Math.random() - 0.5) * 40) });
    p.parts = [];
  }

  updatePower() {
    const s = this.power;
    if (s.t > 0) {
      s.t -= DT;
      if (s.t <= 0) {
        this.placeSwitch();
        this.placeParts();
        this.fx.push({ k: 'power', on: 0 });
        this.fxMsg('THE POWER IS OUT! Another fuse box is sparking somewhere else');
      }
      return;
    }
    const at = this.standing().filter((q) => q.input.interact && dist2(q.x, q.y, s.x, s.y) < 60 * 60);
    for (const p of at) {
      for (const [part, need, name] of [['fuse', 'fuse', 'fuse'], ['carbatt', 'batt', 'car battery']]) {
        if (!s[need] || !p.parts.includes(part)) continue;
        s[need] = 0;
        p.parts = p.parts.filter((k) => k !== part);
        this.fx.push({ k: 'beep', x: s.x, y: s.y });
        this.fxMsg(`${p.name} fitted the ${name}${s.fuse ? '. It still needs a fuse' : s.batt ? '. It still needs a car battery' : '. Now hold E to repair it'}`);
      }
    }
    if (s.fuse || s.batt || !at.length) { s.prog = Math.max(0, s.prog - DT / REPAIR_TIME); return; }
    s.prog += (DT * at.length) / REPAIR_TIME;   // teammates helping makes it faster
    if (s.prog < 1) return;
    s.t = POWER_TIME; s.prog = 0;
    this.fx.push({ k: 'power', on: 1, x: s.x, y: s.y });
    this.fxMsg(`${at[0].name} FIXED THE POWER! ${POWER_TIME} seconds of light`);
  }

  // A grenade goes off: full damage in the middle, less toward the edge.
  explode(b) {
    this.fx.push({ k: 'blast', x: r1(b.x), y: r1(b.y) });
    this.noises.push({ x: b.x, y: b.y, r: 900 });
    for (const z of this.zombies) {
      if (z.hp <= 0) continue;
      const d = Math.hypot(z.x - b.x, z.y - b.y);
      if (d > BLAST_R + z.r) continue;
      z.hp -= b.blast * (b.dmg / WEAPONS.launcher.dmg) * (1 - 0.6 * Math.min(1, d / BLAST_R));
      z.aggro = true;
      z.how = { t: this.time, p: 0, a: Math.atan2(z.y - b.y, z.x - b.x), f: 4 };
      if (z.boss) z.aggroT = 6;
      else if (d > 1) { z.x += ((z.x - b.x) / d) * 18; z.y += ((z.y - b.y) / d) * 18; }
      if (z.hp <= 0) this.killZombie(z, b.owner);
    }
  }

  // Lightning jumps from zombie to zombie, a little weaker each time.
  chainFrom(z, b) {
    const pts = [r1(z.x), r1(z.y)];
    let at = z, dmg = b.dmg;
    for (let i = 0; i < b.chain; i++) {
      let next = null, best = CHAIN_R * CHAIN_R;
      for (const o of this.zombies) {
        if (o.hp <= 0 || b.hit.has(o.id)) continue;
        const d = dist2(at.x, at.y, o.x, o.y);
        if (d < best && lineClear(this, at.x, at.y, o.x, o.y)) { best = d; next = o; }
      }
      if (!next) break;
      b.hit.add(next.id);
      dmg *= 0.75;
      next.hp -= dmg;
      next.aggro = true;
      if (next.boss) next.aggroT = 6;
      pts.push(r1(next.x), r1(next.y));
      if (next.hp <= 0) this.killZombie(next, b.owner);
      at = next;
    }
    this.fx.push({ k: 'arc', pts });
  }

  placePickups() {
    const n = this.players.size;
    const kinds = [];
    const more = this.mega ? 2.5 : 1;   // the Dead City needs a lot more lying around
    const weaponCount = Math.round((4 + Math.ceil(n / 2)) * more);
    const types = [...FLOOR_WEAPONS];
    for (let i = 0; i < weaponCount; i++) kinds.push(types.length ? types.splice(Math.floor(this.rng() * types.length), 1)[0] : FLOOR_WEAPONS[Math.floor(this.rng() * FLOOR_WEAPONS.length)]);
    for (let i = 0; i < (3 + Math.ceil(n / 2)) * more; i++) kinds.push('med');
    for (let i = 0; i < (4 + n) * more; i++) kinds.push('ammo');
    for (let i = 0; i < (2 + Math.floor(n / 2)) * more; i++) kinds.push('armor');
    for (let i = 0; i < (1 + Math.floor(n / 3)) * more; i++) kinds.push('beam', 'frag', 'fire');
    for (let i = 0; i < (3 + Math.ceil(n / 2)) * more; i++) kinds.push('battery');   // wide-beam flashlight perk
    for (const kind of kinds) {
      const pos = this.freePoint(250, [...this.pickups, ...this.keys], 120);
      this.pickups.push({ id: this.kid++, kind, x: pos.x, y: pos.y });
    }
    this.placeTotems();
    // Some rooms always have something worth going in for, like the police armory.
    for (const [what, r] of this.cityLoot) {
      for (let t = 0; t < 60; t++) {
        const x = r1(r.x + 40 + this.rng() * (r.w - 80)), y = r1(r.y + 40 + this.rng() * (r.h - 80));
        if (this.solids.some((s) => rectCircleDist2(s, x, y) < 30 * 30) || this.reach[Math.floor(y / CELL) * this.gw + Math.floor(x / CELL)] === -1) continue;
        this.pickups.push({ id: this.kid++, kind: what === 'gun' ? FLOOR_WEAPONS[Math.floor(this.rng() * FLOOR_WEAPONS.length)] : what, x, y });
        break;
      }
    }
    // Loot crates: hold E to open, then choose what to take.
    this.crates = [];
    for (let i = 0; i < (6 + n) * more; i++) {
      const pos = this.freePoint(350, [...this.pickups, ...this.keys, ...this.crates], 200);
      this.crates.push({ id: this.kid++, x: pos.x, y: pos.y, prog: 0 });
    }
  }

  nearCrate(p) {
    let best = null, bd = CRATE_REACH * CRATE_REACH;
    for (const c of this.crates) {
      const d = dist2(p.x, p.y, c.x, c.y);
      if (d < bd && (d < 50 * 50 || lineClear(this, p.x, p.y, c.x, c.y, over(p.h)))) { bd = d; best = c; }
    }
    return best;
  }

  updateCrates() {
    for (const p of this.players.values()) {
      // too slow to choose: keep your gun and take the safe option
      if (p.loot && (p.loot.t -= DT) <= 0) this.takeLoot(p, p.loot.safe);
    }
    for (const p of this.standing()) {
      const nearDowned = [...this.players.values()].some(
        (d) => d.downed && dist2(p.x, p.y, d.x, d.y) < 60 * 60);
      const crate = !nearDowned && p.input.interact
        ? this.nearCrate(p) : null;
      if (!crate) { p.openT = 0; p.openId = null; continue; }
      if (p.openId !== crate.id) { p.openId = crate.id; p.openT = 0; }
      p.openT += DT * (1 + 0.5 * pk(p, 'scavenger')) * (cls(p).crate || 1);
      crate.prog = Math.max(crate.prog, p.openT / CRATE_OPEN_TIME);
      if (p.openT >= CRATE_OPEN_TIME) {
        this.crates = this.crates.filter((c) => c !== crate);
        p.openT = 0; p.openId = null;
        this.fx.push({ k: 'crate', x: crate.x, y: crate.y, id: p.id });
        this.noises.push({ x: crate.x, y: crate.y, r: 220 });
        p.opened++;
        if (this.power.src === 'crate' && this.power.crate === crate.id) this.dropFuse(crate.x - 30, crate.y + 30, 'was in that crate');
        for (const k of this.keys) if (k.hid === 'crate' && k.crate === crate.id) this.dropKey(k, crate.x, crate.y + 30, 'was in that crate');
        this.offerLoot(p);
      }
    }
    for (const c of this.crates) {
      if (![...this.players.values()].some((p) => p.openId === c.id)) c.prog = 0;
    }
  }

  // ----- weapons you carry: slot 0 is the pistol, up to 4 more after it -----
  // ----- magazines -----
  held(p) { return p.weapon === 'pistol' ? p.sidearm : p.special; }

  inMag(p, g) {
    const n = magSize(p, g.type);
    g.mag = Math.min(g.mag === undefined ? n : g.mag, n, g.ammo);
    return g.mag;
  }

  reload(p) {
    const g = this.held(p);
    if (!g || p.rl || p.dead || (p.downed && p.lastT <= 0) || !MAGS[g.type]) return;
    if (this.inMag(p, g) >= Math.min(magSize(p, g.type), g.ammo)) return;
    const T = MAGS[g.type][1];
    p.rl = { g, t: T, T };
    this.fx.push({ k: 'reload', id: p.id, x: r1(p.x), y: r1(p.y), w: g.type, T });
  }

  stepReload(p) {
    if (!p.rl) {
      // bots top up while it's quiet
      if (p.bot && !p.input.shoot) { const g = this.held(p); if (g && MAGS[g.type] && this.inMag(p, g) < magSize(p, g.type) * 0.4) this.reload(p); }
      return;
    }
    const { g } = p.rl;
    if (this.held(p) !== g || (p.downed && p.lastT <= 0)) { p.rl = null; return; }   // switched guns or went down
    p.rl.t -= DT;
    if (p.rl.t <= 0) { g.mag = Math.min(magSize(p, g.type), g.ammo); p.rl = null; }
  }

  holdGun(p, i) {
    if (i === 0) p.weapon = 'pistol';
    else if (p.guns[i - 1]) { p.special = p.guns[i - 1]; p.weapon = p.special.type; }
  }

  giveGun(p, type) {
    const ammo = weaponStats(p, type).ammo;
    let g = p.guns.find((q) => q.type === type);
    if (g) g.ammo = ammo;
    else {
      g = { type, ammo, mag: magSize(p, type) };
      // hands full: it replaces the gun you're using
      if (p.guns.length < 4) p.guns.push(g); else p.guns[Math.max(0, p.guns.indexOf(p.special))] = g;
    }
    p.special = g; p.weapon = type;
  }

  // Out of ammo: drop it and grab the next one.
  dropGun(p) {
    p.guns = p.guns.filter((g) => g !== p.special);
    p.special = p.guns.at(-1) || null;
    p.weapon = p.special ? p.special.type : 'pistol';
  }

  // What a crate offers: two guns, something for the gun you have, and survival gear.
  offerLoot(p) {
    if (p.loot) this.takeLoot(p, p.loot.safe);   // opened another one before choosing
    const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
    const tier = Math.min(CRATE_TIERS.length, this.level + Math.floor(p.opened / 3));
    const label = (g) => CRATE_LABEL[g] || g.toUpperCase();
    const have = p.special ? p.special.type : null;
    const opts = [], guns = [];
    for (let tries = 0; guns.length < 2; tries++) {
      // mostly your current tier, sometimes something from below it
      const g = pickOne(CRATE_TIERS[Math.random() < 0.65 ? tier - 1 : Math.floor(Math.random() * tier)]);
      if (!guns.includes(g) && (tries > 30 || !p.guns.some((q) => q.type === g))) guns.push(g);
    }
    for (const g of guns) opts.push({ id: 'gun:' + g, name: label(g), desc: GUN_INFO[g] });
    const ups = ['dmg', 'rate', 'mag'].filter((k) => p.up[k] < MAX_UPGRADE);
    const up = ups.length ? pickOne(ups) : null;
    const onto = have ? p.guns.length > 1 ? 'Full ammo for all your guns' : `Full ammo for your ${label(have)}` : 'Works on every gun you use';
    opts.push(up ? { id: 'up:' + up, name: `${UPGRADE_NAMES[up].toUpperCase()} +1`, desc: have ? `${onto}, plus the upgrade` : onto }
      : { id: 'ammo', name: 'AMMO CRATE', desc: onto });
    const gear = ['armor', 'armor', 'beam'];
    for (const k in THROW_MAX) if (p.th[k] < THROW_MAX[k]) gear.push(k, k);
    for (const k in LAMP_MAX) if (p.lamp[k] < LAMP_MAX[k]) gear.push('lamp:' + k, 'lamp:' + k);
    if (p.battery < 70) gear.push('battery', 'battery');
    if (p.hp < 60) gear.push('heal', 'heal', 'heal');
    const g = p.mapLevel !== this.level && Math.random() < 0.2 ? 'map' : pickOne(gear);   // about one crate in five, until you have it
    const next = Math.min(p.armorTier + 1, ARMOR_TIERS.length - 1);
    opts.push({
      armor: { id: 'armor', name: p.armorTier >= ARMOR_TIERS.length - 1 ? 'ARMOR REFILL' : `ARMOR TIER ${next}`, desc: `${ARMOR_TIERS[next]} armor` },
      beam: { id: 'beam', name: 'WIDE BEAM', desc: `Wider flashlight for ${WIDE_BEAM_TIME}s` },
      battery: { id: 'battery', name: 'FRESH BATTERY', desc: 'Flashlight fully charged' },
      map: { id: 'map', name: 'MAP', desc: 'Shows the whole level and every item' },
      heal: { id: 'heal', name: 'MED KIT', desc: 'Back to full health' },
      dome: { id: 'throw:dome', name: 'SHIELD DOME', desc: 'Throw it: covers everyone near and bounces shots back' },
      frag: { id: 'throw:frag', name: '2 GRENADES', desc: 'Throw them for a big blast' },
      fire: { id: 'throw:fire', name: '2 MOLOTOVS', desc: 'Throw them to set the ground on fire' },
      'lamp:long': { id: 'lamp:long', name: 'LONG-RANGE LIGHT', desc: 'Your flashlight reaches farther, for good' },
      'lamp:wide': { id: 'lamp:wide', name: 'WIDE LENS', desc: 'A wider flashlight beam, for good' },
      'lamp:rear': { id: 'lamp:rear', name: 'REAR LIGHT', desc: 'A second flashlight on your back' },
      'lamp:bar': { id: 'lamp:bar', name: 'CHEST LIGHT BAR', desc: 'Lights up all around you' },
    }[g]);
    p.loot = { opts, t: LOOT_TIME, safe: 2 };
    if (p.bot) this.takeLoot(p, !have ? Math.floor(Math.random() * 2) : p.hp < 60 && opts[3].id === 'heal' ? 3 : 2);
    else send(p.ws, { t: 'loot', opts, time: LOOT_TIME });
  }

  takeLoot(p, i) {
    const o = p.loot.opts[i];
    p.loot = null;
    const [what, arg] = o.id.split(':');
    if (what === 'gun') this.giveGun(p, arg);
    else if (what === 'up' || what === 'ammo') {
      if (arg) p.up[arg]++;
      for (const g of p.guns) g.ammo = weaponStats(p, g.type).ammo;
    } else if (what === 'armor') {
      p.armorTier = Math.min(p.armorTier + 1, ARMOR_TIERS.length - 1);
      p.armor = ARMOR_TIERS[p.armorTier];
    } else if (what === 'beam') p.beamT = WIDE_BEAM_TIME;
    else if (what === 'battery') p.battery = 100;
    else if (what === 'throw') this.giveThrow(p, arg, arg === 'dome' ? 1 : 2);
    else if (what === 'lamp') p.lamp[arg]++;
    else if (what === 'perk') p.perks[arg] = pk(p, arg) + 1;
    else if (what === 'heal') { if (!p.downed && !p.dead) p.hp = 100; }
    else if (what === 'map') { p.mapLevel = this.level; this.fx.push({ k: 'reveal', id: p.id }); }
    send(p.ws, { t: 'lootDone', i });
    this.fxMsg(`${p.name} took: ${o.name}`);
  }

  // ----- throwables: shield dome, grenade, Molotov -----
  throwItem(p, m) {
    if (p.downed || p.dead || p.escaped || p.hook || this.time < (p.thT || 0)) return;
    const kind = p.thSel;
    if (!p.th[kind]) return;
    p.th[kind]--; p.thT = this.time + 0.5;
    if (!p.th[kind]) this.nextThrow(p);
    const a = Number.isFinite(m.a) ? m.a : p.aim, d = clamp(Number(m.d) || 0, 0, 520), T = 0.3 + d / 750;
    this.thrown.push({ kind, up: over(p.h), x: p.x, y: p.y, vx: (Math.cos(a) * d) / T, vy: (Math.sin(a) * d) / T, t: 0, T, wait: kind === 'frag' ? 0.45 : 0, owner: p.id });
    this.fx.push({ k: 'throw', id: p.id, x: r1(p.x), y: r1(p.y) });
  }

  nextThrow(p) {
    const all = Object.keys(THROW_MAX), at = all.indexOf(p.thSel);
    for (let i = 1; i <= all.length; i++) { const k = all[(at + i) % all.length]; if (p.th[k]) { p.thSel = k; return; } }
  }

  giveThrow(p, kind, n = 1) {
    if (p.th[kind] >= THROW_MAX[kind]) return false;
    p.th[kind] = Math.min(THROW_MAX[kind], p.th[kind] + n);
    if (!p.th[p.thSel]) p.thSel = kind;
    return true;
  }

  updateThrown() {
    for (const o of this.thrown) {
      if (o.t < o.T) {
        o.t += DT;
        const nx = o.x + o.vx * DT, ny = o.y + o.vy * DT;
        // it drops at the foot of a wall
        if (nx < 8 || ny < 8 || nx > this.w - 8 || ny > this.h - 8 || this.solids.some((s) => (!s.top || s.top > o.up) && rectCircleDist2(s, nx, ny) < 36)) o.t = o.T;
        else { o.x = nx; o.y = ny; }
        continue;
      }
      if ((o.wait -= DT) > 0) continue;
      o.dead = true;
      if (o.kind === 'frag') this.explode({ x: o.x, y: o.y, blast: WEAPONS.launcher.blast * 1.4, dmg: WEAPONS.launcher.dmg, owner: o.owner });
      else if (o.kind === 'fire') {
        this.hazards.push({ kind: 'fire', x: o.x, y: o.y, r: 110, life: 7, max: 7, dps: 0, owner: o.owner });
        this.noises.push({ x: o.x, y: o.y, r: 450 });
        this.fx.push({ k: 'fire', x: r1(o.x), y: r1(o.y) });
      } else {
        this.domes.push({ x: o.x, y: o.y, r: DOME_R, hp: 100, life: DOME_TIME, owner: o.owner });
        this.fx.push({ k: 'dome', x: r1(o.x), y: r1(o.y) });
      }
    }
    this.thrown = this.thrown.filter((o) => !o.dead);
    for (const d of this.domes) {
      d.life -= DT;
      if (d.life <= 0 || d.hp <= 0) this.fx.push({ k: 'domeend', x: r1(d.x), y: r1(d.y) });
    }
    this.domes = this.domes.filter((d) => d.life > 0 && d.hp > 0);
  }

  domeAt(x, y) { return this.domes.find((d) => d.hp > 0 && dist2(x, y, d.x, d.y) < d.r * d.r); }

  // Everything dead is kept outside a dome. The harder they push, the sooner it gives out.
  holdOut(z) {
    for (const d of this.domes) {
      const dx = z.x - d.x, dy = z.y - d.y, l = Math.hypot(dx, dy) || 1, edge = d.r + (z.cr || z.r);
      if (l >= edge) continue;
      const push = Math.min(edge - l, 420 * DT);
      z.x += (dx / l) * push; z.y += (dy / l) * push;
      d.hp -= (z.big ? 9 : z.boss ? 5 : 0.8) * DT;
      if (z.state === 'charge') { z.state = 'stun'; z.stT = 1.4; d.hp -= 15; this.fx.push({ k: 'slam', x: r1(z.x), y: r1(z.y) }); }
    }
  }

  // Bots throw what they carry when it helps.
  botThrow(p) {
    if (p.downed || p.dead) return;
    const near = this.zombies.filter((z) => z.hp > 0 && z.aggro && dist2(z.x, z.y, p.x, p.y) < 420 * 420 && lineClear(this, p.x, p.y, z.x, z.y, over(p.h)));
    const go = (kind, x, y) => { p.thSel = kind; this.throwItem(p, { a: Math.atan2(y - p.y, x - p.x), d: Math.hypot(x - p.x, y - p.y) }); };
    const close = near.filter((z) => dist2(z.x, z.y, p.x, p.y) < 180 * 180).length;
    if (p.th.dome && !this.domeAt(p.x, p.y) && (near.some((z) => z.big && z.state === 'windup') || (p.hp < 45 && close >= 4))) return go('dome', p.x, p.y);
    const far = near.find((z) => dist2(z.x, z.y, p.x, p.y) > 170 * 170 && near.filter((q) => dist2(q.x, q.y, z.x, z.y) < 110 * 110).length >= 5);
    if (far) for (const k of ['fire', 'frag']) if (p.th[k]) return go(k, far.x, far.y);
  }

  // ----- the Butcher's chain: mash to wriggle free, or have a teammate shoot it -----
  mash(p) {
    if (!p.hook || p.downed || this.time - (p.mashT || 0) < 0.06) return;
    p.mashT = this.time;
    p.hook.hp -= 14;
    if (p.hook.hp <= 0) this.unhook(p, `${p.name} broke free of the hook!`);
  }

  unhook(p, text) {
    if (!p.hook) return;
    p.hook = null;
    this.fx.push({ k: 'chain', x: r1(p.x), y: r1(p.y) });
    if (text) this.fxMsg(text);
  }

  // Knocks a player back in small steps, so nobody lands on the far side of a wall.
  shove(p, dx, dy) {
    const n = Math.ceil(Math.hypot(dx, dy) / 10);
    for (let i = 0; i < n; i++) {
      p.x += dx / n; p.y += dy / n;
      this.bump(p);
    }
  }

  // Keeps a player out of walls and obstacles, except the ones they are high enough to be on.
  bump(p) { for (const s of this.solids) if (inWay(s, p.h)) pushOutRect(p, PLAYER_R, s); }

  // Back to the ground, next to whatever they were standing on.
  offTop(p) {
    p.h = p.vz = p.jumpT = 0; p.air = false; p.on = null;
    for (const s of this.solids) pushOutRect(p, PLAYER_R, s);
  }

  // Close enough to hit? Standing on a car or a box doesn't put you out of reach: whoever gets to it can grab you.
  canHit(z, p, d2, reach) {
    return d2 < reach * reach || (!!p.on && d2 < 110 * 110 && rectCircleDist2(p.on, z.x, z.y) < (z.r + 10) ** 2);
  }

  // Drags a hooked player in. Returns true while they can't walk.
  dragged(p) {
    const h = p.hook;
    if (!h) return false;
    const z = this.zombies.find((q) => q.id === h.by && q.hp > 0);
    if (!z || p.downed || (h.t -= DT) <= 0 || z.state === 'stun' || this.domeAt(p.x, p.y)) { this.unhook(p, z ? null : `${p.name} is free!`); return false; }
    if (p.bot && this.tickN % 8 === 0) { this.mash(p); if (!p.hook) return false; }
    const dx = z.x - p.x, dy = z.y - p.y, l = Math.hypot(dx, dy) || 1;
    if (l < z.r + PLAYER_R + 10) {
      z.cd = 0.1; // bites as soon as you arrive
      this.fx.push({ k: 'pulled', id: p.id, x: r1(p.x), y: r1(p.y) });
      this.unhook(p);
      return false;
    }
    p.x += (dx / l) * 210 * DT; p.y += (dy / l) * 210 * DT;
    return true;
  }

  // ----- shoulder cannon: everyone wears one. The pea shooter aims and fires by itself;
  // each XP level gives a cannon point for its own skill tree, where the railgun
  // blast is unlocked (charged every 15 seconds and fired with a button:
  // red lasers lock on near where you aim, then beams go right through the crowd). -----
  growCannon(p, b) {
    if (![0, 1, 2].includes(b) || p.cp < 1 || p.cn[b] >= CANNON_MAX) return;
    p.cp--; p.cn[b]++;
    if (b === 1 && p.cn[1] === 1) p.railT = 3;
    this.fx.push({ k: 'cannon', id: p.id, x: r1(p.x), y: r1(p.y), b, n: p.cn[b] });
  }

  updateRails() {
    for (const p of this.players.values()) {
      if (p.bot && p.cp > 0) { const open = [0, 1, 2].filter((b) => p.cn[b] < CANNON_MAX); this.growCannon(p, open[Math.floor(Math.random() * open.length)]); }
      const guard = p.downed && p.cn[2] >= 3;   // keeps you covered while you're down
      if ((p.downed && !guard) || p.dead || p.escaped) { p.lock = null; continue; }
      if (p.lock) {
        if ((p.lock.t -= DT) <= 0) this.fireRail(p);
        continue;
      }
      if (p.cn[1]) p.railT = Math.max(0, p.railT - DT);
      if (p.bot && this.tickN % 5 === 0) this.lockRail(p);
      if (!p.lock) this.peaShot(p);
    }
  }

  // Someone pressed the railgun button. It does nothing until the railgun is charged.
  lockRail(p) {
    if (!p.cn[1] || p.railT > 0 || p.lock || p.dead || p.escaped || (p.downed && p.cn[2] < 3)) return;
    const off = (z) => { const d = Math.atan2(z.y - p.y, z.x - p.x) - p.aim; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
    // bots take whatever is near; a player gets the ones closest to where they aim
    const seen = this.zombies.filter((z) => z.hp > 0 && dist2(z.x, z.y, p.x, p.y) < RAIL_SEE * RAIL_SEE && (p.bot || off(z) < RAIL_CONE) && lineClear(this, p.x, p.y, z.x, z.y, over(p.h)))
      .sort((a, b) => (b.boss ? 1 : 0) - (a.boss ? 1 : 0) || (p.bot ? dist2(a.x, a.y, p.x, p.y) - dist2(b.x, b.y, p.x, p.y) : off(a) - off(b)));
    if (!seen.length && p.bot) return;
    // three different ones if it can; a boss soaks up all three; nobody there: straight ahead
    const n = p.cn[1] < 2 ? 1 : 3;
    const ids = !seen.length ? [] : seen[0].boss ? [seen[0], seen[0], seen[0]] : [0, 1, 2].map((i) => seen[i % seen.length]);
    p.lock = { t: RAIL_LOCK, n, ids: ids.slice(0, n).map((z) => z.id) };
    this.fx.push({ k: 'lockon', id: p.id, x: r1(p.x), y: r1(p.y) });
  }

  peaShot(p) {
    if ((p.peaT = (p.peaT || 0) - DT) > 0) return;
    const lv = p.cn[0], see = p.cn[2] >= 1 ? 620 : PEA_SEE;
    p.peaT = lv >= 2 ? PEA_GAP * 0.6 : PEA_GAP;
    const near = this.zombies.filter((z) => z.hp > 0 && z.aggro && dist2(z.x, z.y, p.x, p.y) < see * see)
      .sort((a, b) => dist2(a.x, a.y, p.x, p.y) - dist2(b.x, b.y, p.x, p.y));
    const at = [];
    for (const z of near) if (at.length < (lv >= 3 ? 2 : 1) && lineClear(this, p.x, p.y, z.x, z.y, over(p.h))) at.push(z);
    if (!at.length) { p.peaT = 0.35; return; }
    for (const z of at) this.pea(p, Math.atan2(z.y - p.y, z.x - p.x) + (Math.random() - 0.5) * 0.1, lv);
  }

  pea(p, a, lv) {
    this.bullets.push({ id: this.nextBullet(), up: over(p.h), x: p.x, y: p.y, vx: Math.cos(a) * 900, vy: Math.sin(a) * 900, life: 0.7, dmg: PEA_DMG * (lv ? 2 : 1), hot: lv >= 4, pierce: 1, owner: p.id, hit: new Set(), fire: false, drag: 1, kind: 4, blast: 0, chain: 0 });
    this.fx.push({ k: 'pea', id: p.id, x: r1(p.x), y: r1(p.y), a: +a.toFixed(2) });
  }

  // the cannon's kills can leave an overshield behind
  spark(p, z, chance) {
    if (p && p.cn[2] >= 2 && Math.random() < chance) this.pickups.push({ id: this.kid++, kind: 'over', x: r1(z.x), y: r1(z.y) });
  }

  fireRail(p) {
    const ends = [], big = p.cn[1] >= 3 ? 1.6 : 1;
    let kills = 0, last = null;
    const { n, ids } = p.lock;
    for (let i = 0; i < n; i++) {
      const at = this.zombies.find((z) => z.id === ids[i]);
      const a = (at ? Math.atan2(at.y - p.y, at.x - p.x) : p.aim) + (n > 1 ? (i - 1) * (at ? 0.02 : 0.1) : 0);
      let l = RAIL_REACH;
      while (l > 30 && !lineClear(this, p.x, p.y, p.x + Math.cos(a) * l, p.y + Math.sin(a) * l, over(p.h))) l -= 25;
      const ex = p.x + Math.cos(a) * l, ey = p.y + Math.sin(a) * l;
      ends.push(r1(ex), r1(ey));
      for (const z of this.zombies) {
        if (z.hp <= 0 || !segCircle(p.x, p.y, ex, ey, z.x, z.y, z.r + 26 * big)) continue;
        z.hp -= z.boss ? RAIL_BOSS * big : RAIL_DMG; z.aggro = true;
        if (z.boss) z.aggroT = 6;
        this.fx.push({ k: 'hit', x: r1(z.x), y: r1(z.y), a: +a.toFixed(2) });
        if (z.hp <= 0) { this.killZombie(z, p.id); kills++; last = z; }
      }
      // and it goes off where it ends
      for (const z of this.zombies) {
        if (z.hp <= 0 || dist2(z.x, z.y, ex, ey) > (RAIL_POP * big + z.r) ** 2) continue;
        z.hp -= (z.boss ? 60 : 200) * big; z.aggro = true;
        if (z.hp <= 0) { this.killZombie(z, p.id); kills++; last = z; }
      }
    }
    if (kills) this.spark(p, last, 0.4);
    this.zombies = this.zombies.filter((z) => z.hp > 0);
    p.lock = null; p.railT = p.cn[1] >= 4 ? 10 : RAIL_EVERY;
    this.noises.push({ x: p.x, y: p.y, r: 500 });
    this.fx.push({ k: 'rail', id: p.id, x: r1(p.x), y: r1(p.y), e: ends, b: big > 1 ? 1 : 0 });
  }

  // ----- green totems: stand in the light and the dead can't find you. Stepping in starts a
  // 30 second clock; when it runs out the light goes out in a blast that burns the swarm. -----
  placeTotems() {
    for (let i = 0, n = this.mega ? 9 : 3; i < n; i++) {
      const s = this.freePoint(350, this.totems, this.mega ? 1100 : 700);
      this.totems.push({ x: s.x, y: s.y, st: 0, t: 0, bold: [], boldT: 0 });
    }
  }

  // The Rot King's own ground has two more, since he never stops raising the dead.
  plantTotems(z) {
    z.totems = true;
    for (let i = 0; i < 2; i++) {
      const s = this.spotNear(z.x, z.y, 260, 520, 40);
      if (s) this.totems.push({ x: r1(s.x), y: r1(s.y), st: 0, t: 0, bold: [], boldT: 0 });
    }
    this.fxMsg(`${z.name} keeps raising the dead! Lure them to a green light and let it burn them`);
  }

  // The lit totem hiding this spot, if any.
  coverAt(x, y) { return this.totems.find((o) => o.st === 1 && dist2(x, y, o.x, o.y) < TOTEM_R * TOTEM_R); }

  updateTotems() {
    for (const p of this.players.values()) p.cover = null;
    for (const o of this.totems) {
      if (o.st === 2) { if ((o.t -= DT) <= 0) o.st = 0; continue; }
      const inside = [...this.players.values()].filter((p) => !p.dead && !p.escaped && dist2(p.x, p.y, o.x, o.y) < TOTEM_R * TOTEM_R);
      if (o.st === 0) {
        const who = inside.find((p) => !p.downed);
        if (!who) continue;
        o.st = 1; o.t = TOTEM_TIME; o.bold = []; o.boldT = 5;
        this.fx.push({ k: 'totem', x: o.x, y: o.y });
        this.fxMsg(`${who.name} lit a totem! The dead can't find you in the light for ${TOTEM_TIME} seconds`);
      }
      for (const p of inside) p.cover = o;
      // one or two always find their way in
      o.bold = o.bold.filter((id) => this.zombies.some((z) => z.id === id && z.hp > 0));
      if ((o.boldT -= DT) <= 0 && o.bold.length < 2 && inside.length) {
        const z = this.zombies.find((q) => !q.boss && q.hp > 0 && !o.bold.includes(q.id) && dist2(q.x, q.y, o.x, o.y) < 450 * 450);
        if (z) { o.bold.push(z.id); z.aggro = true; o.boldT = 7; }
      }
      if ((o.t -= DT) <= 0) this.burstTotem(o, inside);
    }
  }

  burstTotem(o, inside) {
    o.st = 2; o.t = TOTEM_REST;
    this.fx.push({ k: 'totemend', x: o.x, y: o.y });
    this.noises.push({ x: o.x, y: o.y, r: 700 });
    const near = this.zombies.filter((z) => z.hp > 0 && dist2(z.x, z.y, o.x, o.y) < (TOTEM_BLAST + z.r) ** 2);
    const small = near.filter((z) => !z.boss).sort((a, b) => dist2(b.x, b.y, o.x, o.y) - dist2(a.x, a.y, o.x, o.y));
    const spared = small.length >= 5 ? 1 + Math.floor(Math.random() * 2) : 0;
    const owner = inside.find((p) => !p.downed);
    small.slice(spared).forEach((z) => { z.hp = 0; this.killZombie(z, owner ? owner.id : 0); });
    for (const z of near) if (z.boss) { z.hp -= 500; if (z.hp <= 0) this.killZombie(z, owner ? owner.id : 0); }
    if (small.length) this.fxMsg(`The totem burned ${small.length - spared} of them${spared ? `. ${spared} got through!` : '!'}`);
    this.zombies = this.zombies.filter((z) => z.hp > 0);
  }

  hurt(p, dmg) {
    // under a dome the dome takes it
    const dome = this.domes.length && this.domeAt(p.x, p.y);
    if (dome) { dome.hp -= dmg * 0.4; this.fx.push({ k: 'block', x: r1(p.x), y: r1(p.y) }); return; }
    p.roll = 0; p.hurtAt = this.time;
    if (p.over > 0) {
      const soaked = Math.min(p.over, dmg);
      p.over -= soaked; dmg -= soaked;
      this.fx.push({ k: p.over > 0 ? 'block' : 'overend', id: p.id, x: r1(p.x), y: r1(p.y) });
      if (dmg <= 0) return;
    }
    dmg *= (1 - 0.1 * pk(p, 'tough')) * (1 - (cls(p).guard || 0));
    // Armor soaks up 60% of each hit until it runs out.
    const absorbed = Math.min(p.armor, dmg * 0.6);
    p.armor -= absorbed;
    p.hp -= dmg - absorbed;
    if (p.hp <= 0) this.downPlayer(p);
  }

  // ----- tick -----
  tick() {
    this.time = (this.time || 0) + DT;
    if (this.state === 'intermission') {
      this.interTimer -= DT;
      // everyone has picked: don't make them wait out the full timer
      if (this.interTimer > 2.5 && ![...this.players.values()].some((p) => p.offer)) this.interTimer = 2.5;
      if (this.interTimer <= 0) {
        // too slow: take a random perk from your offer
        for (const p of this.players.values()) if (p.offer) this.takePerk(p, p.offer[Math.floor(Math.random() * p.offer.length)], true);
        this.nextLevel();
      } else this.snapshot();
      return;
    }
    if (this.state !== 'playing') return;
    this.tickN++;
    this.levelTime += DT;
    for (const p of this.players.values()) if (p.bot) updateBot(this, p);
    if (this.tickN % 10 === 0) for (const p of this.players.values()) {
      p.danger = this.dangerOf(p);
      p.aura = 0;
      for (const q of this.players.values()) {
        const lit = pk(q, 'beacon') && !q.dead && !q.downed && ((q.light && q.battery > 0) || q.parts.length);
        if (q !== p && lit && dist2(p.x, p.y, q.x, q.y) < 350 * 350) p.aura = Math.max(p.aura, 0.1 * pk(q, 'beacon'));
      }
    }
    this.updatePlayers();
    this.updateKeys();
    this.updatePickups();
    this.updateCrates();
    this.updatePower();
    if (this.vault && !this.vault.open && this.power.t > 0) this.openVault();
    this.updateBullets();
    if (this.tickN % 8 === 0) this.computeFlow();
    this.updateZombies();
    this.updateBossShots();
    this.updateThrown();
    this.updateTotems();
    this.updateRails();
    if (this.tickN % 15 === 0) for (const p of this.players.values()) if (p.bot) this.botThrow(p);
    this.updateWaves();
    this.checkEscape();
    this.checkGameOver();
    if (this.state === 'playing' || this.state === 'intermission') this.snapshot();
  }

  standing() {
    // Players who already escaped (race mode) are out of the fight.
    return [...this.players.values()].filter((p) => !p.downed && !p.dead && !p.escaped);
  }

  updatePlayers() {
    for (const p of this.players.values()) {
      if (p.burstT > 0) p.burstT = Math.max(0, p.burstT - DT);
      if (p.beamT > 0) p.beamT = Math.max(0, p.beamT - DT);
      // the battery isn't used while the map lights are on
      if (this.power.t <= 0 && p.light && p.battery > 0 && !p.downed && !p.escaped) p.battery = Math.max(0, p.battery - BATTERY_DRAIN * (1 - 0.35 * pk(p, 'battery')) * DT);
      if (p.dead || p.escaped) continue;
      if (p.downed) {
        if (p.selfRv > 0) {
          p.selfRv -= DT;
          if (p.selfRv <= 0) {
            p.downed = false; p.hp = 35; p.rv = 0; p.bleed = 0; p.swUsed++; p.selfRv = 0;
            this.fx.push({ k: 'revive', x: r1(p.x), y: r1(p.y) });
            this.fxMsg(`${p.name} got back up! (Second Wind)`);
            continue;
          }
        }
        p.bleed -= DT * (p.by ? CARRY_BLEED : 1);
        if (p.bleed <= 0) {
          p.downed = false;
          p.dead = true;
          this.fxMsg(this.mode === 'coop' ? `${p.name} is DEAD. They're out until the next level` : `${p.name} bled out`);
          this.squadLost(p.sq);
          continue;
        }
        // Down but not out: you can still turn and fire a pistol.
        if (p.lastT > 0) p.lastT -= DT;
        if (p.bot) this.botDownAim(p);
        if (Number.isFinite(p.input.aim)) p.aim = p.input.aim;
        p.cd -= DT;
        this.stepReload(p);
        if (p.input.shoot && p.cd <= 0) this.fire(p);
        continue;
      }
      const i = p.input;
      let mx = (i.right ? 1 : 0) - (i.left ? 1 : 0);
      let my = (i.down ? 1 : 0) - (i.up ? 1 : 0);
      const len = Math.hypot(mx, my);
      if (len > 0) { mx /= len; my /= len; }
      else if (i.mx || i.my) {
        // analog stick: partial tilt walks slower, full tilt runs
        mx = i.mx; my = i.my;
        const l = Math.hypot(mx, my);
        if (l > 1) { mx /= l; my /= l; }
      }
      // sprint: fast but tiring, and running feet are heard
      if (p.over > 0 && (p.overT -= DT) <= 0) p.over = 0;
      const run = i.sprint && !p.carry && !p.tired && p.stam > 0 && (mx || my);
      p.stam = clamp(p.stam + (run ? -DT / (SPRINT_TIME * (cls(p).breath || 1)) : DT / SPRINT_REST), 0, 1);
      if (p.stam <= 0) p.tired = true; else if (p.stam > 0.3) p.tired = false;
      if (run) p.noiseR = Math.max(p.noiseR, 230 * (1 - 0.3 * pk(p, 'quiet')) * (1 - (cls(p).hush || 0)));
      const spd = PLAYER_SPEED * cls(p).speed * (1 + 0.1 * pk(p, 'swift')) * (run ? SPRINT_SPEED : 1) * (p.carry ? CARRY_SPEED : 1) * (p.air ? AIR : 1);
      if (!this.dragged(p)) { p.x += mx * spd * DT; p.y += my * spd * DT; }
      if (p.jumpT > 0) {
        p.jumpT -= DT;
        if (!p.air && !p.carry && !p.hook) { p.air = true; p.vz = JUMP_V; p.jumpT = 0; }
      }
      this.bump(p);
      p.x = clamp(p.x, PLAYER_R, this.w - PLAYER_R);
      p.y = clamp(p.y, PLAYER_R, this.h - PLAYER_R);
      p.on = stepHeight(p, this.solids, DT);
      if (this.climb(p)) this.fx.push({ k: 'stairs', id: p.id, x: r1(p.x), y: r1(p.y) });
      if (Number.isFinite(i.aim)) p.aim = i.aim;
      p.cd -= DT;
      this.stepReload(p);
      if (i.shoot && p.cd <= 0) this.fire(p);
    }

    this.updateCarry();
    this.healNearby();

    // Revives: a standing teammate holds E next to a downed player.
    for (const d of this.players.values()) {
      if (!d.downed) continue;
      const helper = this.standing().find(
        (p) => p.input.interact && !p.carry && dist2(p.x, p.y, d.x, d.y) < 60 * 60);
      if (helper) {
        d.rv += DT * (1 + 0.4 * pk(helper, 'medic')) * (cls(helper).revive || 1);
        if (d.rv >= REVIVE_TIME) {
          d.downed = false; d.hp = 40; d.rv = 0; d.bleed = 0; d.selfRv = 0;
          helper.revives++;
          this.fx.push({ k: 'revive', x: r1(d.x), y: r1(d.y) });
          this.fxMsg(`${helper.name} revived ${d.name}`);
        }
      } else d.rv = 0;
    }
  }

  // A medic slowly heals teammates close by, and themselves. In Last One Out there are no teammates, only you.
  healNearby() {
    const up = this.standing(), medics = up.filter((p) => cls(p).heal);
    if (medics.length) for (const p of up) {
      if (p.hp >= 100 || this.time - p.hurtAt < HEAL_WAIT) continue;
      if (medics.some((m) => m === p || (this.mode === 'coop' && dist2(m.x, m.y, p.x, p.y) < HEAL_RANGE ** 2))) p.hp = Math.min(100, p.hp + CLASSES[0].heal * DT);
    }
  }

  botDownAim(p) {
    let z = null, bd = 380 * 380;
    for (const q of this.zombies) { const d = dist2(q.x, q.y, p.x, p.y); if (q.hp > 0 && d < bd && lineClear(this, p.x, p.y, q.x, q.y)) { bd = d; z = q; } }
    p.input.shoot = !!z;
    if (z) p.input.aim = Math.atan2(z.y - p.y, z.x - p.x);
  }

  // The 3D version follows each bullet from the barrel that fired it.
  nextBullet() { return (this.bulletId = ((this.bulletId || 0) + 1) % 10000); }

  fire(p) {
    const hurt = p.downed && p.lastT <= 0;   // on the ground: pistol only
    let wname = hurt ? 'pistol' : p.weapon;
    if (wname !== 'pistol') {
      if (!p.special || p.special.ammo <= 0) {
        this.dropGun(p);
        return;
      }
    }
    // on the ground the pistol just fires slowly, with no magazine to worry about
    const gun = hurt ? null : this.held(p), mags = gun && magSize(p, wname);
    if (mags) {
      if (p.rl) return;
      if (this.inMag(p, gun) <= 0) { this.reload(p); return; }
      gun.mag--;
    }
    if (wname !== 'pistol') p.special.ammo--;
    const w = weaponStats(p, wname);
    p.cd = w.rate * (hurt ? DOWN_FIRE : 1) * (pk(p, 'bloodrush') && p.danger >= 1.6 ? 1 - 0.2 * pk(p, 'bloodrush') : 1);
    w.dmg *= (p.burstT > 0 ? 2 : 1) * (1 + p.aura);
    // Dual wield alternates hands: bullets leave from the left or right gun.
    let side = 0;
    if (w.dual) { p.hand = p.hand === 1 ? -1 : 1; side = p.hand * 9; }
    const ox = -Math.sin(p.aim) * side, oy = Math.cos(p.aim) * side;
    for (let k = 0; k < w.pellets; k++) {
      const a = p.aim + (Math.random() * 2 - 1) * w.spread;
      const sp = w.speed * (w.pellets > 1 ? 0.85 + Math.random() * 0.3 : 1);
      this.bullets.push({
        id: this.nextBullet(), up: over(p.h), x: p.x + Math.cos(p.aim) * 20 + ox, y: p.y + Math.sin(p.aim) * 20 + oy,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: w.life, dmg: w.dmg, pierce: w.pierce, owner: p.id, hit: new Set(), fire: !!w.fire, drag: w.drag || 1,
        kind: w.kind || 0, blast: w.blast || 0, chain: w.chain || 0,
        // the body part you aimed at; a shotgun spreads, so only about half its pellets land there
        on: p.input.on || 0, part: w.fire || (w.pellets > 1 && Math.random() < 0.5) ? 0 : p.input.part || 0,
      });
    }
    this.fx.push({ k: 'shot', x: r1(p.x + ox), y: r1(p.y + oy), w: wname, a: +p.aim.toFixed(2) });
    p.noiseR = Math.max(p.noiseR, (NOISE[wname] || 500) * (p.downed ? 0.5 : 1) * (1 - 0.3 * pk(p, 'quiet')));
    if (wname !== 'pistol' && p.special && p.special.ammo <= 0) this.dropGun(p);
    else if (mags && gun.mag <= 0) this.reload(p);
  }

  updateKeys() {
    for (const key of this.keys) {
      if (key.entered || key.eaten || key.hid) continue;
      if (key.carrier !== null) {
        const c = this.players.get(key.carrier);
        if (!c || c.downed || c.dead) {
          // Dropped where the carrier fell.
          if (c) { key.x = r1(c.x); key.y = r1(c.y); }
          else { for (const s of this.solids) pushOutRect(key, 14, s); key.x = r1(key.x); key.y = r1(key.y); }   // they left while on top of something
          key.carrier = null;
          if (c) c.keys = c.keys.filter((k) => k !== key.id);
          this.fx.push({ k: 'drop', x: key.x, y: key.y });
        } else {
          key.x = r1(c.x); key.y = r1(c.y);
        }
        continue;
      }
      // Your squad's key only. Once nobody in that squad is left alive, anyone may take it.
      for (const p of this.standing()) {
        if (!this.mayTake(p, key)) continue;
        if (dist2(p.x, p.y, key.x, key.y) < 32 * 32) {
          key.carrier = p.id;
          p.keys.push(key.id);
          this.fx.push({ k: 'pick', x: key.x, y: key.y, kind: 'key', id: p.id });
          this.fxMsg(`${p.name} has ${this.keyName(key)} KEY!`);
          break;
        }
      }
    }
  }

  tryCode(p, code) {
    if (p.downed || p.dead) return;
    if (dist2(p.x, p.y, this.keypad.x, this.keypad.y) > KEYPAD_RANGE * KEYPAD_RANGE) return;
    const key = this.keys.find((k) => !k.entered && k.carrier === p.id && k.code === code);
    if (!key) {
      send(p.ws, { t: 'codeResult', ok: false });
      this.fx.push({ k: 'buzz', x: r1(this.keypad.x), y: r1(this.keypad.y) });
      return;
    }
    key.entered = true;
    key.carrier = null;
    p.keys = p.keys.filter((k) => k !== key.id);
    send(p.ws, { t: 'codeResult', ok: true });
    this.fx.push({ k: 'beep', x: r1(this.keypad.x), y: r1(this.keypad.y) });
    const left = this.keys.filter((k) => !k.entered).length;
    if (left > 0) {
      this.fxMsg(`${this.keyName(key)} key is in. ${left} more to go, and the horde is growing!`);
    } else {
      this.gateOpen = true;
      this.rebuildSolids();
      this.computeFlow();
      this.fx.push({ k: 'gate' });
      this.fxMsg(this.mode === 'race'
        ? `${p.name} OPENED THE GATE! First one out wins!`
        : 'GATE OPEN! Everyone get through!');
      // The noise draws a big final swarm.
      this.wave.state = 'swarm';
      this.wave.toSpawn += this.swarmSize(this.wave.index + 1) + 6;
    }
  }

  updatePickups() {
    for (const p of this.standing()) {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const k = this.pickups[i];
        const reach = 30 + 22 * pk(p, 'scavenger');
        if (dist2(p.x, p.y, k.x, k.y) > reach * reach) continue;
        let taken = false;
        if (k.kind === 'fuse' || k.kind === 'carbatt') {
          if (p.bot) continue;   // leave the parts for people
          p.parts.push(k.kind);
          this.fxMsg(`${p.name} has the ${k.kind === 'fuse' ? 'FUSE' : 'CAR BATTERY'}! Take it to the sparking fuse box`);
          this.fx.push({ k: 'pick', x: k.x, y: k.y, kind: k.kind, id: p.id });
          this.pickups.splice(i, 1);
          continue;
        }
        if (k.kind === 'med') {
          if (p.hp < 100) { p.hp = Math.min(100, p.hp + 50); taken = true; }
        } else if (k.kind === 'ammo') {
          for (const g of p.guns) {
            const max = weaponStats(p, g.type).ammo;
            if (g.ammo < max || p.bot) taken = true;
            g.ammo = Math.min(max, g.ammo + Math.ceil(max / 2));
          }
        } else if (k.kind === 'armor') {
          if (p.armorTier === 0) p.armorTier = 1;
          const max = ARMOR_TIERS[p.armorTier];
          if (p.armor < max) { p.armor = Math.min(max, p.armor + 50); taken = true; }
        } else if (k.kind === 'battery') {
          if (p.battery < 100) { p.battery = Math.min(100, p.battery + BATTERY_PICKUP); taken = true; }
        } else if (k.kind === 'over') {
          if (p.over < OVER_MAX * 0.9) { p.over = OVER_MAX; p.overT = OVER_TIME; taken = true;
            // shared shield: teammates close by get one too
            if (p.cn[2] >= 4) for (const q of this.standing()) if (dist2(q.x, q.y, p.x, p.y) < 400 * 400) { q.over = OVER_MAX; q.overT = OVER_TIME; } }
        } else if (THROW_MAX[k.kind]) {
          taken = this.giveThrow(p, k.kind);
        } else if (k.kind === 'beam') {
          p.beamT = WIDE_BEAM_TIME;
          taken = true;
        } else {
          const mine = p.guns.find((g) => g.type === k.kind);
          // with 4 guns already, only swap one out if the player asks for it
          taken = p.bot || (mine ? mine.ammo < weaponStats(p, k.kind).ammo : p.guns.length < 4 || p.input.interact);
          if (taken) this.giveGun(p, k.kind);
        }
        if (taken) {
          this.fx.push({ k: 'pick', x: k.x, y: k.y, kind: k.kind, id: p.id });
          this.pickups.splice(i, 1);
        }
      }
    }
  }

  updateBullets() {
    const zs = this.zombies;
    const stop = (b, x, y) => this.solids.some((s) => (!s.top || s.top > (b.up || 0)) && pointInRect(x, y, s));
    for (const b of this.bullets) {
      const px = b.x, py = b.y;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      b.life -= DT;
      if (b.drag !== 1) { b.vx *= b.drag; b.vy *= b.drag; }
      if (b.life <= 0 || b.x < 0 || b.y < 0 || b.x > this.w || b.y > this.h) { b.dead = true; continue; }
      const mx = (px + b.x) / 2, my = (py + b.y) / 2;
      if (stop(b, b.x, b.y) || stop(b, mx, my)) {
        b.dead = true;
        b.x = px; b.y = py;   // stop in front of the wall
        if (!b.fire) this.fx.push({ k: 'spark', x: r1(mx), y: r1(my) });
        continue;
      }
      for (const p of this.players.values()) {
        if (!p.hook || b.owner === p.id || b.hit.has(p)) continue;
        const z = zs.find((q) => q.id === p.hook.by);
        if (!z || !segsCross(px, py, b.x, b.y, p.x, p.y, z.x, z.y)) continue;
        b.hit.add(p);
        p.hook.hp -= b.dmg * 2;
        this.fx.push({ k: 'spark', x: r1(b.x), y: r1(b.y) });
        if (p.hook.hp <= 0) this.unhook(p, `${this.players.get(b.owner)?.name || 'A teammate'} shot the chain! ${p.name} is free`);
      }
      for (const z of zs) {
        if (z.hp <= 0 || b.hit.has(z.id)) continue;
        if (!segCircle(px, py, b.x, b.y, z.x, z.y, z.r)) continue;
        b.hit.add(z.id);
        const part = b.part && z.id === b.on ? b.part : 0, dmg = b.dmg * (z.boss ? (part === 1 ? 1.5 : 1) : PART_DMG[part]);
        z.hp -= dmg;
        z.how = { t: this.time, p: part, a: Math.atan2(b.vy, b.vx), f: b.kind === 4 || b.fire ? 0.4 : Math.min(3, 0.7 + b.dmg / 60) };
        if (part >= 2 && !z.boss) this.maim(z, part, dmg);
        z.aggro = true;
        if (z.boss) z.aggroT = 6;
        if (b.kind === 4) {   // shoulder cannon: too small to shove anything
          if (b.hot) { z.burn = BURN_TIME; z.burnOwner = b.owner; }
          if (z.hp <= 0) { this.killZombie(z, b.owner); this.spark(this.players.get(b.owner), z, 0.08); }
          b.dead = true;
          break;
        }
        if (b.fire) {
          z.burn = BURN_TIME;
          z.burnOwner = b.owner;
          if (z.hp <= 0) this.killZombie(z, b.owner);
          continue; // flames: no knockback, no blood spray, keep going
        }
        const sp = Math.hypot(b.vx, b.vy);
        const kb = z.boss ? 0.5 : z.type === 'brute' ? 2 : 7;
        z.x += (b.vx / sp) * kb;
        z.y += (b.vy / sp) * kb;
        this.fx.push({ k: 'hit', x: r1(z.x), y: r1(z.y), a: +Math.atan2(b.vy, b.vx).toFixed(2), p: part, o: b.owner, z: z.id });
        if (z.hp <= 0) this.killZombie(z, b.owner);
        if (b.chain) this.chainFrom(z, b);
        if (--b.pierce <= 0) { b.dead = true; break; }
      }
    }
    for (const b of this.bullets) if (b.dead && b.blast) this.explode(b);
    this.bullets = this.bullets.filter((b) => !b.dead);
    this.zombies = zs.filter((z) => z.hp > 0);
  }

  // Hurt limbs: a ruined arm halves its hits, ruined legs leave it crawling.
  maim(z, part, dmg) {
    const k = part === 2 ? 'armHurt' : 'legHurt', was = (z[k] || 0) >= z.maxHp * LIMB_BREAK;
    z[k] = (z[k] || 0) + dmg;
    if (part === 3) z.trip = 0.35;
    if (was || z[k] < z.maxHp * LIMB_BREAK || z.hp <= 0) return;
    if (part === 2) { z.noArm = 1 + (z.id % 2); z.dmg *= 0.5; } else z.crawl = true;
    this.fx.push({ k: 'maim', x: r1(z.x), y: r1(z.y), z: z.id, p: part });
  }

  // The more zombies crowd around you, the more XP each kill is worth: up to x3.
  dangerOf(p) {
    let n = 0;
    for (const z of this.zombies) if (z.hp > 0 && dist2(z.x, z.y, p.x, p.y) < 300 * 300) n += z.boss ? 4 : 1;
    return Math.min(3, 1 + Math.max(0, n - 2) * 0.2);
  }

  // Filling the bar earns a skill point. Use it right away to be safe, or hold on to it:
  // every unused point adds 50% to the XP you earn, but going down loses them all.
  gainXp(p, base) {
    if (p.downed || p.dead) return;
    this.addXp(p, base * (pk(p, 'bloodrush') && p.danger >= 1.6 ? 1 + 0.25 * pk(p, 'bloodrush') : 1) * this.dangerOf(p) * (1 + 0.5 * p.sp));
  }

  addXp(p, amount) {
    p.xp += amount;
    while (p.xp >= xpNeed(p.xl)) {
      p.xp -= xpNeed(p.xl); p.xl++; p.sp++; p.cp++;
      this.fx.push({ k: 'lvl', id: p.id, x: r1(p.x), y: r1(p.y) });
    }
    if (p.bot && p.sp > 0 && !p.loot) this.offerSkill(p);
  }

  offerSkill(p) {
    p.sp--;
    const open = Object.keys(PERKS).filter((id) => pk(p, id) < PERKS[id].max);
    const opts = [];
    while (opts.length < 3 && open.length) {
      const id = open.splice(Math.floor(Math.random() * open.length), 1)[0];
      opts.push({ id: 'perk:' + id, name: PERKS[id].name.toUpperCase(), desc: PERKS[id].desc });
    }
    if (!opts.length) opts.push({ id: 'heal', name: 'MED KIT', desc: 'Back to full health' });
    p.loot = { opts, t: LOOT_TIME, safe: 0 };
    if (p.bot) this.takeLoot(p, Math.floor(Math.random() * opts.length));
    else send(p.ws, { t: 'loot', skill: 1, opts, time: LOOT_TIME });
  }

  killZombie(z, ownerId) {
    const owner = this.players.get(ownerId);
    if (owner) {
      owner.kills++;
      const now = this.time || 0;
      owner.streak = now - owner.lastKill <= STREAK_WINDOW ? owner.streak + 1 : 0;
      owner.lastKill = now;
      const lvMult = 1 + 0.25 * (this.level - 1);
      const streakMult = Math.min(STREAK_MAX, 1 + owner.streak * STREAK_STEP);
      const pts = Math.round((KILL_POINTS[z.boss ? 'boss' : z.type] || 10) * lvMult * streakMult);
      owner.score += pts;
      this.gainXp(owner, KILL_XP[z.boss ? 'boss' : z.type] || 10);
      if (pk(owner, 'roll') && owner.burstT <= 0 && ++owner.roll >= (pk(owner, 'roll') > 1 ? 7 : 10)) {
        owner.roll = 0; owner.burstT = 5;
        this.fx.push({ k: 'roll', id: owner.id, x: r1(owner.x), y: r1(owner.y) });
      }
      if (pk(owner, 'vamp') && !owner.downed && !owner.dead) owner.hp = Math.min(100, owner.hp + 2 * pk(owner, 'vamp'));
      this.fx.push({ k: 'pts', id: owner.id, x: r1(z.x), y: r1(z.y), v: pts, b: z.boss ? 1 : 0, s: +streakMult.toFixed(1) });
      if (z.boss) {
        // Team bonus: everyone else still in the fight gets half the boss points.
        const share = Math.round(KILL_POINTS.boss * lvMult / 2);
        for (const p of this.players.values()) {
          if (p === owner || p.dead) continue;
          p.score += share;
          this.fx.push({ k: 'pts', id: p.id, x: r1(p.x), y: r1(p.y), v: share, b: 2, s: 1 });
        }
      }
    }
    if (z.big) { this.bigReward(z, owner); return; }
    if (z.boss && z.variant === 1) {
      // the Belcher pops: finish it from a distance
      for (let i = 0; i < 5; i++) {
        const a = i * 1.57, d = i ? 95 : 0;
        this.hazards.push({ kind: 'gas', x: z.x + Math.cos(a) * d, y: z.y + Math.sin(a) * d, r: 30, grow: 170, maxR: 135, life: 7, max: 7, dps: 9 });
      }
      this.fx.push({ k: 'belch', x: r1(z.x), y: r1(z.y), a: 0 });
    }
    if (z.boss) {
      this.fx.push({ k: 'boom', x: r1(z.x), y: r1(z.y) });
      this.noises.push({ x: z.x, y: z.y, r: 1100 });
      if (this.power.src === 'boss') this.dropFuse(z.x, z.y - 40, 'fell out of the boss');
      const dropped = this.keys.filter((k) => k.eaten === z.id);
      dropped.forEach((k, i) => {
        const a = (i / Math.max(1, dropped.length)) * Math.PI * 2 + Math.random();
        const pos = { x: z.x + Math.cos(a) * 45, y: z.y + Math.sin(a) * 45 };
        for (const s of this.solids) pushOutRect(pos, 14, s);
        k.eaten = null; k.hid = null; k.x = r1(clamp(pos.x, 20, this.gateX - 20)); k.y = r1(clamp(pos.y, 20, this.h - 20));
      });
      // The burst also showers loot.
      this.pickups.push({ id: this.kid++, kind: 'med', x: r1(z.x + 20), y: r1(z.y - 20) });
      this.pickups.push({ id: this.kid++, kind: 'ammo', x: r1(z.x - 20), y: r1(z.y + 20) });
      this.crates.push({ id: this.kid++, x: r1(z.x), y: r1(z.y + 35), prog: 0 });
      this.fxMsg(dropped.length
        ? `${z.name} BURST! ${dropped.length} passcode key${dropped.length > 1 ? 's' : ''} dropped`
        : `${z.name} is dead!`);
      return;
    }
    const how = z.how && z.how.t === this.time ? z.how : null;
    this.fx.push({ k: 'die', x: r1(z.x), y: r1(z.y), t: ZTYPE_INDEX[z.type], z: z.id, ...(how ? { p: how.p, a: +how.a.toFixed(2), f: +how.f.toFixed(1), o: ownerId } : {}) });
    // a key card carried by the swarm: any swarm zombie might drop it, and the 15th always does
    if (z.swarm) {
      if (this.power.src === 'swarm' && (++this.power.kills >= 15 || Math.random() < 0.08)) this.dropFuse(z.x + 20, z.y, 'was dropped by a zombie');
      const key = this.keys.find((k) => k.hid === 'swarm' && (++k.kills >= 15 || Math.random() < 0.08));
      if (key) this.dropKey(key, z.x, z.y, 'was dropped by a swarm zombie');
    }
    const roll = Math.random();
    if (Math.random() < (z.type === 'brute' ? 0.05 : 0.005)) this.pickups.push({ id: this.kid++, kind: 'over', x: r1(z.x), y: r1(z.y) });
    else if (Math.random() < (z.type === 'brute' ? 0.2 : 0.012)) this.pickups.push({ id: this.kid++, kind: ['frag', 'fire', 'frag', 'fire', 'dome'][Math.floor(Math.random() * 5)], x: r1(z.x), y: r1(z.y) });
    else if (roll < (z.type === 'brute' ? 0.5 : 0.045)) {
      this.pickups.push({ id: this.kid++, kind: 'ammo', x: r1(z.x), y: r1(z.y) });
    } else if (roll < (z.type === 'brute' ? 0.7 : 0.065)) {
      this.pickups.push({ id: this.kid++, kind: 'med', x: r1(z.x), y: r1(z.y) });
    }
  }

  // Breadth-first distance field from every standing player, so zombies path around buildings.
  computeFlow() {
    const dist = this.flow || (this.flow = new Int32Array(this.gw * this.gh));
    dist.fill(-1);
    const q = this.flowQ || (this.flowQ = new Int32Array(this.gw * this.gh));
    let head = 0, tail = 0;
    for (const p of this.standing()) {
      const gx = clamp(Math.floor(p.x / CELL), 0, this.gw - 1);
      const gy = clamp(Math.floor(p.y / CELL), 0, this.gh - 1);
      const idx = gy * this.gw + gx;
      if (dist[idx] === -1) { dist[idx] = 0; q[tail++] = idx; }
    }
    // Someone on top of something: the way to them leads up to its edge.
    let top = null;
    for (const p of this.standing()) if (p.on) {
      top = top || new Set();
      const o = p.on;
      for (let y = Math.floor((o.y - 8) / CELL); y <= Math.floor((o.y + o.h + 8) / CELL); y++) for (let x = Math.floor((o.x - 8) / CELL); x <= Math.floor((o.x + o.w + 8) / CELL); x++) top.add(y * this.gw + x);
    }
    const blocked = top ? this.blocked.slice() : this.blocked;
    if (top) for (const n of top) if (this.tops[n] < 99) blocked[n] = 0;
    while (head < tail) {
      const idx = q[head++];
      const gx = idx % this.gw, gy = (idx / this.gw) | 0;
      const d = dist[idx] + 1;
      const up = this.links.size && this.links.get(idx);
      if (up) for (const n of up) if (dist[n] === -1) { dist[n] = d; q[tail++] = n; }
      if (gx > 0) { const n = idx - 1; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gx < this.gw - 1) { const n = idx + 1; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gy > 0) { const n = idx - this.gw; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gy < this.gh - 1) { const n = idx + this.gw; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
    }
  }

  flowDir(z, target) {
    const gx = clamp(Math.floor(z.x / CELL), 0, this.gw - 1);
    const gy = clamp(Math.floor(z.y / CELL), 0, this.gh - 1);
    const here = this.flow[gy * this.gw + gx];
    if (here !== -1 && here <= 3 && dist2(z.x, z.y, target.x, target.y) < 150 * 150) return null; // close: go straight at the player
    let best = here === -1 ? Infinity : here;
    let bx = 0, by = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= this.gw || ny >= this.gh) continue;
        const n = ny * this.gw + nx;
        if (this.blocked[n]) continue;
        if (dx && dy && (this.blocked[gy * this.gw + nx] || this.blocked[ny * this.gw + gx])) continue;
        const v = this.flow[n];
        if (v !== -1 && v < best) { best = v; bx = dx; by = dy; }
      }
    }
    // no lower neighbour: on a stair pad's edge, so walk to the middle of this cell, which is on the pad
    if (best === Infinity || (bx === 0 && by === 0 && here < 1)) return null;
    const tx = (gx + bx) * CELL + CELL / 2, ty = (gy + by) * CELL + CELL / 2;
    const l = Math.hypot(tx - z.x, ty - z.y) || 1;
    return { x: (tx - z.x) / l, y: (ty - z.y) / l };
  }

  updateZombies() {
    const standing = this.standing();
    const down = [...this.players.values()].filter((p) => p.downed && !p.dead && !p.by);
    const zs = this.zombies;
    const lit = this.totems.filter((o) => o.st === 1);
    // Gather this tick's noises: each player's loudest shot, plus crates and explosions.
    const noises = this.noises;
    for (const p of this.players.values()) {
      if (p.noiseR > 0) { noises.push({ x: p.x, y: p.y, r: p.noiseR }); p.noiseR = 0; }
    }
    for (const z of zs) {
      z.cd -= DT;
      if (z.burn > 0) {
        z.burn -= DT;
        z.hp -= BURN_DPS * DT;
        if (z.hp <= 0) { this.killZombie(z, z.burnOwner); continue; }
      }
      if (z.boss) { this.updateBoss(z, lit.length ? standing.filter((p) => !p.cover) : standing); continue; }
      let target = null, best = Infinity;
      for (const p of standing) {
        const d = dist2(p.x, p.y, z.x, z.y);
        if (d < best) { best = d; target = p; }
      }
      // Someone on the ground draws half the attention: only every other zombie goes for them,
      // and only when they're close by and in plain sight.
      let easy = false;
      if (down.length && z.id % 2 && z.aggro) {
        for (const p of down) {
          const d = dist2(p.x, p.y, z.x, z.y);
          if (d < best && d < 450 * 450 && lineClear(this, z.x, z.y, p.x, p.y)) { best = d; target = p; easy = true; }
        }
      }
      if (!z.aggro) {
        // Idle wanderers spot you up close (farther if your flashlight is on)...
        for (const p of standing) {
          const see = p.light && p.battery > 0 ? NOTICE_LIGHT : NOTICE_DARK;
          if (dist2(p.x, p.y, z.x, z.y) < see * see) { z.aggro = true; z.inv = null; break; }
        }
        // ...and hear noise: close to it they charge, farther away they come to look.
        if (!z.aggro) {
          for (const n of noises) {
            const d2n = dist2(n.x, n.y, z.x, z.y);
            if (d2n > n.r * n.r || this.floorAt(n.y) !== this.floorAt(z.y)) continue;
            if (d2n < (n.r * 0.4) ** 2) { z.aggro = true; z.inv = null; break; }
            z.inv = { x: n.x + (Math.random() - 0.5) * 80, y: n.y + (Math.random() - 0.5) * 80, t: 12 };
          }
        }
      }

      let dirX = 0, dirY = 0, speed = z.speed;
      if (!z.aggro && z.inv) {
        // investigating a noise: shuffle toward where it came from
        z.inv.t -= DT;
        const dx = z.inv.x - z.x, dy = z.inv.y - z.y, l = Math.hypot(dx, dy);
        if (l < 30 || z.inv.t <= 0) z.inv = null;
        else { dirX = dx / l; dirY = dy / l; speed *= 0.8; }
      } else if (target && z.aggro) {
        const f = easy ? null : this.flowDir(z, target);
        if (f) { dirX = f.x; dirY = f.y; }
        else {
          const l = Math.sqrt(best) || 1;
          dirX = (target.x - z.x) / l; dirY = (target.y - z.y) / l;
        }
      } else {
        // wander
        z.wt -= DT;
        if (z.wt <= 0) { z.wa = Math.random() * Math.PI * 2; z.wt = 2 + Math.random() * 3; }
        dirX = Math.cos(z.wa); dirY = Math.sin(z.wa);
        speed *= 0.35;
      }
      // drawn to a totem's light, but they lose you at its edge and shuffle around it
      const blind = target && target.cover && !target.cover.bold.includes(z.id) ? target.cover : null;
      if (blind) {
        const dx = z.x - blind.x, dy = z.y - blind.y, l = Math.hypot(dx, dy) || 1, edge = TOTEM_R + 25 + (z.id % 6) * 18;
        if (l < edge + 25) {
          const way = z.id % 2 ? 1 : -1, out = clamp((edge - l) / 30, -1, 1);
          dirX = (dx / l) * out - (dy / l) * way * 0.35; dirY = (dy / l) * out + (dx / l) * way * 0.35;
          if (l > TOTEM_R) speed *= 0.6;
        }
      }
      if (z.crawl) speed *= CRAWL;
      if (z.trip > 0) { z.trip -= DT; speed *= 0.35; }
      z.x += dirX * speed * DT;
      z.y += dirY * speed * DT;
      if (dirX || dirY) z.a = Math.atan2(dirY, dirX);
      if (z.aggro) this.climb(z);

      if (target && !blind && z.cd <= 0) {
        const reach = z.r + PLAYER_R + 6;
        if (this.canHit(z, target, best, reach)) {
          z.cd = 1;
          this.fx.push({ k: 'hurt', id: target.id, x: r1(target.x), y: r1(target.y), z: z.id });
          if (target.downed) target.bleed -= z.dmg * DOWN_BITE;   // a crowd makes you bleed out much faster
          else this.hurt(target, z.dmg);
        }
      }
    }
    if (this.domes.length) for (const z of zs) if (z.hp > 0) this.holdOut(z);
    // Separation so the swarm spreads out instead of stacking.
    for (let i = 0; i < zs.length; i++) {
      if (zs[i].hp <= 0) continue;
      const a = zs[i];
      for (let j = i + 1; j < zs.length; j++) {
        const b = zs[j];
        const dx = b.x - a.x, dy = b.y - a.y;
        const rr = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const ux = dx / d, uy = dy / d;
        const over = rr - d;
        // The boss shoves smaller zombies aside instead of being pushed around.
        const wa = a.boss ? 0 : b.boss ? 1 : 0.5;
        a.x -= ux * over * wa; a.y -= uy * over * wa;
        b.x += ux * over * (1 - wa); b.y += uy * over * (1 - wa);
      }
    }
    this.noises = [];
    this.zombies = zs.filter((z) => z.hp > 0);
    for (const z of this.zombies) {
      for (const s of this.solids) pushOutRect(z, z.cr || z.r, s);
      z.x = clamp(z.x, z.r, this.w - z.r);
      z.y = clamp(z.y, z.r, this.h - z.r);
    }
  }

  downPlayer(p) {
    this.unhook(p);
    if (p.carry) this.putDown(p);
    p.hp = 0;
    p.downed = true;
    if (p.h > 0) this.offTop(p);   // you fall where others can reach you
    p.roll = 0; p.cd = 0.4;
    p.lastT = 6 * pk(p, 'laststand');
    this.dropParts(p);
    if (p.sp > 0 || p.xp > 0) {
      // the gamble: skill points you hadn't used yet are gone
      if (p.sp > 0) this.fxMsg(`${p.name} went down with ${p.sp} unused skill point${p.sp > 1 ? 's' : ''}. LOST!`);
      p.sp = 0; p.xp = 0;
    }
    p.bleed = BLEED_TIME * (this.mega ? 2 : 1) * (1 + 0.5 * pk(p, 'grit'));
    p.rv = 0;
    this.fx.push({ k: 'down', id: p.id, x: r1(p.x), y: r1(p.y) });
    if (p.swUsed < pk(p, 'second')) {
      p.selfRv = 4;
      this.fxMsg(`${p.name} is down... Second Wind kicks in!`);
    } else this.fxMsg(`${p.name} is down! Hold E next to them to revive`);
  }

  // ----- perks -----
  // Only survivors choose: on your feet, or carried out by someone who is.
  offerPerks() {
    for (const p of this.players.values()) {
      if (p.dead || (p.downed && !p.by)) {
        p.offer = null;
        this.fx.push({ k: 'msg', id: p.id, text: `${p.dead ? 'You died' : 'You were left behind'}, so no perk this time. You're back for the next level` });
        continue;
      }
      const open = Object.keys(PERKS).filter((id) => pk(p, id) < PERKS[id].max);
      const offer = [];
      while (offer.length < 3 && open.length) offer.push(open.splice(Math.floor(Math.random() * open.length), 1)[0]);
      if (!offer.length) { p.offer = null; continue; }
      p.offer = offer;
      if (p.bot) { this.takePerk(p, offer[Math.floor(Math.random() * offer.length)]); continue; }
      send(p.ws, {
        t: 'perks', time: PICK_TIME,
        offer: offer.map((id) => ({ id, name: PERKS[id].name, desc: PERKS[id].desc, have: pk(p, id), max: PERKS[id].max })),
      });
    }
  }

  takePerk(p, id, auto = false) {
    if (!PERKS[id]) return;
    p.perks[id] = pk(p, id) + 1;
    p.offer = null;
    const n = p.perks[id];
    this.fxMsg(`${p.name} ${auto ? 'got' : 'took'} ${PERKS[id].name}${n > 1 ? ' ×' + n : ''}`);
    send(p.ws, { t: 'perkTaken', id });
  }

  // ----- waves -----
  swarmSize(i = this.wave.index) {
    const n = this.players.size;
    // Grows with every swarm of the whole run: quickly at first, then steadily.
    return Math.min(SWARM_MAX, Math.round((6 + 3 * n) * (1 + 0.4 * Math.min(i, 5) + 0.22 * Math.max(0, i - 5)) * (1 + 0.1 * (this.level - 1)) * (1 + KEY_HORDE * (this.mode === 'coop' ? this.keys.filter((k) => k.entered).length : 0))));
  }

  updateWaves() {
    const w = this.wave;
    if (w.state === 'calm') {
      w.timer -= DT;
      if (w.timer <= 0) {
        w.state = 'swarm';
        w.index = ++this.swarmN;   // counted over the whole run
        w.here++;
        w.toSpawn = this.swarmSize() + w.follow;
        w.follow = 0;
        const big = this.swarmN % BIG_EVERY === 0;
        w.spawnAcc = 0;
        this.fx.push({ k: 'horde' });
        this.fxMsg(`SWARM ${w.index} INCOMING!`);
        if (big) this.spawnBig();
      }
    } else if (w.state === 'swarm') {
      if (w.toSpawn > 0) {
        // Spawn the swarm over a few seconds from the edges.
        w.spawnAcc += DT * (4 + this.players.size + Math.min(12, w.index));
        while (w.spawnAcc >= 1 && w.toSpawn > 0 && this.zombies.length < 220) {
          this.spawnZombie(false);
          w.toSpawn--;
          w.spawnAcc--;
        }
      } else if (!this.zombies.some((z) => z.swarm)) {
        w.state = 'calm';
        // Cooldown shrinks the longer you stay on this level.
        w.timer = Math.max(8, 22 - w.here * 3);
        this.fxMsg(`Swarm ${w.index} cleared. Next swarm in ${Math.ceil(w.timer)}s`);
      }
    }
    // Lingering too long: stragglers keep trickling in.
    if (this.zombies.length < 220 && this.levelTime > (this.mega ? 420 : 210) && this.tickN % Math.max(20, 90 - Math.floor((this.levelTime - 60) / 10)) === 0) {
      this.spawnZombie(false, true);
    }
  }

  pickType() {
    const lv = this.level;
    const idx = this.wave ? this.wave.index : 0;
    const bruteP = Math.min(0.25, 0.02 * (lv - 1) + 0.015 * idx);
    const runnerP = Math.min(0.45, 0.06 * lv + 0.03 * idx);
    const r = Math.random();
    if (r < bruteP) return 'brute';
    if (r < bruteP + runnerP) return 'runner';
    return 'walker';
  }

  spawnZombie(idle, straggler = false) {
    const type = idle ? (Math.random() < 0.15 ? 'runner' : 'walker') : this.pickType();
    const t = ZTYPES[type];
    let pos = null;
    const standing = this.standing();
    for (let tries = 0; tries < 30 && !pos; tries++) {
      let x, y;
      if (!idle && this.mega && standing.length) {
        // the city is too big for map edges: swarms close in from out of sight, on your own floor
        const p = standing[Math.floor(Math.random() * standing.length)];
        const s = this.spotNear(p.x, p.y, 950, 1600, t.r);
        if (!s || this.floorAt(s.y) !== this.floorAt(p.y) || this.flow[Math.floor(s.y / CELL) * this.gw + Math.floor(s.x / CELL)] === -1) continue;
        if (standing.some((o) => dist2(o.x, o.y, s.x, s.y) < 850 * 850)) continue;
        pos = s;
        continue;
      }
      if (idle) {
        x = 300 + Math.random() * (this.gateX - 400);
        y = 100 + Math.random() * (this.h - 200);
      } else {
        // Swarms pour in from the map edges (never from the escape zone).
        const side = Math.floor(Math.random() * 3);
        if (side === 0) { x = 30; y = Math.random() * this.h; }
        else if (side === 1) { x = Math.random() * (this.gateX - 60); y = 30; }
        else { x = Math.random() * (this.gateX - 60); y = this.h - 30; }
      }
      // big map: come in from the stretch of edge near someone, not from the far side
      if (!idle && tries < 24 && standing.length && !standing.some((p) => dist2(p.x, p.y, x, y) < 1700 * 1700)) continue;
      const minD = idle ? 600 : 520;
      if (standing.some((p) => dist2(p.x, p.y, x, y) < minD * minD)) continue;
      if (this.solids.some((s) => rectCircleDist2(s, x, y) < (t.r + 4) ** 2)) continue;
      pos = { x, y };
    }
    if (!pos) return;
    const hpScale = this.toughness();
    this.zombies.push({
      id: this.zid++, type, x: pos.x, y: pos.y, r: t.r,
      hp: t.hp * hpScale, maxHp: t.hp * hpScale,
      speed: t.speed * (0.9 + Math.random() * 0.2), dmg: t.dmg,
      cd: 0, a: 0, aggro: !idle, swarm: !idle && !straggler, wa: Math.random() * 6.28, wt: 0,
    });
  }

  // ----- win / lose -----
  checkEscape() {
    if (this.mode === 'race') return this.checkRaceEscape();
    if (!this.gateOpen) return;
    const standing = this.standing();
    if (standing.length === 0) return;
    if (standing.every((p) => pointInRect(p.x, p.y, this.exitZone))) {
      this.state = 'intermission';
      this.interTimer = PICK_TIME;
      this.offerPerks();
      this.fx.push({ k: 'escape' });
      this.fxMsg(`Level ${this.level} escaped!`);
    }
  }

  // Race: each player who gets through the gate takes the next place. The first
  // escape starts a short countdown; when it runs out the gate shuts and the race ends.
  checkRaceEscape() {
    if (!this.gateOpen) return;
    for (const p of this.standing()) {
      if (!pointInRect(p.x, p.y, this.exitZone)) continue;
      p.escaped = ++this.placeCount; p.hook = null;
      const ord = ['', '1st', '2nd', '3rd'][p.escaped] || `${p.escaped}th`;
      this.fx.push({ k: 'escape', id: p.id });
      if (p.escaped === 1) {
        this.closeTimer = RACE_GATE_WINDOW;
        this.fxMsg(`${p.name} GOT OUT FIRST! Gate closes in ${RACE_GATE_WINDOW}s`);
      } else this.fxMsg(`${p.name} escaped ${ord}!`);
    }
    if (this.placeCount === 0) return;
    this.closeTimer -= DT;
    const canStillEscape = this.standing().length > 0;
    if (this.closeTimer <= 0 || !canStillEscape) this.endRace();
  }

  endRace() {
    this.state = 'gameover';
    this.snapshot();
    this.stop();
    const winner = [...this.players.values()].find((p) => p.escaped === 1);
    this.broadcast({
      t: 'over',
      mode: 'race',
      level: this.level,
      hostId: this.hostId,
      winner: winner ? winner.name : null,
      stats: [...this.players.values()].map((p) => ({
        name: p.name, color: p.color, sq: p.sq, kills: p.kills, revives: p.revives, score: p.score, place: p.escaped || 0,
      })),
    });
  }

  checkGameOver() {
    if (this.state !== 'playing' || this.players.size === 0) return;
    if (this.mode === 'race' && this.placeCount > 0) return;   // the race ends in checkRaceEscape
    const anyStanding = [...this.players.values()].some((p) => !p.downed && !p.dead);
    if (anyStanding) return;
    this.state = 'gameover';
    this.snapshot();
    this.stop();
    this.broadcast({
      t: 'over',
      mode: this.mode,
      level: this.level,
      hostId: this.hostId,
      stats: [...this.players.values()].map((p) => ({
        name: p.name, color: p.color, sq: p.sq, kills: p.kills, revives: p.revives, score: p.score,
      })),
    });
  }

  fxMsg(text) {
    if (!this.fx) this.fx = [];
    this.fx.push({ k: 'msg', text });
  }

  // for the ammo counter: shots in the gun, size of its magazine, and how far a reload has got (-1: not reloading)
  magLine(p) {
    const g = p.downed && p.lastT <= 0 ? null : this.held(p), n = g ? magSize(p, g.type) : 0;
    return n ? [this.inMag(p, g), n, p.rl ? +(1 - p.rl.t / p.rl.T).toFixed(2) : -1] : [0, 0, -1];
  }

  snapshot() {
    const msg = {
      t: 's',
      st: this.state,
      lv: this.level,
      it: this.state === 'intermission' ? +this.interTimer.toFixed(1) : 0,
      host: this.hostId,
      gate: this.gateOpen, vo: this.vault && this.vault.open ? 1 : 0,
      mode: this.mode,
      ct: this.mode === 'race' && this.placeCount > 0 ? +Math.max(0, this.closeTimer).toFixed(1) : 0,
      wave: { b: BIG_EVERY - ((this.swarmN || 0) % BIG_EVERY), s: this.wave.state, t: +Math.max(0, this.wave.timer).toFixed(1), i: this.wave.index,
        left: this.zombies.filter((z) => z.swarm).length + this.wave.toSpawn },
      p: [...this.players.values()].map((p) => ({
        id: p.id, n: p.name, c: p.color, bot: p.bot ? 1 : 0,
        pk: p.perks ? Object.entries(p.perks) : [], pick: p.offer ? 1 : 0, sw: p.selfRv > 0 ? +p.selfRv.toFixed(1) : 0,
        x: r1(p.x), y: r1(p.y), h: +(p.h || 0).toFixed(2), cl: p.cls, a: +(p.aim || 0).toFixed(2),
        sq: p.sq, by: p.by || 0, cy: p.carry || 0, hp: Math.max(0, Math.ceil(p.hp)), dn: p.downed ? 1 : 0, dd: p.dead ? 1 : 0,
        w: p.downed && p.lastT <= 0 ? 'pistol' : p.weapon, am: p.special ? p.special.ammo : -1, gs: p.guns.map((g) => [g.type, g.ammo]),
        mg: this.magLine(p),
        ov: Math.ceil(p.over), cn: p.cn, cp: p.cp, rg: p.cn[1] ? Math.floor(clamp(1 - p.railT / (p.cn[1] >= 4 ? 10 : RAIL_EVERY), 0, 1) * 100) / 100 : -1, lk: p.lock ? p.lock.ids : 0, cv: p.cover ? 1 : 0, th: [p.th.dome, p.th.frag, p.th.fire], ts: Object.keys(THROW_MAX).indexOf(p.thSel), hk: p.hook ? [p.hook.by, +(p.hook.hp / 100).toFixed(2)] : 0,
        rv: +p.rv.toFixed(2), bl: Math.max(0, Math.ceil(p.bleed)), k: p.kills, sc: p.score, es: p.escaped || 0, bt: p.beamT > 0 ? +p.beamT.toFixed(1) : 0,
        bat: Math.ceil(p.battery), lo: p.light && p.battery > 0 ? 1 : 0, lsw: p.light ? 1 : 0,
        sk: (this.time || 0) - p.lastKill <= STREAK_WINDOW && p.streak > 0 ? +Math.min(STREAK_MAX, 1 + p.streak * STREAK_STEP).toFixed(1) : 0,
        ar: Math.ceil(p.armor), arM: ARMOR_TIERS[p.armorTier], up: p.up,
        xp: +(p.xp / xpNeed(p.xl)).toFixed(3), xl: p.xl, sp: p.sp, dg: +p.danger.toFixed(1), stm: +p.stam.toFixed(2), pt: p.parts,
        bu: +p.burstT.toFixed(1), ls: p.downed ? +Math.max(0, p.lastT).toFixed(1) : 0, bm: Math.round(BLEED_TIME * (this.mega ? 2 : 1) * (1 + 0.5 * pk(p, 'grit'))),
        fl: [p.lamp.long, p.lamp.wide, p.lamp.rear, p.lamp.bar],
        op: p.openId ? +(p.openT / CRATE_OPEN_TIME).toFixed(2) : 0,
      })),
      cr: this.crates.map((c) => [c.id, c.x, c.y, +c.prog.toFixed(2)]),
      keys: this.keys.map((k) => ({
        id: k.id, o: k.sq < 0 ? null : 0, sq: k.sq, c: k.color, x: k.hid ? 0 : k.x, y: k.hid ? 0 : k.y, cr: k.carrier, e: k.entered ? 1 : 0, eat: k.eaten ? 1 : 0, h: k.hid || 0,
      })),
      ...Object.fromEntries([['boss', false], ['big', true]].map(([name, big]) => {
        const b = this.zombies.find((z) => z.boss && !!z.big === big);
        return [name, b ? { id: b.id, n: b.name, v: b.variant, hp: +(b.hp / b.maxHp).toFixed(3), x: r1(b.x), y: r1(b.y),
          st: b.state, atk: b.atk || null, ta: +b.ta.toFixed(2), wt: +Math.max(0, b.stT).toFixed(2), en: b.enraged ? 1 : 0, ate: b.eaten.filter((id) => this.keys.find((k) => k.id === id && k.eaten === b.id)).length } : null];
      })),
      zn: this.zombies.length,
      ZZ: this.zombies.map((z) => [z.id, ZTYPE_INDEX[z.type], r1(z.x), r1(z.y), +(z.hp / z.maxHp).toFixed(2), +z.a.toFixed(1), z.burn > 0 ? 1 : 0, !z.aggro && z.inv ? 1 : 0, (z.crawl ? 4 : 0) + (z.noArm || 0), z.aggro ? 1 : 0]),
      BB: this.bullets.map((b) => [r1(b.x), r1(b.y), r1(b.vx), r1(b.vy), b.fire ? +(b.life).toFixed(2) : 0, b.kind, b.owner, b.id]),
      pw: [this.power.x, this.power.y, +Math.max(0, this.power.t).toFixed(1), this.power.fuse, this.power.batt, +this.power.prog.toFixed(2)],
      pk: this.pickups.map((k) => [k.id, k.kind, k.x, k.y]),
      bs: this.bossShots.map((s) => [r1(s.x), r1(s.y), r1(s.vx), r1(s.vy), s.kind, s.by ? 1 : 0]),
      dm: this.domes.map((d) => [r1(d.x), r1(d.y), d.r, +(d.hp / 100).toFixed(2), +(d.life / DOME_TIME).toFixed(2)]),
      tw: this.thrown.map((o) => [o.kind, r1(o.x), r1(o.y), +Math.min(1, o.t / o.T).toFixed(2)]),
      tt: this.totems.map((o) => [o.x, o.y, o.st, Math.ceil(o.t)]),
      hz: this.hazards.map((h) => [r1(h.x), r1(h.y), r1(h.r), h.kind, +(h.life / h.max).toFixed(2)]),
      fx: this.fx,
    };
    this.fx = [];
    const { ZZ, BB } = msg;
    const things = JSON.stringify([msg.cr, msg.pk]);
    if (things === this.sentThings) { delete msg.cr; delete msg.pk; }
    this.sentThings = things;
    delete msg.ZZ; delete msg.BB;
    const base = JSON.stringify(msg);
    const alive = [...this.players.values()].find((p) => !p.dead && !p.downed) || [...this.players.values()].find((p) => !p.dead);
    for (const p of this.players.values()) {
      if (p.bot) continue;
      // Only what could be on this player's screen: keeps updates small on the giant map.
      const c = p.dead && alive ? alive : p;
      const zs = ZZ.filter((z) => Math.abs(z[2] - c.x) < 2000 && Math.abs(z[3] - c.y) < 1300);
      const bs = BB.filter((b) => Math.abs(b[0] - c.x) < 2000 && Math.abs(b[1] - c.y) < 1300);
      // Each player only sees the passcode written on keys they carry.
      const mine = this.keys.filter((k) => k.carrier === p.id && !k.entered).map((k) => ({ code: k.code, sq: k.sq }));
      send(p.ws, base.slice(0, -1) + ',"z":' + JSON.stringify(zs) + ',"b":' + JSON.stringify(bs)
        + (mine.length ? ',"myCodes":' + JSON.stringify(mine) : '') + '}');
    }
  }
}
