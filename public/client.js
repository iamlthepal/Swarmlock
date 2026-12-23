// Swarmlock client: menus, lobby, input, rendering, HUD, sound.
import { Music } from './music.js';
const music = new Music();
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');

let ws = null;
let myId = null;
let hostId = null;
let lobbyCode = null;
let map = null;          // level data from server
let snap = null;         // latest snapshot
let inGame = false;
let ground = null;       // pre-rendered floor (blood decals are painted onto it)
let keypadOpen = false;
let kpValue = '';
let lastFrame = performance.now();
let mouse = { x: innerWidth / 2, y: innerHeight / 2, down: false };
const keys = {};
const pview = new Map();   // smoothed player positions
const zview = new Map();   // smoothed zombie positions
const particles = [];
const floaters = [];   // floating "+15" point numbers
const lights = [];         // short-lived muzzle flashes
const banners = [];
let shake = 0;
let hurtFlash = 0;
let cam = { x: 0, y: 0 };

const ZCOL = [
  { body: '#5f7f45', dark: '#3a5228', r: 14 },  // walker
  { body: '#a3b84a', dark: '#6b7a2c', r: 12 },  // runner
  { body: '#4c5e3c', dark: '#2a3622', r: 22 },  // brute
  { body: '#6d7f3a', dark: '#3a4520', r: 30 },  // boss
];
// Boss looks per level: skin, belly and accent colors.
const BOSS_LOOK = [
  { skin: '#7d8f45', belly: '#a3b05a', accent: '#d4e157' },  // The Gorger: bile green
  { skin: '#8a7a4a', belly: '#c4a870', accent: '#ffb74d' },  // Bloated Belcher: jaundiced
  { skin: '#7a4a44', belly: '#a8645a', accent: '#ff5252' },  // The Butcher: raw red
  { skin: '#5a4a7a', belly: '#8a74a8', accent: '#e040fb' },  // Rot King: necrotic purple
];
const WNAME = { pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rifle: 'RIFLE', flamer: 'FLAMETHROWER', dualp: 'DUAL PISTOLS', dualsmg: 'DUAL SMGS' };

// ---------------- networking ----------------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => { $('hostBtn').disabled = false; $('joinBtn').disabled = false; };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    inGame = false;
    music.stop();
    closeKeypad();
    show('menu');
    $('menuErr').textContent = 'Disconnected from the server. Reload the page to reconnect.';
    $('hostBtn').disabled = true; $('joinBtn').disabled = true;
  };
}
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }

function show(name) {
  for (const s of ['menu', 'lobby', 'over']) $(s).classList.toggle('hidden', s !== name);
}

function onMessage(m) {
  switch (m.t) {
    case 'joined':
      myId = m.you;
      lobbyCode = m.code;
      history.replaceState(null, '', `?code=${m.code}`);
      break;
    case 'lobby':
      inGame = false;
      music.stop();
      hostId = m.hostId;
      closeKeypad();
      closePerkPick();
      renderLobby(m);
      show('lobby');
      break;
    case 'host':
      hostId = m.hostId;
      break;
    case 'error':
      $('menuErr').textContent = m.msg;
      break;
    case 'level':
      map = m;
      buildGround();
      resetMinimap();
      if (m.lv === 1) setTimeout(() => banners.push({ text: 'Gunshots are loud: zombies in the dark come to the noise. Turn your light off to sneak.', life: 6 }), 4000);
      pview.clear(); zview.clear(); particles.length = 0; flames.length = 0; floaters.length = 0; pings.length = 0; banners.length = 0; lights.length = 0;
      inGame = true;
      if (actx && actx.state === 'suspended') actx.resume();
      music.start();
      closeKeypad();
      closePerkPick();
      for (const s of ['menu', 'lobby', 'over']) $(s).classList.add('hidden');
      break;
    case 's':
      handleFx(m.fx || []);
      snap = m;
      music.update(m);
      hostId = m.host;
      break;
    case 'perks':
      openPerkPick(m.offer);
      break;
    case 'perkTaken':
      perkTaken(m.id);
      break;
    case 'codeResult':
      if (m.ok) { closeKeypad(); }
      else {
        $('kpDisplay').classList.add('bad');
        $('kpHint').textContent = 'Wrong code!';
        setTimeout(() => { kpValue = ''; updateKeypad(); $('kpDisplay').classList.remove('bad'); }, 500);
      }
      break;
    case 'over':
      inGame = false;
      music.stop();
      hostId = m.hostId;
      closeKeypad();
      closePerkPick();
      showGameOver(m);
      break;
  }
}

// ---------------- menus ----------------
const params = new URLSearchParams(location.search);
if (params.get('code')) $('codeInput').value = params.get('code').toUpperCase();
$('name').value = localStorage.getItem('zc-name') || '';
$('hostBtn').disabled = true; $('joinBtn').disabled = true;

function myName() {
  const n = $('name').value.trim();
  localStorage.setItem('zc-name', n);
  return n;
}
$('hostBtn').onclick = () => { initAudio(); $('menuErr').textContent = ''; send({ t: 'create', name: myName() }); };
$('joinBtn').onclick = () => {
  initAudio();
  $('menuErr').textContent = '';
  const code = $('codeInput').value.trim().toUpperCase();
  if (code.length !== 5) { $('menuErr').textContent = 'Lobby codes are 5 characters.'; return; }
  send({ t: 'join', code, name: myName() });
};
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });
$('startBtn').onclick = () => send({ t: 'start' });
$('againBtn').onclick = () => send({ t: 'toLobby' });
$('leaveBtn').onclick = () => {
  send({ t: 'leave' });
  history.replaceState(null, '', location.pathname);
  show('menu');
};

let lanBase = null;
fetch('/info').then((r) => r.json()).then((info) => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local && info.lan.length) lanBase = `http://${info.lan[0]}:${info.port}`;
}).catch(() => {});

function inviteLink() { return `${lanBase || location.origin}/?code=${lobbyCode}`; }

$('copyBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText(inviteLink());
    $('copyBtn').textContent = 'Copied!';
  } catch {
    $('copyBtn').textContent = inviteLink();
  }
  setTimeout(() => ($('copyBtn').textContent = 'Copy invite link'), 1800);
};

let gameMode = 'coop';
for (const b of document.querySelectorAll('#modeRow .mode')) b.onclick = () => send({ t: 'mode', mode: b.dataset.mode });
let botsOn = false;
$('botsBtn').onclick = () => send({ t: 'bots', on: !botsOn });

function renderLobby(m) {
  $('codeBig').textContent = m.code;
  $('lanInfo').textContent = `Friends open ${lanBase || location.origin} and enter the code`;
  const list = $('plist');
  list.replaceChildren();
  for (let i = 0; i < m.max; i++) {
    const li = document.createElement('li');
    const p = m.players[i];
    if (p) {
      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = p.color;
      const name = document.createElement('span');
      name.textContent = p.name + (p.id === myId ? ' (you)' : '');
      li.append(dot, name);
      if (p.id === m.hostId) {
        const tag = document.createElement('span');
        tag.className = 'tagx';
        tag.textContent = 'HOST';
        li.append(tag);
      }
    } else if (m.bots && i < Math.max(m.botFill, m.players.length)) {
      li.className = 'empty botslot';
      li.textContent = '🤖 Bot will fill this slot';
    } else {
      li.className = 'empty';
      li.textContent = 'Open slot';
    }
    list.append(li);
  }
  const amHost = m.hostId === myId;
  gameMode = m.mode || 'coop';
  $('modeHint').classList.toggle('hidden', !(amHost && pad.active));
  $('modeHint').textContent = `🎮 D-pad ◀ ▶ to switch mode  ·  ${pad.ps ? '□' : 'X'} bots on/off  ·  ${pad.ps ? '✕' : 'A'} to start`;
  botsOn = !!m.bots;
  const bb = $('botsBtn');
  const nBots = Math.max(0, m.botFill - m.players.length);
  bb.classList.toggle('on', botsOn);
  bb.disabled = !amHost;
  bb.querySelector('b').textContent = `BOTS: ${botsOn ? 'ON' : 'OFF'}`;
  bb.querySelector('span').textContent = botsOn
    ? (nBots ? `${nBots} bot${nBots === 1 ? '' : 's'} will join so you play as a team of ${m.botFill}` : 'Team is full: no bots needed')
    : amHost ? `Turn on to fill empty slots (up to ${m.botFill} players) with AI survivors` : 'Only the host can turn bots on';
  for (const b of document.querySelectorAll('#modeRow .mode')) {
    b.classList.toggle('on', b.dataset.mode === gameMode);
    b.disabled = !amHost;
    b.title = amHost ? '' : 'Only the host can change the mode';
  }
  $('startBtn').classList.toggle('hidden', !amHost);
  $('waitMsg').classList.toggle('hidden', amHost);
  const total = botsOn ? Math.max(m.botFill, m.players.length) : m.players.length;
  $('startBtn').textContent = total === 1 ? 'Start solo'
    : `Start game (${total} players${total > m.players.length ? ', ' + (total - m.players.length) + ' bots' : ''})`;
}

function showGameOver(m) {
  const team = m.stats.reduce((a, s) => a + (s.score || 0), 0);
  const race = m.mode === 'race';
  const escaped = race && m.stats.some((s) => s.place);
  $('overTitle').textContent = !race ? 'OVERRUN' : m.winner ? `${m.winner.toUpperCase()} WINS!` : 'NOBODY GOT OUT';
  $('overTitle').style.color = race && m.winner ? '#76ff03' : '';
  $('overInfo').textContent = !race
    ? `Your group was overrun on level ${m.level}. Team score: ${team.toLocaleString()} points.`
    : escaped ? `${m.winner} was first through the gate. The gate has closed.` : 'Everyone was overrun before the gate opened.';
  const t = $('stats');
  t.replaceChildren();
  const head = document.createElement('tr');
  for (const h of [...(race ? ['Place'] : []), 'Survivor', 'Points', 'Kills', 'Revives']) {
    const th = document.createElement('th'); th.textContent = h; head.append(th);
  }
  t.append(head);
  const order = race
    ? (a, b) => (a.place || 99) - (b.place || 99) || (b.score || 0) - (a.score || 0)
    : (a, b) => (b.score || 0) - (a.score || 0);
  for (const s of [...m.stats].sort(order)) {
    const tr = document.createElement('tr');
    const n = document.createElement('td');
    n.textContent = s.name; n.style.color = s.color;
    const sc = document.createElement('td'); sc.textContent = (s.score || 0).toLocaleString(); sc.style.color = '#ffd54f';
    const k = document.createElement('td'); k.textContent = s.kills;
    const r = document.createElement('td'); r.textContent = s.revives;
    if (race) {
      const pl = document.createElement('td');
      pl.textContent = s.place ? (['', '🥇 1st', '🥈 2nd', '🥉 3rd'][s.place] || `${s.place}th`) : "Didn't make it";
      if (!s.place) pl.style.color = '#888';
      tr.append(pl);
    }
    tr.append(n, sc, k, r);
    t.append(tr);
  }
  const amHost = m.hostId === myId;
  $('againBtn').classList.toggle('hidden', !amHost);
  $('overWait').classList.toggle('hidden', amHost);
  setTimeout(() => show('over'), 1200);
}

// ---------------- keypad ----------------
function me() { return snap && snap.p.find((p) => p.id === myId); }
function nearKeypad() {
  const p = me();
  if (!p || !map || p.dn || p.dd) return false;
  return Math.hypot(p.x - map.keypad.x, p.y - map.keypad.y) < 80;
}
function openKeypad() {
  keypadOpen = true;
  kpValue = '';
  updateKeypad();
  $('keypad').classList.remove('hidden');
  for (const k in keys) keys[k] = false;
  mouse.down = false;
}
function closeKeypad() {
  keypadOpen = false;
  $('keypad').classList.add('hidden');
}
function updateKeypad() {
  $('kpDisplay').textContent = kpValue.padEnd(4, '_');
  const codes = (snap && snap.myCodes) || [];
  $('kpHint').textContent = codes.length
    ? `Carrying ${codes.length} key${codes.length > 1 ? 's' : ''}. Read the code on your screen`
    : 'You have no passcode key';
}
function kpPress(k) {
  if (k === 'del') kpValue = kpValue.slice(0, -1);
  else if (k === 'ok') { if (kpValue.length === 4) send({ t: 'code', code: kpValue }); }
  else if (kpValue.length < 4) kpValue += k;
  updateKeypad();
  beep(700, 0.04, 0.08);
}
for (const b of document.querySelectorAll('.kp-grid button')) b.onclick = () => kpPress(b.dataset.k);

// ---------------- input ----------------
const GAME_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ', 'Space'];
addEventListener('keydown', (e) => {
  if (!inGame) return;
  if (perk.open) {
    const n = /^Digit([1-3])$|^Numpad([1-3])$/.exec(e.code);
    if (n) pickPerk(Number(n[1] || n[2]) - 1);
    else if (e.code === 'ArrowLeft' || e.code === 'KeyA') movePerk(-1);
    else if (e.code === 'ArrowRight' || e.code === 'KeyD') movePerk(1);
    else if (e.code === 'Enter' || e.code === 'Space') pickPerk(perk.sel);
    e.preventDefault();
    return;
  }
  if (keypadOpen) {
    if (/^Digit\d$|^Numpad\d$/.test(e.code)) kpPress(e.code.slice(-1));
    else if (e.code === 'Backspace') kpPress('del');
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') kpPress('ok');
    else if (e.code === 'Escape') closeKeypad();
    e.preventDefault();
    return;
  }
  if (GAME_KEYS.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'KeyQ') send({ t: 'swap' });
  if (e.code === 'KeyG' && inGame && !keypadOpen) pingAt('mouse');
  if (e.code === 'KeyF' && inGame) { send({ t: 'light' }); beep(1800, 0.02, 0.05, 'square', 1200); }
  if (e.code === 'KeyM') banners.push({ text: music.toggleMute() ? 'Music off (M)' : 'Music on (M)', life: 2 });
  if (e.code === 'KeyE' && nearKeypad()) openKeypad();
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = false; });
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; aimSource = 'mouse'; });
canvas.addEventListener('mousedown', (e) => {
  if (e.button === 0) mouse.down = true;
  if (e.button === 1) { e.preventDefault(); pingAt('mouse'); }   // middle click pings
});
addEventListener('mouseup', (e) => { if (e.button === 0) mouse.down = false; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

// ---------------- controller (PS5 / Xbox / any standard gamepad) ----------------
// Standard mapping: 0 A/✕, 1 B/○, 2 X/□, 3 Y/△, 4 LB/L1, 5 RB/R1, 6 LT/L2, 7 RT/R2,
// 8 View/Create, 9 Menu/Options, 12-15 D-pad up/down/left/right.
let aimSource = 'mouse';
const pad = { active: false, ps: false, mx: 0, my: 0, aim: 0, shoot: false, interact: false, prev: [], idleAim: 0 };
const KP_ORDER = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'ok'];
let kpSel = 0;

function connectedPad() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const gp of pads) if (gp && gp.connected) return gp;
  return null;
}

function rumble(strong, weak, ms) {
  const gp = connectedPad();
  if (!pad.active || !gp || !gp.vibrationActuator) return;
  try { gp.vibrationActuator.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }); } catch {}
}

// Button names shown in prompts, matching the controller in use.
function btn(action) {
  if (!pad.active) return { interact: 'E', swap: 'Q', back: 'Esc' }[action];
  return pad.ps ? { interact: '✕', swap: '△', back: '○' }[action] : { interact: 'A', swap: 'Y', back: 'B' }[action];
}

function highlightKeypad() {
  document.querySelectorAll('.kp-grid button').forEach((b, i) => b.classList.toggle('sel', pad.active && i === kpSel));
}

function pollPad() {
  const gp = connectedPad();
  if (!gp) { pad.mx = pad.my = 0; pad.shoot = pad.interact = false; return; }
  const down = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.35));
  const pressed = (i) => down(i) && !pad.prev[i];
  const dz = (v) => (Math.abs(v) < 0.2 ? 0 : (v - Math.sign(v) * 0.2) / 0.8);
  const lx = dz(gp.axes[0] || 0), ly = dz(gp.axes[1] || 0);
  const rx = gp.axes[2] || 0, ry = gp.axes[3] || 0;
  const touched = lx || ly || Math.hypot(rx, ry) > 0.35 || gp.buttons.some((b, i) => i !== 16 && b.pressed);
  if (touched && !pad.active) {
    pad.active = true;
    pad.ps = /054c|dualsense|dualshock|playstation/i.test(gp.id) && !/xbox|045e/i.test(gp.id);
    banners.push({ text: `${pad.ps ? 'PlayStation' : 'Xbox'} controller connected`, life: 2.5 });
    updateHelpForPad();
  }
  if (!pad.active) return;

  if (perk.open) {
    if (pressed(14) || (lx < -0.6 && !pad.perkHeld)) movePerk(-1);
    if (pressed(15) || (lx > 0.6 && !pad.perkHeld)) movePerk(1);
    pad.perkHeld = Math.abs(lx) > 0.5;
    if (pressed(0)) pickPerk(perk.sel);
    pad.mx = pad.my = 0; pad.shoot = pad.interact = false;
  } else if (keypadOpen) {
    // D-pad (or left stick flick) moves the highlight; A presses; B deletes, then closes.
    const col = kpSel % 3, row = Math.floor(kpSel / 3);
    if (pressed(12) && row > 0) kpSel -= 3;
    if (pressed(13) && row < 3) kpSel += 3;
    if (pressed(14) && col > 0) kpSel -= 1;
    if (pressed(15) && col < 2) kpSel += 1;
    highlightKeypad();
    if (pressed(0)) kpPress(KP_ORDER[kpSel]);
    if (pressed(1)) { if (kpValue.length) kpPress('del'); else closeKeypad(); }
    if (pressed(9)) kpPress('ok');
    pad.mx = pad.my = 0; pad.shoot = pad.interact = false;
  } else if (inGame) {
    pad.mx = lx; pad.my = ly;
    if (Math.hypot(rx, ry) > 0.35) { pad.aim = Math.atan2(ry, rx); aimSource = 'pad'; pad.idleAim = 0; }
    else if (aimSource === 'pad' && (lx || ly)) {
      // Twin-stick comfort: with the right stick idle, aim where you walk.
      pad.idleAim += 1 / 30;
      if (pad.idleAim > 0.4) pad.aim = Math.atan2(ly, lx);
    }
    if (touched && Math.hypot(rx, ry) > 0.35) aimSource = 'pad';
    pad.shoot = down(7) || down(5);
    pad.interact = down(0);
    if (pressed(0) && nearKeypad()) { openKeypad(); kpSel = 0; highlightKeypad(); }
    if (pressed(3) || pressed(2)) send({ t: 'swap' });
    if (pressed(4)) { send({ t: 'light' }); beep(1800, 0.02, 0.05, 'square', 1200); }
    if (pressed(12)) pingAt('aim');
    if (pressed(8)) banners.push({ text: music.toggleMute() ? 'Music off' : 'Music on', life: 2 });
  } else {
    // Menus: A/✕ presses the main button on screen; Y/△ opens the join-code picker.
    pad.mx = pad.my = 0;
    const lxRaw = gp.axes[0] || 0;
    if (Math.abs(lxRaw) < 0.4) pad.modeHeld = false;
    const onMenu = !$('menu').classList.contains('hidden');
    if (cp.open) {
      if (!onMenu) closeCodePicker();
      else pollCodePicker(down, pressed, gp.axes[1] || 0);
    } else if (onMenu && pressed(3)) {
      initAudio();
      openCodePicker();
    } else if (!$('lobby').classList.contains('hidden') && pressed(1)) {
      $('leaveBtn').click();
    } else if (!$('lobby').classList.contains('hidden') && hostId === myId && pressed(2)) {
      send({ t: 'bots', on: !botsOn }); beep(900, 0.05, 0.06, 'triangle', 300);
    } else if (!$('lobby').classList.contains('hidden') && hostId === myId &&
               (pressed(14) || pressed(15) || pressed(4) || pressed(5) || Math.abs(lxRaw) > 0.6)) {
      // Host: D-pad left/right, LB/RB or the left stick switches the game mode.
      const want = pressed(14) || pressed(4) || lxRaw < -0.6 ? 'coop' : 'race';
      if (want !== gameMode && !pad.modeHeld) { send({ t: 'mode', mode: want }); beep(700, 0.05, 0.06, 'triangle', 200); }
      pad.modeHeld = Math.abs(lxRaw) > 0.6;
    } else if (pressed(0) || pressed(9)) {
      initAudio();
      if (onMenu) $('hostBtn').click();
      else if (!$('lobby').classList.contains('hidden') && !$('startBtn').classList.contains('hidden')) $('startBtn').click();
      else if (!$('over').classList.contains('hidden') && !$('againBtn').classList.contains('hidden')) $('againBtn').click();
    }
  }
  pad.prev = gp.buttons.map((b) => b.pressed || b.value > 0.35);
}

// ----- controller letter picker for lobby codes -----
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // same alphabet the server uses (no 0/O, 1/I/L)
const cp = { open: false, slots: [0, 0, 0, 0, 0], sel: 0, holdDir: 0, holdT: 0 };

function openCodePicker() {
  cp.open = true;
  cp.sel = 0;
  // Start from whatever is already typed or came in an invite link.
  const pre = $('codeInput').value.toUpperCase();
  cp.slots = [0, 1, 2, 3, 4].map((i) => Math.max(0, CODE_CHARS.indexOf(pre[i] || 'A')));
  $('codepick').classList.remove('hidden');
  renderCodePicker();
}
function closeCodePicker() {
  cp.open = false;
  $('codepick').classList.add('hidden');
}
function renderCodePicker() {
  const box = $('cpSlots');
  box.replaceChildren();
  cp.slots.forEach((ci, i) => {
    const slot = document.createElement('div');
    slot.className = 'cp-slot' + (i === cp.sel ? ' sel' : '');
    const up = document.createElement('div'); up.className = 'arrow'; up.textContent = '▲';
    const ch = document.createElement('div'); ch.className = 'ch'; ch.textContent = CODE_CHARS[ci];
    const dn = document.createElement('div'); dn.className = 'arrow'; dn.textContent = '▼';
    slot.append(up, ch, dn);
    box.append(slot);
  });
  const ps = pad.ps;
  $('cpHint').textContent = `D-pad ◀ ▶ pick a letter · ▲ ▼ change it · ${ps ? '✕' : 'A'} next · ${ps ? 'Options' : 'Menu'} join · ${ps ? '○' : 'B'} back`;
}
function codePickerSubmit() {
  const code = cp.slots.map((i) => CODE_CHARS[i]).join('');
  $('codeInput').value = code;
  closeCodePicker();
  $('joinBtn').click();
}
function cycleLetter(dir) {
  cp.slots[cp.sel] = (cp.slots[cp.sel] + dir + CODE_CHARS.length) % CODE_CHARS.length;
  renderCodePicker();
  beep(500 + cp.slots[cp.sel] * 8, 0.03, 0.05);
}
function pollCodePicker(down, pressed, ly) {
  if (pressed(14) && cp.sel > 0) { cp.sel--; renderCodePicker(); }
  if (pressed(15) && cp.sel < 4) { cp.sel++; renderCodePicker(); }
  // Up/down (D-pad or left stick) cycles the letter; holding repeats.
  const dir = down(12) || ly < -0.6 ? -1 : down(13) || ly > 0.6 ? 1 : 0;
  if (dir !== cp.holdDir) { cp.holdDir = dir; cp.holdT = 0; if (dir) cycleLetter(dir); }
  else if (dir) {
    cp.holdT += 1 / 30;
    if (cp.holdT > 0.35) { cp.holdT -= 0.08; cycleLetter(dir); }
  }
  if (pressed(0)) { if (cp.sel < 4) { cp.sel++; renderCodePicker(); } else codePickerSubmit(); }
  if (pressed(9)) codePickerSubmit();
  if (pressed(1)) { if (cp.sel > 0) { cp.sel--; renderCodePicker(); } else closeCodePicker(); }
}

function updateHelpForPad() {
  const hint = $('padMenuHint');
  hint.textContent = pad.ps ? '🎮 ✕ host a game  ·  △ join with a code' : '🎮 A host a game  ·  Y join with a code';
  hint.classList.remove('hidden');
  if (hostId === myId && !$('lobby').classList.contains('hidden')) {
    $('modeHint').textContent = `🎮 D-pad ◀ ▶ to switch mode  ·  ${pad.ps ? '□' : 'X'} bots on/off  ·  ${pad.ps ? '✕' : 'A'} to start`;
    $('modeHint').classList.remove('hidden');
  }
  const ps = pad.ps;
  const h = document.querySelector('.kp > .small:last-child');
  if (h) h.textContent = `D-pad to pick · ${ps ? '✕' : 'A'} press · ${ps ? '○' : 'B'} delete/close · ${ps ? 'Options' : 'Menu'} submit`;
}

addEventListener('gamepadconnected', (e) => {
  banners.push({ text: 'Controller detected: press any button', life: 2.5 });
});

setInterval(() => {
  pollPad();
  if (!inGame || !snap) return;
  const p = pview.get(myId);
  let aim = 0;
  if (aimSource === 'pad' && pad.active) aim = pad.aim;
  else if (p) aim = Math.atan2(mouse.y - (p.y - cam.y), mouse.x - (p.x - cam.x));
  const k = keypadOpen ? {} : keys;
  send({
    t: 'input',
    up: !!(k.KeyW || k.ArrowUp), down: !!(k.KeyS || k.ArrowDown),
    left: !!(k.KeyA || k.ArrowLeft), right: !!(k.KeyD || k.ArrowRight),
    mx: +pad.mx.toFixed(2), my: +pad.my.toFixed(2),
    shoot: !keypadOpen && (mouse.down || !!k.Space || pad.shoot),
    interact: !!k.KeyE || pad.interact, aim,
  });
}, 1000 / 30);

// ---------------- audio ----------------
let actx = null, noiseBuf = null;
function initAudio() {
  if (actx) return;
  try {
    actx = new AudioContext();
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    music.attach(actx);
  } catch { actx = null; }
}
function volAt(x, y) {
  const p = pview.get(myId) || { x: cam.x + innerWidth / 2, y: cam.y + innerHeight / 2 };
  return Math.max(0, 1 - Math.hypot(x - p.x, y - p.y) / 1100);
}
function noise(dur, freq, vol, type = 'lowpass') {
  if (!actx || vol <= 0.01) return;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = actx.createGain();
  const t = actx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(actx.destination);
  src.start(t); src.stop(t + dur);
}
function beep(freq, dur, vol, type = 'square', slide = 0) {
  if (!actx) return;
  const o = actx.createOscillator(); o.type = type;
  const g = actx.createGain();
  const t = actx.currentTime;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(actx.destination);
  o.start(t); o.stop(t + dur);
}
const SHOT_SND = { pistol: [0.12, 2200, 0.25], smg: [0.07, 2600, 0.18], shotgun: [0.3, 1200, 0.45], rifle: [0.25, 1800, 0.4], flamer: [0.12, 700, 0.07, 'bandpass'], dualp: [0.11, 2300, 0.22], dualsmg: [0.06, 2700, 0.15] };
let lastGroan = 0;

// ---------------- effects ----------------
function handleFx(list) {
  for (const f of list) {
    switch (f.k) {
      case 'shot': {
        const s = SHOT_SND[f.w] || SHOT_SND.pistol;
        noise(s[0], s[1], s[2] * volAt(f.x, f.y), s[3]);
        if (f.w === 'flamer') {
          spawnFlameStream(f.x, f.y, f.a);
          lights.push({ x: f.x + Math.cos(f.a) * 110, y: f.y + Math.sin(f.a) * 110, r: 230, life: 0.12, max: 0.12 });
          lights.push({ x: f.x + Math.cos(f.a) * 240, y: f.y + Math.sin(f.a) * 240, r: 200, life: 0.12, max: 0.12 });
        }
        else lights.push({ x: f.x + Math.cos(f.a) * 24, y: f.y + Math.sin(f.a) * 24, r: 140, life: 0.06, max: 0.06 });
        break;
      }
      case 'hit':
        for (let i = 0; i < 5; i++) spawnParticle(f.x, f.y, f.a + (Math.random() - 0.5) * 1.2, 60 + Math.random() * 140, '#7a1010', 0.4);
        splat(f.x, f.y, 4 + Math.random() * 5, 0.35);
        noise(0.05, 600, 0.12 * volAt(f.x, f.y));
        break;
      case 'die':
        for (let i = 0; i < 12; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 40 + Math.random() * 160, '#5a0d0d', 0.6);
        splat(f.x, f.y, f.t === 2 ? 26 : 16, 0.55);
        noise(0.2, 300, 0.2 * volAt(f.x, f.y));
        break;
      case 'spark':
        for (let i = 0; i < 3; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 80, '#ffd54f', 0.15);
        break;
      case 'hurt':
        if (f.id === myId) { hurtFlash = 0.35; shake = 8; rumble(0.6, 0.4, 160); }
        noise(0.12, 500, 0.25 * volAt(f.x, f.y));
        break;
      case 'down':
        beep(220, 0.6, 0.15, 'sawtooth', -150);
        break;
      case 'revive':
        beep(500, 0.15, 0.12, 'triangle', 400);
        break;
      case 'pick':
        if (f.id === myId) beep(f.kind === 'key' ? 880 : 660, 0.12, 0.12, 'triangle', 300);
        if (f.id === myId && f.kind === 'beam') banners.push({ text: 'WIDE BEAM! Your flashlight lights up a lot more for 20s', life: 3 });
        break;
      case 'pts': {
        const mineP = f.id === myId;
        if (!mineP && f.b === 2) break;               // other players' team bonus: no need to show
        const who = snap && snap.p.find((p) => p.id === f.id);
        let text = `+${f.v}`;
        if (f.b === 1) text += ' BOSS KILL';
        else if (f.b === 2) text += ' TEAM BONUS';
        else if (f.s > 1) text += ` ×${f.s}`;
        floaters.push({ x: f.x + (f.b ? 0 : (Math.random() - 0.5) * 36), y: f.y - 20 - (f.b ? 0 : Math.random() * 14), text, color: who ? who.c : '#fff', mine: mineP, big: f.b > 0, life: f.b ? 2.2 : 1.1, max: f.b ? 2.2 : 1.1 });
        if (mineP && !f.b) beep(1100 + Math.min(f.s - 1, 1) * 600, 0.04, 0.04, 'triangle', 200);
        if (floaters.length > 60) floaters.splice(0, floaters.length - 60);
        break;
      }
      case 'ping':
        addPing(f);
        break;
      case 'reveal':
        if (f.id === myId) {
          revealAll = true;
          if (explored) { const e = explored.getContext('2d'); e.fillStyle = '#fff'; e.fillRect(0, 0, explored.width, explored.height); }
          banners.push({ text: 'MAP FOUND: the whole level is on your minimap', life: 4 });
          beep(660, 0.15, 0.12, 'triangle', 300); setTimeout(() => beep(990, 0.3, 0.12, 'triangle', 500), 120);
        }
        break;
      case 'crate':
        if (f.id === myId) { beep(520, 0.1, 0.12, 'triangle', 200); setTimeout(() => beep(880, 0.2, 0.12, 'triangle', 400), 90); }
        for (let i = 0; i < 10; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 60 + Math.random() * 120, '#c8a165', 0.5);
        break;
      case 'drop':
        beep(300, 0.2, 0.1, 'triangle', -100);
        break;
      case 'beep':
        beep(1200, 0.12, 0.15 * volAt(f.x, f.y), 'square');
        break;
      case 'buzz':
        beep(140, 0.3, 0.15 * volAt(f.x, f.y), 'sawtooth');
        break;
      case 'gate':
        shake = 14;
        rumble(0.7, 0.7, 500);
        noise(1.2, 200, 0.5);
        beep(160, 1.0, 0.15, 'sawtooth', 200);
        break;
      case 'horde':
        shake = 6;
        beep(90, 1.4, 0.2, 'sawtooth', -40);
        noise(1.5, 400, 0.15);
        break;
      case 'escape':
        beep(523, 0.2, 0.12, 'triangle');
        setTimeout(() => beep(659, 0.2, 0.12, 'triangle'), 180);
        setTimeout(() => beep(784, 0.4, 0.12, 'triangle'), 360);
        break;
      case 'windup': {
        const vv = volAt(f.x, f.y);
        beep(f.atk === 'spikes' || f.atk === 'summon' || f.atk === 'teleport' ? 300 : 95, 0.6, 0.18 * vv, 'sawtooth', f.atk === 'charge' ? 60 : -30);
        break;
      }
      case 'spit':
        noise(0.25, 900, 0.35 * volAt(f.x, f.y), 'bandpass');
        break;
      case 'belch':
        beep(70, 0.9, 0.25 * volAt(f.x, f.y), 'sawtooth', -25);
        noise(0.9, 350, 0.3 * volAt(f.x, f.y));
        break;
      case 'burst':
        noise(0.4, 500, 0.4 * volAt(f.x, f.y));
        for (let i = 0; i < 30; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 200, '#ffb74d', 0.5);
        break;
      case 'charge':
        beep(110, 0.9, 0.25 * volAt(f.x, f.y), 'sawtooth', 120);
        shake = Math.max(shake, 6 * volAt(f.x, f.y));
        break;
      case 'hook':
        noise(0.3, 3000, 0.2 * volAt(f.x, f.y), 'highpass');
        break;
      case 'pulled':
        if (f.id === myId) { shake = 12; hurtFlash = 0.4; rumble(1, 0.6, 300); }
        beep(400, 0.25, 0.15, 'square', -300);
        break;
      case 'sweep':
        noise(0.25, 2500, 0.35 * volAt(f.x, f.y), 'bandpass');
        for (let i = 0; i < 16; i++) spawnParticle(f.x + Math.cos(f.a) * 60, f.y + Math.sin(f.a) * 60, f.a + (Math.random() - 0.5) * 2, 160, '#b0bec5', 0.25);
        break;
      case 'spikes':
        noise(0.35, 1800, 0.35 * volAt(f.x, f.y), 'bandpass');
        lights.push({ x: f.x, y: f.y, r: 220, life: 0.2, max: 0.2 });
        break;
      case 'rise':
        for (let i = 0; i < 14; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 40 + Math.random() * 90, '#5d4037', 0.6);
        lights.push({ x: f.x, y: f.y, r: 90, life: 0.4, max: 0.4 });
        break;
      case 'tp':
        for (let i = 0; i < 26; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 60 + Math.random() * 200, '#e040fb', 0.5);
        lights.push({ x: f.x, y: f.y, r: 200, life: 0.35, max: 0.35 });
        beep(900, 0.35, 0.12 * volAt(f.x, f.y), 'sine', -700);
        break;
      case 'enrage':
        shake = 10;
        beep(60, 1.2, 0.3, 'sawtooth', 40);
        break;
      case 'gulp':
        beep(180, 0.35, 0.2, 'sawtooth', -120);
        noise(0.3, 250, 0.3 * volAt(f.x, f.y));
        break;
      case 'slam':
        shake = Math.max(shake, 10 * volAt(f.x, f.y) + 2);
        noise(0.5, 150, 0.5 * volAt(f.x, f.y));
        for (let i = 0; i < 24; i++) spawnParticle(f.x, f.y, (i / 24) * 6.28, 220, '#6d5a3a', 0.4);
        lights.push({ x: f.x, y: f.y, r: 160, life: 0.15, max: 0.15 });
        break;
      case 'boom':
        shake = 20;
        rumble(1, 1, 600);
        noise(1.2, 300, 0.7);
        beep(70, 0.9, 0.25, 'sawtooth', -40);
        for (let i = 0; i < 70; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 380, Math.random() < 0.7 ? '#6b0d0d' : '#9ccc65', 0.9);
        for (let i = 0; i < 6; i++) splat(f.x + (Math.random() - 0.5) * 120, f.y + (Math.random() - 0.5) * 120, 22 + Math.random() * 20, 0.6);
        lights.push({ x: f.x, y: f.y, r: 420, life: 0.5, max: 0.5 });
        break;
      case 'msg':
        banners.push({ text: f.text, life: 4 });
        if (banners.length > 4) banners.shift();
        break;
    }
  }
}

function spawnParticle(x, y, a, sp, color, life) {
  particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, color, life, max: life });
}

function splat(x, y, size, alpha) {
  if (!ground) return;
  const g = ground.getContext('2d');
  g.fillStyle = `rgba(95, 8, 8, ${alpha})`;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.arc(x + (Math.random() - 0.5) * size * 1.4, y + (Math.random() - 0.5) * size * 1.4, size * (0.3 + Math.random() * 0.5), 0, 6.28);
    g.fill();
  }
}

// ---------------- flamethrower fire ----------------
// Client-side flame particles. They follow the same physics as the server's flame
// hitboxes (700 px/s, drag 0.965 per tick, ~0.6 s) so what you see is what burns.
const flames = [];   // { x, y, vx, vy, age, life, size, grow, seed, kind: 'f' | 's' }
const FLAME_DRAG = Math.pow(0.965, 30); // per second
const FLAME_PALETTE = [
  [0, 120, 160, 255], [0.06, 255, 235, 170], [0.2, 255, 190, 70], [0.4, 255, 125, 25],
  [0.6, 225, 70, 10], [0.8, 150, 32, 6], [1, 60, 12, 4],
];
const FLAME_STAGES = 28;
let flameSprites = null, smokeSprite = null;

function paletteAt(a) {
  for (let i = 1; i < FLAME_PALETTE.length; i++) {
    const [t1, ...c1] = FLAME_PALETTE[i];
    const [t0, ...c0] = FLAME_PALETTE[i - 1];
    if (a <= t1) { const k = (a - t0) / (t1 - t0); return c0.map((v, j) => Math.round(v + (c1[j] - v) * k)); }
  }
  return FLAME_PALETTE[FLAME_PALETTE.length - 1].slice(1);
}

function buildFlameSprites() {
  flameSprites = [];
  for (let i = 0; i < FLAME_STAGES; i++) {
    const [r, g, b] = paletteAt(i / (FLAME_STAGES - 1));
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${r},${g},${b},0.9)`);
    gr.addColorStop(0.3, `rgba(${r},${g},${b},0.5)`);
    gr.addColorStop(0.65, `rgba(${r},${g},${b},0.12)`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    flameSprites.push(c);
  }
  smokeSprite = document.createElement('canvas');
  smokeSprite.width = smokeSprite.height = 64;
  const x = smokeSprite.getContext('2d');
  const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(40,36,34,0.55)');
  gr.addColorStop(0.6, 'rgba(30,28,26,0.25)');
  gr.addColorStop(1, 'rgba(20,20,20,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
}

function flameSolid(x, y) {
  if (!map) return false;
  if (x < 0 || y < 0 || x > map.w || y > map.h) return true;
  for (const o of map.obstacles) if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true;
  for (const o of map.wall) if (x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.h) return true;
  const d = map.door;
  if (snap && !snap.gate && x > d.x && x < d.x + d.w && y > d.y && y < d.y + d.h) return true;
  return false;
}

function spawnFlameStream(px, py, a) {
  const nx = px + Math.cos(a) * 36, ny = py + Math.sin(a) * 36;   // nozzle tip
  for (let i = 0; i < 8; i++) {
    // bell-shaped spread: most fire in the middle of the stream
    const spread = ((Math.random() + Math.random() + Math.random()) / 3 - 0.5) * 0.42;
    const sp = 700 * (0.78 + Math.random() * 0.36);
    flames.push({
      x: nx, y: ny, vx: Math.cos(a + spread) * sp, vy: Math.sin(a + spread) * sp,
      age: 0, life: 0.5 + Math.random() * 0.2, size: 5 + Math.random() * 4, grow: 32 + Math.random() * 22,
      seed: Math.random() * 100, kind: 'f',
    });
  }
  if (Math.random() < 0.5) {
    // embers flung out of the stream
    const e = a + (Math.random() - 0.5) * 0.7;
    spawnParticle(nx, ny, e, 250 + Math.random() * 350, Math.random() < 0.5 ? '#ffd180' : '#ff9100', 0.5 + Math.random() * 0.5);
  }
  if (flames.length > 1400) flames.splice(0, flames.length - 1400);
}

// Fire licking off a burning zombie: short flames drifting with a little wind.
function spawnBurnFlame(x, y, r) {
  flames.push({
    x: x + (Math.random() - 0.5) * r * 1.3, y: y + (Math.random() - 0.5) * r * 1.3,
    vx: (Math.random() - 0.5) * 30 + 12, vy: -30 - Math.random() * 40,
    age: 0, life: 0.3 + Math.random() * 0.25, size: r * 0.45, grow: r * 0.9, seed: Math.random() * 100, kind: 'f', burn: true,
  });
}

function scorch(x, y, size) {
  if (!ground) return;
  const g = ground.getContext('2d');
  g.fillStyle = 'rgba(18,12,8,0.10)';
  g.beginPath(); g.arc(x, y, size, 0, 6.28); g.fill();
}

function drawFlames(dt, t) {
  if (!flames.length) return;
  if (!flameSprites) buildFlameSprites();
  const drag = Math.pow(FLAME_DRAG, dt);
  for (let i = flames.length - 1; i >= 0; i--) {
    const f = flames[i];
    f.age += dt;
    if (f.age >= f.life) {
      if (f.kind === 'f' && !f.burn) {
        if (Math.random() < 0.5) flames.push({ x: f.x, y: f.y, vx: f.vx * 0.15 + 8, vy: f.vy * 0.15 - 20, age: 0, life: 0.9 + Math.random() * 0.6, size: 14, grow: 40, seed: f.seed, kind: 's' });
        if (Math.random() < 0.08) scorch(f.x, f.y, 6 + Math.random() * 10);
      }
      flames.splice(i, 1);
      continue;
    }
    const k = f.age / f.life;
    if (f.kind === 'f' && !f.burn) {
      // turbulence grows as the fire slows and spreads
      const px = -f.vy, py = f.vx, pl = Math.hypot(px, py) || 1;
      const sway = Math.sin(f.seed + f.age * 14) * 260 * k;
      f.vx += (px / pl) * sway * dt;
      f.vy += (py / pl) * sway * dt;
      f.vx *= drag; f.vy *= drag;
    } else if (f.kind === 's') { f.vx *= 0.98; f.vy *= 0.98; }
    const nx = f.x + f.vx * dt, ny = f.y + f.vy * dt;
    if (f.kind === 'f' && !f.burn && flameSolid(nx, ny)) {
      // splash against walls: stop, spread sideways along the surface, scorch it
      const hitX = flameSolid(nx, f.y), hitY = flameSolid(f.x, ny);
      if (hitX) f.vx = -f.vx * 0.1; else f.vx *= 0.6;
      if (hitY) f.vy = -f.vy * 0.1; else f.vy *= 0.6;
      if (!hitX && !hitY) { f.vx = -f.vx * 0.1; f.vy = -f.vy * 0.1; }
      if (hitX) f.vy += (Math.random() - 0.5) * 300;
      if (hitY) f.vx += (Math.random() - 0.5) * 300;
      f.grow *= 1.1;
      if (Math.random() < 0.05) scorch(f.x, f.y, 8 + Math.random() * 8);
    } else { f.x = nx; f.y = ny; }
  }
  // smoke first (normal blending), then fire on top (additive)
  for (const f of flames) {
    if (f.kind !== 's') continue;
    const k = f.age / f.life;
    const s = f.size + f.grow * k;
    ctx.globalAlpha = (1 - k) * 0.7;
    ctx.drawImage(smokeSprite, f.x - s, f.y - s, s * 2, s * 2);
  }
  ctx.globalAlpha = 1;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const f of flames) {
    if (f.kind !== 'f') continue;
    const k = f.age / f.life;
    const flick = 0.82 + Math.random() * 0.36;
    const s = (f.size + f.grow * Math.pow(k, 0.7)) * flick;
    const stage = Math.min(FLAME_STAGES - 1, Math.floor(k * FLAME_STAGES));
    ctx.globalAlpha = Math.pow(1 - k, 0.7) * (f.burn ? 0.55 : 0.45);
    ctx.drawImage(flameSprites[stage], f.x - s, f.y - s, s * 2, s * 2);
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ---------------- floating points ----------------
// Drawn above the darkness so you can always read them.
// ---------------- perk picks ----------------
const PERK_NAME = {
  swift: 'Fleet Foot', trigger: 'Hair Trigger', deadeye: 'Hollow Points', tough: 'Thick Skin', vamp: 'Bloodthirst',
  quiet: 'Suppressor', battery: 'Long Life', medic: 'Field Medic', grit: 'Grit', scavenger: 'Scavenger', second: 'Second Wind',
};
const perk = { open: false, offer: [], sel: 0, taken: null };

function openPerkPick(offer) {
  closeKeypad();
  perk.open = true; perk.offer = offer; perk.sel = 1; perk.taken = null;
  const box = $('ppCards');
  box.classList.remove('done');
  box.replaceChildren();
  offer.forEach((o, i) => {
    const b = document.createElement('button');
    const span = (cls, text) => { const e = document.createElement('span'); e.className = cls; e.textContent = text; return e; };
    b.append(span('k', pad.active ? '' : `press ${i + 1}`), span('n', o.name), span('d', o.desc),
      span('s', o.have ? `you have ×${o.have} → ×${o.have + 1} (max ${o.max})` : o.max > 1 ? `stacks up to ×${o.max}` : ''));
    b.onclick = () => pickPerk(i);
    b.onmouseenter = () => { perk.sel = i; highlightPerk(); };
    box.append(b);
  });
  highlightPerk();
  updatePerkHint();
  $('perkpick').classList.remove('hidden');
  beep(660, 0.08, 0.08, 'triangle', 990);
}

function closePerkPick() {
  perk.open = false;
  $('perkpick').classList.add('hidden');
}

function movePerk(d) {
  if (perk.taken) return;
  perk.sel = (perk.sel + d + perk.offer.length) % perk.offer.length;
  highlightPerk();
  beep(900, 0.02, 0.04, 'square', 900);
}

function highlightPerk() {
  [...$('ppCards').children].forEach((b, i) => b.classList.toggle('sel', i === perk.sel && !perk.taken));
}

function pickPerk(i) {
  if (perk.taken || !perk.offer[i]) return;
  send({ t: 'perk', id: perk.offer[i].id });
}

function perkTaken(id) {
  perk.taken = id;
  const i = perk.offer.findIndex((o) => o.id === id);
  $('ppCards').classList.add('done');
  [...$('ppCards').children].forEach((b, j) => { b.classList.toggle('taken', j === i); b.classList.remove('sel'); });
  beep(880, 0.08, 0.1, 'triangle', 1320);
  setTimeout(() => beep(1320, 0.1, 0.08, 'triangle', 1760), 90);
  updatePerkHint();
  // close shortly after, so you can watch the escape
  setTimeout(() => { if (perk.taken === id) closePerkPick(); }, 1400);
}

let lastPerkHint = '';
function updatePerkHint() {
  if (!perk.open || !snap) return;
  const left = Math.ceil(snap.it || 0);
  const waiting = snap.p.filter((p) => p.pick).map((p) => p.n);
  const text = perk.taken
    ? (waiting.length ? `Waiting for ${waiting.join(', ')}… ${left}s` : 'Everyone is ready!')
    : `${pad.active ? `D-pad ◀ ▶ and ${pad.ps ? '✕' : 'A'} to choose` : 'Click a perk or press 1, 2 or 3'}  ·  ${left}s left (then a random pick)`;
  if (text !== lastPerkHint) { $('ppHint').textContent = text; lastPerkHint = text; }
}

// Your perks, listed bottom right during play.
function drawPerkList(list, vw, vh) {
  ctx.save();
  ctx.textAlign = 'right';
  ctx.font = 'bold 11px ui-sans-serif, system-ui';
  let y = vh - 16 - list.length * 16;
  ctx.fillStyle = '#9ccc65';
  ctx.fillText('PERKS', vw - 16, y);
  ctx.font = '12px ui-sans-serif, system-ui';
  for (const [id, n] of list) {
    y += 16;
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(`${PERK_NAME[id] || id}${n > 1 ? ' ×' + n : ''}`, vw - 16, y);
  }
  ctx.restore();
}

// ---------------- pings ----------------
// Mark a spot for the team. It snaps to the thing you pointed at, but only things
// you can actually see or have spotted: pinging can't be used to find hidden keys.
const pings = [];   // { id, x, y, kind, label, color, life, max }
const PING_LOOK = {
  go: ['#e0e0e0', 'GO HERE'], key: ['#ffd54f', 'KEY'], loot: ['#d7a04a', 'LOOT'], item: ['#90caf9', 'ITEM'],
  zombie: ['#ff5252', 'ZOMBIE!'], boss: ['#ff1744', 'BOSS!'], gate: ['#76ff03', 'GATE'],
  help: ['#ff80ab', 'HELP!'], revive: ['#ff80ab', 'REVIVE'],
};
const ITEM_NAME = { med: 'MED KIT', ammo: 'AMMO', armor: 'ARMOR', battery: 'BATTERY', beam: 'WIDE BEAM' };

function pingAt(source) {
  const mine = me(), v = pview.get(myId);
  if (!mine || !v || !snap || mine.es) return;
  if (mine.dn) { send({ t: 'ping', x: v.x, y: v.y, kind: 'help', label: 'HELP!' }); return; }
  // where you're pointing: the cursor, or ahead along your aim on a controller
  let px, py;
  if (source === 'mouse' && aimSource !== 'pad') {
    px = mouse.x + cam.x; py = mouse.y + cam.y;
  } else {
    const a = aimSource === 'pad' && pad.active ? pad.aim : mine.a;
    px = v.x + Math.cos(a) * 320; py = v.y + Math.sin(a) * 320;
  }
  const d = Math.hypot(px - v.x, py - v.y);
  if (d > 900) { px = v.x + (px - v.x) * 900 / d; py = v.y + (py - v.y) * 900 / d; }
  // candidates you can see: spotted items/keys, zombies inside your light, teammates, the gate
  const cands = [];
  for (const it of seen.values()) {
    if (it.kind === 'key') cands.push({ x: it.x, y: it.y, kind: 'key', label: it.o === null ? 'THE KEY' : 'KEY' });
    else if (it.kind === 'crate') cands.push({ x: it.x, y: it.y, kind: 'loot', label: 'LOOT' });
    else cands.push({ x: it.x, y: it.y, kind: 'item', label: ITEM_NAME[it.kind] || WNAME[it.kind] || 'ITEM' });
  }
  for (const z of snap.z) {
    const zv = zview.get(z[0]); if (!zv) continue;
    if (Math.hypot(zv.x - v.x, zv.y - v.y) > (mine.lo ? 600 : 200)) continue;
    cands.push({ x: zv.x, y: zv.y, kind: z[1] === 3 ? 'boss' : 'zombie', label: z[1] === 3 ? 'BOSS!' : z[1] === 2 ? 'BRUTE!' : 'ZOMBIE!', track: z[0] });
  }
  for (const p of snap.p) {
    if (p.id === myId || !p.dn) continue;
    const pv = pview.get(p.id); if (pv) cands.push({ x: pv.x, y: pv.y, kind: 'revive', label: `REVIVE ${p.n.toUpperCase()}`.slice(0, 18) });
  }
  if (explored) cands.push({ x: map.keypad.x, y: map.keypad.y, kind: 'gate', label: 'GATE' });
  let best = null, bestD = source === 'mouse' && aimSource !== 'pad' ? 70 : 140;
  for (const c of cands) {
    const cd = Math.hypot(c.x - px, c.y - py);
    if (cd < bestD) { best = c; bestD = cd; }
  }
  const tgt = best || { x: px, y: py, kind: 'go', label: 'GO HERE' };
  send({ t: 'ping', x: tgt.x, y: tgt.y, kind: tgt.kind, label: tgt.label });
}

function addPing(f) {
  const who = snap && snap.p.find((p) => p.id === f.id);
  const [kc, kl] = PING_LOOK[f.kind] || PING_LOOK.go;
  // one active ping per player per spot type: replace their older ones beyond 3
  const theirs = pings.filter((q) => q.id === f.id);
  if (theirs.length >= 3) pings.splice(pings.indexOf(theirs[0]), 1);
  pings.push({ id: f.id, x: f.x, y: f.y, kind: f.kind, label: f.label || kl, color: kc, who: who ? who.n : '', pc: who ? who.c : '#fff', life: 8, max: 8 });
  const danger = f.kind === 'zombie' || f.kind === 'boss' || f.kind === 'help';
  beep(danger ? 520 : 1320, 0.07, 0.09, 'triangle', danger ? 260 : 900);
  setTimeout(() => beep(danger ? 420 : 1760, 0.06, 0.07, 'triangle', danger ? 200 : 1200), 80);
}

function drawPings(dt, sx, sy, vw, vh, t) {
  const v = pview.get(myId);
  for (let i = pings.length - 1; i >= 0; i--) {
    const q = pings[i];
    q.life -= dt;
    if (q.life <= 0) { pings.splice(i, 1); continue; }
    const fade = Math.min(1, q.life / 1.2);
    const x = q.x - cam.x + sx, y = q.y - cam.y + sy;
    const onScreen = x > 30 && y > 30 && x < vw - 30 && y < vh - 30;
    ctx.save();
    ctx.globalAlpha = fade;
    if (onScreen) {
      // pulsing ring on the spot + a diamond marker above it with the label
      const k = (t * 1.2 + i * 0.3) % 1;
      ctx.strokeStyle = q.color; ctx.lineWidth = 2;
      ctx.globalAlpha = fade * (1 - k);
      ctx.beginPath(); ctx.arc(x, y, 10 + k * 34, 0, 6.28); ctx.stroke();
      ctx.globalAlpha = fade;
      const my = y - 34 + Math.sin(t * 4) * 2;
      ctx.fillStyle = q.color; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, my - 9); ctx.lineTo(x + 8, my); ctx.lineTo(x, my + 9); ctx.lineTo(x - 8, my); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, my + 9); ctx.lineTo(x, y - 6); ctx.strokeStyle = q.color; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.font = 'bold 12px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const dist = v ? `  ${Math.round(Math.hypot(q.x - v.x, q.y - v.y) / 10)}m` : '';
      ctx.strokeText(q.label + dist, x, my - 15); ctx.fillStyle = q.color; ctx.fillText(q.label + dist, x, my - 15);
      ctx.font = '10px ui-sans-serif, system-ui';
      ctx.strokeText(q.who, x, my - 28); ctx.fillStyle = q.pc; ctx.fillText(q.who, x, my - 28);
    } else {
      // off screen: an arrow on the screen edge pointing at it
      const cx = vw / 2, cy = vh / 2, ang = Math.atan2(y - cy, x - cx);
      // slide out from the center until we hit the screen margin
      const reach = Math.min((vw / 2 - 40) / Math.max(1e-6, Math.abs(Math.cos(ang))), (vh / 2 - 60) / Math.max(1e-6, Math.abs(Math.sin(ang))));
      const ax = cx + Math.cos(ang) * reach, ay = cy + Math.sin(ang) * reach;
      ctx.translate(ax, ay); ctx.rotate(ang);
      ctx.fillStyle = q.color; ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-6, -8); ctx.lineTo(-6, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.rotate(-ang);
      ctx.font = 'bold 11px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
      const tx = -Math.cos(ang) * 30, ty = -Math.sin(ang) * 22 + 4;
      const dist = v ? ` ${Math.round(Math.hypot(q.x - v.x, q.y - v.y) / 10)}m` : '';
      ctx.lineWidth = 3; ctx.strokeText(q.label + dist, tx, ty); ctx.fillText(q.label + dist, tx, ty);
    }
    ctx.restore();
  }
}

function drawFloaters(dt, sx, sy) {
  ctx.textAlign = 'center';
  for (let i = floaters.length - 1; i >= 0; i--) {
    const f = floaters[i];
    f.life -= dt;
    if (f.life <= 0) { floaters.splice(i, 1); continue; }
    f.y -= dt * (f.big ? 22 : 40);
    const k = f.life / f.max;
    const x = f.x - cam.x + sx, y = f.y - cam.y + sy;
    const pop = 1 + Math.max(0, k - 0.8) * 2;      // little pop when it appears
    ctx.globalAlpha = Math.min(1, k * 2.5) * (f.mine ? 1 : 0.6);
    ctx.font = `bold ${Math.round((f.big ? 22 : f.mine ? 15 : 12) * pop)}px ui-sans-serif, system-ui`;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(f.text, x, y);
    ctx.fillStyle = f.big ? '#ffd54f' : f.color;
    ctx.fillText(f.text, x, y);
  }
  ctx.globalAlpha = 1;
}

// ---------------- minimap ----------------
// Starts black. Wherever you walk gets drawn in, and items you spot are marked
// on it and listed underneath until someone takes them.
const MM_CELL = 20, SEE_R = 230;
let explored = null, mmBase = null, mmTmp = null;
let revealAll = false;    // set by the rare map loot: every item and key shows until the level ends
const seen = new Map();   // 'pk12' | 'cr3' | 'k1' -> { kind, x, y, c?, o? }

const MM_COLOR = {
  building: '#6b7280', car: '#4b5563', crate: '#7a6440',
  ward: '#9aa5a0', bed: '#c9d1d4', cabinet: '#6f7b84',
  train: '#7c838c', pillar: '#555a62', bench: '#7a5838', turnstile: '#9aa0a6',
  tree: '#2c5a31', rock: '#62676a', log: '#6b4a2a',
};
function resetMinimap() {
  explored = document.createElement('canvas');
  explored.width = Math.ceil(map.w / MM_CELL); explored.height = Math.ceil(map.h / MM_CELL);
  seen.clear();
  revealAll = false;
  // the map as it would look fully explored, at 1/8 scale
  mmBase = document.createElement('canvas');
  mmBase.width = Math.ceil(map.w / 8); mmBase.height = Math.ceil(map.h / 8);
  const g = mmBase.getContext('2d');
  g.scale(1 / 8, 1 / 8);
  g.fillStyle = '#2c3a2a'; g.fillRect(0, 0, map.w, map.h);
  g.fillStyle = 'rgba(118,255,3,0.12)'; g.fillRect(map.exitZone.x, map.exitZone.y, map.exitZone.w, map.exitZone.h);
  for (const o of map.obstacles) {
    g.fillStyle = MM_COLOR[o.kind] || '#7a6440';
    g.fillRect(o.x, o.y, o.w, o.h);
  }
  g.fillStyle = '#9aa3ad';
  for (const r of map.wall) g.fillRect(r.x, r.y, r.w, r.h);
  g.fillStyle = '#e53935'; g.fillRect(map.door.x, map.door.y, map.door.w, map.door.h);
  g.fillStyle = '#76ff03'; g.beginPath(); g.arc(map.keypad.x, map.keypad.y, 45, 0, 6.28); g.fill();
}

function updateExploration() {
  const v = pview.get(myId);
  const mine = me();
  if (!v || !explored || !mine || mine.dd) return;
  const e = explored.getContext('2d');
  const cx = v.x / MM_CELL, cy = v.y / MM_CELL, r = SEE_R / MM_CELL;
  const gr = e.createRadialGradient(cx, cy, 0, cx, cy, r);
  gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(0.7, 'rgba(255,255,255,0.3)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  e.fillStyle = gr; e.beginPath(); e.arc(cx, cy, r, 0, 6.28); e.fill();

  const near = (x, y) => revealAll || Math.hypot(x - v.x, y - v.y) < SEE_R;
  const live = new Set();
  for (const [id, kind, x, y] of snap.pk) { live.add('pk' + id); if (near(x, y)) seen.set('pk' + id, { kind, x, y }); }
  for (const [id, x, y] of snap.cr) { live.add('cr' + id); if (near(x, y)) seen.set('cr' + id, { kind: 'crate', x, y }); }
  for (const k of snap.keys) {
    if (k.e || k.eat || k.cr !== null) continue;
    live.add('k' + k.id);
    if (near(k.x, k.y)) seen.set('k' + k.id, { kind: 'key', x: k.x, y: k.y, c: k.c, o: k.o });
    else if (seen.has('k' + k.id)) Object.assign(seen.get('k' + k.id), { x: k.x, y: k.y });
  }
  for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);   // taken, opened or eaten
}

const FOUND_LABEL = { crate: 'Loot crate', med: 'Med kit', ammo: 'Ammo', armor: 'Armor', beam: 'Wide beam', battery: 'Battery' };
const FOUND_COLOR = { crate: '#c9a227', med: '#ff5252', ammo: '#ffca28', armor: '#90a4ae', beam: '#fff59d', battery: '#76ff03' };

function drawMinimap(vw) {
  if (!explored || !mmBase) return;
  const W = Math.min(240, Math.round(vw * 0.22)), H = Math.round(W * map.h / map.w);
  const x0 = vw - W - 16, y0 = 58;
  const sx = (x) => x0 + (x / map.w) * W, sy = (y) => y0 + (y / map.h) * H;
  if (!mmTmp) mmTmp = document.createElement('canvas');
  if (mmTmp.width !== W || mmTmp.height !== H) { mmTmp.width = W; mmTmp.height = H; }
  const m = mmTmp.getContext('2d');
  m.globalCompositeOperation = 'source-over';
  m.clearRect(0, 0, W, H);
  m.drawImage(mmBase, 0, 0, W, H);
  m.globalCompositeOperation = 'destination-in';
  m.imageSmoothingEnabled = true;
  m.drawImage(explored, 0, 0, W, H);

  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(x0 - 3, y0 - 3, W + 6, H + 6);
  ctx.drawImage(mmTmp, x0, y0);

  // spotted items
  for (const it of seen.values()) {
    const x = sx(it.x), y = sy(it.y);
    if (it.kind === 'key') {
      ctx.fillStyle = it.c; ctx.strokeStyle = '#fff'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, y - 5); ctx.lineTo(x + 4, y); ctx.lineTo(x, y + 5); ctx.lineTo(x - 4, y); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.fillStyle = FOUND_COLOR[it.kind] || '#90caf9';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    }
  }
  // pings
  for (const q of pings) {
    const pulse = 3 + (Math.sin(performance.now() / 120) + 1) * 2;
    ctx.strokeStyle = q.color; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(sx(q.x), sy(q.y), pulse, 0, 6.28); ctx.stroke();
    ctx.fillStyle = q.color; ctx.fillRect(sx(q.x) - 1.5, sy(q.y) - 1.5, 3, 3);
  }
  // teammates, then you (arrow facing your aim)
  for (const p of snap.p) {
    if (p.id === myId) continue;
    const v = pview.get(p.id); if (!v) continue;
    ctx.fillStyle = p.dn || p.dd ? '#777' : p.c;
    ctx.beginPath(); ctx.arc(sx(v.x), sy(v.y), 3, 0, 6.28); ctx.fill();
  }
  const v = pview.get(myId), mine = me();
  if (v && mine) {
    ctx.save();
    ctx.translate(sx(v.x), sy(v.y));
    ctx.rotate(v.aim ?? mine.a ?? 0);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-2, 0); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.25)'; ctx.lineWidth = 1;
  ctx.strokeRect(x0 - 0.5, y0 - 0.5, W + 1, H + 1);

  // found list
  const counts = new Map();
  for (const it of seen.values()) {
    let label, color;
    if (it.kind === 'key') {
      const owner = snap.p.find((p) => p.id === it.o);
      label = it.o === null ? 'THE KEY' : it.o === myId ? 'YOUR KEY' : `${owner ? owner.n : 'Lost'}'s key`;
      color = it.c;
    } else {
      label = FOUND_LABEL[it.kind] || WNAME[it.kind] || it.kind;
      color = FOUND_COLOR[it.kind] || '#90caf9';
    }
    const c = counts.get(label) || { n: 0, color };
    c.n++; counts.set(label, c);
  }
  let y = y0 + H + 20;
  ctx.textAlign = 'left';
  ctx.font = 'bold 11px ui-sans-serif, system-ui';
  ctx.fillStyle = '#9aa596';
  ctx.fillText(counts.size ? (revealAll ? 'WHOLE MAP' : 'FOUND') : 'FOUND: nothing yet, explore!', x0, y);
  ctx.font = '12px ui-sans-serif, system-ui';
  for (const [label, c] of counts) {
    y += 17;
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x0 - 3, y - 12, W + 6, 16);
    ctx.fillStyle = c.color; ctx.fillRect(x0 + 2, y - 7, 6, 6);
    ctx.fillStyle = '#eee';
    ctx.fillText(c.n > 1 ? `${label} ×${c.n}` : label, x0 + 14, y);
  }
}

// ---------------- world rendering ----------------
function seeded(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildGround() {
  ground = document.createElement('canvas');
  ground.width = map.w; ground.height = map.h;
  const g = ground.getContext('2d');
  const rnd = seeded(map.seed);
  const theme = map.theme || 'city';
  const blot = (n, colors, minR, maxR) => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colors[Math.floor(rnd() * colors.length)];
      g.beginPath();
      g.ellipse(rnd() * map.w, rnd() * map.h, minR + rnd() * maxR, minR * 0.7 + rnd() * maxR * 0.7, rnd() * 3, 0, 6.28);
      g.fill();
    }
  };
  const grid = (step, color, w = 2) => {
    g.strokeStyle = color; g.lineWidth = w;
    for (let x = 0; x < map.w; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, map.h); g.stroke(); }
    for (let y = 0; y < map.h; y += step) { g.beginPath(); g.moveTo(0, y); g.lineTo(map.w, y); g.stroke(); }
  };
  const ez = map.exitZone;
  if (theme === 'hospital') {
    // grimy pale-green linoleum tiles, stains and spilled paperwork
    g.fillStyle = '#3a453f'; g.fillRect(0, 0, map.w, map.h);
    for (let x = 0; x < map.w; x += 50) for (let y = 0; y < map.h; y += 50) {
      if (rnd() < 0.35) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(x, y, 50, 50); }
    }
    grid(50, 'rgba(0,0,0,0.18)', 1);
    blot(160, ['rgba(60,20,15,0.12)', 'rgba(20,25,20,0.18)', 'rgba(120,130,90,0.06)'], 10, 50);
    g.fillStyle = 'rgba(220,220,210,0.10)';
    for (let i = 0; i < 120; i++) { g.save(); g.translate(rnd() * map.w, rnd() * map.h); g.rotate(rnd() * 3); g.fillRect(-6, -8, 12, 16); g.restore(); }
    // ambulance bay beyond the exit doors
    g.fillStyle = '#2c3030'; g.fillRect(ez.x, ez.y, ez.w, ez.h);
    g.strokeStyle = 'rgba(255,255,255,0.18)'; g.lineWidth = 4;
    for (let y = 60; y < map.h; y += 160) g.strokeRect(ez.x + 40, y, ez.w - 80, 110);
    g.fillStyle = 'rgba(229,57,53,0.25)';
    g.fillRect(ez.x + ez.w / 2 - 30, map.h / 2 - 8, 60, 16); g.fillRect(ez.x + ez.w / 2 - 8, map.h / 2 - 30, 16, 60);
  } else if (theme === 'subway') {
    // dark concrete platform, yellow safety lines along the train tracks
    g.fillStyle = '#23252a'; g.fillRect(0, 0, map.w, map.h);
    blot(400, ['rgba(255,255,255,0.025)', 'rgba(0,0,0,0.18)', 'rgba(70,60,40,0.08)'], 15, 80);
    grid(200, 'rgba(255,255,255,0.03)', 2);
    for (const ty of map.tracks || []) {
      g.fillStyle = '#16171a'; g.fillRect(0, ty - 55, map.gateX, 110);         // track bed
      g.fillStyle = 'rgba(255,214,0,0.55)';
      g.fillRect(0, ty - 62, map.gateX, 6); g.fillRect(0, ty + 56, map.gateX, 6); // platform edges
      g.fillStyle = '#3a2c22';
      for (let x = 0; x < map.gateX; x += 34) g.fillRect(x, ty - 42, 12, 84);    // sleepers
      g.fillStyle = '#8d9096';
      g.fillRect(0, ty - 26, map.gateX, 4); g.fillRect(0, ty + 22, map.gateX, 4); // rails
    }
    // stairway up to the street
    g.fillStyle = '#2b2d31'; g.fillRect(ez.x, ez.y, ez.w, ez.h);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = ez.x + 20; x < ez.x + ez.w; x += 26) g.fillRect(x, 0, 10, map.h);
  } else if (theme === 'forest') {
    // dark grass, mud patches and fallen leaves
    g.fillStyle = '#18231a'; g.fillRect(0, 0, map.w, map.h);
    blot(600, ['rgba(40,60,30,0.25)', 'rgba(10,15,10,0.3)', 'rgba(60,45,25,0.18)'], 20, 100);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = ['rgba(120,80,30,0.35)', 'rgba(90,110,40,0.3)', 'rgba(140,60,20,0.3)'][Math.floor(rnd() * 3)];
      g.save(); g.translate(rnd() * map.w, rnd() * map.h); g.rotate(rnd() * 6);
      g.beginPath(); g.ellipse(0, 0, 4, 2, 0, 0, 6.28); g.fill(); g.restore();
    }
    // dirt trail beyond the fence
    g.fillStyle = '#2b2419'; g.fillRect(ez.x, ez.y, ez.w, ez.h);
    blot(60, ['rgba(70,55,35,0.4)'], 15, 40);
  } else {
    g.fillStyle = '#20251f';
    g.fillRect(0, 0, map.w, map.h);
    blot(500, ['rgba(60,70,45,0.12)', 'rgba(10,12,10,0.15)'], 20, 90);
    grid(100, 'rgba(255,255,255,0.025)');
    // escape zone: road beyond the wall
    g.fillStyle = '#262b2a';
    g.fillRect(ez.x, ez.y, ez.w, ez.h);
    g.strokeStyle = 'rgba(255,235,59,0.35)';
    g.setLineDash([40, 30]);
    g.lineWidth = 6;
    g.beginPath(); g.moveTo(ez.x + ez.w / 2, 0); g.lineTo(ez.x + ez.w / 2, map.h); g.stroke();
    g.setLineDash([]);
  }
  // shadows under obstacles
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (const o of map.obstacles) {
    if (o.kind === 'tree' || o.kind === 'rock') {
      // round things cast round shadows
      g.beginPath(); g.ellipse(o.x + o.w / 2 + 8, o.y + o.h / 2 + 10, o.w / 2 + 4, o.h / 2 + 4, 0, 0, 6.28); g.fill();
    } else g.fillRect(o.x + 8, o.y + 10, o.w, o.h);
  }
}

function drawObstacle(o) {
  if (o.kind === 'building') {
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#383d46';
    ctx.fillRect(o.x + 8, o.y + 8, o.w - 16, o.h - 16);
    ctx.strokeStyle = '#1a1d22';
    ctx.lineWidth = 3;
    ctx.strokeRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#2a2e35'; // rooftop vents
    ctx.fillRect(o.x + o.w * 0.2, o.y + o.h * 0.25, 22, 22);
    ctx.fillRect(o.x + o.w * 0.65, o.y + o.h * 0.6, 30, 16);
  } else if (o.kind === 'ward') {
    // hospital room seen from above: wall outline, floor, beds, a curtain
    ctx.fillStyle = '#b8c2bc'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#56635c'; ctx.fillRect(o.x + 8, o.y + 8, o.w - 16, o.h - 16);
    ctx.fillStyle = '#d9e0dc';
    const beds = Math.max(1, Math.floor((o.w - 30) / 60));
    for (let i = 0; i < beds; i++) {
      const bx = o.x + 20 + i * ((o.w - 40) / beds);
      ctx.fillRect(bx, o.y + 18, 34, 58);
      ctx.fillStyle = '#9fb9c9'; ctx.fillRect(bx + 4, o.y + 22, 26, 12); ctx.fillStyle = '#d9e0dc';
    }
    ctx.fillStyle = 'rgba(90,140,130,0.6)'; ctx.fillRect(o.x + 8, o.y + o.h * 0.6, o.w - 16, 5);
    ctx.fillStyle = 'rgba(120,20,20,0.35)';
    ctx.beginPath(); ctx.ellipse(o.x + o.w * 0.6, o.y + o.h * 0.75, 22, 12, 0.4, 0, 6.28); ctx.fill();
  } else if (o.kind === 'bed') {
    ctx.fillStyle = '#8a939a'; roundRect(o.x, o.y, o.w, o.h, 4); ctx.fill();
    ctx.fillStyle = '#d7dde0';
    roundRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8, 3); ctx.fill();
    ctx.fillStyle = '#a9c7d8';
    if (o.h > o.w) ctx.fillRect(o.x + 6, o.y + 6, o.w - 12, 14); else ctx.fillRect(o.x + 6, o.y + 6, 14, o.h - 12);
    ctx.fillStyle = 'rgba(130,20,20,0.5)';
    ctx.beginPath(); ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2 + 6, 8, 6, 0, 0, 6.28); ctx.fill();
  } else if (o.kind === 'cabinet') {
    ctx.fillStyle = '#6f7b84'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = '#4a545b'; ctx.lineWidth = 2; ctx.strokeRect(o.x + 1, o.y + 1, o.w - 2, o.h - 2);
    ctx.fillStyle = '#c62828'; ctx.fillRect(o.x + o.w / 2 - 6, o.y + o.h / 2 - 2, 12, 4); ctx.fillRect(o.x + o.w / 2 - 2, o.y + o.h / 2 - 6, 4, 12);
  } else if (o.kind === 'train') {
    // subway car roof: ribbed metal, AC units, a stripe
    ctx.fillStyle = '#7c838c'; roundRect(o.x, o.y, o.w, o.h, 10); ctx.fill();
    ctx.fillStyle = '#5c636b';
    for (let x = o.x + 14; x < o.x + o.w - 10; x += 18) ctx.fillRect(x, o.y + 6, 3, o.h - 12);
    ctx.fillStyle = '#9aa2ab';
    for (let x = o.x + 40; x < o.x + o.w - 60; x += 110) ctx.fillRect(x, o.y + o.h / 2 - 14, 46, 28);
    ctx.fillStyle = '#1565c0'; ctx.fillRect(o.x + 6, o.y + 3, o.w - 12, 4); ctx.fillRect(o.x + 6, o.y + o.h - 7, o.w - 12, 4);
  } else if (o.kind === 'pillar') {
    ctx.fillStyle = '#4b4f57'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#5d626b'; ctx.fillRect(o.x + 5, o.y + 5, o.w - 10, o.h - 10);
    ctx.fillStyle = 'rgba(255,214,0,0.6)'; ctx.fillRect(o.x, o.y + o.h - 6, o.w, 6);
  } else if (o.kind === 'bench') {
    ctx.fillStyle = '#5a3f2a'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#7a5838';
    for (let y = o.y + 3; y < o.y + o.h - 2; y += 7) ctx.fillRect(o.x + 3, y, o.w - 6, 4);
  } else if (o.kind === 'turnstile') {
    ctx.fillStyle = '#9aa0a6'; ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.fillStyle = '#5f656b'; ctx.fillRect(o.x + 4, o.y + 4, o.w - 8, o.h - 8);
    ctx.fillStyle = '#e53935'; ctx.fillRect(o.x + o.w / 2 - 3, o.y + 6, 6, 6);
  } else if (o.kind === 'tree') {
    // canopy from above: layered leaf clumps around a dark core
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2, r = Math.min(o.w, o.h) / 2 + 6;
    const tr = seeded(Math.round(o.x * 7 + o.y));
    ctx.fillStyle = '#16301c';
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 6.28); ctx.fill();
    for (let i = 0; i < 7; i++) {
      const a = tr() * 6.28, d = tr() * r * 0.55;
      ctx.fillStyle = ['#1f4226', '#24502c', '#2c5a31'][i % 3];
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (0.35 + tr() * 0.3), 0, 6.28); ctx.fill();
    }
    ctx.fillStyle = 'rgba(120,160,80,0.18)';
    ctx.beginPath(); ctx.arc(cx - r * 0.25, cy - r * 0.3, r * 0.35, 0, 6.28); ctx.fill();
  } else if (o.kind === 'rock') {
    const tr = seeded(Math.round(o.x * 3 + o.y * 5));
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    ctx.fillStyle = '#4d5150';
    ctx.beginPath();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.28, rr = 0.8 + tr() * 0.25;
      const px = cx + Math.cos(a) * o.w / 2 * rr, py = cy + Math.sin(a) * o.h / 2 * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#62676a';
    ctx.beginPath(); ctx.ellipse(cx - o.w * 0.12, cy - o.h * 0.15, o.w * 0.25, o.h * 0.18, -0.4, 0, 6.28); ctx.fill();
    ctx.fillStyle = 'rgba(80,120,60,0.35)';
    ctx.beginPath(); ctx.ellipse(cx + o.w * 0.15, cy + o.h * 0.2, o.w * 0.18, o.h * 0.1, 0.3, 0, 6.28); ctx.fill();
  } else if (o.kind === 'log') {
    const horiz = o.w > o.h;
    ctx.fillStyle = '#4a3220'; roundRect(o.x, o.y, o.w, o.h, Math.min(o.w, o.h) / 2); ctx.fill();
    ctx.strokeStyle = '#33230f'; ctx.lineWidth = 2;
    for (let i = 1; i < 5; i++) {
      ctx.beginPath();
      if (horiz) { ctx.moveTo(o.x + 10, o.y + (o.h * i) / 5); ctx.lineTo(o.x + o.w - 10, o.y + (o.h * i) / 5); }
      else { ctx.moveTo(o.x + (o.w * i) / 5, o.y + 10); ctx.lineTo(o.x + (o.w * i) / 5, o.y + o.h - 10); }
      ctx.stroke();
    }
    ctx.fillStyle = '#a07a4a';
    const ex = horiz ? o.x + o.w - o.h / 2 : o.x + o.w / 2, ey = horiz ? o.y + o.h / 2 : o.y + o.h - o.w / 2;
    ctx.beginPath(); ctx.arc(ex, ey, Math.min(o.w, o.h) / 2 - 2, 0, 6.28); ctx.fill();
    ctx.strokeStyle = '#6d5230'; ctx.beginPath(); ctx.arc(ex, ey, Math.min(o.w, o.h) / 4, 0, 6.28); ctx.stroke();
  } else if (o.kind === 'car') {
    ctx.fillStyle = '#4a2f2a';
    roundRect(o.x, o.y, o.w, o.h, 10); ctx.fill();
    ctx.fillStyle = '#1e2a33';
    roundRect(o.x + o.w * 0.2, o.y + o.h * 0.2, o.w * 0.6, o.h * 0.6, 6); ctx.fill();
  } else {
    ctx.fillStyle = '#5b4630';
    ctx.fillRect(o.x, o.y, o.w, o.h);
    ctx.strokeStyle = '#3a2c1d';
    ctx.lineWidth = 3;
    ctx.strokeRect(o.x + 1.5, o.y + 1.5, o.w - 3, o.h - 3);
    ctx.beginPath();
    ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + o.w, o.y + o.h);
    ctx.moveTo(o.x + o.w, o.y); ctx.lineTo(o.x, o.y + o.h);
    ctx.stroke();
  }
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const WALL_LOOK = {
  city: ['#3b3f45', '#2b2e33'], hospital: ['#a9b3ad', '#7f8a84'],
  subway: ['#5a6068', '#e8e2d0'], forest: ['#4a3622', '#2e2114'],
};
function drawGate(t) {
  const [wallC, lineC] = WALL_LOOK[map.theme] || WALL_LOOK.city;
  ctx.fillStyle = wallC;
  for (const r of map.wall) ctx.fillRect(r.x, r.y, r.w, r.h);
  ctx.fillStyle = lineC;
  // brick courses, tiles or fence planks depending on the setting
  const step = map.theme === 'forest' ? 18 : map.theme === 'subway' ? 20 : 40;
  for (const r of map.wall) for (let y = r.y; y < r.y + r.h; y += step) ctx.fillRect(r.x, y, r.w, map.theme === 'subway' ? 1 : 3);
  const d = map.door;
  if (!snap.gate) {
    ctx.fillStyle = '#6d1f1f';
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.fillStyle = '#ffca28';
    for (let y = d.y; y < d.y + d.h; y += 30) ctx.fillRect(d.x, y, d.w, 12);
  } else {
    ctx.fillStyle = 'rgba(118,255,3,0.15)';
    ctx.fillRect(d.x - 20, d.y, d.w + 40, d.h);
  }
  // keypad
  const k = map.keypad;
  ctx.fillStyle = '#1b1f1c';
  roundRect(k.x - 16, k.y - 22, 32, 44, 5); ctx.fill();
  ctx.fillStyle = snap.gate ? '#76ff03' : (Math.sin(t * 6) > 0 ? '#ff5252' : '#8a1f1f');
  ctx.fillRect(k.x - 10, k.y - 16, 20, 8);
  ctx.fillStyle = '#556';
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) ctx.fillRect(k.x - 10 + i * 8, k.y - 3 + j * 7, 5, 5);
  // entered code tally
  const total = snap.keys.length, done = snap.keys.filter((x) => x.e).length;
  ctx.font = 'bold 13px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#c5e1a5';
  ctx.fillText(snap.gate ? 'OPEN' : `${done}/${total} CODES`, k.x, k.y - 30);
}

function drawKey(k, t) {
  if (k.e || k.eat || k.cr !== null) return;
  const bob = Math.sin(t * 3 + k.id) * 3;
  ctx.save();
  ctx.translate(k.x, k.y + bob);
  ctx.shadowColor = k.c; ctx.shadowBlur = 18;
  ctx.fillStyle = k.c;
  roundRect(-11, -7, 22, 14, 3); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#111';
  ctx.fillRect(-7, -2, 10, 3);
  ctx.restore();
  if (k.o === myId) {
    ctx.font = 'bold 11px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText('YOUR KEY', k.x, k.y - 16 + bob);
  } else if (k.o === null) {
    ctx.font = 'bold 11px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText('THE KEY', k.x, k.y - 16 + bob);
  }
}

function drawCrate(c) {
  const [, x, y, prog] = c;
  ctx.fillStyle = '#6d5a2e';
  ctx.fillRect(x - 18, y - 14, 36, 28);
  ctx.fillStyle = '#8d7a3e';
  ctx.fillRect(x - 18, y - 14, 36, 8);
  ctx.strokeStyle = '#3e3218'; ctx.lineWidth = 2;
  ctx.strokeRect(x - 18, y - 14, 36, 28);
  ctx.fillStyle = '#ffd54f';
  ctx.fillRect(x - 3, y - 6, 6, 6);
  if (prog > 0) {
    ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(x, y, 28, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke();
  }
}

function drawPickup(pk) {
  const [, kind, x, y] = pk;
  ctx.save();
  ctx.translate(x, y);
  if (kind === 'med') {
    ctx.fillStyle = '#eee'; roundRect(-10, -10, 20, 20, 3); ctx.fill();
    ctx.fillStyle = '#e53935'; ctx.fillRect(-2.5, -7, 5, 14); ctx.fillRect(-7, -2.5, 14, 5);
  } else if (kind === 'ammo') {
    ctx.fillStyle = '#556b2f'; ctx.fillRect(-11, -8, 22, 16);
    ctx.fillStyle = '#ffca28'; for (let i = -6; i <= 6; i += 4) ctx.fillRect(i - 1, -5, 2, 8);
  } else if (kind === 'battery') {
    ctx.fillStyle = '#263238'; roundRect(-7, -11, 14, 22, 2); ctx.fill();
    ctx.fillStyle = '#b0bec5'; ctx.fillRect(-3, -14, 6, 3);
    ctx.fillStyle = '#76ff03'; ctx.fillRect(-4, -2, 8, 10);
    ctx.fillStyle = '#c6ff00'; ctx.fillRect(-4, -8, 8, 4);
  } else if (kind === 'beam') {
    // wide-beam flashlight: a chunky torch with a glowing lens
    ctx.fillStyle = '#37474f'; roundRect(-12, -5, 16, 10, 2); ctx.fill();
    ctx.fillStyle = '#546e7a';
    ctx.beginPath(); ctx.moveTo(4, -5); ctx.lineTo(11, -9); ctx.lineTo(11, 9); ctx.lineTo(4, 5); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff59d'; ctx.fillRect(10, -8, 3, 16);
    ctx.fillStyle = 'rgba(255,245,157,0.25)';
    ctx.beginPath(); ctx.moveTo(12, 0); ctx.arc(12, 0, 26, -0.6, 0.6); ctx.closePath(); ctx.fill();
  } else if (kind === 'armor') {
    ctx.fillStyle = '#607d8b';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(10, -7); ctx.lineTo(8, 6); ctx.lineTo(0, 12); ctx.lineTo(-8, 6); ctx.lineTo(-10, -7); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#b0bec5'; ctx.lineWidth = 2; ctx.stroke();
  } else {
    ctx.fillStyle = '#263238'; roundRect(-16, -7, 32, 14, 4); ctx.fill();
    ctx.strokeStyle = '#90caf9'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#90caf9'; ctx.font = 'bold 9px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
    ctx.fillText(WNAME[kind], 0, 3);
  }
  ctx.restore();
}

// Zombie looks. Each zombie gets fixed variations from its id.
const ZSKIN = ['#7d9a6a', '#8fa877', '#6f8a63', '#9aa77c', '#7a8f70'];
const ZCLOTH = ['#5a4b3c', '#3f4a5a', '#5b3a3a', '#4a5a42', '#6b6253', '#2f3540'];

function zLimb(x1, y1, x2, y2, w, fill, outline) {
  ctx.lineCap = 'round';
  ctx.strokeStyle = outline; ctx.lineWidth = w + 2.5;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  ctx.strokeStyle = fill; ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function zLegs(ph, amp, stride, spread, w, color) {
  for (const side of [-1, 1]) {
    const fx = -side * Math.sin(ph) * stride * amp;
    zLimb(0, side * spread * 0.8, fx * 0.8, side * spread, w, color, '#111');
    ellipse(fx + 1, side * spread, w * 0.9, w * 0.6, '#2a2420', '#000');
  }
}

function bossKeys(t, place) {
  // Draw the swallowed keys inside/on the boss; place(i, n) gives the local position.
  const eaten = snap.keys.filter((k) => k.eat);
  eaten.forEach((k, i) => {
    const pos = place(i, eaten.length);
    ctx.save();
    ctx.translate(pos.x, pos.y); ctx.rotate(pos.a || 0);
    ctx.shadowColor = k.c; ctx.shadowBlur = 12;
    ctx.fillStyle = k.c; ctx.fillRect(-6, -4, 12, 8);
    ctx.restore();
  });
  ctx.shadowBlur = 0;
}

function glowEyes(x1, y1, x2, y2, r, color) {
  ctx.fillStyle = color;
  ctx.shadowColor = color; ctx.shadowBlur = 10;
  ctx.beginPath(); ctx.arc(x1, y1, r, 0, 6.28); ctx.arc(x2, y2, r, 0, 6.28); ctx.fill();
  ctx.shadowBlur = 0;
}

function drawBossBody(z, v, t, ph, amp) {
  const b = snap.boss || { v: 0, st: 'idle' };
  const look = BOSS_LOOK[b.v % 4];
  const skin = look.skin, dark = shade(skin, -0.45);
  const winding = b.st === 'windup';
  const shakeX = winding ? (Math.random() - 0.5) * 2.5 : 0;
  ctx.translate(shakeX, 0);
  if (b.st === 'stun') ctx.rotate(Math.sin(t * 20) * 0.08);

  if (b.v === 0) {
    // THE GORGER: bloated belly sac, gaping jaws, long clawed arms.
    const breathe = 1 + Math.sin(t * 2.2) * 0.03;
    zLegs(ph * 0.6, Math.max(amp, 0.3), 12, 16, 11, shade(skin, -0.3));
    const reach = Math.sin(t * 2 + z[0]) * 5;
    for (const side of [-1, 1]) {
      const hx = 34 + (side < 0 ? reach : -reach), hy = side * 26;
      zLimb(0, side * 26, hx, hy, 11, skin, dark);
      ellipse(hx + 2, hy, 8, 7, dark, '#000');
      ctx.strokeStyle = '#e0e0d0'; ctx.lineWidth = 2;
      for (const c of [-4, 0, 4]) { ctx.beginPath(); ctx.moveTo(hx + 8, hy + c); ctx.lineTo(hx + 15, hy + c * 1.4); ctx.stroke(); }
    }
    ctx.save(); ctx.scale(breathe, breathe);
    ellipse(-4, 0, 30, 34, skin, '#000');
    ellipse(4, 0, 19, 22, look.belly, dark);
    bossKeys(t, (i, n) => { const a = t * 1.5 + (i / n) * 6.28; return { x: 4 + Math.cos(a) * 8, y: Math.sin(a) * 10, a }; });
    ctx.fillStyle = look.accent; ctx.globalAlpha = 0.85;
    for (const [x, y, r] of [[-18, -20, 4], [-22, 14, 5], [-8, 26, 3.5], [-26, -2, 3]]) { ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill(); }
    ctx.globalAlpha = 1;
    ctx.restore();
    const chomp = winding ? 1 : 0.5 + Math.abs(Math.sin(t * 6)) * 0.5;
    ellipse(26, 0, 13, 14, shade(skin, 0.08), '#000');
    ctx.fillStyle = '#1a0505';
    ctx.beginPath(); ctx.ellipse(33, 0, 6 * chomp + 2, 9, 0, 0, 6.28); ctx.fill();
    if (winding) { ctx.fillStyle = '#c6ff00'; ctx.beginPath(); ctx.arc(35, 0, 4, 0, 6.28); ctx.fill(); } // bile welling up
    ctx.fillStyle = '#f5f5dc';
    for (let i = -7; i <= 7; i += 3.5) { ctx.beginPath(); ctx.moveTo(30, i - 1.5); ctx.lineTo(34, i); ctx.lineTo(30, i + 1.5); ctx.fill(); }
    glowEyes(24, -8, 24, 8, 2.8, look.accent);
  } else if (b.v === 1) {
    // BLOATED BELCHER: a giant round gas sack covered in pulsing boils, tiny head, stubby arms.
    const swell = 1 + Math.sin(t * 3) * 0.04 + (winding ? 0.08 : 0);
    zLegs(ph * 0.5, Math.max(amp, 0.2), 8, 14, 9, shade(skin, -0.3));
    zLimb(8, -30, 22, -30, 7, skin, dark); zLimb(8, 30, 22, 30, 7, skin, dark);  // stubby arms
    ellipse(24, -30, 5, 5, dark); ellipse(24, 30, 5, 5, dark);
    ctx.save(); ctx.scale(swell, swell);
    ellipse(-2, 0, 38, 38, skin, '#000');
    const g = ctx.createRadialGradient(-8, -8, 4, -2, 0, 38);
    g.addColorStop(0, 'rgba(255,255,200,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(-2, 0, 38, 0, 6.28); ctx.fill();
    // boils that pulse
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39 + 0.4, d = 14 + (i % 3) * 8;
      const r = 4 + (i % 3) + Math.sin(t * 4 + i) * 1.2;
      ellipse(-2 + Math.cos(a) * d, Math.sin(a) * d, r, r, look.accent, shade(look.accent, -0.4));
    }
    bossKeys(t, (i, n) => { const a = t * 0.8 + (i / n) * 6.28; return { x: -6 + Math.cos(a) * 16, y: Math.sin(a) * 16, a: a * 0.5 }; });
    ctx.restore();
    ellipse(32, 0, 9, 10, shade(skin, 0.1), '#000');   // tiny head
    ctx.fillStyle = '#2a1a05';
    ctx.beginPath(); ctx.ellipse(38, 0, 3 + (winding ? 3 : 1), 6, 0, 0, 6.28); ctx.fill();
    glowEyes(31, -5, 31, 5, 2, look.accent);
    // gas leaking out
    if (Math.random() < 0.25) particles.push({ x: v.x + (Math.random() - 0.5) * 50, y: v.y + (Math.random() - 0.5) * 50, vx: 0, vy: -15, color: 'rgba(205,220,57,0.6)', life: 1, max: 1 });
  } else if (b.v === 2) {
    // THE BUTCHER: huge muscled brute in a bloody apron, giant cleaver and a chain hook.
    zLegs(ph * 0.7, amp, 11, 13, 10, '#2b2420');
    const swingA = b.st === 'windup' && b.atk === 'sweep' ? -0.9 : Math.sin(t * 2) * 0.1;
    // cleaver arm (right side)
    ctx.save(); ctx.translate(0, 24); ctx.rotate(swingA);
    zLimb(0, 0, 26, 4, 11, skin, dark);
    ctx.fillStyle = '#5d4037'; ctx.fillRect(22, 0, 10, 5);             // handle
    ctx.fillStyle = '#b0bec5'; ctx.fillRect(32, -6, 26, 17);          // blade
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 2; ctx.strokeRect(32, -6, 26, 17);
    ctx.fillStyle = '#8b0000'; ctx.fillRect(44, -6, 14, 7);           // blood on the blade
    ctx.restore();
    // hook arm (left side) with chain
    zLimb(0, -24, 24, -22, 10, skin, dark);
    ellipse(26, -22, 6, 6, dark, '#000');
    if (!(b.st === 'idle' && snap.bs.some((s) => s[4] === 'hook'))) {
      ctx.strokeStyle = '#9e9e9e'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(34, -22, 6, -1.2, 2.4); ctx.stroke();
    }
    // torso
    ellipse(-2, 0, 20, 30, skin, '#000');
    ctx.strokeStyle = dark; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-6, -18); ctx.quadraticCurveTo(4, 0, -6, 18); ctx.stroke();
    ctx.fillStyle = '#6d4c41'; roundRect(-4, -18, 18, 36, 4); ctx.fill();   // leather apron
    ctx.fillStyle = 'rgba(120,0,0,0.85)';
    ctx.beginPath(); ctx.arc(6, 4, 6, 0, 6.28); ctx.arc(2, -8, 4, 0, 6.28); ctx.fill();
    bossKeys(t, (i, n) => ({ x: -16, y: -12 + i * 10, a: Math.sin(t * 3 + i) * 0.4 })); // keys hanging off the belt
    // bald stitched head with a leather mask
    ellipse(16, 0, 11, 11, shade(skin, 0.05), '#000');
    ctx.fillStyle = '#3e2723'; ctx.fillRect(18, -9, 8, 18);
    ctx.strokeStyle = '#1a0f0a'; ctx.lineWidth = 1.2;
    for (let i = -6; i <= 6; i += 3) { ctx.beginPath(); ctx.moveTo(8, i); ctx.lineTo(13, i + 1); ctx.stroke(); }
    glowEyes(23, -4, 23, 4, 2.2, look.accent);
    if (b.st === 'stun') {
      ctx.fillStyle = '#fff59d';
      for (let i = 0; i < 3; i++) { const a = t * 6 + i * 2.1; ctx.beginPath(); ctx.arc(16 + Math.cos(a) * 16, Math.sin(a) * 16, 2.5, 0, 6.28); ctx.fill(); }
    }
  } else {
    // ROT KING: skeletal undead king in a tattered robe, bone crown, staff with a glowing orb.
    const float = Math.sin(t * 2) * 2;
    ctx.translate(0, float * 0.3);
    // tattered cape trailing behind
    ctx.fillStyle = '#2a1f3d';
    ctx.beginPath();
    ctx.moveTo(-4, -26); ctx.lineTo(-46, -30 + Math.sin(t * 3) * 3); ctx.lineTo(-40, -10); ctx.lineTo(-50, 4 + Math.sin(t * 3 + 1) * 3);
    ctx.lineTo(-40, 18); ctx.lineTo(-46, 30 + Math.sin(t * 3 + 2) * 3); ctx.lineTo(-4, 26); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#120c1c'; ctx.lineWidth = 2; ctx.stroke();
    // bony arms; staff in the right hand
    zLimb(0, -20, 22, -24, 5, '#d7ccc8', '#4e342e');
    zLimb(0, 20, 20, 22, 5, '#d7ccc8', '#4e342e');
    ctx.strokeStyle = '#4e342e'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-6, 22); ctx.lineTo(44, 22); ctx.stroke();
    const orb = winding ? 9 : 6 + Math.sin(t * 4);
    ctx.fillStyle = look.accent; ctx.shadowColor = look.accent; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.arc(46, 22, orb, 0, 6.28); ctx.fill(); ctx.shadowBlur = 0;
    // robe body and exposed ribcage
    ellipse(-4, 0, 18, 26, look.skin, '#000');
    ellipse(2, 0, 11, 15, '#1b1424');
    ctx.strokeStyle = '#d7ccc8'; ctx.lineWidth = 2;
    for (let i = -10; i <= 10; i += 5) { ctx.beginPath(); ctx.moveTo(-6, i); ctx.quadraticCurveTo(2, i - 2, 9, i); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(10, 0); ctx.stroke();
    bossKeys(t, (i, n) => ({ x: 2, y: -8 + (i - (n - 1) / 2) * 8 + 8, a: 0 })); // keys caged in the ribs
    // skull with a bone crown
    ellipse(16, 0, 11, 10, '#e0d6c8', '#000');
    ctx.fillStyle = '#111';
    ctx.beginPath(); ctx.arc(20, -4, 3, 0, 6.28); ctx.arc(20, 4, 3, 0, 6.28); ctx.fill();
    glowEyes(20, -4, 20, 4, 1.8, look.accent);
    ctx.fillStyle = '#e8dcc0';
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.5;
      ctx.beginPath();
      ctx.moveTo(16 + Math.cos(Math.PI + a) * 9, Math.sin(Math.PI + a) * 9);
      ctx.lineTo(16 + Math.cos(Math.PI + a) * 18, Math.sin(Math.PI + a) * 18);
      ctx.lineTo(16 + Math.cos(Math.PI + a + 0.2) * 9, Math.sin(Math.PI + a + 0.2) * 9);
      ctx.fill();
    }
    if (Math.random() < 0.2) particles.push({ x: v.x + (Math.random() - 0.5) * 40, y: v.y + (Math.random() - 0.5) * 40, vx: 0, vy: -25, color: look.accent, life: 0.8, max: 0.8 });
  }
  if (b.en) {
    // enraged: pulsing red aura
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = `rgba(255,30,30,${0.35 + Math.sin(t * 10) * 0.2})`;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(0, 0, 44, 0, 6.28); ctx.stroke();
    ctx.globalCompositeOperation = 'source-over';
  }
}

function drawZombie(z, v, t) {
  const c = ZCOL[z[1]];
  const id = z[0];
  const type = z[1];                  // 0 walker, 1 runner, 2 brute
  const skin = ZSKIN[id % ZSKIN.length];
  const skinDark = shade(skin, -0.4);
  const cloth = ZCLOTH[(id * 3 + 1) % ZCLOTH.length];
  const ph = v.phase || 0;
  const amp = v.amp || 0;
  const hurt = z[4] < 1;

  ctx.save();
  ctx.translate(v.x, v.y);
  ellipse(2, 3, c.r * 1.25, c.r * 1.1, 'rgba(0,0,0,0.35)');
  ctx.rotate(v.a);

  if (type === 3) {
    drawBossBody(z, v, t, ph, amp);
  } else if (type === 0) {
    // WALKER: shambling, uneven gait, both arms reaching forward, head lolling.
    ctx.scale(1.15, 1.15);
    const limp = Math.sin(ph) > 0 ? 1 : 0.45;               // drags one leg
    zLegs(ph, amp * limp, 10, 6, 5, '#3b3a33');
    ctx.rotate(Math.sin(ph * 0.5 + id) * 0.12);             // lurching sway
    const reach = Math.sin(t * 3 + id) * 2;
    zLimb(2, -10, 19 + reach, -7, 4.5, skin, skinDark);     // left arm
    zLimb(2, 10, 17 - reach, 8 + (id % 3), 4.5, skin, skinDark); // right arm, a bit off
    ellipse(20 + reach, -7, 3, 3, skinDark);
    ellipse(18 - reach, 8 + (id % 3), 3, 3, skinDark);
    ellipse(-1, 0, 8.5, 13, cloth, '#111');                // ragged shirt
    ctx.fillStyle = shade(cloth, -0.35);                    // tears
    ctx.fillRect(-6, -9, 4, 3); ctx.fillRect(1, 5, 5, 3);
    ctx.fillStyle = '#5c0f0f';                              // blood stain
    ctx.beginPath(); ctx.arc(-2 + (id % 4), -3 + (id % 5), 3.5, 0, 6.28); ctx.fill();
    const tilt = Math.sin(t * 2 + id) * 1.5;
    ellipse(2, tilt, 7.5, 7, skin, '#000');                 // head
    ctx.fillStyle = skinDark;                               // patchy scalp
    ctx.beginPath(); ctx.arc(0, tilt, 6.5, Math.PI * 0.6, Math.PI * 1.4); ctx.fill();
    ctx.fillStyle = '#ff3d00';                              // eyes
    ctx.fillRect(6, tilt - 3, 2.2, 2.2); ctx.fillRect(6, tilt + 1, 2.2, 2.2);
  } else if (type === 1) {
    // RUNNER: small, skinny, pale, leaning forward with arms flung back while sprinting.
    ctx.scale(1.05, 1.05);
    zLegs(ph * 1.3, Math.max(amp, 0.6), 13, 5, 3.8, '#4b4a40');
    ctx.translate(3, 0);                                    // leaning forward
    const flail = Math.sin(ph * 1.3) * 4 * Math.max(amp, 0.6);
    zLimb(0, -8, -12 + flail, -13, 3.5, skin, skinDark);    // arms trailing behind
    zLimb(0, 8, -12 - flail, 13, 3.5, skin, skinDark);
    ellipse(-12 + flail, -13, 2.4, 2.4, skinDark);
    ellipse(-12 - flail, 13, 2.4, 2.4, skinDark);
    ellipse(-1, 0, 6.5, 10, skin, '#111');                  // bare, bony torso
    ctx.strokeStyle = skinDark; ctx.lineWidth = 1.2;        // ribs
    for (let i = -6; i <= 6; i += 3) { ctx.beginPath(); ctx.moveTo(-4, i); ctx.lineTo(2, i); ctx.stroke(); }
    ctx.fillStyle = cloth;                                  // shredded shorts strap
    ctx.fillRect(-7, -2, 3, 4);
    ellipse(4, 0, 6, 5.5, shade(skin, 0.15), '#000');      // narrow head, jaw forward
    ctx.fillStyle = '#300'; ctx.fillRect(8, -1.5, 2.5, 3);  // open mouth
    ctx.fillStyle = '#ffeb3b';                              // yellow eyes
    ctx.fillRect(6.5, -3.5, 2, 2); ctx.fillRect(6.5, 1.5, 2, 2);
  } else {
    // BRUTE: huge, hunched, broad shoulders, one swollen club arm, spikes of bone.
    const bSkin = shade('#5e6e4c', (id % 3) * 0.05);
    const bDark = shade(bSkin, -0.45);
    zLegs(ph * 0.7, amp, 10, 12, 8, '#2e2b25');
    ctx.rotate(Math.sin(ph * 0.7) * 0.06);                  // heavy stomp sway
    const swing = Math.sin(t * 2.5 + id) * 3;
    zLimb(0, -20, 20 + swing, -16, 9, bSkin, bDark);        // normal arm
    ellipse(22 + swing, -16, 6, 6, shade(bSkin, -0.15), '#000'); // fist
    zLimb(0, 20, 22 - swing, 22, 13, bSkin, bDark);         // swollen club arm
    ellipse(25 - swing, 22, 10, 9, shade(bSkin, -0.15), '#000');
    ctx.fillStyle = '#d7ccc8';                              // bone spurs on the club
    for (const [x, y] of [[26, 15], [31, 21], [26, 29]]) {
      ctx.beginPath(); ctx.moveTo(x - swing, y - 2); ctx.lineTo(x - swing + 4, y); ctx.lineTo(x - swing, y + 2); ctx.fill();
    }
    ellipse(-2, 0, 15, 24, bSkin, '#000');                  // massive back and shoulders
    ctx.strokeStyle = bDark; ctx.lineWidth = 2;             // muscle lines
    ctx.beginPath(); ctx.moveTo(-10, -12); ctx.quadraticCurveTo(-2, 0, -10, 12); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(4, -16); ctx.quadraticCurveTo(8, 0, 4, 16); ctx.stroke();
    ctx.fillStyle = '#d7ccc8';                              // spine spikes
    for (let i = -12; i <= 12; i += 8) {
      ctx.beginPath(); ctx.moveTo(-10, i - 3); ctx.lineTo(-17, i); ctx.lineTo(-10, i + 3); ctx.fill();
    }
    ctx.fillStyle = '#7f1010';                              // open wounds
    ctx.fillRect(-4, -18, 6, 3); ctx.fillRect(0, 10, 7, 3);
    ctx.fillStyle = '#4a2a1a';                              // torn strap
    ctx.save(); ctx.rotate(0.5); ctx.fillRect(-14, -3, 26, 4); ctx.restore();
    ellipse(9, 0, 8, 8.5, shade(bSkin, 0.1), '#000');      // small head sunk between shoulders
    ctx.fillStyle = '#ff1744';                              // glowing red eyes
    ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 6;
    ctx.fillRect(13, -3.5, 2.8, 2.8); ctx.fillRect(13, 1, 2.8, 2.8);
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  if (type === 3 && snap.boss) {
    // nameplate + health over the boss
    const b = snap.boss;
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px ui-sans-serif, system-ui';
    ctx.fillStyle = BOSS_LOOK[b.v % 4].accent;
    ctx.fillText(b.n.toUpperCase(), v.x, v.y - 52);
    ctx.fillStyle = '#300'; ctx.fillRect(v.x - 34, v.y - 46, 68, 6);
    ctx.fillStyle = '#e53935'; ctx.fillRect(v.x - 34, v.y - 46, 68 * b.hp, 6);
  }
  if (z[7]) {
    ctx.font = 'bold 16px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText('?', v.x, v.y - c.r - 10 + Math.sin(t * 5 + z[0]) * 2);
  }
  if (hurt && type === 2) {
    ctx.fillStyle = '#300'; ctx.fillRect(v.x - 24, v.y - c.r - 18, 48, 5);
    ctx.fillStyle = '#e53935'; ctx.fillRect(v.x - 24, v.y - c.r - 18, 48 * z[4], 5);
  }
  if (z[6]) {
    // on fire: real flame particles licking off the body, plus embers
    for (let n = 0; n < (type >= 2 ? 2 : 1); n++) if (flames.length < 1600) spawnBurnFlame(v.x, v.y, c.r);
    if (Math.random() < 0.06) flames.push({ x: v.x, y: v.y, vx: 10, vy: -35, age: 0, life: 1.2, size: c.r * 0.6, grow: c.r * 2, seed: 0, kind: 's' });
    if (Math.random() < 0.3) particles.push({ x: v.x + (Math.random() - 0.5) * c.r, y: v.y, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, color: '#ffab40', life: 0.5, max: 0.5 });
  }
}

// Each survivor gets a fixed look from their id: hair and skin tone.
const HAIR = ['#2b1d14', '#6d4c2f', '#c9a227', '#111111', '#8d3b1f', '#5d5d5d'];
const SKIN = ['#f1c27d', '#c68642', '#8d5524', '#e0ac69', '#ffdbac', '#a0673e'];
const GUN = {
  pistol: { len: 12, w: 4, twoHand: false },
  smg: { len: 18, w: 5, twoHand: true },
  shotgun: { len: 24, w: 5, twoHand: true },
  rifle: { len: 28, w: 4, twoHand: true },
  flamer: { len: 24, w: 7, twoHand: true },
  dualp: { len: 12, w: 4, dual: true },
  dualsmg: { len: 16, w: 5, dual: true },
};

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.min(255, Math.round(c * (1 + amt))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

function ellipse(x, y, rx, ry, fill, stroke) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, 6.28);
  ctx.fillStyle = fill; ctx.fill();
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
}

function drawSurvivor(p, v, t) {
  const hair = HAIR[p.id % HAIR.length];
  const skin = SKIN[(p.id * 7 + 3) % SKIN.length];
  const shirt = p.c;
  const shirtDark = shade(p.c, -0.45);
  const gun = GUN[p.w] || GUN.pistol;
  const amp = v.amp || 0;                 // 0 standing, 1 full walk (eases in and out)
  const ph = v.phase || 0;
  const step = Math.sin(ph) * amp;

  ctx.save();
  ctx.translate(v.x, v.y);
  // ground shadow
  ellipse(2, 3, 17, 15, 'rgba(0,0,0,0.35)');

  // legs step along the direction you're moving, which can differ from where you aim
  ctx.save();
  ctx.rotate(amp > 0.05 && v.ma !== undefined ? v.ma : p.a);
  ctx.scale(1.2, 1.2);
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    const fx = -side * step * 17;           // opposite feet swing opposite ways
    const lift = Math.max(0, -side * Math.cos(ph)) * amp; // the swinging foot lifts a little
    ctx.strokeStyle = '#000'; ctx.lineWidth = 8.5;        // trouser leg outline
    ctx.beginPath(); ctx.moveTo(0, side * 5.5); ctx.lineTo(fx * 0.8, side * 6); ctx.stroke();
    ctx.strokeStyle = '#5a6b4c'; ctx.lineWidth = 6;       // trouser leg
    ctx.beginPath(); ctx.moveTo(0, side * 5.5); ctx.lineTo(fx * 0.8, side * 6); ctx.stroke();
    ellipse(fx + Math.sign(fx || 1) * 2, side * 6, 7 + lift * 1.5, 4 + lift * 0.7, '#6b4a2b', '#000');
  }
  ctx.restore();

  // upper body: twists slightly with each stride and bobs at each footfall
  const bob = 1 + Math.abs(Math.sin(ph)) * 0.045 * amp;
  ctx.rotate(p.a + Math.sin(ph) * 0.1 * amp);
  ctx.translate(Math.abs(Math.cos(ph)) * 1.2 * amp, 0);
  ctx.scale(1.2 * bob, 1.2 * bob);

  // backpack, or the flamethrower fuel tank
  if (p.w === 'flamer') {
    ctx.fillStyle = '#b71c1c'; roundRect(-17, -9, 9, 18, 4); ctx.fill();
    ctx.fillStyle = '#e57373'; ctx.fillRect(-15, -7, 2, 14);
  } else {
    ctx.fillStyle = '#4e4a32'; roundRect(-16, -8, 8, 16, 3); ctx.fill();
    ctx.fillStyle = '#3a3725'; ctx.fillRect(-15, -2, 6, 4);
  }

  // torso / shoulders (armor plate shows as a vest)
  ellipse(-1, 0, 9, 14, shirt, shirtDark);
  if (p.ar > 0) {
    ctx.fillStyle = 'rgba(96,125,139,0.9)';
    roundRect(-7, -9, 11, 18, 3); ctx.fill();
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 1; ctx.stroke();
  }

  if (gun.dual) {
    // a gun in each hand, arms straight out
    for (const side of [-1, 1]) {
      const gy2 = side * 8;
      const k = 0;
      ctx.fillStyle = '#0d0d0d';
      ctx.fillRect(13 - k, gy2 - gun.w / 2 - 1, gun.len + 2, gun.w + 2);
      ctx.fillStyle = '#5b6168';
      ctx.fillRect(14 - k, gy2 - gun.w / 2, gun.len, gun.w);
      ctx.fillStyle = '#8a9199';
      ctx.fillRect(14 - k, gy2 - gun.w / 2, gun.len, 1.5);
    }
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const darms = () => {
      ctx.beginPath();
      ctx.moveTo(-1, 12); ctx.lineTo(7, 11); ctx.lineTo(14, 8);
      ctx.moveTo(-1, -12); ctx.lineTo(7, -11); ctx.lineTo(14, -8);
      ctx.stroke();
    };
    ctx.strokeStyle = shirtDark; ctx.lineWidth = 7.5; darms();
    ctx.strokeStyle = shirt; ctx.lineWidth = 5; darms();
    ellipse(15, 8, 3, 3, skin);
    ellipse(15, -8, 3, 3, skin);
  } else {
  // gun along the aim direction
  const gy = 3;
  ctx.fillStyle = '#0d0d0d';
  ctx.fillRect(7, gy - gun.w / 2 - 1, gun.len + 2, gun.w + 2);   // outline
  ctx.fillStyle = '#5b6168';
  ctx.fillRect(8, gy - gun.w / 2, gun.len, gun.w);
  ctx.fillStyle = '#8a9199';
  ctx.fillRect(8, gy - gun.w / 2, gun.len, 1.5);                 // highlight
  if (p.w === 'flamer') {
    // little blue pilot flame at the nozzle
    const fl = 3 + Math.sin(t * 30) * 0.8 + Math.random() * 0.6;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(90,150,255,0.85)';
    ctx.beginPath(); ctx.ellipse(8 + gun.len + 2, gy, fl + 1, fl * 0.6, 0, 0, 6.28); ctx.fill();
    ctx.fillStyle = 'rgba(255,190,90,0.8)';
    ctx.beginPath(); ctx.ellipse(8 + gun.len + 4, gy, fl * 0.6, fl * 0.35, 0, 0, 6.28); ctx.fill();
    ctx.restore();
  }
  if (p.w === 'shotgun') { ctx.fillStyle = '#5d4037'; ctx.fillRect(14, gy - 2.5, 8, 5); }

  // arms: sleeves from the shoulders, hands on the gun
  ctx.lineCap = 'round';
  const arms = () => {
    ctx.beginPath();
    ctx.moveTo(-1, 12); ctx.lineTo(6, 13); ctx.lineTo(10, gy + 3);            // right arm, elbow out
    if (gun.twoHand) { ctx.moveTo(-1, -12); ctx.lineTo(7, -10); ctx.lineTo(8 + gun.len * 0.6, gy - 2); }
    else { ctx.moveTo(-1, -12); ctx.lineTo(6, -9); ctx.lineTo(9, gy - 1); }
    ctx.stroke();
  };
  ctx.lineJoin = 'round';
  ctx.strokeStyle = shirtDark; ctx.lineWidth = 7.5; arms();   // outline
  ctx.strokeStyle = shirt; ctx.lineWidth = 5; arms();
  ellipse(11, gy + 2, 3, 3, skin);
  ellipse(gun.twoHand ? 8 + gun.len * 0.6 : 10, gy - 1, 3, 3, skin);
  }

  // head: hair seen from above, a bit of face toward the front
  ellipse(1, 0, 8.2, 8.2, '#000');
  ellipse(1, 0, 7.5, 7.5, skin);
  ctx.beginPath();
  ctx.arc(0, 0, 7.5, Math.PI * 0.45, Math.PI * 1.55);
  ctx.fillStyle = hair; ctx.fill();
  ellipse(-1.5, 0, 5.5, 6.5, hair);
  ctx.restore();
}

function drawDownedSurvivor(p, v, t, dead) {
  const hair = HAIR[p.id % HAIR.length];
  const skin = SKIN[(p.id * 7 + 3) % SKIN.length];
  const shirt = dead ? '#555' : shade(p.c, -0.25);
  ctx.save();
  ctx.translate(v.x, v.y);
  // blood pool
  ellipse(0, 4, 20, 13, dead ? 'rgba(80,6,6,0.75)' : 'rgba(110,8,8,0.6)');
  ctx.rotate(p.a + Math.PI / 2);
  // lying on their back: legs, torso, arms flung out, head
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#3e3a35'; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-3, 8); ctx.lineTo(-5, 22); ctx.moveTo(3, 8); ctx.lineTo(6, 21); ctx.stroke();
  ellipse(0, 0, 8, 11, shirt);
  ctx.strokeStyle = shirt; ctx.lineWidth = 4.5;
  ctx.beginPath(); ctx.moveTo(-7, -4); ctx.lineTo(-17, 3); ctx.moveTo(7, -4); ctx.lineTo(16, -9); ctx.stroke();
  ellipse(-17, 3, 2.8, 2.8, skin);
  ellipse(16, -9, 2.8, 2.8, skin);
  ellipse(0, -14, 6.5, 6.5, dead ? '#777' : skin);
  ctx.beginPath(); ctx.arc(0, -14, 6.5, Math.PI, Math.PI * 2); ctx.fillStyle = hair; ctx.fill();
  if (!dead) {
    // reaching arm twitches while waiting for help
    const tw = Math.sin(t * 5) * 2;
    ellipse(16 + tw, -9 - tw, 2.8, 2.8, skin);
  }
  ctx.restore();
}

function drawPlayer(p, v, t) {
  if (p.dd) {
    drawDownedSurvivor(p, v, t, true);
    ctx.font = 'bold 11px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fillText(p.n, v.x, v.y - 26);
    return;
  }
  if (p.dn) drawDownedSurvivor(p, v, t, false);
  else drawSurvivor(p, v, t);

  // carried keys
  const carried = snap.keys.filter((k) => k.cr === p.id && !k.e);
  carried.forEach((k, i) => {
    ctx.fillStyle = k.c;
    ctx.fillRect(v.x - 14 + i * 10, v.y + 18, 8, 6);
  });

  ctx.font = 'bold 12px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = p.c;
  ctx.fillText(p.n, v.x, v.y - 24);
  if (p.dn) {
    ctx.strokeStyle = '#e53935'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(v.x, v.y, 22, -Math.PI / 2, -Math.PI / 2 + (p.bl / 30) * Math.PI * 2); ctx.stroke();
    if (p.rv > 0) {
      ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(v.x, v.y, 28, -Math.PI / 2, -Math.PI / 2 + (p.rv / 3) * Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#ff8a80';
    ctx.fillText(Math.sin(t * 6) > 0 ? `DOWN! HOLD ${btn('interact')}` : `${p.bl}s`, v.x, v.y + 40);
  }
}


// ---------------- boss attacks: warnings, projectiles, hazards ----------------
function drawHazards(t) {
  for (const [x, y, r, kind, life] of snap.hz) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, life * 3);
    if (kind === 'acid') {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(198,255,0,0.55)'); g.addColorStop(0.8, 'rgba(120,200,0,0.35)'); g.addColorStop(1, 'rgba(80,160,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
      ctx.fillStyle = 'rgba(230,255,120,0.7)';
      for (let i = 0; i < 4; i++) {                                     // bubbles
        const a = i * 1.7 + x, bt = (t * 1.5 + i * 0.37) % 1;
        ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.5, y + Math.sin(a) * r * 0.5, 2 + bt * 3, 0, 6.28); ctx.fill();
      }
    } else {
      for (let i = 0; i < 5; i++) {                                     // swirling gas puffs
        const a = t * 0.6 + i * 1.26, d = r * 0.35;
        const cx = x + Math.cos(a) * d, cy = y + Math.sin(a) * d;
        const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 0.75);
        g.addColorStop(0, 'rgba(205,220,57,0.35)'); g.addColorStop(1, 'rgba(160,180,40,0)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, r * 0.75, 0, 6.28); ctx.fill();
      }
    }
    ctx.restore();
  }
}

function drawTelegraph(t) {
  const b = snap.boss;
  if (!b || b.st !== 'windup') return;
  const v = zview.get(b.id);
  if (!v) return;
  const pulse = 0.35 + Math.abs(Math.sin(t * 12)) * 0.35;
  const red = `rgba(255,40,40,${pulse})`;
  ctx.save();
  ctx.translate(v.x, v.y);
  ctx.fillStyle = red; ctx.strokeStyle = red; ctx.lineWidth = 3;
  switch (b.atk) {
    case 'charge':                                                       // lane it will run down
      ctx.rotate(b.ta);
      ctx.fillStyle = `rgba(255,40,40,${pulse * 0.5})`;
      ctx.fillRect(0, -32, 540, 64);
      ctx.strokeRect(0, -32, 540, 64);
      break;
    case 'slam':                                                         // shockwave radius
      ctx.fillStyle = `rgba(255,40,40,${pulse * 0.4})`;
      ctx.beginPath(); ctx.arc(0, 0, 95, 0, 6.28); ctx.fill(); ctx.stroke();
      break;
    case 'sweep': case 'belch': {                                         // cone in front
      const len = b.atk === 'sweep' ? 115 : 280, half = b.atk === 'sweep' ? 1.1 : 0.55;
      ctx.fillStyle = b.atk === 'belch' ? `rgba(205,220,57,${pulse * 0.5})` : `rgba(255,40,40,${pulse * 0.5})`;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, len, b.ta - half, b.ta + half); ctx.closePath(); ctx.fill();
      break;
    }
    case 'hook': case 'spit':                                            // aim line
      ctx.rotate(b.ta);
      ctx.setLineDash([12, 10]);
      ctx.beginPath(); ctx.moveTo(30, 0); ctx.lineTo(b.atk === 'hook' ? 560 : 520, 0); ctx.stroke();
      ctx.setLineDash([]);
      break;
    case 'spikes':                                                       // ring about to burst
      ctx.strokeStyle = `rgba(224,64,251,${pulse + 0.2})`;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * 6.28;
        ctx.beginPath(); ctx.moveTo(Math.cos(a) * 40, Math.sin(a) * 40); ctx.lineTo(Math.cos(a) * 70, Math.sin(a) * 70); ctx.stroke();
      }
      break;
    case 'summon': case 'teleport': case 'spawn':                        // dark magic swirl
      ctx.strokeStyle = b.atk === 'spawn' ? `rgba(255,183,77,${pulse + 0.2})` : `rgba(224,64,251,${pulse + 0.2})`;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath(); ctx.arc(0, 0, 40 + i * 10, t * 4 + i, t * 4 + i + 3.5); ctx.stroke();
      }
      break;
  }
  ctx.restore();
  // big "!" over the boss
  ctx.font = 'bold 30px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ff5252';
  ctx.fillText('!', v.x, v.y - 62);
}

function drawBossShots(t) {
  const b = snap.boss;
  for (const [x, y, vx, vy, kind] of snap.bs) {
    const a = Math.atan2(vy, vx);
    if (kind === 'bile') {
      ctx.fillStyle = '#c6ff00'; ctx.shadowColor = '#c6ff00'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.ellipse(x, y, 10, 7, a, 0, 6.28); ctx.fill();
      ctx.shadowBlur = 0;
      if (Math.random() < 0.4) particles.push({ x, y, vx: 0, vy: 0, color: '#9ccc65', life: 0.3, max: 0.3 });
    } else if (kind === 'bone') {
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.fillStyle = '#efe6d2';
      ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-8, -3); ctx.lineTo(-8, 3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(224,64,251,0.5)'; ctx.fillRect(-14, -1.5, 6, 3);
      ctx.restore();
    } else if (kind === 'hook') {
      const bv = b && zview.get(b.id);
      if (bv) {                                                        // chain back to the Butcher
        ctx.strokeStyle = '#757575'; ctx.lineWidth = 3; ctx.setLineDash([5, 4]);
        ctx.beginPath(); ctx.moveTo(bv.x, bv.y); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
      }
      ctx.save(); ctx.translate(x, y); ctx.rotate(a);
      ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, 8, -1.6, 1.6); ctx.stroke();
      ctx.restore();
    }
  }
}

// ---------------- frame ----------------
function resize() {
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return dpr;
}

let darkCanvas = document.createElement('canvas');

function frame(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;
  const dpr = resize();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b0d0c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (map && snap && ground) render(dt, dpr, now / 1000);
  requestAnimationFrame(frame);
}

function render(dt, dpr, t) {
  const vw = innerWidth, vh = innerHeight;
  const k = Math.min(1, dt * 18);

  // Smooth player and zombie positions between server ticks.
  const seenP = new Set();
  for (const p of snap.p) {
    seenP.add(p.id);
    let v = pview.get(p.id);
    if (!v) { v = { x: p.x, y: p.y }; pview.set(p.id, v); }
    const ox = v.x, oy = v.y;
    v.x += (p.x - v.x) * k; v.y += (p.y - v.y) * k;
    const mx = v.x - ox, my = v.y - oy;
    const moved = Math.hypot(mx, my);
    v.spd = (v.spd || 0) * 0.8 + (dt > 0 ? moved / dt : 0) * 0.2;
    if (moved > 0.3) v.ma = Math.atan2(my, mx);
    // ease into the walk cycle when moving, and settle the feet back when stopping
    v.amp = (v.amp || 0) + ((v.spd > 25 ? 1 : 0) - (v.amp || 0)) * Math.min(1, dt * 8);
    v.phase = (v.phase || 0) + moved * 0.075;
  }
  for (const id of pview.keys()) if (!seenP.has(id)) pview.delete(id);
  const seenZ = new Set();
  for (const z of snap.z) {
    seenZ.add(z[0]);
    let v = zview.get(z[0]);
    if (!v) { v = { x: z[2], y: z[3], a: z[5] }; zview.set(z[0], v); }
    const zox = v.x, zoy = v.y;
    v.x += (z[2] - v.x) * k; v.y += (z[3] - v.y) * k;
    const zm = Math.hypot(v.x - zox, v.y - zoy);
    v.spd = (v.spd || 0) * 0.8 + (dt > 0 ? zm / dt : 0) * 0.2;
    v.amp = (v.amp || 0) + ((v.spd > 12 ? 1 : 0) - (v.amp || 0)) * Math.min(1, dt * 6);
    v.phase = (v.phase || 0) + zm * 0.11;
    let da = z[5] - v.a;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    v.a += da * k;
  }
  for (const id of zview.keys()) if (!seenZ.has(id)) zview.delete(id);

  // Camera follows you, or a living teammate when you're dead.
  const mine = me();
  let focus = pview.get(myId);
  if (mine && mine.dd) {
    const alive = snap.p.find((p) => !p.dd && !p.dn) || snap.p.find((p) => !p.dd);
    if (alive) focus = pview.get(alive.id);
  }
  if (focus) {
    cam.x = focus.x - vw / 2;
    cam.y = focus.y - vh / 2;
  }
  shake = Math.max(0, shake - dt * 30);
  const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.translate(-cam.x + sx, -cam.y + sy);

  // floor
  const x0 = Math.max(0, Math.floor(cam.x)), y0 = Math.max(0, Math.floor(cam.y));
  const x1 = Math.min(map.w, Math.ceil(cam.x + vw)), y1 = Math.min(map.h, Math.ceil(cam.y + vh));
  if (x1 > x0 && y1 > y0) ctx.drawImage(ground, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  ctx.strokeStyle = '#000'; ctx.lineWidth = 6; ctx.strokeRect(0, 0, map.w, map.h);

  // escape zone label
  const ez = map.exitZone;
  ctx.fillStyle = snap.gate ? 'rgba(118,255,3,0.08)' : 'rgba(0,0,0,0.2)';
  ctx.fillRect(ez.x, ez.y, ez.w, ez.h);
  ctx.save();
  ctx.translate(ez.x + ez.w / 2, map.door.y + map.door.h / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.font = 'bold 28px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = snap.gate ? '#76ff03' : '#555';
  ctx.fillText(snap.gate ? 'ESCAPE ▲' : 'LOCKED', 0, 10);
  ctx.restore();

  for (const o of map.obstacles) drawObstacle(o);
  drawGate(t);
  for (const c of snap.cr) drawCrate(c);
  for (const pk of snap.pk) drawPickup(pk);
  for (const key of snap.keys) drawKey(key, t);
  drawHazards(t);

  // bullets (flamethrower fire is drawn by drawFlames)
  ctx.strokeStyle = '#ffe082'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (const b of snap.b) {
    if (b[4]) continue;
    const sp = Math.hypot(b[2], b[3]) || 1;
    ctx.moveTo(b[0], b[1]);
    ctx.lineTo(b[0] - (b[2] / sp) * 22, b[1] - (b[3] / sp) * 22);
  }
  ctx.stroke();

  for (const z of snap.z) { const v = zview.get(z[0]); if (v) drawZombie(z, v, t); }
  for (const p of snap.p) { if (p.es) continue; const v = pview.get(p.id); if (v) drawPlayer(p, v, t); }
  drawBossShots(t);
  drawFlames(dt, t);

  // particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const q = particles[i];
    q.life -= dt;
    if (q.life <= 0) { particles.splice(i, 1); continue; }
    q.x += q.vx * dt; q.y += q.vy * dt;
    q.vx *= 0.9; q.vy *= 0.9;
    ctx.globalAlpha = q.life / q.max;
    ctx.fillStyle = q.color;
    ctx.fillRect(q.x - 2, q.y - 2, 4, 4);
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  drawDarkness(dpr, dt, t, sx, sy);
  // Boss attack warnings show through the dark, so a hit is always telegraphed.
  ctx.save();
  ctx.translate(-cam.x + sx, -cam.y + sy);
  drawTelegraph(t);
  ctx.restore();
  drawFloaters(dt, sx, sy);
  drawPings(dt, sx, sy, vw, vh, t);
  updateExploration();
  drawHud(t, dt, vw, vh);
  drawMinimap(vw);

  if (hurtFlash > 0) {
    hurtFlash -= dt;
    const g = ctx.createRadialGradient(vw / 2, vh / 2, vh * 0.3, vw / 2, vh / 2, vh * 0.8);
    g.addColorStop(0, 'rgba(180,0,0,0)');
    g.addColorStop(1, `rgba(180,0,0,${Math.max(0, hurtFlash) * 1.4})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, vw, vh);
  }
}

// Night: everything is dark except around survivors, your flashlight and lit objectives.
function drawDarkness(dpr, dt, t, sx, sy) {
  const vw = innerWidth, vh = innerHeight;
  if (darkCanvas.width !== canvas.width || darkCanvas.height !== canvas.height) {
    darkCanvas.width = canvas.width; darkCanvas.height = canvas.height;
  }
  const d = darkCanvas.getContext('2d');
  d.setTransform(dpr, 0, 0, dpr, 0, 0);
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, vw, vh);
  d.fillStyle = 'rgba(2,3,6,0.985)';   // near pitch black: you only see what your flashlight hits
  d.fillRect(0, 0, vw, vh);
  d.globalCompositeOperation = 'destination-out';
  d.translate(-cam.x + sx, -cam.y + sy);

  const hole = (x, y, r, strength = 1) => {
    const g = d.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${strength})`);
    g.addColorStop(0.6, `rgba(0,0,0,${strength * 0.6})`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    d.fillStyle = g;
    d.beginPath(); d.arc(x, y, r, 0, 6.28); d.fill();
  };

  for (const p of snap.p) {
    if (p.dd) continue;
    const v = pview.get(p.id);
    if (!v) continue;
    const mineP = p.id === myId;
    const power = p.dn ? 0 : beamPower(p, v, dt);
    const wide = p.dn || !power ? 0 : beamWidth(p, v, dt);
    // just a faint glow around each survivor so you can see yourself and what's touching you
    hole(v.x, v.y, (mineP ? 80 : 55) + wide * 70, (mineP ? 0.55 : 0.4) + wide * 0.2);
    if (!p.dn && power > 0) {
      // flashlight: a soft wide spill, then a brighter core beam (much wider with the wide-beam perk)
      const len = (mineP ? 600 : 380) * (1 + wide * 0.3);
      const flick = 0.97 + Math.random() * 0.03;
      const cone = (spread, reach, a0, a1) => {
        const g = d.createRadialGradient(v.x, v.y, 0, v.x, v.y, reach);
        g.addColorStop(0, `rgba(0,0,0,${a0})`);
        g.addColorStop(0.65, `rgba(0,0,0,${a1})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        d.fillStyle = g;
        d.beginPath();
        d.moveTo(v.x, v.y);
        d.arc(v.x, v.y, reach, p.a - spread, p.a + spread);
        d.closePath();
        d.fill();
      };
      const k = (mineP ? 1 : 0.6) * power;
      cone(0.42 + wide * 0.5, len * 0.85, (0.5 + wide * 0.3) * k, (0.25 + wide * 0.3) * k);
      cone(0.24 + wide * 0.36, len, 0.95 * k * flick, 0.75 * k * flick);
    }
  }
  hole(map.keypad.x, map.keypad.y, 60, 0.4);                   // faint glow of the keypad screen
  if (snap.gate) hole(map.door.x + 20, map.door.y + map.door.h / 2, 170, 0.6);
  if (snap.boss) {
    // the boss lurks in the dark; only its wind-up flare gives it away
    const bv = zview.get(snap.boss.id);
    if (bv && snap.boss.st === 'windup') hole(bv.x, bv.y, 140, 0.35);
  }
  for (const h of snap.hz) if (h[3] === 'acid') hole(h[0], h[1], h[2] + 10, 0.3);
  for (const s of snap.bs) if (s[4] !== 'hook') hole(s[0], s[1], 40, 0.6);
  for (const z of snap.z) {
    if (!z[6]) continue;
    const v = zview.get(z[0]);
    if (v) hole(v.x, v.y, 90 + Math.random() * 15, 0.7);
  }
  for (let i = lights.length - 1; i >= 0; i--) {
    const l = lights[i];
    l.life -= dt;
    if (l.life <= 0) { lights.splice(i, 1); continue; }
    hole(l.x, l.y, l.r, l.life / l.max);
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(darkCanvas, 0, 0);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

// Flashlight output 0..1: off or dead = 0; under 20% battery it dims and
// sputters (short random dropouts), so you know to find batteries.
function beamPower(p, v, dt) {
  if (!p.lo) return 0;
  if (p.bat >= 20) return 1;
  v.lowT = (v.lowT || 0) - dt;
  if (v.lowT <= 0) {
    const sputter = Math.random() < 0.18 + (20 - p.bat) / 40;
    v.lowP = sputter ? 0.15 + Math.random() * 0.2 : 1;
    v.lowT = sputter ? 0.04 + Math.random() * 0.15 : 0.2 + Math.random() * 0.8;
  }
  return (0.45 + (p.bat / 20) * 0.55) * v.lowP;
}

// Wide-beam perk: 1 = fully wide, 0 = normal. In its last 3 seconds the light
// stutters between wide and normal (in ~0.1 s steps, not every frame) before settling.
function beamWidth(p, v, dt) {
  if (!p.bt) { v.beamOn = 0; return 0; }
  if (p.bt > 3) return (v.beamOn = 1);
  v.flT = (v.flT || 0) - dt;
  if (v.flT <= 0) {
    const fade = p.bt / 3;                             // 1 -> 0 as it runs out
    v.beamOn = Math.random() < 0.25 + fade * 0.6 ? 1 : Math.random() < 0.3 ? 0.4 : 0;
    v.flT = 0.05 + Math.random() * 0.12;
  }
  return v.beamOn;
}

// ---------------- HUD ----------------
function bar(x, y, w, h, frac, color, back = 'rgba(0,0,0,0.6)') {
  ctx.fillStyle = back; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
}

function objectiveTarget(mine) {
  if (snap.gate) return { x: map.exitZone.x + 120, y: map.door.y + map.door.h / 2, label: 'ESCAPE' };
  const carrying = snap.keys.some((k) => k.cr === myId && !k.e);
  const myEaten = snap.keys.find((k) => (k.o === myId || k.o === null) && k.eat);
  if (!carrying && myEaten && snap.boss) return { x: snap.boss.x, y: snap.boss.y, label: myEaten.o === null ? 'BOSS ATE THE KEY' : 'BOSS ATE YOUR KEY' };
  if (carrying) return { x: map.keypad.x, y: map.keypad.y, label: 'KEYPAD' };
  // Keys are never pointed out: players have to search the map for them.
  return null;
}

function drawHud(t, dt, vw, vh) {
  const mine = me();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // top-left team list
  let y = 24;
  ctx.font = 'bold 13px ui-sans-serif, system-ui';
  for (const p of snap.p) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(12, y - 14, 266, 26);
    ctx.fillStyle = p.c;
    ctx.beginPath(); ctx.arc(26, y - 1, 6, 0, 6.28); ctx.fill();
    ctx.fillStyle = '#eee';
    ctx.fillText(p.n.slice(0, 12), 38, y + 3);
    if (p.dd) { ctx.fillStyle = '#888'; ctx.fillText('DEAD', 168, y + 3); }
    else if (p.dn) { ctx.fillStyle = '#ff5252'; ctx.fillText(`DOWN ${p.bl}s`, 158, y + 3); }
    else bar(140, y - 6, 74, 8, p.hp / 100, p.hp > 35 ? '#66bb6a' : '#ef5350');
    ctx.textAlign = 'right'; ctx.fillStyle = '#ffd54f';
    ctx.font = 'bold 12px ui-sans-serif, system-ui';
    ctx.fillText((p.sc || 0).toLocaleString(), 272, y + 3);
    ctx.textAlign = 'left'; ctx.font = 'bold 13px ui-sans-serif, system-ui';
    const hasKey = snap.mode === 'race' ? snap.keys.find((k) => k.cr === p.id) : snap.keys.find((k) => k.o === p.id);
    if (hasKey) {
      ctx.fillStyle = hasKey.e ? '#76ff03' : hasKey.cr !== null ? hasKey.c : 'rgba(255,255,255,0.2)';
      ctx.fillRect(126, y - 5, 8, 6);
    }
    y += 30;
  }

  // top-center: level, objective, swarm timer
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.fillRect(vw / 2 - 230, 8, 460, 62);
  ctx.fillStyle = '#c5e1a5';
  ctx.font = 'bold 13px ui-sans-serif, system-ui';
  const done = snap.keys.filter((k) => k.e).length;
  const race = snap.mode === 'race';
  if (race) {
    const holder = snap.p.find((p) => snap.keys.some((k) => k.cr === p.id));
    const status = snap.gate ? 'GATE OPEN' : holder ? `${holder.n.toUpperCase()} HAS THE KEY` : snap.keys.some((k) => k.eat) ? 'THE BOSS ATE THE KEY' : 'NOBODY HAS THE KEY';
    ctx.fillText(`LAST ONE OUT  ·  ${status}`, vw / 2, 28);
  } else ctx.fillText(`LEVEL ${snap.lv}  ·  PASSCODES ${done}/${snap.keys.length}`, vw / 2, 28);
  const w = snap.wave;
  ctx.font = 'bold 20px ui-sans-serif, system-ui';
  const mineEsc = me() && me().es;
  if (race && mineEsc) {
    ctx.fillStyle = '#76ff03';
    ctx.fillText(`YOU GOT OUT ${['', '1ST', '2ND', '3RD'][mineEsc] || mineEsc + 'TH'}!  ·  GATE CLOSES IN ${Math.ceil(snap.ct)}s`, vw / 2, 56);
  } else if (race && snap.ct > 0) {
    ctx.fillStyle = Math.sin(t * 10) > 0 ? '#ff5252' : '#ffca28';
    ctx.fillText(`GATE CLOSES IN ${Math.ceil(snap.ct)}s  ·  GET OUT!`, vw / 2, 56);
  } else if (w.s === 'calm') {
    const urgent = w.t < 6;
    ctx.fillStyle = urgent && Math.sin(t * 10) > 0 ? '#ff5252' : '#ffca28';
    ctx.fillText(`${w.i === 0 ? 'SWARM' : 'NEXT SWARM'} IN ${Math.ceil(w.t)}s`, vw / 2, 56);
  } else {
    ctx.fillStyle = '#ff5252';
    ctx.fillText(`SWARM ${w.i}  ·  ${w.left} LEFT`, vw / 2, 56);
  }

  // boss health bar
  if (snap.boss) {
    const b = snap.boss, look = BOSS_LOOK[b.v % 4];
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(vw / 2 - 230, 74, 460, 34);
    ctx.font = 'bold 12px ui-sans-serif, system-ui';
    ctx.fillStyle = look.accent;
    const tag = b.st === 'stun' ? '  ·  STUNNED!' : b.en ? '  ·  ENRAGED' : '';
    ctx.fillText(`${b.n.toUpperCase()}${b.ate ? `  ·  ATE ${b.ate} KEY${b.ate > 1 ? 'S' : ''}` : ''}${tag}`, vw / 2, 89);
    bar(vw / 2 - 210, 95, 420, 7, b.hp, '#e53935');
  }

  // top-right
  ctx.textAlign = 'right';
  ctx.font = 'bold 14px ui-sans-serif, system-ui';
  ctx.fillStyle = '#ddd';
  if (mine) {
    ctx.font = 'bold 20px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText(`${(mine.sc || 0).toLocaleString()} PTS`, vw - 16, 26);
    if (mine.sk > 1) {
      const w = ctx.measureText(`${(mine.sc || 0).toLocaleString()} PTS`).width;
      ctx.font = 'bold 13px ui-sans-serif, system-ui';
      ctx.fillStyle = '#ff9100';
      ctx.fillText(`STREAK ×${mine.sk}`, vw - 26 - w, 25);
    }
  }
  ctx.font = 'bold 12px ui-sans-serif, system-ui';
  ctx.fillStyle = '#ddd';
  ctx.fillText(`KILLS ${mine ? mine.k : 0}   ·   `, vw - 16 - ctx.measureText(`ZOMBIES ${snap.z.length}`).width, 46);
  ctx.fillStyle = '#9ccc65';
  ctx.fillText(`ZOMBIES ${snap.z.length}`, vw - 16, 46);

  // bottom-left: health, armor, weapon, upgrades
  if (mine) {
    const bx = 16, by = vh - 104;
    // battery meter
    {
      const bat = mine.bat ?? 100, low = bat < 20;
      ctx.textAlign = 'left';
      ctx.font = 'bold 12px ui-sans-serif, system-ui';
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(bx - 6, by - 34, 300, 22);
      ctx.fillStyle = low && Math.sin(t * 8) > 0 ? '#ff5252' : '#ddd';
      ctx.fillText('🔋', bx, by - 18);
      bar(bx + 22, by - 27, 90, 9, bat / 100, bat < 20 ? '#ff5252' : bat < 45 ? '#ffca28' : '#76ff03', '#3a3f3a');
      const key = pad.active ? (pad.ps ? 'L1' : 'LB') : 'F';
      const note = !mine.lsw ? `FLASHLIGHT OFF (${key})` : bat <= 0 ? 'BATTERY DEAD! Find batteries' : low ? 'BATTERY LOW' : `${bat}%  ·  ${key} light on/off`;
      ctx.fillStyle = !mine.lsw ? '#90caf9' : low ? '#ff8a80' : '#bbb';
      ctx.fillText(note, bx + 120, by - 18);
    }
    if (mine.bt > 0) {
      const ending = mine.bt <= 3;
      ctx.textAlign = 'left';
      ctx.font = 'bold 14px ui-sans-serif, system-ui';
      ctx.fillStyle = ending && Math.sin(t * 20) > 0 ? '#8d8a5a' : '#fff59d';
      ctx.fillText(`🔦 WIDE BEAM ${Math.ceil(mine.bt)}s${ending ? '  (fading)' : ''}`, bx, by - 44);
    }
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx - 6, by - 10, 300, 104);
    ctx.textAlign = 'left';
    ctx.font = 'bold 12px ui-sans-serif, system-ui';
    ctx.fillStyle = '#bbb';
    ctx.fillText('HEALTH', bx, by + 4);
    bar(bx + 64, by - 6, 210, 12, mine.hp / 100, mine.hp > 35 ? '#66bb6a' : '#ef5350');
    ctx.fillStyle = '#bbb';
    ctx.fillText('ARMOR', bx, by + 24);
    if (mine.arM > 0) bar(bx + 64, by + 14, 210 * (mine.arM / 150), 12, mine.ar / mine.arM, '#90a4ae');
    else { ctx.fillStyle = '#666'; ctx.fillText('none: find armor or loot crates', bx + 64, by + 24); }
    ctx.font = 'bold 22px ui-sans-serif, system-ui';
    ctx.fillStyle = '#fff';
    ctx.fillText(`${WNAME[mine.w]}  ${mine.w === 'pistol' ? '∞' : mine.am}`, bx, by + 56);
    ctx.font = '12px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ffd54f';
    const u = mine.up || { dmg: 0, rate: 0, mag: 0 };
    ctx.fillText(`DMG ${'■'.repeat(u.dmg)}${'□'.repeat(5 - u.dmg)}   RATE ${'■'.repeat(u.rate)}${'□'.repeat(5 - u.rate)}   MAG ${'■'.repeat(u.mag)}${'□'.repeat(5 - u.mag)}`, bx, by + 80);
  }

  // passcode card for keys you carry
  const codes = snap.myCodes || [];
  if (codes.length) {
    ctx.textAlign = 'center';
    const cx = vw / 2, cy = vh - 64;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - 150, cy - 34, 300, 26 + codes.length * 30);
    ctx.font = 'bold 12px ui-sans-serif, system-ui';
    ctx.fillStyle = '#bbb';
    ctx.fillText('PASSCODE: TYPE IT INTO THE GATE KEYPAD', cx, cy - 16);
    codes.forEach((c, i) => {
      const owner = snap.p.find((p) => p.id === c.o);
      ctx.font = 'bold 26px ui-monospace, Menlo, monospace';
      ctx.fillStyle = owner ? owner.c : '#fff';
      ctx.fillText(c.code.split('').join(' '), cx, cy + 14 + i * 30);
    });
  }

  // objective arrow
  if (mine && !mine.dd) {
    const tg = objectiveTarget(mine);
    const v = pview.get(myId);
    if (tg && v) {
      const dx = tg.x - v.x, dy = tg.y - v.y;
      const dist = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const sx = tg.x - cam.x, sy = tg.y - cam.y;
      const onScreen = sx > 40 && sy > 80 && sx < vw - 40 && sy < vh - 120;
      ctx.save();
      if (onScreen) {
        ctx.translate(sx, sy - 34 + Math.sin(t * 4) * 4);
        ctx.rotate(Math.PI / 2);
      } else {
        const r = Math.min(vw, vh) / 2 - 60;
        ctx.translate(vw / 2 + Math.cos(ang) * r, vh / 2 + Math.sin(ang) * r);
        ctx.rotate(ang);
      }
      ctx.fillStyle = '#ffd54f';
      ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
      if (!onScreen) {
        const r = Math.min(vw, vh) / 2 - 90;
        ctx.textAlign = 'center';
        ctx.font = 'bold 11px ui-sans-serif, system-ui';
        ctx.fillStyle = '#ffd54f';
        ctx.fillText(`${tg.label} ${Math.round(dist / 10)}m`, vw / 2 + Math.cos(ang) * r, vh / 2 + Math.sin(ang) * r);
      }
    }
  }

  // context prompts
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px ui-sans-serif, system-ui';
  if (mine && !mine.dn && !mine.dd) {
    const v = pview.get(myId);
    let prompt = null;
    const downed = snap.p.find((p) => p.dn && p.id !== myId && Math.hypot(p.x - mine.x, p.y - mine.y) < 60);
    const E = btn('interact');
    if (downed) prompt = `Hold ${E} to revive ${downed.n}`;
    else if (nearKeypad() && !keypadOpen) prompt = snap.gate ? 'Gate is open, get through!' : `Press ${E} to use the keypad`;
    else if (snap.cr.some((c) => Math.hypot(c[1] - mine.x, c[2] - mine.y) < 50)) prompt = mine.op > 0 ? 'Opening…' : `Hold ${E} to open the loot crate`;
    if (prompt && v) {
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      const tw = ctx.measureText(prompt).width + 24;
      ctx.fillRect(vw / 2 - tw / 2, vh / 2 + 44, tw, 28);
      ctx.fillStyle = '#fff';
      ctx.fillText(prompt, vw / 2, vh / 2 + 64);
    }
  }
  if (mine && mine.dn) {
    ctx.font = 'bold 26px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ff5252';
    ctx.fillText(`YOU'RE DOWN: ${mine.bl}s`, vw / 2, vh / 2 - 60);
    ctx.font = '15px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ddd';
    ctx.fillText(mine.sw ? `SECOND WIND: getting back up in ${Math.ceil(mine.sw)}s…` : 'A teammate must hold E next to you to revive you', vw / 2, vh / 2 - 34);
  } else if (mine && mine.dd) {
    ctx.font = 'bold 24px ui-sans-serif, system-ui';
    ctx.fillStyle = '#bbb';
    ctx.fillText('YOU DIED: SPECTATING', vw / 2, vh / 2 - 60);
    ctx.font = '15px ui-sans-serif, system-ui';
    ctx.fillText('You come back if your team escapes this level', vw / 2, vh / 2 - 34);
  }

  if (snap.st === 'intermission') {
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(0, vh / 2 - 70, vw, 120);
    ctx.font = 'bold 44px ui-sans-serif, system-ui';
    ctx.fillStyle = '#76ff03';
    ctx.fillText(`LEVEL ${snap.lv} ESCAPED`, vw / 2, vh / 2 - 10);
    ctx.font = '18px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ddd';
    const picking = snap.p.filter((p) => p.pick).length;
    ctx.fillText(picking ? `Picking perks… next area in ${Math.ceil(snap.it)}s` : `Next area in ${Math.ceil(snap.it)}…  Upgrades and perks carry over.`, vw / 2, vh / 2 + 28);
    updatePerkHint();
  }
  if (mine && mine.pk && mine.pk.length) drawPerkList(mine.pk, vw, vh);

  // message feed
  ctx.font = 'bold 15px ui-sans-serif, system-ui';
  let my = snap.boss ? 132 : 100;
  for (let i = banners.length - 1; i >= 0; i--) {
    const b = banners[i];
    b.life -= dt;
    if (b.life <= 0) { banners.splice(i, 1); continue; }
  }
  for (const b of banners) {
    ctx.globalAlpha = Math.min(1, b.life);
    const tw = ctx.measureText(b.text).width + 24;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(vw / 2 - tw / 2, my - 18, tw, 26);
    ctx.fillStyle = '#fff';
    ctx.fillText(b.text, vw / 2, my);
    my += 30;
  }
  ctx.globalAlpha = 1;

  // ambient groans
  if (actx && performance.now() - lastGroan > 2500 && snap.z.length) {
    const v = pview.get(myId);
    const near = v && snap.z.some((z) => Math.hypot(z[2] - v.x, z[3] - v.y) < 400);
    if (near && Math.random() < 0.02) {
      lastGroan = performance.now();
      beep(70 + Math.random() * 40, 0.7, 0.06, 'sawtooth', -20);
    }
  }
}

connect();
requestAnimationFrame(frame);
