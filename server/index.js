// HTTP static server + WebSocket lobby server.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Room } from './game.js';

const PORT = Number(process.env.PORT) || 3000;
// The game's address on the internet, if it has one. Invite links use it, and voice chat needs its https.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.m4a': 'audio/mp4',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};

// Lower is more likely to be reachable by friends on the same Wi-Fi.
// VPNs such as Tailscale use single-address (/32) or 100.64.0.0/10 interfaces, so they go last.
function lanRank({ address, netmask }) {
  const [a, b] = address.split('.').map(Number);
  if (netmask === '255.255.255.255' || (a === 169 && b === 254) || (a === 100 && b >= 64 && b <= 127)) return 4;
  if (a === 192 && b === 168) return 0;
  if (a === 10) return 1;
  if (a === 172 && b >= 16 && b <= 31) return 2; // often WSL/Docker/Hyper-V
  return 3;
}

// Best address first: the client uses the first one for the lobby text and invite link.
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a);
  }
  return out.sort((x, y) => lanRank(x) - lanRank(y)).map((a) => a.address);
}

const server = http.createServer((req, res) => {
  // one malformed address must not take the game down for everyone
  try { serve(req, res); } catch { if (!res.headersSent) res.writeHead(400); res.end(); }
});
function serve(req, res) {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/info') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ port: PORT, lan: lanAddresses(), public: PUBLIC_URL }));
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
}

const rooms = new Map();
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I/L confusion

function makeCode() {
  let code;
  do {
    code = '';
    for (let i = 0; i < 5; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  } while (rooms.has(code));
  return code;
}

const wss = new WebSocketServer({ server, maxPayload: 4096,
  // squeeze the game updates: with 10 players that saves most of the host's upload
  perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 3, memLevel: 7 }, serverNoContextTakeover: true, clientNoContextTakeover: true, concurrencyLimit: 6 } });
wss.on('error', () => {}); // listen errors are reported by server.on('error') below

wss.on('connection', (ws) => {
  ws.on('error', () => {});   // oversized or broken frames: the connection just closes
  let room = null;
  let player = null;
  const error = (msg) => ws.readyState === 1 && ws.send(JSON.stringify({ t: 'error', msg }));

  ws.on('message', (data, isBinary) => {
    try { onMessage(data, isBinary); } catch (e) { console.error('Ignored a bad message:', e.message); }
  });
  function onMessage(data, isBinary) {
    if (isBinary) { if (room && player) room.voice(player, data); return; }   // voice chat
    let m;
    try { m = JSON.parse(data); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'create') {
      if (room) return;
      const code = makeCode();
      room = new Room(code, () => rooms.delete(code));
      rooms.set(code, room);
      player = room.addPlayer(ws, m.name);
      console.log(`Lobby ${code} created`);
      return;
    }
    if (m.t === 'join') {
      if (room) return;
      const code = String(m.code || '').toUpperCase().trim();
      const r = rooms.get(code);
      if (!r) return error('No lobby found with that code.');
      if (r.state !== 'lobby') return error('That game has already started.');
      if (r.players.size >= r.max) return error(`That lobby is full (${r.max}/${r.max}).`);
      room = r;
      player = r.addPlayer(ws, m.name);
      return;
    }
    if (m.t === 'leave') {
      if (room && player) room.removePlayer(player);
      room = null; player = null;
      return;
    }
    if (room && player) room.handle(player, m);
  }

  ws.on('close', () => {
    if (room && player) room.removePlayer(player);
  });
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use: the game server is probably already running.`);
    console.error(`Open http://localhost:${PORT}, or stop the other server first (Ctrl+C in its terminal).`);
    console.error(`To use a different port instead: PORT=3001 npm start`);
    process.exit(1);
  }
  throw err;
});

// HOST=127.0.0.1 keeps it to this computer only (the 3D game's "Play on my PC").
server.listen(PORT, process.env.HOST || undefined, () => {
  console.log(`Swarmlock server running`);
  console.log(`  This computer:   http://localhost:${PORT}`);
  if (PUBLIC_URL) console.log(`  Anywhere:        ${PUBLIC_URL}`);
  for (const ip of lanAddresses()) console.log(`  Same Wi-Fi:      http://${ip}:${PORT}`);
});
