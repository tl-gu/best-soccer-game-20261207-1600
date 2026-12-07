# Derby Days — 5v5 Soccer, 90-Second Matches, 4 Tactics, 3 Stadiums

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/tl-gu/best-soccer-game-20261207-1600/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/tl-gu/best-soccer-game-20261207-1600/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

A 2D top-down 5v5 soccer game that plays offline in a desktop browser from
static files, built for the make.fun bounty
[best-soccer-game-20261207-1600](https://make.fun/bounty/best-soccer-game-20261207-1600).

You are the Harbor Rovers (blue), at home against the Cinder Foxes (red, AI).
Ninety seconds, one match, winner takes the derby.

## How to play

Open `game/index.html` in a desktop browser — no server, no network, no
install. Everything runs from the files in `game/`.

- **Move:** WASD or arrow keys. You control the home outfielder nearest the
  ball (white ring + yellow marker) — the game switches for you as the ball
  moves.
- **Pass:** X or K — a quick pass to the teammate in front of you.
- **Shoot:** Space or J — a shot toward the goal (aimed a little wide, like a
  real striker). Or **click anywhere on the pitch** to shoot toward that spot.
- **Restart:** R from the title or full-time screen, or the Play Again button.
- **Tactics and stadium:** pick yours on the title screen before kickoff —
  Balanced 2–2, Attacking 1–3, Defensive 3–1 or Counter 2–2 deep, and Meadow
  Park (day), Floodlit Bowl (night) or Sunset Clay (dusk). The Foxes pick a
  tactic at random each match, and yours shows in the HUD.

## What is in the game

- **5v5 with goalkeepers** — four outfielders and a keeper per side, kickoff
  after every goal, goal celebration with confetti, full-time screen with the
  result and a Play Again button.
- **Dense HUD** — score, match clock, shots, shots on target, a live
  possession bar with percentages, your tactic and the stadium name.
- **A real AI opponent** — the Foxes dribble, weave, pass out of pressure,
  build up in midfield, shoot or slip a pass when they get close, and their
  keeper shuffles along the line, catches tame shots and parries the rest
  wide instead of spilling rebounds.
- **Four tactics and three stadiums**, each with its own formation, palette
  and crowd.
- **Synthesised sound** (WebAudio kick/whistle/cheer, no audio files) and a
  seeded match generator, so the AI's decisions are the same every time you
  replay the same seed.

## Files

- `game/index.html` — the page; `game/style.css` — the layout and HUD;
  `game/game.js` — the whole game (pitch, players, ball, AI, tactics,
  stadiums, sound, screens).
- `main.ts` — the make.fun entry point: copies `game/` and `screenshots/`
  into the output directory and writes `dossier.json`.
- `vendor/makefun-game.ts` — the make.fun dossier builder, copied verbatim
  from the kit.
- `screenshots/` — four real renders of the game's own code (title, live
  play, goal, full-time).

## License

MIT — see `LICENSE`.
