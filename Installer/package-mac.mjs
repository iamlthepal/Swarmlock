// Mac packaging, on Windows. Run with Node:
//   node package-mac.mjs server <app> <game folder> <node arm64> <node x64>   puts the game server inside the app
//   node package-mac.mjs zip <app> <out.zip>                                  zips it with the file permissions a Mac needs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url)); const [, , what, app, ...rest] = process.argv;
if (!app || !fs.existsSync(path.join(app, 'Contents', 'Info.plist'))) throw new Error('Not a Mac app: ' + app);
const MACHO = new Set(['cffaedfe', 'cefaedfe', 'cafebabe', 'cafebabf']);
function program(f) { const h = fs.openSync(f, 'r'), b = Buffer.alloc(4); fs.readSync(h, b, 0, 4, 0); fs.closeSync(h); return MACHO.has(b.toString('hex')); }

if (what === 'server') {
  const [game, arm, x64] = rest, out = path.join(app, 'Contents', 'Resources', 'Server');
  for (const f of ['server/index.js', 'public/index.html', 'package.json', 'node_modules/ws/package.json']) if (!fs.existsSync(path.join(game, f))) throw new Error('Missing in the game folder: ' + f);
  for (const f of [arm, x64]) if (!program(f)) throw new Error('Not a Mac program: ' + f);
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  for (const d of ['server', 'public', 'node_modules/ws']) fs.cpSync(path.join(game, d), path.join(out, d), { recursive: true });
  fs.copyFileSync(path.join(game, 'package.json'), path.join(out, 'package.json')); fs.copyFileSync(path.join(here, 'mac-start.mjs'), path.join(out, 'mac-start.mjs')); fs.copyFileSync(path.join(here, 'NODE-LICENSE.txt'), path.join(out, 'NODE-LICENSE.txt'));
  fs.copyFileSync(arm, path.join(out, 'node-arm64')); fs.copyFileSync(x64, path.join(out, 'node-x64')); console.log('server added');
} else if (what === 'zip') {
  const table = new Int32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; }); const crc = (b) => { let c = -1; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
  const root = path.dirname(app), list = []; (function walk(f) { const s = fs.lstatSync(f); if (s.isSymbolicLink()) throw new Error('Link not expected: ' + f); list.push([f, s.isDirectory()]); if (s.isDirectory()) for (const n of fs.readdirSync(f).sort()) walk(path.join(f, n)); })(app);
  const out = fs.openSync(rest[0], 'w'), index = []; let at = 0, programs = 0; const put = (b) => { fs.writeSync(out, b); at += b.length; };
  for (const [f, dir] of list) {
    const name = Buffer.from(path.relative(root, f).replaceAll('\\', '/') + (dir ? '/' : '')), raw = dir ? Buffer.alloc(0) : fs.readFileSync(f), exe = !dir && program(f); if (exe) programs++;
    const z = dir ? raw : zlib.deflateRawSync(raw, { level: 6 }), mode = dir ? 0o40755 : exe ? 0o100755 : 0o100644, h = Buffer.alloc(26);
    h.writeUInt16LE(20, 0); h.writeUInt16LE(0x800, 2); h.writeUInt16LE(dir ? 0 : 8, 4); h.writeUInt16LE(0, 6); h.writeUInt16LE(0x5c21, 8); h.writeUInt32LE(crc(raw), 10); h.writeUInt32LE(z.length, 14); h.writeUInt32LE(raw.length, 18); h.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14); tail.writeUInt32LE((mode << 16 | (dir ? 16 : 0)) >>> 0, 6); tail.writeUInt32LE(at, 10); index.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 3]), h, tail, name])); put(Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), h, name])); put(z);
    if (at > 0xf0000000) throw new Error('Too big for a plain zip');
  }
  const start = at; for (const e of index) put(e); const end = Buffer.alloc(22); end.write('PK\x05\x06', 'latin1'); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(at - start, 12); end.writeUInt32LE(start, 16); put(end); fs.closeSync(out);
  console.log(`${list.length} entries, ${programs} programs, ${(at / 1e6).toFixed(0)} MB`);
} else throw new Error('Say server or zip');
