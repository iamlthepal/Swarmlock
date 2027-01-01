// Jumping, and standing on cars, boxes and low furniture. Heights are in metres (40 map pixels).
// The 3D game works out the same jump by itself while it waits for the server (Predict in
// FirstPerson.cs), so the numbers and rules here and there must stay the same.
export const JUMP_V = 7.5, GRAVITY = 20;   // about 1.4 m up, three quarters of a second in the air
export const AIR = 0.75;                   // you move a little slower in the air, so you don't sail over a box
export const STEP = 0.45;                // a ledge this much above your feet still counts: you pull yourself up
const HOLD = 12.5;                       // px; how far past an edge your feet still find support
export const clamp01 = (t) => Math.max(0, Math.min(1, t));

// How high the top of this obstacle is, or 0 when nobody can get on it. Matches the 3D models.
export function topOf(o) {
  const small = Math.min(o.w, o.h) / 40;
  const t = { car: 1.15, bed: 0.62, bench: 0.48, desk: 0.75, table: 0.8, counter: 0.95, turnstile: 1, cabinet: 1.4,
    crate: small * 0.87, rock: small * 0.65, log: small * 0.94 }[o.kind] || 0;
  return Math.round(t * 100) / 100;
}
// A car has a bonnet and a boot, lower than its roof.
export const lowOf = (o) => (o.kind === 'car' ? 0.76 : o.top);
export function surfaceAt(o, x, y) {
  if (o.kind !== 'car') return o.top;
  const t = o.w >= o.h ? clamp01((x - o.x) / o.w) : clamp01((y - o.y) / o.h);
  return t > 0.22 && t < 0.75 ? o.top : lowOf(o);
}
// Is this in the way of someone whose feet are at height h?
export const inWay = (o, h) => !o.top || h <= 0 || lowOf(o) > h + STEP;
// From up there you see and shoot over low things. From the ground they are cover, as always.
export const over = (h) => (h > 0.3 ? h + 0.9 : 0);

// One step of going up and down. Returns what you stand on, if anything.
export function stepHeight(p, solids, dt) {
  const up = p.vz > 0;
  let ground = 0, on = null;
  if (p.h > 0 || up) for (const o of solids) {
    if (!o.top || inWay(o, p.h)) continue;
    const dx = p.x - Math.max(o.x, Math.min(p.x, o.x + o.w)), dy = p.y - Math.max(o.y, Math.min(p.y, o.y + o.h));
    if (dx * dx + dy * dy >= HOLD * HOLD) continue;
    const s = surfaceAt(o, p.x, p.y);
    if (s > ground) { ground = s; on = o; }
  }
  if (p.air) {
    p.h += p.vz * dt - (GRAVITY * dt * dt) / 2;
    p.vz -= GRAVITY * dt;
    if (p.vz <= 0 && p.h <= ground) { p.h = ground; p.vz = 0; p.air = false; }
  } else if (ground >= p.h - STEP) p.h = ground;   // small steps up and down, like bonnet to roof
  else { p.air = true; p.vz = 0; }                 // walked off an edge
  return p.air ? null : on;
}
