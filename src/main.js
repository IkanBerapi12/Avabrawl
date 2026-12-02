import * as THREE from 'three';
import './style.css';
import { ELEMENT_ORDER, ELEMENTS, INPUT_BITS } from './game/constants.js';
import { Arena } from './game/Arena.js';
import { VfxManager } from './game/VfxManager.js';
import { CameraRig } from './game/CameraRig.js';
import { Fighter } from './game/Fighter.js';
import { CombatSystem } from './game/CombatSystem.js';
import { soundFx } from './game/SoundFx.js';
import { NetworkManager } from './net/NetworkManager.js';

// DOM refs
const canvasRoot = document.getElementById('canvas-root');
const nameplatesLayer = document.getElementById('nameplates-layer');
const hud = document.getElementById('hud');
const menuScreen = document.getElementById('menu-screen');
const lobbyScreen = document.getElementById('lobby-screen');
const resultOverlay = document.getElementById('result-overlay');

const inputPlayerName = document.getElementById('input-player-name');
const menuElementGrid = document.getElementById('menu-element-grid');
const btnMode1v1 = document.getElementById('btn-mode-1v1');
const btnMode2v2 = document.getElementById('btn-mode-2v2');
const btnCreateRoom = document.getElementById('btn-create-room');
const inputRoomCode = document.getElementById('input-room-code');
const btnJoinRoom = document.getElementById('btn-join-room');
const menuNetMsg = document.getElementById('menu-net-msg');
const btnSoloTraining = document.getElementById('btn-solo-training');

const lobbyRoomCodeEl = document.getElementById('lobby-room-code');
const lobbyNetStatusEl = document.getElementById('lobby-net-status');
const btnCopyInvite = document.getElementById('btn-copy-invite');
const btnLeaveLobby = document.getElementById('btn-leave-lobby');
const lobbyMode1v1 = document.getElementById('lobby-mode-1v1');
const lobbyMode2v2 = document.getElementById('lobby-mode-2v2');
const btnJoinTeamA = document.getElementById('btn-join-team-a');
const btnJoinTeamB = document.getElementById('btn-join-team-b');
const lobbyTeamAList = document.getElementById('lobby-team-a-list');
const lobbyTeamBList = document.getElementById('lobby-team-b-list');
const lobbyElementGrid = document.getElementById('lobby-element-grid');
const btnToggleReady = document.getElementById('btn-toggle-ready');
const btnStartMatch = document.getElementById('btn-start-match');
const lobbyHintEl = document.getElementById('lobby-hint');

const playerNameEl = document.getElementById('player-name');
const playerHpTextEl = document.getElementById('player-hp-text');
const playerHpFillEl = document.getElementById('player-hp-fill');
const playerChiFillEl = document.getElementById('player-chi-fill');
const playerGuardFillEl = document.getElementById('player-guard-fill');
const playerUltFillEl = document.getElementById('player-ult-fill');
const playerEvadePipsEl = document.getElementById('player-evade-pips');

const hudSkill1El = document.getElementById('hud-skill1');
const hudSkill1Name = document.getElementById('hud-skill1-name');
const hudSkill1Cd = document.getElementById('hud-skill1-cd');
const hudSkill2El = document.getElementById('hud-skill2');
const hudSkill2Name = document.getElementById('hud-skill2-name');
const hudSkill2Cd = document.getElementById('hud-skill2-cd');
const hudSkill3El = document.getElementById('hud-skill3');
const hudSkill3Name = document.getElementById('hud-skill3-name');
const hudSkill3Cd = document.getElementById('hud-skill3-cd');
const hudUltEl = document.getElementById('hud-ult');
const hudUltName = document.getElementById('hud-ult-name');
const hudUltCd = document.getElementById('hud-ult-cd');

const matchModeBadge = document.getElementById('match-mode-badge');
const teamAAliveEl = document.getElementById('team-a-alive');
const teamBAliveEl = document.getElementById('team-b-alive');
const comboBadgeEl = document.getElementById('combo-badge');
const comboCountEl = document.getElementById('combo-count');
const calloutBannerEl = document.getElementById('callout-banner');

const targetNameEl = document.getElementById('target-name');
const targetHpTextEl = document.getElementById('target-hp-text');
const targetHpFillEl = document.getElementById('target-hp-fill');
const targetGuardFillEl = document.getElementById('target-guard-fill');
const trainingOnlyHint = document.getElementById('training-only-hint');
const multiTargetHint = document.getElementById('multi-target-hint');
const dummyModeLabelEl = document.getElementById('dummy-mode-label');

const resultTitleEl = document.getElementById('result-title');
const resultSubEl = document.getElementById('result-sub');
const btnBackLobby = document.getElementById('btn-back-lobby');
const btnBackMenu = document.getElementById('btn-back-menu');

// Three.js Renderer & Scene
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
canvasRoot.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 170);

const arena = new Arena(scene);
const vfx = new VfxManager(scene);
const cameraRig = new CameraRig(camera);

// App state
let selectedElement = 'fire';
let selectedMenuMode = '1v1';
let localName = `Brawler-${Math.floor(100 + Math.random() * 899)}`;
inputPlayerName.value = localName;

let gameState = 'menu'; // 'menu' | 'lobby' | 'playing' | 'result'
let matchKind = 'solo'; // 'solo' | 'online'
let currentMatchMode = '1v1'; // '1v1' | '2v2'
let dummyMode = 'spar'; // 'spar' | 'guard' | 'idle'

let fighters = [];
let localFighter = null;
let lockedTarget = null;
const remoteInputs = new Map(); // peerId -> { bits, edgeQueue, targetId, camYaw }
const nameplateEls = new Map(); // fighterId -> DOM element

let comboCounter = 0;
let comboTimer = 0;
let calloutTimer = 0;
let netSyncAccum = 0;
let botAiTimer = 0;

function showCallout(text, color = '#38bdf8') {
  calloutBannerEl.textContent = text;
  calloutBannerEl.style.background = color;
  calloutBannerEl.classList.remove('hidden');
  calloutTimer = 1.15;
}

function handleFxEvent(evt, shouldBroadcast = true) {
  if (!evt) return;

  if (shouldBroadcast && matchKind === 'online' && net.isHost) {
    net.broadcast({ type: 'fx', event: evt });
  }

  if (evt.type === 'hit') {
    vfx.spawnBurst(new THREE.Vector3(evt.x, evt.y, evt.z), evt.color, evt.isHeavy ? 18 : 10, evt.isHeavy ? 11 : 7);
    soundFx.playHit(evt.isHeavy);
    if (evt.attackerId === localFighter?.id) {
      comboCounter += 1;
      comboTimer = 1.7;
      comboCountEl.textContent = String(comboCounter);
      comboBadgeEl.classList.remove('hidden');
      cameraRig.addShake(evt.isHeavy ? 0.35 : 0.12);
    } else if (evt.defenderId === localFighter?.id) {
      cameraRig.addShake(evt.isHeavy ? 0.35 : 0.14);
    }
    if (evt.ko) {
      soundFx.playKO();
      showCallout('K.O.!', '#ef4444');
    }
  } else if (evt.type === 'wall_bounce') {
    const pos = new THREE.Vector3(evt.x, evt.y, evt.z);
    arena.spawnWallBounceFlash(pos, evt.color);
    vfx.spawnBurst(pos, evt.color, 18, 12);
    cameraRig.addShake(0.48);
    soundFx.playWallBounce();
    showCallout('WALL BOUNCE!', '#38bdf8');
  } else if (evt.type === 'guard_break') {
    vfx.spawnShockwave(new THREE.Vector3(evt.x, evt.y, evt.z), '#ef4444', 4.2);
    cameraRig.addShake(0.45);
    soundFx.playGuardBreak();
    showCallout('GUARD BREAK!', '#ef4444');
  } else if (evt.type === 'evade') {
    vfx.spawnBurst(new THREE.Vector3(evt.oldX, evt.oldY, evt.oldZ), evt.color, 15, 9);
    soundFx.playEvade();
    showCallout('SUBSTITUTION!', '#a855f7');
  } else if (evt.type === 'dash') {
    vfx.spawnBurst(new THREE.Vector3(evt.x, evt.y, evt.z), evt.color, 10, 7);
    soundFx.playDash();
  } else if (evt.type === 'vfx_burst') {
    vfx.spawnBurst(new THREE.Vector3(evt.x, evt.y, evt.z), evt.color, evt.count || 12, evt.speed || 8);
  } else if (evt.type === 'vfx_shockwave') {
    vfx.spawnShockwave(new THREE.Vector3(evt.x, evt.y, evt.z), evt.color, evt.scale || 3);
  } else if (evt.type === 'vfx_slash') {
    vfx.spawnSlashArc(
      new THREE.Vector3(evt.x, evt.y, evt.z),
      evt.yaw,
      evt.step,
      evt.elementId,
      evt.color,
      evt.accent
    );
    soundFx.playDash();
  } else if (evt.type === 'vfx_whip') {
    vfx.spawnWaterWhip(
      new THREE.Vector3(evt.x, evt.y, evt.z),
      new THREE.Vector3(evt.fx, evt.fy, evt.fz)
    );
  } else if (evt.type === 'vfx_breath') {
    vfx.spawnBreathFlame(
      new THREE.Vector3(evt.x, evt.y, evt.z),
      new THREE.Vector3(evt.fx, evt.fy, evt.fz)
    );
  } else if (evt.type === 'vfx_lightning') {
    vfx.spawnLightningBolt(
      new THREE.Vector3(evt.x, evt.y, evt.z),
      new THREE.Vector3(evt.dx, evt.dy, evt.dz),
      28
    );
    cameraRig.addShake(0.6);
  } else if (evt.type === 'callout') {
    showCallout(evt.text, evt.color || '#38bdf8');
  } else if (evt.type === 'skill_sfx') {
    soundFx.playElementSkill(evt.elementId);
  }
}

const combat = new CombatSystem({
  scene,
  vfx,
  cameraRig,
  onEvent: (evt) => handleFxEvent(evt, true)
});

// Networking
const net = new NetworkManager({
  onStatus: (msg) => {
    menuNetMsg.textContent = msg;
    lobbyNetStatusEl.textContent = msg;
  },
  onError: (msg) => {
    menuNetMsg.textContent = msg;
    lobbyHintEl.textContent = msg;
    if (gameState !== 'menu') {
      alert(msg);
      returnToMenu();
    }
  },
  onLobbyUpdate: (lobby) => {
    if (gameState === 'menu') {
      showScreen('lobby');
    }
    renderLobby(lobby);
  },
  onMatchStart: (roster, mode) => {
    startMatchFromRoster(roster, mode, 'online');
  },
  onRemoteInput: (peerId, data) => {
    let entry = remoteInputs.get(peerId);
    if (!entry) {
      entry = { bits: 0, edgeQueue: 0, targetId: null, camYaw: 0 };
      remoteInputs.set(peerId, entry);
    }
    entry.bits = data.bits || 0;
    entry.edgeQueue |= data.edges || 0;
    if (data.targetId) entry.targetId = data.targetId;
    if (typeof data.camYaw === 'number') entry.camYaw = data.camYaw;
  },
  onStateSnapshot: (snap) => {
    applyGuestSnapshot(snap);
  },
  onRemoteFx: (evt) => {
    handleFxEvent(evt, false);
  },
  onMatchEnd: (winnerTeam) => {
    showResult(winnerTeam);
  },
  onBackToLobby: () => {
    clearArenaEntities();
    showScreen('lobby');
  },
  onPlayerLeft: (peerId) => {
    remoteInputs.delete(peerId);
    const f = fighters.find((x) => x.id === peerId);
    if (f && gameState === 'playing') {
      f.hp = 0;
      checkMatchVictory();
    }
  }
});

// UI Screen Switching
function showScreen(name) {
  gameState = name;
  menuScreen.classList.toggle('hidden', name !== 'menu');
  lobbyScreen.classList.toggle('hidden', name !== 'lobby');
  resultOverlay.classList.toggle('hidden', name !== 'result');
  hud.classList.toggle('hidden', name !== 'playing');
  nameplatesLayer.classList.toggle('hidden', name !== 'playing');
}

// Element Cards Builder
function renderElementGrid(container, onPick) {
  container.innerHTML = '';
  for (const id of ELEMENT_ORDER) {
    const elem = ELEMENTS[id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `element-card ${id === selectedElement ? 'selected' : ''}`;
    card.style.setProperty('--elem-color', elem.color);
    card.innerHTML = `
      <span class="elem-badge">${elem.label} • ${elem.style}</span>
      <div class="elem-char-name">${elem.fighterName}</div>
      <div class="elem-role">${elem.role}</div>
      <div class="elem-stats">
        <b>U:</b> ${elem.skill1Name}<br/>
        <b>H:</b> ${elem.skill2Name}<br/>
        <b>K:</b> ${elem.skill3Name}<br/>
        <b>Ult:</b> ${elem.ultName}
      </div>
    `;
    card.addEventListener('click', () => {
      soundFx.unlock();
      selectedElement = id;
      onPick(id);
      renderElementGrid(menuElementGrid, pickMenuElement);
      renderElementGrid(lobbyElementGrid, pickLobbyElement);
    });
    container.appendChild(card);
  }
}

function pickMenuElement(id) {
  selectedElement = id;
}

function pickLobbyElement(id) {
  selectedElement = id;
  net.updateLocalProfile({ elementId: id });
}

renderElementGrid(menuElementGrid, pickMenuElement);
renderElementGrid(lobbyElementGrid, pickLobbyElement);

// Menu Listeners
inputPlayerName.addEventListener('input', () => {
  localName = inputPlayerName.value.trim() || 'Brawler';
});

btnMode1v1.addEventListener('click', () => {
  selectedMenuMode = '1v1';
  btnMode1v1.classList.add('active');
  btnMode2v2.classList.remove('active');
});

btnMode2v2.addEventListener('click', () => {
  selectedMenuMode = '2v2';
  btnMode2v2.classList.add('active');
  btnMode1v1.classList.remove('active');
});

btnCreateRoom.addEventListener('click', () => {
  soundFx.unlock();
  localName = inputPlayerName.value.trim() || 'Host';
  net.createRoom(localName, selectedElement, selectedMenuMode);
});

btnJoinRoom.addEventListener('click', () => {
  soundFx.unlock();
  const code = inputRoomCode.value.trim().toUpperCase();
  if (code.length < 4) {
    menuNetMsg.textContent = 'Masukkan 4 karakter kode room!';
    return;
  }
  localName = inputPlayerName.value.trim() || 'Player';
  net.joinRoom(code, localName, selectedElement);
});

btnSoloTraining.addEventListener('click', () => {
  soundFx.unlock();
  localName = inputPlayerName.value.trim() || 'Brawler';
  const roster = [
    { id: 'local', name: localName, team: 'A', elementId: selectedElement, isBot: false },
    { id: 'bot1', name: 'Bot Terra', team: 'B', elementId: 'earth', isBot: true }
  ];
  startMatchFromRoster(roster, '1v1', 'solo');
});

// Lobby Listeners
btnCopyInvite.addEventListener('click', () => {
  const url = `${window.location.origin}${window.location.pathname}?room=${net.roomCode}`;
  navigator.clipboard?.writeText(url);
  lobbyHintEl.textContent = `Link invite disalin: ${url}`;
});

btnLeaveLobby.addEventListener('click', () => {
  returnToMenu();
});

lobbyMode1v1.addEventListener('click', () => net.setMode('1v1'));
lobbyMode2v2.addEventListener('click', () => net.setMode('2v2'));

btnJoinTeamA.addEventListener('click', () => net.updateLocalProfile({ team: 'A' }));
btnJoinTeamB.addEventListener('click', () => net.updateLocalProfile({ team: 'B' }));

btnToggleReady.addEventListener('click', () => {
  const me = net.lobby.players.find((p) => p.id === net.localId);
  net.updateLocalProfile({ ready: !me?.ready });
});

btnStartMatch.addEventListener('click', () => {
  if (!net.isHost) return;
  const teamA = net.lobby.players.filter((p) => p.team === 'A');
  const teamB = net.lobby.players.filter((p) => p.team === 'B');
  if (teamA.length === 0 || teamB.length === 0) {
    lobbyHintEl.textContent = 'Butuh minimal 1 pemain di Tim A dan 1 pemain di Tim B!';
    return;
  }
  const roster = net.lobby.players.map((p) => ({
    id: p.id,
    name: p.name,
    team: p.team,
    elementId: p.elementId,
    isBot: false
  }));
  net.broadcast({ type: 'start_match', roster, mode: net.lobby.mode });
  startMatchFromRoster(roster, net.lobby.mode, 'online');
});

btnBackLobby.addEventListener('click', () => {
  if (matchKind === 'online') {
    if (net.isHost) {
      net.broadcast({ type: 'back_to_lobby' });
      clearArenaEntities();
      showScreen('lobby');
    } else {
      lobbyHintEl.textContent = 'Menunggu Host kembali ke lobby...';
    }
  } else {
    clearArenaEntities();
    showScreen('menu');
  }
});

btnBackMenu.addEventListener('click', () => {
  returnToMenu();
});

function returnToMenu() {
  net.destroy();
  net.updateUrlRoom(null);
  clearArenaEntities();
  showScreen('menu');
}

function renderLobby(lobby) {
  lobbyRoomCodeEl.textContent = net.roomCode || '----';
  lobbyMode1v1.classList.toggle('active', lobby.mode === '1v1');
  lobbyMode2v2.classList.toggle('active', lobby.mode === '2v2');
  lobbyMode1v1.disabled = !net.isHost;
  lobbyMode2v2.disabled = !net.isHost;
  btnStartMatch.classList.toggle('hidden', !net.isHost);

  const me = lobby.players.find((p) => p.id === net.localId);
  btnToggleReady.textContent = me?.ready ? 'BATAL READY' : 'READY';

  const renderTeam = (container, teamKey) => {
    container.innerHTML = '';
    const list = lobby.players.filter((p) => p.team === teamKey);
    if (list.length === 0) {
      container.innerHTML = '<div class="net-msg">Kosong — ajak teman gabung!</div>';
      return;
    }
    for (const p of list) {
      const elem = ELEMENTS[p.elementId] || ELEMENTS.fire;
      const row = document.createElement('div');
      row.className = 'lobby-player-row';
      row.innerHTML = `
        <span><b>${p.name}</b> ${p.isHost ? '(HOST)' : ''} • <span style="color:${elem.color}">${elem.label}</span></span>
        <span class="ready-tag">${p.ready ? 'READY' : 'WAIT'}</span>
      `;
      container.appendChild(row);
    }
  };

  renderTeam(lobbyTeamAList, 'A');
  renderTeam(lobbyTeamBList, 'B');

  if (!net.isHost) {
    lobbyHintEl.textContent = 'Menunggu Host memulai pertandingan...';
  } else {
    const teamA = lobby.players.filter((p) => p.team === 'A').length;
    const teamB = lobby.players.filter((p) => p.team === 'B').length;
    lobbyHintEl.textContent =
      teamA > 0 && teamB > 0
        ? 'Semua siap! Klik MULAI PERTANDINGAN.'
        : 'Bagikan kode room atau Invite Link ke teman agar gabung di Tim B.';
  }
}

// Match Lifecycle
function clearArenaEntities() {
  for (const f of fighters) {
    f.dispose();
  }
  fighters = [];
  localFighter = null;
  lockedTarget = null;
  remoteInputs.clear();
  combat.clearAll();
  nameplatesLayer.innerHTML = '';
  nameplateEls.clear();
}

function startMatchFromRoster(roster, mode, kind) {
  clearArenaEntities();
  matchKind = kind;
  currentMatchMode = mode;
  comboCounter = 0;
  comboBadgeEl.classList.add('hidden');

  const teamASlots = [new THREE.Vector3(-4, 0, 11), new THREE.Vector3(4, 0, 11)];
  const teamBSlots = [new THREE.Vector3(4, 0, -11), new THREE.Vector3(-4, 0, -11)];
  let idxA = 0;
  let idxB = 0;

  for (const entry of roster) {
    const spawn =
      entry.team === 'A'
        ? teamASlots[idxA++ % teamASlots.length]
        : teamBSlots[idxB++ % teamBSlots.length];

    const f = new Fighter({
      id: entry.id,
      displayName: entry.name,
      team: entry.team,
      elementId: entry.elementId,
      isBot: !!entry.isBot,
      spawnPos: spawn,
      scene
    });
    fighters.push(f);

    // Create floating nameplate
    const np = document.createElement('div');
    np.className = 'nameplate';
    np.innerHTML = `
      <span class="np-lock hidden">▼ TARGET</span>
      <span class="np-label ${entry.team === 'A' ? 'team-a' : 'team-b'}">${entry.name} (${ELEMENTS[entry.elementId].label})</span>
      <div class="np-bar"><div class="np-fill"></div></div>
    `;
    nameplatesLayer.appendChild(np);
    nameplateEls.set(f.id, np);
  }

  const localId = kind === 'online' ? net.localId : 'local';
  localFighter = fighters.find((f) => f.id === localId) || fighters[0];
  lockedTarget = pickDefaultEnemy(localFighter);

  if (localFighter && lockedTarget) {
    localFighter.faceTarget(lockedTarget.position);
  }

  matchModeBadge.textContent =
    kind === 'solo' ? 'SOLO TRAINING • VS AI' : `ONLINE • ${mode.toUpperCase()} (${net.roomCode})`;
  trainingOnlyHint.classList.toggle('hidden', kind !== 'solo');
  multiTargetHint.classList.toggle('hidden', kind === 'solo' || mode !== '2v2');
  btnBackLobby.textContent = kind === 'online' ? 'KEMBALI KE LOBBY' : 'MAIN LAGI';

  showScreen('playing');
  showCallout('FIGHT!', '#22c55e');
}

function pickDefaultEnemy(forFighter) {
  if (!forFighter) return null;
  return fighters.find((f) => f.isAlive() && f.team !== forFighter.team) || null;
}

function cycleLockedTarget() {
  if (!localFighter) return;
  const enemies = fighters.filter((f) => f.isAlive() && f.team !== localFighter.team);
  if (enemies.length === 0) {
    lockedTarget = null;
    return;
  }
  const idx = enemies.indexOf(lockedTarget);
  lockedTarget = enemies[(idx + 1) % enemies.length];
  showCallout(`TARGET: ${lockedTarget.displayName}`, '#fde047');
}

function showResult(winnerTeam) {
  showScreen('result');
  const myTeam = localFighter?.team || 'A';
  const isWinner = winnerTeam === myTeam;
  resultTitleEl.textContent = `TIM ${winnerTeam} MENANG!`;
  resultSubEl.textContent = isWinner
    ? 'Kemenangan mutlak di Elemental Arena!'
    : 'Tim lawan berhasil menjatuhkan seluruh tim kamu.';
  btnBackLobby.classList.toggle('hidden', matchKind === 'online' && !net.isHost);
}

function checkMatchVictory() {
  if (gameState !== 'playing') return;
  const aliveA = fighters.filter((f) => f.team === 'A' && f.isAlive()).length;
  const aliveB = fighters.filter((f) => f.team === 'B' && f.isAlive()).length;

  if (matchKind === 'solo') {
    // In solo mode, respawn fallen fighter after brief notice so player can keep practicing
    const bot = fighters.find((f) => f.isBot);
    if (bot && !bot.isAlive()) {
      bot.resetCombatState();
      bot.position.set(0, 0, -10);
      showCallout('BOT RESPAWN', '#38bdf8');
    }
    if (localFighter && !localFighter.isAlive()) {
      localFighter.hp = localFighter.stats.maxHp;
      showCallout('HP RESTORED', '#22c55e');
    }
    return;
  }

  if (aliveA === 0 || aliveB === 0) {
    const winnerTeam = aliveA > 0 ? 'A' : 'B';
    if (net.isHost) {
      net.broadcast({ type: 'match_end', winnerTeam });
    }
    showResult(winnerTeam);
  }
}

// Keyboard Input Collection
const keys = new Set();
let localEdgeBits = 0;

window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code)) {
    e.preventDefault();
  }
  if (gameState !== 'playing') return;

  const wasDown = keys.has(code);
  keys.add(code);
  if (wasDown) return;

  soundFx.unlock();

  if (code === 'Space') localEdgeBits |= INPUT_BITS.JUMP;
  else if (code === 'KeyJ') localEdgeBits |= INPUT_BITS.MELEE;
  else if (code === 'KeyK') localEdgeBits |= INPUT_BITS.SKILL3;
  else if (code === 'KeyL') localEdgeBits |= INPUT_BITS.DASH;
  else if (code === 'KeyO') localEdgeBits |= INPUT_BITS.EVADE;
  else if (code === 'KeyU') localEdgeBits |= INPUT_BITS.SKILL1;
  else if (code === 'KeyH') localEdgeBits |= INPUT_BITS.SKILL2;
  else if (code === 'Enter') localEdgeBits |= INPUT_BITS.ULT;
  else if (code === 'Tab') cycleLockedTarget();
  else if (matchKind === 'solo') {
    if (code === 'KeyT') {
      const modes = ['spar', 'guard', 'idle'];
      dummyMode = modes[(modes.indexOf(dummyMode) + 1) % modes.length];
      const labels = { spar: 'SPAR AI', guard: 'ACTIVE GUARD', idle: 'DIAM' };
      dummyModeLabelEl.textContent = labels[dummyMode];
    } else if (code === 'KeyR') {
      for (const f of fighters) f.resetCombatState();
      fighters[0]?.position.set(0, 0, 10);
      fighters[1]?.position.set(0, 0, -10);
      combat.clearAll();
      showCallout('ARENA RESET', '#38bdf8');
    } else if (code === 'Digit1') switchSoloElement('water');
    else if (code === 'Digit2') switchSoloElement('earth');
    else if (code === 'Digit3') switchSoloElement('fire');
    else if (code === 'Digit4') switchSoloElement('wind');
  }
});

window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
});

function switchSoloElement(elemId) {
  if (!localFighter) return;
  localFighter.setElement(elemId);
  localFighter.resetCombatState();
  showCallout(`ELEMEN: ${ELEMENTS[elemId].label}`, ELEMENTS[elemId].color);
}

function getLocalInputBits() {
  let bits = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) bits |= INPUT_BITS.UP;
  if (keys.has('KeyS') || keys.has('ArrowDown')) bits |= INPUT_BITS.DOWN;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) bits |= INPUT_BITS.LEFT;
  if (keys.has('KeyD') || keys.has('ArrowRight')) bits |= INPUT_BITS.RIGHT;
  if (keys.has('KeyI')) bits |= INPUT_BITS.GUARD;
  return bits;
}

function getCameraYaw() {
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  return Math.atan2(dir.x, dir.z);
}

function applyFighterControls(fighter, bits, edges, target, camYaw) {
  if (!fighter || !fighter.isAlive()) return;

  let moveZ = 0;
  let moveX = 0;
  if (bits & INPUT_BITS.UP) moveZ += 1;
  if (bits & INPUT_BITS.DOWN) moveZ -= 1;
  if (bits & INPUT_BITS.LEFT) moveX -= 1;
  if (bits & INPUT_BITS.RIGHT) moveX += 1;

  let moveDir = null;
  if (moveX !== 0 || moveZ !== 0) {
    const camForward = new THREE.Vector3(Math.sin(camYaw), 0, Math.cos(camYaw));
    const camRight = new THREE.Vector3().crossVectors(camForward, new THREE.Vector3(0, 1, 0)).normalize();
    moveDir = new THREE.Vector3()
      .addScaledVector(camForward, moveZ)
      .addScaledVector(camRight, moveX)
      .normalize();
  }

  if (edges & INPUT_BITS.EVADE) {
    combat.tryEvade(fighter, target, moveDir);
  }

  if (fighter.hitStunTimer > 0 || fighter.guardBrokenTimer > 0 || fighter.dashTimer > 0) {
    fighter.isMovingInput = false;
    fighter.isGuarding = false;
    return;
  }

  fighter.isGuarding = Boolean(bits & INPUT_BITS.GUARD) && fighter.guard > 0;

  if (moveDir && !fighter.isGuarding && fighter.attackTimer <= 0) {
    fighter.isMovingInput = true;
    const spd = fighter.getEffectiveMoveSpeed();
    fighter.velocity.x = moveDir.x * spd;
    fighter.velocity.z = moveDir.z * spd;
    fighter.facingAngle = Math.atan2(moveDir.x, moveDir.z);
  } else {
    fighter.isMovingInput = false;
    if (fighter.attackTimer <= 0 && target && target.isAlive()) {
      fighter.faceTarget(target.position);
    }
  }

  if (edges & INPUT_BITS.JUMP) combat.tryJump(fighter);
  if (edges & INPUT_BITS.MELEE) combat.tryMelee(fighter, target, fighters);
  if (edges & INPUT_BITS.DASH) combat.tryChiDash(fighter, target);
  if (edges & INPUT_BITS.SKILL1) combat.trySkill1(fighter, target, fighters);
  if (edges & INPUT_BITS.SKILL2) combat.trySkill2(fighter, target, fighters);
  if (edges & INPUT_BITS.SKILL3) combat.trySkill3(fighter, target, fighters);
  if (edges & INPUT_BITS.ULT) combat.tryUltimate(fighter, target, fighters);
}

function updateSoloBot(bot, target, dt) {
  if (!bot.isAlive() || !target || !target.isAlive()) return;
  if (bot.hitStunTimer > 0 || bot.guardBrokenTimer > 0) {
    bot.isGuarding = false;
    bot.isMovingInput = false;
    return;
  }
  bot.faceTarget(target.position);
  const dist = bot.position.distanceTo(target.position);

  if (dummyMode === 'idle') {
    bot.isGuarding = false;
    bot.isMovingInput = false;
  } else if (dummyMode === 'guard') {
    bot.isGuarding = dist < 5.5 && bot.guard > 10;
    bot.isMovingInput = false;
  } else {
    botAiTimer -= dt;
    bot.isGuarding = target.attackTimer > 0 && dist < 4.0 && bot.guard > 20;
    if (!bot.isGuarding && dist > 3.2) {
      const dir = new THREE.Vector3().subVectors(target.position, bot.position).setY(0).normalize();
      const spd = bot.getEffectiveMoveSpeed() * 0.78;
      bot.velocity.x = dir.x * spd;
      bot.velocity.z = dir.z * spd;
      bot.isMovingInput = true;
    } else {
      bot.isMovingInput = false;
    }

    if (botAiTimer <= 0) {
      if (dist <= 3.3) {
        combat.tryMelee(bot, target, fighters);
        botAiTimer = 0.7;
      } else if (dist < 6.5 && bot.skill1Cd <= 0 && bot.chi >= bot.stats.skill1Cost) {
        combat.trySkill1(bot, target, fighters);
        botAiTimer = 1.1;
      } else if (dist > 6.5 && bot.skill2Cd <= 0 && bot.chi >= bot.stats.skill2Cost) {
        combat.trySkill2(bot, target, fighters);
        botAiTimer = 1.3;
      } else if (bot.skill3Cd <= 0 && bot.chi >= bot.stats.skill3Cost) {
        combat.trySkill3(bot, target, fighters);
        botAiTimer = 1.3;
      } else {
        botAiTimer = 0.45;
      }
    }
  }
}

function resolveBodySeparations() {
  for (let i = 0; i < fighters.length; i++) {
    const a = fighters[i];
    if (!a.isAlive()) continue;
    for (let j = i + 1; j < fighters.length; j++) {
      const b = fighters[j];
      if (!b.isAlive()) continue;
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
  }
}

// Network State Serialization (Host -> Guests)
function broadcastHostSnapshot() {
  const fSnap = fighters.map((f) => ({
    id: f.id,
    x: +f.position.x.toFixed(2),
    y: +f.position.y.toFixed(2),
    z: +f.position.z.toFixed(2),
    ry: +f.facingAngle.toFixed(2),
    hp: +f.hp.toFixed(1),
    chi: +f.chi.toFixed(1),
    gd: +f.guard.toFixed(1),
    ult: Math.floor(f.ultCharge),
    ev: f.evadeStocks,
    s1: +f.skill1Cd.toFixed(1),
    s2: +f.skill2Cd.toFixed(1),
    s3: +f.skill3Cd.toFixed(1),
    vx: +f.velocity.x.toFixed(1),
    vz: +f.velocity.z.toFixed(1),
    grd: f.isGuarding ? 1 : 0,
    hov: f.isHovering ? 1 : 0,
    atk: f.attackTimer > 0 ? 1 : 0,
    cs: f.comboStep,
    dsh: f.dashTimer > 0 ? 1 : 0,
    stn: f.hitStunTimer > 0 ? 1 : 0,
    gb: f.guardBrokenTimer > 0 ? 1 : 0,
    sa: f.superArmorTimer > 0 ? 1 : 0,
    brn: f.burnTimer > 0 ? 1 : 0,
    slw: f.slowTimer > 0 ? 1 : 0,
    ra: f.rockArmorTimer > 0 ? 1 : 0,
    sc: f.airScooterTimer > 0 ? 1 : 0,
    bl: f.bloodbentTimer > 0 ? 1 : 0,
    ax: f.asphyxiateTimer > 0 ? 1 : 0
  }));

  const pSnap = combat.platforms.map((p) => ({
    id: p.id,
    x: +p.position.x.toFixed(2),
    y: +p.position.y.toFixed(2),
    z: +p.position.z.toFixed(2),
    ry: +p.mesh.rotation.y.toFixed(2),
    st: p.state
  }));

  const vSnap = combat.vortices.map((v) => ({
    id: v.id,
    x: +v.position.x.toFixed(2),
    z: +v.position.z.toFixed(2),
    ry: +v.mesh.rotation.y.toFixed(2),
    c: v.color
  }));

  const hSnap = combat.hazards.map((h) => ({
    id: h.id,
    k: h.kind,
    x: +h.position.x.toFixed(2),
    y: +h.position.y.toFixed(2),
    z: +h.position.z.toFixed(2),
    dx: +h.dir.x.toFixed(2),
    dy: +h.dir.y.toFixed(2),
    dz: +h.dir.z.toFixed(2),
    r: h.radius,
    c: h.color
  }));

  const projSnap = combat.projectiles.map((pr) => ({
    id: pr.id,
    x: +pr.mesh.position.x.toFixed(2),
    y: +pr.mesh.position.y.toFixed(2),
    z: +pr.mesh.position.z.toFixed(2),
    vx: +pr.vel.x.toFixed(1),
    vy: +pr.vel.y.toFixed(1),
    vz: +pr.vel.z.toFixed(1),
    r: pr.radius,
    c: pr.color,
    sh: pr.shape
  }));

  net.broadcast({
    type: 'state',
    fighters: fSnap,
    platforms: pSnap,
    vortices: vSnap,
    hazards: hSnap,
    projectiles: projSnap
  });
}

function applyGuestSnapshot(snap) {
  if (!snap || !snap.fighters) return;
  for (const s of snap.fighters) {
    const f = fighters.find((x) => x.id === s.id);
    if (!f) continue;
    f.netTargetPos.set(s.x, s.y, s.z);
    f.netTargetYaw = s.ry;
    if (s.hp < f.hp - 0.5) f.hitFlashTimer = 0.12;
    f.hp = s.hp;
    f.chi = s.chi;
    f.guard = s.gd;
    f.ultCharge = s.ult;
    f.evadeStocks = s.ev;
    f.skill1Cd = s.s1;
    f.skill2Cd = s.s2;
    f.skill3Cd = s.s3 || 0;
    f.velocity.set(s.vx, 0, s.vz);
    f.isGuarding = !!s.grd;
    f.isHovering = !!s.hov;
    f.attackTimer = s.atk ? 0.1 : 0;
    if (s.cs !== undefined) f.comboStep = s.cs;
    f.dashTimer = s.dsh ? 0.1 : 0;
    f.hitStunTimer = s.stn ? 0.1 : 0;
    f.guardBrokenTimer = s.gb ? 0.1 : 0;
    f.superArmorTimer = s.sa ? 0.1 : 0;
    f.burnTimer = s.brn ? 0.1 : 0;
    f.slowTimer = s.slw ? 0.1 : 0;
    f.rockArmorTimer = s.ra ? 0.1 : 0;
    f.airScooterTimer = s.sc ? 0.1 : 0;
    f.bloodbentTimer = s.bl ? 0.1 : 0;
    f.asphyxiateTimer = s.ax ? 0.1 : 0;
  }
  combat.syncGuestObjects(snap);
}

// HUD & Overhead Nameplates
function updateHudAndNameplates() {
  if (!localFighter) return;

  if (!lockedTarget || !lockedTarget.isAlive()) {
    lockedTarget = pickDefaultEnemy(localFighter);
  }

  const s = localFighter.stats;
  playerNameEl.textContent = `${localFighter.displayName} • ${s.label}`;
  playerHpTextEl.textContent = `${Math.ceil(localFighter.hp)} / ${s.maxHp}`;
  playerHpFillEl.style.width = `${(localFighter.hp / s.maxHp) * 100}%`;
  playerChiFillEl.style.width = `${(localFighter.chi / s.maxChi) * 100}%`;
  playerGuardFillEl.style.width = `${(localFighter.guard / s.maxGuard) * 100}%`;
  playerUltFillEl.style.width = `${Math.min(100, localFighter.ultCharge)}%`;

  hudSkill1Name.textContent = s.skill1Name;
  hudSkill1Cd.textContent = localFighter.skill1Cd > 0 ? `${localFighter.skill1Cd.toFixed(1)}s` : 'READY';
  hudSkill1Cd.classList.toggle('cooling', localFighter.skill1Cd > 0);
  hudSkill1El.classList.toggle('ready', localFighter.skill1Cd <= 0 && localFighter.chi >= s.skill1Cost);

  hudSkill2Name.textContent = s.skill2Name;
  hudSkill2Cd.textContent = localFighter.skill2Cd > 0 ? `${localFighter.skill2Cd.toFixed(1)}s` : 'READY';
  hudSkill2Cd.classList.toggle('cooling', localFighter.skill2Cd > 0);
  hudSkill2El.classList.toggle('ready', localFighter.skill2Cd <= 0 && localFighter.chi >= s.skill2Cost);

  hudSkill3Name.textContent = s.skill3Name;
  hudSkill3Cd.textContent = localFighter.skill3Cd > 0 ? `${localFighter.skill3Cd.toFixed(1)}s` : 'READY';
  hudSkill3Cd.classList.toggle('cooling', localFighter.skill3Cd > 0);
  hudSkill3El.classList.toggle('ready', localFighter.skill3Cd <= 0 && localFighter.chi >= s.skill3Cost);

  hudUltName.textContent = s.ultName;
  hudUltCd.textContent = localFighter.ultCharge >= 100 ? 'READY!' : `${Math.floor(localFighter.ultCharge)}%`;
  hudUltEl.classList.toggle('ready', localFighter.ultCharge >= 100);

  playerEvadePipsEl.innerHTML = '';
  for (let i = 0; i < s.maxEvades; i++) {
    const pip = document.createElement('span');
    pip.className = `evade-pip ${i < localFighter.evadeStocks ? 'ready' : ''}`;
    playerEvadePipsEl.appendChild(pip);
  }

  const aliveA = fighters.filter((f) => f.team === 'A' && f.isAlive()).length;
  const aliveB = fighters.filter((f) => f.team === 'B' && f.isAlive()).length;
  teamAAliveEl.textContent = String(aliveA);
  teamBAliveEl.textContent = String(aliveB);

  if (lockedTarget) {
    targetNameEl.textContent = `${lockedTarget.displayName} • ${lockedTarget.stats.label}`;
    targetHpTextEl.textContent = `${Math.ceil(lockedTarget.hp)} / ${lockedTarget.stats.maxHp}`;
    targetHpFillEl.style.width = `${(lockedTarget.hp / lockedTarget.stats.maxHp) * 100}%`;
    targetGuardFillEl.style.width = `${(lockedTarget.guard / lockedTarget.stats.maxGuard) * 100}%`;
  }

  // Project 3D overhead nameplates
  const width = window.innerWidth;
  const height = window.innerHeight;
  for (const f of fighters) {
    const np = nameplateEls.get(f.id);
    if (!np) continue;
    if (!f.isAlive() || f === localFighter) {
      np.style.display = 'none';
      continue;
    }

    const headPos = f.position.clone().add(new THREE.Vector3(0, 2.95, 0));
    headPos.project(camera);
    if (headPos.z > 1) {
      np.style.display = 'none';
      continue;
    }
    np.style.display = 'flex';
    np.style.left = `${(headPos.x * 0.5 + 0.5) * width}px`;
    np.style.top = `${(-headPos.y * 0.5 + 0.5) * height}px`;

    const fill = np.querySelector('.np-fill');
    fill.style.width = `${(f.hp / f.stats.maxHp) * 100}%`;
    fill.classList.toggle('enemy', f.team !== localFighter.team);
    np.querySelector('.np-lock').classList.toggle('hidden', f !== lockedTarget);
  }
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Auto-fill ?room=XXXX from Invite Link
const urlParams = new URLSearchParams(window.location.search);
const roomParam = urlParams.get('room');
if (roomParam) {
  inputRoomCode.value = roomParam.toUpperCase().slice(0, 4);
  menuNetMsg.textContent = `Kode room ${inputRoomCode.value} terdeteksi! Klik JOIN ROOM untuk gabung.`;
}

// Main Loop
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

  if (gameState === 'playing') {
    const isAuthoritative = matchKind === 'solo' || net.isHost;

    if (isAuthoritative) {
      if (combat.hitStopTimer > 0) {
        combat.hitStopTimer -= rawDt;
      } else {
        // 1. Local fighter controls
        const bits = getLocalInputBits();
        const edges = localEdgeBits;
        localEdgeBits = 0;
        applyFighterControls(localFighter, bits, edges, lockedTarget, getCameraYaw());

        // 2. Remote guests or Solo Bot
        for (const f of fighters) {
          if (f === localFighter || !f.isAlive()) continue;
          if (f.isBot) {
            updateSoloBot(f, localFighter, rawDt);
          } else {
            const ri = remoteInputs.get(f.id);
            if (ri) {
              const rTarget = fighters.find((x) => x.id === ri.targetId && x.isAlive()) || pickDefaultEnemy(f);
              applyFighterControls(f, ri.bits, ri.edgeQueue, rTarget, ri.camYaw);
              ri.edgeQueue = 0;
            }
          }
        }

        // 3. Physics + Wall Bounce + Combat
        for (const f of fighters) {
          f.updatePhysics(rawDt, arena, combat.platforms, (bouncedFighter, wallPos) => {
            handleFxEvent(
              {
                type: 'wall_bounce',
                x: wallPos.x,
                y: wallPos.y,
                z: wallPos.z,
                color: bouncedFighter.stats.accent
              },
              true
            );
          });
        }
        resolveBodySeparations();
        combat.updateAuthoritative(rawDt, fighters);
        checkMatchVictory();
      }

      // Broadcast snapshot ~25Hz to guests
      if (matchKind === 'online') {
        netSyncAccum += rawDt;
        if (netSyncAccum >= 0.04) {
          netSyncAccum = 0;
          broadcastHostSnapshot();
        }
      }
    } else {
      // Guest client: send inputs & interpolate fighters
      netSyncAccum += rawDt;
      const bits = getLocalInputBits();
      if (localEdgeBits !== 0 || netSyncAccum >= 0.033) {
        netSyncAccum = 0;
        net.sendGuestInput({
          type: 'input',
          bits,
          edges: localEdgeBits,
          targetId: lockedTarget?.id || null,
          camYaw: getCameraYaw()
        });
        localEdgeBits = 0;
      }
      for (const f of fighters) {
        f.interpolateGuest(rawDt);
      }
    }

    // Camera follows localFighter (or surviving ally if knocked out!)
    const camSubject = localFighter?.isAlive()
      ? localFighter
      : fighters.find((f) => f.team === localFighter?.team && f.isAlive()) || localFighter;
    const camTarget = lockedTarget?.isAlive() ? lockedTarget : pickDefaultEnemy(camSubject);
    cameraRig.update(camSubject, camTarget, rawDt);
    updateHudAndNameplates();
  } else {
    // Gentle orbit camera in background while in Menu / Lobby
    const angle = now * 0.00025;
    camera.position.set(Math.cos(angle) * 24, 11, Math.sin(angle) * 24);
    camera.lookAt(0, 1.5, 0);
  }

  arena.update(rawDt);
  vfx.update(rawDt);
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
