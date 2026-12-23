// The Dead City: one giant level made of different places. Streets, a police station, a
// hospital, a school, a supermarket and a park share the street level; a basement runs
// underneath. Stairs join the two floors: stepping on a pad moves you to its partner.
const T = 28;            // wall thickness
const STREET_H = 4200;   // the street level is the top part of the map
export const CITY = { w: 9600, h: 6000, gateX: 9300, streetH: STREET_H, base: { x: 600, y: 4600, w: 8100, h: 1360 } };

export function buildCity(room, gateY) {
  const rng = room.rng;
  const rnd = (a, b) => a + rng() * (b - a);
  const pick = (a) => a[Math.floor(rng() * a.length)];
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const obs = [], areas = [], rooms = [], portals = [], loot = [], starts = [];
  const clear = [{ x: CITY.gateX - 120, y: gateY, r: 240 }, { x: room.keypad.x, y: room.keypad.y, r: 100 }];
  const B = CITY.base;

  const box = (x, y, w, h, kind, s) => {
    if (w < 6 || h < 6) return;
    const o = { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), kind };
    if (s) o.s = s;
    obs.push(o);
  };
  // Furniture: only placed where it leaves room to walk and keeps doorways open.
  const put = (x, y, w, h, kind, gap = 46) => {
    for (const o of obs) if (x < o.x + o.w + gap && x + w + gap > o.x && y < o.y + o.h + gap && y + h + gap > o.y) return false;
    for (const c of clear) {
      const dx = Math.max(x - c.x, 0, c.x - x - w), dy = Math.max(y - c.y, 0, c.y - y - h);
      if (dx * dx + dy * dy < c.r * c.r) return false;
    }
    box(x, y, w, h, kind);
    return true;
  };
  // Walls with doorways. Each gap is [centre, width]; the doorway stays clear of furniture.
  const hwall = (x0, x1, y, gaps, s) => {
    let x = x0;
    for (const [c, w] of [...gaps].sort((a, b) => a[0] - b[0])) {
      box(x, y, c - w / 2 - x, T, 'bwall', s); x = c + w / 2;
      clear.push({ x: c, y: y + T / 2, r: 100 });
    }
    box(x, y, x1 - x, T, 'bwall', s);
  };
  const vwall = (y0, y1, x, gaps, s) => {
    let y = y0;
    for (const [c, w] of [...gaps].sort((a, b) => a[0] - b[0])) {
      box(x, y, T, c - w / 2 - y, 'bwall', s); y = c + w / 2;
      clear.push({ x: x + T / 2, y: c, r: 100 });
    }
    box(x, y, T, y1 - y, 'bwall', s);
  };
  const scatter = (r, n, kind, a, b, gap) => {
    for (let t = 0, k = 0; t < n * 14 && k < n; t++) {
      let w = rnd(a[0], a[1]), h = rnd(b[0], b[1]);
      if (rng() < 0.5) [w, h] = [h, w];
      if (put(rnd(r.x + 10, r.x + r.w - w - 10), rnd(r.y + 10, r.y + r.h - h - 10), w, h, kind, gap)) k++;
    }
  };
  const grid = (r, w, h, sx, sy, kind, chance = 1, m = 60) => {
    for (let y = r.y + m; y + h < r.y + r.h - m; y += sy) for (let x = r.x + m; x + w < r.x + r.w - m; x += sx) if (rng() < chance) put(x, y, w, h, kind);
  };

  // One stair pad on each floor. (dx, dy) says which side you come out on.
  const stairs = (up, upDy, name) => {
    const down = { x: Math.max(B.x + 250, Math.min(B.x + B.w - 250, up.x)), y: B.y + T + 44 };
    portals.push({ x: up.x - 40, y: up.y - 36, w: 80, h: 72, tx: down.x, ty: down.y + 120, name: 'BASEMENT', dir: -1 });
    portals.push({ x: down.x - 40, y: down.y - 36, w: 80, h: 72, tx: up.x, ty: up.y + upDy, name, dir: 1 });
    clear.push({ x: up.x, y: up.y + upDy * 0.6, r: 130 }, { x: down.x, y: down.y + 70, r: 140 });
    return down;
  };
  const wells = [];

  const FURNISH = {
    WARD: (r) => { for (const y of [r.y + 50, r.y + r.h - 146]) for (let x = r.x + 55; x + 46 < r.x + r.w - 50; x += 104) put(x, y, 46, 96, 'bed'); scatter(r, 2, 'cabinet', [30, 46], [30, 46]); },
    SURGERY: (r) => { put(r.x + r.w / 2 - 25, r.y + r.h / 2 - 50, 50, 100, 'bed'); scatter(r, 5, 'cabinet', [30, 50], [30, 50]); },
    RECEPTION: (r) => { put(r.x + r.w / 2 - 110, r.y + r.h / 2 - 20, 220, 40, 'counter'); scatter(r, 5, 'bench', [80, 110], [24, 30]); },
    PHARMACY: (r) => { grid(r, 40, 190, 130, 250, 'shelf'); loot.push(['med', r], ['med', r]); },
    CELLS: (r, doorDown) => {
      // a row of lock-ups along the back wall, their doors standing open
      const n = Math.max(2, Math.floor(r.w / 190)), cw = r.w / n, d = 210;
      const y0 = doorDown ? r.y : r.y + r.h - d, fy = doorDown ? r.y + d : r.y + r.h - d - T;
      for (let i = 1; i < n; i++) box(r.x + i * cw - T / 2, y0, T, d, 'bwall', 'bars');
      for (let i = 0; i < n; i++) {
        const a = r.x + i * cw, c = a + cw / 2;
        box(a, fy, cw / 2 - 58, T, 'bwall', 'bars'); box(c + 58, fy, cw / 2 - 58, T, 'bwall', 'bars');
        clear.push({ x: c, y: fy + T / 2, r: 80 });
      }
    },
    ARMORY: (r) => { grid(r, 40, 150, 140, 210, 'locker'); loot.push(['dome', r], ['frag', r], ['gun', r], ['gun', r], ['ammo', r], ['armor', r]); },
    OFFICE: (r) => { grid(r, 90, 46, 190, 150, 'desk', 0.85, 70); scatter(r, 2, 'cabinet', [30, 46], [30, 46]); },
    BRIEFING: (r) => { put(r.x + r.w / 2 - 90, r.y + r.h / 2 - 40, 180, 80, 'table'); scatter(r, 4, 'bench', [80, 110], [24, 30]); },
    CLASSROOM: (r) => { grid(r, 54, 38, 112, 104, 'desk', 0.92, 70); },
    CAFETERIA: (r) => { grid(r, 170, 50, 240, 130, 'table', 0.95, 60); },
    LIBRARY: (r) => { grid(r, 200, 40, 270, 110, 'shelf', 0.95, 55); },
    'LOCKER ROOM': (r) => { grid(r, 150, 34, 230, 150, 'locker', 0.9, 60); scatter(r, 3, 'bench', [80, 110], [24, 30]); },
  };
  const KINDS = {
    hospital: { name: 'HOSPITAL', rooms: ['WARD', 'WARD', 'SURGERY', 'RECEPTION', 'PHARMACY', 'WARD'], hall: ['bed', [44, 50], [90, 100]] },
    police: { name: 'POLICE STATION', rooms: ['CELLS', 'ARMORY', 'OFFICE', 'BRIEFING', 'CELLS', 'OFFICE'], hall: ['bench', [80, 110], [24, 30]] },
    school: { name: 'SCHOOL', rooms: ['CLASSROOM', 'CAFETERIA', 'LIBRARY', 'LOCKER ROOM', 'CLASSROOM', 'CLASSROOM'], hall: ['locker', [90, 140], [30, 34]] },
  };

  // Two rows of rooms either side of a long hallway that is open at both ends.
  const building = (type, A) => {
    const K = KINDS[type], cy = A.y + A.h / 2, hall = 120;
    areas.push({ ...A, k: type, name: K.name });
    clear.push({ x: A.x + A.w / 2, y: cy, r: 110 });
    starts.push({ x: A.x + A.w / 2, y: cy });
    const n = 5, stairRow = rng() < 0.5 ? 0 : 1, stairCol = Math.floor(rng() * n);
    // make sure every signature room appears, then fill up with repeats
    const types = shuffle([...K.rooms, ...K.rooms.slice(0, 3)]);
    vwall(A.y, A.y + A.h, A.x, [[cy, 190]], type);
    vwall(A.y, A.y + A.h, A.x + A.w - T, [[cy, 190]], type);
    for (const row of [0, 1]) {
      const y0 = row ? cy + hall + T : A.y + T, y1 = row ? A.y + A.h - T : cy - hall - T;
      const xs = [A.x + T];
      for (let i = 1; i < n; i++) xs.push(A.x + (A.w * i) / n + rnd(-45, 45));
      xs.push(A.x + A.w - T);
      const isStair = (i) => row === stairRow && i === stairCol;
      const mid = (i) => (xs[i] + xs[i + 1]) / 2;
      const hallGaps = [], outGaps = [];
      for (let i = 0; i < n; i++) hallGaps.push([mid(i), 130]);
      const outs = shuffle([0, 1, 2, 3, 4].filter((i) => !isStair(i))).slice(0, 2);
      for (const i of outs) outGaps.push([mid(i), 160]);
      hwall(A.x + T, A.x + A.w - T, row ? cy + hall : cy - hall - T, hallGaps, type);
      hwall(A.x + T, A.x + A.w - T, row ? A.y + A.h - T : A.y, outGaps, type);
      for (let i = 1; i < n; i++) {
        const door = !isStair(i) && !isStair(i - 1) && rng() < 0.55;
        vwall(y0, y1, xs[i] - T / 2, door ? [[(y0 + y1) / 2, 130]] : [], type);
      }
      for (let i = 0; i < n; i++) {
        const r = { x: xs[i] + (i ? T / 2 : 0), y: y0, w: 0, h: y1 - y0 };
        r.w = xs[i + 1] - (i < n - 1 ? T / 2 : 0) - r.x;
        if (isStair(i)) {
          const back = row ? r.y + r.h - 44 : r.y + 44;
          wells.push(stairs({ x: Math.round(mid(i)), y: Math.round(back) }, row ? -120 : 120, K.name));
          rooms.push({ ...r, name: 'STAIRS' });
          continue;
        }
        const t = types.pop() || K.rooms[0];
        rooms.push({ ...r, name: t });
        FURNISH[t](r, row === 0);
      }
    }
    scatter({ x: A.x + 60, y: cy - hall, w: A.w - 120, h: hall * 2 }, 5, ...K.hall, 60);
  };

  const market = (A) => {
    areas.push({ ...A, k: 'market', name: 'SUPERMARKET' });
    starts.push({ x: A.x + A.w / 2, y: A.y + A.h / 2 });
    clear.push({ x: A.x + A.w / 2, y: A.y + A.h / 2, r: 130 });
    const gx = [0.2, 0.5, 0.8].map((f) => [A.x + A.w * f, 190]);
    hwall(A.x, A.x + A.w, A.y, gx, 'market'); hwall(A.x, A.x + A.w, A.y + A.h - T, gx, 'market');
    vwall(A.y + T, A.y + A.h - T, A.x, [[A.y + A.h / 2, 190]], 'market');
    vwall(A.y + T, A.y + A.h - T, A.x + A.w - T, [[A.y + A.h / 2, 190]], 'market');
    rooms.push({ x: A.x + T, y: A.y + T, w: A.w - T * 2, h: A.h - T * 2, name: 'SUPERMARKET' });
    for (let x = A.x + 160; x < A.x + A.w - 200; x += 170) put(x, A.y + A.h - 250, 44, 110, 'counter');
    grid({ x: A.x + 40, y: A.y + 60, w: A.w - 80, h: A.h - 360 }, 250, 44, 360, 135, 'shelf', 0.93, 60);
    loot.push(['med', A], ['battery', A], ['ammo', A]);
  };
  const park = (A) => {
    areas.push({ ...A, k: 'park', name: 'PARK' });
    starts.push({ x: A.x + A.w / 2, y: A.y + A.h / 2 });
    clear.push({ x: A.x + A.w / 2, y: A.y + A.h / 2, r: 130 });
    scatter(A, 46, 'tree', [50, 100], [50, 100], 60);
    scatter(A, 12, 'rock', [40, 100], [40, 90], 60);
    scatter(A, 6, 'log', [140, 220], [26, 34], 70);
    scatter(A, 6, 'bench', [80, 110], [24, 30], 60);
  };

  // --- street level: a 3 x 2 grid of blocks with roads between them, shuffled every time ---
  const cells = shuffle([[520, 380], [3480, 380], [6440, 380], [520, 2340], [3480, 2340], [6440, 2340]])
    .map(([x, y]) => ({ x, y, w: x > 6000 ? 2260 : 2460, h: 1500 }));
  building('hospital', cells[0]); building('police', cells[1]); building('school', cells[2]);
  market(cells[3]); park(cells[4]);
  areas.push({ ...cells[5], k: 'lot', name: 'PARKING LOT' });
  starts.push({ x: cells[5].x + cells[5].w / 2, y: cells[5].y + 750 });
  clear.push({ x: cells[5].x + cells[5].w / 2, y: cells[5].y + 750, r: 150 });

  // subway-style stairwell in the middle of a crossroads
  const sx = pick([3230, 6190]), sy = 2060;
  box(sx - 74, sy - 60, T, 130, 'bwall', 'street'); box(sx + 46, sy - 60, T, 130, 'bwall', 'street');
  box(sx - 74, sy - 60 - T, 148, T, 'bwall', 'street');
  wells.push(stairs({ x: sx, y: sy }, 130, 'STREET'));
  starts.push({ x: 240, y: 2110 }, { x: sx === 3230 ? 6190 : 3230, y: 2110 });
  clear.push({ x: 240, y: 2110, r: 170 }, { x: starts.at(-1).x, y: 2110, r: 150 });

  // cars and crates, only out in the open
  const lot = areas.at(-1);
  for (let y = lot.y + 120; y < lot.y + lot.h - 200; y += 260) for (let x = lot.x + 90; x < lot.x + lot.w - 120; x += 150) if (rng() < 0.55) put(x, y, 66, 120, 'car', 50);
  const inside = (x, y, w, h) => areas.some((a) => x < a.x + a.w + 60 && x + w > a.x - 60 && y < a.y + a.h + 60 && y + h > a.y - 60);
  for (let t = 0, k = 0; t < 2500 && k < 95; t++) {
    const car = rng() < 0.45, up = rng() < 0.5;
    const w = car ? (up ? 66 : 120) : rnd(40, 80), h = car ? (up ? 120 : 66) : rnd(40, 80);
    const x = rnd(50, CITY.gateX - 160), y = rnd(50, STREET_H - 170);
    if (!inside(x, y, w, h) && put(x, y, w, h, car ? 'car' : 'crate', 75)) k++;
  }

  // --- basement: linked concrete halls with boilers, pillars and storage ---
  areas.push({ ...B, k: 'basement', name: 'BASEMENT' });
  hwall(B.x, B.x + B.w, B.y, [], 'basement'); hwall(B.x, B.x + B.w, B.y + B.h - T, [], 'basement');
  vwall(B.y, B.y + B.h, B.x, [], 'basement'); vwall(B.y, B.y + B.h, B.x + B.w - T, [], 'basement');
  for (const x of [2500, 6700]) { starts.push({ x, y: B.y + B.h / 2 }); clear.push({ x, y: B.y + B.h / 2, r: 150 }); }
  const splits = [];
  for (let i = 1; i < 9; i++) {
    let x = B.x + (B.w * i) / 9 + rnd(-60, 60);
    for (const w of wells) if (Math.abs(w.x - x) < 170) x = w.x + (x < w.x ? -170 : 170);
    for (const s of [2500, 6700]) if (Math.abs(s - x) < 190) x = s + (x < s ? -190 : 190);
    if (splits.some((s) => Math.abs(s - x) < 260)) continue;
    splits.push(x);
    vwall(B.y + T, B.y + B.h - T, x, [[B.y + rnd(230, 480), 170], [B.y + rnd(800, 1130), 170]], 'basement');
  }
  const br = { x: B.x + T, y: B.y + T, w: B.w - T * 2, h: B.h - T * 2 };
  scatter(br, 34, 'pillar', [44, 45], [44, 45], 70);
  scatter(br, 16, 'boiler', [90, 120], [90, 120], 70);
  scatter(br, 46, 'crate', [40, 80], [40, 80], 60);
  scatter(br, 20, 'shelf', [150, 220], [38, 44], 60);

  // solid ground between the floors: nothing can be placed or walk there
  box(0, STREET_H - T, CITY.gateX, T, 'bwall', 'street');
  box(0, STREET_H, CITY.w, B.y - STREET_H, 'void');
  box(0, B.y, B.x, CITY.h - B.y, 'void'); box(B.x + B.w, B.y, CITY.w - B.x - B.w, CITY.h - B.y, 'void');
  box(B.x, B.y + B.h, B.w, CITY.h - B.y - B.h, 'void');

  for (const l of [areas, rooms]) for (const r of l) for (const k of ['x', 'y', 'w', 'h']) r[k] = Math.round(r[k]);
  return { obstacles: obs, areas, rooms, portals, loot, starts: shuffle(starts),
    floors: [{ x: 0, y: 0, w: CITY.w, h: STREET_H }, { ...B }] };
}
