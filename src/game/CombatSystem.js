import * as THREE from 'three';
import { ARENA_RADIUS } from './constants.js';

let nextObjId = 1;

export class CombatSystem {
  constructor({ scene, vfx, cameraRig, onEvent }) {
    this.scene = scene;
    this.vfx = vfx;
    this.cameraRig = cameraRig;
    this.onEvent = onEvent; // ({ type, ... }) used for local FX + broadcasting to guests

    this.projectiles = [];
    this.platforms = []; // Earth stone platforms (standable + pushable!)
    this.vortices = []; // Fire tornadoes & Ultimates
    this.hitStopTimer = 0;
  }

  emitEvent(evt) {
    if (this.onEvent) this.onEvent(evt);
  }

  clearAll() {
    for (const p of this.projectiles) {
      this.scene.remove(p.mesh);
    }
    this.projectiles = [];

    for (const pl of this.platforms) {
      this.scene.remove(pl.mesh);
    }
    this.platforms = [];

    for (const v of this.vortices) {
      this.scene.remove(v.mesh);
    }
    this.vortices = [];
  }

  getEnemies(attacker, allFighters) {
    return allFighters.filter((f) => f.isAlive() && f.team !== attacker.team);
  }

  getAllies(fighter, allFighters) {
    return allFighters.filter((f) => f.isAlive() && f.team === fighter.team);
  }

  tryJump(fighter) {
    if (!fighter.isAlive() || fighter.hitStunTimer > 0 || fighter.guardBrokenTimer > 0) return;

    // Wind special: pressing Jump while airborne activates Sky Hover!
    if (fighter.elementId === 'wind' && !fighter.isGrounded && fighter.jumpsRemaining <= 1) {
      fighter.isHovering = !fighter.isHovering;
      if (fighter.isHovering) {
        fighter.velocity.y = Math.max(2.0, fighter.velocity.y);
        this.emitEvent({
          type: 'vfx_shockwave',
          x: fighter.position.x,
          y: fighter.position.y + 0.1,
          z: fighter.position.z,
          color: '#e0f2fe',
          scale: 2.2
        });
      }
      return;
    }

    if (fighter.jumpsRemaining > 0) {
      fighter.velocity.y = fighter.stats.jumpForce;
      fighter.jumpsRemaining -= 1;
      fighter.isGrounded = false;
      fighter.isHovering = false;
      this.emitEvent({
        type: 'vfx_shockwave',
        x: fighter.position.x,
        y: fighter.position.y + 0.08,
        z: fighter.position.z,
        color: fighter.stats.accent,
        scale: 1.8
      });
    }
  }

  tryMelee(attacker, primaryTarget, allFighters) {
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.attackCooldown > 0 ||
      attacker.isGuarding
    ) {
      return;
    }

    if (primaryTarget && primaryTarget.isAlive()) {
      attacker.faceTarget(primaryTarget.position);
    }
    attacker.comboStep = (attacker.comboStep % 3) + 1;
    attacker.comboResetTimer = 1.05;
    attacker.attackTimer = 0.22;
    attacker.attackCooldown = attacker.comboStep === 3 ? 0.44 : 0.23;

    const forward = attacker.getForwardVector();
    attacker.velocity.x = forward.x * 10.5;
    attacker.velocity.z = forward.z * 10.5;

    // Earth special interaction: hitting a placed stone platform launches it toward enemy!
    if (attacker.elementId === 'earth') {
      for (const pl of this.platforms) {
        if (pl.state === 'placed' && attacker.position.distanceTo(pl.position) <= 4.3) {
          this.launchPlatform(pl, attacker, primaryTarget);
          break;
        }
      }
    }

    // Wind aerial slash bonus: fires short air crescent when hovering!
    if (attacker.elementId === 'wind' && attacker.isHovering) {
      this.spawnProjectile({
        owner: attacker,
        target: primaryTarget,
        origin: attacker.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
        dir: this.aimDirection(attacker, primaryTarget),
        speed: 30,
        damage: 6.5,
        radius: 0.75,
        color: '#e0f2fe',
        shape: 'crescent',
        life: 0.55,
        knockSpeed: 10
      });
    }

    // Melee hit check against all enemy fighters in front/range
    const enemies = this.getEnemies(attacker, allFighters);
    for (const def of enemies) {
      const dist = attacker.position.distanceTo(def.position);
      if (dist <= 3.45 && Math.abs(attacker.position.y - def.position.y) <= 2.6) {
        const isFinisher = attacker.comboStep === 3;
        const dmg = attacker.stats.attackDamage * (isFinisher ? 1.55 : 1);
        const knockSpeed = isFinisher ? 21.5 : 5.5;
        const knockUp = isFinisher ? 5.6 : 1.5;

        this.applyHit({
          attacker,
          defender: def,
          damage: dmg,
          guardDrain: isFinisher ? 36 : 16,
          knockDir: forward,
          knockSpeed,
          knockUp,
          hitStun: isFinisher ? 0.56 : 0.3,
          isHeavy: isFinisher
        });
      }
    }
  }

  tryChiDash(attacker, target) {
    const cost = 18;
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.chi < cost ||
      attacker.dashTimer > 0
    ) {
      return;
    }

    attacker.chi -= cost;
    attacker.dashTimer = 0.24;
    attacker.isGuarding = false;
    if (target && target.isAlive()) attacker.faceTarget(target.position);

    const dir =
      target && target.isAlive()
        ? new THREE.Vector3().subVectors(target.position, attacker.position)
        : attacker.getForwardVector();
    dir.y = 0;
    if (dir.lengthSq() > 0.01) dir.normalize();
    else dir.copy(attacker.getForwardVector());

    attacker.velocity.x = dir.x * attacker.stats.dashSpeed;
    attacker.velocity.z = dir.z * attacker.stats.dashSpeed;

    this.emitEvent({
      type: 'dash',
      x: attacker.position.x,
      y: attacker.position.y + 1.1,
      z: attacker.position.z,
      color: attacker.stats.color
    });
  }

  tryEvade(defender, primaryTarget, moveDir = null) {
    if (!defender.isAlive() || defender.evadeStocks <= 0 || defender.guardBrokenTimer > 0) return false;
    if (defender.hitStunTimer <= 0 && defender.attackTimer > 0) return false;

    defender.evadeStocks -= 1;
    defender.hitStunTimer = 0;
    defender.invulnTimer = 0.45;
    defender.velocity.set(0, 0, 0);

    this.emitEvent({
      type: 'evade',
      oldX: defender.position.x,
      oldY: defender.position.y + 1.2,
      oldZ: defender.position.z,
      color: defender.stats.accent
    });

    if (moveDir && moveDir.lengthSq() > 0.01) {
      const evadeDist = 6.8;
      defender.position.addScaledVector(moveDir, evadeDist);
      this.clampInsideArena(defender.position, 1.0);
      if (primaryTarget && primaryTarget.isAlive()) {
        defender.faceTarget(primaryTarget.position);
      } else {
        defender.facingAngle = Math.atan2(moveDir.x, moveDir.z);
      }
    } else if (primaryTarget && primaryTarget.isAlive()) {
      const behind = primaryTarget.getForwardVector().multiplyScalar(-2.8);
      defender.position.copy(primaryTarget.position).add(behind);
      defender.position.y = Math.max(0, primaryTarget.position.y);
      this.clampInsideArena(defender.position, 1.0);
      defender.faceTarget(primaryTarget.position);
    }

    this.emitEvent({
      type: 'vfx_shockwave',
      x: defender.position.x,
      y: defender.position.y + 0.15,
      z: defender.position.z,
      color: defender.stats.color,
      scale: 2.6
    });
    return true;
  }

  tryBlast(attacker, target) {
    const cost = 18;
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.attackCooldown > 0 ||
      attacker.chi < cost
    ) {
      return;
    }

    attacker.chi -= cost;
    attacker.attackCooldown = 0.42;
    attacker.attackTimer = 0.2;
    if (target && target.isAlive()) attacker.faceTarget(target.position);

    const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    const dir = this.aimDirection(attacker, target);

    this.spawnProjectile({
      owner: attacker,
      target,
      origin,
      dir,
      speed: 28,
      damage: attacker.stats.blastDamage,
      radius: 0.48,
      color: attacker.stats.accent,
      shape: 'sphere',
      life: 1.4,
      knockSpeed: 15
    });
  }

  // ========= ELEMENTAL SPECIALIZATIONS (SKILL 1, SKILL 2, ULTIMATE) =========

  trySkill1(attacker, target, allFighters) {
    const s = attacker.stats;
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.skill1Cd > 0 ||
      attacker.chi < s.skill1Cost
    ) {
      return;
    }

    attacker.chi -= s.skill1Cost;
    attacker.skill1Cd = s.skill1Cd;
    if (target && target.isAlive()) attacker.faceTarget(target.position);
    this.emitEvent({ type: 'skill_sfx', elementId: attacker.elementId });

    if (attacker.elementId === 'earth') {
      // TANAH SKILL 1: Munculkan Platform Batu di depan (bisa diinjak atau dipukul meluncur!)
      const forward = attacker.getForwardVector();
      const spawnPos = attacker.position.clone().addScaledVector(forward, 3.2);
      spawnPos.y = Math.max(0, attacker.position.y);
      this.clampInsideArena(spawnPos, 2.2);
      this.spawnEarthPlatform(attacker, spawnPos);
    } else if (attacker.elementId === 'fire') {
      // API SKILL 1: Semburan Api beruntun (Flame Breath)
      attacker.flameBreathTimer = 0.72;
      attacker.attackTimer = 0.72;
      this.emitEvent({
        type: 'callout',
        text: 'SEMBURAN API!',
        color: '#ff5722'
      });
    } else if (attacker.elementId === 'water') {
      // AIR SKILL 1: Rentetan Peluru-Peluru Air (5 homing bolts!)
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      const baseDir = this.aimDirection(attacker, target);
      const right = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0)).normalize();

      for (let i = -2; i <= 2; i++) {
        const spreadOrigin = origin.clone().addScaledVector(right, i * 0.55);
        spreadOrigin.y += Math.abs(i) * 0.15;
        const dir = baseDir.clone().addScaledVector(right, i * 0.14).normalize();
        this.spawnProjectile({
          owner: attacker,
          target,
          origin: spreadOrigin,
          dir,
          speed: 24,
          damage: 4.5,
          radius: 0.34,
          color: '#38bdf8',
          shape: 'sphere',
          life: 1.5,
          knockSpeed: 7,
          homing: 3.4,
          applySlow: true
        });
      }
    } else if (attacker.elementId === 'wind') {
      // ANGIN SKILL 1: Sky Hover Toggle + Air Launch Boost!
      attacker.isHovering = !attacker.isHovering;
      if (attacker.isHovering) {
        if (attacker.isGrounded) {
          attacker.position.y += 0.3;
          attacker.velocity.y = 11.5;
          attacker.isGrounded = false;
        } else {
          attacker.velocity.y = Math.max(4.5, attacker.velocity.y);
        }
        this.emitEvent({
          type: 'vfx_shockwave',
          x: attacker.position.x,
          y: attacker.position.y + 0.1,
          z: attacker.position.z,
          color: '#e0f2fe',
          scale: 3.0
        });
        // Small upward gust push to nearby enemies
        for (const def of this.getEnemies(attacker, allFighters)) {
          if (def.position.distanceTo(attacker.position) <= 4.0) {
            const away = new THREE.Vector3().subVectors(def.position, attacker.position).setY(0).normalize();
            this.applyHit({
              attacker,
              defender: def,
              damage: 5,
              guardDrain: 14,
              knockDir: away,
              knockSpeed: 8,
              knockUp: 9,
              hitStun: 0.35,
              isHeavy: false
            });
          }
        }
      }
    }
  }

  trySkill2(attacker, target, allFighters) {
    const s = attacker.stats;
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.skill2Cd > 0 ||
      attacker.chi < s.skill2Cost
    ) {
      return;
    }

    attacker.chi -= s.skill2Cost;
    attacker.skill2Cd = s.skill2Cd;
    attacker.attackTimer = 0.32;
    if (target && target.isAlive()) attacker.faceTarget(target.position);
    this.emitEvent({ type: 'skill_sfx', elementId: attacker.elementId });

    if (attacker.elementId === 'earth') {
      // TANAH SKILL 2: Seismic Slam + Dorong Semua Platform Dekat ke Arah Musuh!
      attacker.superArmorTimer = 0.85;
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: attacker.position.y + 0.15,
        z: attacker.position.z,
        color: '#84cc16',
        scale: 5.5
      });

      let pushedAny = false;
      for (const pl of this.platforms) {
        if (pl.state === 'placed' && pl.position.distanceTo(attacker.position) <= 7.5) {
          this.launchPlatform(pl, attacker, target);
          pushedAny = true;
        }
      }
      // If no platform nearby, spawn & immediately hurl a boulder!
      if (!pushedAny) {
        const forward = attacker.getForwardVector();
        const pl = this.spawnEarthPlatform(
          attacker,
          attacker.position.clone().addScaledVector(forward, 2.2)
        );
        this.launchPlatform(pl, attacker, target);
      }

      for (const def of this.getEnemies(attacker, allFighters)) {
        if (def.position.distanceTo(attacker.position) <= 5.2) {
          const dir = new THREE.Vector3().subVectors(def.position, attacker.position).setY(0).normalize();
          this.applyHit({
            attacker,
            defender: def,
            damage: 14,
            guardDrain: 45,
            knockDir: dir,
            knockSpeed: 18,
            knockUp: 7.5,
            hitStun: 0.65,
            isHeavy: true
          });
        }
      }
    } else if (attacker.elementId === 'fire') {
      // API SKILL 2: Tornado Api yang bergerak maju, menarik & mengangkat lawan!
      const forward = attacker.getForwardVector();
      const startPos = attacker.position.clone().addScaledVector(forward, 2.4);
      startPos.y = 0;
      this.spawnFireTornado(attacker, startPos, forward, 10.5, 2.8);
    } else if (attacker.elementId === 'water') {
      // AIR SKILL 2: Gelombang Pasang lebar yang mendorong keras + Slow
      const dir = this.aimDirection(attacker, target).setY(0).normalize();
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.0, 0)).addScaledVector(dir, 1.5);
      this.spawnProjectile({
        owner: attacker,
        target,
        origin,
        dir,
        speed: 21,
        damage: 16,
        radius: 1.85,
        color: '#06b6d4',
        shape: 'wave',
        life: 1.15,
        knockSpeed: 23,
        knockUp: 4.5,
        applySlow: true,
        pierce: true
      });
    } else if (attacker.elementId === 'wind') {
      // ANGIN SKILL 2: Twin Tempest Crescent (bisa dipakai sambil melayang!)
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.25, 0));
      const baseDir = this.aimDirection(attacker, target);
      const right = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0)).normalize();

      for (const offset of [-0.9, 0.9]) {
        this.spawnProjectile({
          owner: attacker,
          target,
          origin: origin.clone().addScaledVector(right, offset),
          dir: baseDir.clone().addScaledVector(right, offset * 0.08).normalize(),
          speed: 32,
          damage: 10.5,
          radius: 1.1,
          color: '#e0f2fe',
          shape: 'crescent',
          life: 1.0,
          knockSpeed: 16,
          knockUp: 7.0
        });
      }
    }
  }

  tryUltimate(attacker, target, allFighters) {
    if (
      !attacker.isAlive() ||
      attacker.ultCharge < 100 ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0
    ) {
      return;
    }

    attacker.ultCharge = 0;
    attacker.invulnTimer = 0.9;
    attacker.attackTimer = 0.45;
    if (target && target.isAlive()) attacker.faceTarget(target.position);
    this.emitEvent({ type: 'skill_sfx', elementId: attacker.elementId });
    this.emitEvent({
      type: 'callout',
      text: `${attacker.stats.ultName.toUpperCase()}!`,
      color: attacker.stats.color
    });

    if (attacker.elementId === 'fire') {
      // Inferno Nova + 2 Tornado Api
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: attacker.position.y + 0.2,
        z: attacker.position.z,
        color: '#ff5722',
        scale: 8.5
      });
      const f = attacker.getForwardVector();
      const leftDir = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.35);
      const rightDir = f.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.35);
      this.spawnFireTornado(attacker, attacker.position.clone().addScaledVector(leftDir, 2.2), leftDir, 12, 3.2);
      this.spawnFireTornado(attacker, attacker.position.clone().addScaledVector(rightDir, 2.2), rightDir, 12, 3.2);
    } else if (attacker.elementId === 'water') {
      // Maelstrom: Heal team + 8 homing water bolts
      for (const ally of this.getAllies(attacker, allFighters)) {
        ally.hp = Math.min(ally.stats.maxHp, ally.hp + 24);
        this.emitEvent({
          type: 'vfx_burst',
          x: ally.position.x,
          y: ally.position.y + 1.2,
          z: ally.position.z,
          color: '#22c55e',
          count: 14,
          speed: 8
        });
      }
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.7, 0));
      for (let i = 0; i < 8; i++) {
        const ang = (i / 8) * Math.PI * 2;
        const dir = new THREE.Vector3(Math.cos(ang), 0.15, Math.sin(ang)).normalize();
        this.spawnProjectile({
          owner: attacker,
          target,
          origin: origin.clone().addScaledVector(dir, 1.1),
          dir,
          speed: 25,
          damage: 6.5,
          radius: 0.42,
          color: '#7dd3fc',
          shape: 'sphere',
          life: 1.9,
          knockSpeed: 12,
          homing: 5.5,
          applySlow: true
        });
      }
    } else if (attacker.elementId === 'earth') {
      // Tectonic Quake: 3 pillars + huge shockwave
      attacker.superArmorTimer = 1.6;
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: 0.2,
        z: attacker.position.z,
        color: '#84cc16',
        scale: 9.0
      });
      for (let i = 0; i < 3; i++) {
        const ang = attacker.facingAngle + (i - 1) * 0.7;
        const pos = attacker.position.clone().add(new THREE.Vector3(Math.sin(ang) * 4, 0, Math.cos(ang) * 4));
        this.clampInsideArena(pos, 2.2);
        const pl = this.spawnEarthPlatform(attacker, pos);
        this.launchPlatform(pl, attacker, target);
      }
      for (const def of this.getEnemies(attacker, allFighters)) {
        if (def.position.distanceTo(attacker.position) <= 8.5) {
          const dir = new THREE.Vector3().subVectors(def.position, attacker.position).setY(0).normalize();
          this.applyHit({
            attacker,
            defender: def,
            damage: 24,
            guardDrain: 80,
            knockDir: dir,
            knockSpeed: 26,
            knockUp: 9.5,
            hitStun: 0.85,
            isHeavy: true
          });
        }
      }
    } else if (attacker.elementId === 'wind') {
      // Sky Hurricane: Dash + huge vortex lifting foes
      attacker.isHovering = true;
      attacker.position.y = Math.max(attacker.position.y, 2.5);
      this.spawnFireTornado(attacker, attacker.position.clone(), attacker.getForwardVector(), 14, 3.0, '#38bdf8');
    }
  }

  // ========= SPECIAL OBJECT SPAWNERS =========

  spawnEarthPlatform(owner, pos) {
    const id = nextObjId++;
    const width = 3.2;
    const height = 2.0;
    const depth = 3.2;

    const geo = new THREE.BoxGeometry(width, height, depth);
    const mat = new THREE.MeshStandardMaterial({
      color: '#65a30d',
      roughness: 0.85,
      metalness: 0.1
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const trim = new THREE.Mesh(
      new THREE.BoxGeometry(width + 0.12, 0.28, depth + 0.12),
      new THREE.MeshBasicMaterial({ color: '#d97706' })
    );
    trim.position.y = height * 0.42;
    mesh.add(trim);

    mesh.position.set(pos.x, pos.y + height * 0.5, pos.z);
    this.scene.add(mesh);

    const platform = {
      id,
      owner,
      team: owner.team,
      mesh,
      position: new THREE.Vector3(pos.x, pos.y, pos.z), // bottom center
      velocity: new THREE.Vector3(),
      width,
      height,
      depth,
      state: 'placed', // 'placed' | 'launched'
      life: 14.0
    };
    this.platforms.push(platform);

    // Keep max 4 active platforms to avoid clutter
    if (this.platforms.length > 4) {
      const oldest = this.platforms.shift();
      this.scene.remove(oldest.mesh);
    }

    this.emitEvent({
      type: 'vfx_burst',
      x: pos.x,
      y: pos.y + 0.8,
      z: pos.z,
      color: '#84cc16',
      count: 12,
      speed: 8
    });

    return platform;
  }

  launchPlatform(platform, attacker, target) {
    platform.state = 'launched';
    platform.owner = attacker;
    platform.team = attacker.team;
    platform.life = 1.6;

    let dir =
      target && target.isAlive()
        ? new THREE.Vector3().subVectors(target.position, platform.position).setY(0)
        : attacker.getForwardVector();
    if (dir.lengthSq() < 0.01) dir = attacker.getForwardVector();
    dir.normalize();

    platform.velocity.copy(dir).multiplyScalar(27);
    this.emitEvent({
      type: 'callout',
      text: 'BATU MELUNCUR!',
      color: '#a3e635'
    });
  }

  spawnFireTornado(owner, pos, dir, speed, life, color = '#ff5722') {
    const id = nextObjId++;
    const group = new THREE.Group();
    const mat1 = new THREE.MeshBasicMaterial({
      color,
      wireframe: true,
      transparent: true,
      opacity: 0.85
    });
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.1, 6.2, 10, 4, true), mat1);
    cone.rotation.x = Math.PI;
    cone.position.y = 3.1;
    group.add(cone);

    const core = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 0.35, 5.5, 10),
      new THREE.MeshBasicMaterial({ color: '#ffbe0b', transparent: true, opacity: 0.45 })
    );
    core.position.y = 2.8;
    group.add(core);

    group.position.set(pos.x, 0, pos.z);
    this.scene.add(group);

    this.vortices.push({
      id,
      owner,
      team: owner.team,
      mesh: group,
      position: new THREE.Vector3(pos.x, 0, pos.z),
      vel: dir.clone().setY(0).normalize().multiplyScalar(speed),
      life,
      tickTimer: 0,
      color
    });
  }

  spawnProjectile({
    owner,
    target,
    origin,
    dir,
    speed,
    damage,
    radius,
    color,
    shape = 'sphere',
    life = 1.4,
    knockSpeed = 14,
    knockUp = 3.5,
    homing = 0,
    applySlow = false,
    pierce = false
  }) {
    const id = nextObjId++;
    let geo;
    if (shape === 'crescent') {
      geo = new THREE.BoxGeometry(radius * 2.2, 0.25, radius * 0.9);
    } else if (shape === 'wave') {
      geo = new THREE.BoxGeometry(radius * 2.1, 1.8, 1.0);
    } else {
      geo = new THREE.SphereGeometry(radius, 10, 8);
    }

    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    mesh.lookAt(origin.clone().add(dir));
    this.scene.add(mesh);

    this.projectiles.push({
      id,
      owner,
      team: owner.team,
      target,
      mesh,
      vel: dir.clone().normalize().multiplyScalar(speed),
      speed,
      damage,
      radius,
      color,
      shape,
      life,
      knockSpeed,
      knockUp,
      homing,
      applySlow,
      pierce,
      hitIds: new Set()
    });
  }

  aimDirection(attacker, target) {
    if (target && target.isAlive()) {
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.3, 0));
      const dest = target.position.clone().add(new THREE.Vector3(0, 1.2, 0));
      const d = dest.sub(origin);
      if (d.lengthSq() > 0.01) return d.normalize();
    }
    return attacker.getForwardVector();
  }

  clampInsideArena(vec, margin = 2.0) {
    const maxR = ARENA_RADIUS - margin;
    const dSq = vec.x * vec.x + vec.z * vec.z;
    if (dSq > maxR * maxR) {
      const d = Math.sqrt(dSq);
      vec.x = (vec.x / d) * maxR;
      vec.z = (vec.z / d) * maxR;
    }
  }

  applyHit({
    attacker,
    defender,
    damage,
    guardDrain,
    knockDir,
    knockSpeed,
    knockUp,
    hitStun,
    isHeavy,
    applyBurn = false,
    applySlow = false
  }) {
    if (!defender.isAlive() || defender.invulnTimer > 0) return;

    const hitPos = defender.position.clone().add(new THREE.Vector3(0, 1.25, 0));

    // Charge Ultimate for both attacker & defender
    attacker.ultCharge = Math.min(100, attacker.ultCharge + damage * 1.35);
    defender.ultCharge = Math.min(100, defender.ultCharge + damage * 0.75);

    if (defender.isGuarding && defender.guardBrokenTimer <= 0) {
      defender.guard -= guardDrain;
      defender.velocity.x = knockDir.x * (knockSpeed * 0.35);
      defender.velocity.z = knockDir.z * (knockSpeed * 0.35);
      this.emitEvent({
        type: 'vfx_burst',
        x: hitPos.x,
        y: hitPos.y,
        z: hitPos.z,
        color: '#fde047',
        count: 8,
        speed: 6
      });

      if (defender.guard <= 0) {
        defender.guard = 0;
        defender.isGuarding = false;
        defender.guardBrokenTimer = 2.0;
        defender.hitStunTimer = 1.6;
        this.hitStopTimer = 0.08;
        this.emitEvent({
          type: 'guard_break',
          x: defender.position.x,
          y: defender.position.y + 0.2,
          z: defender.position.z
        });
      }
      return;
    }

    defender.hp = Math.max(0, defender.hp - damage);
    defender.hitFlashTimer = 0.14;

    if (applyBurn) defender.burnTimer = 3.2;
    if (applySlow) defender.slowTimer = 3.0;

    // Super armor prevents stagger/knockback (Earth skill)
    if (defender.superArmorTimer <= 0) {
      defender.hitStunTimer = hitStun;
      defender.attackTimer = 0;
      defender.flameBreathTimer = 0;
      defender.velocity.x = knockDir.x * knockSpeed;
      defender.velocity.z = knockDir.z * knockSpeed;
      defender.velocity.y = Math.max(defender.velocity.y, knockUp);
    }

    if (isHeavy) {
      this.hitStopTimer = 0.055;
    }

    this.emitEvent({
      type: 'hit',
      attackerId: attacker.id,
      defenderId: defender.id,
      x: hitPos.x,
      y: hitPos.y,
      z: hitPos.z,
      color: attacker.stats.color,
      isHeavy,
      ko: defender.hp <= 0
    });
  }

  updateAuthoritative(dt, allFighters) {
    // 1. Update Flame Breath channel for Fire fighters
    for (const f of allFighters) {
      if (!f.isAlive() || f.flameBreathTimer <= 0) continue;
      const forward = f.getForwardVector();
      // Periodically emit fire particles & deal cone burn ticks
      if (Math.random() < 0.65) {
        const pPos = f.position.clone().add(new THREE.Vector3(0, 1.35, 0)).addScaledVector(forward, 1.8);
        this.emitEvent({
          type: 'vfx_burst',
          x: pPos.x,
          y: pPos.y,
          z: pPos.z,
          color: '#ff5722',
          count: 4,
          speed: 11
        });
      }
      if (!f._breathTick) f._breathTick = 0;
      f._breathTick -= dt;
      if (f._breathTick <= 0) {
        f._breathTick = 0.16;
        for (const def of this.getEnemies(f, allFighters)) {
          const toDef = new THREE.Vector3().subVectors(def.position, f.position);
          const dist = toDef.length();
          toDef.y = 0;
          if (dist <= 6.2 && toDef.lengthSq() > 0.001) {
            toDef.normalize();
            if (toDef.dot(forward) >= 0.45) {
              this.applyHit({
                attacker: f,
                defender: def,
                damage: 4.5,
                guardDrain: 10,
                knockDir: forward,
                knockSpeed: 7.5,
                knockUp: 1.5,
                hitStun: 0.25,
                isHeavy: false,
                applyBurn: true
              });
            }
          }
        }
      }
    }

    // 2. Update Earth Platforms (placed or launched!)
    for (let i = this.platforms.length - 1; i >= 0; i--) {
      const pl = this.platforms[i];
      pl.life -= dt;
      if (pl.state === 'launched') {
        pl.position.addScaledVector(pl.velocity, dt);
        pl.mesh.position.set(pl.position.x, pl.position.y + pl.height * 0.5, pl.position.z);
        pl.mesh.rotation.y += 6 * dt;

        // Check enemy collision
        let hitSomething = false;
        for (const def of this.getEnemies(pl.owner, allFighters)) {
          const dist = pl.position.distanceTo(def.position);
          if (dist <= 2.4) {
            const knockDir = pl.velocity.clone().setY(0).normalize();
            this.applyHit({
              attacker: pl.owner,
              defender: def,
              damage: 22,
              guardDrain: 65,
              knockDir,
              knockSpeed: 26,
              knockUp: 7.5,
              hitStun: 0.78,
              isHeavy: true
            });
            hitSomething = true;
            break;
          }
        }

        // Wall impact
        const r = Math.hypot(pl.position.x, pl.position.z);
        if (hitSomething || r >= ARENA_RADIUS - 1.2) {
          this.emitEvent({
            type: 'vfx_burst',
            x: pl.position.x,
            y: pl.position.y + 1.0,
            z: pl.position.z,
            color: '#84cc16',
            count: 18,
            speed: 12
          });
          pl.life = 0;
        }
      }

      if (pl.life <= 0) {
        this.scene.remove(pl.mesh);
        this.platforms.splice(i, 1);
      }
    }

    // 3. Update Fire Tornadoes / Sky Hurricanes
    for (let i = this.vortices.length - 1; i >= 0; i--) {
      const v = this.vortices[i];
      v.life -= dt;
      v.position.addScaledVector(v.vel, dt);
      const r = Math.hypot(v.position.x, v.position.z);
      if (r >= ARENA_RADIUS - 2.0) {
        v.vel.multiplyScalar(-0.7);
      }
      v.mesh.position.copy(v.position);
      v.mesh.rotation.y += 10 * dt;

      v.tickTimer -= dt;
      if (v.tickTimer <= 0) {
        v.tickTimer = 0.22;
        for (const def of this.getEnemies(v.owner, allFighters)) {
          const d = Math.hypot(def.position.x - v.position.x, def.position.z - v.position.z);
          if (d <= 3.6) {
            const pull = new THREE.Vector3().subVectors(v.position, def.position).setY(0).normalize();
            this.applyHit({
              attacker: v.owner,
              defender: def,
              damage: 5.2,
              guardDrain: 12,
              knockDir: pull,
              knockSpeed: 5.5,
              knockUp: 8.5,
              hitStun: 0.35,
              isHeavy: false,
              applyBurn: v.color === '#ff5722'
            });
          }
        }
      }

      if (v.life <= 0) {
        this.emitEvent({
          type: 'vfx_burst',
          x: v.position.x,
          y: 1.5,
          z: v.position.z,
          color: v.color,
          count: 16,
          speed: 11
        });
        this.scene.remove(v.mesh);
        this.vortices.splice(i, 1);
      }
    }

    // 4. Update Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;

      if (p.homing > 0 && p.target && p.target.isAlive()) {
        const desired = p.target.position
          .clone()
          .add(new THREE.Vector3(0, 1.2, 0))
          .sub(p.mesh.position)
          .normalize()
          .multiplyScalar(p.speed);
        p.vel.lerp(desired, Math.min(1, p.homing * dt));
      }

      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.lookAt(p.mesh.position.clone().add(p.vel));

      let removeNow = false;
      for (const def of this.getEnemies(p.owner, allFighters)) {
        if (p.hitIds.has(def.id)) continue;
        const center = def.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        if (p.mesh.position.distanceTo(center) <= p.radius + 0.85) {
          p.hitIds.add(def.id);
          const knockDir = p.vel.clone().setY(0).normalize();
          this.applyHit({
            attacker: p.owner,
            defender: def,
            damage: p.damage,
            guardDrain: 24,
            knockDir,
            knockSpeed: p.knockSpeed,
            knockUp: p.knockUp,
            hitStun: 0.42,
            isHeavy: p.damage >= 12,
            applySlow: p.applySlow
          });
          if (!p.pierce) {
            removeNow = true;
            break;
          }
        }
      }

      const outOfBounds = Math.hypot(p.mesh.position.x, p.mesh.position.z) > ARENA_RADIUS + 1;
      if (removeNow || outOfBounds || p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.geometry.dispose();
        p.mesh.material.dispose();
        this.projectiles.splice(i, 1);
      }
    }
  }

  // Guest visual sync from host snapshot
  syncGuestObjects(snapshot) {
    this.syncVisualList(this.platforms, snapshot.platforms || [], (item) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.0, 3.2),
        new THREE.MeshStandardMaterial({ color: '#65a30d', roughness: 0.85 })
      );
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(3.32, 0.28, 3.32),
        new THREE.MeshBasicMaterial({ color: '#d97706' })
      );
      trim.position.y = 0.84;
      mesh.add(trim);
      this.scene.add(mesh);
      return {
        id: item.id,
        mesh,
        position: new THREE.Vector3(),
        width: 3.2,
        height: 2.0,
        depth: 3.2,
        state: item.st
      };
    }, (obj, item) => {
      obj.state = item.st;
      obj.position.set(item.x, item.y, item.z);
      obj.mesh.position.set(item.x, item.y + 1.0, item.z);
      obj.mesh.rotation.y = item.ry || 0;
    });

    this.syncVisualList(this.vortices, snapshot.vortices || [], (item) => {
      const group = new THREE.Group();
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(2.1, 6.2, 10, 4, true),
        new THREE.MeshBasicMaterial({ color: item.c, wireframe: true, transparent: true, opacity: 0.85 })
      );
      cone.rotation.x = Math.PI;
      cone.position.y = 3.1;
      group.add(cone);
      this.scene.add(group);
      return { id: item.id, mesh: group };
    }, (obj, item) => {
      obj.mesh.position.set(item.x, 0, item.z);
      obj.mesh.rotation.y = item.ry || 0;
    });

    this.syncVisualList(this.projectiles, snapshot.projectiles || [], (item) => {
      let geo;
      if (item.sh === 'crescent') geo = new THREE.BoxGeometry(item.r * 2.2, 0.25, item.r * 0.9);
      else if (item.sh === 'wave') geo = new THREE.BoxGeometry(item.r * 2.1, 1.8, 1.0);
      else geo = new THREE.SphereGeometry(item.r, 10, 8);
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: item.c }));
      this.scene.add(mesh);
      return { id: item.id, mesh };
    }, (obj, item) => {
      obj.mesh.position.set(item.x, item.y, item.z);
      if (item.vx !== undefined) {
        obj.mesh.lookAt(item.x + item.vx, item.y + item.vy, item.z + item.vz);
      }
    });
  }

  syncVisualList(list, incoming, createFn, updateFn) {
    const incomingMap = new Map(incoming.map((x) => [x.id, x]));
    for (let i = list.length - 1; i >= 0; i--) {
      if (!incomingMap.has(list[i].id)) {
        this.scene.remove(list[i].mesh);
        list.splice(i, 1);
      }
    }
    const existingMap = new Map(list.map((x) => [x.id, x]));
    for (const item of incoming) {
      let obj = existingMap.get(item.id);
      if (!obj) {
        obj = createFn(item);
        list.push(obj);
      }
      updateFn(obj, item);
    }
  }
}
