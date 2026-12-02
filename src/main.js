import * as THREE from 'three';
import './style.css';
import { ARENA_RADIUS, ELEMENT_ORDER, ELEMENTS } from './game/constants.js';
import { Arena } from './game/Arena.js';
import { VfxManager } from './game/VfxManager.js';
import { CameraRig } from './game/CameraRig.js';
import { Fighter } from './game/Fighter.js';
import { CombatSystem } from './game/CombatSystem.js';

const canvasRoot = document.getElementById('canvas-root');
const startOverlay = document.getElementById('start-overlay');
const elementGrid = document.getElementById('element-select-grid');
const btnStart = document.getElementById('btn-start');
const hud = document.getElementById('hud');

const playerNameEl = document.getElementById('player-name');
const playerHpTextEl = document.getElementById('player-hp-text');
const playerHpFillEl = document.getElementById('player-hp-fill');
const playerChiFillEl = document.getElementById('player-chi-fill');
const playerGuardFillEl = document.getElementById('player-guard-fill');
const playerEvadePipsEl = document.getElementById('player-evade-pips');

const targetNameEl = document.getElementById('target-name');
const targetHpTextEl = document.getElementById('target-hp-text');
const targetHpFillEl = document.getElementById('target-hp-fill');
const targetGuardFillEl = document.getElementById('target-guard-fill');
const dummyModeLabelEl = document.getElementById('dummy-mode-label');

const comboBadgeEl = document.getElementById('combo-badge');
const comboCountEl = document.getElementById('combo-count');
const calloutBannerEl = document.getElementById('callout-banner');

// Three.js Renderer & Scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
canvasRoot.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 160);

const arena = new Arena(scene);
const vfx = new VfxManager(scene);
const cameraRig = new CameraRig(camera);

let selectedElement = 'fire';
let isPlaying = false;
let comboCounter = 0;
let comboTimer = 0;
let calloutTimer = 0;
let dummyMode = 'guard'; // 'idle' | 'guard' | 'spar'
let dummyAiTimer = 0;

function showCallout(text) {
  calloutBannerEl.textContent = text;
  calloutBannerEl.classList.remove('hidden');
  calloutTimer = 1.1;
}

const combat = new CombatSystem({
  scene,
  vfx,
  cameraRig,
  onComboHit: (attacker) => {
    if (attacker === player) {
      comboCounter += 1;
      comboTimer = 1.6;
      comboCountEl.textContent = String(comboCounter);
      comboBadgeEl.classList.remove('hidden');
    }
  },
  onCallout: showCallout
});

const player = new Fighter({
  id: 'p1',
  elementId: selectedElement,
  spawnPos: new THREE.Vector3(0, 0, 10),
  scene
});

const dummy = new Fighter({
  id: 'dummy',
  elementId: 'earth',
  isDummy: true,
  spawnPos: new THREE.Vector3(0, 0, -10),
  scene
});

player.faceTarget(dummy.position);
dummy.faceTarget(player.position);

// Build element selector cards
function renderElementCards() {
  elementGrid.innerHTML = '';
  for (const id of ELEMENT_ORDER) {
    const elem = ELEMENTS[id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `element-card ${id === selectedElement ? 'selected' : ''}`;
    card.style.setProperty('--elem-color', elem.color);
    card.innerHTML = `
      <span class="elem-badge">${elem.label}</span>
      <div class="elem-char-name">${elem.fighterName}</div>
      <div class="elem-role">${elem.role}</div>
      <div class="elem-stats">
        HP ${elem.maxHp} • SPD ${elem.moveSpeed}<br/>
        ${elem.summary}
      </div>
    `;
    card.addEventListener('click', () => {
      selectedElement = id;
      player.setElement(id);
      renderElementCards();
    });
    elementGrid.appendChild(card);
  }
}
renderElementCards();

btnStart.addEventListener('click', () => {
  startOverlay.classList.add('hidden');
  hud.classList.remove('hidden');
  isPlaying = true;
});

// Input tracking (Full Keyboard)
const keys = new Set();

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
    e.preventDefault();
  }

  const wasDown = keys.has(code);
  keys.add(code);

  if (!isPlaying || wasDown) return;

  if (code === 'Space') {
    if (player.jumpsRemaining > 0 && player.hitStunTimer <= 0 && player.guardBrokenTimer <= 0) {
      player.velocity.y = player.stats.jumpForce;
      player.jumpsRemaining -= 1;
      player.isGrounded = false;
      vfx.spawnShockwave(player.position.clone().add(new THREE.Vector3(0, 0.08, 0)), player.stats.accent, 1.8);
    }
  } else if (code === 'KeyJ') {
    combat.tryMelee(player, dummy);
  } else if (code === 'KeyK') {
    combat.tryBlast(player, dummy);
  } else if (code === 'KeyL') {
    combat.tryChiDash(player, dummy);
  } else if (code === 'KeyO') {
    combat.tryEvade(player, dummy);
  } else if (code === 'KeyR') {
    resetArena();
  } else if (code === 'KeyT') {
    const modes = ['guard', 'idle', 'spar'];
    dummyMode = modes[(modes.indexOf(dummyMode) + 1) % modes.length];
    const labels = {
      guard: 'ACTIVE GUARD',
      idle: 'DIAM / PUNCHING BAG',
      spar: 'SPAR (BALAS SERANG)'
    };
    dummyModeLabelEl.textContent = labels[dummyMode];
  } else if (code === 'Digit1') switchPlayerElement('fire');
  else if (code === 'Digit2') switchPlayerElement('water');
  else if (code === 'Digit3') switchPlayerElement('earth');
  else if (code === 'Digit4') switchPlayerElement('wind');
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

function switchPlayerElement(elemId) {
  selectedElement = elemId;
  player.setElement(elemId);
  showCallout(`ELEMEN: ${ELEMENTS[elemId].label}`);
}

function resetArena() {
  player.position.set(0, 0, 10);
  dummy.position.set(0, 0, -10);
  player.resetCombatState();
  dummy.resetCombatState();
  player.faceTarget(dummy.position);
  dummy.faceTarget(player.position);
  comboCounter = 0;
  comboBadgeEl.classList.add('hidden');
  showCallout('ARENA RESET');
}

function handlePlayerMovement() {
  if (player.hitStunTimer > 0 || player.guardBrokenTimer > 0 || player.dashTimer > 0) {
    player.isMovingInput = false;
    player.isGuarding = false;
    return;
  }

  player.isGuarding = keys.has('KeyI') && player.guard > 0;

  let moveX = 0;
  let moveZ = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) moveZ += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) moveZ -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) moveX -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) moveX += 1;

  if ((moveX !== 0 || moveZ !== 0) && !player.isGuarding && player.attackTimer <= 0) {
    player.isMovingInput = true;
    // Camera-relative horizontal movement
    const camForward = new THREE.Vector3();
    camera.getWorldDirection(camForward);
    camForward.y = 0;
    camForward.normalize();

    const camRight = new THREE.Vector3().crossVectors(camForward, new THREE.Vector3(0, 1, 0)).normalize();
    const moveDir = new THREE.Vector3()
      .addScaledVector(camForward, moveZ)
      .addScaledVector(camRight, moveX)
      .normalize();

    player.velocity.x = moveDir.x * player.stats.moveSpeed;
    player.velocity.z = moveDir.z * player.stats.moveSpeed;
    player.facingAngle = Math.atan2(moveDir.x, moveDir.z);
  } else {
    player.isMovingInput = false;
    if (player.attackTimer <= 0) {
      player.faceTarget(dummy.position);
    }
  }
}

function updateDummyBehavior(dt) {
  if (dummy.hp <= 0) {
    dummy.hp = dummy.stats.maxHp;
    dummy.guard = dummy.stats.maxGuard;
    showCallout('DUMMY KO → RESPAWN');
  }

  if (dummy.hitStunTimer > 0 || dummy.guardBrokenTimer > 0) {
    dummy.isGuarding = false;
    dummy.isMovingInput = false;
    return;
  }

  dummy.faceTarget(player.position);
  const dist = dummy.position.distanceTo(player.position);

  if (dummyMode === 'idle') {
    dummy.isGuarding = false;
    dummy.isMovingInput = false;
  } else if (dummyMode === 'guard') {
    dummy.isGuarding = dist < 5.5 && dummy.guard > 10;
    dummy.isMovingInput = false;
  } else if (dummyMode === 'spar') {
    dummyAiTimer -= dt;
    dummy.isGuarding = player.attackTimer > 0 && dist < 4.0 && dummy.guard > 15;
    if (!dummy.isGuarding && dist > 3.0) {
      const dir = new THREE.Vector3().subVectors(player.position, dummy.position).setY(0).normalize();
      dummy.velocity.x = dir.x * (dummy.stats.moveSpeed * 0.75);
      dummy.velocity.z = dir.z * (dummy.stats.moveSpeed * 0.75);
      dummy.isMovingInput = true;
    } else {
      dummy.isMovingInput = false;
    }

    if (dummyAiTimer <= 0) {
      if (dist <= 3.1) {
        combat.tryMelee(dummy, player);
        dummyAiTimer = 0.75;
      } else if (dist > 6.5 && dummy.chi >= 25) {
        combat.tryBlast(dummy, player);
        dummyAiTimer = 1.4;
      } else {
        dummyAiTimer = 0.4;
      }
    }
  }

  // Keep player alive in training
  if (player.hp <= 0) {
    player.hp = player.stats.maxHp;
    showCallout('TRAINING HP RESTORED');
  }
}

function updateHud() {
  playerNameEl.textContent = `${player.stats.fighterName} (${player.stats.label})`;
  playerHpTextEl.textContent = `${Math.ceil(player.hp)} / ${player.stats.maxHp}`;
  playerHpFillEl.style.width = `${(player.hp / player.stats.maxHp) * 100}%`;
  playerChiFillEl.style.width = `${(player.chi / player.stats.maxChi) * 100}%`;
  playerGuardFillEl.style.width = `${(player.guard / player.stats.maxGuard) * 100}%`;

  playerEvadePipsEl.innerHTML = '';
  for (let i = 0; i < player.stats.maxEvades; i++) {
    const pip = document.createElement('span');
    pip.className = `evade-pip ${i < player.evadeStocks ? 'ready' : ''}`;
    playerEvadePipsEl.appendChild(pip);
  }

  targetNameEl.textContent = `DUMMY (${dummy.stats.label})`;
  targetHpTextEl.textContent = `${Math.ceil(dummy.hp)} / ${dummy.stats.maxHp}`;
  targetHpFillEl.style.width = `${(dummy.hp / dummy.stats.maxHp) * 100}%`;
  targetGuardFillEl.style.width = `${(dummy.guard / dummy.stats.maxGuard) * 100}%`;
}

// Handle fighter-to-fighter body push separation
function resolveBodySeparation(a, b) {
  const dx = b.position.x - a.position.x;
  const dz = b.position.z - a.position.z;
  const dy = Math.abs(b.position.y - a.position.y);
  const minDist = 1.25;
  const distSq = dx * dx + dz * dz;
  if (dy < 1.8 && distSq < minDist * minDist && distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const overlap = (minDist - dist) * 0.5;
    const nx = dx / dist;
    const nz = dz / dist;
    a.position.x -= nx * overlap;
    a.position.z -= nz * overlap;
    b.position.x += nx * overlap;
    b.position.z += nz * overlap;
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

let lastTime = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (comboTimer > 0) {
    comboTimer -= rawDt;
    if (comboTimer <= 0) {
      comboCounter = 0;
      comboBadgeEl.classList.add('hidden');
    }
  }

  if (calloutTimer > 0) {
    calloutTimer -= rawDt;
    if (calloutTimer <= 0) {
      calloutBannerEl.classList.add('hidden');
    }
  }

  if (combat.hitStopTimer > 0) {
    combat.hitStopTimer -= rawDt;
    vfx.update(rawDt * 0.25);
    cameraRig.update(player, dummy, rawDt);
    renderer.render(scene, camera);
    return;
  }

  if (isPlaying) {
    handlePlayerMovement();
    updateDummyBehavior(rawDt);

    const onWallBounce = (fighter, wallHitPos) => {
      vfx.spawnBurst(wallHitPos, fighter.stats.accent, 18, 11);
      cameraRig.addShake(0.45);
      showCallout('WALL BOUNCE!');
    };

    player.updatePhysics(rawDt, arena, onWallBounce);
    dummy.updatePhysics(rawDt, arena, onWallBounce);
    resolveBodySeparation(player, dummy);
    combat.updateProjectiles(rawDt);
  } else {
    // Idle orbit behind player while in start menu
    player.syncVisuals();
    dummy.syncVisuals();
  }

  arena.update(rawDt);
  vfx.update(rawDt);
  cameraRig.update(player, dummy, rawDt);
  updateHud();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
