// Swarmlock client: menus, lobby, input, rendering, HUD, sound.
import { Music } from './music.js';
import { createWorld3D, obstacleHeight, paintShadows } from './world3d.js';
import { Voice } from './voice.js';
import { GunSounds } from './sounds.js';
import { Zombies } from './zombies.js';
import { S, SettingsMenu, ACTIONS, actionFor, keyName, padName, resScale } from './settings.js';
const music = new Music();
const $ = (id) => document.getElementById(id);
const canvas = $('game');
const ctx = canvas.getContext('2d');
const w3 = createWorld3D(ctx);   // height and perspective for the top-down view

const voice = new Voice((bytes) => { if (ws && ws.readyState === 1 && ws.bufferedAmount < 64000) ws.send(bytes); });
const guns = new GunSounds();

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
  { skin: '#4d5257', belly: '#7d8a3a', accent: '#c6ff00' },  // The Colossus: stone grey, acid inside
];
const WSHORT = { pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rifle: 'RIFLE', flamer: 'FLAMER', dualp: 'DUALS', dualsmg: 'DUAL SMG', magnum: 'MAGNUM', crossbow: 'XBOW', lmg: 'LMG', launcher: 'LAUNCHER', tesla: 'TESLA', minigun: 'MINIGUN' };
const WNAME = { pistol: 'PISTOL', smg: 'SMG', shotgun: 'SHOTGUN', rifle: 'RIFLE', flamer: 'FLAMETHROWER', dualp: 'DUAL PISTOLS', dualsmg: 'DUAL SMGS',
  magnum: 'MAGNUM', crossbow: 'CROSSBOW', lmg: 'LMG', launcher: 'GRENADE LAUNCHER', tesla: 'TESLA GUN', minigun: 'MINIGUN' };
const POWER_TIME = 90;   // seconds the map lights stay on (same as the server)

// ---------------- networking ----------------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.binaryType = 'arraybuffer';
  ws.onopen = () => { $('hostBtn').disabled = false; $('joinBtn').disabled = false; };
  ws.onmessage = (e) => { if (typeof e.data === 'string') onMessage(JSON.parse(e.data)); else voice.receive(e.data); };
  ws.onclose = () => {
    inGame = false;
    music.stop();
    lobbyCode = null; voice.drop();
    closeKeypad(); closeLoot();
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
      closePerkPick(); closeLoot();
      renderLobby(m);
      show('lobby');
      break;
    case 'host':
      hostId = m.hostId;
      if (!$('over').classList.contains('hidden')) { $('againBtn').classList.toggle('hidden', hostId !== myId); $('overWait').classList.toggle('hidden', hostId === myId); }
      break;
    case 'note':
      $('squadNote').textContent = m.msg;
      break;
    case 'error':
      $('menuErr').textContent = m.msg;
      break;
    case 'level':
      map = m;
      clipZones();
      buildGround();
      resetMinimap();
      if (m.lv === 1) setTimeout(() => banners.push({ text: 'Gunshots are loud: zombies in the dark come to the noise. Turn your light off to sneak.', life: 6 }), 4000);
      pview.clear(); zview.clear(); particles.length = 0; flames.length = 0; floaters.length = 0; pings.length = 0; arcs.length = 0; banners.length = 0; lights.length = 0;
      inGame = true;
      if (actx && actx.state === 'suspended') actx.resume();
      music.start();
      closeKeypad();
      closePerkPick();
      for (const s of ['menu', 'lobby', 'over']) $(s).classList.add('hidden');
      break;
    case 's':
      // crates and items on the ground are only sent when something changed
      if (!m.pk) { if (!snap) break; m.pk = snap.pk; m.cr = snap.cr; }
      handleFx(m.fx || []);
      snap = m;
      squadGone();
      music.update(m);
      hostId = m.host;
      if (keypadOpen && (m.p.find((p) => p.id === myId)?.hk || !nearKeypad())) closeKeypad();   // dragged off, knocked down or walked away
      break;
    case 'loot':
      openLoot(m);
      break;
    case 'lootDone':
      lootTaken(m.i);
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
      closePerkPick(); closeLoot();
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
  leaveGame();
};
function leaveGame() {
  send({ t: 'leave' });
  inGame = false; snap = null; map = null;
  music.stop(); lobbyCode = null; lobbySquad = -1; voice.drop();
  closeKeypad(); closePerkPick(); closeLoot();
  history.replaceState(null, '', location.pathname);
  show('menu');
}

let lanBase = null;
fetch('/info').then((r) => r.json()).then((info) => {
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  if (local && info.public) lanBase = info.public;       // works for friends anywhere, and allows voice chat
  else if (local && info.lan.length) lanBase = `http://${info.lan[0]}:${info.port}`;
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
$('mapBtn').onclick = () => send({ t: 'map', d: 1 });

// ---- voice chat ----
async function micToggle() {
  if (voice.on) voice.stop();
  else {
    voice.attach(actx);
    updateMic('Asking for your microphone…');
    await voice.start();
    if (voice.on && !lobbyCode) voice.stop();
    if (voice.error && inGame) banners.push({ text: micError(), life: 6 });
  }
  updateMic();
}
function micError() {
  return voice.error === 'insecure'
    ? `The browser only allows microphones on a secure link.${lanBase && lanBase.startsWith('https') ? ' Open ' + lanBase : ' Join with the host\'s https invite link.'}`
    : voice.error;
}
// Your squad right now, or -1: nobody picked one yet, or Last One Out.
let lobbySquad = -1;
const talkSquad = () => (inGame ? mySquad() : lobbySquad);
function squadGone() {   // never carry on to everyone with something meant for the squad
  if (!voice.squad || talkSquad() >= 0) return;
  if (voice.on) voice.stop();
  voice.held = false; voice.setChannel(false); updateMic();
}
function updateMic(note) {
  const b = $('micBtn');
  b.classList.toggle('on', voice.on);
  b.querySelector('b').textContent = `🎤 VOICE CHAT: ${!voice.on ? 'OFF' : voice.squad ? 'SQUAD' : 'EVERYONE'}`;
  b.querySelector('span').textContent = note || (voice.error ? micError()
    : voice.on ? (S.ptt ? `Hold ${keyName(S.keys.voice)} for everyone, ${keyName(S.keys.voiceSq)} for your squad` : voice.squad ? 'Only your squad can hear you. Click to turn your mic off' : 'Everyone can hear you. Click to turn your mic off')
      : `Click to talk to everyone, or press ${keyName(S.keys.voiceSq)} for your squad only`);
}
$('micBtn').onclick = () => { initAudio(); if (!voice.on) voice.setChannel(false); micToggle(); };
function voiceKey(down, squad = false) {
  if (!down) { if (S.ptt && voice.squad === squad) voice.held = false; return; }
  if (squad && talkSquad() < 0) {
    const text = gameMode === 'race' ? 'There are no squads in Last One Out' : 'Pick a squad first to talk to it';
    if (inGame) banners.push({ text, life: 3 }); else updateMic(text);
    return;
  }
  const same = voice.squad === squad;
  voice.setChannel(squad);
  if (S.ptt) { voice.held = true; if (!voice.on) micToggle(); }
  else if (!voice.on || same) micToggle();
  else updateMic();
}
// who is talking, shown in the lobby list
setInterval(() => {
  if (inGame) return;
  for (const li of document.querySelectorAll('#plist li[data-id]')) {
    const id = Number(li.dataset.id);
    li.classList.toggle('talking', voice.talking(id, id === myId));
    li.classList.toggle('sqtalk', voice.talking(id, id === myId) && voice.toSquad(id, id === myId));
    li.classList.toggle('muted', id !== myId && voice.isMuted(id));
  }
}, 100);

function renderLobby(m) {
  const nBots = m.botPlan.reduce((a, b) => a + b, 0);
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
      if (m.squads.length && p.sq >= 0) {
        dot.style.background = m.squads[p.sq].color;
        const sq = document.createElement('span');
        sq.className = 'tagx'; sq.style.color = m.squads[p.sq].color; sq.textContent = m.squads[p.sq].name;
        li.append(sq);
      }
      if (m.classes[p.cl]) {
        const c = document.createElement('span');
        c.className = 'tagx'; c.style.color = m.classes[p.cl].color; c.textContent = m.classes[p.cl].name;
        li.append(c);
      }
      li.dataset.id = p.id;
      if (p.id !== myId) { li.title = 'Click to mute or unmute this player for you'; li.onclick = () => voice.toggleMute(p.id); }
      if (p.id === m.hostId) {
        const tag = document.createElement('span');
        tag.className = 'tagx';
        tag.textContent = 'HOST';
        li.append(tag);
      }
    } else if (i < m.players.length + nBots) {
      li.className = 'empty botslot';
      li.textContent = '🤖 Bot will fill this slot';
    } else {
      li.className = 'empty';
      li.textContent = 'Open slot';
    }
    list.append(li);
  }
  lobbySquad = m.squads.length ? (m.players.find((p) => p.id === myId) || {}).sq ?? -1 : -1;
  squadGone();
  renderSquads(m);
  renderClasses(m);
  updateMic();
  const amHost = m.hostId === myId;
  $('mapBtn').disabled = !amHost;
  $('mapBtn').querySelector('b').textContent = `FIRST MAP: ${m.map.name}`;
  $('mapBtn').querySelector('span').textContent = m.map.id === 'deadcity' ? 'Giant: streets, hospital, police station, school and a basement' : 'A smaller, single-place map';
  gameMode = m.mode || 'coop';
  $('modeHint').classList.toggle('hidden', !(amHost && pad.active));
  $('modeHint').textContent = `🎮 D-pad ◀ ▶ to switch mode  ·  ${pad.ps ? '□' : 'X'} bots on/off  ·  ${pad.ps ? '✕' : 'A'} to start`;
  botsOn = !!m.bots;
  const bb = $('botsBtn');
  bb.classList.toggle('on', botsOn);
  bb.disabled = !amHost;
  bb.querySelector('b').textContent = `BOTS: ${botsOn ? 'ON' : 'OFF'}`;
  bb.querySelector('span').textContent = botsOn
    ? (nBots ? `${nBots} bot${nBots === 1 ? '' : 's'} will join${m.squads.length ? ' to fill your squads to 3' : ''}` : m.squads.length ? 'Every squad in use is full: no bots needed' : 'Enough players: no bots needed')
    : amHost ? m.squads.length ? 'Turn on to fill squads that have a player in them' : `Turn on to play with at least ${m.botFill} survivors` : 'Only the host can turn bots on';
  for (const b of document.querySelectorAll('#modeRow .mode')) {
    b.classList.toggle('on', b.dataset.mode === gameMode);
    b.disabled = !amHost;
    b.title = amHost ? '' : 'Only the host can change the mode';
  }
  $('startBtn').classList.toggle('hidden', !amHost);
  $('waitMsg').classList.toggle('hidden', amHost);
  const total = m.players.length + nBots;
  $('startBtn').textContent = total === 1 ? 'Start solo'
    : `Start game (${total} players${total > m.players.length ? ', ' + (total - m.players.length) + ' bots' : ''})`;
}

// Everyone has a class, in every mode.
function renderClasses(m) {
  const mine = (m.players.find((p) => p.id === myId) || {}).cl ?? -1;
  $('classNote').textContent = m.classes[mine] ? m.classes[mine].desc : "Click a class to pick it. If you don't pick, you get one your squad needs.";
  $('classRow').replaceChildren(...m.classes.map((c, i) => {
    const b = document.createElement('button'), t = document.createElement('b'), d = document.createElement('span');
    b.className = 'mode' + (mine === i ? ' on' : ''); b.style.borderColor = c.color; b.title = c.desc;
    t.textContent = c.name; t.style.color = c.color; d.textContent = c.short;
    b.append(t, d);
    b.onclick = () => send({ t: 'class', c: mine === i ? -1 : i });
    return b;
  }));
}

// Co-op: pick red, blue or green. Whoever doesn't pick goes to the emptiest squad.
function renderSquads(m) {
  const row = $('squadRow');
  row.classList.toggle('hidden', !m.squads.length);
  $('squadNote').textContent = m.squads.length ? "Click a squad to join it. If you don't pick, you go to the emptiest one." : '';
  const mine = (m.players.find((p) => p.id === myId) || {}).sq;
  row.replaceChildren(...m.squads.map((q, i) => {
    const b = document.createElement('button'), n = m.players.filter((p) => p.sq === i).length;
    b.className = 'mode' + (mine === i ? ' on' : '');
    b.style.borderColor = q.color; b.disabled = n >= q.size && mine !== i;
    const t = document.createElement('b'), d = document.createElement('span');
    t.textContent = q.name; t.style.color = q.color; d.textContent = `${n} of ${q.size}${m.botPlan[i] ? ` +${m.botPlan[i]} 🤖` : ''}`;
    b.append(t, d);
    b.onclick = () => send({ t: 'squad', s: mine === i ? -1 : i });
    return b;
  }));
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
  if (!p || !map || p.es || p.dn || p.dd) return false;
  return Math.hypot(p.x - map.keypad.x, p.y - map.keypad.y) < 80;
}
function openKeypad() {
  keypadOpen = true;
  kpValue = '';
  updateKeypad();
  $('keypad').classList.remove('hidden');
  dropKeys();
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
function dropKeys() { for (const k in keys) keys[k] = false; mouse.down = false; voice.held = false; }
// Is the key for this action held? Arrows and Space keep working unless you gave them another job.
const SPARE = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', shoot: 'Space' };
const held = (a) => !!keys[S.keys[a]] || !!(SPARE[a] && keys[SPARE[a]] && !actionFor(SPARE[a]));

const menu = new SettingsMenu($('settings'), {
  voice, micToggle: () => { initAudio(); if (!voice.on) voice.setChannel(false); return micToggle(); },
  change: applySettings,
  players: () => inGame && snap ? snap.p.map((p) => ({ id: p.id, name: p.n, color: p.c, me: p.id === myId, bot: p.bot }))
    : [...document.querySelectorAll('#plist li[data-id]')].map((li) => ({ id: Number(li.dataset.id), name: li.children[1].textContent, color: li.children[0].style.background, me: Number(li.dataset.id) === myId })),
  canLeave: () => inGame, leave: () => leaveGame(), ps: () => pad.ps,
});
function toggleMenu() { if (menu.open) menu.hide(); else { closeKeypad(); dropKeys(); menu.show(); } }
function applySettings() {
  w3.setFlat(S.detail === 'flat');
  canvas.style.filter = S.bright === 100 ? '' : `brightness(${S.bright / 100})`;
  if (sfx) sfx.gain.value = S.sfx / 100;
  music.setLevel(S.music / 100);
  voice.setVolume(S.voice / 100);
  voice.ptt = S.ptt;
}
for (const b of document.querySelectorAll('.openSettings')) b.onclick = () => { initAudio(); menu.show(); };

// Things that happen once when you press a key, mouse button or controller button.
function act(a) {
  if (a === 'swap') send({ t: 'swap' });
  else if (a === 'reload') send({ t: 'reload' });
  else if (a === 'carry') send({ t: 'carry' });
  else if (a === 'throw') throwIt();
  else if (a === 'cannon') toggleTree();
  else if (a === 'rail') fireRailgun();
  else if (a === 'nextThrow') { send({ t: 'nextThrow' }); beep(1300, 0.02, 0.05, 'square', 400); }
  else if (a.startsWith('slot')) { send({ t: 'slot', n: Number(a[4]) }); beep(1500, 0.02, 0.05, 'square', -500); }
  else if (a === 'light') { send({ t: 'light' }); beep(1800, 0.02, 0.05, 'square', 1200); }
  else if (a === 'music') banners.push({ text: music.toggleMute() ? 'Music off' : 'Music on', life: 2 });
  else if (a === 'interact') { if (me() && me().hk) { send({ t: 'mash' }); return; } if (nearKeypad()) { openKeypad(); kpSel = 0; highlightKeypad(); } }
  else if (a === 'voice') voiceKey(true);
  else if (a === 'voiceSq') voiceKey(true, true);
  else if (a === 'skill') { const p = me(); if (p && p.sp > 0 && !loot.open) send({ t: 'claim' }); }
}

const GAME_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyE', 'KeyQ', 'Space'];
addEventListener('keydown', (e) => {
  if (menu.open) {
    if (menu.bind('keys', e.code)) e.preventDefault();
    else if (e.code === 'Escape') menu.hide();
    return;
  }
  // push to talk and the mic key work in the lobby and with the keypad or perk cards open
  if ((e.code === S.keys.voice || e.code === S.keys.voiceSq) && !e.repeat && (inGame ? keypadOpen || perk.open : !$('lobby').classList.contains('hidden'))) { initAudio(); voiceKey(true, e.code === S.keys.voiceSq); e.preventDefault(); return; }
  if (!inGame) return;
  if (e.code === 'Escape' && tree.open) { toggleTree(false); e.preventDefault(); return; }
  if (e.code === 'Escape' && !keypadOpen) { toggleMenu(); e.preventDefault(); return; }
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
  const a = actionFor(e.code);
  if (a || GAME_KEYS.includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys[e.code] = true;
  const n = loot.open && /^(?:Digit|Numpad)([1-4])$/.exec(e.code);
  if (n) { pickLoot(Number(n[1]) - 1); return; }
  if (a === 'ping') pingAt('mouse'); else if (a) act(a);
});
addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === S.keys.voice) voiceKey(false); if (e.code === S.keys.voiceSq) voiceKey(false, true); });
addEventListener('blur', dropKeys);
addEventListener('resize', () => menu.redraw());
addEventListener('mousedown', (e) => { if (menu.open && menu.bind('keys', 'Mouse' + e.button)) { e.preventDefault(); e.stopPropagation(); eatClick = true; setTimeout(() => { eatClick = false; }, 400); } }, true);
let eatClick = false;   // the click that set a control shouldn't also press a button
addEventListener('click', (e) => { if (eatClick) { eatClick = false; e.stopPropagation(); e.preventDefault(); } }, true);
$('settings').addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('mousemove', (e) => { mouse.x = e.clientX; mouse.y = e.clientY; aimSource = 'mouse'; });
canvas.addEventListener('mousedown', (e) => {
  const code = 'Mouse' + e.button, a = actionFor(code);
  if (e.button) e.preventDefault();
  keys[code] = true;
  if (!inGame || keypadOpen || perk.open) return;
  if (a === 'ping' || (!a && e.button === 1)) pingAt('mouse');   // middle click pings too
  else if (a) act(a);
});
addEventListener('mouseup', (e) => { keys['Mouse' + e.button] = false; if (S.keys.voice === 'Mouse' + e.button) voiceKey(false); if (S.keys.voiceSq === 'Mouse' + e.button) voiceKey(false, true); });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('wheel', (e) => {
  if (!inGame || keypadOpen || perk.open || performance.now() - wheelT < 110) return;
  wheelT = performance.now();
  send({ t: 'swap', d: e.deltaY < 0 ? -1 : 1 });
}, { passive: true });
let wheelT = 0;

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
  return pad.active && action in S.pad ? padName(S.pad[action], pad.ps) : keyName(S.keys[action]);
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

  if (S.ptt && pad.prev[S.pad.voice] && !down(S.pad.voice)) voice.held = false;   // let go of talk, whatever is on screen

  if (menu.open) {
    if (menu.wait && menu.wait.kind === 'keys' && (pressed(1) || pressed(9))) { menu.wait = null; menu.draw(true); pad.prev = gp.buttons.map((b) => b.pressed || b.value > 0.35); return; }
    const b = menu.wait && menu.wait.kind === 'pad' ? gp.buttons.findIndex((_, i) => pressed(i)) : -1;
    if (b >= 0) menu.bind('pad', b);
    else if (!menu.wait) {
      if (pressed(12)) menu.move(-1);
      if (pressed(13)) menu.move(1);
      if (pressed(14)) menu.side(-1);
      if (pressed(15)) menu.side(1);
      if (pressed(0)) menu.press();
      else if (pressed(1) || pressed(9)) menu.hide();
    }
    pad.mx = pad.my = 0; pad.shoot = pad.interact = pad.sprint = false;
  } else if (perk.open) {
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
    const P = S.pad, free = (i) => !Object.values(P).includes(i);
    pad.shoot = down(P.shoot) || (free(5) && down(5));
    pad.interact = down(P.interact);
    // press once to start running; it stops when you let go of the stick
    if (pressed(P.sprint)) pad.sprint = true;
    if (Math.hypot(lx, ly) < 0.3 && !down(P.sprint)) pad.sprint = false;
    if (tree.open) {
      if (pressed(14)) tree.sel = (tree.sel + 2) % 3;
      if (pressed(15)) tree.sel = (tree.sel + 1) % 3;
      if (pressed(P.interact)) buyCannon(tree.sel);
    } else if (loot.open) {
      if (pressed(14)) moveLoot(-1);
      if (pressed(15)) moveLoot(1);
      if (pressed(13)) pickLoot(loot.sel);
    }
    const usedByLoot = (i) => (tree.open && (i === 14 || i === 15 || i === P.interact)) || (loot.open && i >= 13 && i <= 15);
    for (const a in P) if (a !== 'shoot' && a !== 'sprint' && pressed(P[a]) && !usedByLoot(P[a])) { if (a === 'ping') pingAt('aim'); else act(a); }
    if (pressed(9)) toggleMenu();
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
    } else if (!$('lobby').classList.contains('hidden') && pressed(S.pad.voice)) {
      initAudio(); voiceKey(true);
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
  const can = !keypadOpen && !menu.open;
  send({
    t: 'input',
    up: can && held('up'), down: can && held('down'), left: can && held('left'), right: can && held('right'),
    mx: +pad.mx.toFixed(2), my: +pad.my.toFixed(2),
    shoot: can && (held('shoot') || pad.shoot), sprint: can && (held('sprint') || !!pad.sprint),
    interact: can && (held('interact') || pad.interact), aim,
  });
}, 1000 / 30);

// ---------------- audio ----------------
const horde = new Zombies();
let actx = null, noiseBuf = null, sfx = null;   // sfx: volume for everything except music and voices
function initAudio() {
  if (actx) return;
  try {
    actx = new AudioContext();
    noiseBuf = actx.createBuffer(1, actx.sampleRate * 0.5, actx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    sfx = actx.createGain(); sfx.connect(actx.destination);
    music.attach(actx);
    voice.attach(actx);
    guns.attach(actx, sfx);
    horde.attach(actx, sfx);
    applySettings();
  } catch (e) { console.warn("Sound is off:", e); actx = null; }
}
// where a sound is, seen from you
function fromMe(x, y) { const p = pview.get(myId) || { x: cam.x + innerWidth / 2, y: cam.y + innerHeight / 2 }; return [x - p.x, y - p.y]; }
function volAt(x, y) {
  const p = pview.get(myId) || { x: cam.x + innerWidth / 2, y: cam.y + innerHeight / 2 };
  return Math.max(0, 1 - Math.hypot(x - p.x, y - p.y) / 1100) * (sameFloor(y, p.y) ? 1 : 0.15);
}
function noise(dur, freq, vol, type = 'lowpass') {
  if (!actx || vol <= 0.01) return;
  const src = actx.createBufferSource(); src.buffer = noiseBuf;
  const f = actx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
  const g = actx.createGain();
  const t = actx.currentTime;
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(sfx);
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
  o.connect(g).connect(sfx);
  o.start(t); o.stop(t + dur);
}

// ---------------- effects ----------------
const arcs = [];   // tesla lightning: { pts: [x, y, ...], life }
function handleFx(list) {
  for (const f of list) {
    switch (f.k) {
      case 'shot': {
        if (actx) {
          const p = pview.get(myId) || { x: f.x, y: f.y }, d = Math.hypot(f.x - p.x, f.y - p.y);
          // the flamethrower and minigun fire so often that every other shot is enough to hear
          const every = f.w === 'flamer' ? 3 : f.w === 'minigun' ? 2 : 1;
          if (shotN++ % every === 0) guns.play(f.w, sameFloor(f.y, p.y) ? d / 1500 : 0.85, (f.x - p.x) / 700);
        }
        if (f.w === 'flamer') {
          spawnFlameStream(f.x, f.y, f.a);
          lights.push({ x: f.x + Math.cos(f.a) * 110, y: f.y + Math.sin(f.a) * 110, r: 230, life: 0.12, max: 0.12 });
          lights.push({ x: f.x + Math.cos(f.a) * 240, y: f.y + Math.sin(f.a) * 240, r: 200, life: 0.12, max: 0.12 });
        }
        else if (f.w !== 'crossbow') lights.push({ x: f.x + Math.cos(f.a) * 24, y: f.y + Math.sin(f.a) * 24, r: 140, life: 0.06, max: 0.06 });
        break;
      }
      case 'power':
        if (f.on) { noise(0.15, 1600, 0.5); beep(70, 1.6, 0.18, 'sawtooth', 60); shake = Math.max(shake, 4); }
        else { beep(190, 1.4, 0.16, 'sawtooth', -150); noise(0.4, 300, 0.25); }
        break;
      case 'blast': {
        const vb = volAt(f.x, f.y);
        noise(0.7, 380, 0.7 * vb); beep(75, 0.5, 0.25 * vb, 'sawtooth', -35);
        shake = Math.max(shake, 11 * vb);
        for (let i = 0; i < 34; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 420, ['#ffb300', '#ff7043', '#fff59d', '#616161'][i % 4], 0.5);
        lights.push({ x: f.x, y: f.y, r: 330, life: 0.35, max: 0.35 });
        break;
      }
      case 'arc':
        arcs.push({ pts: f.pts, life: 0.14 });
        for (let i = 0; i < f.pts.length; i += 2) lights.push({ x: f.pts[i], y: f.pts[i + 1], r: 130, life: 0.14, max: 0.14 });
        break;
      case 'hit':
        for (let i = 0; i < 5; i++) spawnParticle(f.x, f.y, f.a + (Math.random() - 0.5) * 1.2, 60 + Math.random() * 140, '#7a1010', 0.4);
        splat(f.x, f.y, 4 + Math.random() * 5, 0.35);
        noise(0.05, 600, 0.12 * volAt(f.x, f.y));
        if (f.z && snap) { const z = snap.z.find((q) => q[0] === f.z); if (z) horde.hit(f.z, z[1], ...fromMe(f.x, f.y), performance.now() / 1000); }
        break;
      case 'die':
        for (let i = 0; i < 12; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 40 + Math.random() * 160, '#5a0d0d', 0.6);
        splat(f.x, f.y, f.t === 2 ? 26 : 16, 0.55);
        horde.die(f.t, f.p === 1, ...fromMe(f.x, f.y));
        break;
      case 'spark':
        for (let i = 0; i < 3; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 80, '#ffd54f', 0.15);
        break;
      case 'hurt':
        if (f.id === myId) { hurtFlash = 0.35; shake = 8; rumble(0.6, 0.4, 160); }
        noise(0.12, 500, 0.25 * volAt(f.x, f.y));
        if (f.z) horde.bite(f.z, ...fromMe(f.x, f.y));
        break;
      case 'down':
        beep(220, 0.6, 0.15, 'sawtooth', -150);
        break;
      case 'revive':
        beep(500, 0.15, 0.12, 'triangle', 400);
        break;
      case 'pick':
        if (f.id === myId) beep(f.kind === 'key' ? 880 : 660, 0.12, 0.12, 'triangle', 300);
        if (f.id === myId && f.kind === 'over') { banners.push({ text: 'OVERSHIELD! It soaks up every hit until it runs out', life: 4 }); beep(330, 0.6, 0.12, 'sine', 990); }
        if (f.id === myId && f.kind === 'dome') banners.push({ text: `SHIELD DOME! ${btn('throw')} throws it: zombies stay out and shots bounce back`, life: 5 });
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
        horde.say('bossroar', 0, ...fromMe(f.x, f.y), 0.9, 4);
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
      case 'stairs':
        if (f.id === myId) { for (let i = 0; i < 4; i++) setTimeout(() => noise(0.07, 500, 0.2), i * 110); }
        break;
      case 'block':
        noise(0.09, 1700, 0.3 * volAt(f.x, f.y), 'bandpass'); beep(620, 0.07, 0.07 * volAt(f.x, f.y), 'triangle', -160);
        for (let i = 0; i < 4; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 90 + Math.random() * 90, '#b3e5fc', 0.2);
        break;
      case 'deflect':
        beep(1250, 0.09, 0.06 * volAt(f.x, f.y), 'triangle', 500);
        lights.push({ x: f.x, y: f.y, r: 70, life: 0.1, max: 0.1 });
        break;
      case 'pea': {
        const v = pview.get(f.id);
        if (v) { v.peaA = f.a; v.peaT = performance.now(); }
        noise(0.035, 3800, 0.07 * volAt(f.x, f.y), 'highpass');
        break;
      }
      case 'cannon':
        if (f.id === myId) { beep(520, 0.12, 0.12, 'square', 260); setTimeout(() => beep(1040, 0.2, 0.1, 'square', 200), 100); banners.push({ text: `CANNON: ${CANNON[f.b][f.n][0].toUpperCase()}! ${CANNON[f.b][f.n][1]}`, life: 3 }); }
        break;
      case 'overend':
        beep(900, 0.4, 0.12 * volAt(f.x, f.y), 'sawtooth', -700); noise(0.25, 3000, 0.25 * volAt(f.x, f.y), 'bandpass');
        for (let i = 0; i < 26; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 100 + Math.random() * 200, '#b388ff', 0.5);
        break;
      case 'lockon':
        for (let i = 0; i < 3; i++) setTimeout(() => beep(1500 + i * 250, 0.06, 0.09 * volAt(f.x, f.y), 'square', 0), i * 210);
        break;
      case 'rail': {
        const p = snap && snap.p.find((q) => q.id === f.id), v = pview.get(f.id), [x, y] = p && v ? shoulder(p, v) : [f.x, f.y], vol = volAt(f.x, f.y);
        flash = f.id === myId ? 0.35 : Math.max(flash, 0.12 * vol);
        for (let i = 0; i < f.e.length; i += 2) {
          const L = Math.hypot(f.e[i] - x, f.e[i + 1] - y), a = Math.atan2(f.e[i + 1] - y, f.e[i] - x);
          // glowing dust along the beam, and a burst where it lands
          for (let d = 30; d < L; d += S.fx === 'low' ? 90 : 26) spawnParticle(x + Math.cos(a) * d, y + Math.sin(a) * d, a + (Math.random() < 0.5 ? 1.57 : -1.57), 30 + Math.random() * 110, Math.random() < 0.5 ? '#80d8ff' : '#b388ff', 0.7);
          for (let q = 0; q < 24; q++) spawnParticle(f.e[i], f.e[i + 1], Math.random() * 6.28, 120 + Math.random() * 380, ['#80d8ff', '#ffffff', '#7c4dff'][q % 3], 0.55);
          lights.push({ x: f.e[i], y: f.e[i + 1], r: 330, life: 0.45, max: 0.45 });
          rails.push({ x, y, ex: f.e[i], ey: f.e[i + 1], life: 0.6, max: 0.6, big: f.b });
          lights.push({ x: (f.x + f.e[i]) / 2, y: (f.y + f.e[i + 1]) / 2, r: 300, life: 0.25, max: 0.25 });
          setTimeout(() => { beep(2600, 0.28, 0.13 * vol, 'sawtooth', -2300); noise(0.3, 2200, 0.4 * vol, 'bandpass'); }, i * 35);
        }
        noise(0.7, 260, 0.5 * vol);
        lights.push({ x: f.x, y: f.y, r: 360, life: 0.3, max: 0.3 });
        if (f.id === myId) { shake = Math.max(shake, 16); rumble(1, 1, 400); }
        break;
      }
      case 'throw':
        noise(0.12, 900, 0.14 * volAt(f.x, f.y), 'bandpass');
        break;
      case 'dome':
        beep(220, 0.5, 0.14 * volAt(f.x, f.y), 'sine', 660); noise(0.25, 3000, 0.12 * volAt(f.x, f.y), 'highpass');
        lights.push({ x: f.x, y: f.y, r: 320, life: 0.4, max: 0.4 });
        break;
      case 'domeend':
        beep(700, 0.5, 0.12 * volAt(f.x, f.y), 'sine', -560); noise(0.3, 2600, 0.2 * volAt(f.x, f.y), 'bandpass');
        for (let i = 0; i < 40; i++) { const a = Math.random() * 6.28; spawnParticle(f.x + Math.cos(a) * 200, f.y + Math.sin(a) * 200, a, 40 + Math.random() * 120, '#80d8ff', 0.6); }
        break;
      case 'fire':
        noise(0.12, 5000, 0.3 * volAt(f.x, f.y), 'highpass'); noise(0.9, 500, 0.35 * volAt(f.x, f.y));
        lights.push({ x: f.x, y: f.y, r: 340, life: 0.5, max: 0.5 });
        break;
      case 'hooked':
        noise(0.35, 1500, 0.35 * volAt(f.x, f.y), 'bandpass'); beep(160, 0.3, 0.14 * volAt(f.x, f.y), 'sawtooth', -60);
        if (f.id === myId) { shake = 10; rumble(1, 0.6, 300); }
        break;
      case 'chain':
        noise(0.2, 3200, 0.3 * volAt(f.x, f.y), 'bandpass');
        for (let i = 0; i < 14; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 80 + Math.random() * 160, '#cfd8dc', 0.4);
        break;
      case 'totem':
        beep(330, 1.1, 0.14 * volAt(f.x, f.y), 'sine', 330); beep(495, 1.3, 0.08 * volAt(f.x, f.y), 'sine', 495);
        for (let i = 0; i < 30; i++) spawnParticle(f.x, f.y, Math.random() * 6.28, 60 + Math.random() * 200, '#69f078', 0.8);
        break;
      case 'totemend':
        noise(1.1, 420, 0.7 * volAt(f.x, f.y)); beep(520, 0.9, 0.18 * volAt(f.x, f.y), 'sawtooth', -460);
        if (volAt(f.x, f.y) > 0.4) { shake = 14; rumble(1, 0.8, 500); }
        for (let i = 0; i < 90; i++) { const a = Math.random() * 6.28; spawnParticle(f.x + Math.cos(a) * 60, f.y + Math.sin(a) * 60, a, 200 + Math.random() * 520, Math.random() < 0.6 ? '#69f078' : '#d9ffd9', 0.8); }
        lights.push({ x: f.x, y: f.y, r: 620, life: 0.7, max: 0.7 });
        break;
      case 'lvl':
        if (f.id === myId) {
          beep(660, 0.12, 0.12, 'triangle', 220); setTimeout(() => beep(990, 0.25, 0.12, 'triangle', 330), 110);
          for (let i = banners.length - 1; i >= 0; i--) if (banners[i].lvl) banners.splice(i, 1);
          banners.push({ lvl: 1, text: `SKILL POINT! Press ${btn('skill')} to use it, or risk it: +50% XP while you hold it, lost if you go down`, life: 5 });
        }
        floaters.push({ x: f.x, y: f.y - 40, text: 'LEVEL UP', color: '#b388ff', mine: f.id === myId, big: false, life: 1.6, max: 1.6 });
        break;
      case 'roll':
        if (f.id === myId) { banners.push({ text: 'ON A ROLL! Double damage for 5 seconds', life: 3 }); beep(440, 0.3, 0.14, 'sawtooth', 440); }
        break;
      case 'msg':
        if (f.id && f.id !== myId) break;
        banners.push({ text: f.text, life: 4 });
        if (banners.length > 4) banners.shift();
        break;
    }
  }
}

function spawnParticle(x, y, a, sp, color, life) {
  if (S.fx === 'low' && Math.random() < 0.65) return;
  particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, color, life, max: life });
}

function splat(x, y, size, alpha) {
  if (!ground || (S.fx === 'low' && Math.random() < 0.6)) return;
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
  const most = S.fx === 'low' ? 450 : 1400;
  if (flames.length > most) flames.splice(0, flames.length - most);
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
  bloodrush: 'Bloodrush', roll: 'On a Roll', laststand: 'Last Stand', beacon: 'Light Bearer',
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

// ---------------- shoulder cannon skill tree ----------------
// Three branches, bought from the top down with cannon points (one per XP level).
const CANNON = [
  ['PEA SHOOTER', ['Hot rounds', 'Double damage'], ['Fast barrel', 'Fires 65% faster'], ['Twin barrels', 'Shoots two zombies at once'], ['Burning rounds', 'Sets what it hits on fire']],
  ['RAILGUN', ['Railgun blast', 'Fire a beam through the crowd. Charges in 15 s'], ['Triple lock', 'Three lasers, three beams'], ['Overcharge', 'Bigger beams and explosions'], ['Quick coils', 'Charges in 10 s instead of 15']],
  ['SUPPORT', ['Long sight', 'Spots zombies from farther away'], ['Shield spark', 'Its kills can drop an overshield'], ['Guardian', "Keeps shooting while you're down"], ['Shared shield', 'Your overshield covers teammates near you']],
];
const tree = { open: false, sel: 0, key: '' };
function toggleTree(on = !tree.open) {
  tree.open = on; tree.key = '';
  $('tree').classList.toggle('hidden', !on);
  if (on) drawTree();
}
// The railgun only fires when it's charged; the server checks that too.
function fireRailgun() {
  const p = me();
  if (!p || p.dd || p.es) return;
  if (p.cn[1] && p.rg >= 1 && !p.lk) send({ t: 'rail' });
  else if (!p.lk) { beep(180, 0.08, 0.06, 'square', -60); if (!p.cn[1]) banners.push({ text: `No railgun yet: unlock it with ${btn('cannon')}`, life: 2 }); }
}
function buyCannon(b) { const p = me(); if (p && p.cp > 0 && p.cn[b] < 4) send({ t: 'cannon', b }); }
function drawTree() {
  const p = me();
  if (!tree.open) return;
  if (!inGame || !p || p.dd) { toggleTree(false); return; }
  const key = [p.cn, p.cp, tree.sel, pad.active].join();
  if (key === tree.key) return;       // only rebuild when something changed
  tree.key = key;
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };
  const cols = el('div', 'tr-cols', '');
  CANNON.forEach(([name, ...steps], b) => {
    const col = el('div', 'tr-col', '');
    col.append(el('b', '', name));
    steps.forEach(([n, d], i) => {
      const next = i === p.cn[b], can = next && p.cp > 0;
      const x = el('button', `tr-n${i < p.cn[b] ? ' have' : ''}${next ? ' next' : ''}${can ? ' can' : ''}${next && pad.active && tree.sel === b ? ' sel' : ''}`, (i < p.cn[b] ? '✓ ' : '') + n);
      x.append(el('span', '', d));
      x.disabled = !can;
      x.onclick = () => buyCannon(b);
      col.append(x);
    });
    cols.append(col);
  });
  $('tree').replaceChildren(el('h3', '', 'SHOULDER CANNON'),
    el('div', 'small', p.cp ? `${p.cp} point${p.cp > 1 ? 's' : ''} to spend` : 'No points yet: you get one every XP level'), cols,
    el('div', 'small', pad.active ? `D-pad ◀ ▶ and ${btn('interact')} to pick · ${btn('cannon')} closes` : `Click to pick · ${btn('cannon')} closes. Zombies don't wait!`));
}

// ---------------- crate and skill choices ----------------
// Cards near the bottom of the screen. The game keeps going while you decide.
const loot = { open: false, opts: [], sel: 0, end: 0, total: 1, skill: false };
function openLoot(m) {
  clearTimeout(loot.timer);
  Object.assign(loot, { open: true, opts: m.opts, sel: 0, total: m.time, end: performance.now() + m.time * 1000, skill: !!m.skill });
  const box = $('lpCards');
  box.classList.remove('done');
  box.replaceChildren();
  m.opts.forEach((o, i) => {
    const b = document.createElement('button');
    const span = (cls, text) => { const e = document.createElement('span'); e.className = cls; e.textContent = text; return e; };
    b.append(span('k', pad.active ? '' : `press ${i + 1}`), span('n', o.name), span('d', o.desc));
    b.onclick = () => pickLoot(i);
    box.append(b);
  });
  $('lpTitle').textContent = m.skill ? 'PICK A SKILL' : 'CRATE OPEN · TAKE ONE';
  $('lpHint').textContent = pad.active ? 'D-pad ◀ ▶ to look, D-pad ▼ to take' : `Press 1 to ${m.opts.length} or click. Keep moving, the zombies won't wait!`;
  moveLoot(0);
  $('lootpick').classList.toggle('skill', loot.skill);
  $('lootpick').style.bottom = snap && snap.myCodes ? '176px' : '';   // stay clear of the passcode card
  $('lootpick').classList.remove('hidden');
  beep(560, 0.08, 0.08, 'triangle', 700);
}
function closeLoot() {
  if (tree.open) toggleTree(false);
  loot.open = false; clearTimeout(loot.timer); $('lootpick').classList.add('hidden'); }
function moveLoot(d) {
  loot.sel = (loot.sel + d + loot.opts.length) % loot.opts.length;
  [...$('lpCards').children].forEach((b, i) => b.classList.toggle('sel', pad.active && i === loot.sel));
}
function pickLoot(i) { if (loot.open && loot.opts[i]) send({ t: 'loot', i }); }
function lootTaken(i) {
  if (!loot.open) return;
  loot.open = false;
  $('lpCards').classList.add('done');
  [...$('lpCards').children].forEach((b, j) => b.classList.toggle('taken', j === i));
  beep(880, 0.1, 0.1, 'triangle', 440);
  loot.timer = setTimeout(() => $('lootpick').classList.add('hidden'), 700);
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
const ITEM_NAME = { over: 'OVERSHIELD', totem: 'GREEN LIGHT', dome: 'SHIELD', frag: 'GRENADE', fire: 'MOLOTOV', fuse: 'FUSE', carbatt: 'CAR BATTERY', med: 'MED KIT', ammo: 'AMMO', armor: 'ARMOR', battery: 'BATTERY', beam: 'WIDE BEAM', switch: 'FUSE BOX' };

// Throws to where you point: the cursor, or a fair way ahead with a controller.
function throwIt() {
  const mine = me(), v = pview.get(myId);
  if (!mine || !v || mine.dn || mine.dd || mine.es) return;
  if (!mine.th[mine.ts]) { banners.push({ text: 'Nothing to throw. Look in crates', life: 1.5 }); return; }
  if (aimSource === 'pad' && pad.active) send({ t: 'throw', a: pad.aim, d: mine.ts ? 340 : 60 });
  else { const dx = mouse.x + cam.x - v.x, dy = mouse.y + cam.y - v.y; send({ t: 'throw', a: Math.atan2(dy, dx), d: Math.hypot(dx, dy) }); }
}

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
    if (Math.hypot(zv.x - v.x, zv.y - v.y) > (mapLight > 0.5 ? 1500 : mine.lo ? 600 : 200)) continue;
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
  bwall: '#a3abb3', void: '#000', counter: '#b9b2a2', shelf: '#6b737b', table: '#a88a63', desk: '#a88a63', locker: '#4c6f93', boiler: '#8a5233',
  train: '#7c838c', pillar: '#555a62', bench: '#7a5838', turnstile: '#9aa0a6',
  tree: '#2c5a31', rock: '#62676a', log: '#6b4a2a',
};
const AREA_TINT = { hospital: '#0a2420', police: '#0a1836', school: '#2c1808', market: '#0c2410', lot: '#141414', basement: '#141418' };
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
  for (const a of map.areas || []) if (a.k !== 'park') { g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = AREA_TINT[a.k] || '#111'; g.fillRect(a.x, a.y, a.w, a.h); g.restore(); }
  for (const p of map.portals || []) { g.fillStyle = '#40c4ff'; g.fillRect(p.x - 20, p.y - 20, p.w + 40, p.h + 40); }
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

  const seeR = mapLight > 0.5 ? 520 : SEE_R;   // you spot things from much farther with the lights on
  const near = (x, y) => revealAll || Math.hypot(x - v.x, y - v.y) < seeR;
  const live = new Set();
  if (!snap.pw[2]) { live.add('sw'); if (near(snap.pw[0], snap.pw[1])) seen.set('sw', { kind: 'switch', x: snap.pw[0], y: snap.pw[1] }); }
  for (const [x, y, st] of snap.tt) { const id = 'tt' + x + ',' + y; if (st === 2) continue; live.add(id); if (near(x, y)) seen.set(id, { kind: 'totem', x, y }); }
  for (const [id, kind, x, y] of snap.pk) { live.add('pk' + id); if (near(x, y)) seen.set('pk' + id, { kind, x, y }); }
  for (const [id, x, y] of snap.cr) { live.add('cr' + id); if (near(x, y)) seen.set('cr' + id, { kind: 'crate', x, y }); }
  for (const k of snap.keys) {
    if (k.e || k.eat || k.h || k.cr !== null) continue;
    live.add('k' + k.id);
    if (near(k.x, k.y)) seen.set('k' + k.id, { kind: 'key', x: k.x, y: k.y, c: k.c, o: k.o, sq: k.sq });
    else if (seen.has('k' + k.id)) Object.assign(seen.get('k' + k.id), { x: k.x, y: k.y });
  }
  for (const id of seen.keys()) if (!live.has(id)) seen.delete(id);   // taken, opened or eaten
}

const FOUND_LABEL = { over: 'Overshield', crate: 'Loot crate', med: 'Med kit', ammo: 'Ammo', armor: 'Armor', beam: 'Wide beam', battery: 'Battery', switch: 'Fuse box', totem: 'Green light', dome: 'Shield dome', frag: 'Grenade', fire: 'Molotov', fuse: 'FUSE', carbatt: 'CAR BATTERY' };
const FOUND_COLOR = { over: '#b388ff', crate: '#c9a227', med: '#ff5252', ammo: '#ffca28', armor: '#90a4ae', beam: '#fff59d', battery: '#76ff03', switch: '#ff5252', totem: '#69f078', dome: '#80d8ff', frag: '#c5e1a5', fire: '#ffab40', fuse: '#ffab40', carbatt: '#ffab40' };

function drawMinimap(vw) {
  if (!explored || !mmBase) return;
  const F = curFloor(), big = map.floors && map.floors.length > 1;   // only the floor you're on
  const W = Math.min(big ? 320 : 240, Math.round(vw * 0.22)), H = Math.round(W * F.h / F.w);
  const onMap = (o) => o.x >= F.x && o.x <= F.x + F.w && o.y >= F.y && o.y <= F.y + F.h;
  const x0 = vw - W - 16, y0 = 58;
  const sx = (x) => x0 + ((x - F.x) / F.w) * W, sy = (y) => y0 + ((y - F.y) / F.h) * H;
  if (!mmTmp) mmTmp = document.createElement('canvas');
  if (mmTmp.width !== W || mmTmp.height !== H) { mmTmp.width = W; mmTmp.height = H; }
  const m = mmTmp.getContext('2d');
  m.globalCompositeOperation = 'source-over';
  m.clearRect(0, 0, W, H);
  m.drawImage(mmBase, F.x / 8, F.y / 8, F.w / 8, F.h / 8, 0, 0, W, H);
  m.globalCompositeOperation = 'destination-in';
  m.imageSmoothingEnabled = true;
  m.drawImage(explored, F.x / MM_CELL, F.y / MM_CELL, F.w / MM_CELL, F.h / MM_CELL, 0, 0, W, H);

  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(x0 - 3, y0 - 3, W + 6, H + 6);
  ctx.drawImage(mmTmp, x0, y0);

  // spotted items
  for (const it of seen.values()) {
    if (!onMap(it)) continue;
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
    if (!onMap(q)) continue;
    const pulse = 3 + (Math.sin(performance.now() / 120) + 1) * 2;
    ctx.strokeStyle = q.color; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.arc(sx(q.x), sy(q.y), pulse, 0, 6.28); ctx.stroke();
    ctx.fillStyle = q.color; ctx.fillRect(sx(q.x) - 1.5, sy(q.y) - 1.5, 3, 3);
  }
  // teammates, then you (arrow facing your aim)
  for (const p of snap.p) {
    if (p.id === myId) continue;
    const v = pview.get(p.id); if (!v || !onMap(v)) continue;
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
      label = it.sq < 0 ? 'THE KEY' : it.sq === mySquad() ? 'YOUR SQUAD\'S KEY' : `${SQUAD_NAME[it.sq]} squad's key`;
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
  if (big) {
    ctx.font = 'bold 13px ui-sans-serif, system-ui'; ctx.fillStyle = '#80d8ff';
    ctx.fillText(`📍 ${placeName()}`, x0, y); y += 20;
  }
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

// ---- floors and places (only the Dead City has more than one) ----
let floorOf = null;     // floor rectangles
function clipZones() { floorOf = map.floors && map.floors.length > 1 ? map.floors : null; }
const floorIndex = (y) => (floorOf && y > floorOf[0].h ? 1 : 0);
const sameFloor = (a, b) => floorIndex(a) === floorIndex(b);
function curFloor() {
  const v = viewer();
  return floorOf ? floorOf[floorIndex(v ? v.y : 0)] : { x: 0, y: 0, w: map.w, h: map.h };
}
function placeName() {
  const v = viewer();
  if (!v) return '';
  const inside = (r) => v.x > r.x && v.x < r.x + r.w && v.y > r.y && v.y < r.y + r.h;
  const a = map.areas.find(inside), r = map.rooms.find(inside);
  return a ? (r && r.name !== a.name ? `${a.name} · ${r.name}` : a.name) : 'THE STREETS';
}
// Things on another floor are reached by the stairs, so point there first.
function wayTo(x, y) {
  const v = pview.get(myId);
  if (!floorOf || !v || sameFloor(y, v.y)) return { x, y, via: false };
  let best = null, bd = Infinity;
  for (const p of map.portals) {
    if (!sameFloor(p.y, v.y)) continue;
    const d = Math.hypot(p.x + 40 - v.x, p.y + 36 - v.y) + Math.hypot(p.tx - x, p.ty - y);
    if (d < bd) { bd = d; best = p; }
  }
  return best ? { x: best.x + best.w / 2, y: best.y + best.h / 2, via: true } : { x, y, via: false };
}

const FLOOR = {   // [base, tile line, tile size]
  WARD: ['#4a5852', 'rgba(0,0,0,0.2)', 50], SURGERY: ['#4b5f63', 'rgba(255,255,255,0.05)', 40], RECEPTION: ['#4e564f', 'rgba(0,0,0,0.18)', 60], PHARMACY: ['#48574f', 'rgba(0,0,0,0.2)', 50],
  CELLS: ['#3b3e42', 'rgba(0,0,0,0.25)', 90], ARMORY: ['#34393f', 'rgba(255,214,0,0.07)', 60], OFFICE: ['#363d4a', 'rgba(255,255,255,0.03)', 40], BRIEFING: ['#33405a', 'rgba(255,255,255,0.03)', 40],
  CLASSROOM: ['#5b4a33', 'rgba(0,0,0,0.22)', 26], CAFETERIA: ['#5e5a4c', 'rgba(150,40,30,0.18)', 60], LIBRARY: ['#4a3530', 'rgba(0,0,0,0.16)', 36], 'LOCKER ROOM': ['#4b5256', 'rgba(0,0,0,0.2)', 40],
  SUPERMARKET: ['#53554f', 'rgba(0,0,0,0.2)', 70], STAIRS: ['#33383d', 'rgba(0,0,0,0.2)', 40],
};
const HALL = { hospital: ['#526059', 'rgba(0,0,0,0.2)', 60], police: ['#3f4650', 'rgba(0,0,0,0.22)', 60], school: ['#5c5646', 'rgba(0,0,0,0.2)', 60] };

function paintCity(g, rnd) {
  const tiles = (r, [base, line, size]) => {
    g.fillStyle = base; g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = line; g.lineWidth = 2; g.beginPath();
    for (let x = r.x + size; x < r.x + r.w; x += size) { g.moveTo(x, r.y); g.lineTo(x, r.y + r.h); }
    for (let y = r.y + size; y < r.y + r.h; y += size) { g.moveTo(r.x, y); g.lineTo(r.x + r.w, y); }
    g.stroke();
  };
  const blots = (r, per, colors, a, b) => {
    for (let i = 0; i < (r.w * r.h) / per; i++) {
      g.fillStyle = colors[Math.floor(rnd() * colors.length)];
      g.beginPath(); g.ellipse(r.x + rnd() * r.w, r.y + rnd() * r.h, a + rnd() * b, (a + rnd() * b) * 0.7, rnd() * 3, 0, 6.28); g.fill();
    }
  };
  const words = (t, x, y, size, a = 0.13) => { g.font = `900 ${size}px ui-sans-serif, system-ui`; g.textAlign = 'center'; g.fillStyle = `rgba(255,255,255,${a})`; g.fillText(t, x, y); };
  const [up, base] = map.floors;
  g.fillStyle = '#000'; g.fillRect(0, 0, map.w, map.h);
  // roads
  g.fillStyle = '#212427'; g.fillRect(up.x, up.y, up.w, up.h);
  blots(up, 11000, ['rgba(255,255,255,0.02)', 'rgba(0,0,0,0.16)'], 20, 80);
  g.strokeStyle = 'rgba(255,214,90,0.4)'; g.lineWidth = 7; g.setLineDash([60, 45]); g.beginPath();
  for (const y of [190, 2110, 4020]) { g.moveTo(0, y); g.lineTo(map.gateX, y); }
  for (const x of [260, 3230, 6190, 9000]) { g.moveTo(x, 0); g.lineTo(x, up.h); }
  g.stroke(); g.setLineDash([]);
  for (const a of map.areas) {
    if (a.k === 'basement') continue;
    g.fillStyle = '#3a3e41'; g.fillRect(a.x - 56, a.y - 56, a.w + 112, a.h + 112);   // pavement
    g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2; g.strokeRect(a.x - 56, a.y - 56, a.w + 112, a.h + 112);
    if (a.k === 'park') {
      g.fillStyle = '#1b2a1c'; g.fillRect(a.x, a.y, a.w, a.h);
      blots(a, 9000, ['rgba(45,70,32,0.3)', 'rgba(10,16,10,0.3)', 'rgba(70,52,30,0.22)'], 20, 90);
    } else if (a.k === 'lot') {
      g.fillStyle = '#292c30'; g.fillRect(a.x, a.y, a.w, a.h);
      g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 5; g.beginPath();
      for (let y = a.y + 110; y < a.y + a.h - 200; y += 260) for (let x = a.x + 48; x < a.x + a.w - 60; x += 150) { g.moveTo(x, y); g.lineTo(x, y + 140); }
      g.stroke();
    } else if (HALL[a.k]) tiles(a, HALL[a.k]);
    if (a.k === 'park' || a.k === 'lot') words(a.name, a.x + a.w / 2, a.y + a.h / 2 + 40, 130, 0.07);
  }
  // basement
  g.fillStyle = '#2a2b2e'; g.fillRect(base.x, base.y, base.w, base.h);
  blots(base, 7000, ['rgba(0,0,0,0.2)', 'rgba(120,80,40,0.07)', 'rgba(80,100,110,0.08)'], 15, 70);
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 3; g.beginPath();
  for (let x = base.x + 200; x < base.x + base.w; x += 200) { g.moveTo(x, base.y); g.lineTo(x, base.y + base.h); }
  g.stroke();
  for (const r of map.rooms) {
    tiles(r, FLOOR[r.name] || FLOOR.WARD);
    blots(r, 16000, ['rgba(80,15,12,0.22)', 'rgba(0,0,0,0.14)'], 10, 34);
    if (r.name !== 'STAIRS') words(r.name, r.x + r.w / 2, r.y + r.h / 2 + 14, r.name === 'SUPERMARKET' ? 120 : 40);
  }
  for (const p of map.portals) {   // steps going down into the dark, or up into the light
    for (let i = 0; i < 6; i++) { const k = p.dir < 0 ? i : 5 - i; g.fillStyle = `rgb(${84 - k * 13},${92 - k * 13},${100 - k * 13})`; g.fillRect(p.x, p.y + (i * p.h) / 6, p.w, p.h / 6 + 1); }
    g.strokeStyle = '#40c4ff'; g.lineWidth = 5; g.strokeRect(p.x - 3, p.y - 3, p.w + 6, p.h + 6);
  }
  const ez = map.exitZone;
  g.fillStyle = '#262b2a'; g.fillRect(ez.x, ez.y, ez.w, ez.h);
}

let gscale = 1;   // the floor picture is smaller than the map on the giant map, to save memory
function buildGround() {
  ground = document.createElement('canvas');
  gscale = Math.min(1, Math.sqrt((resScale() < 0.7 ? 7e6 : 14.4e6) / (map.w * map.h)));
  ground.width = Math.round(map.w * gscale); ground.height = Math.round(map.h * gscale);
  const g = ground.getContext('2d');
  g.scale(gscale, gscale);   // stays on, so blood and scorch marks land in the right place
  const rnd = seeded(map.seed);
  const theme = map.theme || 'city';
  const area = (map.w * map.h) / (3200 * 2000);   // same amount of detail per area on any map size
  const blot = (n, colors, minR, maxR) => {
    n *= area;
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
  if (theme === 'deadcity') paintCity(g, rnd);
  else if (theme === 'hospital') {
    // grimy pale-green linoleum tiles, stains and spilled paperwork
    g.fillStyle = '#3a453f'; g.fillRect(0, 0, map.w, map.h);
    for (let x = 0; x < map.w; x += 50) for (let y = 0; y < map.h; y += 50) {
      if (rnd() < 0.35) { g.fillStyle = rnd() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.06)'; g.fillRect(x, y, 50, 50); }
    }
    grid(50, 'rgba(0,0,0,0.18)', 1);
    blot(160, ['rgba(60,20,15,0.12)', 'rgba(20,25,20,0.18)', 'rgba(120,130,90,0.06)'], 10, 50);
    g.fillStyle = 'rgba(220,220,210,0.10)';
    for (let i = 0; i < 120 * area; i++) { g.save(); g.translate(rnd() * map.w, rnd() * map.h); g.rotate(rnd() * 3); g.fillRect(-6, -8, 12, 16); g.restore(); }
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
    for (let i = 0; i < 1400 * area; i++) {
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
  if (S.shadows) paintShadows(g, map.obstacles);
}

// Flat artwork for an obstacle: world3d.js places it on top of the raised sides.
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
const WALL_H = 74, DOOR_H = 62, KEYPAD_H = 26;
function drawWall(r) {
  const [wallC, lineC] = WALL_LOOK[map.theme] || WALL_LOOK.city;
  // brick courses, tiles or fence planks depending on the setting
  const step = map.theme === 'forest' ? 18 : map.theme === 'subway' ? 20 : 40;
  w3.sides(r.x, r.y, r.w, r.h, 0, WALL_H, shade(wallC, 0.35), (p, len) => {
    if (map.theme !== 'forest') for (let z = 12; z < WALL_H; z += 13) p(0, 1, z, z + 1.5, lineC);
    const y0 = len === r.h ? Math.max(0, Math.floor((cam.y - r.y - 100) / step)) : 0;
    const y1 = len === r.h ? Math.min(len / step, (cam.y + innerHeight - r.y + 100) / step) : len / step;
    for (let i = y0; i < y1; i++) p((i * step) / len, Math.min(1, (i * step + 2) / len), 0, WALL_H, lineC);
  });
  w3.atHeight(WALL_H, () => {
    ctx.fillStyle = wallC; ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = lineC;
    for (let y = r.y; y < r.y + r.h; y += step) ctx.fillRect(r.x, y, r.w, map.theme === 'subway' ? 1 : 3);
  });
  w3.rim(r.x, r.y, r.w, r.h, WALL_H);
}

function drawDoor() {
  const d = map.door;
  w3.sides(d.x, d.y, d.w, d.h, 0, DOOR_H, '#8a2a2a', (p, len) => {
    for (let y = 0; y < len; y += 30) p(y / len, Math.min(1, (y + 12) / len), DOOR_H * 0.35, DOOR_H * 0.6, '#ffca28');
  });
  w3.atHeight(DOOR_H, () => {
    ctx.fillStyle = '#6d1f1f';
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.fillStyle = '#ffca28';
    for (let y = d.y; y < d.y + d.h; y += 30) ctx.fillRect(d.x, y, d.w, Math.min(12, d.y + d.h - y));
  });
}

function drawKeypad(t) {
  const k = map.keypad;
  w3.box(k.x - 16, k.y - 22, 32, 44, 0, KEYPAD_H, '#3a423d', '#1b1f1c');
  w3.atHeight(KEYPAD_H, () => drawKeypadPanel(k, t));
}

function drawKeypadPanel(k, t) {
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
  ctx.fillText(snap.gate ? 'OPEN' : `${done}/${total} CODES`, k.x, k.y - 42);
  // one light per squad: lit once that squad's key is in
  if (total > 1) snap.keys.forEach((q, i) => {
    const x = k.x + (i - (total - 1) / 2) * 16;
    ellipse(x, k.y - 31, 6, 6, q.e ? q.c : '#15191a', q.c);
  });
}

const SQUAD_NAME = ['Red', 'Blue', 'Green'];
const mySquad = () => { const p = me(); return p ? p.sq : -1; };

// The vault: a steel room with a key inside. Its door slides away when the lights come on.
const VAULT_H = 80;
function vaultParts() {
  const v = map.vault, w = v.wall, d = { x: v.x + w, y: v.y + v.h - w, w: v.w - 2 * w, h: w };
  return { door: d, walls: [{ x: v.x, y: v.y, w: v.w, h: w }, { x: v.x, y: v.y + w, w, h: v.h - w }, { x: v.x + v.w - w, y: v.y + w, w, h: v.h - w }] };
}
function drawVaultWall(q, color) {
  w3.sides(q.x, q.y, q.w, q.h, 0, VAULT_H, '#5d6873', (p) => { p(0, 1, 6, 9, '#38414a'); p(0, 1, VAULT_H - 14, VAULT_H - 9, color); });
  w3.atHeight(VAULT_H, () => { ctx.fillStyle = '#75818c'; ctx.fillRect(q.x, q.y, q.w, q.h); });
  w3.rim(q.x, q.y, q.w, q.h, VAULT_H);
}
function drawVaultDoor(q, color) {
  w3.sides(q.x, q.y, q.w, q.h, 0, VAULT_H - 8, '#48525c', (p) => { for (let i = 0; i < 6; i++) p(i / 6, i / 6 + 0.08, 0, 14, '#ffca28'); p(0.42, 0.58, 28, 50, color); });
  w3.atHeight(VAULT_H - 8, () => { ctx.fillStyle = '#39424b'; ctx.fillRect(q.x, q.y, q.w, q.h); });
}
function drawVaultTop() {   // shut: a roof, so you can't see in
  const v = map.vault;
  w3.atHeight(VAULT_H, () => {
    ctx.fillStyle = '#4c5762'; ctx.fillRect(v.x, v.y, v.w, v.h);
    ctx.strokeStyle = v.color; ctx.lineWidth = 4; ctx.strokeRect(v.x + 8, v.y + 8, v.w - 16, v.h - 16);
    ctx.textAlign = 'center'; ctx.fillStyle = v.color; ctx.font = 'bold 22px ui-sans-serif, system-ui'; ctx.fillText('VAULT', v.x + v.w / 2, v.y + v.h / 2);
    ctx.font = 'bold 12px ui-sans-serif, system-ui'; ctx.fillText('NO POWER', v.x + v.w / 2, v.y + v.h / 2 + 20);
  });
}

function drawKey(k, t) {
  if (k.e || k.eat || k.h || k.cr !== null) return;
  const bob = Math.sin(t * 3 + k.id) * 3 - 9;   // hovers over its own shadow
  ellipse(k.x, k.y + 4, 11 + bob * 0.25, 5, 'rgba(0,0,0,0.45)');
  ctx.save();
  ctx.translate(k.x, k.y + bob);
  ctx.fillStyle = shade(k.c, -0.55);
  roundRect(-11, -3, 22, 14, 3); ctx.fill();
  ctx.shadowColor = k.c; ctx.shadowBlur = 18;
  ctx.fillStyle = k.c;
  roundRect(-11, -7, 22, 14, 3); ctx.fill();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#111';
  ctx.fillRect(-7, -2, 10, 3);
  ctx.restore();
  if (k.sq >= 0) {
    ctx.font = 'bold 11px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.fillText(k.sq === mySquad() ? 'YOUR SQUAD\'S KEY' : `${SQUAD_NAME[k.sq].toUpperCase()} SQUAD'S KEY`, k.x, k.y - 16 + bob);
  } else {
    ctx.font = 'bold 11px ui-sans-serif, system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd54f';
    ctx.fillText('THE KEY', k.x, k.y - 16 + bob);
  }
}

function drawCrate(c) {
  const [, x, y] = c;
  ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.fillRect(x - 14, y - 9, 40, 32);
  w3.sides(x - 18, y - 14, 36, 28, 0, 22, '#7d6836', (p) => { p(0, 1, 13, 15, '#3e3218'); p(0.42, 0.58, 9, 16, '#ffd54f'); });
  w3.atHeight(22, () => drawCrateTop(c));
}

function drawCrateTop(c) {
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

// The fuse box, bolted to a wall. Dead, it spits sparks and shows which parts are missing.
function drawSwitch(t) {
  const [x, y, left, fuse, batt, prog] = snap.pw, on = left > 0;
  w3.sides(x - 20, y - 14, 40, 13, 14, 48, '#6b7177', (p) => { p(0.08, 0.92, 18, 45, '#23272b'); p(0.16, 0.44, 24, 40, on ? '#76ff03' : fuse ? '#5a1b1b' : '#ffab40'); p(0.56, 0.84, 24, 40, on ? '#76ff03' : batt ? '#5a1b1b' : '#ffab40'); });
  w3.atHeight(48, () => {
    ctx.fillStyle = '#8a9198'; ctx.fillRect(x - 20, y - 14, 40, 13);
    ctx.fillStyle = '#ffd600'; for (let i = 0; i < 4; i++) ctx.fillRect(x - 18 + i * 10, y - 12, 5, 9);
  });
  if (snap.pw.length > 4) {
    if (!on && Math.random() < 0.12) {
      for (let i = 0; i < 5; i++) spawnParticle(x + (Math.random() - 0.5) * 24, y, 0.6 + Math.random() * 2, 60 + Math.random() * 130, Math.random() < 0.5 ? '#fff59d' : '#80d8ff', 0.35);
      if (Math.random() < 0.3) { lights.push({ x, y: y + 10, r: 90, life: 0.25, max: 0.25 }); noise(0.05, 5000, 0.12 * volAt(x, y), 'highpass'); }
    }
    const up = w3.lift(x, y, 48);
    ctx.font = 'bold 11px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
    ctx.fillStyle = on ? '#76ff03' : '#ffab40';
    ctx.fillText(on ? 'POWER ON' : fuse || batt ? `NEEDS ${[fuse && 'FUSE', batt && 'CAR BATTERY'].filter(Boolean).join(' + ')}` : 'READY TO REPAIR', x + up[0], y + up[1] - 24);
    if (!on && prog > 0) { ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(x, y + 10, 30, -Math.PI / 2, -Math.PI / 2 + prog * Math.PI * 2); ctx.stroke(); }
  }
}

// Glowing outline and label over each stairway.
function drawStairs(p, t) {
  const x = p.x + p.w / 2, y = p.y + p.h / 2, bob = Math.sin(t * 3) * 4;
  ctx.font = 'bold 13px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
  ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  ctx.strokeText(p.name, x, y - 8); ctx.fillStyle = '#80d8ff'; ctx.fillText(p.name, x, y - 8);
  ctx.font = 'bold 26px ui-sans-serif, system-ui';
  ctx.fillText(p.dir < 0 ? '▼' : '▲', x, y + 22 + bob);
}

function drawPickup(pk) {
  const [, kind, x, y] = pk;
  ellipse(x + 3, y + 6, kind === 'battery' ? 9 : 15, 7, 'rgba(0,0,0,0.45)');
  if (kind === 'med') w3.sides(x - 10, y - 10, 20, 20, 0, 12, '#b9b9b9', (p) => p(0, 1, 5, 8, '#e53935'));
  else if (kind === 'ammo') w3.sides(x - 11, y - 8, 22, 16, 0, 12, '#6d8740', (p) => p(0, 1, 8, 9, '#2c3818'));
  const up = w3.lift(x, y, kind === 'med' || kind === 'ammo' ? 12 : 30);
  ctx.save();
  ctx.translate(x + up[0], y + up[1]);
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
  } else if (kind === 'over') {
    const s = 1 + Math.sin(performance.now() / 180) * 0.08;
    ctx.shadowColor = '#7c4dff'; ctx.shadowBlur = 24; ctx.scale(s, s);
    ellipse(0, 0, 15, 15, 'rgba(124,77,255,0.45)', '#d1c4ff'); ctx.shadowBlur = 0;
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(8, -5); ctx.quadraticCurveTo(7, 6, 0, 10); ctx.quadraticCurveTo(-7, 6, -8, -5); ctx.closePath(); ctx.fill();
    ctx.font = 'bold 10px ui-sans-serif, system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#d1c4ff'; ctx.fillText('OVERSHIELD', 0, -22);
  } else if (kind === 'dome' || kind === 'frag' || kind === 'fire') {
    drawThrowable(kind);
    ctx.font = 'bold 10px ui-sans-serif, system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = FOUND_COLOR[kind]; ctx.fillText(ITEM_NAME[kind], 0, -22);
  } else if (kind === 'fuse') {
    ctx.shadowColor = '#ffab40'; ctx.shadowBlur = 16;
    ctx.fillStyle = '#e8f1f2'; roundRect(-10, -5, 20, 10, 3); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#b0bec5'; ctx.fillRect(-14, -6, 7, 12); ctx.fillRect(7, -6, 7, 12);
    ctx.strokeStyle = '#ff6d00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-7, 0); ctx.lineTo(-2, -2); ctx.lineTo(2, 2); ctx.lineTo(7, 0); ctx.stroke();
    ctx.font = 'bold 10px ui-sans-serif, system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffab40'; ctx.fillText('FUSE', 0, -12);
  } else if (kind === 'carbatt') {
    ctx.shadowColor = '#ffab40'; ctx.shadowBlur = 14;
    ctx.fillStyle = '#1f2428'; roundRect(-15, -9, 30, 20, 2); ctx.fill(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#3f464c'; ctx.fillRect(-15, -9, 30, 5);
    ctx.fillStyle = '#e53935'; ctx.fillRect(-11, -13, 6, 5); ctx.fillStyle = '#42a5f5'; ctx.fillRect(5, -13, 6, 5);
    ctx.font = 'bold 10px ui-sans-serif, system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffab40'; ctx.fillText('CAR BATTERY', 0, -18);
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
    ctx.font = 'bold 9px ui-sans-serif, system-ui'; ctx.textAlign = 'center';
    const hw = Math.max(16, ctx.measureText(WNAME[kind]).width / 2 + 5);
    ctx.fillStyle = '#263238'; roundRect(-hw, -7, hw * 2, 14, 4); ctx.fill();
    ctx.strokeStyle = '#90caf9'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#90caf9';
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

const bosses = () => [snap.big, snap.boss].filter(Boolean);
const bossOf = (id) => bosses().find((b) => b.id === id);

function drawBossBody(z, v, t, ph, amp) {
  const b = bossOf(z[0]) || { v: 0, st: 'idle' };
  const look = BOSS_LOOK[b.v];
  const skin = look.skin, dark = shade(skin, -0.45);
  const winding = b.st === 'windup';
  const shakeX = winding ? (Math.random() - 0.5) * 2.5 : 0;
  ctx.translate(shakeX, 0);
  if (b.st === 'stun') ctx.rotate(Math.sin(t * 20) * 0.08);

  if (b.v === 4) {
    // THE COLOSSUS: a walking boulder of armour plates over a glowing acid gut.
    const hot = winding || b.st === 'spray', glow = 0.55 + Math.sin(t * (hot ? 9 : 2.5)) * 0.25;
    ctx.scale(1.35, 1.35);
    zLegs(ph * 0.5, Math.max(amp, 0.25), 15, 21, 14, '#2f3337');
    w3.rise(v.x, v.y, 0, 60, 38, 42, dark, -4);
    for (const side of [-1, 1]) {
      const sw = Math.sin(ph * 0.5 + (side > 0 ? 3.14 : 0)) * 8 * amp;
      zLimb(2, side * 36, 34 + sw, side * 34, 17, skin, '#1c1f22');
      ellipse(40 + sw, side * 33, 13, 12, '#3a3f44', '#000');              // fists like wrecking balls
      ctx.fillStyle = '#d7d2bd';
      for (const c of [-6, 0, 6]) { ctx.beginPath(); ctx.moveTo(49 + sw, side * 33 + c - 2.5); ctx.lineTo(57 + sw, side * 33 + c); ctx.lineTo(49 + sw, side * 33 + c + 2.5); ctx.fill(); }
    }
    ellipse(-5, 0, 37, 42, skin, '#000');
    // cracks with acid shining through
    ctx.save(); ctx.globalAlpha = glow; ctx.strokeStyle = look.accent; ctx.lineWidth = 3; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(-30, -18); ctx.lineTo(-14, -8); ctx.lineTo(-18, 6); ctx.lineTo(-2, 14); ctx.lineTo(-10, 30); ctx.moveTo(-14, -8); ctx.lineTo(4, -24); ctx.stroke();
    ctx.restore();
    // shoulder and back plates
    for (const [x, y, r] of [[2, -30, 15], [2, 30, 15], [-26, -20, 12], [-26, 20, 12], [-32, 0, 12]]) {
      ellipse(x, y, r, r * 0.85, '#676e75', '#1c1f22');
      ctx.fillStyle = '#d7d2bd'; ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x - 9, y + (y > 0 ? 9 : y < 0 ? -9 : 0)); ctx.lineTo(x + 4, y + 3); ctx.fill();
    }
    w3.rise(v.x, v.y, 60, 75, 16, 17, dark, 20);
    ellipse(24, 0, 17, 18, shade(skin, 0.12), '#000');
    const jaw = hot ? 11 : 6 + Math.sin(t * 3) * 1.5;
    ctx.shadowColor = look.accent; ctx.shadowBlur = hot ? 26 : 10;
    ellipse(35, 0, jaw * 0.7, jaw, hot ? '#e6ff70' : '#6d8a12', '#101500');
    ctx.shadowBlur = 0;
    glowEyes(27, -11, 27, 11, 3.4, '#ff3d00');
  } else if (b.v === 0) {
    // THE GORGER: bloated belly sac, gaping jaws, long clawed arms.
    const breathe = 1 + Math.sin(t * 2.2) * 0.03;
    zLegs(ph * 0.6, Math.max(amp, 0.3), 12, 16, 11, shade(skin, -0.3));
    w3.rise(v.x, v.y, 0, 48, 28, 32, dark, -4);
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
    w3.rise(v.x, v.y, 48, 75, 13, 14, dark, 20);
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
    w3.rise(v.x, v.y, 0, 55, 36, 37, dark, -2);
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
    w3.rise(v.x, v.y, 55, 72, 9, 10, dark, 28);
    ellipse(32, 0, 9, 10, shade(skin, 0.1), '#000');   // tiny head
    ctx.fillStyle = '#2a1a05';
    ctx.beginPath(); ctx.ellipse(38, 0, 3 + (winding ? 3 : 1), 6, 0, 0, 6.28); ctx.fill();
    glowEyes(31, -5, 31, 5, 2, look.accent);
    // gas leaking out
    if (Math.random() < 0.25) particles.push({ x: v.x + (Math.random() - 0.5) * 50, y: v.y + (Math.random() - 0.5) * 50, vx: 0, vy: -15, color: 'rgba(205,220,57,0.6)', life: 1, max: 1 });
  } else if (b.v === 2) {
    // THE BUTCHER: huge muscled brute in a bloody apron, giant cleaver and a chain hook.
    zLegs(ph * 0.7, amp, 11, 13, 10, '#2b2420');
    w3.rise(v.x, v.y, 0, 50, 19, 29, dark, -2);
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
    w3.rise(v.x, v.y, 50, 78, 10, 11, dark, 12);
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
    w3.rise(v.x, v.y, 0, 52, 20, 27, '#1d1530', -6);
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
    w3.rise(v.x, v.y, 52, 82, 9, 9, '#3a2c4e', 12);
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
  bodyShadow(c.r);
  ctx.rotate(v.a);

  if (type === 3) {
    drawBossBody(z, v, t, ph, amp);
  } else if (type === 0) {
    // WALKER: shambling, uneven gait, both arms reaching forward, head lolling.
    ctx.scale(1.15, 1.15);
    const limp = Math.sin(ph) > 0 ? 1 : 0.45;               // drags one leg
    zLegs(ph, amp * limp, 10, 6, 5, '#3b3a33');
    ctx.rotate(Math.sin(ph * 0.5 + id) * 0.12);             // lurching sway
    w3.rise(v.x, v.y, 0, 42, 7.5, 11.5, shade(cloth, -0.5), -1);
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
    w3.rise(v.x, v.y, 42, 70, 6, 6, skinDark, 1);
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
    w3.rise(v.x, v.y, 0, 38, 5.5, 9, skinDark, -1);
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
    w3.rise(v.x, v.y, 38, 60, 5, 4.5, skinDark, 3);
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
    w3.rise(v.x, v.y, 0, 52, 14, 22, bDark, -2);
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
    w3.rise(v.x, v.y, 52, 74, 7, 8, bDark, 6);
    ellipse(9, 0, 8, 8.5, shade(bSkin, 0.1), '#000');      // small head sunk between shoulders
    ctx.fillStyle = '#ff1744';                              // glowing red eyes
    ctx.shadowColor = '#ff1744'; ctx.shadowBlur = 6;
    ctx.fillRect(13, -3.5, 2.8, 2.8); ctx.fillRect(13, 1, 2.8, 2.8);
    ctx.shadowBlur = 0;
  }
  ctx.restore();

  if (type === 3 && bossOf(id)) {
    // nameplate + health over the boss
    const b = bossOf(id);
    ctx.textAlign = 'center';
    ctx.font = 'bold 13px ui-sans-serif, system-ui';
    ctx.fillStyle = BOSS_LOOK[b.v].accent;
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

// Shadow stretching away from the light, matching the shadows under the obstacles.
function bodyShadow(r) {
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath(); ctx.ellipse(r * 0.55, r * 0.7, r * 1.55, r * 0.95, 0.9, 0, 6.28); ctx.fill();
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
  magnum: { len: 16, w: 5, twoHand: false },
  crossbow: { len: 22, w: 4, twoHand: true },
  lmg: { len: 28, w: 7, twoHand: true },
  launcher: { len: 22, w: 9, twoHand: true },
  tesla: { len: 24, w: 6, twoHand: true },
  minigun: { len: 28, w: 10, twoHand: true },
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

// Each squad has its own outfit. The player's colour is on the parts you see from above.
// Last One Out has no squads, so there the outfits are mixed.
const OUTFIT = [
  { cloth: '#3a3c3f', legs: '#2f3133', pack: '#26282b' },   // red: heavy armour and gas mask
  { cloth: '#3f4a56', legs: '#37414c', pack: '#262d36' },   // blue: helmet, goggles and radio pack
  { cloth: '#5a5a3e', legs: '#4c4b34', pack: '#6a5f46' },   // green: wide hat, scarf and big rucksack
];
const lookOf = (p) => (p.sq >= 0 ? p.sq : p.id) % 3;
function drawHeadgear(look, c, hair, skin) {   // seen from above, facing right
  const dark = shade(c, -0.45);
  if (look === 0) {
    for (const side of [-1, 1]) ellipse(8, side * 4.5, 2.8, 2.4, '#1c1e20', '#000');   // mask filters
    ellipse(0, 0, 9, 8.4, '#33363a', '#0c0d0e');
    ctx.fillStyle = c; roundRect(-8, -2.2, 15, 4.4, 2); ctx.fill();
  } else if (look === 1) {
    ctx.fillStyle = '#0d1418'; roundRect(4, -5.5, 5.5, 11, 2.5); ctx.fill();            // goggles
    for (const side of [-1, 1]) ellipse(-0.5, side * 8.2, 3.4, 2, '#1c1e20');           // headset
    ellipse(-0.5, 0, 8.4, 7.8, c, dark);
    ctx.fillStyle = '#23282d'; ctx.fillRect(4.4, -1.8, 2.6, 3.6);
  } else {
    ellipse(0, 0, 13, 11.6, '#7a6e50', '#3b3424');                                      // brim
    ellipse(-0.5, 0, 7.8, 7.2, c, dark);
    ellipse(-0.5, 0, 5.8, 5.2, '#857857');
  }
}

function drawSurvivor(p, v, t) {
  const look = lookOf(p), fit = OUTFIT[look];
  const hair = HAIR[p.id % HAIR.length];
  const skin = SKIN[(p.id * 7 + 3) % SKIN.length];
  const shirt = fit.cloth;
  const shirtDark = shade(fit.cloth, -0.5);
  const gun = GUN[p.w] || GUN.pistol;
  const amp = v.amp || 0;                 // 0 standing, 1 full walk (eases in and out)
  const ph = v.phase || 0;
  const step = Math.sin(ph) * amp;

  ctx.save();
  ctx.translate(v.x, v.y);
  bodyShadow(14);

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
    ctx.strokeStyle = fit.legs; ctx.lineWidth = 6;       // trouser leg
    ctx.beginPath(); ctx.moveTo(0, side * 5.5); ctx.lineTo(fx * 0.8, side * 6); ctx.stroke();
    ellipse(fx + Math.sign(fx || 1) * 2, side * 6, 7 + lift * 1.5, 4 + lift * 0.7, '#6b4a2b', '#000');
  }
  ctx.restore();

  // upper body: twists slightly with each stride and bobs at each footfall
  const bob = 1 + Math.abs(Math.sin(ph)) * 0.045 * amp;
  ctx.rotate(p.a + Math.sin(ph) * 0.1 * amp);
  ctx.translate(Math.abs(Math.cos(ph)) * 1.2 * amp, 0);
  ctx.scale(1.2 * bob, 1.2 * bob);
  w3.rise(v.x, v.y, 0, 44, 8, 12.5, shade(p.c, -0.62), -1);

  // backpack, or the flamethrower fuel tank
  if (p.w === 'flamer') {
    ctx.fillStyle = '#b71c1c'; roundRect(-17, -9, 9, 18, 4); ctx.fill();
    ctx.fillStyle = '#e57373'; ctx.fillRect(-15, -7, 2, 14);
  } else {
    if (look === 0) for (const side of [-1, 1]) ellipse(-12, side * 4, 4.5, 3.6, p.c, shade(p.c, -0.5));   // air tanks
    else if (look === 1) {
      ctx.fillStyle = fit.pack; roundRect(-17, -8, 9, 16, 3); ctx.fill();
      ctx.fillStyle = p.c; ctx.fillRect(-16, -5, 2.5, 10);
    } else {
      ctx.fillStyle = fit.pack; roundRect(-20, -10, 12, 20, 4); ctx.fill();
      ctx.fillStyle = p.c; roundRect(-15, -13, 6, 26, 3); ctx.fill();                   // bedroll
    }
  }

  // torso / shoulders (armor plate shows as a vest)
  ellipse(-1, 0, 9, 14, shirt, shirtDark);
  if (look === 0) for (const side of [-1, 1]) ellipse(-1, side * 12.5, 6.5, 5, p.c, shade(p.c, -0.5));   // shoulder plates
  else if (look === 1) for (const side of [-1, 1]) { ctx.fillStyle = p.c; ctx.fillRect(-4, side * 13 - 2.2, 6.5, 4.4); }
  else ellipse(2, 0, 8, 9.5, p.c, shade(p.c, -0.5));                                                       // scarf
  if (p.ar > 0) {
    ctx.fillStyle = 'rgba(96,125,139,0.9)';
    roundRect(-7, -9, 11, 18, 3); ctx.fill();
    ctx.strokeStyle = '#37474f'; ctx.lineWidth = 1; ctx.stroke();
  }

  const [, , rear, lbar] = p.fl || [];
  if (lbar) {   // light bar strapped across the chest
    ctx.fillStyle = '#15191c'; roundRect(3, -11, 5, 22, 2); ctx.fill();
    ctx.fillStyle = p.lo ? '#fffde7' : '#78807a'; for (let i = -9; i <= 6; i += 5) ctx.fillRect(5, i, 3, 3.5);
  }
  if (rear) { ctx.fillStyle = '#15191c'; ctx.fillRect(-19, -3, 5, 6); ctx.fillStyle = p.lo ? '#fffde7' : '#78807a'; ctx.fillRect(-20, -2, 2, 4); }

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
  if (p.w === 'crossbow') {
    ctx.strokeStyle = '#8d6e63'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(19, gy - 13); ctx.quadraticCurveTo(29, gy, 19, gy + 13); ctx.stroke();
    ctx.strokeStyle = '#cfd8dc'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(19, gy - 13); ctx.lineTo(13, gy); ctx.lineTo(19, gy + 13); ctx.stroke();
  } else if (p.w === 'tesla') {
    ctx.fillStyle = '#4fc3f7'; for (let i = 0; i < 3; i++) ctx.fillRect(18 + i * 5, gy - 5, 2, 10);
    ellipse(8 + gun.len, gy, 3.5 + Math.sin(t * 20) * 0.6, 3.5, '#b3e5fc');
  } else if (p.w === 'minigun') {
    ctx.fillStyle = '#23272b'; for (const o of [-2.5, 1.5]) ctx.fillRect(18, gy + o, gun.len - 10, 1.5);
  } else if (p.w === 'launcher') {
    ctx.fillStyle = '#4b5d2f'; ctx.fillRect(12, gy - 6, 8, 12);
  } else if (p.w === 'lmg') {
    ctx.fillStyle = '#556b2f'; ctx.fillRect(14, gy + 3, 9, 8);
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

  w3.rise(v.x, v.y, 44, 75, 6, 6, shade(skin, -0.5), 1);
  // head: each squad's helmet or hat, with a bit of face or mask toward the front
  ellipse(1, 0, 8.2, 8.2, '#000');
  ellipse(1, 0, 7.5, 7.5, look === 2 ? skin : '#1f2123');
  drawHeadgear(look, p.c, hair, skin);
  w3.sheen(9.5);
  ctx.restore();
}

function drawDownedSurvivor(p, v, t, dead) {
  const hair = HAIR[p.id % HAIR.length];
  const skin = SKIN[(p.id * 7 + 3) % SKIN.length];
  const look = lookOf(p), shirt = dead ? '#555' : shade(OUTFIT[look].cloth, 0.15);
  ctx.save();
  ctx.translate(v.x, v.y);
  // blood pool
  if (!p.by) ellipse(0, 4, 20, 13, dead ? 'rgba(80,6,6,0.75)' : 'rgba(110,8,8,0.6)');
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
  ctx.beginPath(); ctx.arc(0, -14, 6.5, Math.PI, Math.PI * 2); ctx.fillStyle = look === 2 ? hair : dead ? '#444' : look ? p.c : '#33363a'; ctx.fill();
  if (!dead) { ctx.fillStyle = shade(p.c, -0.1); roundRect(-6, -6, 12, 6, 2); ctx.fill(); }   // squad colour on the chest
  if (!dead) {
    // propped up, holding out a pistol toward where they aim
    ctx.strokeStyle = shirt; ctx.lineWidth = 4.5;
    ctx.beginPath(); ctx.moveTo(4, -7); ctx.lineTo(3, -22); ctx.stroke();
    ctx.fillStyle = '#0d0d0d'; ctx.fillRect(0.5, -37, 6, 15);
    ctx.fillStyle = '#8a9199'; ctx.fillRect(1.5, -36, 4, 13);
    ellipse(3.5, -23, 3, 3, skin);
  }
  ctx.restore();
}

// Someone jumping, or standing on a car or a box (only the 3D game can do that): higher up, and in front of what they stand on.
function onTop(item, p, v) {
  const draw = item.draw, up = w3.lift(v.x, v.y, p.h * 36);
  item.draw = () => { ctx.save(); ctx.translate(up[0], up[1]); draw(); ctx.restore(); };
  for (const o of map.obstacles) if (o.top && v.x > o.x - 14 && v.x < o.x + o.w + 14 && v.y > o.y - 14 && v.y < o.y + o.h + 14) item.d = Math.min(item.d, w3.near(o) - 1);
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
  if (p.dn && p.by) {   // over a teammate's shoulder
    const c = pview.get(p.by), up = w3.lift(v.x, v.y, 55);
    ctx.save(); ctx.translate(up[0], up[1]);
    drawDownedSurvivor({ ...p, a: (c ? c.a : p.a) + Math.PI / 2 }, v, t, false);
    ctx.restore();
  } else if (p.dn) drawDownedSurvivor(p, v, t, false);
  else drawSurvivor(p, v, t);

  if (p.ov > 0 && !p.dn) {
    // overshield: a violet shell that thins as it's used up
    const k = p.ov / 100, r = 27 + Math.sin(t * 6) * 1.5, g = ctx.createRadialGradient(v.x, v.y - 14, 8, v.x, v.y - 14, r);
    g.addColorStop(0, 'rgba(124,77,255,0)'); g.addColorStop(1, `rgba(150,110,255,${0.2 + k * 0.4})`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(v.x, v.y - 14, r, 0, 6.28); ctx.fill();
    ctx.strokeStyle = `rgba(209,196,255,${0.35 + k * 0.6})`; ctx.lineWidth = 1.5 + k * 1.5; ctx.stroke();
  }
  const up = p.dn ? [0, 0] : w3.lift(v.x, v.y, 75);   // keep the name above the raised head
  // carried keys
  const carried = snap.keys.filter((k) => k.cr === p.id && !k.e);
  carried.forEach((k, i) => {
    ctx.fillStyle = k.c;
    ctx.fillRect(v.x - 14 + i * 10, v.y + 18, 8, 6);
  });

  ctx.font = 'bold 12px ui-sans-serif, system-ui';
  ctx.textAlign = 'center';
  ctx.fillStyle = p.c;
  if (!p.by) ctx.fillText(p.n, v.x + up[0], v.y - 24 + up[1]);
  if (p.dn) {
    ctx.strokeStyle = p.by ? '#ffb74d' : '#e53935'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(v.x, v.y, 22, -Math.PI / 2, -Math.PI / 2 + Math.min(1, p.bl / (p.bm || 30)) * Math.PI * 2); ctx.stroke();
    if (p.rv > 0) {
      ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(v.x, v.y, 28, -Math.PI / 2, -Math.PI / 2 + (p.rv / 3) * Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = '#ff8a80';
    ctx.fillText(p.by ? `${p.n}: ${p.bl}s` : Math.sin(t * 6) > 0 ? `DOWN! HOLD ${btn('interact')}` : `${p.bl}s`, v.x, v.y + 40);
  }
}


// ---------------- boss attacks: warnings, projectiles, hazards ----------------
// A grenade, bottle or shield generator, on the ground or in the air.
function drawThrowable(kind) {
  if (kind === 'frag') {
    ellipse(0, 1, 7, 8, '#4b6b3a', '#111'); ctx.fillStyle = '#9aa3a8'; ctx.fillRect(-3, -11, 6, 5); ctx.fillRect(2, -10, 7, 2.5);
  } else if (kind === 'fire') {
    ctx.fillStyle = '#7a5a22'; roundRect(-5, -4, 10, 15, 3); ctx.fill(); ctx.fillRect(-2, -10, 4, 7);
    ctx.fillStyle = Math.random() < 0.5 ? '#ffd54f' : '#ff7043'; ctx.beginPath(); ctx.ellipse(0, -14, 3.5, 6, 0, 0, 6.28); ctx.fill();
  } else {
    ellipse(0, 0, 11, 11, '#263238', '#000'); ctx.shadowColor = '#40c4ff'; ctx.shadowBlur = 14; ellipse(0, 0, 6, 6, '#80d8ff'); ctx.shadowBlur = 0;
  }
}

function drawThrown(t) {
  for (const [kind, x, y, k] of snap.tw) {
    const up = w3.lift(x, y, 20 + 4 * k * (1 - k) * 90);
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(x, y, 7, 4, 0, 0, 6.28); ctx.fill();
    ctx.save(); ctx.translate(x + (k < 1 ? up[0] : 0), y + (k < 1 ? up[1] : 0)); ctx.rotate(k < 1 ? t * 12 : 0); drawThrowable(kind); ctx.restore();
    if (kind === 'frag' && k >= 1 && Math.sin(t * 40) > 0) { ctx.strokeStyle = 'rgba(255,80,60,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 120, 0, 6.28); ctx.stroke(); }
  }
}

// The thrown shield: a big see-through bubble, going red as it wears out.
function drawDomes(t) {
  for (const [x, y, r, hp, life] of snap.dm) {
    const c = hp < 0.3 ? '255,120,110' : '110,205,255', fade = life < 0.15 ? 0.45 + Math.abs(Math.sin(t * 9)) * 0.55 : 1;
    ctx.save(); ctx.globalAlpha = fade;
    const g = ctx.createRadialGradient(x - r * 0.25, y - r * 0.35, r * 0.1, x, y, r);
    g.addColorStop(0, `rgba(${c},0.02)`); g.addColorStop(0.75, `rgba(${c},0.07)`); g.addColorStop(1, `rgba(${c},0.32)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
    ctx.strokeStyle = `rgba(${c},0.9)`; ctx.lineWidth = 3; ctx.stroke();
    ctx.lineWidth = 1.2; ctx.strokeStyle = `rgba(${c},0.28)`;
    for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.ellipse(x, y, r, (r * i) / 4, 0, 0, 6.28); ctx.stroke(); ctx.beginPath(); ctx.ellipse(x, y, (r * i) / 4, r, 0, 0, 6.28); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.arc(x, y, r * 0.9, -2.4, -1.8); ctx.stroke();
    ctx.restore();
    ctx.save(); ctx.translate(x, y); drawThrowable('dome'); ctx.restore();
    bar(x - 40, y + 18, 80, 5, hp, `rgb(${c})`);
  }
}

// A stone lamp with a green light. Lit: a safe circle with its seconds counting down.
// ---- shoulder railgun ----
let flash = 0;      // screen flash when a railgun goes off
const rails = [];   // beams that were just fired, fading out
const shoulder = (p, v) => { const up = w3.lift(v.x, v.y, 66); return [v.x + up[0] - Math.sin(p.a) * -11 - Math.cos(p.a) * 3, v.y + up[1] + Math.cos(p.a) * -11 - Math.sin(p.a) * 3]; };
function drawRails(dt, t) {
  for (const p of snap.p) {
    const v = pview.get(p.id);
    if (!v || p.dn || p.dd || p.es || !sameFloor(v.y, cam.y + innerHeight / 2)) continue;
    const [x, y] = shoulder(p, v);
    // it swivels toward whatever it's locked on to
    const first = p.lk && zview.get(p.lk[0]);
    const a = first ? Math.atan2(first.y - y, first.x - x) : performance.now() - (v.peaT || 0) < 500 ? v.peaA : p.a;
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = '#15191c'; roundRect(-7, -4.5, 13, 9, 2); ctx.fill();
    ctx.fillStyle = '#77828a'; ctx.fillRect(2, -3.4, 14, 2.4); ctx.fillRect(2, 1, 14, 2.4);
    ctx.fillStyle = p.lk ? '#ff1744' : p.rg >= 1 ? '#80d8ff' : `rgba(64,196,255,${0.15 + p.rg * 0.6})`; ctx.fillRect(-4, -1.5, 16, 3);
    ctx.restore();
    if (!p.lk) continue;
    // power gathering at the muzzle
    const mx = x + Math.cos(a) * 17, my = y + Math.sin(a) * 17, q = 5 + Math.random() * 6;
    const gl = ctx.createRadialGradient(mx, my, 0, mx, my, q * 3); gl.addColorStop(0, 'rgba(255,255,255,0.95)'); gl.addColorStop(0.3, 'rgba(128,216,255,0.7)'); gl.addColorStop(1, 'rgba(41,121,255,0)');
    ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(mx, my, q * 3, 0, 6.28); ctx.fill();
    if (Math.random() < 0.6) { const pa = Math.random() * 6.28; spawnParticle(mx + Math.cos(pa) * 46, my + Math.sin(pa) * 46, pa + Math.PI, 200, '#80d8ff', 0.22); }
    p.lk.forEach((id, i) => {
      const z = zview.get(id); if (!z) return;
      // three dots in a triangle, closing in
      const b = t * 5 + i * 2.09, r = 6 + Math.abs(Math.sin(t * 6)) * 5, ex = z.x + Math.cos(b) * r, ey = z.y - 14 + Math.sin(b) * r;
      ctx.strokeStyle = 'rgba(255,23,68,0.75)'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.fillStyle = '#ff1744'; ctx.beginPath(); ctx.arc(ex, ey, 3.2, 0, 6.28); ctx.fill();
    });
  }
  ctx.lineCap = 'round';
  for (let i = rails.length - 1; i >= 0; i--) {
    const b = rails[i], k = (b.life -= dt) / b.max;
    if (k <= 0) { rails.splice(i, 1); continue; }
    const big = b.big ? 1.6 : 1;
    for (const [w, c] of [[34, `rgba(41,121,255,${k * 0.25})`], [15, `rgba(64,160,255,${k * 0.45})`], [7, `rgba(128,216,255,${k * 0.8})`], [2.5, `rgba(255,255,255,${k})`]]) {
      ctx.strokeStyle = c; ctx.lineWidth = w * big * (0.4 + k * 0.6); ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke();
    }
    // two coils twisting outward around the beam, and a ring where it hit
    const L = Math.hypot(b.ex - b.x, b.ey - b.y), ux = (b.ex - b.x) / (L || 1), uy = (b.ey - b.y) / (L || 1);
    for (const s of [0, Math.PI]) {
      ctx.strokeStyle = s ? `rgba(179,136,255,${k * 0.9})` : `rgba(128,216,255,${k * 0.9})`; ctx.lineWidth = 2; ctx.beginPath();
      for (let d = 0; d <= L; d += 9) { const o = Math.sin(d / 20 + s + t * 14) * (7 + (1 - k) * 26); ctx.lineTo(b.x + ux * d - uy * o, b.y + uy * d + ux * o); }
      ctx.stroke();
    }
    ctx.strokeStyle = `rgba(200,235,255,${k})`; ctx.lineWidth = 5 * k; ctx.beginPath(); ctx.arc(b.ex, b.ey, 14 + (1 - k) * 105 * big, 0, 6.28); ctx.stroke();
  }
}

function drawTotem(x, y, st, left, t) {
  const on = st === 1, glow = 0.65 + Math.sin(t * (on && left < 8 ? 14 : 3) + x) * 0.35;
  if (on) {
    const g = ctx.createRadialGradient(x, y, 10, x, y, 150);
    g.addColorStop(0, `rgba(120,255,120,${0.2 + glow * 0.12})`); g.addColorStop(1, 'rgba(60,220,90,0.08)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 150, 0, 6.28); ctx.fill();
  }
  if (st < 2) {
    ctx.strokeStyle = `rgba(105,240,120,${on ? 0.9 : 0.25 + glow * 0.25})`; ctx.lineWidth = on ? 4 : 2; ctx.setLineDash(on ? [] : [14, 12]);
    ctx.beginPath(); ctx.arc(x, y, 150, 0, 6.28); ctx.stroke(); ctx.setLineDash([]);
  }
  w3.rise(x, y, 0, 70, 12, 12, '#39413b', 0);
  const up = w3.lift(x, y, 70);
  ctx.save(); ctx.translate(x + up[0], y + up[1]);
  ellipse(0, 0, 15, 15, '#4d574f', '#141a15');
  if (st < 2) { ctx.shadowColor = '#69f078'; ctx.shadowBlur = on ? 40 : 18; }
  ellipse(0, 0, 9, 9, st < 2 ? (on ? '#d9ffd9' : '#69f078') : '#20261f');
  ctx.shadowBlur = 0; ctx.textAlign = 'center';
  if (on) {
    ctx.font = '900 30px ui-sans-serif, system-ui'; ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.strokeText(left, 0, -24);
    ctx.fillStyle = left <= 5 ? '#ffd54f' : '#b9f6ca'; ctx.fillText(left, 0, -24);
  } else if (!st) { ctx.font = 'bold 11px ui-sans-serif, system-ui'; ctx.fillStyle = '#69f078'; ctx.fillText('STAND IN THE LIGHT', 0, -24); }
  ctx.restore();
}

// The Butcher's chain between him and whoever he caught.
function drawChains() {
  for (const p of snap.p) {
    if (!p.hk) continue;
    const a = zview.get(p.hk[0]), b = pview.get(p.id);
    if (!a || !b) continue;
    ctx.strokeStyle = '#1b1b1b'; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = p.hk[1] < 0.4 ? '#ff8a65' : '#b0bec5'; ctx.lineWidth = 4; ctx.setLineDash([8, 5]); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
    ctx.font = 'bold 13px ui-sans-serif, system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd54f';
    if (p.id !== myId) ctx.fillText('SHOOT THE CHAIN!', (a.x + b.x) / 2, (a.y + b.y) / 2 - 12);
    bar(b.x - 30, b.y + 26, 60, 6, p.hk[1], '#ffd54f');
  }
}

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
    } else if (kind === 'fire') {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,200,80,0.55)'); g.addColorStop(0.7, 'rgba(255,90,20,0.35)'); g.addColorStop(1, 'rgba(120,20,0,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.28); ctx.fill();
      for (let i = 0; i < 16; i++) {                                    // licking flames
        const a = i * 2.4 + x, d = r * 0.85 * Math.sqrt((i + 0.5) / 16), h = 14 + Math.abs(Math.sin(t * 9 + i * 1.7)) * 20;
        const fx = x + Math.cos(a) * d, fy = y + Math.sin(a) * d;
        ctx.fillStyle = i % 2 ? 'rgba(255,120,20,0.75)' : 'rgba(255,214,80,0.8)';
        ctx.beginPath(); ctx.moveTo(fx - 7, fy); ctx.quadraticCurveTo(fx - 5, fy - h * 0.6, fx + Math.sin(t * 7 + i) * 4, fy - h); ctx.quadraticCurveTo(fx + 6, fy - h * 0.5, fx + 7, fy); ctx.fill();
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

function drawTelegraph(t) { for (const b of bosses()) drawWarning(b, t); }
function drawWarning(b, t) {
  if (b.st !== 'windup') return;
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
      ctx.beginPath(); ctx.arc(0, 0, b.v === 4 ? 180 : 95, 0, 6.28); ctx.fill(); ctx.stroke();
      break;
    case 'spray':
      ctx.fillStyle = `rgba(198,255,0,${pulse * 0.45})`;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, 640, b.ta - 0.17, b.ta + 0.17); ctx.closePath(); ctx.fill();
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
  ctx.fillText('!', v.x, v.y - (b.v === 4 ? 100 : 62));
}

function drawBossShots(t) {
  const b = snap.boss;
  for (const [x, y, vx, vy, kind, back] of snap.bs) {
    const a = Math.atan2(vy, vx);
    if (kind === 'spray') {
      // a stretched drop of acid; blue-white once a dome has thrown it back
      ctx.strokeStyle = back ? 'rgba(129,212,250,0.55)' : 'rgba(150,215,0,0.5)'; ctx.lineWidth = 11; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - Math.cos(a) * 16, y - Math.sin(a) * 16); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = back ? '#e1f5fe' : '#e6ff70'; ctx.beginPath(); ctx.arc(x, y, 5, 0, 6.28); ctx.fill();
    } else if (kind === 'bile') {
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
  const dpr = resScale();
  const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  return dpr;
}

let fpsNow = 60;
let darkCanvas = document.createElement('canvas');

function frame(now) {
  if (S.fps && now - lastFrame < 1000 / S.fps - 3) { requestAnimationFrame(frame); return; }
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  fpsNow += (1000 / Math.max(1, now - lastFrame) - fpsNow) * 0.05;
  lastFrame = now;
  const dpr = resize();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#0b0d0c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (map && snap && ground) render(dt, dpr, now / 1000);
  requestAnimationFrame(frame);
}

// How lit the whole map is, 0..1. The power switch brings the lights up in stages; in
// the last 5 seconds they dim in slow pulses (kept gentle on purpose: no strobing).
let mapLight = 0;
function powerLight() {
  const left = snap.pw[2], since = POWER_TIME - left;
  if (left <= 0) return 0;
  if (since < 1.2) return since < 0.35 ? 0.35 : since < 0.7 ? 0.2 : 0.2 + ((since - 0.7) / 0.5) * 0.8;
  if (left < 5) return Math.min(1, left / 1.2) * (0.72 + 0.28 * Math.cos((5 - left) * Math.PI * 2));
  return 1;
}

// Could any light reach a circle here? Errs on the side of yes, and mirrors the
// lights in drawDarkness, so what gets skipped was already hidden by the dark.
function inLight(x, y, r) {
  const within = (lx, ly, lr) => (x - lx) ** 2 + (y - ly) ** 2 < (lr + r) ** 2;
  if (mapLight > 0 || within(snap.pw[0], snap.pw[1], 55)) return true;
  for (const p of snap.p) {
    const v = !p.dd && pview.get(p.id);
    if (!v) continue;
    const [long, wide, rear, lbar] = p.fl;
    if (within(v.x, v.y, lbar && p.lo ? 260 : 155)) return true;
    if (!p.lo || p.dn || !within(v.x, v.y, (p.bt ? 790 : 610) * (1 + long * 0.25))) continue;
    let da = Math.abs(Math.atan2(y - v.y, x - v.x) - p.a) % (Math.PI * 2);
    if (da > Math.PI) da = Math.PI * 2 - da;
    const half = Math.asin(Math.min(1, r / Math.hypot(x - v.x, y - v.y)));
    if (da < (p.bt ? 0.97 : 0.47) + wide * 0.16 + half) return true;
    if (rear && Math.PI - da < 0.47 + half && within(v.x, v.y, 400)) return true;
  }
  const k = map.keypad, d = map.door;
  if ((map.portals || []).some((p) => within(p.x + p.w / 2, p.y + p.h / 2, 130))) return true;
  if (within(k.x, k.y, 60) || (snap.gate && within(d.x + 20, d.y + d.h / 2, 170))) return true;
  if (snap.big && within(snap.big.x, snap.big.y, 260)) return true;
  if (snap.boss && snap.boss.st === 'windup' && within(snap.boss.x, snap.boss.y, 160)) return true;
  return lights.some((l) => within(l.x, l.y, l.r)) || snap.z.some((z) => z[6] && within(z[2], z[3], 120))
    || snap.hz.some((h) => within(h[0], h[1], h[2] + 10)) || snap.bs.some((b) => within(b[0], b[1], 45));
}

// Everything that stands on the floor, drawn far to near so closer things cover farther ones.
function drawScene(t, vw, vh) {
  const items = [], tall = [], here = cam.y + vh / 2;
  const solid = (r, H, draw) => {
    if (!w3.visible(r, H)) return;
    const it = { d: w3.near(r), r, H, draw };
    items.push(it); tall.push(it);
  };
  const m = 90;
  const thing = (x, y, draw, ghost = 0.65) => {
    if (x < cam.x - m || x > cam.x + vw + m || y < cam.y - m || y > cam.y + vh + m || (floorOf && !sameFloor(y, here))) return;
    items.push({ d: w3.near({ x, y, w: 0, h: 0 }), x, y, draw, ghost });
  };

  // low wall around the edge of the map
  const [edge] = WALL_LOOK[map.theme] || WALL_LOOK.city;
  for (const r of [{ x: -40, y: -40, w: map.w + 40, h: 40 }, { x: -40, y: map.h, w: map.w + 40, h: 40 }, { x: -40, y: 0, w: 40, h: map.h }]) {
    if (w3.visible(r, 56)) { w3.box(r.x, r.y, r.w, r.h, 0, 56, shade(edge, 0.1), shade(edge, -0.25)); w3.rim(r.x, r.y, r.w, r.h, 56); }
  }

  for (const [x, y, st, left] of snap.tt) thing(x, y, () => drawTotem(x, y, st, left, t));
  for (const p of map.portals || []) thing(p.x + p.w / 2, p.y + p.h / 2, () => drawStairs(p, t));
  for (const o of map.obstacles) if (o.kind !== 'void' && sameFloor(o.y, here)) solid(o, obstacleHeight(o), () => w3.drawObstacle(o, drawObstacle));
  for (const r of map.wall) solid(r, WALL_H, () => drawWall(r));
  const d = map.door;
  if (!snap.gate) solid(d, DOOR_H, drawDoor);
  else { ctx.fillStyle = 'rgba(118,255,3,0.15)'; ctx.fillRect(d.x - 20, d.y, d.w + 40, d.h); }
  if (map.vault) {
    const v = map.vault, q = vaultParts();
    if (snap.vo) for (const w of q.walls) solid(w, VAULT_H, () => drawVaultWall(w, v.color));
    else solid(v, VAULT_H, () => { drawVaultWall({ x: v.x, y: v.y, w: v.w, h: v.h }, v.color); drawVaultDoor(q.door, v.color); drawVaultTop(); });
  }
  const k = map.keypad;
  solid({ x: k.x - 16, y: k.y - 22, w: 32, h: 44 }, KEYPAD_H, () => drawKeypad(t));

  for (const c of snap.cr) thing(c[1], c[2], () => drawCrate(c));
  thing(snap.pw[0], snap.pw[1], () => drawSwitch(t));
  for (const pk of snap.pk) thing(pk[2], pk[3], () => drawPickup(pk));
  for (const key of snap.keys) thing(key.x, key.y, () => drawKey(key, t));
  for (const z of snap.z) { const v = zview.get(z[0]); if (v && (z[1] === 3 || inLight(v.x, v.y, 75))) thing(v.x, v.y, () => drawZombie(z, v, t)); }
  for (const p of snap.p) { if (p.es) continue; const v = pview.get(p.id); const n = items.length; if (v) thing(v.x, v.y, () => drawPlayer(p, v, t), 1); if (p.by && items.length > n) items[n].d = -1e9; if (p.h > 0.05 && items.length > n) onTop(items[n], p, v); }

  items.sort((a, b) => b.d - a.d);
  for (const it of items) {
    w3.setPlain(!!it.r && (S.detail !== 'full' || !inLight(it.r.x + it.r.w / 2, it.r.y + it.r.h / 2, Math.hypot(it.r.w, it.r.h) / 2 + it.H)));
    it.draw();
  }
  w3.setPlain(false);

  // Tall things lean over the floor behind them. Show what they cover as a ghost,
  // so the 3D look never hides a zombie, teammate or key you could see before.
  for (const it of items) {
    if (it.r || !tall.some((s) => s.d < it.d && w3.hides(s.r, s.H, it.x, it.y))) continue;
    ctx.save();
    ctx.globalAlpha = it.ghost;   // survivors stay solid: never lose sight of yourself
    it.draw();
    ctx.restore();
  }
}

// Whose surroundings you see: yours, or a living teammate's once you're dead.
function viewer() {
  const mine = me();
  if (mine && mine.dd) {
    const alive = snap.p.find((p) => !p.dd && !p.dn) || snap.p.find((p) => !p.dd);
    if (alive) return pview.get(alive.id);
  }
  return pview.get(myId);
}

function render(dt, dpr, t) {
  const vw = innerWidth, vh = innerHeight;
  const k = Math.min(1, dt * 18);
  mapLight = powerLight();

  // Smooth player and zombie positions between server ticks.
  const seenP = new Set();
  for (const p of snap.p) {
    seenP.add(p.id);
    let v = pview.get(p.id);
    if (!v) { v = { x: p.x, y: p.y }; pview.set(p.id, v); }
    if (Math.hypot(p.x - v.x, p.y - v.y) > 350) { v.x = p.x; v.y = p.y; }   // took the stairs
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
    if (Math.hypot(z[2] - v.x, z[3] - v.y) > 350) { v.x = z[2]; v.y = z[3]; }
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
  const focus = viewer();
  if (focus) {
    cam.x = focus.x - vw / 2;
    cam.y = focus.y - vh / 2;
  }
  shake = S.shake ? Math.max(0, shake - dt * 30) : 0;
  const sx = (Math.random() - 0.5) * shake, sy = (Math.random() - 0.5) * shake;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();
  ctx.translate(-cam.x + sx, -cam.y + sy);
  w3.begin(cam.x, cam.y, vw, vh, dpr);

  if (floorOf) { const F = curFloor(); ctx.beginPath(); ctx.rect(F.x - 60, F.y - 60, F.w + 120, F.h + 120); ctx.clip(); }

  // floor
  const x0 = Math.max(0, Math.floor(cam.x)), y0 = Math.max(0, Math.floor(cam.y));
  const x1 = Math.min(map.w, Math.ceil(cam.x + vw)), y1 = Math.min(map.h, Math.ceil(cam.y + vh));
  if (x1 > x0 && y1 > y0) ctx.drawImage(ground, x0 * gscale, y0 * gscale, (x1 - x0) * gscale, (y1 - y0) * gscale, x0, y0, x1 - x0, y1 - y0);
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

  drawHazards(t);
  drawScene(t, vw, vh);

  // bullets (flamethrower fire is drawn by drawFlames)
  ctx.strokeStyle = '#ffe082'; ctx.lineWidth = 2;
  ctx.beginPath();
  for (const b of snap.b) {
    if (b[4] || b[5]) continue;
    const sp = Math.hypot(b[2], b[3]) || 1;
    const up = w3.lift(b[0], b[1], 44);   // rounds fly at gun height
    ctx.moveTo(b[0] + up[0], b[1] + up[1]);
    ctx.lineTo(b[0] + up[0] - (b[2] / sp) * 22, b[1] + up[1] - (b[3] / sp) * 22);
  }
  ctx.stroke();
  for (const b of snap.b) {
    if (!b[5]) continue;
    const up = w3.lift(b[0], b[1], 44), sp = Math.hypot(b[2], b[3]) || 1;
    const x = b[0] + up[0], y = b[1] + up[1], ux = b[2] / sp, uy = b[3] / sp;
    if (b[5] === 4) { ctx.strokeStyle = '#80d8ff'; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ux * 10, y - uy * 10); ctx.stroke(); }
    else if (b[5] === 2) { ellipse(b[0], b[1] + 5, 6, 4, 'rgba(0,0,0,0.4)'); ellipse(x, y, 6, 6, '#6b8e23', '#111'); }
    else {
      ctx.strokeStyle = b[5] === 1 ? '#d7ccc8' : '#81d4fa'; ctx.lineWidth = b[5] === 1 ? 3 : 4;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - ux * 26, y - uy * 26); ctx.stroke();
    }
  }
  drawArcs(dt);

  drawRails(dt, t);
  drawChains();
  drawBossShots(t);
  drawThrown(t);
  drawDomes(t);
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

// Tesla lightning: a jagged line between each pair of zombies it jumped across.
function drawArcs(dt) {
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (let i = arcs.length - 1; i >= 0; i--) {
    const a = arcs[i];
    a.life -= dt;
    if (a.life <= 0) { arcs.splice(i, 1); continue; }
    ctx.beginPath();
    ctx.moveTo(a.pts[0], a.pts[1] - 8);
    for (let j = 2; j < a.pts.length; j += 2) {
      const x0 = a.pts[j - 2], y0 = a.pts[j - 1] - 8, x1 = a.pts[j], y1 = a.pts[j + 1] - 8;
      for (let s = 1; s < 5; s++) ctx.lineTo(x0 + (x1 - x0) * s / 5 + (Math.random() - 0.5) * 18, y0 + (y1 - y0) * s / 5 + (Math.random() - 0.5) * 18);
      ctx.lineTo(x1, y1);
    }
    ctx.strokeStyle = 'rgba(79,195,247,0.5)'; ctx.lineWidth = 6; ctx.stroke();
    ctx.strokeStyle = '#e1f5fe'; ctx.lineWidth = 2; ctx.stroke();
  }
  ctx.restore();
}

// Night: everything is dark except around survivors, your flashlight and lit objectives.
function drawDarkness(dpr, dt, t, sx, sy) {
  const vw = innerWidth, vh = innerHeight;
  const q = Math.max(S.light, 0.3), dw = Math.ceil(canvas.width * q), dh = Math.ceil(canvas.height * q);   // light quality
  if (darkCanvas.width !== dw || darkCanvas.height !== dh) { darkCanvas.width = dw; darkCanvas.height = dh; }
  const d = darkCanvas.getContext('2d');
  d.setTransform(dpr * q, 0, 0, dpr * q, 0, 0);
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, vw, vh);
  d.fillStyle = `rgba(2,3,6,${0.985 - 0.835 * mapLight - Math.max(0, S.bright - 100) / 60 * 0.2 * (1 - mapLight)})`;   // near pitch black: you only see what your flashlight hits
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
      const [far, lens, rear, lbar] = p.fl;
      const len = (mineP ? 600 : 380) * (1 + wide * 0.3) * (1 + far * 0.25);
      const flick = 0.97 + Math.random() * 0.03;
      const cone = (spread, reach, a0, a1, dir = p.a) => {
        const g = d.createRadialGradient(v.x, v.y, 0, v.x, v.y, reach);
        g.addColorStop(0, `rgba(0,0,0,${a0})`);
        g.addColorStop(0.65, `rgba(0,0,0,${a1})`);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        d.fillStyle = g;
        d.beginPath();
        d.moveTo(v.x, v.y);
        d.arc(v.x, v.y, reach, dir - spread, dir + spread);
        d.closePath();
        d.fill();
      };
      const k = (mineP ? 1 : 0.6) * power;
      if (rear) { cone(0.42, 390, 0.5 * k, 0.3 * k, p.a + Math.PI); cone(0.24, 370, 0.7 * k * flick, 0.5 * k * flick, p.a + Math.PI); }
      if (lbar) hole(v.x, v.y, 250, 0.9 * k * flick);
      cone(0.42 + wide * 0.5 + lens * 0.16, len * 0.85, (0.5 + wide * 0.3) * k, (0.25 + wide * 0.3) * k);
      cone(0.24 + wide * 0.36 + lens * 0.13, len, 0.95 * k * flick, 0.75 * k * flick);
    }
  }
  if (!snap.pw[2]) hole(snap.pw[0], snap.pw[1], 55, 0.45);     // the fuse box's warning lamp
  for (const p of map.portals || []) if (!floorOf || sameFloor(p.y, cam.y + vh / 2)) hole(p.x + p.w / 2, p.y + p.h / 2, 120, 0.5);
  hole(map.keypad.x, map.keypad.y, 60, 0.4);                   // faint glow of the keypad screen
  if (snap.gate) hole(map.door.x + 20, map.door.y + map.door.h / 2, 170, 0.6);
  for (const [x, y, r, kind] of snap.hz) if (kind === 'fire') hole(x, y, r * 2.1, 0.85);
  for (const [x, y, r] of snap.dm) hole(x, y, r * 1.25, 0.7);
  for (const [x, y, st] of snap.tt) if (st < 2) hole(x, y, st ? 320 : 170, st ? 1 : 0.65);
  if (snap.big) { const bv = zview.get(snap.big.id); if (bv) hole(bv.x, bv.y, 230, 0.6); }   // too big to hide: it glows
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
  ctx.drawImage(darkCanvas, 0, 0, canvas.width, canvas.height);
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
// The weapons you carry, with the number key for each.
function drawSlots(p, vw, vh) {
  const w = Math.min(420, vw - 660);
  if (w < 120) return;
  const list = [['pistol', -1], ...p.gs], sw = w / 5, y = vh - 66;
  for (let i = 0; i < 5; i++) {
    const x = vw / 2 - w / 2 + i * sw, g = list[i], on = g && g[0] === p.w;
    ctx.fillStyle = on ? 'rgba(60,92,44,0.9)' : 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 1, y, sw - 3, 28);
    if (on) { ctx.strokeStyle = '#76ff03'; ctx.lineWidth = 2; ctx.strokeRect(x + 1, y, sw - 3, 28); }
    ctx.textAlign = 'left'; ctx.font = 'bold 10px ui-sans-serif, system-ui';
    ctx.fillStyle = '#9aa596'; ctx.fillText(keyName(S.keys['slot' + (i + 1)]).slice(0, 3), x + 5, y + 11);
    if (!g) continue;
    ctx.textAlign = 'right'; ctx.fillStyle = on ? '#fff' : '#cfd8cc';
    ctx.fillText(WSHORT[g[0]], x + sw - 6, y + 11);
    ctx.fillStyle = g[1] >= 0 && g[1] < 10 ? '#ff8a80' : '#ffd54f'; ctx.fillText(g[1] < 0 ? '∞' : g[1], x + sw - 6, y + 24);
  }
  // shoulder railgun: when it's full, the button fires it
  {
    const sx = vw / 2 - w / 2 - 100, fire = p.rg >= 1 && !p.lk && (!p.cp || performance.now() % 3000 < 1800);   // takes turns with the upgrade hint
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(sx, y, 94, 28);
    ctx.textAlign = 'left'; ctx.font = 'bold 10px ui-sans-serif, system-ui'; ctx.fillStyle = fire ? '#80d8ff' : p.cp ? '#ffd54f' : p.lk ? '#ff5252' : '#cfd8cc';
    ctx.fillText(fire ? `${btn('rail')}: FIRE` : p.cp ? `${btn('cannon')}: UPGRADE` : p.lk ? 'LOCKED ON' : 'CANNON', sx + 5, y + 11);
    bar(sx + 5, y + 17, 84, 6, Math.max(0, p.rg), p.lk ? '#ff1744' : '#40c4ff');
  }
  // throwables, with the one G throws picked out
  ['SHIELD', 'GRENADE', 'MOLOTOV'].forEach((name, i) => {
    const sx = vw / 2 + w / 2 + 8 + i * 62, on = i === p.ts && p.th[i] > 0;
    ctx.globalAlpha = p.th[i] ? 1 : 0.45;
    ctx.fillStyle = on ? 'rgba(30,72,96,0.9)' : 'rgba(0,0,0,0.5)'; ctx.fillRect(sx, y, 59, 28);
    if (on) { ctx.strokeStyle = '#40c4ff'; ctx.lineWidth = 2; ctx.strokeRect(sx, y, 59, 28); }
    ctx.textAlign = 'center'; ctx.font = 'bold 10px ui-sans-serif, system-ui';
    ctx.fillStyle = '#cfd8cc'; ctx.fillText(name, sx + 30, y + 11);
    ctx.fillStyle = ['#80d8ff', '#c5e1a5', '#ffab40'][i]; ctx.fillText(on ? `${btn('throw')} ×${p.th[i]}` : `×${p.th[i]}`, sx + 30, y + 24);
    ctx.globalAlpha = 1;
  });
}

// XP bar along the bottom: how close you are to a skill point, and what you're risking.
function drawXp(p, vw, vh, t) {
  const w = Math.min(420, vw - 660), x = vw / 2 - w / 2, y = vh - 18;
  if (w < 120) return;
  bar(x - 2, y - 2, w + 4, 12, 0, '#000', 'rgba(0,0,0,0.7)');
  bar(x, y, w, 8, p.xp, p.sp ? '#ffd54f' : '#b388ff', 'rgba(255,255,255,0.08)');
  ctx.font = 'bold 12px ui-sans-serif, system-ui'; ctx.textAlign = 'left';
  ctx.fillStyle = '#d1c4e9'; ctx.fillText(`XP LEVEL ${p.xl + 1}`, x, y - 7);
  ctx.textAlign = 'right';
  if (p.bu > 0) { ctx.fillStyle = '#ff9100'; ctx.fillText(`DOUBLE DAMAGE ${Math.ceil(p.bu)}s`, x + w, y - 7); }
  else if (p.dg > 1) { ctx.fillStyle = p.dg >= 2 ? '#ff5252' : '#ffab40'; ctx.fillText(p.sp ? `XP ×${p.dg}` : `DANGER BONUS: XP ×${p.dg}`, x + w, y - 7); }
  if (p.sp > 0) {
    ctx.textAlign = 'center'; ctx.fillStyle = Math.sin(t * 5) > -0.3 ? '#ffd54f' : '#a88a3a';
    ctx.fillText(`${p.sp} SKILL POINT${p.sp > 1 ? 'S' : ''} · ${btn('skill')} TO USE`, vw / 2, y - 7);
  }
}
function bar(x, y, w, h, frac, color, back = 'rgba(0,0,0,0.6)') {
  ctx.fillStyle = back; ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color; ctx.fillRect(x, y, w * Math.max(0, Math.min(1, frac)), h);
}

function objectiveTarget(mine) {
  if (snap.gate) return { x: map.exitZone.x + 120, y: map.door.y + map.door.h / 2, label: 'ESCAPE' };
  const carrying = snap.keys.some((k) => k.cr === myId && !k.e);
  const myEaten = snap.keys.find((k) => (k.sq < 0 || k.sq === mine.sq) && k.eat);
  if (!carrying && myEaten && !myEaten.h && snap.boss) return { x: snap.boss.x, y: snap.boss.y, label: myEaten.sq < 0 ? 'BOSS ATE THE KEY' : 'BOSS ATE YOUR KEY' };
  if (carrying) return { x: map.keypad.x, y: map.keypad.y - 24, label: 'KEYPAD' };
  // Keys are never pointed out: players have to search the map for them.
  return null;
}

function drawHud(t, dt, vw, vh) {
  const mine = me();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // top-left team list
  let y = 24;
  const rh = snap.p.length > 6 ? 27 : 30;
  const roster = [...snap.p].sort((a, b) => a.sq - b.sq);   // squads together
  ctx.font = 'bold 13px ui-sans-serif, system-ui';
  for (const p of roster) {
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
    const hasKey = snap.keys.find((k) => k.cr === p.id && !k.e);
    if (hasKey) {
      ctx.fillStyle = hasKey.e ? '#76ff03' : hasKey.cr !== null ? hasKey.c : 'rgba(255,255,255,0.2)';
      ctx.fillRect(126, y - 5, 8, 6);
    }
    if (voice.talking(p.id, p.id === myId)) {
      const only = voice.toSquad(p.id, p.id === myId), c = only ? p.c : '#76ff03';
      ctx.fillStyle = '#141a16'; ctx.fillRect(218, y - 14, 60, 26);   // in place of the points while they talk
      ctx.strokeStyle = c; ctx.lineWidth = 2; ctx.strokeRect(12, y - 14, 266, 26);
      ctx.fillStyle = c; ctx.fillText(only ? '🔊SQUAD' : '🔊ALL', 221, y + 3, 55);
    }
    y += rh;
  }
  ctx.font = 'bold 12px ui-sans-serif, system-ui';
  const hasSquad = mySquad() >= 0;
  ctx.fillStyle = !voice.on ? '#8d988a' : voice.squad && mine ? mine.c : '#76ff03';
  ctx.fillText(voice.on && !S.ptt ? (voice.squad ? `🎤 SQUAD ONLY (${btn('voiceSq')} off, ${btn('voice')} everyone)` : `🎤 EVERYONE (${btn('voice')} off${hasSquad ? `, ${btn('voiceSq')} squad only` : ''})`)
    : `🎤 ${S.ptt ? 'Hold' : 'Mic off:'} ${btn('voice')} everyone${hasSquad ? `, ${btn('voiceSq')} squad only` : ''}`, 14, y + 2);
  if (S.showFps) { ctx.fillStyle = '#ddd'; ctx.fillText(`${Math.round(fpsNow)} FPS`, 14, y + 20); }

  if (flash > 0.01) { ctx.fillStyle = `rgba(190,225,255,${flash})`; ctx.fillRect(0, 0, vw, vh); flash *= 0.82; }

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
  } else {
    const label = `LEVEL ${snap.lv}  ·  KEYS`, w0 = ctx.measureText(label).width, n = snap.keys.length;
    ctx.fillText(label, vw / 2 - n * 11, 28);
    snap.keys.forEach((k, i) => ellipse(vw / 2 - n * 11 + w0 / 2 + 16 + i * 22, 23, 7, 7, k.e ? k.c : 'rgba(0,0,0,0.5)', k.c));
  }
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
    ctx.fillText(`${w.b === 1 ? 'BIG BOSS' : `SWARM ${w.i + 1}`} IN ${Math.ceil(w.t)}s`, vw / 2, 56);
  } else {
    ctx.fillStyle = '#ff5252';
    ctx.fillText(`SWARM ${w.i}  ·  ${w.left} LEFT`, vw / 2, 56);
  }

  // boss health bar
  if (snap.big || snap.boss) {
    const b = snap.big || snap.boss, look = BOSS_LOOK[b.v];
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
  ctx.fillText(`KILLS ${mine ? mine.k : 0}   ·   `, vw - 16 - ctx.measureText(`ZOMBIES ${snap.zn}`).width, 46);
  ctx.fillStyle = '#9ccc65';
  ctx.fillText(`ZOMBIES ${snap.zn}`, vw - 16, 46);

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
      const key = btn('light');
      const note = !mine.lsw ? `FLASHLIGHT OFF (${key})` : bat <= 0 ? 'BATTERY DEAD! Find batteries' : low ? 'BATTERY LOW' : `${bat}%  ·  ${key} light on/off`;
      ctx.fillStyle = !mine.lsw ? '#90caf9' : low ? '#ff8a80' : '#bbb';
      ctx.fillText(note, bx + 120, by - 18);
    }
    if (snap.pw[2] > 0) {
      ctx.textAlign = 'left';
      ctx.font = 'bold 14px ui-sans-serif, system-ui';
      ctx.fillStyle = snap.pw[2] <= 10 ? '#ff8a80' : '#fff59d';
      ctx.fillText(`💡 MAP LIGHTS ON ${Math.ceil(snap.pw[2])}s`, bx, by - (mine.bt > 0 ? 66 : 44));
    }
    if (mine.bt > 0) {
      const ending = mine.bt <= 3;
      ctx.textAlign = 'left';
      ctx.font = 'bold 14px ui-sans-serif, system-ui';
      ctx.fillStyle = ending && Math.sin(t * 20) > 0 ? '#8d8a5a' : '#fff59d';
      ctx.fillText(`🔦 WIDE BEAM ${Math.ceil(mine.bt)}s${ending ? '  (fading)' : ''}`, bx, by - 44);
    }
    if (mine.pt.length) {
      ctx.textAlign = 'left'; ctx.font = 'bold 14px ui-sans-serif, system-ui'; ctx.fillStyle = '#ffab40';
      ctx.fillText(`🔧 CARRYING ${mine.pt.map((k) => (k === 'fuse' ? 'FUSE' : 'CAR BATTERY')).join(' + ')}: find the fuse box`, bx, by - 44 - (mine.bt > 0 ? 22 : 0) - (snap.pw[2] > 0 ? 22 : 0));
    }
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(bx - 6, by - 10, 300, 104);
    if (mine.ov > 0) { bar(bx + 64, by - 13, 210, 5, mine.ov / 100, '#b388ff'); ctx.textAlign = 'right'; ctx.font = 'bold 11px ui-sans-serif, system-ui'; ctx.fillStyle = '#d1c4ff'; ctx.fillText(`+${mine.ov}`, bx + 292, by - 8); }
    if (mine.stm < 0.99) bar(bx + 64, by + 30, 210, 4, mine.stm, mine.stm < 0.3 ? '#ff8a65' : '#4fc3f7');   // breath left for sprinting
    drawXp(mine, vw, vh, t);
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
    const mg = mine.mg || [0, 0, -1], left = mine.w === 'pistol' ? '∞' : mg[1] ? mine.am - mg[0] : mine.am;
    ctx.fillText(mg[1] ? `${WNAME[mine.w]}  ${mg[0]} / ${left}` : `${WNAME[mine.w]}  ${left}`, bx, by + 56);
    if (mg[2] >= 0) bar(bx, by + 62, 274, 4, mg[2], '#ffd54f');   // reloading
    ctx.font = '12px ui-sans-serif, system-ui';
    ctx.fillStyle = '#ffd54f';
    const u = mine.up || { dmg: 0, rate: 0, mag: 0 };
    ctx.fillText(`DMG ${'■'.repeat(u.dmg)}${'□'.repeat(5 - u.dmg)}   RATE ${'■'.repeat(u.rate)}${'□'.repeat(5 - u.rate)}   MAG ${'■'.repeat(u.mag)}${'□'.repeat(5 - u.mag)}`, bx, by + 80);
  }

  drawTree();
  if (loot.open) $('lpBar').style.width = `${Math.max(0, (loot.end - performance.now()) / (loot.total * 10))}%`;

  if (mine && !mine.dd) drawSlots(mine, vw, vh);

  // passcode card for keys you carry
  const codes = snap.myCodes || [];
  if (codes.length) {
    ctx.textAlign = 'center';
    const cx = vw / 2, cy = vh - 80 - 30 * codes.length;
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(cx - 150, cy - 34, 300, 26 + codes.length * 30);
    ctx.font = 'bold 12px ui-sans-serif, system-ui';
    ctx.fillStyle = '#bbb';
    ctx.fillText('PASSCODE: TYPE IT INTO THE GATE KEYPAD', cx, cy - 16);
    codes.forEach((c, i) => {
      const key = snap.keys.find((k) => k.sq === c.sq);
      ctx.font = 'bold 26px ui-monospace, Menlo, monospace';
      ctx.fillStyle = key ? key.c : '#fff';
      ctx.fillText(c.code.split('').join(' '), cx, cy + 14 + i * 30);
    });
  }

  // objective arrow
  if (mine && !mine.dd) {
    let tg = objectiveTarget(mine);
    const v = pview.get(myId);
    if (tg && v) { const w = wayTo(tg.x, tg.y); if (w.via) tg = { x: w.x, y: w.y, label: `${tg.label}: TAKE THE STAIRS` }; }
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
  const swapFor = mine && mine.gs.length >= 4 && snap.pk.find((k) => WNAME[k[1]] && Math.hypot(k[2] - mine.x, k[3] - mine.y) < 45 && !mine.gs.some((g) => g[0] === k[1]));
  ctx.textAlign = 'center';
  ctx.font = 'bold 16px ui-sans-serif, system-ui';
  if (mine && !mine.dn && !mine.dd) {
    const v = pview.get(myId);
    let prompt = null;
    const downed = snap.p.find((p) => p.dn && !p.by && p.id !== myId && Math.hypot(p.x - mine.x, p.y - mine.y) < 60);
    const E = btn('interact');
    if (mine.cy) prompt = `Carrying ${(snap.p.find((p) => p.id === mine.cy) || {}).n}. ${btn('carry')} puts them down`;
    else if (downed) prompt = `Hold ${E} to revive ${downed.n}` + (snap.mode === 'race' ? '' : `, or ${btn('carry')} to carry them`);
    else if (map.vault && !snap.vo && mine.x > map.vault.x - 60 && mine.x < map.vault.x + map.vault.w + 60 && mine.y > map.vault.y - 60 && mine.y < map.vault.y + map.vault.h + 70) prompt = 'The vault is locked. Repair the fuse box to get the power back';
    else if (nearKeypad() && !keypadOpen) prompt = snap.gate ? 'Gate is open, get through!' : `Press ${E} to use the keypad`;
    else if (!snap.pw[2] && Math.hypot(snap.pw[0] - mine.x, snap.pw[1] - mine.y) < 60) {
      const [, , , fuse, batt] = snap.pw, fits = (fuse && mine.pt.includes('fuse')) || (batt && mine.pt.includes('carbatt'));
      prompt = fits ? `Press ${E} to fit the part` : fuse || batt ? `Fuse box: find a ${[fuse && 'fuse', batt && 'car battery'].filter(Boolean).join(' and a ')}` : `Hold ${E} to repair it and turn the lights on`;
    }
    else if (snap.cr.some((c) => Math.hypot(c[1] - mine.x, c[2] - mine.y) < 88)) prompt = mine.op > 0 ? 'Opening…' : `Hold ${E} to open the loot crate`;
    else if (swapFor) prompt = `Press ${E} to swap ${mine.w === 'pistol' ? 'a gun' : WNAME[mine.w]} for ${WNAME[swapFor[1]]}`;
    if (mine.cv && !prompt) prompt = 'HIDDEN: the dead can\'t find you in this light. Watch for the one or two that do';
    if (mine.hk) prompt = `HOOKED! Mash ${E} to break free`;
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
    ctx.fillText(mine.by ? `${(snap.p.find((p) => p.id === mine.by) || {}).n} is carrying you. You bleed at half speed` : mine.sw ? `SECOND WIND: getting back up in ${Math.ceil(mine.sw)}s…` : mine.ls > 0 ? `LAST STAND! Your gun still works for ${Math.ceil(mine.ls)}s` : `You can still aim and shoot your pistol. A teammate must hold ${btn('interact')} next to you`, vw / 2, vh / 2 - 34);
  } else if (mine && mine.dd && snap.st !== 'intermission') {
    ctx.font = 'bold 24px ui-sans-serif, system-ui';
    ctx.fillStyle = '#bbb';
    ctx.fillText('YOU DIED: SPECTATING', vw / 2, vh / 2 - 60);
    ctx.font = '15px ui-sans-serif, system-ui';
    ctx.fillText(snap.mode === 'race' ? 'You are out of this round' : 'You come back next level if anyone escapes this one', vw / 2, vh / 2 - 34);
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
  let my = snap.big || snap.boss ? 132 : 100;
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

  const ear = actx && snap && pview.get(myId);
  if (ear) horde.tick(snap.z, ear, performance.now() / 1000, (y) => sameFloor(y, ear.y));
}

applySettings();
connect();
requestAnimationFrame(frame);
// Browsers only allow sound after a click or key press, and you should hear your team in the lobby too.
for (const e of ['pointerdown', 'keydown']) addEventListener(e, () => initAudio(), { capture: true });
