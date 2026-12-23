import { updateBot, makeBotState, BOT_NAMES } from './bots.js';
// Authoritative game simulation + lobby room.
// One Room per lobby code. Up to 6 players.

export const MAX_PLAYERS = 6;
const TICK_RATE = 30;
const DT = 1 / TICK_RATE;

// World layout: play area on the left, a wall with a locked gate, escape zone on the right.
const W = 3200;
const H = 2000;
const GATE_X = 2900;          // left edge of the gate wall
const WALL_W = 40;
const GATE_GAP = 180;         // height of the gate opening
const CELL = 25;              // flow-field cell size
const GW = Math.ceil(W / CELL);
const GH = Math.ceil(H / CELL);

const PLAYER_R = 14;
const PLAYER_SPEED = 210;
const REVIVE_TIME = 3;
const BLEED_TIME = 30;
const KEYPAD_RANGE = 80;

const COLORS = ['#4fc3f7', '#ffb74d', '#81c784', '#f06292', '#ba68c8', '#fff176'];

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
};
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
const NOISE = { pistol: 520, dualp: 560, smg: 600, dualsmg: 640, shotgun: 760, rifle: 700, flamer: 380 };
const NOTICE_LIGHT = 300, NOTICE_DARK = 150;   // how close an idle zombie spots you, flashlight on / off
// Flashlight battery: 0-100, drains while the light is on (~3 minutes from full).
const BATTERY_DRAIN = 0.55, BATTERY_PICKUP = 50;
// Settings rotate level by level: each has its own obstacles and look.
const THEMES = ['city', 'hospital', 'subway', 'forest'];
const THEME_NAMES = { city: 'THE STREETS', hospital: 'THE HOSPITAL', subway: 'THE SUBWAY', forest: 'THE FOREST' };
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
  second:    { name: 'Second Wind',   max: 2, desc: 'Once per level, get back up by yourself 4s after going down' },
};
const PICK_TIME = 20;                // seconds to choose a perk
const pk = (p, id) => (p.perks && p.perks[id]) || 0;

const BOT_FILL = 4;                         // bots top the team up to this many players
const BOT_WS = { readyState: 0, send() {} }; // bots have no connection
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
};
const ATTACK_RANGE = {
  spit: [0, 650], slam: [0, 130], belch: [0, 300], spawn: [0, 900],
  charge: [120, 700], hook: [150, 560], sweep: [0, 115],
  spikes: [0, 650], summon: [0, 1000], teleport: [380, 4000],
};
// Wind-up time: the boss stops and telegraphs before the attack lands.
const WINDUP = { spit: 0.6, slam: 0.75, belch: 0.8, spawn: 1.0, charge: 0.9, hook: 0.55, sweep: 0.5, spikes: 0.85, summon: 1.1, teleport: 0.8 };

// Loot upgrades. Each player keeps theirs for the whole run (they carry over between levels).
const MAX_UPGRADE = 5;
const ARMOR_TIERS = [0, 50, 100, 150]; // max armor per tier
const CRATE_OPEN_TIME = 1.2;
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
    // 'coop': everyone finds their own key and escapes together, level after level.
    // 'race' (Last One Out): one key for everyone; first player through the gate wins.
    this.mode = 'coop';
    // Bots fill empty slots (up to BOT_FILL players) when the host turns them on.
    this.bots = false;
    // grid info the bots use for pathfinding
    this.cell = CELL; this.gw = GW; this.gh = GH; this.w = W; this.h = H; this.gateX = GATE_X; this.dt = DT;
  }

  humans() { return [...this.players.values()].filter((p) => !p.bot); }

  addBots() {
    const used = new Set([...this.players.values()].map((p) => p.name));
    const names = BOT_NAMES.filter((n) => !used.has(n + ' (bot)'));
    while (this.players.size < BOT_FILL) {
      const id = this.nextId++;
      const taken = new Set([...this.players.values()].map((p) => p.color));
      const color = COLORS.find((c) => !taken.has(c)) || COLORS[0];
      const name = (names.splice(Math.floor(Math.random() * names.length), 1)[0] || 'Bot ' + id) + ' (bot)';
      this.players.set(id, { id, ws: BOT_WS, name, color, input: {}, bot: makeBotState() });
    }
  }

  removeBots() {
    for (const p of [...this.players.values()]) if (p.bot) this.players.delete(p.id);
  }

  // ----- lobby -----
  addPlayer(ws, name) {
    const id = this.nextId++;
    const used = new Set([...this.players.values()].map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    const p = { id, ws, name: cleanName(name, id), color, input: {} };
    this.players.set(id, p);
    if (this.hostId === null) this.hostId = id;
    send(ws, { t: 'joined', code: this.code, you: id });
    this.broadcastLobby();
    return p;
  }

  removePlayer(p) {
    if (!this.players.has(p.id)) return;
    this.players.delete(p.id);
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
      if (this.state === 'playing') this.checkGameOver();
      this.broadcast({ t: 'host', hostId: this.hostId });
    }
  }

  broadcastLobby() {
    this.broadcast({
      t: 'lobby',
      code: this.code,
      hostId: this.hostId,
      max: MAX_PLAYERS,
      mode: this.mode,
      bots: this.bots,
      botFill: BOT_FILL,
      players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, color: p.color })),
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
        i.shoot = !!m.shoot; i.interact = !!m.interact;
        if (Number.isFinite(m.aim)) i.aim = m.aim;
        i.mx = Number.isFinite(m.mx) ? clamp(m.mx, -1, 1) : 0;
        i.my = Number.isFinite(m.my) ? clamp(m.my, -1, 1) : 0;
        break;
      }
      case 'swap':
        if (this.state === 'playing' && p.special) p.weapon = p.weapon === 'pistol' ? p.special.type : 'pistol';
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
        this.fx.push({ k: 'ping', id: p.id, x: r1(clamp(m.x, 0, W)), y: r1(clamp(m.y, 0, H)), kind,
          label: String(m.label || '').replace(/[^A-Za-z0-9 !'.\-]/g, '').slice(0, 18) });
        break;
      }
      case 'light':
        if (this.state === 'playing' && !p.downed && !p.dead) p.light = !p.light;
        break;
      case 'mode':
        if (p.id === this.hostId && this.state === 'lobby' && (m.mode === 'coop' || m.mode === 'race')) {
          this.mode = m.mode;
          this.broadcastLobby();
        }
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

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  // ----- game lifecycle -----
  startGame() {
    this.removeBots();
    if (this.bots) this.addBots();
    this.state = 'playing';
    this.level = 0;
    this.zid = 1;
    this.kid = 1;
    for (const p of this.players.values()) {
      Object.assign(p, {
        hp: 100, downed: false, dead: false, bleed: 0, rv: 0,
        weapon: 'pistol', special: null, cd: 0, aim: 0,
        kills: 0, revives: 0, score: 0, streak: 0, lastKill: -99, escaped: 0, beamT: 0,
        battery: 100, light: true, noiseR: 0, perks: {}, offer: null, swUsed: 0, selfRv: 0,
        up: { dmg: 0, rate: 0, mag: 0 }, armor: 0, armorTier: 0, openT: 0,
      });
    }
    this.nextLevel();
    this.stop();
    this.timer = setInterval(() => this.tick(), 1000 / TICK_RATE);
  }

  backToLobby() {
    this.stop();
    this.state = 'lobby';
    this.zombies = [];
    this.bullets = [];
    this.removeBots();
    this.broadcastLobby();
  }

  nextLevel() {
    this.level++;
    this.state = 'playing';
    this.seed = (Math.random() * 2 ** 31) | 0;
    this.rng = mulberry32(this.seed);
    this.zombies = [];
    this.bullets = [];
    this.bossShots = [];
    this.hazards = [];
    this.pickups = [];
    this.fx = [];
    this.levelTime = 0;
    this.tickN = 0;
    this.gateOpen = false;
    this.noises = [];
    this.placeCount = 0;     // race: how many players have escaped
    this.closeTimer = 0;     // race: seconds until the gate shuts after the first escape

    const n = this.players.size;
    this.spawn = { x: 220, y: H / 2 };
    const gateY = 300 + this.rng() * (H - 600);
    this.gate = { y: gateY };
    this.keypad = { x: GATE_X - 55, y: gateY - GATE_GAP / 2 - 60 };
    this.exitZone = { x: GATE_X + WALL_W, y: 0, w: W - GATE_X - WALL_W, h: H };

    this.theme = THEMES[(this.level - 1) % THEMES.length];
    this.buildMap();

    // Players respawn at the start area. Downed/dead come back with partial health.
    let i = 0;
    for (const p of this.players.values()) {
      const a = (i / Math.max(1, n)) * Math.PI * 2;
      p.x = this.spawn.x + Math.cos(a) * 50;
      p.y = this.spawn.y + Math.sin(a) * 50;
      if (p.downed || p.dead) p.hp = 60;
      else p.hp = Math.min(100, p.hp + 30);
      p.battery = Math.max(p.battery, 40);   // a fresh level always starts with some charge
      p.downed = false; p.dead = false; p.bleed = 0; p.rv = 0; p.selfRv = 0; p.swUsed = 0;
      p.keys = [];
      i++;
    }

    this.placeKeys();
    this.placePickups();
    this.spawnBoss();

    // Waves: calm countdown -> swarm -> cooldown -> swarm ...
    this.wave = { state: 'calm', timer: 25, index: 0, toSpawn: 0, spawnAcc: 0 };

    // A few idle wanderers already roam the level.
    const idle = 4 + this.level * 2 + n;
    for (let k = 0; k < idle; k++) this.spawnZombie(true);

    this.computeFlow();
    this.broadcast({
      t: 'level',
      lv: this.level,
      theme: this.theme,
      w: W, h: H,
      seed: this.seed,
      obstacles: this.obstacles,
      wall: this.wallRects,
      door: this.door,
      gateX: GATE_X, wallW: WALL_W,
      keypad: this.keypad,
      exitZone: this.exitZone,
      tracks: this.theme === 'subway' ? this.tracks : [],
      spawn: this.spawn,
    });
    this.fxMsg(`Level ${this.level}: ${THEME_NAMES[this.theme]}`);
    this.fxMsg(this.mode === 'race'
      ? 'LAST ONE OUT: there is ONE key. Find it, open the gate, first one out wins!'
      : 'Find your passcode key, then enter it at the gate');
  }

  buildMap() {
    const rng = this.rng;
    const gy = this.gate.y;
    // Gate wall with a door in the gap.
    this.wallRects = [
      { x: GATE_X, y: 0, w: WALL_W, h: gy - GATE_GAP / 2 },
      { x: GATE_X, y: gy + GATE_GAP / 2, w: WALL_W, h: H - (gy + GATE_GAP / 2) },
    ];
    this.door = { x: GATE_X, y: gy - GATE_GAP / 2, w: WALL_W, h: GATE_GAP };

    // Keep clear areas around important spots.
    this.clearSpots = [
      { x: this.spawn.x, y: this.spawn.y, r: 220 },
      { x: GATE_X - 120, y: gy, r: 220 },
      { x: this.keypad.x, y: this.keypad.y, r: 90 },
    ];

    const obstacles = [];
    const GAP = 70;
    // Place one obstacle at (x, y) if it doesn't crowd others or block key spots.
    const put = (x, y, w, h, kind, gap = GAP) => {
      const rect = { x, y, w, h, kind };
      if (x < 40 || y < 40 || x + w > GATE_X - 40 || y + h > H - 40) return false;
      const overlaps = obstacles.some((o) =>
        x < o.x + o.w + gap && x + w + gap > o.x && y < o.y + o.h + gap && y + h + gap > o.y);
      if (overlaps) return false;
      if (this.clearSpots.some((s) => rectCircleDist2(rect, s.x, s.y) < s.r * s.r)) return false;
      obstacles.push({ x: r1(x), y: r1(y), w: r1(w), h: r1(h), kind });
      return true;
    };
    // Scatter `count` obstacles sized between the given width/height ranges.
    const tryPlace = (minW, maxW, minH, maxH, count, kind, gap = GAP) => {
      let placed = 0;
      for (let tries = 0; tries < count * 40 && placed < count; tries++) {
        const w = minW + rng() * (maxW - minW);
        const h = minH + rng() * (maxH - minH);
        if (put(80 + rng() * (GATE_X - 160 - w), 80 + rng() * (H - 160 - h), w, h, kind, gap)) placed++;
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
      this.tracks = [H * 0.3, H * 0.72].map((y) => r1(y));
      for (const ty of this.tracks) {
        let x = 120 + rng() * 200;
        while (x < GATE_X - 400) {
          const len = 280 + rng() * 180;
          if (rng() < 0.75) put(x, ty - 38, len, 76, 'train', 40);
          x += len + 220 + rng() * 260;
        }
      }
      // Support pillars in a loose grid, then benches and turnstiles.
      for (let gx = 300; gx < GATE_X - 200; gx += 320) {
        for (let gy = 200; gy < H - 150; gy += 300) {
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
  }

  rebuildSolids() {
    this.solids = [...this.obstacles, ...this.wallRects];
    if (!this.gateOpen) this.solids.push(this.door);
    // Flow-field blocked cells.
    this.blocked = new Uint8Array(GW * GH);
    for (let gy = 0; gy < GH; gy++) {
      for (let gx = 0; gx < GW; gx++) {
        const cx = gx * CELL + CELL / 2, cy = gy * CELL + CELL / 2;
        for (const s of this.solids) {
          if (cx > s.x - 8 && cx < s.x + s.w + 8 && cy > s.y - 8 && cy < s.y + s.h + 8) {
            this.blocked[gy * GW + gx] = 1;
            break;
          }
        }
      }
    }
  }

  freePoint(minFromSpawn, avoid = [], minApart = 0) {
    for (let t = 0; t < 400; t++) {
      const relax = t > 200 ? 0.5 : 1;
      const x = 120 + this.rng() * (GATE_X - 300);
      const y = 120 + this.rng() * (H - 240);
      if (dist2(x, y, this.spawn.x, this.spawn.y) < (minFromSpawn * relax) ** 2) continue;
      if (this.solids.some((s) => rectCircleDist2(s, x, y) < 40 * 40)) continue;
      if (avoid.some((a) => dist2(x, y, a.x, a.y) < (minApart * relax) ** 2)) continue;
      return { x: r1(x), y: r1(y) };
    }
    return { x: r1(this.spawn.x + 300), y: r1(this.spawn.y) };
  }

  placeKeys() {
    // One passcode key per player, each with its own 4-digit code.
    this.keys = [];
    if (this.mode === 'race') {
      // One key, no owner: whoever finds it can open the gate.
      const pos = this.freePoint(700, [], 0);
      const code = String(1000 + Math.floor(this.rng() * 9000));
      this.keys.push({ id: this.kid++, owner: null, color: '#ffd54f', code, x: pos.x, y: pos.y, carrier: null, entered: false });
      return;
    }
    const usedCodes = new Set();
    for (const p of this.players.values()) {
      const pos = this.freePoint(550, this.keys, 450);
      let code;
      do code = String(1000 + Math.floor(this.rng() * 9000)); while (usedCodes.has(code));
      usedCodes.add(code);
      this.keys.push({ id: this.kid++, owner: p.id, color: p.color, code, x: pos.x, y: pos.y, carrier: null, entered: false });
    }
  }

  spawnBoss() {
    const n = this.players.size;
    const def = BOSSES[(this.level - 1) % BOSSES.length];
    const round = Math.floor((this.level - 1) / BOSSES.length);
    const pos = this.freePoint(900, [], 0);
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

  bossEat(boss, key, from) {
    key.eaten = boss.id;
    key.carrier = null;
    boss.eaten.push(key.id);
    if (from) from.keys = from.keys.filter((k) => k !== key.id);
    const owner = this.players.get(key.owner);
    this.fx.push({ k: 'gulp', x: r1(boss.x), y: r1(boss.y) });
    this.fxMsg(`${boss.name} ATE ${owner ? owner.name + "'s" : 'a'} passcode key! Kill it to get it back`);
  }

  addZombie(type, x, y) {
    const t = ZTYPES[type];
    const hpScale = 1 + 0.1 * (this.level - 1);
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
      if (px < r || py < r || px > GATE_X - r || py > H - r) continue;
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
      const blocked = nx < z.r || ny < z.r || nx > W - z.r || ny > H - z.r ||
        this.solids.some((s) => rectCircleDist2(s, nx, ny) < z.r * z.r);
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
        p.x += -Math.sin(z.ta) * side * 70 + Math.cos(z.ta) * 30;
        p.y += Math.cos(z.ta) * side * 70 + Math.sin(z.ta) * 30;
        this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) });
        this.hurt(p, 30);
      }
      if (z.stT <= 0) { z.state = 'idle'; z.atkCd = this.bossCooldown(z); }
      return;
    }
    if (z.state === 'windup') {
      z.stT -= DT;
      // Aimed attacks track the target until just before they fire.
      if (target && z.stT > 0.25 && ['spit', 'charge', 'hook', 'belch', 'sweep'].includes(z.atk)) {
        z.ta = Math.atan2(target.y - z.y, target.x - z.x);
        z.a = z.ta;
      }
      if (z.stT <= 0) this.bossAttack(z, target, standing);
      return;
    }

    // --- movement: hunt keys, or chase players ---
    const groundKeys = this.keys.filter((k) => !k.entered && !k.eaten && k.carrier === null);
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
      if (l < z.r + 12) this.bossEat(z, goal, null);
    } else if (target) {
      const f = this.flowDir(z, target);
      if (f) { dirX = f.x; dirY = f.y; }
      else { dirX = (target.x - z.x) / (tDist || 1); dirY = (target.y - z.y) / (tDist || 1); }
    }
    z.x += dirX * z.speed * DT;
    z.y += dirY * z.speed * DT;
    if (dirX || dirY) z.a = Math.atan2(dirY, dirX);

    // --- bite: hurts, and swallows a key if the victim is carrying one ---
    if (target && z.cd <= 0) {
      const reach = z.r + PLAYER_R + 8;
      if (best < reach * reach) {
        z.cd = 1.1;
        this.fx.push({ k: 'hurt', id: target.id, x: r1(target.x), y: r1(target.y) });
        const carried = this.keys.find((k) => k.carrier === target.id && !k.entered);
        if (carried) this.bossEat(z, carried, target);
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
          if (d >= BOSS_SLAM_R) continue;
          const ux = (p.x - z.x) / (d || 1), uy = (p.y - z.y) / (d || 1);
          p.x += ux * 55; p.y += uy * 55;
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
          p.x += ux * 50; p.y += uy * 50;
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
      const out = s.x < 0 || s.y < 0 || s.x > W || s.y > H;
      if (out || this.solids.some((r) => pointInRect(s.x, s.y, r))) {
        s.dead = true;
        if (s.kind === 'bile') pool(px, py);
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
            const d = Math.hypot(p.x - boss.x, p.y - boss.y) || 1;
            p.x = boss.x + ((p.x - boss.x) / d) * (boss.r + PLAYER_R + 8);
            p.y = boss.y + ((p.y - boss.y) / d) * (boss.r + PLAYER_R + 8);
            boss.cd = 0.25; // bites right after the pull
            this.fx.push({ k: 'pulled', id: p.id, x: r1(p.x), y: r1(p.y) });
          }
        }
        this.hurt(p, s.dmg);
        break;
      }
      if (!s.dead && s.life <= 0) {
        s.dead = true;
        if (s.kind === 'bile') pool(s.x, s.y);
      }
    }
    this.bossShots = this.bossShots.filter((s) => !s.dead);

    // Acid pools and gas clouds hurt anyone standing in them (armor still helps).
    for (const h of this.hazards) {
      h.life -= DT;
      for (const p of standing) {
        if (p.downed || dist2(p.x, p.y, h.x, h.y) > h.r * h.r) continue;
        this.hurt(p, h.dps * DT);
        p.hzT = (p.hzT || 0) - DT;
        if (p.hzT <= 0) { p.hzT = 0.6; this.fx.push({ k: 'hurt', id: p.id, x: r1(p.x), y: r1(p.y) }); }
      }
    }
    this.hazards = this.hazards.filter((h) => h.life > 0);
  }

  placePickups() {
    const n = this.players.size;
    const kinds = [];
    const weaponCount = 2 + Math.ceil(n / 2);
    const types = ['smg', 'shotgun', 'rifle'];
    for (let i = 0; i < weaponCount; i++) kinds.push(types[Math.floor(this.rng() * types.length)]);
    for (let i = 0; i < 2 + Math.ceil(n / 2); i++) kinds.push('med');
    for (let i = 0; i < 2 + n; i++) kinds.push('ammo');
    for (let i = 0; i < 1 + Math.floor(n / 2); i++) kinds.push('armor');
    for (let i = 0; i < 1 + Math.floor(n / 3); i++) kinds.push('beam');
    for (let i = 0; i < 2 + Math.ceil(n / 2); i++) kinds.push('battery');   // wide-beam flashlight perk
    for (const kind of kinds) {
      const pos = this.freePoint(250, [...this.pickups, ...this.keys], 120);
      this.pickups.push({ id: this.kid++, kind, x: pos.x, y: pos.y });
    }
    // Loot crates: hold E to open, each gives the opener an upgrade.
    this.crates = [];
    for (let i = 0; i < 3 + n; i++) {
      const pos = this.freePoint(350, [...this.pickups, ...this.keys, ...this.crates], 200);
      this.crates.push({ id: this.kid++, x: pos.x, y: pos.y, prog: 0 });
    }
  }

  updateCrates() {
    for (const p of this.standing()) {
      const nearDowned = [...this.players.values()].some(
        (d) => d.downed && dist2(p.x, p.y, d.x, d.y) < 60 * 60);
      const crate = !nearDowned && p.input.interact
        ? this.crates.find((c) => dist2(p.x, p.y, c.x, c.y) < 50 * 50) : null;
      if (!crate) { p.openT = 0; p.openId = null; continue; }
      if (p.openId !== crate.id) { p.openId = crate.id; p.openT = 0; }
      p.openT += DT * (1 + 0.5 * pk(p, 'scavenger'));
      crate.prog = Math.max(crate.prog, p.openT / CRATE_OPEN_TIME);
      if (p.openT >= CRATE_OPEN_TIME) {
        this.crates = this.crates.filter((c) => c !== crate);
        p.openT = 0; p.openId = null;
        this.fx.push({ k: 'crate', x: crate.x, y: crate.y, id: p.id });
        this.noises.push({ x: crate.x, y: crate.y, r: 220 });
        this.fxMsg(`${p.name} found: ${this.rollLoot(p)}`);
      }
    }
    for (const c of this.crates) {
      if (![...this.players.values()].some((p) => p.openId === c.id)) c.prog = 0;
    }
  }

  rollLoot(p) {
    const options = [];
    for (const k of ['dmg', 'rate', 'mag']) if (p.up[k] < MAX_UPGRADE) options.push(k, k);
    if (p.armorTier < ARMOR_TIERS.length - 1) options.push('armorTier', 'armorTier');
    options.push('armorFill', 'weapon', 'flamer', 'dual', 'beam', 'battery');
    // Rare (~4%): a map of the whole level with every item and key on it. Once per player per level.
    if (p.mapLevel !== this.level && Math.random() < 0.5) options.push('map');
    const pick = options[Math.floor(Math.random() * options.length)];
    if (pick === 'dual') {
      const t = Math.random() < 0.55 ? 'dualp' : 'dualsmg';
      p.special = { type: t, ammo: weaponStats(p, t).ammo };
      p.weapon = t;
      return t === 'dualp' ? 'DUAL PISTOLS! Guns in both hands' : 'DUAL SMGs! Spray with both hands';
    }
    if (pick === 'battery') {
      p.battery = 100;
      return 'FRESH BATTERY! Flashlight fully charged';
    }
    if (pick === 'beam') {
      p.beamT = WIDE_BEAM_TIME;
      return `WIDE BEAM! Your flashlight lights up a lot more for ${WIDE_BEAM_TIME}s`;
    }
    if (pick === 'map') {
      p.mapLevel = this.level;
      this.fx.push({ k: 'reveal', id: p.id });
      return 'A MAP! Your minimap now shows the whole level, every item and every key';
    }
    if (pick === 'flamer') {
      p.special = { type: 'flamer', ammo: weaponStats(p, 'flamer').ammo };
      p.weapon = 'flamer';
      return 'FLAMETHROWER! Burn them all';
    }
    if (pick === 'armorTier') {
      p.armorTier++;
      p.armor = ARMOR_TIERS[p.armorTier];
      return `Armor tier ${p.armorTier} (${ARMOR_TIERS[p.armorTier]} armor)`;
    }
    if (pick === 'armorFill') {
      if (p.armorTier === 0) p.armorTier = 1;
      p.armor = ARMOR_TIERS[p.armorTier];
      return 'Armor plates (armor refilled)';
    }
    if (pick === 'weapon') {
      // The flamethrower only ever comes out of loot crates.
      const types = ['smg', 'shotgun', 'rifle', 'flamer', 'dualp', 'dualsmg'];
      const t = types[Math.floor(Math.random() * types.length)];
      p.special = { type: t, ammo: weaponStats(p, t).ammo };
      p.weapon = t;
      const label = { flamer: 'FLAMETHROWER', dualp: 'DUAL PISTOLS', dualsmg: 'DUAL SMGs' }[t] || t.toUpperCase();
      return `${label} with full ammo`;
    }
    p.up[pick]++;
    if (pick === 'mag' && p.special) p.special.ammo = weaponStats(p, p.special.type).ammo;
    return `${UPGRADE_NAMES[pick]} upgrade (level ${p.up[pick]})`;
  }

  hurt(p, dmg) {
    dmg *= 1 - 0.1 * pk(p, 'tough');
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
    this.updatePlayers();
    this.updateKeys();
    this.updatePickups();
    this.updateCrates();
    this.updateBullets();
    if (this.tickN % 8 === 0) this.computeFlow();
    this.updateZombies();
    this.updateBossShots();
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
      if (p.beamT > 0) p.beamT = Math.max(0, p.beamT - DT);
      if (p.light && p.battery > 0 && !p.downed && !p.escaped) p.battery = Math.max(0, p.battery - BATTERY_DRAIN * (1 - 0.35 * pk(p, 'battery')) * DT);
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
        p.bleed -= DT;
        if (p.bleed <= 0) {
          p.downed = false;
          p.dead = true;
          this.fxMsg(`${p.name} bled out`);
        }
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
      const spd = PLAYER_SPEED * (1 + 0.1 * pk(p, 'swift'));
      p.x += mx * spd * DT;
      p.y += my * spd * DT;
      for (const s of this.solids) pushOutRect(p, PLAYER_R, s);
      p.x = clamp(p.x, PLAYER_R, W - PLAYER_R);
      p.y = clamp(p.y, PLAYER_R, H - PLAYER_R);
      if (Number.isFinite(i.aim)) p.aim = i.aim;
      p.cd -= DT;
      if (i.shoot && p.cd <= 0) this.fire(p);
    }

    // Revives: a standing teammate holds E next to a downed player.
    for (const d of this.players.values()) {
      if (!d.downed) continue;
      const helper = this.standing().find(
        (p) => p.input.interact && dist2(p.x, p.y, d.x, d.y) < 60 * 60);
      if (helper) {
        d.rv += DT * (1 + 0.4 * pk(helper, 'medic'));
        if (d.rv >= REVIVE_TIME) {
          d.downed = false; d.hp = 40; d.rv = 0; d.bleed = 0; d.selfRv = 0;
          helper.revives++;
          this.fx.push({ k: 'revive', x: r1(d.x), y: r1(d.y) });
          this.fxMsg(`${helper.name} revived ${d.name}`);
        }
      } else d.rv = 0;
    }
  }

  fire(p) {
    let wname = p.weapon;
    if (wname !== 'pistol') {
      if (!p.special || p.special.ammo <= 0) {
        p.special = null;
        wname = p.weapon = 'pistol';
      } else p.special.ammo--;
    }
    const w = weaponStats(p, wname);
    p.cd = w.rate;
    // Dual wield alternates hands: bullets leave from the left or right gun.
    let side = 0;
    if (w.dual) { p.hand = p.hand === 1 ? -1 : 1; side = p.hand * 9; }
    const ox = -Math.sin(p.aim) * side, oy = Math.cos(p.aim) * side;
    for (let k = 0; k < w.pellets; k++) {
      const a = p.aim + (Math.random() * 2 - 1) * w.spread;
      const sp = w.speed * (w.pellets > 1 ? 0.85 + Math.random() * 0.3 : 1);
      this.bullets.push({
        x: p.x + Math.cos(p.aim) * 20 + ox, y: p.y + Math.sin(p.aim) * 20 + oy,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: w.life, dmg: w.dmg, pierce: w.pierce, owner: p.id, hit: new Set(), fire: !!w.fire, drag: w.drag || 1,
      });
    }
    this.fx.push({ k: 'shot', x: r1(p.x + ox), y: r1(p.y + oy), w: wname, a: +p.aim.toFixed(2) });
    p.noiseR = Math.max(p.noiseR, (NOISE[wname] || 500) * (1 - 0.3 * pk(p, 'quiet')));
    if (p.special && p.special.ammo <= 0 && p.weapon !== 'pistol') {
      p.special = null;
      p.weapon = 'pistol';
    }
  }

  updateKeys() {
    for (const key of this.keys) {
      if (key.entered || key.eaten) continue;
      if (key.carrier !== null) {
        const c = this.players.get(key.carrier);
        if (!c || c.downed || c.dead) {
          // Dropped where the carrier fell.
          if (c) { key.x = r1(c.x); key.y = r1(c.y); }
          key.carrier = null;
          if (c) c.keys = c.keys.filter((k) => k !== key.id);
          this.fx.push({ k: 'drop', x: key.x, y: key.y });
        } else {
          key.x = r1(c.x); key.y = r1(c.y);
        }
        continue;
      }
      const owner = this.players.get(key.owner);
      // Your own key only. If its owner is gone or dead, any teammate may take it.
      const ownerAvailable = owner && !owner.dead;
      for (const p of this.standing()) {
        if (ownerAvailable && p.id !== key.owner) continue;
        if (dist2(p.x, p.y, key.x, key.y) < 32 * 32) {
          key.carrier = p.id;
          p.keys.push(key.id);
          this.fx.push({ k: 'pick', x: key.x, y: key.y, kind: 'key', id: p.id });
          this.fxMsg(key.owner === null
            ? `${p.name} has THE KEY!`
            : p.id === key.owner
            ? `${p.name} found their passcode key`
            : `${p.name} picked up ${owner ? owner.name : 'a missing survivor'}'s key`);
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
      this.fxMsg(`Code accepted. ${left} passcode${left === 1 ? '' : 's'} still needed`);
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
      this.wave.index++;
      this.wave.toSpawn += this.swarmSize() + 6;
    }
  }

  updatePickups() {
    for (const p of this.standing()) {
      for (let i = this.pickups.length - 1; i >= 0; i--) {
        const k = this.pickups[i];
        const reach = 30 + 22 * pk(p, 'scavenger');
        if (dist2(p.x, p.y, k.x, k.y) > reach * reach) continue;
        let taken = false;
        if (k.kind === 'med') {
          if (p.hp < 100) { p.hp = Math.min(100, p.hp + 50); taken = true; }
        } else if (k.kind === 'ammo') {
          if (p.special) {
            const max = weaponStats(p, p.special.type).ammo;
            p.special.ammo = Math.min(max, p.special.ammo + Math.ceil(max / 2));
            taken = true;
          }
        } else if (k.kind === 'armor') {
          if (p.armorTier === 0) p.armorTier = 1;
          const max = ARMOR_TIERS[p.armorTier];
          if (p.armor < max) { p.armor = Math.min(max, p.armor + 50); taken = true; }
        } else if (k.kind === 'battery') {
          if (p.battery < 100) { p.battery = Math.min(100, p.battery + BATTERY_PICKUP); taken = true; }
        } else if (k.kind === 'beam') {
          p.beamT = WIDE_BEAM_TIME;
          taken = true;
        } else {
          p.special = { type: k.kind, ammo: weaponStats(p, k.kind).ammo };
          p.weapon = k.kind;
          taken = true;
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
    for (const b of this.bullets) {
      const px = b.x, py = b.y;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      b.life -= DT;
      if (b.drag !== 1) { b.vx *= b.drag; b.vy *= b.drag; }
      if (b.life <= 0 || b.x < 0 || b.y < 0 || b.x > W || b.y > H) { b.dead = true; continue; }
      const mx = (px + b.x) / 2, my = (py + b.y) / 2;
      if (this.solids.some((s) => pointInRect(b.x, b.y, s) || pointInRect(mx, my, s))) {
        b.dead = true;
        if (!b.fire) this.fx.push({ k: 'spark', x: r1(mx), y: r1(my) });
        continue;
      }
      for (const z of zs) {
        if (z.hp <= 0 || b.hit.has(z.id)) continue;
        if (!segCircle(px, py, b.x, b.y, z.x, z.y, z.r)) continue;
        b.hit.add(z.id);
        z.hp -= b.dmg;
        z.aggro = true;
        if (z.boss) z.aggroT = 6;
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
        this.fx.push({ k: 'hit', x: r1(z.x), y: r1(z.y), a: +Math.atan2(b.vy, b.vx).toFixed(2) });
        if (z.hp <= 0) this.killZombie(z, b.owner);
        if (--b.pierce <= 0) { b.dead = true; break; }
      }
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
    this.zombies = zs.filter((z) => z.hp > 0);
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
    if (z.boss) {
      this.fx.push({ k: 'boom', x: r1(z.x), y: r1(z.y) });
      this.noises.push({ x: z.x, y: z.y, r: 1100 });
      const dropped = this.keys.filter((k) => k.eaten === z.id);
      dropped.forEach((k, i) => {
        const a = (i / Math.max(1, dropped.length)) * Math.PI * 2 + Math.random();
        const pos = { x: z.x + Math.cos(a) * 45, y: z.y + Math.sin(a) * 45 };
        for (const s of this.solids) pushOutRect(pos, 14, s);
        k.eaten = null; k.x = r1(clamp(pos.x, 20, GATE_X - 20)); k.y = r1(clamp(pos.y, 20, H - 20));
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
    this.fx.push({ k: 'die', x: r1(z.x), y: r1(z.y), t: ZTYPE_INDEX[z.type] });
    const roll = Math.random();
    if (roll < (z.type === 'brute' ? 0.5 : 0.045)) {
      this.pickups.push({ id: this.kid++, kind: 'ammo', x: r1(z.x), y: r1(z.y) });
    } else if (roll < (z.type === 'brute' ? 0.7 : 0.065)) {
      this.pickups.push({ id: this.kid++, kind: 'med', x: r1(z.x), y: r1(z.y) });
    }
  }

  // Breadth-first distance field from every standing player, so zombies path around buildings.
  computeFlow() {
    const dist = this.flow || (this.flow = new Int32Array(GW * GH));
    dist.fill(-1);
    const q = this.flowQ || (this.flowQ = new Int32Array(GW * GH));
    let head = 0, tail = 0;
    for (const p of this.standing()) {
      const gx = clamp(Math.floor(p.x / CELL), 0, GW - 1);
      const gy = clamp(Math.floor(p.y / CELL), 0, GH - 1);
      const idx = gy * GW + gx;
      if (dist[idx] === -1) { dist[idx] = 0; q[tail++] = idx; }
    }
    const blocked = this.blocked;
    while (head < tail) {
      const idx = q[head++];
      const gx = idx % GW, gy = (idx / GW) | 0;
      const d = dist[idx] + 1;
      if (gx > 0) { const n = idx - 1; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gx < GW - 1) { const n = idx + 1; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gy > 0) { const n = idx - GW; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
      if (gy < GH - 1) { const n = idx + GW; if (dist[n] === -1 && !blocked[n]) { dist[n] = d; q[tail++] = n; } }
    }
  }

  flowDir(z, target) {
    const gx = clamp(Math.floor(z.x / CELL), 0, GW - 1);
    const gy = clamp(Math.floor(z.y / CELL), 0, GH - 1);
    const here = this.flow[gy * GW + gx];
    if (here !== -1 && here <= 3) return null; // close: go straight at the player
    let best = here === -1 ? Infinity : here;
    let bx = 0, by = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = gx + dx, ny = gy + dy;
        if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
        const n = ny * GW + nx;
        if (this.blocked[n]) continue;
        if (dx && dy && (this.blocked[gy * GW + nx] || this.blocked[ny * GW + gx])) continue;
        const v = this.flow[n];
        if (v !== -1 && v < best) { best = v; bx = dx; by = dy; }
      }
    }
    if (best === Infinity || (bx === 0 && by === 0)) return null;
    const tx = (gx + bx) * CELL + CELL / 2, ty = (gy + by) * CELL + CELL / 2;
    const l = Math.hypot(tx - z.x, ty - z.y) || 1;
    return { x: (tx - z.x) / l, y: (ty - z.y) / l };
  }

  updateZombies() {
    const standing = this.standing();
    const zs = this.zombies;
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
      if (z.boss) { this.updateBoss(z, standing); continue; }
      let target = null, best = Infinity;
      for (const p of standing) {
        const d = dist2(p.x, p.y, z.x, z.y);
        if (d < best) { best = d; target = p; }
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
            if (d2n > n.r * n.r) continue;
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
        const f = this.flowDir(z, target);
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
      z.x += dirX * speed * DT;
      z.y += dirY * speed * DT;
      if (dirX || dirY) z.a = Math.atan2(dirY, dirX);

      if (target && z.cd <= 0) {
        const reach = z.r + PLAYER_R + 6;
        if (best < reach * reach) {
          z.cd = 1;
          this.fx.push({ k: 'hurt', id: target.id, x: r1(target.x), y: r1(target.y) });
          this.hurt(target, z.dmg);
        }
      }
    }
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
      for (const s of this.solids) pushOutRect(z, z.r, s);
      z.x = clamp(z.x, z.r, W - z.r);
      z.y = clamp(z.y, z.r, H - z.r);
    }
  }

  downPlayer(p) {
    p.hp = 0;
    p.downed = true;
    p.bleed = BLEED_TIME * (1 + 0.5 * pk(p, 'grit'));
    p.rv = 0;
    this.fx.push({ k: 'down', id: p.id, x: r1(p.x), y: r1(p.y) });
    if (p.swUsed < pk(p, 'second')) {
      p.selfRv = 4;
      this.fxMsg(`${p.name} is down... Second Wind kicks in!`);
    } else this.fxMsg(`${p.name} is down! Hold E next to them to revive`);
  }

  // ----- perks -----
  offerPerks() {
    for (const p of this.players.values()) {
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
  swarmSize() {
    const n = this.players.size;
    // Grows with every swarm on this level (staying too long gets harder) and with the level.
    return Math.round((6 + 3 * n) * (1 + 0.4 * this.wave.index) * (1 + 0.2 * (this.level - 1)));
  }

  updateWaves() {
    const w = this.wave;
    if (w.state === 'calm') {
      w.timer -= DT;
      if (w.timer <= 0) {
        w.state = 'swarm';
        w.index++;
        w.toSpawn = this.swarmSize();
        w.spawnAcc = 0;
        this.fx.push({ k: 'horde' });
        this.fxMsg(`SWARM ${w.index} INCOMING!`);
      }
    } else if (w.state === 'swarm') {
      if (w.toSpawn > 0) {
        // Spawn the swarm over a few seconds from the edges.
        w.spawnAcc += DT * (4 + this.players.size + w.index);
        while (w.spawnAcc >= 1 && w.toSpawn > 0 && this.zombies.length < 220) {
          this.spawnZombie(false);
          w.toSpawn--;
          w.spawnAcc--;
        }
      } else if (!this.zombies.some((z) => z.swarm)) {
        w.state = 'calm';
        // Cooldown shrinks the longer you stay on this level.
        w.timer = Math.max(8, 22 - w.index * 3);
        this.fxMsg(`Swarm ${w.index} cleared. Next swarm in ${Math.ceil(w.timer)}s`);
      }
    }
    // Lingering too long: stragglers keep trickling in.
    if (this.levelTime > 150 && this.tickN % Math.max(20, 90 - Math.floor(this.levelTime / 10)) === 0) {
      this.spawnZombie(false, true);
    }
  }

  pickType() {
    const lv = this.level;
    const idx = this.wave ? this.wave.index : 0;
    const bruteP = Math.min(0.14, 0.02 * (lv - 1) + 0.015 * idx);
    const runnerP = Math.min(0.4, 0.06 * lv + 0.03 * idx);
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
      if (idle) {
        x = 300 + Math.random() * (GATE_X - 400);
        y = 100 + Math.random() * (H - 200);
      } else {
        // Swarms pour in from the map edges (never from the escape zone).
        const side = Math.floor(Math.random() * 3);
        if (side === 0) { x = 30; y = Math.random() * H; }
        else if (side === 1) { x = Math.random() * (GATE_X - 60); y = 30; }
        else { x = Math.random() * (GATE_X - 60); y = H - 30; }
      }
      const minD = idle ? 600 : 520;
      if (standing.some((p) => dist2(p.x, p.y, x, y) < minD * minD)) continue;
      if (this.solids.some((s) => rectCircleDist2(s, x, y) < (t.r + 4) ** 2)) continue;
      pos = { x, y };
    }
    if (!pos) return;
    const hpScale = 1 + 0.1 * (this.level - 1);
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
      p.escaped = ++this.placeCount;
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
        name: p.name, color: p.color, kills: p.kills, revives: p.revives, score: p.score, place: p.escaped || 0,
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
        name: p.name, color: p.color, kills: p.kills, revives: p.revives, score: p.score,
      })),
    });
  }

  fxMsg(text) {
    if (!this.fx) this.fx = [];
    this.fx.push({ k: 'msg', text });
  }

  snapshot() {
    const msg = {
      t: 's',
      st: this.state,
      lv: this.level,
      it: this.state === 'intermission' ? +this.interTimer.toFixed(1) : 0,
      host: this.hostId,
      gate: this.gateOpen,
      mode: this.mode,
      ct: this.mode === 'race' && this.placeCount > 0 ? +Math.max(0, this.closeTimer).toFixed(1) : 0,
      wave: { s: this.wave.state, t: +Math.max(0, this.wave.timer).toFixed(1), i: this.wave.index,
        left: this.zombies.filter((z) => z.swarm).length + this.wave.toSpawn },
      p: [...this.players.values()].map((p) => ({
        id: p.id, n: p.name, c: p.color, bot: p.bot ? 1 : 0,
        pk: p.perks ? Object.entries(p.perks) : [], pick: p.offer ? 1 : 0, sw: p.selfRv > 0 ? +p.selfRv.toFixed(1) : 0,
        x: r1(p.x), y: r1(p.y), a: +(p.aim || 0).toFixed(2),
        hp: Math.max(0, Math.ceil(p.hp)), dn: p.downed ? 1 : 0, dd: p.dead ? 1 : 0,
        w: p.weapon, am: p.special ? p.special.ammo : -1,
        rv: +p.rv.toFixed(2), bl: Math.ceil(p.bleed), k: p.kills, sc: p.score, es: p.escaped || 0, bt: p.beamT > 0 ? +p.beamT.toFixed(1) : 0,
        bat: Math.ceil(p.battery), lo: p.light && p.battery > 0 ? 1 : 0, lsw: p.light ? 1 : 0,
        sk: (this.time || 0) - p.lastKill <= STREAK_WINDOW && p.streak > 0 ? +Math.min(STREAK_MAX, 1 + p.streak * STREAK_STEP).toFixed(1) : 0,
        ar: Math.ceil(p.armor), arM: ARMOR_TIERS[p.armorTier], up: p.up,
        op: p.openId ? +(p.openT / CRATE_OPEN_TIME).toFixed(2) : 0,
      })),
      cr: this.crates.map((c) => [c.id, c.x, c.y, +c.prog.toFixed(2)]),
      keys: this.keys.map((k) => ({
        id: k.id, o: k.owner, c: k.color, x: k.x, y: k.y, cr: k.carrier, e: k.entered ? 1 : 0, eat: k.eaten ? 1 : 0,
      })),
      boss: (() => {
        const b = this.zombies.find((z) => z.boss);
        return b ? { id: b.id, n: b.name, v: b.variant, hp: +(b.hp / b.maxHp).toFixed(3), x: r1(b.x), y: r1(b.y),
          st: b.state, atk: b.atk || null, ta: +b.ta.toFixed(2), wt: +Math.max(0, b.stT).toFixed(2), en: b.enraged ? 1 : 0, ate: b.eaten.filter((id) => this.keys.find((k) => k.id === id && k.eaten === b.id)).length } : null;
      })(),
      z: this.zombies.map((z) => [z.id, ZTYPE_INDEX[z.type], r1(z.x), r1(z.y), +(z.hp / z.maxHp).toFixed(2), +z.a.toFixed(1), z.burn > 0 ? 1 : 0, !z.aggro && z.inv ? 1 : 0]),
      b: this.bullets.map((b) => [r1(b.x), r1(b.y), r1(b.vx), r1(b.vy), b.fire ? +(b.life).toFixed(2) : 0]),
      pk: this.pickups.map((k) => [k.id, k.kind, k.x, k.y]),
      bs: this.bossShots.map((s) => [r1(s.x), r1(s.y), r1(s.vx), r1(s.vy), s.kind]),
      hz: this.hazards.map((h) => [r1(h.x), r1(h.y), r1(h.r), h.kind, +(h.life / h.max).toFixed(2)]),
      fx: this.fx,
    };
    this.fx = [];
    // Each player only sees the passcode written on keys they carry.
    const base = JSON.stringify(msg);
    for (const p of this.players.values()) {
      const mine = this.keys.filter((k) => k.carrier === p.id && !k.entered).map((k) => ({ code: k.code, o: k.owner }));
      if (mine.length === 0) send(p.ws, base);
      else send(p.ws, base.slice(0, -1) + ',"myCodes":' + JSON.stringify(mine) + '}');
    }
  }
}
