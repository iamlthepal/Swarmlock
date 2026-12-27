// Starts the game server on a Mac and closes it when the game goes away, even after a crash:
// the game holds the other end of this program's input, and macOS closes it when the game ends.
process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume();
await import('./server/index.js');
