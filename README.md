# Swarmlock

Top-down zombie survival for 1–6 players, with two modes the host picks in the lobby:

- **Co-op:** everyone finds their own passcode key, enters it at the gate and escapes together, level after level.
- **Last One Out:** there's 1 key for everyone. Whoever finds it can open the gate, and the first player through wins. The gate then stays open for 10 seconds so others can escape for 2nd, 3rd and so on. Players can't shoot each other. A knocked-down player drops the key, and anyone can revive them, rivals included. The race ends when the gate closes or when nobody left behind is still standing.

Each player has their own passcode key somewhere on the map. Find it, read the 4-digit code, and type it into the gate keypad. When every code is in, the gate opens. Get the whole team through to escape to the next area.

Swarms come on a countdown. Clear a swarm and a cooldown starts before the next one. The longer you stay in one area, the bigger the swarms get and the shorter the cooldowns.

## Run it
```
npm install
npm start
```
Open http://localhost:3000, click **Host a game**, and share the 5-letter code.
Friends on the same Wi-Fi open the "Same Wi-Fi" address the server prints and enter the code.

## Controls
- **WASD**: move
- **Mouse**: aim
- **Click**: shoot
- **Q**: swap between pistol and special weapon
- **E**: revive a downed teammate (hold), open a loot crate (hold), use the gate keypad
- **M**: music on/off

**Controller (PS5, Xbox, or any standard gamepad):**
- **Left stick**: move. A partial tilt walks slower.
- **Right stick**: aim. With the right stick idle, you aim where you walk.
- **RT/R2** (or RB/R1): shoot
- **A/✕**: revive, open crates, use the keypad. In menus it hosts and starts the game.
- **Joining with a controller:** on the main menu press **Y/△** to open the code picker. D-pad left/right picks a letter, up/down (or the left stick) changes it, A/✕ goes to the next letter, Menu/Options joins, B/○ goes back. In a lobby, B/○ leaves, the host switches the game mode with D-pad left/right, LB/RB or the left stick, and X/□ turns bots on or off.
- **Y/△** (or X/□): swap weapon
- **View/Create**: music on/off
- **Gate keypad:** D-pad to pick a digit, A/✕ to press it, B/○ to delete or close, Menu/Options to submit
- **Rumble:** when you're hit, explosions, the gate opening

## Systems
- **Lobby:** the host shares a 5-letter code and starts the match. 6 players max, and nobody can join once the match has started.
- **Perk picks (co-op):** after each escape, every survivor picks 1 of 3 random perks (click, 1/2/3, or D-pad + A/✕ on a controller). You have 20 seconds, then you get a random one. The next level starts as soon as everyone has picked, and bots pick instantly. Perks stack and last the whole run:
  - Fleet Foot (+10% speed), Hair Trigger (+10% fire rate), Hollow Points (+12% damage), Thick Skin (−10% damage taken) and Bloodthirst (+2 health per kill) stack up to ×3.
  - Suppressor (shots 30% quieter), Long Life (battery lasts 35% longer), Field Medic (revive 40% faster), Grit (bleed out 50% slower), Scavenger (crates open 50% faster, bigger pickup reach) and Second Wind (get up by yourself 4 s after going down, once per level per stack) stack up to ×2.
  - Your perks are listed bottom right.
- **Bots:** the host can turn on **BOTS** in the lobby to fill empty slots, up to a team of 4. Bots play by the same rules as people:
  - They explore to find their key (they don't know where it is), open crates, grab pickups and enter their code at the gate.
  - They only shoot zombies they can see, fight bosses from range, and revive anyone who goes down, rivals included.
  - In race mode they compete for the key too.
  - Bots count toward the swarm size, just like players. If every human leaves, the room closes.
- **Pings:** press **G** or middle-click (D-pad ▲ on a controller) to mark a spot for the team. The ping snaps to what you point at: a key, crate, item, zombie, boss, downed teammate or the gate. Only things you've actually seen can be pinged, so pings can't reveal hidden keys. A downed player's ping calls for help. Pings show a label and distance, an arrow at the screen edge when off screen, and a dot on the minimap.
- **Keys:** one per player, color-coded, and only the owner can pick theirs up. If the owner is dead or has left, anyone can grab it.
- **Passcodes:** each code is shown only to the player carrying that key.
- **Points:** walker 10, runner 15, brute 50, boss 500. Each level is worth +25% more. Kill streaks (each kill within 2.5 s of your last) add +10% per kill, up to x2. When a boss dies, everyone else still in the fight gets half its points as a team bonus. Flame kills count for whoever lit the zombie. Your score shows in the top right and the team list, and the game-over screen ranks everyone by points with a team total.
- **Darkness:** the world is nearly pitch black. You only see what your flashlight beam hits, plus a faint glow right around you. Gunfire, flames and burning zombies light things up for a moment, and boss attack warnings always show through the dark.
- **Wide beam (pickup, and sometimes from crates):** your flashlight gets much wider and reaches farther for 20 s. In the last 3 s it flickers between wide and normal, then settles back to normal. A timer shows above your health.
- **Settings:** levels rotate through 4 settings, each with its own floor, gate wall and obstacles:
  - **The Streets:** buildings, cars and crates.
  - **The Hospital:** wards, gurneys and cabinets.
  - **The Subway:** two train lines with gaps to cross, pillars, benches and turnstiles.
  - **The Forest:** dense trees, boulders and fallen logs.
- **Noise:** shots carry (pistol 520 px up to shotgun 760 px, flamethrower 380 px). Idle zombies in range walk over to investigate, shown with a "?" over them. Near the source they charge. Opening crates and boss explosions make noise too.
- **Flashlight and stealth:** idle zombies spot you from 300 px with your light on, but only 150 px with it off (F / LB).
- **Battery:** drains while the light is on (about 3 minutes from full). Below 20% the beam dims and sputters, and at 0 it dies. Battery pickups give +50%, crates can give a full charge, and each new level starts you at 40% or more.
- **Minimap (top right):** starts black and draws in the places you've walked. Items you spot (crates, med kits, ammo, armor, weapons, keys) get marked on it and listed under it until someone takes them. Teammates show as colored dots.
- **Keys are hidden:** there's no arrow or glow pointing to them, so you have to search the map. Arrows only point to the keypad once you're carrying your key, to the boss if it ate your key, and to the exit once the gate is open.
- **Map loot (rare, ~4% of crates, once per level):** shows the whole level on your minimap with every item and every key.
- **Loot crates:** hold E to open. Each crate gives the opener a Damage, Fire rate or Magazine upgrade (up to level 5), an armor tier (50/100/150), armor plates or a weapon. Crate-only weapons: the flamethrower (a long ~315 px stream that passes through crowds, splashes off walls, scorches the ground and sets zombies on fire), dual pistols and dual SMGs.
- **Boss attacks:** the Gorger spits bile that leaves acid pools and slams the ground. The Belcher breathes toxic gas and bursts out runners. The Butcher charges (and is stunned if it hits a wall), throws a chain hook that drags you in, and swings a cleaver. The Rot King fires rings of bone shards, raises the dead and teleports. Every attack has a wind-up warning (red lane, cone, ring or swirl and a "!"). Below 40% health a boss enrages: it moves faster and attacks more often.
- **Boss:** one per level (The Gorger, Bloated Belcher, The Butcher, Rot King, then tougher repeats). It hunts down passcode keys on the ground and swallows them, bites keys out of players' hands, and ground-slams anyone close. Kill it and it bursts, dropping every key it ate plus loot.
- **Progress:** upgrades stay with each player for the whole run.
- **Armor:** soaks up 60% of each hit until it runs out.
- **Getting downed:** a teammate has 30 seconds to revive you. If nobody does, you're dead until the team escapes the level.
- **Game over:** when everyone is down.
- **Music:** an original soundtrack generated live (`public/music.js`). It's slow and sparse while things are calm, and speeds up with more layers for each swarm, the gate opening and later levels.
- **Zombies:** walkers, runners (fast) and brutes (tanky). They route around buildings using a flow field.

## Layout
- `server/index.js`: HTTP and WebSocket server, lobby codes
- `server/game.js`: the server-side game simulation, which is the source of truth for every player (waves, keys, loot, zombies)
- `public/`: the browser client (canvas rendering, HUD, sound)

## Before releasing on Steam
- Wrap the game as a desktop app (Electron + steamworks.js), and swap the code lobbies for Steam lobbies so friends can join over the internet without port forwarding.
- Add client-side prediction so your own movement feels instant on high-ping connections.
- Replace the placeholder art and sound effects.
- Pick a final name.
