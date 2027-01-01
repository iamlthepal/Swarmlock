# Swarmlock

Co-op zombie survival in the dark. **Three squads. Three keys. Nobody leaves until everybody leaves.**

Play it in a browser (top-down) or in the 3D version for Windows and Mac (first person or overhead). Both connect to the same server, so browser and 3D players can share a lobby.

There are two modes, and the host picks one in the lobby:

- **Co-op (1 to 9 players):** up to three squads of 3. Each squad finds its own key and enters its code at the gate, then everyone still alive escapes together, level after level.
- **Last One Out (up to 10 players):** there's 1 key for everyone. Whoever finds it can open the gate, and the first player through wins. The gate then stays open for 10 seconds so others can escape for 2nd, 3rd and so on. Players can't shoot each other. A knocked-down player drops the key, and anyone can revive them, rivals included. The race ends when the gate closes or when nobody left behind is still standing.

## Download the 3D version (Windows)
1. Download [Swarmlock3D-Setup.exe](https://github.com/iamlthepal/Swarmlock/releases/latest/download/Swarmlock3D-Setup.exe) (about 300 MB). You don't need a GitHub account.
2. Run it, click **Install**, then **Play**. It isn't signed, so Windows may warn you: click **More info**, then **Run anyway**.
3. Pick how to play:
   - **Play on my PC:** starts a game server on your own PC, for you alone or with bots. Nothing else to set up, and it closes with the game. Only you can reach it.
   - **Join a friend:** enter the 5-letter code from the host. The host's server has to be running.
   - **Host for friends:** opens a lobby on the shared server and gives you a code to send.

To update, download the setup file again and run it. Close the game first.

## Download the 3D version (Mac, test version)
It's made for Apple and Intel Macs with macOS 12 or later. It has been tested on a Mac with an Apple chip, where it starts and plays, but not yet on an Intel Mac or through a full run.

1. Download [Swarmlock3D-Mac.zip](https://github.com/iamlthepal/Swarmlock/releases/latest/download/Swarmlock3D-Mac.zip) (about 370 MB), open it, and move **Swarmlock 3D** to Applications.
2. Open the app. macOS will block it the first time, because it isn't approved by Apple. Go to **System Settings > Privacy & Security**, scroll down and click **Open Anyway**.
3. Pick how to play, as on Windows. **Play on my PC** is called **Play on my Mac**.

Mac players can't hear browser players in voice chat yet.

## What's new in v0.5.0
- **Jump (3D version):** climb onto cars, boxes and low furniture with **Space**, or **A/✕** on a controller when there's nothing nearby to use. You can shoot over things from up there, but zombies can still grab you.
- **Three classes:** pick Medic, Heavy or Scout in the lobby. See [Systems](#systems).
- **New zombie sounds:** they moan, growl when they spot you, snarl up close and roar if they're a boss.

Players on v0.4.1 can still join, but they can't jump or pick a class. v0.5.0 hasn't been tested on Windows yet.

## What was new in v0.4.1
- **The online server moved,** and this version connects to the new one. Everyone who plays online needs it. To join a friend, leave **Server...** empty and type their code.
- **Clearer connection errors,** and the main menu shows your version.

## What was new in v0.4.0
- **Controller support in the 3D version,** for Xbox and PlayStation controllers. See [Controls](#controls).
- **New shoulder cannon keys:** 7, 8 and 9, because Macs keep F1–F3 for themselves.

## What was new in v0.3.0
- **Play on my PC:** the 3D version now comes with its own server, so you can play alone or with bots when nobody is hosting.
- **Voice chat in the 3D version,** with squad and public channels. 3D and browser players can hear each other.

## What was new in v0.2.0
- **Squad co-op:** pick red, blue or green in the lobby, with one key per squad playing.
- **Three key challenges, shuffled every level:** one key is inside the boss, one is locked in a vault until the power is back on, and one is carried by the swarm.
- **Growing horde:** every key entered brings more zombies and makes later swarms bigger.
- **Carry downed teammates** to the gate. Their countdown runs at half speed while you do.
- **Body-part hits (3D version):** headshots do about double damage, arm damage weakens a zombie's attacks, and leg damage makes it crawl.
- **Reloads:** every gun except the crossbow has a magazine.
- **Squad and public voice channels** in the browser version.
- **3D version:** new flashlight lighting, zombie ragdolls, a zooming corner map, squad gloves and new boss models.

## How a level works
In co-op, each squad playing has one passcode key hidden on the map. Find it, read the 4-digit code, and type it into the gate keypad. When every squad's code is in, the gate opens. Get everyone still alive through it to reach the next area.

Swarms come on a countdown. Clear a swarm and a cooldown starts before the next one. The longer you stay in one area, the bigger the swarms get and the shorter the cooldowns.

## Run it
```
npm install
npm start
```
Open http://localhost:3000, click **Host a game**, and share the 5-letter code.
Friends on the same Wi-Fi open the "Same Wi-Fi" address the server prints and enter the code.

If the game has a public https address (for example through Tailscale Funnel), start it with `PUBLIC_URL` set to that address, and invite links will use it. Browsers only allow microphones on https or localhost, so friends need the https link for voice chat.

## Controls
- **WASD**: move
- **Mouse**: aim
- **Click**: shoot
- **1–5**: pick a weapon (1 is the pistol). **Mouse wheel** or **Q**: next weapon. **R**: reload
- **G**: throw a shield dome, grenade or Molotov. **T**: switch between them
- **Shift**: sprint
- **Space**: jump in the 3D version. In the browser it shoots, and there's no jumping
- **F**: flashlight on/off
- **C** or middle-click: ping
- **X**: use a skill point. **B**: shoulder cannon skill tree. In the 3D version, **7** upgrades the pea shooter, **8** the railgun and **9** support (**F1–F3** also work)
- **Voice:** in the browser, **V** talks to everyone. In the 3D version it's **B**, and **V** switches between first person and overhead. **H** talks to your squad only in both
- **Right click**: fire the railgun, once you've unlocked it
- **Esc**: menu (graphics, brightness, sound, voice, key binding)
- **E**: revive a downed teammate (hold), open a loot crate (hold), repair the fuse box (hold), break out of a hook (mash), use the gate keypad
- **Z**: pick up or put down a downed teammate
- **M**: music on/off in the browser. In the 3D version, **M** opens the big map and **N** zooms the corner map

**Controller in the browser version (PS5, Xbox, or any standard gamepad):**
- **Left stick**: move. A partial tilt walks slower.
- **Right stick**: aim. With the right stick idle, you aim where you walk.
- **RT/R2**: shoot. **RB/R1**: railgun. **LT/L2**: throw. **D-pad ◀**: switch throwable
- **L3**: sprint. **R3**: microphone. **X/□**: use a skill point. **B/○**: shoulder cannon. **D-pad ▲**: ping. **Menu/Options**: menu
- Every key and button can be changed in the menu.
- **A/✕**: revive, open crates, use the keypad. In menus it hosts and starts the game.
- **Joining with a controller:** on the main menu press **Y/△** to open the code picker. D-pad left/right picks a letter, up/down (or the left stick) changes it, A/✕ goes to the next letter, Menu/Options joins, B/○ goes back. In a lobby, B/○ leaves, the host switches the game mode with D-pad left/right, LB/RB or the left stick, and X/□ turns bots on or off.
- **Y/△**: next weapon
- **View/Create**: music on/off
- **Gate keypad:** D-pad to pick a digit, A/✕ to press it, B/○ to delete or close, Menu/Options to submit
- **Rumble:** when you're hit, explosions, the gate opening

**Controller in the 3D version (Xbox or PlayStation):**

It has been tested with an Xbox controller on Windows. PlayStation controllers and the jump button haven't been tried yet.

| Xbox | PlayStation | Does |
|---|---|---|
| Left stick | Left stick | Move. A partial tilt walks slower |
| Right stick | Right stick | Aim |
| RT | R2 | Shoot |
| LT | L2 | Throw |
| RB | R1 | Fire the railgun, once you've unlocked it |
| LB | L1 | Flashlight on/off |
| A | ✕ | Revive, open crates, use the keypad. Jump when there's nothing nearby to use |
| B | ○ | Open the shoulder cannon menu: D-pad up/down to choose, A/✕ to buy |
| X | □ | Reload, or use a skill point |
| Y | △ | Next weapon |
| D-pad ▲ | D-pad ▲ | Ping |
| D-pad ▼ | D-pad ▼ | Pick up or put down a downed teammate |
| D-pad ◀ | D-pad ◀ | Switch throwable |
| D-pad ▶ | D-pad ▶ | Switch between first person and overhead |
| L3 | L3 | Sprint |
| R3 | R3 | Microphone on/off |
| View | Create | Big map |
| Menu | Options | Menu, or start the game from the lobby |

- **Menus, loot and the gate keypad:** the D-pad moves, A/✕ selects and B/○ goes back.
- **Joining a friend:** press Y/△ on the main menu and pick the code letter by letter.
- **Aiming speed:** change **Stick speed** in the menu.
- Controllers don't rumble on a Mac.

## Systems
- **Lobby:** the host shares a 5-letter code and starts the match. Co-op holds 9 players and Last One Out holds 10. Nobody can join once the match has started.
- **Squads (co-op):** pick red, blue or green in the lobby, 3 players each. Anyone who doesn't pick goes to the emptiest squad. There's one key per squad playing, so 3 friends in one squad look for 1 key.
- **Classes:** everyone has one, in both modes. Squads can double up, and anyone who doesn't pick gets the class their squad has least of.
  - **Medic:** revives twice as fast. They and teammates within 5 m slowly heal once they've gone 4 seconds without being hurt. In Last One Out, medics heal only themselves.
  - **Heavy:** takes 25% less damage and starts with 50 armor, but walks 8% slower.
  - **Scout:** moves 12% faster, sprints 50% longer and more quietly, and opens crates 50% faster.
- **Perk picks (co-op):** after each escape, every survivor picks 1 of 3 random perks (click, 1/2/3, or D-pad + A/✕ on a controller). You have 20 seconds, then you get a random one. The next level starts as soon as everyone has picked, and bots pick instantly. Perks stack and last the whole run:
  - Fleet Foot (+10% speed), Hair Trigger (+10% fire rate), Hollow Points (+12% damage), Thick Skin (−10% damage taken) and Bloodthirst (+2 health per kill) stack up to ×3.
  - Suppressor (shots 30% quieter), Long Life (battery lasts 35% longer), Field Medic (revive 40% faster), Grit (bleed out 50% slower), Scavenger (crates open 50% faster, bigger pickup reach) and Second Wind (get up by yourself 4 s after going down, once per level per stack) stack up to ×2.
  - Riskier ones: Bloodrush (more XP in a crowd), On a Roll (a streak without being hit gives double damage), Last Stand (your gun keeps working for a few seconds when you go down) and Light Bearer (teammates near your light do more damage).
  - Your perks are listed bottom right.
- **Bots:** the host can turn on **BOTS** in the lobby to fill empty spots. In co-op they fill every squad that has a real player in it up to 3. In Last One Out they fill the game up to 4 players. Bots play by the same rules as people:
  - They go off on their own instead of following you. Ping a key card and its bot (or the nearest one) goes to get it.
  - They explore to find their key (they don't know where it is), open crates, grab pickups and enter their code at the gate.
  - They only shoot zombies they can see, fight bosses from range, and revive anyone who goes down, rivals included.
  - In race mode they compete for the key too.
  - Bots count toward the swarm size, just like players. If every human leaves, the room closes.
- **Pings:** press **C** or middle-click (D-pad ▲ on a controller) to mark a spot for the team. The ping snaps to what you point at: a key, crate, item, zombie, boss, downed teammate or the gate. Only things you've actually seen can be pinged, so pings can't reveal hidden keys. A downed player's ping calls for help. Pings show a label and distance, an arrow at the screen edge when off screen, and a dot on the minimap.
- **Voice chat:** built in and off until you turn your mic on. Talk to everyone or only to your squad. Names light up when someone talks, clicking a name mutes them for you, and push-to-talk is in the menu.
- **Keys (co-op):** one per squad, in the squad's color. Anyone in that squad can carry it. If the whole squad is dead, any other squad can take it.
- **Growing horde (co-op):** each key entered sends extra zombies right away and makes every swarm 25% bigger.
- **Passcodes:** each code is shown only to the player carrying that key.
- **Points:** walker 10, runner 15, brute 50, boss 500. Each level is worth +25% more. Kill streaks (each kill within 2.5 s of your last) add +10% per kill, up to x2. When a boss dies, everyone else still in the fight gets half its points as a team bonus. Flame kills count for whoever lit the zombie. Your score shows in the top right and the team list, and the game-over screen ranks everyone by points with a team total.
- **Darkness:** the world is nearly pitch black. You only see what your flashlight beam hits, plus a faint glow right around you. Gunfire, flames and burning zombies light things up for a moment, and boss attack warnings always show through the dark.
- **Wide beam (pickup, and sometimes from crates):** your flashlight gets much wider and reaches farther for 20 s. In the last 3 s it flickers between wide and normal, then settles back to normal. A timer shows above your health.
- **Settings:** levels rotate through 5 settings, and the host picks the first one in the lobby:
  - **The Dead City:** a giant map with streets, a hospital, police station, school, supermarket, park and parking lot, plus a basement under it all. Blue stairs link the two floors. Players start far apart.
  - **The Streets:** buildings, cars and crates.
  - **The Hospital:** wards, gurneys and cabinets.
  - **The Subway:** two train lines with gaps to cross, pillars, benches and turnstiles.
  - **The Forest:** dense trees, boulders and fallen logs.
- **Noise:** shots carry (pistol 520 px up to shotgun 760 px, flamethrower 380 px). Idle zombies in range walk over to investigate, shown with a "?" over them. Near the source they charge. Opening crates and boss explosions make noise too.
- **Flashlight and stealth:** idle zombies spot you from 300 px with your light on, but only 150 px with it off (F / LB).
- **Battery:** drains while the light is on (about 5 minutes from full, and not at all while the map lights are on). Below 20% the beam dims and sputters, and at 0 it dies. Battery pickups give +50%, crates can give a full charge, and each new level starts you at 60% or more.
- **Fuse box:** hidden on a wall, spitting sparks. It needs a fuse, and with two or more people also a car battery. Fit the parts, hold E to repair it, and the whole map lights up for 90 s. After that a new one breaks down somewhere else.
- **Minimap (top right):** starts black and draws in the places you've walked. Items you spot (crates, med kits, ammo, armor, weapons, keys) get marked on it and listed under it until someone takes them. Teammates show as colored dots.
- **Keys are hidden:** in co-op, one squad's key is inside the boss, one is locked in the vault until the fuse box is repaired, and one is carried by the swarm. They're shuffled every level. In Last One Out the key can also be out in the open or in a crate. Once you're carrying it, arrows point to the keypad, then to the exit once the gate is open.
- **Map loot (about 1 in 5 crates, until you find one that level):** shows the whole level on your minimap with every item and every key.
- **Loot crates:** hold E to open, then take 1 of 4: two guns, an upgrade with full ammo for your guns, or gear (armor, throwables, flashlight parts, battery, map). You have 20 seconds and the game keeps going. Better guns show up on later levels. Crate-only weapons: the flamethrower, dual pistols, dual SMGs, grenade launcher, tesla gun and minigun.
- **Carrying weapons:** the pistol plus up to 4 guns. An empty gun is dropped. With full hands, press E on a gun to swap.
- **Flashlight parts:** long-range light, wide lens, rear light and a chest light bar, for the whole run.
- **XP and skill points:** kills give XP, up to ×3 with a crowd around you. Each level gives a skill point. Use it for a perk, or hold it for +50% XP each, but going down loses the ones you haven't used.
- **Shoulder cannon:** everyone wears one and it aims and fires by itself. It starts as a weak pea shooter. Each XP level gives a cannon point for its own skill tree: a better pea shooter, a railgun you fire yourself (it recharges in 15 seconds), or support skills.
- **Overshield:** a rare drop that soaks up every hit until it's gone or 40 seconds pass.
- **Throwables:** the shield dome keeps the dead out and bounces boss shots back. Grenades and Molotovs never hurt survivors.
- **Green lights:** step into one and the dead can't find you for 30 seconds, except one or two. Then it goes out in a blast that burns the swarm around it. It's back after 90 seconds.
- **Weapons on the ground:** SMG, shotgun, rifle, magnum, LMG and the crossbow, which is nearly silent.
- **Boss attacks:** the Gorger spits bile that leaves acid pools and slams the ground. The Belcher breathes toxic gas and bursts out runners. The Butcher charges (and is stunned if it hits a wall), throws a chain hook that drags you in, and swings a cleaver. The Rot King fires rings of bone shards, raises the dead and teleports. The Gorger also leaves a trail of spreading acid, the Belcher pops into a gas cloud when it dies, and you can break the Butcher's chain by mashing E or by having a teammate shoot it. Two green lights stand near the Rot King. Every attack has a wind-up warning (red lane, cone, ring or swirl and a "!"). Below 40% health a boss enrages: it moves faster and attacks more often.
- **Boss:** one per level (The Gorger, Bloated Belcher, The Butcher, Rot King, then tougher repeats). It hunts down passcode keys on the ground and swallows them, bites keys out of players' hands, and ground-slams anyone close. Kill it and it bursts, dropping every key it ate plus loot.
- **The Colossus:** arrives with every 5th swarm of the run. It's huge, and it sprays acid that a shield dome throws back at it. Killing it gives 900 XP to everyone and a pile of loot.
- **Progress:** upgrades stay with each player for the whole run.
- **Armor:** soaks up 60% of each hit until it runs out.
- **Getting downed:** you can still aim and shoot your pistol, and the dead pay you half as much attention, but a crowd biting you makes you bleed out faster. A teammate has 30 seconds to revive you (60 in the Dead City). If nobody does, you're dead until the next level. You come back with your XP, points and loot.
- **Carrying (co-op):** press Z to carry a downed teammate. You walk at 65% speed, can't sprint and can only use the pistol. Their countdown runs at half speed.
- **Game over:** when everyone is down.
- **Music:** an original soundtrack generated live (`public/music.js`). It's slow and sparse while things are calm, and speeds up with more layers for each swarm, the gate opening and later levels.
- **Zombies:** walkers, runners (fast) and brutes (tanky). They route around buildings using a flow field.

## Layout
- `server/index.js`: HTTP and WebSocket server, lobby codes
- `server/game.js`: the server-side game simulation, which is the source of truth for every player (waves, keys, loot, zombies)
- `server/city.js`: builds the Dead City
- `server/bots.js`: AI survivors
- `server/jump.js`: jumping and climbing. `server/classes.js`: the three classes
- `public/voice.js`, `mic-worklet.js`: voice chat. `sounds.js`: gun sounds. `zombies.js`: zombie voices, made by the 3D game's own code. `settings.js`: the menu
- `download` branch: the Windows installer for the 3D version
- `unity-source` branch: the Unity project for the 3D version (Unity 6000.7.1f1, needs Git LFS)
- `public/`: the browser client (canvas rendering, HUD, sound)

## Before releasing on Steam
- Wrap the game as a desktop app (Electron + steamworks.js), and swap the code lobbies for Steam lobbies so friends can join over the internet without port forwarding.
- Add client-side prediction so your own movement feels instant on high-ping connections.
- Replace the placeholder art and sound effects.
- Pick a final name.
