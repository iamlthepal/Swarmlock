// Every player has one class, picked in the lobby. Squads may double up on a class.
// The 3D game also needs each class's speed: it is sent along with the lobby and the level.
export const CLASSES = [
  { id: 'medic', name: 'Medic', color: '#7ee08a', speed: 1, short: 'heals friends', desc: 'Revives twice as fast. You and teammates close to you slowly heal when out of danger',
    revive: 2, heal: 1.5 },
  { id: 'heavy', name: 'Heavy', color: '#ffb45c', speed: 0.92, short: 'tougher, slower', desc: 'Takes 25% less damage and starts with 50 armor. Walks 8% slower',
    guard: 0.25, armor: 1 },
  { id: 'scout', name: 'Scout', color: '#6cc4ff', speed: 1.12, short: 'faster', desc: 'Moves 12% faster, sprints 50% longer and more quietly, opens crates 50% faster',
    breath: 1.5, hush: 0.4, crate: 1.5 },
];
export const HEAL_RANGE = 200, HEAL_WAIT = 4;   // px (5 m); seconds since you were last hurt
const NONE = { speed: 1 };
export const cls = (p) => CLASSES[p.cls] || NONE;

// Whoever didn't pick gets the class their squad has least of.
export function giveClasses(players) {
  for (const p of players) p.cls = CLASSES[p.wish] ? p.wish : -1;
  for (const p of players) if (p.cls < 0) {
    const n = CLASSES.map((_, i) => players.filter((q) => q.sq === p.sq && q.cls === i).length);
    p.cls = n.indexOf(Math.min(...n));
  }
}
