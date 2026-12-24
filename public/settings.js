// The Esc menu: graphics, sound, voice and controls. Everything is remembered in this browser.
const KEY = 'sl-settings';
export const PRESETS = {
  low:    { res: 0.6, detail: 'flat', light: 0.34, fx: 'low', fps: 60, shadows: false },
  medium: { res: 0.8, detail: 'simple', light: 0.5, fx: 'high', fps: 60, shadows: true },
  high:   { res: 1, detail: 'full', light: 1, fx: 'high', fps: 0, shadows: true },
};
export const ACTIONS = [
  // id, label, key or mouse button, controller button
  ['up', 'Move up', 'KeyW', null], ['down', 'Move down', 'KeyS', null], ['left', 'Move left', 'KeyA', null], ['right', 'Move right', 'KeyD', null],
  ['sprint', 'Sprint', 'ShiftLeft', 10], ['shoot', 'Shoot', 'Mouse0', 7], ['interact', 'Use / revive / repair', 'KeyE', 0], ['throw', 'Throw (shield, grenade, Molotov)', 'KeyG', 6], ['rail', 'Fire the railgun', 'Mouse2', 5], ['nextThrow', 'Switch throwable', 'KeyT', 14], ['swap', 'Next weapon', 'KeyQ', 3], ['reload', 'Reload', 'KeyR', null], ['carry', 'Carry a downed teammate', 'KeyZ', null],
  ['slot1', 'Weapon 1 (pistol)', 'Digit1', null], ['slot2', 'Weapon 2', 'Digit2', null], ['slot3', 'Weapon 3', 'Digit3', null], ['slot4', 'Weapon 4', 'Digit4', null], ['slot5', 'Weapon 5', 'Digit5', null],
  ['light', 'Flashlight', 'KeyF', 4], ['ping', 'Ping', 'KeyC', 12], ['skill', 'Use a skill point', 'KeyX', 2], ['cannon', 'Shoulder cannon skills', 'KeyB', 1], ['voice', 'Voice chat: everyone', 'KeyV', 11], ['voiceSq', 'Voice chat: my squad only', 'KeyH', null], ['music', 'Music on/off', 'KeyM', 8],
];
const freshKeys = () => Object.fromEntries(ACTIONS.map((a) => [a[0], a[2]]));
const freshPad = () => Object.fromEntries(ACTIONS.filter((a) => a[3] !== null).map((a) => [a[0], a[3]]));
const DEFAULTS = { preset: 'high', ...PRESETS.high, bright: 100, shake: true, showFps: false, sfx: 100, music: 100, voice: 100, ptt: false };

export const S = { ...DEFAULTS, keys: freshKeys(), pad: freshPad() };
try {
  const o = JSON.parse(localStorage.getItem(KEY)) || {};
  for (const k in DEFAULTS) if (typeof o[k] === typeof DEFAULTS[k]) S[k] = o[k];
  Object.assign(S.keys, o.keys); Object.assign(S.pad, o.pad);
} catch {}
// Resolution: up to 1 is a share of the window's own resolution (what the presets use),
// anything bigger is a fixed number of lines, never more than the window can show.
const native = () => Math.min(2, devicePixelRatio || 1);
export const resScale = () => (S.res <= 1 ? native() * S.res : Math.min(native(), S.res / innerHeight));
const LINES = [2160, 1440, 1080, 900, 720, 540, 360];
const sizeText = (k) => `${Math.round(innerWidth * k)} × ${Math.round(innerHeight * k)}`;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

const SHORT = { ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift', ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt', AltRight: 'Right Alt',
  Mouse0: 'Left click', Mouse1: 'Middle click', Mouse2: 'Right click', Mouse3: 'Mouse 4', Mouse4: 'Mouse 5', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };
export const keyName = (c) => SHORT[c] || String(c).replace(/^Key|^Digit/, '').replace(/^Numpad/, 'Num ');
const XB = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D-pad ▲', 'D-pad ▼', 'D-pad ◀', 'D-pad ▶'];
const PS = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D-pad ▲', 'D-pad ▼', 'D-pad ◀', 'D-pad ▶'];
export const padName = (i, ps) => (ps ? PS : XB)[i] || `Button ${i}`;
export const actionFor = (code) => Object.keys(S.keys).find((a) => S.keys[a] === code);

// ---- the menu itself ----
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

export class SettingsMenu {
  // hooks: change(), voice (Voice), micToggle(), players() -> [{id,name,color,me,bot}], canLeave(), leave(), ps(), usePad()
  constructor(root, hooks) { this.root = root; this.h = hooks; this.tab = 'Graphics'; this.open = false; this.wait = null; }

  redraw() { if (this.open && this.tab === 'Graphics' && !this.wait) this.draw(true); }   // the window changed size
  show() { this.open = true; this.wait = null; this.sure = false; this.root.classList.remove('hidden'); this.draw(); }
  hide() { this.open = false; this.wait = null; this.root.classList.add('hidden'); }
  changed() { save(); this.h.change(); }

  draw(keepFocus) {
    const i = keepFocus ? this.items().indexOf(document.activeElement) : -1;
    const scroll = this.body ? this.body.scrollTop : 0;
    this.root.replaceChildren();
    const box = el('div', 'st');
    box.append(el('div', 'pp-title', 'MENU'));
    if (this.h.canLeave()) box.append(el('div', 'small', 'The game keeps going while this is open.'));
    const tabs = el('div', 'st-tabs');
    for (const t of ['Graphics', 'Sound & voice', 'Controls']) {
      const b = el('button', t === this.tab ? 'on' : '', t);
      b.onclick = () => { this.tab = t; this.wait = null; this.draw(true); this.body.scrollTop = 0; };
      tabs.append(b);
    }
    this.body = el('div', 'st-body');
    ({ Graphics: () => this.graphics(), 'Sound & voice': () => this.sound(), Controls: () => this.controls() })[this.tab]();
    const foot = el('div', 'st-foot');
    const back = el('button', 'primary', this.h.canLeave() ? 'Back to the game' : 'Done');
    back.onclick = () => this.hide();
    foot.append(back);
    if (this.h.canLeave()) {
      const l = el('button', 'ghost', this.sure ? 'Click again to leave this game' : 'Leave game');
      l.onclick = () => { if (!this.sure) { this.sure = true; this.draw(true); } else { this.hide(); this.h.leave(); } };
      foot.append(l);
    }
    box.append(tabs, this.body, foot);
    this.root.append(box);
    this.body.scrollTop = scroll;
    if (i >= 0) this.items()[Math.min(i, this.items().length - 1)]?.focus();
  }

  row(label, note, ...controls) {
    const r = el('div', 'st-row'), l = el('div', 'st-l', label);
    if (note) l.append(el('span', '', note));
    r.append(l, ...controls);
    this.body.append(r);
    return r;
  }
  choice(label, note, key, options) {
    const g = el('div', 'st-opts');
    for (const [v, text] of options) {
      const b = el('button', S[key] === v ? 'on' : '', text);
      b.onclick = () => {
        S[key] = v;
        if (key === 'preset') Object.assign(S, PRESETS[v]); else if (key in PRESETS.low) S.preset = 'custom';
        this.changed(); this.draw(true);
      };
      g.append(b);
    }
    this.row(label, note, g);
  }
  slider(label, note, key, min, max) {
    const i = el('input'), v = el('b', 'st-v', S[key] + '%');
    i.type = 'range'; i.min = min; i.max = max; i.step = 5; i.value = S[key];
    i.setAttribute('aria-label', label);
    i.oninput = () => { S[key] = Number(i.value); v.textContent = S[key] + '%'; this.changed(); };
    this.row(label, note, i, v);
  }

  graphics() {
    this.choice('Quality', S.preset === 'custom' ? 'Custom: you changed something below' : 'Turn this down first if the game feels slow', 'preset', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]);
    this.slider('Brightness', '', 'bright', 60, 160);
    const full = innerHeight * native();
    const sizes = [[S.res >= full - 8 ? S.res : 1, `Full · ${sizeText(native())}`]];
    if (S.res < 1) sizes.push([S.res, `${S.preset === 'custom' ? '' : 'Preset · '}${sizeText(resScale())}`]);
    for (const l of LINES) if (l < full - 8) sizes.push([l, sizeText(Math.min(native(), l / innerHeight))]);
    this.choice('Resolution', 'Lower is faster but blurrier', 'res', sizes);
    this.choice('3D look', 'Walls and objects', 'detail', [['flat', 'Flat'], ['simple', 'Simple'], ['full', 'Full']]);
    this.choice('Light quality', 'Flashlights and darkness', 'light', [[0.34, 'Low'], [0.5, 'Medium'], [1, 'High']]);
    this.choice('Shadows', 'Changes on the next level', 'shadows', [[false, 'Off'], [true, 'On']]);
    this.choice('Blood and sparks', '', 'fx', [['low', 'Less'], ['high', 'All']]);
    this.choice('Speed limit', 'Frames per second', 'fps', [[30, '30'], [60, '60'], [0, 'No limit']]);
    this.choice('Screen shake', '', 'shake', [[false, 'Off'], [true, 'On']]);
    this.choice('Show FPS', '', 'showFps', [[false, 'Off'], [true, 'On']]);
  }

  sound() {
    this.slider('Game sounds', '', 'sfx', 0, 100);
    this.slider('Music', '', 'music', 0, 100);
    this.slider('Voices', 'How loud your teammates are', 'voice', 0, 150);
    const v = this.h.voice;
    const mic = el('button', v.on ? 'on' : '', v.on ? 'On' : 'Off');
    mic.onclick = async () => { await this.h.micToggle(); if (this.open) this.draw(true); };
    this.row('Microphone', !v.on ? 'Nobody can hear you' : v.squad ? 'Only your squad can hear you' : 'Everyone can hear you', mic);
    this.choice('Talk', S.ptt ? `Hold ${keyName(S.keys.voice)} to talk to everyone, ${keyName(S.keys.voiceSq)} for your squad only` : 'Sends your voice whenever you speak', 'ptt', [[false, 'Just talk'], [true, 'Hold a key']]);
    const others = this.h.players().filter((p) => !p.me && !p.bot);
    for (const p of others) {
      const b = el('button', v.isMuted(p.id) ? 'on' : '', v.isMuted(p.id) ? 'Muted' : 'Mute');
      b.onclick = () => { v.toggleMute(p.id); this.draw(true); };
      this.row(p.name, 'Only changes what you hear', b).querySelector('.st-l').style.color = p.color;
    }
  }

  controls() {
    const head = this.row('', '', el('b', 'st-k', 'Keyboard & mouse'), el('b', 'st-k', 'Controller'));
    head.classList.add('st-head');
    for (const [id, label] of ACTIONS) {
      const mk = (kind, text) => {
        const waiting = this.wait && this.wait.id === id && this.wait.kind === kind;
        const b = el('button', 'st-k' + (waiting ? ' on' : ''), waiting ? 'Press…' : text);
        b.onclick = () => { this.wait = { id, kind, t: performance.now() }; this.draw(true); };
        return b;
      };
      this.row(label, '', mk('keys', keyName(S.keys[id])), id in S.pad ? mk('pad', padName(S.pad[id], this.h.ps())) : el('span', 'st-k', /^slot/.test(id) ? '' : 'Left stick'));
    }
    const r = el('button', '', 'Put all controls back to normal');
    r.onclick = () => { S.keys = freshKeys(); S.pad = freshPad(); this.changed(); this.draw(true); };
    this.row('', 'Esc and Menu / Options always open this menu', r);
  }

  // A key, mouse button or controller button was pressed while choosing a new one.
  bind(kind, code) {
    const w = this.wait;
    if (!w || w.kind !== kind || performance.now() - w.t < 150) return false;
    this.wait = null;
    if (code !== 'Escape' && !(kind === 'pad' && code === 9)) {
      const set = S[kind], other = Object.keys(set).find((a) => set[a] === code);
      if (other) set[other] = set[w.id];          // already used: the two actions trade places
      set[w.id] = code;
      this.changed();
    }
    this.draw(true);
    return true;
  }

  // ---- with a controller ----
  items() { return [...this.root.querySelectorAll('button, input')]; }
  move(d) {
    const l = this.items(), i = l.indexOf(document.activeElement);
    const e = l[i < 0 ? 0 : (i + d + l.length) % l.length];
    e.focus(); e.scrollIntoView({ block: 'nearest' });
  }
  side(d) {
    const e = document.activeElement;
    if (e && e.type === 'range') { e.value = Number(e.value) + d * 5; e.oninput(); } else this.move(d);
  }
  press() { const e = document.activeElement; if (this.items().includes(e)) e.click(); else this.move(1); }
}
