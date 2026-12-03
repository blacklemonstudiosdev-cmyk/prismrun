// Entry point: the renderer, the camera and the frame loop, and nothing else.
// Gameplay lives in scenes under src/scenes/.

import * as THREE from 'three';
import { SceneManager } from './scene.js';
import { GameScene } from './scenes/GameScene.js';

const stage = document.getElementById('stage');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});

// Phones report a device pixel ratio of 3, which means rendering nine times the
// pixels for a difference nobody can see and a frame rate everybody can.
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
// The sky the road is drawn against. GameScene matches its fog to this colour,
// so the far end of the world fades into the sky instead of stopping dead.
renderer.setClearColor(0x8fd8ff);
stage.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(45, 1, 0.5, 220);

// On window so the running game can be inspected from outside the module graph.
window.game = new SceneManager(renderer, camera, stage);
window.game.start(GameScene);
window.game.run();
