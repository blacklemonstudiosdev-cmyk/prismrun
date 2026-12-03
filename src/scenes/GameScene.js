// Voxel Road — an endless voxel hopper.
//
// One grid, one chicken, and an infinite road that keeps building itself ahead
// of the player: grass to rest on, traffic to cross, rails to time, water to
// ride. Everything the player sees is a box or a stretched box, drawn by
// src/voxel.js as a single instanced mesh.

import * as THREE from 'three';
import { Scene } from '../scene.js';
import { addText } from '../hud.js';
import { VoxelBatch } from '../voxel.js';
import { haptic } from '../haptics.js';

/* ------------------------------------------------------------------ *
 * The grid
 * ------------------------------------------------------------------ */

// Columns the chicken may stand on. The terrain is drawn a few wider so the
// world never visibly ends at the edge of the playfield.
const X_MIN = -4;
const X_MAX = 4;

const VIEW_BACK = 10; // rows drawn behind the player
const VIEW_AHEAD = 40; // rows drawn ahead of them
// The world is built before row zero too, so the ground never stops in a
// straight line across the bottom of the screen.
const FIRST_ROW = -14;
const MAX_COLUMN_SPAN = 16;

const HOP_TIME = 0.13; // seconds a hop takes
const HOP_HEIGHT = 0.5; // the arc it rises through
const PLAYER_SIZE = 0.78;

// Camera: a fixed downward tilt, looking straight down the road.
const PITCH = 0.92; // radians above the horizon, a little under 53 degrees
const FOV = 45;
const HALF_WIDTH_TO_FIT = 5.0; // world units either side of the middle
const MIN_CAMERA_DISTANCE = 10.5;

const LOG_TOP = 0.21; // the height a rider stands at

/* ------------------------------------------------------------------ *
 * Colours
 * ------------------------------------------------------------------ */

const PALETTE = {
  grassA: 0x7cc94a,
  grassB: 0x8ad658,
  roadA: 0x4a4d59,
  roadB: 0x545764,
  railA: 0x7c6c58,
  railB: 0x877760,
  waterA: 0x3ea6f0,
  waterB: 0x49b1fa,
  trunk: 0x8b5a34,
  leafA: 0x46a83f,
  leafB: 0x58c14c,
  rock: 0x9aa1a8,
  log: 0x9d6d3f,
  logEnd: 0xbb8d59,
  white: 0xffffff,
  eye: 0x20232b,
  beak: 0xf59a1e,
  comb: 0xe4382f,
  train: 0xe2e9f1,
  trainRoof: 0xb0bbc9,
  window: 0xbfe9ff,
  shadow: 0x142a10
};

const CAR_COLORS = [
  0xe2483f, 0x3f7fdd, 0xf0ad33, 0x8f4fc0, 0x2fae64, 0xea7237, 0xdd5490, 0x2fb4c0
];

const clamped = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class GameScene extends Scene {
  /* ---------------------------------------------------------------- *
   * Build
   * ---------------------------------------------------------------- */

  create() {
    this.colors = {};
    for (const name of Object.keys(PALETTE)) {
      this.colors[name] = new THREE.Color(PALETTE[name]);
    }
    this.carColors = CAR_COLORS.map((hex) => new THREE.Color(hex));

    const sky = new THREE.Color(0x8fd8ff);
    this.root.fog = new THREE.Fog(sky, 20, 60);
    this.game.renderer.setClearColor(sky);

    this.blocks = new VoxelBatch(3200);
    this.shadows = new VoxelBatch(400, {
      transparent: true,
      opacity: 0.24,
      tint: 0x1b2f16,
      renderOrder: 2
    });
    this.root.add(this.blocks.mesh);
    this.root.add(this.shadows.mesh);

    this.particles = [];
    this.best = this.readBest();
    this.cameraDistance = 14;
    this.focusAhead = 3;
    this.cam = { x: 0, z: 0 };
    this.shake = 0;
    this.deathTimer = 0;
    this.deathKind = 'crush';
    this.cardMode = 'title';
    this.lastScore = -1;
    this.lastBest = -1;
    this.columnSpan = 8;

    this.buildHud();
    this.resetWorld();
    this.showCard('title');
    this.bindInput();
  }

  /* ---------------------------------------------------------------- *
   * HUD
   * ---------------------------------------------------------------- */

  buildHud() {
    this.scoreEl = addText('0', {
      top: 'calc(env(safe-area-inset-top) + 8px)',
      left: '0',
      right: '0',
      width: 'fit-content',
      margin: '0 auto',
      padding: '1px 22px 5px',
      borderRadius: '999px',
      background: 'rgba(16,48,80,0.26)',
      textAlign: 'center',
      fontSize: '46px',
      lineHeight: '1.15',
      fontWeight: '800',
      letterSpacing: '-1px',
      color: '#ffffff',
      textShadow: '0 3px 0 rgba(22,58,96,0.5)',
      pointerEvents: 'none'
    });

    this.bestEl = addText('BEST 0', {
      top: 'calc(env(safe-area-inset-top) + 64px)',
      left: '0',
      right: '0',
      width: 'fit-content',
      margin: '0 auto',
      padding: '3px 14px',
      borderRadius: '999px',
      background: 'rgba(16,48,80,0.22)',
      textAlign: 'center',
      fontSize: '13px',
      fontWeight: '700',
      letterSpacing: '3px',
      color: 'rgba(255,255,255,0.92)',
      textShadow: '0 2px 0 rgba(22,58,96,0.45)',
      pointerEvents: 'none'
    });

    this.card = document.createElement('div');
    this.card.className = 'vr-card';
    this.card.innerHTML =
      '<div class="vr-card-inner">' +
      '<p class="vr-kicker"></p>' +
      '<h1 class="vr-title"></h1>' +
      '<p class="vr-sub"></p>' +
      '<button class="vr-play" type="button"></button>' +
      '<p class="vr-hint">Arrows or WASD &middot; swipe to move</p>' +
      '</div>';
    document.getElementById('hud').appendChild(this.card);

    this.cardKicker = this.card.querySelector('.vr-kicker');
    this.cardTitle = this.card.querySelector('.vr-title');
    this.cardSub = this.card.querySelector('.vr-sub');
    this.cardButton = this.card.querySelector('.vr-play');

    // Anywhere on the card starts or restarts: a near miss on the button is not
    // a dead end on a phone.
    this.onCardPress = (event) => {
      event.preventDefault();
      this.confirm();
    };
    this.card.addEventListener('pointerdown', this.onCardPress);
    // pointerdown is what a thumb sends, but a click is what a keyboard
    // activation of the button and some assistive setups send. confirm() does
    // nothing once a run has started, so handling both never double-fires.
    this.card.addEventListener('click', this.onCardPress);
  }

  showCard(mode) {
    this.cardMode = mode;

    if (mode === 'title') {
      this.cardKicker.textContent = 'VOXEL';
      this.cardTitle.textContent = 'ROAD';
      this.cardSub.textContent = 'Hop forever. Dodge everything on wheels.';
      this.cardButton.textContent = 'PLAY';
    } else {
      this.cardKicker.textContent =
        this.deathKind === 'splash'
          ? 'SPLASH'
          : this.deathKind === 'drift'
            ? 'WASHED AWAY'
            : 'SQUASHED';
      this.cardTitle.textContent = String(this.score);
      this.cardSub.textContent = 'best ' + this.best;
      this.cardButton.textContent = 'AGAIN';
    }

    this.card.classList.remove('is-visible');
    // Force a reflow so the pop animation replays every time the card comes back.
    void this.card.offsetWidth;
    this.card.classList.add('is-visible');
  }

  hideCard() {
    this.card.classList.remove('is-visible');
    // Otherwise the button keeps focus and Space would keep activating it.
    this.cardButton.blur();
  }

  updateHud() {
    if (this.lastScore !== this.score) {
      this.lastScore = this.score;
      this.scoreEl.textContent = String(this.score);
    }
    if (this.lastBest !== this.best) {
      this.lastBest = this.best;
      this.bestEl.textContent = 'BEST ' + this.best;
    }
  }

  /* ---------------------------------------------------------------- *
   * State
   * ---------------------------------------------------------------- */

  readBest() {
    try {
      return Number(localStorage.getItem('voxelroad.best')) || 0;
    } catch (error) {
      return 0;
    }
  }

  saveBest(value) {
    try {
      localStorage.setItem('voxelroad.best', String(value));
    } catch (error) {
      /* private mode, or storage turned off — the run still counts */
    }
  }

  resetWorld() {
    this.rows = new Map();
    this.generated = FIRST_ROW - 1;
    this.spawn = { type: null, run: 0, grass: 3 };
    this.time = 0;
    this.score = 0;
    this.lastScore = -1;
    this.lastBest = -1;
    this.state = 'ready';
    this.cardMode = 'none';
    this.shake = 0;
    this.deathTimer = 0;
    this.particles.length = 0;

    this.player = {
      x: 0,
      z: 0,
      fromX: 0,
      fromZ: 0,
      toX: 0,
      toZ: 0,
      t: 1,
      ride: null
    };

    this.cam.x = 0;
    this.cam.z = 0;

    this.generateTo(VIEW_AHEAD + 8);
    this.updateHud();
  }

  begin() {
    this.hideCard();
    this.state = 'play';
    this.player.t = 1;
  }

  restart() {
    this.hideCard();
    this.resetWorld();
    this.state = 'play';
  }

  // Only the card goes through here. Once a run is going this does nothing, so
  // a click arriving straight after a pointerdown costs nothing.
  confirm() {
    if (this.state === 'ready') {
      this.begin();
      return;
    }
    if (this.state === 'dead' && this.deathTimer <= 0) {
      this.restart();
    }
  }

  /* ---------------------------------------------------------------- *
   * World generation
   * ---------------------------------------------------------------- */

  difficulty() {
    return Math.min(this.score / 80, 1);
  }

  generateTo(target) {
    while (this.generated < target) {
      this.generated += 1;
      this.rows.set(this.generated, this.makeRow(this.generated));
    }
  }

  makeRow(r) {
    const row = { r, type: 'grass', solid: new Set(), props: [], lane: null };

    // The first rows are always empty grass: a run never opens with a car in
    // the player's face.
    if (r < 3) return row;

    const d = this.difficulty();

    if (this.spawn.run > 0) {
      this.spawn.run -= 1;
      row.type = this.spawn.type;
      this.fillLane(row);
      if (this.spawn.run === 0) this.spawn.grass = this.grassRun(d);
      return row;
    }

    if (this.spawn.grass > 0) {
      this.spawn.grass -= 1;
      this.decorate(row);
      return row;
    }

    const roll = Math.random();
    let type;
    if (roll < 0.55) type = 'road';
    else if (roll < 0.77) type = 'rail';
    else type = 'river';

    let length;
    if (type === 'road') length = 1 + Math.floor(Math.random() * (1 + Math.round(d * 3)));
    else if (type === 'river') length = 1 + Math.floor(Math.random() * (1 + Math.round(d * 2)));
    else length = d > 0.4 && Math.random() < 0.4 ? 2 : 1;

    this.spawn.type = type;
    this.spawn.run = length - 1;
    row.type = type;
    this.fillLane(row);
    if (this.spawn.run === 0) this.spawn.grass = this.grassRun(d);
    return row;
  }

  // How many safe rows come between two hazards. The longer the run, the fewer.
  grassRun(d) {
    return 1 + Math.floor(Math.random() * Math.max(1, 3 - Math.round(d * 2)));
  }

  decorate(row) {
    const r = row.r;
    if (r < 4) return;

    let count = 0;
    const roll = Math.random();
    if (roll < 0.56) count = 1;
    else if (roll < 0.78) count = 2;

    for (let i = 0; i < count; i++) {
      const x = X_MIN + Math.floor(Math.random() * (X_MAX - X_MIN + 1));
      // Never block the columns the player is standing in at the start.
      if (row.solid.has(x) || (r < 7 && Math.abs(x) < 2)) continue;
      row.solid.add(x);
      row.props.push({
        x,
        kind: Math.random() < 0.78 ? 'tree' : 'rock',
        scale: 0.85 + Math.random() * 0.4
      });
    }
  }

  fillLane(row) {
    const d = this.difficulty();
    const span = 30; // how much road one lane's traffic pattern covers

    if (row.type === 'road') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const speed = dir * (1.8 + Math.random() * 1.5) * (1 + d * 0.85);
      const cars = [];
      let at = Math.random() * 4;
      const gap = Math.max(2.1, 3.0 + Math.random() * 3 - d * 1.6);
      while (at < span) {
        const length = 1.25 + Math.random() * 0.7;
        cars.push({
          offset: at,
          length,
          color: this.carColors[Math.floor(Math.random() * this.carColors.length)]
        });
        at += length + gap + Math.random() * 3;
      }
      row.lane = { kind: 'road', span, speed, cars };
      return;
    }

    if (row.type === 'river') {
      const dir = Math.random() < 0.5 ? 1 : -1;
      const speed = dir * (0.9 + Math.random());
      const logs = [];
      let at = Math.random() * 3;
      while (at < span) {
        const length = 2 + Math.random() * 1.8;
        logs.push({ offset: at, length });
        at += length + 1.5 + Math.random() * 1.3;
      }
      row.lane = { kind: 'river', span, speed, logs };
      return;
    }

    row.lane = {
      kind: 'rail',
      dir: Math.random() < 0.5 ? 1 : -1,
      period: 6 + Math.random() * 3.5,
      phase: Math.random() * 6,
      trainLength: 9
    };
  }

  trim() {
    const keepFrom = Math.round(this.player.z) - 40;
    for (const key of this.rows.keys()) {
      if (key < keepFrom) this.rows.delete(key);
    }
  }

  /* ---------------------------------------------------------------- *
   * Lane maths
   * ---------------------------------------------------------------- */

  conveyorX(lane, item) {
    let t = (item.offset + this.time * lane.speed) % lane.span;
    if (t < 0) t += lane.span;
    return t - lane.span / 2;
  }

  // 0 at the start of a rail row's cycle, 1 at the end. The train crosses in
  // the last quarter, and the lights flash just before it.
  railPhase(lane) {
    return (((this.time + lane.phase) % lane.period) + lane.period) % lane.period / lane.period;
  }

  trainX(lane, phase) {
    const k = (phase - 0.74) / 0.26;
    const travel = 40;
    return lane.dir > 0 ? -travel / 2 + k * travel : travel / 2 - k * travel;
  }

  logUnder(lane, x) {
    for (const log of lane.logs) {
      const lx = this.conveyorX(lane, log);
      if (Math.abs(x - lx) <= log.length / 2 + 0.12) return log;
    }
    return null;
  }

  /* ---------------------------------------------------------------- *
   * Input
   * ---------------------------------------------------------------- */

  bindInput() {
    this.onKeyDown = (event) => {
      if (event.repeat) return;
      let handled = true;

      switch (event.code) {
        case 'ArrowUp':
        case 'KeyW':
          this.hop(0, 1);
          break;
        case 'ArrowDown':
        case 'KeyS':
          this.hop(0, -1);
          break;
        case 'ArrowLeft':
        case 'KeyA':
          this.hop(-1, 0);
          break;
        case 'ArrowRight':
        case 'KeyD':
          this.hop(1, 0);
          break;
        case 'Space':
        case 'Enter':
          this.tap();
          break;
        case 'KeyR':
          if (this.state === 'dead') this.restart();
          break;
        default:
          handled = false;
      }

      if (handled) event.preventDefault();
    };
    window.addEventListener('keydown', this.onKeyDown);

    // Pointer events, so a finger and a mouse drive exactly the same code. The
    // camera looks straight down the road, so screen "up" is forward and screen
    // "right" is the next column along.
    const canvas = this.game.renderer.domElement;
    this.pointer = null;
    this.lastPointerAt = 0;

    this.onPointerDown = (event) => {
      this.lastPointerAt = performance.now();
      this.pointer = { x: event.clientX, y: event.clientY, id: event.pointerId };
    };

    this.onPointerUp = (event) => {
      this.lastPointerAt = performance.now();
      const start = this.pointer;
      this.pointer = null;
      if (!start || start.id !== event.pointerId) return;

      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;

      if (Math.hypot(dx, dy) < 26) {
        this.tap();
        return;
      }

      if (Math.abs(dx) > Math.abs(dy)) this.hop(dx > 0 ? 1 : -1, 0);
      else this.hop(0, dy < 0 ? 1 : -1);
    };

    this.onPointerCancel = () => {
      this.pointer = null;
    };

    // A click with no pointer event behind it comes from assistive input or
    // automation rather than a thumb, so it is read as a plain tap.
    this.onCanvasClick = () => {
      if (performance.now() - this.lastPointerAt < 500) return;
      this.tap();
    };

    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
    canvas.addEventListener('pointercancel', this.onPointerCancel);
    canvas.addEventListener('click', this.onCanvasClick);
  }

  // A tap means "go on" on a card and "hop forward" in a run — the Crossy Road
  // gesture, and the only one a thumb needs.
  tap() {
    if (this.state === 'play') {
      this.hop(0, 1);
      return;
    }
    this.confirm();
  }

  hop(dx, dr) {
    if (this.state === 'ready') {
      this.begin();
      return;
    }
    if (this.state !== 'play') return;

    const p = this.player;
    if (p.t < 1) return;

    const current = Math.round(p.z);
    const targetRow = current + dr;
    if (targetRow < 0 || targetRow > this.generated) return;

    let nx = p.x + dx;

    if (dx !== 0) {
      // Stepping sideways always lands back on a column centre.
      nx = Math.round(p.x) + dx;
      if (nx < X_MIN || nx > X_MAX) return;
    } else if (!p.ride) {
      nx = Math.round(p.x);
    }

    if (nx < X_MIN - 1.5 || nx > X_MAX + 1.5) return;

    const destination = this.rows.get(targetRow);
    if (!destination) return;
    if (destination.solid.has(Math.round(nx))) return;

    p.fromX = p.x;
    p.fromZ = p.z;
    p.toX = nx;
    p.toZ = targetRow;
    p.t = 0;
    p.ride = null;

    haptic('tick');
  }

  /* ---------------------------------------------------------------- *
   * Play
   * ---------------------------------------------------------------- */

  update(dt) {
    if (this.state !== 'dead') this.time += dt;

    if (this.state === 'play') this.updatePlayer(dt);

    if (this.state === 'dead') {
      this.deathTimer -= dt;
      if (this.deathTimer <= 0 && this.cardMode !== 'dead') this.showCard('dead');
    }

    this.updateParticles(dt);
    this.updateCamera(dt);

    this.draw();
    this.updateHud();
  }

  updatePlayer(dt) {
    const p = this.player;

    if (p.t < 1) {
      p.t = Math.min(1, p.t + dt / HOP_TIME);
      p.x = p.fromX + (p.toX - p.fromX) * p.t;
      p.z = p.fromZ + (p.toZ - p.fromZ) * p.t;

      if (p.t >= 1) {
        p.x = p.toX;
        p.z = p.toZ;
        this.landed();
        if (this.state !== 'play') return;
      }
    }

    const row = this.rows.get(Math.round(p.z));
    if (!row) return;

    if (row.type === 'river' && p.t >= 1) {
      const lane = row.lane;
      const log = this.logUnder(lane, p.x);
      if (log) {
        p.ride = log;
        p.x += lane.speed * dt;
        p.fromX = p.x;
        p.toX = p.x;
        if (p.x < X_MIN - 1.4 || p.x > X_MAX + 1.4) this.die('drift');
      } else {
        p.ride = null;
        this.die('splash');
      }
    } else if (row.type !== 'river') {
      p.ride = null;
    }

    if (this.state !== 'play') return;
    this.checkTraffic(row);
  }

  landed() {
    const p = this.player;
    this.score = Math.max(this.score, Math.round(p.z));
    this.generateTo(Math.round(p.z) + VIEW_AHEAD + 8);
    if (this.rows.size > 160) this.trim();
  }

  checkTraffic(row) {
    const lane = row.lane;
    if (!lane) return;

    const p = this.player;

    if (lane.kind === 'road') {
      for (const car of lane.cars) {
        if (Math.abs(p.x - this.conveyorX(lane, car)) < (car.length + PLAYER_SIZE) * 0.5) {
          this.die('crush');
          return;
        }
      }
      return;
    }

    if (lane.kind === 'rail') {
      const phase = this.railPhase(lane);
      if (phase >= 0.74) {
        const x = this.trainX(lane, phase);
        if (Math.abs(p.x - x) < (lane.trainLength + PLAYER_SIZE) * 0.5) this.die('crush');
      }
    }
  }

  die(kind) {
    if (this.state !== 'play') return;

    this.state = 'dead';
    this.deathKind = kind;
    this.deathTimer = kind === 'splash' ? 0.85 : 0.55;
    this.shake = kind === 'splash' ? 0.3 : 0.6;
    this.player.ride = null;
    this.burst(kind);

    haptic(kind === 'splash' ? 'splash' : 'impact');

    if (this.score > this.best) {
      this.best = this.score;
      this.saveBest(this.best);
    }
    this.updateHud();
  }

  burst(kind) {
    const p = this.player;
    const count = kind === 'splash' ? 18 : 26;
    const watery = kind === 'splash';

    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.5 + Math.random() * 3;
      this.particles.push({
        x: p.x + (Math.random() - 0.5) * 0.5,
        y: 0.3 + Math.random() * 0.5,
        z: -p.z + (Math.random() - 0.5) * 0.5,
        vx: Math.cos(angle) * speed,
        vy: 2.5 + Math.random() * 3.5,
        vz: Math.sin(angle) * speed,
        size: 0.1 + Math.random() * 0.16,
        color: watery
          ? i % 3 === 0
            ? this.colors.waterB
            : this.colors.white
          : i % 3 === 0
            ? this.colors.comb
            : this.colors.white,
        life: 1
      });
    }
  }

  updateParticles(dt) {
    const particles = this.particles;
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.vy -= 18 * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      q.life -= dt * 0.85;
      if (q.life <= 0 || q.y < -2.5) particles.splice(i, 1);
    }
  }

  /* ---------------------------------------------------------------- *
   * Camera
   * ---------------------------------------------------------------- */

  resize(width, height) {
    const camera = this.game.camera;
    camera.fov = FOV;
    camera.aspect = width / Math.max(1, height);
    camera.updateProjectionMatrix();

    const tanY = Math.tan((camera.fov * Math.PI) / 360);
    // Far enough back that the playfield fits across the panel whichever way
    // it is turned, but never so close that only a few rows are in view.
    const widthFit = HALF_WIDTH_TO_FIT / (tanY * camera.aspect);
    const distance = Math.max(widthFit, MIN_CAMERA_DISTANCE);
    this.cameraDistance = distance;

    const groundDepth = (2 * distance * tanY) / Math.sin(PITCH);
    this.focusAhead = clamped(groundDepth * 0.2, 2, 5.5);

    // Only the columns that can actually reach the panel are drawn, so a narrow
    // phone is not paying for a wide screen's worth of terrain.
    this.columnSpan = clamped(Math.ceil(distance * tanY * camera.aspect + 4.5), 6, MAX_COLUMN_SPAN);

    if (this.root.fog) {
      this.root.fog.near = distance * 1.1;
      this.root.fog.far = distance * 2.2;
    }
  }

  updateCamera(dt) {
    const p = this.player;
    const k = Math.min(1, dt * 10);
    this.cam.x += (p.x - this.cam.x) * k;
    this.cam.z += (-p.z - this.cam.z) * k;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shake > 0.002) {
      this.shake *= Math.pow(0.01, dt);
      shakeX = (Math.random() - 0.5) * this.shake;
      shakeY = (Math.random() - 0.5) * this.shake;
    } else {
      this.shake = 0;
    }

    const distance = this.cameraDistance;
    const focusX = this.cam.x;
    const focusZ = this.cam.z - this.focusAhead;
    const camera = this.game.camera;

    camera.position.set(
      focusX + shakeX,
      distance * Math.sin(PITCH) + shakeY,
      focusZ + distance * Math.cos(PITCH)
    );
    camera.lookAt(focusX, 0.9, focusZ);
  }

  /* ---------------------------------------------------------------- *
   * Drawing
   * ---------------------------------------------------------------- */

  draw() {
    const blocks = this.blocks;
    const shadows = this.shadows;
    blocks.begin();
    shadows.begin();

    const centre = Math.round(this.player.z);
    const from = centre - VIEW_BACK;
    const to = centre + VIEW_AHEAD;

    for (let r = from; r <= to; r++) {
      const row = this.rows.get(r);
      if (!row) continue;
      this.drawGround(row, blocks);
      this.drawContents(row, blocks, shadows);
    }

    this.drawPlayer(blocks, shadows);

    for (const q of this.particles) {
      const size = q.size * Math.max(0, q.life);
      if (size > 0.004) blocks.add(q.x, q.y, q.z, size, size, size, q.color);
    }

    blocks.end();
    shadows.end();
  }

  groundColor(row, column) {
    const even = ((column + row.r) & 1) === 0;
    switch (row.type) {
      case 'road':
        return even ? this.colors.roadA : this.colors.roadB;
      case 'rail':
        return even ? this.colors.railA : this.colors.railB;
      case 'river':
        return even ? this.colors.waterA : this.colors.waterB;
      default:
        return even ? this.colors.grassA : this.colors.grassB;
    }
  }

  drawGround(row, blocks) {
    const z = -row.r;
    // Water sits lower than the banks, so a river reads as a channel without a
    // single extra shape.
    const top = row.type === 'river' ? -0.22 : 0;
    const height = 1.1;
    const y = top - height / 2;

    const centre = Math.round(this.cam.x);
    const span = this.columnSpan;

    for (let c = centre - span; c <= centre + span; c++) {
      blocks.add(c, y, z, 1.02, height, 1.02, this.groundColor(row, c));
    }
  }

  drawContents(row, blocks, shadows) {
    const z = -row.r;

    for (const prop of row.props) {
      if (prop.kind === 'tree') {
        const s = prop.scale;
        blocks.addStanding(prop.x, 0, z, 0.24, 1.0 * s, 0.24, this.colors.trunk);
        blocks.addStanding(prop.x, 1.0 * s, z, 0.94, 0.7 * s, 0.94, this.colors.leafA);
        blocks.addStanding(prop.x, 1.7 * s, z, 0.62, 0.52 * s, 0.62, this.colors.leafB);
        shadows.add(prop.x, 0.014, z, 1.05, 0.02, 1.05, this.colors.shadow);
      } else {
        blocks.addStanding(prop.x, 0, z, 0.52, 0.34, 0.52, this.colors.rock);
      }
    }

    const lane = row.lane;
    if (!lane) return;

    if (lane.kind === 'road') {
      for (const car of lane.cars) {
        const x = this.conveyorX(lane, car);
        if (x < -8 || x > 8) continue;

        blocks.addStanding(x, 0.07, z, car.length, 0.42, 0.84, car.color);
        blocks.addStanding(x, 0.49, z, car.length * 0.56, 0.3, 0.68, this.darken(car.color, 0.72));
        blocks.addStanding(x, 0.52, z + 0.32, car.length * 0.46, 0.2, 0.08, this.colors.window);
        shadows.add(x, 0.013, z, car.length * 1.04, 0.02, 0.96, this.colors.shadow);
      }
      return;
    }

    if (lane.kind === 'river') {
      for (const log of lane.logs) {
        const x = this.conveyorX(lane, log);
        if (x < -10 || x > 10) continue;

        blocks.addStanding(x, -0.05, z, log.length, 0.26, 0.9, this.colors.log);
        blocks.addStanding(x - log.length / 2 + 0.07, -0.05, z, 0.14, 0.27, 0.92, this.colors.logEnd);
        blocks.addStanding(x + log.length / 2 - 0.07, -0.05, z, 0.14, 0.27, 0.92, this.colors.logEnd);
      }
      return;
    }

    // Rail
    const phase = this.railPhase(lane);

    if (phase >= 0.74) {
      const x = this.trainX(lane, phase);
      if (x > -13 && x < 13) {
        blocks.addStanding(x, 0.03, z, lane.trainLength, 0.86, 0.9, this.colors.train);
        blocks.addStanding(x, 0.89, z, lane.trainLength * 0.94, 0.16, 0.74, this.colors.trainRoof);
        shadows.add(x, 0.014, z, lane.trainLength, 0.02, 0.98, this.colors.shadow);
      }
      return;
    }

    // Warning lamps on the line's verge, flashing before the train arrives.
    const flashing = phase >= 0.58 && Math.floor(this.time * 8) % 2 === 0;
    const lampColor = flashing ? this.colors.comb : this.colors.trainRoof;
    blocks.addStanding(X_MIN - 0.85, 0, z, 0.14, 0.62, 0.14, this.colors.trainRoof);
    blocks.addStanding(X_MAX + 0.85, 0, z, 0.14, 0.62, 0.14, this.colors.trainRoof);
    blocks.addStanding(X_MIN - 0.85, 0.62, z, 0.18, 0.16, 0.18, lampColor);
    blocks.addStanding(X_MAX + 0.85, 0.62, z, 0.18, 0.16, 0.18, lampColor);
  }

  drawPlayer(blocks, shadows) {
    const p = this.player;
    const z = -p.z;

    const hop = p.t < 1 ? Math.sin(Math.PI * p.t) : 0;
    const baseY = (p.ride ? LOG_TOP : 0) + hop * HOP_HEIGHT;

    // A little squash on the way up and stretch on the way down is what makes
    // a hop read as a hop rather than a slide.
    const squash = 1 - 0.16 * hop;
    const wide = 1 + 0.1 * hop;
    const size = PLAYER_SIZE;
    const top = baseY + size * squash;

    blocks.addStanding(p.x, baseY, z, size * wide, size * squash, size * wide, this.colors.white);

    // Eyes and beak sit on the +z face, the one turned towards the camera.
    blocks.addStanding(p.x - 0.16, baseY + 0.47, z + 0.4, 0.13, 0.17, 0.07, this.colors.eye);
    blocks.addStanding(p.x + 0.16, baseY + 0.47, z + 0.4, 0.13, 0.17, 0.07, this.colors.eye);
    blocks.addStanding(p.x, baseY + 0.35, z + 0.43, 0.2, 0.15, 0.14, this.colors.beak);

    blocks.addStanding(p.x, top - 0.05, z - 0.06, 0.32, 0.15, 0.36, this.colors.comb);
    blocks.addStanding(p.x, top + 0.1, z - 0.1, 0.2, 0.14, 0.24, this.colors.comb);

    if (!p.ride) {
      shadows.add(p.x, 0.014, z, 0.92, 0.02, 0.92, this.colors.shadow);
    }
  }

  /// A darker version of a colour, cached so the per-frame draw builds none.
  darken(color, factor) {
    if (!this._darkCache) this._darkCache = new Map();
    const key = color.getHex();
    let entry = this._darkCache.get(key);
    if (!entry) {
      entry = new THREE.Color(color).multiplyScalar(factor);
      this._darkCache.set(key, entry);
    }
    return entry;
  }

  /* ---------------------------------------------------------------- *
   * Teardown
   * ---------------------------------------------------------------- */

  dispose() {
    window.removeEventListener('keydown', this.onKeyDown);

    const canvas = this.game.renderer.domElement;
    canvas.removeEventListener('pointerdown', this.onPointerDown);
    canvas.removeEventListener('pointerup', this.onPointerUp);
    canvas.removeEventListener('pointercancel', this.onPointerCancel);
    canvas.removeEventListener('click', this.onCanvasClick);

    this.card.removeEventListener('pointerdown', this.onCardPress);
    this.card.removeEventListener('click', this.onCardPress);
    this.card.remove();
    this.scoreEl.remove();
    this.bestEl.remove();
    this._darkCache = null;
  }
}
