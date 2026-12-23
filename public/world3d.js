// Fake-3D for the top-down view: a camera looking straight down, slightly from the south.
// Anything with height is pushed away from the vanishing point, so walls show their sides.
// This only changes how things look. Hit boxes, movement and aiming stay flat, on the server.

const CAM_H = 850;          // camera height above the floor, in world pixels
const TILT = 85;            // how far below screen centre the vanishing point sits
const MAX_LIFT = 15;        // characters lean at most this far, so they stay close to their hit box

// Deterministic 0..1 value for an obstacle, so its look never changes between frames.
const hash = (o, n = 0) => {
  const s = Math.sin(o.x * 12.9898 + o.y * 78.233 + n * 37.719) * 43758.5453;
  return s - Math.floor(s);
};

// Inside walls of the Dead City: side, top and stripe colours for each place.
const WALLS = {
  hospital: ['#b4c1ba', '#d5dfd9', '#5f9488'], police: ['#7787a0', '#9fb0c6', '#234a86'], school: ['#a8804f', '#caa674', '#7b2d26'],
  market: ['#bdb8a4', '#dcd7c4', '#2e7d4f'], basement: ['#5f6266', '#7b7e84', '#46484c'], street: ['#5a5f69', '#7a808b', '#3c4047'],
};
const GOODS = ['#b5493c', '#c9a23a', '#4a7fa5', '#5f9150', '#8a5a9a', '#c87a3a'];

export function obstacleHeight(o) {
  switch (o.kind) {
    case 'building': return 80 + hash(o) * 40;
    case 'ward': return 52;
    case 'train': return 62;
    case 'pillar': return 105;
    case 'tree': return 44 + hash(o) * 14;   // low enough that the leaves stay over the trunk
    case 'rock': return 18 + Math.min(o.w, o.h) * 0.28;
    case 'log': return Math.min(o.w, o.h) * 0.8;
    case 'cabinet': return 46;
    case 'bed': return 20;
    case 'bench': return 14;
    case 'turnstile': return 30;
    case 'car': return 36;
    case 'bwall': return 56;
    case 'counter': return 26;
    case 'shelf': return 48;
    case 'table': case 'desk': return 20;
    case 'locker': return 50;
    case 'boiler': return 58;
    case 'void': return 0;
    default: return Math.min(o.w, o.h) * 0.62;   // crate
  }
}

export function createWorld3D(ctx) {
  let vx = 0, vy = 0, base = 1;
  let flat3 = false;   // graphics setting: draw everything flat
  let plain = false;   // plain: nothing lights this, so leave out windows, bricks and so on
  let view = { x0: 0, y0: 0, x1: 0, y1: 0 };

  function begin(camX, camY, vw, vh, dpr) {
    vx = camX + vw / 2; vy = camY + vh / 2 + TILT; base = dpr;
    view = { x0: camX - 20, y0: camY - 20, x1: camX + vw + 20, y1: camY + vh + 20 };
  }

  const scaleAt = (z) => (flat3 ? 1 : CAM_H / (CAM_H - z));
  const px = (x, z) => vx + (x - vx) * scaleAt(z);
  const py = (y, z) => vy + (y - vy) * scaleAt(z);

  // Draw flat artwork as if it lay at height z.
  function atHeight(z, fn) {
    const s = scaleAt(z);
    ctx.save();
    ctx.translate(vx, vy); ctx.scale(s, s); ctx.translate(-vx, -vy);
    fn();
    ctx.restore();
  }

  // Trace a patch of an upright wall running a -> b. u runs along the wall, z up it.
  function trace(ax, ay, bx, by, u0, u1, z0, z1) {
    const x0 = ax + (bx - ax) * u0, y0 = ay + (by - ay) * u0;
    const x1 = ax + (bx - ax) * u1, y1 = ay + (by - ay) * u1;
    const s0 = scaleAt(z0), s1 = scaleAt(z1);
    ctx.moveTo(vx + (x0 - vx) * s0, vy + (y0 - vy) * s0); ctx.lineTo(vx + (x1 - vx) * s0, vy + (y1 - vy) * s0);
    ctx.lineTo(vx + (x1 - vx) * s1, vy + (y1 - vy) * s1); ctx.lineTo(vx + (x0 - vx) * s1, vy + (y0 - vy) * s1);
    ctx.closePath();
  }
  function patch(ax, ay, bx, by, u0, u1, z0, z1, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath(); trace(ax, ay, bx, by, u0, u1, z0, z1); ctx.fill();
  }

  // The upright sides of a box that face the camera. detail(p, len) paints extras,
  // where p(u0, u1, z0, z1, color) is a patch on that side.
  function sides(x, y, w, h, z0, z1, color, detail) {
    if (flat3) return;
    const list = [];
    if (vy < y) list.push([x, y, x + w, y, 0.42, w]);                  // north
    if (vy > y + h) list.push([x, y + h, x + w, y + h, 0.12, w]);      // south
    if (vx < x) list.push([x, y, x, y + h, 0.2, h]);                   // west
    if (vx > x + w) list.push([x + w, y, x + w, y + h, 0.32, h]);      // east
    for (const [ax, ay, bx, by, dark, len] of list) {
      patch(ax, ay, bx, by, 0, 1, z0, z1, color);
      if (detail && !plain) {
        // gather patches by colour so each colour is a single fill (windows add up fast)
        const byColor = new Map();
        detail((u0, u1, a, b, c) => {
          const l = byColor.get(c);
          if (l) l.push(u0, u1, a, b); else byColor.set(c, [u0, u1, a, b]);
        }, len);
        for (const [c, l] of byColor) {
          ctx.fillStyle = c; ctx.beginPath();
          for (let i = 0; i < l.length; i += 4) trace(ax, ay, bx, by, l[i], l[i + 1], l[i + 2], l[i + 3]);
          ctx.fill();
        }
      }
      // side lighting, then a soft dark band where the wall meets the floor
      patch(ax, ay, bx, by, 0, 1, z0, z1, `rgba(0,0,0,${dark})`);
      patch(ax, ay, bx, by, 0, 1, z0, z0 + (z1 - z0) * 0.25, 'rgba(0,0,0,0.24)');
    }
  }

  function top(x, y, w, h, z, color) {
    const s = scaleAt(z);
    ctx.fillStyle = color;
    ctx.fillRect(px(x, z), py(y, z), w * s, h * s);
  }

  // A lit rim along the top edges makes the height read clearly.
  function rim(x, y, w, h, z, color = 'rgba(255,255,255,0.16)') {
    const s = scaleAt(z);
    ctx.strokeStyle = color; ctx.lineWidth = 1.5;
    ctx.strokeRect(px(x, z) + 0.75, py(y, z) + 0.75, w * s - 1.5, h * s - 1.5);
  }

  function box(x, y, w, h, z0, z1, side, topColor, detail) {
    sides(x, y, w, h, z0, z1, side, detail);
    top(x, y, w, h, z1, topColor);
  }

  function disc(x, y, r, z, color) {
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(px(x, z), py(y, z), r * scaleAt(z), 0, 6.28); ctx.fill();
  }

  const DRAW = {
    void() {},
    bwall(o, H) {
      if (o.s === 'bars') {
        const across = o.w >= o.h, len = across ? o.w : o.h, n = Math.max(2, Math.round(len / 13));
        for (let i = 0; i < n; i++) {
          const u = 3 + (i * (len - 6)) / (n - 1);
          if (across) box(o.x + u - 2, o.y + o.h / 2 - 2, 4, 4, 0, H, '#8d969e', '#c4ccd3');
          else box(o.x + o.w / 2 - 2, o.y + u - 2, 4, 4, 0, H, '#8d969e', '#c4ccd3');
        }
        if (across) top(o.x, o.y + o.h / 2 - 4, o.w, 8, H, '#aab3bb'); else top(o.x + o.w / 2 - 4, o.y, 8, o.h, H, '#aab3bb');
        return;
      }
      const [side, lid, stripe] = WALLS[o.s] || WALLS.street;
      box(o.x, o.y, o.w, o.h, 0, H, side, lid, (p) => { p(0, 1, H * 0.36, H * 0.46, stripe); p(0, 1, 0, 5, stripe); });
      rim(o.x, o.y, o.w, o.h, H);
    },
    counter(o, H) {
      box(o.x, o.y, o.w, o.h, 0, H, '#7a6a55', '#b9b2a2', (p) => p(0, 1, H - 5, H, '#d8d2c2'));
      top(o.x + o.w * 0.3, o.y + o.h * 0.3, Math.min(20, o.w * 0.4), Math.min(16, o.h * 0.4), H + 6, '#22272c');   // till
      rim(o.x, o.y, o.w, o.h, H);
    },
    shelf(o, H) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#4e545b', (p, len) => {
        const n = Math.max(2, Math.floor(len / 26));
        for (let f = 0; f < 3; f++) for (let i = 0; i < n; i++) {
          const v = hash(o, f * 17 + i + len);
          if (v > 0.22) p((i + 0.12) / n, (i + 0.88) / n, 4 + f * 15, 6 + f * 15 + v * 9, GOODS[Math.floor(v * 97) % 6]);
        }
      });
      top(o.x, o.y, o.w, o.h, H, '#6b737b');
      const wide = o.w >= o.h, len = wide ? o.w : o.h, n = Math.floor(len / 24);
      if (!plain) for (let i = 0; i < n; i++) {
        const v = hash(o, i + 50); if (v < 0.35) continue;
        const u = 5 + (i * (len - 10)) / n;
        if (wide) top(o.x + u, o.y + 6, 16, o.h - 12, H, GOODS[Math.floor(v * 97) % 6]); else top(o.x + 6, o.y + u, o.w - 12, 16, H, GOODS[Math.floor(v * 97) % 6]);
      }
      rim(o.x, o.y, o.w, o.h, H);
    },
    table(o, H) {
      for (const [x, y] of [[3, 3], [o.w - 9, 3], [3, o.h - 9], [o.w - 9, o.h - 9]]) box(o.x + x, o.y + y, 6, 6, 0, H - 4, '#4a4f55', '#4a4f55');
      box(o.x, o.y, o.w, o.h, H - 4, H, '#8a6f4e', '#a88a63');
      if (!plain) for (let i = 0; i < 3; i++) if (hash(o, i) > 0.4) top(o.x + o.w * (0.15 + i * 0.3), o.y + o.h * (0.25 + hash(o, i + 5) * 0.3), 16, 12, H + 1, ['#c9ced1', '#7d8a55', '#a34a3c'][i]);
      rim(o.x, o.y, o.w, o.h, H);
    },
    desk(o, H) {
      for (const [x, y] of [[2, 2], [o.w - 7, 2], [2, o.h - 7], [o.w - 7, o.h - 7]]) box(o.x + x, o.y + y, 5, 5, 0, H - 4, '#4a4f55', '#4a4f55');
      box(o.x, o.y, o.w, o.h, H - 4, H, '#8f6f45', '#b8935e');
      if (!plain) {
        if (o.w > 80) { box(o.x + o.w * 0.35, o.y + 6, 28, 8, H, H + 18, '#22272c', '#3a4148'); top(o.x + o.w * 0.34, o.y + 24, 32, 11, H + 1, '#3a4148'); }   // office: a computer
        else if (hash(o) > 0.35) top(o.x + 10 + hash(o, 2) * 16, o.y + 10, 17, 13, H + 1, hash(o, 3) > 0.5 ? '#dfe4e0' : '#8a3f3a');   // school: a book or some paper
      }
      rim(o.x, o.y, o.w, o.h, H);
    },
    locker(o, H) {
      const c = hash(o) > 0.5 ? ['#3f6488', '#587fa5'] : ['#8a4038', '#a85a50'];
      box(o.x, o.y, o.w, o.h, 0, H, c[0], c[1], (p, len) => {
        const n = Math.max(1, Math.round(len / 20));
        for (let i = 0; i < n; i++) { p(i / n, i / n + 0.012, 0, H, '#1d2730'); p((i + 0.3) / n, (i + 0.7) / n, H - 14, H - 11, '#1d2730'); p((i + 0.76) / n, (i + 0.86) / n, H * 0.42, H * 0.54, '#cfd8dc'); }
      });
      rim(o.x, o.y, o.w, o.h, H);
    },
    boiler(o, H) {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, rr = Math.min(o.w, o.h) / 2;
      for (let z = 0; z <= H; z += 6) disc(cx, cy, rr, z, z % 24 === 0 ? '#5e3a26' : '#8a5233');
      disc(cx, cy, rr, H, '#a86a45'); disc(cx, cy, rr * 0.7, H, '#8a5233'); disc(cx, cy, rr * 0.22, H + 8, '#4a4f55');
    },
    building(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#5a5f69', (p, len) => {
        const n = Math.max(2, Math.floor(len / 42));
        const floors = H > 100 ? 3 : 2;
        const fh = (H - 10) / floors;
        for (let f = 0; f < floors; f++) for (let i = 0; i < n; i++) {
          const r = hash(o, i * 7 + f * 31 + len);
          const c = r < 0.12 ? '#e8b95a' : r < 0.3 ? '#4a3a2c' : '#1c2530';   // lit, boarded up, dark
          p((i + 0.24) / n, (i + 0.76) / n, 8 + f * fh + fh * 0.2, 8 + f * fh + fh * 0.72, c);
        }
        p(0, 1, H - 6, H, '#7a808b');
      });
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H);
      box(o.x + o.w * 0.2, o.y + o.h * 0.25, 22, 22, H, H + 14, '#59606b', '#717986');
      box(o.x + o.w * 0.65, o.y + o.h * 0.6, 30, 16, H, H + 10, '#59606b', '#717986');
    },
    ward(o, H) {
      // open-topped room: you look down over the walls at the beds inside
      const T = 9;
      ctx.fillStyle = '#56635c'; ctx.fillRect(o.x, o.y, o.w, o.h);
      ctx.fillStyle = 'rgba(120,20,20,0.35)';
      ctx.beginPath(); ctx.ellipse(o.x + o.w * 0.6, o.y + o.h * 0.75, 22, 12, 0.4, 0, 6.28); ctx.fill();
      const wall = (x, y, w, h) => ({ d: near({ x, y, w, h }), fn: () => {
        box(x, y, w, h, 0, H, '#aab6af', '#d3dcd7', (p) => p(0, 1, H * 0.42, H * 0.52, '#5f9488'));
      } });
      const parts = [
        wall(o.x, o.y, o.w, T), wall(o.x, o.y + o.h - T, o.w, T),
        wall(o.x, o.y + T, T, o.h - T * 2), wall(o.x + o.w - T, o.y + T, T, o.h - T * 2),
      ];
      const beds = Math.max(1, Math.floor((o.w - 30) / 60));
      for (let i = 0; i < beds; i++) {
        const bx = o.x + 20 + i * ((o.w - 40) / beds);
        parts.push({ d: near({ x: bx, y: o.y + 18, w: 34, h: 58 }), fn: () => {
          box(bx, o.y + 18, 34, 58, 5, 16, '#8a939a', '#d9e0dc');
          top(bx + 4, o.y + 22, 26, 12, 19, '#9fb9c9');
        } });
      }
      parts.sort((a, b) => b.d - a.d);
      for (const q of parts) q.fn();
    },
    train(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 6, H, '#a3abb5', (p, len) => {
        const n = Math.max(1, Math.round(len / 46));
        for (let i = 0; i < n; i++) {
          if (len > 120 && i % 4 === 2) { p((i + 0.2) / n, (i + 0.8) / n, 8, 50, '#5d656e'); p((i + 0.48) / n, (i + 0.52) / n, 8, 50, '#22272c'); }
          else p((i + 0.14) / n, (i + 0.86) / n, 30, 50, hash(o, i) < 0.2 ? '#d9c27a' : '#18222c');
        }
        p(0, 1, 18, 24, '#1565c0');
      });
      top(o.x, o.y, o.w, o.h, H, '#6f767f');
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H);
    },
    pillar(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#737983', (p) => { p(0, 1, 14, 24, '#d8b400'); p(0, 1, 30, 34, '#d8b400'); });
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H);
    },
    cabinet(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#8d9aa4', (p) => {
        p(0.08, 0.48, 5, H - 5, '#76838d'); p(0.52, 0.92, 5, H - 5, '#76838d');
        p(0.42, 0.46, H * 0.45, H * 0.6, '#dfe6ea'); p(0.54, 0.58, H * 0.45, H * 0.6, '#dfe6ea');
      });
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H);
    },
    bed(o, H, flat) {
      for (const [x, y] of [[2, 2], [o.w - 8, 2], [2, o.h - 8], [o.w - 8, o.h - 8]]) box(o.x + x, o.y + y, 6, 6, 0, 8, '#555d63', '#555d63');
      sides(o.x, o.y, o.w, o.h, 8, H, '#c3cacd', (p) => p(0, 1, 8, 12, '#78828a'));
      top(o.x, o.y, o.w, o.h, H, '#8a939a');
      atHeight(H, () => flat(o));
    },
    bench(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#6b4b32', (p) => p(0.12, 0.88, 0, H * 0.6, '#1d1712'));
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H, 'rgba(255,220,170,0.18)');
    },
    turnstile(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#a9afb5', (p) => p(0.15, 0.85, H * 0.5, H * 0.75, '#4a5056'));
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H);
    },
    car(o, H) {
      const paint = [['#7d3a31', '#98493e'], ['#34566e', '#426a86'], ['#6c6a5c', '#838171'], ['#3f5a45', '#4e6f55']][Math.floor(hash(o) * 4)];
      const tall = o.h > o.w;
      const { x, y, w, h } = o;
      // wheels, body, then the glass cabin
      for (const u of [0.16, 0.68]) for (const side of [0, 1]) {
        if (tall) box(x + side * (w - 9), y + h * u, 9, h * 0.16, 0, 12, '#17181a', '#17181a');
        else box(x + w * u, y + side * (h - 9), w * 0.16, 9, 0, 12, '#17181a', '#17181a');
      }
      box(x + 2, y + 2, w - 4, h - 4, 6, 20, paint[0], paint[1], (p) => {
        p(0.05, 0.2, 11, 16, '#e9dfae'); p(0.8, 0.95, 11, 16, '#e9dfae');
      });
      rim(x + 2, y + 2, w - 4, h - 4, 20);
      const ix = w * (tall ? 0.14 : 0.24), iy = h * (tall ? 0.24 : 0.14);
      box(x + ix, y + iy, w - ix * 2, h - iy * 2, 20, H, '#253645', paint[1], (p) => {
        p(0, 0.05, 20, H, paint[0]); p(0.95, 1, 20, H, paint[0]); p(0.1, 0.45, 24, H - 3, '#4b687c');
      });
      rim(x + ix, y + iy, w - ix * 2, h - iy * 2, H);
    },
    tree(o, H) {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2, r = Math.min(o.w, o.h) / 2 + 6;
      for (let z = 0; z <= H * 0.55; z += 5) disc(cx, cy, r * (0.3 - z * 0.0012), z, z < 8 ? '#2a1c11' : '#4a3422');
      // leaf clumps piled up: dark and wide low down, small and lit on top
      const tone = ['#12271a', '#18341f', '#1f4427', '#28552f', '#336639', '#417845'];
      for (let l = 0; l < 6; l++) {
        const z = H * (0.45 + l * 0.11), lr = r * (1 - l * 0.13);
        disc(cx, cy, lr * 0.8, z, tone[l]);
        const n = 7 - l;
        for (let i = 0; i < n; i++) {
          const a = hash(o, l) * 6.28 + (i / n) * 6.28, d = lr * 0.62;
          disc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, lr * (0.34 + hash(o, l * 9 + i) * 0.14), z, tone[l]);
        }
      }
      disc(cx - r * 0.12, cy - r * 0.14, r * 0.2, H * 1.04, 'rgba(150,190,105,0.35)');
    },
    rock(o, H) {
      const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
      const steps = 7;
      for (let s = 0; s <= steps; s++) {
        const f = s / steps, z = H * f, k = Math.sqrt(1 - f * f * 0.72);
        const g = Math.round(48 + f * 62);
        ctx.fillStyle = `rgb(${g},${g + 4},${g + 3})`;
        ctx.beginPath();
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * 6.28, rr = (0.82 + hash(o, i) * 0.22) * k;
          const x = px(cx + Math.cos(a) * o.w / 2 * rr, z), y = py(cy + Math.sin(a) * o.h / 2 * rr, z);
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = 'rgba(86,130,62,0.4)';
      ctx.beginPath(); ctx.ellipse(px(cx + o.w * 0.08, H), py(cy + o.h * 0.06, H), o.w * 0.16, o.h * 0.11, 0.3, 0, 6.28); ctx.fill();
    },
    log(o, H) {
      const horiz = o.w > o.h, r = Math.min(o.w, o.h) / 2;
      const steps = 7;
      for (let s = 0; s <= steps; s++) {
        // slices of a cylinder lying on its side
        const f = s / steps, z = H * f, half = r * Math.sqrt(Math.max(0.05, 1 - (2 * f - 1) ** 2));
        const c = `rgb(${Math.round(44 + f * 52)},${Math.round(30 + f * 36)},${Math.round(19 + f * 24)})`;
        if (horiz) top(o.x, o.y + o.h / 2 - half, o.w, half * 2, z, c);
        else top(o.x + o.w / 2 - half, o.y, half * 2, o.h, z, c);
      }
      ctx.fillStyle = 'rgba(96,138,66,0.35)';
      for (let i = 0; i < 4; i++) {
        const u = 0.12 + i * 0.22 + hash(o, i) * 0.08;
        const x = horiz ? o.x + o.w * u : o.x + o.w / 2, y = horiz ? o.y + o.h / 2 : o.y + o.h * u;
        ctx.beginPath(); ctx.ellipse(px(x, H), py(y, H), horiz ? 13 : 5, horiz ? 5 : 13, 0, 0, 6.28); ctx.fill();
      }
      // cut end with growth rings, when it faces the camera
      const ends = horiz
        ? [[o.x, o.y + o.h / 2, vx < o.x], [o.x + o.w, o.y + o.h / 2, vx > o.x + o.w]]
        : [[o.x + o.w / 2, o.y, vy < o.y], [o.x + o.w / 2, o.y + o.h, vy > o.y + o.h]];
      for (const [ex, ey, seen] of ends) if (seen) {
        for (const [k, c] of [[1, '#a07a4a'], [0.65, '#8a663b'], [0.35, '#a88453']]) {
          ctx.fillStyle = c; ctx.beginPath();
          for (let i = 0; i < 14; i++) {
            const a = (i / 14) * 6.28, z = H / 2 + Math.sin(a) * H / 2 * k, d = Math.cos(a) * r * k;
            const x = px(horiz ? ex : ex + d, z), y = py(horiz ? ey + d : ey, z);
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
          ctx.closePath(); ctx.fill();
        }
      }
    },
    crate(o, H, flat) {
      sides(o.x, o.y, o.w, o.h, 0, H, '#7a5e3e', (p) => {
        p(0, 1, H * 0.32, H * 0.35, '#3a2c1d'); p(0, 1, H * 0.65, H * 0.68, '#3a2c1d');
        p(0, 0.1, 0, H, '#5b4630'); p(0.9, 1, 0, H, '#5b4630');
      });
      atHeight(H, () => flat(o));
      rim(o.x, o.y, o.w, o.h, H, 'rgba(255,220,170,0.22)');
    },
  };

  // Distance from the vanishing point to the nearest edge. Nearer things hide farther ones.
  function near(o) {
    const dx = Math.max(o.x - vx, 0, vx - (o.x + o.w)), dy = Math.max(o.y - vy, 0, vy - (o.y + o.h));
    return Math.hypot(dx, dy);
  }

  function visible(o, H) {
    const x0 = Math.min(o.x, px(o.x, H)), x1 = Math.max(o.x + o.w, px(o.x + o.w, H));
    const y0 = Math.min(o.y, py(o.y, H)), y1 = Math.max(o.y + o.h, py(o.y + o.h, H));
    return x1 > view.x0 - 20 && x0 < view.x1 + 20 && y1 > view.y0 - 20 && y0 < view.y1 + 20;
  }

  function drawObstacle(o, flat) {
    (DRAW[o.kind] || DRAW.crate)(o, obstacleHeight(o), flat);
  }

  // Is the floor at (x, y) hidden behind this box?
  function hides(o, H, x, y) {
    const s = scaleAt(H);
    for (let i = 1; i <= 5; i++) {
      const k = 1 + (1 / s - 1) * (i / 5);
      const qx = vx + (x - vx) * k, qy = vy + (y - vy) * k;
      if (qx > o.x && qx < o.x + o.w && qy > o.y && qy < o.y + o.h) return true;
    }
    return false;
  }

  // Screen shift for a character part at height z, capped so it never strays from its hit box.
  function lift(x, y, z) {
    let dx = px(x, z) - x, dy = py(y, z) - y;
    const d = Math.hypot(dx, dy), cap = MAX_LIFT * Math.min(1, z / 75);
    if (d > cap) { dx *= cap / d; dy *= cap / d; }
    return [dx, dy];
  }

  // Build a body up from the legs: dark slices in one fill, leaving the pen at its top.
  function rise(x, y, z0, z1, rx, ry, color, cx = 0) {
    const a = lift(x, y, z0), b = lift(x, y, z1), n = z0 ? 2 : 3;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const m = ctx.getTransform(), det = m.a * m.d - m.b * m.c;
    const lx = (m.d * dx - m.c * dy) * base / det, ly = (m.a * dy - m.b * dx) * base / det;   // same shift, in the pen's own axes
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const ox = cx + lx * i / n, oy = ly * i / n;
      ctx.moveTo(ox + rx, oy); ctx.ellipse(ox, oy, rx, ry, 0, 0, 6.28);
    }
    ctx.fill();
    ctx.translate(lx, ly);
  }

  // Soft highlight from the upper left, for round things such as heads and shoulders.
  function sheen(r, strength = 0.3) {
    const m = ctx.getTransform();
    ctx.save();
    ctx.setTransform(base, 0, 0, base, m.e, m.f);
    const g = ctx.createRadialGradient(-r * 0.35, -r * 0.4, 0, 0, 0, r);
    g.addColorStop(0, `rgba(255,255,255,${strength})`);
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, `rgba(0,0,0,${strength * 0.9})`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.28); ctx.fill();
    ctx.restore();
  }

  return { begin, atHeight, sides, top, rim, box, near, visible, setPlain: (v) => { plain = v; }, setFlat: (v) => { flat3 = v; }, drawObstacle, hides, lift, rise, sheen };
}

// Long soft shadows, painted once onto the floor when a level loads.
export function paintShadows(g, obstacles) {
  for (const o of obstacles) {
    if (o.kind === 'void') continue;
    const H = obstacleHeight(o), dx = H * 0.32, dy = H * 0.4;
    const round = o.kind === 'tree' || o.kind === 'rock' || o.kind === 'boiler';
    for (const [k, a] of [[1, 0.2], [0.75, 0.2], [0.45, 0.22]]) {
      g.fillStyle = `rgba(0,0,0,${a})`;
      const ex = dx * k, ey = dy * k;
      g.beginPath();
      if (round) {
        g.ellipse(o.x + o.w / 2 + ex, o.y + o.h / 2 + ey, o.w / 2 + 6, o.h / 2 + 6, 0, 0, 6.28);
      } else {
        g.moveTo(o.x, o.y); g.lineTo(o.x + o.w, o.y); g.lineTo(o.x + o.w + ex, o.y + ey);
        g.lineTo(o.x + o.w + ex, o.y + o.h + ey); g.lineTo(o.x + ex, o.y + o.h + ey); g.lineTo(o.x, o.y + o.h);
        g.closePath();
      }
      g.fill();
    }
    // tight contact shadow so nothing looks like it floats
    g.fillStyle = 'rgba(0,0,0,0.3)';
    if (round) { g.beginPath(); g.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2 + 4, o.h / 2 + 4, 0, 0, 6.28); g.fill(); }
    else g.fillRect(o.x - 4, o.y - 4, o.w + 8, o.h + 8);
  }
}
