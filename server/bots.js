// Bot players: fill empty slots when the host turns bots on in the lobby.
// A bot drives the same player object a human does, by setting its `input`
// (analog move, aim, shoot, interact) every tick, so it follows every game rule.
// Bots play fair: they explore to find keys and loot (no map knowledge) and only
// shoot zombies they can actually see.

export const BOT_NAMES = ['Ash', 'Rook', 'Vega', 'Moss', 'Juno', 'Flint', 'Echo', 'Sable', 'Nova', 'Dex'];

const SIGHT = 320;        // how far a bot notices keys, crates and pickups
const ENGAGE = 430;       // how far it will shoot at a zombie it can see
const EX = 200;           // exploration grid cell size (px)
const THINK = 0.3;        // seconds between decisions
const REPATH = 0.9;       // seconds between path rebuilds to the same goal

export function makeBotState() {
  return { think: 0, goal: null, goalKind: '', field: null, fieldKey: '', fieldT: 0,
    explored: null, mem: new Map(), lastX: 0, lastY: 0, stuckT: 0, jitT: 0, jitA: 0, aimJ: 0 };
}

// ---------- grid helpers ----------
function grid(room) {
  return { CELL: room.cell, GW: room.gw, GH: room.gh, blocked: room.blocked };
}

// Distances from the goal cell to every reachable cell (breadth-first).
export function buildField(room, tx, ty) {
  const { CELL, GW, GH, blocked } = grid(room);
  const dist = new Int32Array(GW * GH).fill(-1);
  const q = new Int32Array(GW * GH);
  let head = 0, tail = 0;
  const gx = Math.max(0, Math.min(GW - 1, Math.floor(tx / CELL)));
  const gy = Math.max(0, Math.min(GH - 1, Math.floor(ty / CELL)));
  dist[gy * GW + gx] = 0; q[tail++] = gy * GW + gx;
  while (head < tail) {
    const idx = q[head++];
    const x = idx % GW, y = (idx / GW) | 0, d = dist[idx] + 1;
    const up = room.links && room.links.get(idx);   // stairs
    if (up) for (const n of up) if (dist[n] === -1) { dist[n] = d; q[tail++] = n; }
    if (x > 0 && dist[idx - 1] === -1 && !blocked[idx - 1]) { dist[idx - 1] = d; q[tail++] = idx - 1; }
    if (x < GW - 1 && dist[idx + 1] === -1 && !blocked[idx + 1]) { dist[idx + 1] = d; q[tail++] = idx + 1; }
    if (y > 0 && dist[idx - GW] === -1 && !blocked[idx - GW]) { dist[idx - GW] = d; q[tail++] = idx - GW; }
    if (y < GH - 1 && dist[idx + GW] === -1 && !blocked[idx + GW]) { dist[idx + GW] = d; q[tail++] = idx + GW; }
  }
  return dist;
}

// Direction to walk to follow the field downhill toward its goal.
export function stepDir(room, field, p, goal) {
  const { CELL, GW, GH, blocked } = grid(room);
  const gx = Math.max(0, Math.min(GW - 1, Math.floor(p.x / CELL)));
  const gy = Math.max(0, Math.min(GH - 1, Math.floor(p.y / CELL)));
  const here = field[gy * GW + gx];
  if (here !== -1 && here <= 2 && Math.hypot(goal.x - p.x, goal.y - p.y) < 120) {
    const l = Math.hypot(goal.x - p.x, goal.y - p.y) || 1;
    return { x: (goal.x - p.x) / l, y: (goal.y - p.y) / l };
  }
  let best = here === -1 ? Infinity : here, bx = 0, by = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (!dx && !dy) continue;
    const nx = gx + dx, ny = gy + dy;
    if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) continue;
    const n = ny * GW + nx;
    if (blocked[n]) continue;
    if (dx && dy && (blocked[gy * GW + nx] || blocked[ny * GW + gx])) continue;
    const v = field[n];
    if (v !== -1 && v < best) { best = v; bx = dx; by = dy; }
  }
  if (best === Infinity) {
    const l = Math.hypot(goal.x - p.x, goal.y - p.y) || 1;
    return { x: (goal.x - p.x) / l, y: (goal.y - p.y) / l };
  }
  const tx = (gx + bx) * CELL + CELL / 2, ty = (gy + by) * CELL + CELL / 2;
  const l = Math.hypot(tx - p.x, ty - p.y) || 1;
  return { x: (tx - p.x) / l, y: (ty - p.y) / l };
}

// Is there a clear straight line between two points (no walls or obstacles)?
export function lineClear(room, x1, y1, x2, y2) {
  const { CELL, GW, GH, blocked } = grid(room);
  const d = Math.hypot(x2 - x1, y2 - y1), n = Math.ceil(d / 14);
  for (let i = 1; i < n; i++) {
    const x = x1 + ((x2 - x1) * i) / n, y = y1 + ((y2 - y1) * i) / n;
    const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
    if (gx < 0 || gy < 0 || gx >= GW || gy >= GH) return false;
    if (blocked[gy * GW + gx]) return false;
  }
  return true;
}

const d2 = (a, b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

// ---------- memory of what the bot has seen ----------
function look(room, p, b) {
  const ew = Math.ceil(room.w / EX), eh = Math.ceil(room.h / EX);
  if (!b.explored) b.explored = new Uint8Array(ew * eh);
  // mark nearby exploration cells as visited
  const r = 1;
  const cx = Math.floor(p.x / EX), cy = Math.floor(p.y / EX);
  for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
    if (x < 0 || y < 0 || x >= ew || y >= eh) continue;
    if (Math.hypot((x + 0.5) * EX - p.x, (y + 0.5) * EX - p.y) < EX * 1.2) b.explored[y * ew + x] = 1;
  }
  const sees = (o) => d2(p, o) < SIGHT * SIGHT && lineClear(room, p.x, p.y, o.x, o.y);
  for (const k of room.keys) {
    const id = 'k' + k.id;
    if (k.entered || k.eaten || k.hid || k.carrier !== null) { b.mem.delete(id); continue; }
    if (sees(k)) b.mem.set(id, { kind: 'key', ref: k, x: k.x, y: k.y });
  }
  for (const c of room.crates) if (sees(c)) b.mem.set('c' + c.id, { kind: 'crate', ref: c, x: c.x, y: c.y });
  for (const k of room.pickups) if (sees(k)) b.mem.set('p' + k.id, { kind: k.kind, ref: k, x: k.x, y: k.y });
  const sw = room.power;
  if (sw && sw.t <= 0 && !sw.fuse && !sw.batt && sees(sw)) b.mem.set('sw', { kind: 'switch', ref: sw, x: sw.x, y: sw.y });
  // forget things that are gone (taken, opened) or not where we remember them
  for (const [id, m] of b.mem) {
    const list = m.kind === 'key' ? room.keys : m.kind === 'crate' ? room.crates
      : m.kind === 'switch' ? (sw.t <= 0 && !sw.fuse && !sw.batt ? [sw] : []) : room.pickups;
    if (!list.includes(m.ref)) { b.mem.delete(id); continue; }
    if (m.kind === 'key' && (m.ref.x !== m.x || m.ref.y !== m.y) && d2(p, m) < 60 * 60) b.mem.delete(id);
  }
}

function exploreGoal(room, p, b) {
  const ew = Math.ceil(room.w / EX), eh = Math.ceil(room.h / EX);
  const maxX = room.gateX - 40;   // the area past the gate isn't worth exploring
  // Spread out: each bot leans toward its own direction and away from where others already are.
  const lean = (p.id * 2.4) % (Math.PI * 2), lx = Math.cos(lean), ly = Math.sin(lean);
  const others = [...room.players.values()].filter((o) => o !== p && !o.dead && !o.escaped);
  let best = null, bd = Infinity;
  for (let y = 0; y < eh; y++) for (let x = 0; x < ew; x++) {
    if (b.explored[y * ew + x]) continue;
    const gx = (x + 0.5) * EX, gy = (y + 0.5) * EX;
    if (gx > maxX) continue;
    const cell = Math.min(room.gh - 1, Math.floor(gy / room.cell)) * room.gw + Math.min(room.gw - 1, Math.floor(gx / room.cell));
    if (room.reach && room.reach[cell] === -1) continue;   // solid ground, or inside a wall
    let crowd = 0;
    for (const o of others) if ((o.x - gx) ** 2 + (o.y - gy) ** 2 < 700 * 700) crowd += 500;
    const d = Math.hypot(gx - p.x, gy - p.y) + crowd - ((gx - p.x) * lx + (gy - p.y) * ly) * 0.35 + (b.goal && b.goalKind === 'explore' && b.goal.x === gx && b.goal.y === gy ? -150 : 0);
    if (d < bd) { bd = d; best = { x: gx, y: gy }; }
  }
  if (!best) { b.explored.fill(0); return { x: p.x, y: p.y }; }   // seen it all: start over
  return best;
}

// ---------- decisions ----------
function myKey(room, p) {
  if (room.mode === 'race') return room.keys[0];
  return room.keys.find((k) => k.owner === p.id);
}

function chooseGoal(room, p, b, threat) {
  const players = [...room.players.values()];
  const mine = myKey(room, p);
  const carrying = room.keys.find((k) => k.carrier === p.id && !k.entered);

  // 1. Gate open: get out.
  if (room.gateOpen) {
    const ez = room.exitZone;
    return { kind: 'exit', x: ez.x + Math.min(120, ez.w / 2), y: Math.max(ez.y + 40, Math.min(ez.y + ez.h - 40, room.gate.y)) };
  }
  // 2. Revive a downed player nearby (anyone, rivals included in race mode).
  const downed = players.filter((d) => d.downed && d !== p)
    .sort((a, c) => d2(p, a) - d2(p, c))[0];
  if (downed && d2(p, downed) < 900 * 900) return { kind: 'revive', x: downed.x, y: downed.y, who: downed };
  // 3. Carrying a key: take it to the keypad.
  if (carrying) return { kind: 'keypad', x: room.keypad.x - 30, y: room.keypad.y };
  // 4. A boss ate our key: go get it back.
  if (mine && mine.eaten) {
    const boss = room.zombies.find((z) => z.id === mine.eaten);
    if (boss) {
      // fight it from range: hold position once we have a clear shot from a safe distance
      const bd = Math.hypot(boss.x - p.x, boss.y - p.y);
      if (bd < 340 && bd > 200 && lineClear(room, p.x, p.y, boss.x, boss.y)) return { kind: 'hold', x: p.x, y: p.y };
      if (bd <= 200) {
        const ax = (p.x - boss.x) / (bd || 1), ay = (p.y - boss.y) / (bd || 1);
        return { kind: 'boss', x: boss.x + ax * 280, y: boss.y + ay * 280 };
      }
      return { kind: 'boss', x: boss.x, y: boss.y };
    }
  }
  // 5. A key we're allowed to take, that we've seen.
  for (const m of b.mem.values()) {
    if (m.kind !== 'key') continue;
    const k = m.ref;
    const owner = room.players.get(k.owner);
    const allowed = k.owner === null || k.owner === p.id || !owner || owner.dead;
    if (allowed) return { kind: 'key', x: m.x, y: m.y };
  }
  // 6. Useful pickups and crates we've seen close by.
  let best = null, bd = Infinity;
  for (const m of b.mem.values()) {
    if (m.kind === 'key') continue;
    let want = 1;
    if (m.kind === 'med') want = p.hp < 70 ? 3 : 0;
    else if (m.kind === 'battery') want = p.battery < 60 ? 2 : 0;
    else if (m.kind === 'ammo') want = p.special ? 1 : 0;
    else if (m.kind === 'armor') want = p.armor < 50 ? 1.5 : 0;
    else if (m.kind === 'crate' || m.kind === 'switch') want = threat ? 0 : 1;
    else if (m.kind !== 'beam') want = p.special ? 0.6 : 1.5;   // weapons
    if (!want) continue;
    const d = Math.hypot(m.x - p.x, m.y - p.y) / want;
    if (d < bd && d < 700) { bd = d; best = m; }
  }
  if (best) return { kind: best.kind === 'crate' || best.kind === 'switch' ? 'crate' : 'pickup', x: best.x, y: best.y, ref: best.ref };
  // 7. Otherwise go off alone and explore somewhere nobody has been. Bots don't tag along.
  const e = exploreGoal(room, p, b);
  return { kind: 'explore', x: e.x, y: e.y };
}

function nearestThreat(room, p) {
  let best = null, bd = ENGAGE * ENGAGE;
  for (const z of room.zombies) {
    if (z.hp <= 0) continue;
    const dd = d2(p, z);
    const reach = z.boss ? ENGAGE + 120 : ENGAGE;
    if (dd > reach * reach) continue;
    // only zombies that are coming at us, or that we're close to
    const w = z.boss ? dd * 0.6 : dd;
    if (w < bd && lineClear(room, p.x, p.y, z.x, z.y)) { bd = w; best = z; }
  }
  return best;
}

export function updateBot(room, p) {
  const b = p.bot;
  const i = p.input;
  i.up = i.down = i.left = i.right = false;
  i.shoot = false; i.interact = false; i.mx = 0; i.my = 0;
  if (p.dead || p.downed || p.escaped) return;

  look(room, p, b);
  const threat = nearestThreat(room, p);
  b.think -= room.dt;
  if (b.think <= 0 || !b.goal) {
    b.think = THINK;
    b.goal = chooseGoal(room, p, b, threat);
    b.goalKind = b.goal.kind;
  }
  const g = b.goal;
  if (g.kind === 'revive' && g.who) { g.x = g.who.x; g.y = g.who.y; }

  // --- movement ---
  const dist = Math.hypot(g.x - p.x, g.y - p.y);
  const atGoal = (g.kind === 'revive' && dist < 40) || (g.kind === 'crate' && dist < 38)
    || (g.kind === 'keypad' && dist < 50) || g.kind === 'hold' || dist < 14;
  let mx = 0, my = 0;
  if (!atGoal) {
    const key = `${Math.floor(g.x / room.cell)},${Math.floor(g.y / room.cell)}`;
    b.fieldT -= room.dt;
    if (!b.field || b.fieldKey !== key || b.fieldT <= 0) {
      b.field = buildField(room, g.x, g.y); b.fieldKey = key; b.fieldT = REPATH;
    }
    const s = stepDir(room, b.field, p, g);
    mx = s.x; my = s.y;
  }
  // keep distance from close zombies (unless it's the boss we're chasing or a revive in progress)
  if (threat) {
    const td = Math.hypot(threat.x - p.x, threat.y - p.y);
    const tooClose = threat.boss ? 240 : 95;
    const busy = !threat.boss && ((g.kind === 'revive' && atGoal && td > 70) || (g.kind === 'keypad' && atGoal && td > 60));
    if (td < tooClose && !busy) {
      // back away (a boss gets full priority: never stand next to one)
      const ax = (p.x - threat.x) / td, ay = (p.y - threat.y) / td;
      const k = threat.boss ? 0.15 : 0.4;
      mx = ax + mx * k; my = ay + my * k;
    }
  }
  // unstick: if we've barely moved while trying to, wiggle sideways for a moment
  b.stuckT += room.dt;
  if (b.stuckT >= 1) {
    const moved = Math.hypot(p.x - b.lastX, p.y - b.lastY);
    if (moved < 12 && !atGoal) { b.jitT = 0.6; b.jitA = Math.random() * Math.PI * 2; b.fieldT = 0; }
    b.lastX = p.x; b.lastY = p.y; b.stuckT = 0;
  }
  if (b.jitT > 0) { b.jitT -= room.dt; mx = Math.cos(b.jitA); my = Math.sin(b.jitA); }
  const l = Math.hypot(mx, my);
  if (l > 0.01) { i.mx = mx / l; i.my = my / l; }
  i.sprint = room.gateOpen || g.kind === 'revive' || (!!threat && Math.hypot(threat.x - p.x, threat.y - p.y) < 130);

  // --- interacting ---
  if (atGoal && (g.kind === 'revive' || g.kind === 'crate')) i.interact = true;
  if (g.kind === 'keypad' && atGoal) {
    const k = room.keys.find((x) => x.carrier === p.id && !x.entered);
    if (k) room.tryCode(p, k.code);
    b.think = 0;
  }

  // --- aiming and shooting ---
  if (threat) {
    // lead the target a little and miss a bit, like a person would
    b.aimJ += (Math.random() - 0.5) * 0.08;
    b.aimJ *= 0.85;
    p.input.aim = Math.atan2(threat.y - p.y, threat.x - p.x) + b.aimJ;
    // use the special weapon if it fits the range
    if (p.special) {
      const td = Math.hypot(threat.x - p.x, threat.y - p.y);
      const short = p.special.type === 'flamer' || p.special.type === 'shotgun';
      p.weapon = short && td > 300 ? 'pistol' : p.special.type;
    }
    i.shoot = !(i.interact && Math.hypot(threat.x - p.x, threat.y - p.y) > 160);
  } else if (l > 0.01) {
    p.input.aim = Math.atan2(my, mx);   // look where we're walking (that's where the flashlight points)
  }
}
