# Aurora Sheet — Midnight Curling

[![make.fun bounty](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/14715191199/aurora-sheet-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/14715191199/aurora-sheet-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125)

Entered in the make.fun bounty [Make the best curling game](https://make.fun/bounty/best-curling-game-20261228-2125).

An original top-down curling game that runs offline in a desktop browser
from static files. You play the red stones against a CPU opponent in gold
over a full 6-end match: aim, curl, power, sweeping, takeouts, guards,
hammer, and proper end scoring — all on one aurora-lit sheet.

![Aiming at the house](screenshots/01-aiming-at-the-house.jpg)
![Sweeping a stone](screenshots/02-sweeping-the-stone.jpg)
![Takeout in the house](screenshots/03-takeout-in-the-house.jpg)
![End scoring](screenshots/04-end-scoring.jpg)

## How to play

Open `game/index.html` in a desktop browser (double-click works — no server
or network needed), or run the bundle step first:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # Node 22.18+
# then open out/game/index.html
```

Controls:

| Action | Input |
| --- | --- |
| Aim | Move the mouse (dotted line previews the curling path) |
| Curl / spin | `A` / `D` or `←` / `→` (watch the CURL meter) |
| Throw | Hold mouse button (or `Space`) to charge POWER, release to deliver |
| Sweep | While a stone slides: wiggle the mouse fast with the button held, or hold `S` |
| Fine aim | `↑` / `↓` |
| Sound on/off | `M` or the SOUND button |
| Restart match | `R` or the RESTART button |

The white tick on the power meter is **draw weight** — release there and an
unimpeded stone stops near the button. Push past it toward TAKEOUT to clear
opponent stones. Sweeping warms the ice: the stone travels further and
curls less, so sweep to carry a light stone or straighten its line.

## Rules implemented

- 6 ends, 4 stones per team per end, alternating deliveries.
- The team without the **hammer** throws first; hammer throws last.
  The scoring team gives up the hammer next end; a blank end keeps it.
- End scoring: only the team with the stone closest to the button scores,
  one point per stone closer than the opponent's best.
- Physics: ice friction, spin-driven curl that grows as the stone slows,
  elastic stone collisions with momentum transfer, side/back-line removal,
  and the hog-line rule (a delivered stone that stops short of the far hog
  line without touching anything is removed).
- CPU opponent reads the house: draws to the button, sets guards, and
  attempts takeouts on your counting stones, with human-like error.

Simplifications versus real curling (deliberate, for pace):

- 4 stones per team per end instead of 8; 6 ends instead of 10.
- No free-guard-zone protection — guards can be removed at any time.
- No burned-stone or sweeping-behind-the-tee rules; you may sweep any
  sliding stone, including the CPU's (at your own risk).
- Sheet proportions are compressed to fit one screen.

## Project layout

```
main.ts                  Node entry: hands game/ + screenshots/ in, writes dossier.json
vendor/makefun-game.ts   make.fun dossier library (kit copy, unchanged)
game/index.html          Page shell (loads the two scripts below)
game/style.css           Page framing
game/curling-core.js     Pure logic: physics, scoring, hammer, CPU shot choice
game/game.js             Rendering, input, match flow, synthesised sound
test/core.test.mjs       Node test suite for the core logic
screenshots/             Real renders of the game (staged demo scenes)
```

`curling-core.js` has no DOM dependencies, so the same code the browser
plays with is unit-tested in Node:

```sh
node --test test/core.test.mjs
```

Sound is synthesised with WebAudio (stone clacks, sliding ice, scoring
chimes) — no audio files, no network requests anywhere. Demo scenes used
for the screenshots can be opened with `game/index.html?demo=aim|sweep|house|score`.

## License

MIT — see [LICENSE](LICENSE). Game design, art, names and code are original.
