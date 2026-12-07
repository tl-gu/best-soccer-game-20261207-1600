// Derby Days — a 5-a-side top-down soccer derby in 90 seconds.
// Original code, written for this entry. No libraries, no network: one canvas,
// plain DOM HUD, and WebAudio bleeps synthesised on the fly.
//
// How it plays: you are Harbor Rovers (blue), left to right. The player nearest
// the ball is yours (white ring). Move with WASD/arrows, pass with X/K, shoot
// with Space/J or a mouse click toward the cursor. Cinder Foxes (red) defend
// with a simple formation AI and a goalkeeper who tracks the ball. Most goals
// in 90 seconds wins the derby.

'use strict';

// ---------------------------------------------------------------- constants
const W = 960, H = 600;                 // canvas / pitch size in px
const PITCH = { x: 48, y: 40, w: 864, h: 520 };
const GOAL = { w: 26, mouth: 150 };     // goal depth and mouth height
const MATCH_LEN = 90;                    // match length, seconds
const PLAYER_R = 13, BALL_R = 7;
const FRICTION = 0.985;                  // ball slowdown per tick
const TICK = 1000 / 60;

const STADIUMS = {
  meadow:   { name: 'Meadow Park',   grassA: '#3a9e4b', grassB: '#358f44', line: '#e8f2e4', crowd: ['#e8b4b8', '#b8d4e8', '#f2e3b8', '#c8e8b8'], sky: '#101418' },
  floodlit: { name: 'Floodlit Bowl', grassA: '#2c7a55', grassB: '#276e4c', line: '#dff0e2', crowd: ['#ffd75e', '#e8e8e8', '#9fd4ff', '#ffb09f'], sky: '#0a0e14' },
  sunset:   { name: 'Sunset Clay',   grassA: '#a9803e', grassB: '#9c7438', line: '#fdf3d8', crowd: ['#f2c14e', '#e88ca0', '#a0c4e8', '#e8e8e8'], sky: '#1a1210' },
};

// Formation slots are fractions of the pitch (x: 0 = own goal, 1 = enemy goal;
// y: 0 = top, 1 = bottom). Index 0 is always the goalkeeper.
const TACTICS = {
  balanced:  { name: 'Balanced',  slots: [[0.06, 0.50], [0.32, 0.24], [0.32, 0.76], [0.58, 0.38], [0.58, 0.62]] },
  attacking: { name: 'Attacking', slots: [[0.06, 0.50], [0.30, 0.50], [0.55, 0.22], [0.55, 0.78], [0.72, 0.50]] },
  defensive: { name: 'Defensive', slots: [[0.06, 0.50], [0.24, 0.22], [0.24, 0.78], [0.42, 0.38], [0.42, 0.62]] },
  counter:   { name: 'Counter',   slots: [[0.06, 0.50], [0.26, 0.30], [0.26, 0.70], [0.48, 0.50], [0.62, 0.50]] },
};

const TEAMS = {
  home: { name: 'Harbor Rovers', color: '#2f7fe0', dark: '#1c56a8', num: [1, 4, 5, 9, 10] },
  away: { name: 'Cinder Foxes',  color: '#e04545', dark: '#a82c2c', num: [1, 2, 3, 7, 11] },
};

// ---------------------------------------------------------------- utilities
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const lerp = (a, b, t) => a + (b - a) * t;
// Deterministic RNG (mulberry32) so demo scenes and kickoffs are repeatable.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = rng(20261208);

// ---------------------------------------------------------------- state
const canvas = document.getElementById('pitch');
const ctx = canvas.getContext('2d');

const state = {
  phase: 'title',            // title | kickoff | play | goal | end
  tactic: 'balanced',
  stadium: 'meadow',
  aiTactic: 'balanced',
  score: { home: 0, away: 0 },
  timeLeft: MATCH_LEN,
  clock: 0,                  // ticks since kickoff
  shots: { home: 0, away: 0 },
  onTarget: { home: 0, away: 0 },
  possTime: { home: 0, away: 0 },
  lastTouch: 'home',
  carrier: null,             // the player currently dribbling the ball (sticky possession)
  goalTimer: 0,
  goalScorer: '',
  kickoffTeam: 'home',
  controlled: 3,             // index of the home player you drive
  feed: [],
  particles: [],
  paused: false,             // demo screenshots freeze the sim
  demo: null,
};

const ball = { x: W / 2, y: H / 2, vx: 0, vy: 0, z: 0, vz: 0 };
const players = [];          // {team, role, x, y, vx, vy, hx, hy, speed, num, stamina}

function slotPos(team, slot) {
  const t = TACTICS[team === 'home' ? state.tactic : state.aiTactic].slots[slot];
  const fx = team === 'home' ? t[0] : 1 - t[0];
  return {
    x: PITCH.x + fx * PITCH.w,
    y: PITCH.y + t[1] * PITCH.h,
  };
}

function makeTeams() {
  players.length = 0;
  for (const team of ['home', 'away']) {
    for (let i = 0; i < 5; i++) {
      const p = slotPos(team, i);
      players.push({
        team, role: i === 0 ? 'gk' : 'out',
        x: p.x, y: p.y, vx: 0, vy: 0, hx: p.x, hy: p.y,
        speed: i === 0 ? 2.6 : 3.1,
        num: TEAMS[team].num[i],
      });
    }
  }
}

function resetPositions(kickoffTeam) {
  makeTeams();
  state.carrier = null;
  ball.x = W / 2; ball.y = H / 2; ball.vx = 0; ball.vy = 0; ball.z = 0; ball.vz = 0;
  // The kickoff team's two forwards start beside the ball; the first of
  // them takes the kickoff (sticky possession from the whistle).
  const takers = players.filter((p) => p.team === kickoffTeam && p.role === 'out');
  if (takers[2]) { takers[2].x = W / 2 - 26; takers[2].y = H / 2 - 8; }
  if (takers[3]) { takers[3].x = W / 2 - 26; takers[3].y = H / 2 + 8; }
  state.carrier = takers[2] ?? null;
  state.controlled = players.findIndex((p) => p.team === 'home' && p.role === 'out' &&
    dist(p.x, p.y, ball.x, ball.y) ===
    Math.min(...players.filter((q) => q.team === 'home' && q.role === 'out')
      .map((q) => dist(q.x, q.y, ball.x, ball.y))));
  if (state.controlled < 0) state.controlled = 3;
}

// ---------------------------------------------------------------- input
const keys = {};
const mouse = { x: W / 2, y: H / 2, down: false };
addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
  if (e.repeat) return;
  keys[e.key.toLowerCase()] = true;
  initAudio();
  if (e.key === ' ' || e.key.toLowerCase() === 'j') shootTowardGoal();
  if (e.key.toLowerCase() === 'x' || e.key.toLowerCase() === 'k') passBall();
  if (e.key.toLowerCase() === 'r' && (state.phase === 'end' || state.phase === 'title')) startMatch();
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * (W / r.width);
  mouse.y = (e.clientY - r.top) * (H / r.height);
});
canvas.addEventListener('click', () => {
  initAudio();
  if (state.phase === 'play') shootToward(mouse.x, mouse.y, 13);
});
document.getElementById('kickoffBtn').addEventListener('click', () => {
  state.tactic = document.getElementById('tacticSel').value;
  state.stadium = document.getElementById('stadiumSel').value;
  startMatch();
});
document.getElementById('againBtn').addEventListener('click', () => startMatch());

// ---------------------------------------------------------------- audio (synthesised, no assets)
let audioCtx = null;
function initAudio() {
  if (audioCtx) { if (audioCtx.state === 'suspended') audioCtx.resume(); return; }
  try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
}
function beep(freq, dur, type, gain) {
  if (!audioCtx) return;
  const o = audioCtx.createOscillator(), g = audioCtx.createGain();
  o.type = type || 'sine'; o.frequency.value = freq;
  g.gain.setValueAtTime(gain || 0.12, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
  o.connect(g); g.connect(audioCtx.destination);
  o.start(); o.stop(audioCtx.currentTime + dur);
}
function whistle(times) {
  if (!audioCtx) return;
  for (let i = 0; i < times; i++) setTimeout(() => beep(2200, 0.28, 'square', 0.07), i * 320);
}
function cheer() {
  if (!audioCtx) return;
  // crowd swell: a burst of filtered noise made from detuned oscillators
  for (let i = 0; i < 9; i++) setTimeout(() => beep(380 + rand() * 420, 0.5, 'sawtooth', 0.03), i * 90);
  beep(660, 0.4, 'triangle', 0.1);
}

// ---------------------------------------------------------------- actions
function me() { return players[state.controlled]; }

function shootToward(tx, ty, power) {
  if (state.phase !== 'play') return;
  const p = me();
  if (dist(p.x, p.y, ball.x, ball.y) > 46) return; // must be near the ball
  const d = Math.max(1, dist(ball.x, ball.y, tx, ty));
  ball.vx = ((tx - ball.x) / d) * power;
  ball.vy = ((ty - ball.y) / d) * power;
  ball.vz = 3.4; // the shot rises a little, then drops
  state.carrier = null; // the ball is loose once shot
  state.shots.home++;
  state.lastTouch = 'home';
  if (Math.abs(tx - (p.team === 'home' ? W - PITCH.x : PITCH.x)) < 220) state.onTarget.home++;
  beep(160, 0.09, 'square', 0.14);
  pushFeed('Shot! ' + TEAMS.home.name + ' test the keeper.');
}

function shootTowardGoal() {
  const gy = H / 2 + (rand() - 0.5) * 90; // aim inside the mouth, not always central
  shootToward(W - PITCH.x + 10, gy, 14.5);
}

function passBall() {
  if (state.phase !== 'play') return;
  const p = me();
  if (dist(p.x, p.y, ball.x, ball.y) > 46) return;
  const mates = players.filter((q) => q.team === 'home' && q !== p && q.role === 'out');
  // best mate: furthest upfield, not too far, roughly ahead of the ball
  mates.sort((a, b) => (b.x - a.x * 0.6) - (a.x - b.x * 0.6));
  const target = mates[0];
  if (!target) return;
  const d = Math.max(1, dist(ball.x, ball.y, target.x, target.y));
  const speed = clamp(d / 14, 5, 9.5);
  ball.vx = ((target.x - ball.x) / d) * speed;
  ball.vy = ((target.y - ball.y) / d) * speed;
  ball.vz = 1.2;
  state.carrier = null; // the ball is loose once passed
  state.lastTouch = 'home';
  beep(520, 0.06, 'triangle', 0.09);
}

// ---------------------------------------------------------------- AI
function nearestToBall(team, role) {
  let best = null, bd = 1e9;
  for (const p of players) {
    if (p.team !== team || (role && p.role !== role)) continue;
    const d = dist(p.x, p.y, ball.x, ball.y);
    if (d < bd) { bd = d; best = p; }
  }
  return { p: best, d: bd };
}

function steer(p, tx, ty, speed) {
  const d = dist(p.x, p.y, tx, ty);
  if (d < 4) { p.vx *= 0.7; p.vy *= 0.7; return; }
  p.vx = ((tx - p.x) / d) * speed;
  p.vy = ((ty - p.y) / d) * speed;
}

function aiThink(p) {
  const ownGoalX = p.team === 'home' ? PITCH.x : W - PITCH.x;
  const foeGoalX = p.team === 'home' ? W - PITCH.x : PITCH.x;
  if (p.role === 'gk') {
    // A keeper who smothers the ball clears it to the nearest teammate,
    // so the save starts an attack instead of handing it straight back.
    if (dist(p.x, p.y, ball.x, ball.y) < PLAYER_R + BALL_R + 4 &&
        state.lastTouch === p.team && Math.hypot(ball.vx, ball.vy) < 4.5) {
      const mates = players.filter((q) => q.team === p.team && q !== p);
      mates.sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
      const target = mates[0];
      const d = Math.max(1, dist(ball.x, ball.y, target.x, target.y));
      const speed = clamp(d / 22, 4, 6);
      ball.vx = ((target.x - ball.x) / d) * speed;
      ball.vy = ((target.y - ball.y) / d) * speed;
      ball.vz = 1.5;
      state.carrier = null;
      state.lastTouch = p.team;
      beep(180, 0.08, 'square', 0.1);
      return;
    }
    // Track the ball along the goal line; rush out when it is close and slow.
    const gx = ownGoalX + (p.team === 'home' ? 8 : -8);
    // A fast shot flying at us: shuffle along the line after the ball, but
    // a keeper cannot cover the whole mouth in the time a shot takes —
    // a corner shot beats the shuffle, a central one does not.
    const ballSpeed = Math.hypot(ball.vx, ball.vy);
    const ballDist = dist(ball.x, ball.y, gx, H / 2);
    const towardGoal = p.team === 'home' ? ball.vx < -1 : ball.vx > 1;
    if (towardGoal && ballSpeed >= 9 && ballDist < 220) {
      steer(p, gx, clamp(ball.y, H / 2 - 62, H / 2 + 62), 3.1);
      return;
    }
    // Rush out only when the ball is very close and slow.
    if (ballDist < 150 && ballSpeed < 9) { steer(p, ball.x, ball.y, 3.7); return; }
    steer(p, gx, clamp(ball.y, H / 2 - 62, H / 2 + 62), 2.4);
    return;
  }
  const closest = nearestToBall(p.team, 'out').p === p;
  // Possession is sticky: a teammate already carrying the ball keeps it.
  const mateHasIt = state.carrier !== null && state.carrier !== p && state.carrier.team === p.team;
  // Ball carrier: dribble at the enemy goal, weaving a little.
  const hasBall = state.carrier === p;
  if (hasBall) {
    const dGoal = dist(p.x, p.y, foeGoalX, H / 2);
    // In range: shoot or slip a pass instead of dribbling further.
    if (dGoal < 140) { aiShootOrPass(p); return; }
    // Pressed far from goal: keep the ball moving instead of charging into the tackle.
    const foeNear = Math.min(...players.filter((q) => q.team !== p.team).map((q) => dist(q.x, q.y, ball.x, ball.y)));
    if (foeNear < 45) { aiPass(p); return; }
    // Far from goal: sometimes build up with a pass instead of charging.
    if (dGoal > 350 && rand() < 0.03) { aiPass(p); return; }
    // Far from goal: build up at a walking pace instead of charging.
    const gy = H / 2 + Math.sin(state.clock / 45 + p.num) * 70;
    steer(p, foeGoalX, gy, dGoal > 300 ? p.speed * 0.85 : p.speed);
    return;
  }
  // Nearest to a ball nobody carries: chase it, however fast it rolls.
  if (closest && !mateHasIt) {
    // The press runs at the carrier's pace, so a dribbler who turns away keeps the ball.
    steer(p, ball.x, ball.y, p.speed);
    return;
  }
  // Hold shape: drift toward the formation slot, shaded toward the ball.
  const shade = p.team === 'home' ? 0.18 : 0.18;
  const tx = lerp(p.hx, ball.x, shade * (p.team === 'home' ? 1 : 1));
  const ty = lerp(p.hy, ball.y, 0.28);
  steer(p, clamp(tx, PITCH.x + 10, W - PITCH.x - 10), clamp(ty, PITCH.y + 10, H - PITCH.y - 10), p.speed * 0.8);
}

function aiShootOrPass(p) {
  // The AI shoots when close to your goal, passes when a mate is better placed.
  const foeGoalX = p.team === 'home' ? W - PITCH.x : PITCH.x;
  const dGoal = dist(ball.x, ball.y, foeGoalX, H / 2);
  if (dGoal < 160 && rand() < 0.4) {
    // Aim mostly inside the mouth: some of these miss wide and come back off the wall.
    const gy = H / 2 + (rand() - 0.5) * 120;
    ball.vx = ((foeGoalX - ball.x) / Math.max(1, dGoal)) * 11.5;
    ball.vy = ((gy - ball.y) / Math.max(1, dGoal)) * 11.5;
    ball.vz = 3.0;
    state.carrier = null;
    state.shots[p.team]++;
    state.onTarget[p.team]++;
    state.lastTouch = p.team;
    beep(140, 0.09, 'square', 0.12);
    return;
  }
  const mates = players.filter((q) => q.team === p.team && q !== p && q.role === 'out');
  if (mates.length && rand() < 0.5) {
    aiPass(p, mates);
    return;
  }
}

// A build-up pass to a teammate (the AI's way of keeping the ball moving).
function aiPass(p, mates) {
  const pool = mates ?? players.filter((q) => q.team === p.team && q !== p && q.role === 'out');
  if (!pool.length) return;
  const t = pool[Math.floor(rand() * pool.length)];
  const d = Math.max(1, dist(ball.x, ball.y, t.x, t.y));
  const sp = clamp(d / 14, 5, 9);
  ball.vx = ((t.x - ball.x) / d) * sp;
  ball.vy = ((t.y - ball.y) / d) * sp;
  ball.vz = 1.0;
  state.carrier = null;
  state.lastTouch = p.team;
}

// ---------------------------------------------------------------- physics + match flow
function tick() {
  if (state.paused) return;
  if (state.phase === 'goal') {
    state.goalTimer--;
    updateParticles();
    if (state.goalTimer <= 0) {
      state.kickoffTeam = state.kickoffTeam === 'home' ? 'away' : 'home';
      resetPositions(state.kickoffTeam);
      state.phase = 'kickoff';
      showBanner('KICK OFF', TEAMS[state.kickoffTeam].name + ' restart the derby', 55);
      setTimeout(() => { if (state.phase === 'kickoff') { state.phase = 'play'; hideBanner(); kickoffPass(); } }, 900);
    }
    return;
  }
  if (state.phase !== 'play') return;

  state.clock++;
  state.timeLeft = Math.max(0, MATCH_LEN - state.clock / 60);
  state.possTime[state.lastTouch] += 1 / 60;
  if (state.timeLeft <= 0) { endMatch(); return; }

  // --- your movement
  const p = me();
  let mx = (keys['d'] || keys['arrowright'] ? 1 : 0) - (keys['a'] || keys['arrowleft'] ? 1 : 0);
  let my = (keys['s'] || keys['arrowdown'] ? 1 : 0) - (keys['w'] || keys['arrowup'] ? 1 : 0);
  if (mx || my) {
    const m = Math.hypot(mx, my);
    p.vx = (mx / m) * p.speed * 1.25;
    p.vy = (my / m) * p.speed * 1.25;
  } else { p.vx *= 0.72; p.vy *= 0.72; }

  // --- AI for everyone else (goalkeepers of both teams think like keepers;
  // your outfield teammates hold shape, Foxes think)
  for (const q of players) {
    if (q === p) continue;
    if (q.role === 'gk') { aiThink(q); continue; }
    if (q.team === 'home') {
      const close = nearestToBall('home', 'out').p === q;
      const mateHasIt = state.carrier !== null && state.carrier !== q && state.carrier.team === 'home';
      const hasBall = state.carrier === q;
      if (hasBall) {
        // A teammate in a great spot finishes it themselves; pressed, they
        // keep the ball moving instead of dribbling into the tackle.
        const dGoal = dist(q.x, q.y, W - PITCH.x, H / 2);
        if (dGoal < 140) { aiShootOrPass(q); }
        else {
          const foeNear = Math.min(...players.filter((m) => m.team === 'away').map((m) => dist(m.x, m.y, ball.x, ball.y)));
          if (foeNear < 45) aiPass(q);
          else steer(q, W - PITCH.x, H / 2 + Math.sin(state.clock / 45 + q.num) * 70, q.speed);
        }
      } else if (close && !mateHasIt) steer(q, ball.x, ball.y, q.speed + 0.5);
      else steer(q, lerp(q.hx, ball.x, 0.12), lerp(q.hy, ball.y, 0.2), q.speed * 0.75);
    } else aiThink(q);
  }

  // --- move players, keep them on the pitch (goalkeepers may enter the mouth)
  for (const q of players) {
    q.x = clamp(q.x + q.vx, PITCH.x - GOAL.w + 4, W - PITCH.x + GOAL.w - 4);
    q.y = clamp(q.y + q.vy, PITCH.y + 4, H - PITCH.y - 4);
  }

  // --- ball physics
  ball.x += ball.vx; ball.y += ball.vy;
  ball.vx *= FRICTION; ball.vy *= FRICTION;
  if (ball.z > 0 || ball.vz !== 0) {
    ball.z += ball.vz; ball.vz -= 0.28;
    if (ball.z <= 0) { ball.z = 0; ball.vz = 0; }
  }
  // Walls: bounce everywhere except inside a goal mouth.
  const inMouth = Math.abs(ball.y - H / 2) < GOAL.mouth / 2;
  if (ball.y < PITCH.y + BALL_R) { ball.y = PITCH.y + BALL_R; ball.vy = Math.abs(ball.vy) * 0.7; }
  if (ball.y > H - PITCH.y - BALL_R) { ball.y = H - PITCH.y - BALL_R; ball.vy = -Math.abs(ball.vy) * 0.7; }
  if (!inMouth) {
    if (ball.x < PITCH.x + BALL_R) { ball.x = PITCH.x + BALL_R; ball.vx = Math.abs(ball.vx) * 0.7; }
    if (ball.x > W - PITCH.x - BALL_R) { ball.x = W - PITCH.x - BALL_R; ball.vx = -Math.abs(ball.vx) * 0.7; }
  }

  // --- player / ball contact: trap, tackle, keeper save. Possession is
  // sticky: whoever traps a slow ball carries it until they kick it or
  // someone else traps it; a hard ball deflects off a player it is flying
  // into (never one it is already leaving, so a fresh shot is not bent).
  for (const q of players) {
    const d = dist(q.x, q.y, ball.x, ball.y);
    if (d < PLAYER_R + BALL_R + 2 && ball.z < 26) {
      const sp = Math.hypot(ball.vx, ball.vy);
      if (sp < 4.5) {
        state.carrier = q; // trap it (or steal it): the ball is theirs now
      } else if ((ball.x - q.x) * ball.vx + (ball.y - q.y) * ball.vy < 0) {
        state.carrier = null;
        // A keeper catches a tame shot that comes straight at them and holds
        // it for the clearance; anything else glances off sideways (a parry,
        // not a rebound straight back to the shooter).
        if (q.role === 'gk' && sp < 11 && Math.abs(ball.y - q.y) < 22) {
          ball.vx = 0; ball.vy = 0; ball.vz = 0;
          ball.x = q.x + (ball.x - q.x) / Math.max(1, d) * (PLAYER_R + BALL_R - 1);
          ball.y = q.y + (ball.y - q.y) / Math.max(1, d) * (PLAYER_R + BALL_R - 1);
        } else {
          const a = Math.atan2(ball.y - q.y, ball.x - q.x) + (rand() < 0.5 ? 1.2 : -1.2);
          ball.vx = Math.cos(a) * sp * 0.55;
          ball.vy = Math.sin(a) * sp * 0.55;
          beep(220, 0.05, 'square', 0.08);
        }
      }
      if (state.lastTouch !== q.team) {
        state.lastTouch = q.team;
        // Near the goal they attack, an outfielder shoots or passes.
        const foeGoalX = q.team === 'home' ? W - PITCH.x : PITCH.x;
        if (q.team === 'away' && q.role === 'out' && dist(q.x, q.y, foeGoalX, H / 2) < 200) aiShootOrPass(q);
      }
    }
  }
  // The ball rides with its carrier: just ahead of them, in the direction
  // they are moving, so a carrier who turns for goal takes it with them.
  if (state.carrier) {
    const q = state.carrier;
    const qsp = Math.hypot(q.vx, q.vy);
    let a = Math.atan2(ball.y - q.y, ball.x - q.x);
    if (qsp > 0.6) a = Math.atan2(q.vy, q.vx);
    ball.x = clamp(q.x + Math.cos(a) * (PLAYER_R + BALL_R - 1), PITCH.x + BALL_R, W - PITCH.x - BALL_R);
    ball.y = clamp(q.y + Math.sin(a) * (PLAYER_R + BALL_R - 1), PITCH.y + BALL_R, H - PITCH.y - BALL_R);
    ball.z = 0; ball.vz = 0;
    ball.vx = q.vx; ball.vy = q.vy;
  }

  // --- auto-switch control to the home outfielder nearest the ball
  const nearest = nearestToBall('home', 'out');
  if (nearest.p && nearest.d < 240) {
    const idx = players.indexOf(nearest.p);
    if (idx !== state.controlled) state.controlled = idx;
  }

  // --- goals
  if (ball.x < PITCH.x - GOAL.w + 2 && inMouth) return onGoal('away');
  if (ball.x > W - PITCH.x + GOAL.w - 2 && inMouth) return onGoal('home');
  // ball behind the goal line but outside the mouth: bounce it back in
  if (ball.x < PITCH.x - GOAL.w) { ball.x = PITCH.x - GOAL.w; ball.vx = Math.abs(ball.vx) * 0.6; }
  if (ball.x > W - PITCH.x + GOAL.w) { ball.x = W - PITCH.x + GOAL.w; ball.vx = -Math.abs(ball.vx) * 0.6; }

  updateParticles();
  updateHud();
}

function onGoal(team) {
  state.score[team]++;
  state.goalScorer = TEAMS[team].name;
  state.phase = 'goal';
  state.goalTimer = 150; // ~2.5 s of celebration
  burst(ball.x, ball.y, team === 'home' ? '#ffd75e' : '#ff8a8a');
  cheer();
  showBanner('GOAL!', TEAMS[team].name + ' lead ' + state.score.home + ' – ' + state.score.away, 0);
  pushFeed('GOAL — ' + TEAMS[team].name + ' score! ' + state.score.home + '–' + state.score.away +
    ' (' + Math.round(MATCH_LEN - state.timeLeft) + 's).');
  updateHud();
}

function endMatch() {
  state.phase = 'end';
  whistle(3);
  const s = state.score;
  const title = s.home > s.away ? 'ROVERS WIN THE DERBY!' : s.away > s.home ? 'FOXES TAKE IT' : 'A DERBY DRAW';
  document.getElementById('ftTitle').textContent = title;
  document.getElementById('ftScore').textContent = s.home + ' – ' + s.away;
  document.getElementById('ftLine').textContent =
    s.home > s.away ? 'Harbor Rovers lift the derby at ' + STADIUMS[state.stadium].name + '.' :
    s.away > s.home ? 'Cinder Foxes spoil the party at ' + STADIUMS[state.stadium].name + '.' :
    'Honours even after 90 seconds at ' + STADIUMS[state.stadium].name + '.';
  document.getElementById('ftStats').textContent =
    'Shots ' + state.shots.home + '–' + state.shots.away +
    ' · On target ' + state.onTarget.home + '–' + state.onTarget.away +
    ' · Possession ' + possPct() + '%–' + (100 - possPct()) + '%' +
    ' · Tactic: ' + TACTICS[state.tactic].name;
  document.getElementById('fulltime').classList.remove('hidden');
  pushFeed('Full time: ' + s.home + '–' + s.away + '. ' + title);
  updateHud();
}

function startMatch() {
  state.score = { home: 0, away: 0 };
  state.timeLeft = MATCH_LEN;
  state.clock = 0;
  state.shots = { home: 0, away: 0 };
  state.onTarget = { home: 0, away: 0 };
  state.possTime = { home: 0, away: 0 };
  state.lastTouch = 'home';
  state.particles = [];
  state.aiTactic = ['balanced', 'attacking', 'defensive', 'counter'][Math.floor(rand() * 4)];
  state.kickoffTeam = 'home';
  resetPositions('home');
  document.getElementById('title').classList.add('hidden');
  document.getElementById('fulltime').classList.add('hidden');
  state.phase = 'kickoff';
  showBanner('KICK OFF', TEAMS.home.name + ' vs ' + TEAMS.away.name + ' — 90 seconds', 55);
  pushFeed('Kick off at ' + STADIUMS[state.stadium].name + '. Rovers play ' +
    TACTICS[state.tactic].name + '; Foxes set up ' + TACTICS[state.aiTactic].name + '.');
  setTimeout(() => { if (state.phase === 'kickoff') { state.phase = 'play'; hideBanner(); whistle(1); kickoffPass(); } }, 900);
  updateHud();
}

// The kickoff routine: the taker slips a short pass to the nearest teammate,
// so the kicking-off side keeps the ball instead of losing it to the press.
function kickoffPass() {
  const carrier = state.carrier;
  if (!carrier) return;
  const mates = players.filter((q) => q.team === carrier.team && q !== carrier && q.role === 'out');
  mates.sort((a, b) => dist(a.x, a.y, ball.x, ball.y) - dist(b.x, b.y, ball.x, ball.y));
  const target = mates[0];
  if (!target) return;
  const d = Math.max(1, dist(ball.x, ball.y, target.x, target.y));
  const speed = clamp(d / 10, 3, 5);
  ball.vx = ((target.x - ball.x) / d) * speed;
  ball.vy = ((target.y - ball.y) / d) * speed;
  ball.vz = 0.8;
  state.carrier = null;
  state.lastTouch = carrier.team;
  beep(520, 0.06, 'triangle', 0.09);
}

function possPct() {
  const tot = state.possTime.home + state.possTime.away;
  return tot <= 0 ? 50 : Math.round((state.possTime.home / tot) * 100);
}

// ---------------------------------------------------------------- particles + feed
function burst(x, y, color) {
  for (let i = 0; i < 70; i++) {
    const a = rand() * Math.PI * 2, sp = 1 + rand() * 4.5;
    state.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5, life: 50 + rand() * 40, color });
  }
}
function updateParticles() {
  for (const pt of state.particles) { pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.08; pt.life--; }
  state.particles = state.particles.filter((pt) => pt.life > 0);
}
function pushFeed(text) {
  state.feed.unshift(text);
  if (state.feed.length > 4) state.feed.pop();
  document.getElementById('feedText').textContent = state.feed[0];
}

// ---------------------------------------------------------------- HUD + banner
function fmtClock() {
  const t = Math.ceil(state.timeLeft);
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0');
}
function updateHud() {
  document.getElementById('homeScore').textContent = state.score.home;
  document.getElementById('awayScore').textContent = state.score.away;
  document.getElementById('clock').textContent = fmtClock();
  document.getElementById('statShots').textContent =
    'Shots ' + state.shots.home + '–' + state.shots.away;
  document.getElementById('statTarget').textContent =
    'On target ' + state.onTarget.home + '–' + state.onTarget.away;
  document.getElementById('possHome').style.width = possPct() + '%';
  document.getElementById('possText').textContent =
    'Possession ' + possPct() + '%–' + (100 - possPct()) + '%';
  document.getElementById('statTactic').textContent = 'Tactic: ' + TACTICS[state.tactic].name;
  document.getElementById('statStadium').textContent = STADIUMS[state.stadium].name;
}
function showBanner(main, sub, ms) {
  const b = document.getElementById('banner');
  b.innerHTML = main + (sub ? '<small>' + sub + '</small>' : '');
  b.classList.remove('hidden');
  if (ms) setTimeout(() => { if (state.phase === 'kickoff') hideBanner(); }, ms);
}
function hideBanner() { document.getElementById('banner').classList.add('hidden'); }

// ---------------------------------------------------------------- rendering
function draw() {
  const st = STADIUMS[state.stadium];
  // crowd ring
  ctx.fillStyle = '#232a31';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const cx = (i * 97) % W, cy = (i * 61) % H;
    const onPitch = cx > PITCH.x - 14 && cx < W - PITCH.x + 14 && cy > PITCH.y - 14 && cy < H - PITCH.y + 14;
    if (onPitch) continue;
    ctx.fillStyle = st.crowd[i % st.crowd.length];
    ctx.fillRect(cx, cy, 5, 5);
  }
  // pitch stripes
  for (let i = 0; i < 12; i++) {
    ctx.fillStyle = i % 2 ? st.grassB : st.grassA;
    ctx.fillRect(PITCH.x + (i * PITCH.w) / 12, PITCH.y, PITCH.w / 12 + 1, PITCH.h);
  }
  // lines
  ctx.strokeStyle = st.line; ctx.lineWidth = 2.5;
  ctx.strokeRect(PITCH.x, PITCH.y, PITCH.w, PITCH.h);
  ctx.beginPath(); ctx.moveTo(W / 2, PITCH.y); ctx.lineTo(W / 2, H - PITCH.y); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 62, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 4, 0, Math.PI * 2); ctx.fillStyle = st.line; ctx.fill();
  for (const dir of [-1, 1]) {
    const gx = dir < 0 ? PITCH.x : W - PITCH.x;
    ctx.strokeRect(Math.min(gx, gx + dir * 96), H / 2 - 130, 96, 260);   // penalty box
    ctx.strokeRect(Math.min(gx, gx + dir * 42), H / 2 - 72, 42, 144);    // six-yard box
    ctx.beginPath(); ctx.arc(gx + dir * 66, H / 2, 3, 0, Math.PI * 2); ctx.fill();
  }
  // goals (behind the line, with net hatch)
  for (const dir of [-1, 1]) {
    const gx = dir < 0 ? PITCH.x - GOAL.w : W - PITCH.x;
    ctx.fillStyle = '#f4f6f7';
    ctx.fillRect(gx, H / 2 - GOAL.mouth / 2, GOAL.w, GOAL.mouth);
    ctx.strokeStyle = '#c8d0d4'; ctx.lineWidth = 1;
    for (let i = 1; i < 6; i++) {
      ctx.beginPath(); ctx.moveTo(gx, H / 2 - GOAL.mouth / 2 + (i * GOAL.mouth) / 6);
      ctx.lineTo(gx + GOAL.w, H / 2 - GOAL.mouth / 2 + (i * GOAL.mouth) / 6); ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3;
    ctx.strokeRect(gx, H / 2 - GOAL.mouth / 2, GOAL.w, GOAL.mouth);
  }
  // players, sorted so the ball carrier reads on top
  const order = [...players].sort((a, b) => (a === me() ? 1 : 0) - (b === me() ? 1 : 0));
  for (const p of order) {
    const team = TEAMS[p.team];
    ctx.beginPath(); ctx.arc(p.x, p.y + 4, PLAYER_R, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fill();
    ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R, 0, Math.PI * 2);
    ctx.fillStyle = team.color; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = team.dark; ctx.stroke();
    if (p.role === 'gk') { // keeper's gloves: a pale band
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R - 4, 0, Math.PI * 2);
      ctx.strokeStyle = '#f2e3b8'; ctx.lineWidth = 3; ctx.stroke();
    }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(p.num), p.x, p.y + 0.5);
    if (p === me() && state.phase === 'play') { // your ring
      ctx.beginPath(); ctx.arc(p.x, p.y, PLAYER_R + 5, 0, Math.PI * 2);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p.x, p.y - PLAYER_R - 12); ctx.lineTo(p.x - 6, p.y - PLAYER_R - 20); ctx.lineTo(p.x + 6, p.y - PLAYER_R - 20); ctx.closePath();
      ctx.fillStyle = '#ffd75e'; ctx.fill();
    }
  }
  // ball shadow + ball (rises with z)
  ctx.beginPath(); ctx.ellipse(ball.x, ball.y + 4, BALL_R + ball.z * 0.12, (BALL_R + ball.z * 0.12) * 0.55, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fill();
  ctx.beginPath(); ctx.arc(ball.x, ball.y - ball.z, BALL_R, 0, Math.PI * 2);
  ctx.fillStyle = '#f8fafc'; ctx.fill();
  ctx.lineWidth = 1.5; ctx.strokeStyle = '#334155'; ctx.stroke();
  ctx.beginPath(); ctx.arc(ball.x, ball.y - ball.z, 2.5, 0, Math.PI * 2); ctx.fillStyle = '#334155'; ctx.fill();
  // goal confetti
  for (const pt of state.particles) {
    ctx.globalAlpha = clamp(pt.life / 60, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.fillRect(pt.x, pt.y, 4, 4);
  }
  ctx.globalAlpha = 1;
  // kickoff countdown / phase hint
  if (state.phase === 'play') {
    ctx.fillStyle = 'rgba(16,20,24,0.55)';
    ctx.fillRect(8, H - 30, 300, 22);
    ctx.fillStyle = '#dfe7ec'; ctx.font = '12px Arial'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('You are #' + me().num + ' (ring) — WASD move · X pass · Space shoot', 14, H - 19);
  }
}

// ---------------------------------------------------------------- demo scenes (for honest screenshots of real states)
function applyDemo() {
  const q = new URLSearchParams(location.search);
  const demo = q.get('demo');
  if (!demo) return;
  state.demo = demo;
  state.paused = true;
  if (q.get('stadium') && STADIUMS[q.get('stadium')]) state.stadium = q.get('stadium');
  if (q.get('tactic') && TACTICS[q.get('tactic')]) state.tactic = q.get('tactic');
  document.getElementById('tacticSel').value = state.tactic;
  document.getElementById('stadiumSel').value = state.stadium;
  if (demo === 'title') { makeTeams(); return; }
  if (demo === 'live') {
    // A real match, unpaused: the AI plays both sides while you watch.
    // Used only to smoke-test the live loop headlessly.
    state.paused = false;
    startMatch();
    return;
  }
  document.getElementById('title').classList.add('hidden');
  makeTeams();
  if (demo === 'play') {
    state.phase = 'play';
    state.score = { home: 1, away: 0 };
    state.clock = 43 * 60; state.timeLeft = 47;
    state.shots = { home: 6, away: 4 }; state.onTarget = { home: 3, away: 2 };
    state.possTime = { home: 26, away: 21 };
    // a believable mid-attack: Rovers winger dribbles toward the Foxes' box
    const w = players.find((p) => p.team === 'home' && p.num === 10);
    w.x = 640; w.y = 300;
    ball.x = 662; ball.y = 312; ball.vx = 1.2; ball.vy = 0.4;
    const fox = players.find((p) => p.team === 'away' && p.num === 7);
    fox.x = 700; fox.y = 330;
    const gk = players.find((p) => p.team === 'away' && p.role === 'gk');
    gk.x = W - PITCH.x - 6; gk.y = 316;
    state.controlled = players.indexOf(w);
    pushFeed('43s: Rovers lead 1–0 — winger #10 drives at the Foxes box.');
  } else if (demo === 'goal') {
    state.phase = 'goal'; state.goalTimer = 150;
    state.score = { home: 2, away: 1 };
    state.clock = 61 * 60; state.timeLeft = 29;
    state.shots = { home: 8, away: 5 }; state.onTarget = { home: 5, away: 3 };
    state.possTime = { home: 34, away: 27 };
    ball.x = W - PITCH.x - 4; ball.y = H / 2 + 12;
    burst(ball.x - 20, ball.y, '#ffd75e');
    showBanner('GOAL!', 'Harbor Rovers lead 2 – 1', 0);
    pushFeed('GOAL — Harbor Rovers score! 2–1 (61s).');
  } else if (demo === 'end') {
    state.phase = 'end';
    state.score = { home: 2, away: 1 };
    state.timeLeft = 0;
    state.shots = { home: 11, away: 7 }; state.onTarget = { home: 6, away: 4 };
    state.possTime = { home: 49, away: 41 };
    document.getElementById('ftTitle').textContent = 'ROVERS WIN THE DERBY!';
    document.getElementById('ftScore').textContent = '2 – 1';
    document.getElementById('ftLine').textContent =
      'Harbor Rovers lift the derby at ' + STADIUMS[state.stadium].name + '.';
    document.getElementById('ftStats').textContent =
      'Shots 11–7 · On target 6–4 · Possession 54%–46% · Tactic: ' + TACTICS[state.tactic].name;
    document.getElementById('fulltime').classList.remove('hidden');
    pushFeed('Full time: 2–1. ROVERS WIN THE DERBY!');
  }
  updateHud();
}

// ---------------------------------------------------------------- boot + loop
makeTeams();
applyDemo();
updateHud();
if (state.demo === 'title') pushFeed('Welcome to Derby Days. Kick off to start the 90-second derby.');
// Debug handle for headless play-testing (read-only inspection + manual ticks).
// Not used by the game itself.
window.__derby = { state, ball, players, tick, startMatch, kickoffPass, keys };

setInterval(() => { tick(); draw(); }, TICK);
draw();
