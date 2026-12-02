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
    this.vortices = []; // Fire tornadoes & Wind vortices
    this.hazards = []; // Lavabending magma pools, Asphyxiation spheres, Lightning beams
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

    for (const h of this.hazards) {
      this.scene.remove(h.mesh);
    }
    this.hazards = [];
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

    // Emit anime slash arc VFX on every melee swing
    this.emitEvent({
      type: 'vfx_slash',
      x: attacker.position.x,
      y: attacker.position.y,
      z: attacker.position.z,
      yaw: attacker.facingAngle,
      step: attacker.comboStep,
      elementId: attacker.elementId,
      color: attacker.stats.color,
      accent: attacker.stats.accent
    });

    // Earth special interaction: any Earthbender (ally or enemy) can punch a placed stone pillar to launch it!
    if (attacker.elementId === 'earth') {
      for (const pl of this.platforms) {
        if (
          pl.state === 'placed' &&
          attacker.position.y < pl.position.y + pl.height - 0.15 &&
          Math.hypot(attacker.position.x - pl.position.x, attacker.position.z - pl.position.z) <= 4.4
        ) {
          this.launchPlatform(pl, attacker, primaryTarget);
          break;
        }
      }
    }

    // Fire Shaolin Streams: 3rd combo hit fires a quick fireball!
    if (attacker.elementId === 'fire' && attacker.comboStep === 3) {
      this.spawnProjectile({
        owner: attacker,
        target: primaryTarget,
        origin: attacker.position.clone().add(new THREE.Vector3(0, 1.3, 0)),
        dir: this.aimDirection(attacker, primaryTarget),
        speed: 26,
        damage: 7,
        radius: 0.42,
        color: '#ffbe0b',
        shape: 'sphere',
        life: 0.65,
        knockSpeed: 13
      });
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

    // Melee hit check against all enemy fighters in front/range (blocked by solid Earth pillars!)
    const meleeRange = attacker.elementId === 'water' ? 4.0 : 3.45;
    const armorBonus = attacker.rockArmorTimer > 0 ? 1.45 : 1.0;
    const enemies = this.getEnemies(attacker, allFighters);
    const atkCenter = attacker.position.clone().add(new THREE.Vector3(0, 1.2, 0));
    for (const def of enemies) {
      const dist = attacker.position.distanceTo(def.position);
      const defCenter = def.position.clone().add(new THREE.Vector3(0, 1.2, 0));
      if (
        dist <= meleeRange &&
        Math.abs(attacker.position.y - def.position.y) <= 2.6 &&
        !this.isBlockedByPlatform(atkCenter, defCenter)
      ) {
        const isFinisher = attacker.comboStep === 3;
        const dmg = attacker.stats.attackDamage * (isFinisher ? 1.55 : 1) * armorBonus;
        const knockSpeed = (isFinisher ? 21.5 : 5.5) + (attacker.rockArmorTimer > 0 ? 4 : 0);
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
          isHeavy: isFinisher || attacker.rockArmorTimer > 0,
          applyBurn: attacker.elementId === 'fire' && isFinisher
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

    // Prevent evading inside a solid Earth platform
    for (const pl of this.platforms) {
      if (pl.state !== 'placed') continue;
      const halfW = pl.width * 0.5 + 0.5;
      const halfD = pl.depth * 0.5 + 0.5;
      const dx = defender.position.x - pl.position.x;
      const dz = defender.position.z - pl.position.z;
      if (
        Math.abs(dx) < halfW &&
        Math.abs(dz) < halfD &&
        defender.position.y < pl.position.y + pl.height
      ) {
        const penX = halfW - Math.abs(dx);
        const penZ = halfD - Math.abs(dz);
        if (penX < penZ) defender.position.x = pl.position.x + (dx >= 0 ? halfW : -halfW);
        else defender.position.z = pl.position.z + (dz >= 0 ? halfD : -halfD);
      }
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

  // ========= ELEMENTAL SPECIALIZATIONS (SKILL 1, 2, 3, SUB-BENDING ULTIMATE) =========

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
      // TANAH SKILL 1: Pilar / Platform Batu (padat, bisa dipijak & menahan serangan dari atas/samping!)
      const forward = attacker.getForwardVector();
      const spawnPos = attacker.position.clone().addScaledVector(forward, 3.2);
      spawnPos.y = Math.max(0, attacker.position.y);
      this.clampInsideArena(spawnPos, 2.2);
      this.spawnEarthPlatform(attacker, spawnPos, allFighters);
    } else if (attacker.elementId === 'fire') {
      // API SKILL 1: Breath of Fire (Napas Naga)
      attacker.flameBreathTimer = 0.78;
      attacker.attackTimer = 0.78;
      this.emitEvent({ type: 'callout', text: 'BREATH OF FIRE!', color: '#ff5722' });
    } else if (attacker.elementId === 'water') {
      // AIR SKILL 1: Ice Spears & Discs (5 tombak es pelacak + slow)
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      const baseDir = this.aimDirection(attacker, target);
      const right = new THREE.Vector3().crossVectors(baseDir, new THREE.Vector3(0, 1, 0)).normalize();

      for (let i = -2; i <= 2; i++) {
        const spreadOrigin = origin.clone().addScaledVector(right, i * 0.55);
        spreadOrigin.y += Math.abs(i) * 0.14;
        const dir = baseDir.clone().addScaledVector(right, i * 0.13).normalize();
        this.spawnProjectile({
          owner: attacker,
          target,
          origin: spreadOrigin,
          dir,
          speed: 26,
          damage: 4.8,
          radius: 0.34,
          color: '#bae6fd',
          shape: 'spear',
          life: 1.5,
          knockSpeed: 7,
          homing: 3.6,
          applySlow: true
        });
      }
    } else if (attacker.elementId === 'wind') {
      // ANGIN SKILL 1: Air Scooter (di darat) atau Toggle Sky Hover (di udara)
      if (!attacker.isGrounded) {
        attacker.isHovering = !attacker.isHovering;
        if (attacker.isHovering) attacker.velocity.y = Math.max(4.0, attacker.velocity.y);
      } else {
        attacker.airScooterTimer = 3.2;
        this.emitEvent({ type: 'callout', text: 'AIR SCOOTER!', color: '#38bdf8' });
      }
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: attacker.position.y + 0.1,
        z: attacker.position.z,
        color: '#e0f2fe',
        scale: 2.8
      });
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
      // TANAH SKILL 2: Earth Wave (Gelombang Seismik + luncurkan platform dekat!)
      attacker.superArmorTimer = 0.85;
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: attacker.position.y + 0.15,
        z: attacker.position.z,
        color: '#84cc16',
        scale: 5.5
      });

      for (const pl of this.platforms) {
        if (
          pl.state === 'placed' &&
          attacker.position.y < pl.position.y + pl.height - 0.15 &&
          pl.position.distanceTo(attacker.position) <= 7.5
        ) {
          this.launchPlatform(pl, attacker, target);
        }
      }

      const dir = this.aimDirection(attacker, target).setY(0).normalize();
      this.spawnProjectile({
        owner: attacker,
        target,
        origin: attacker.position.clone().add(new THREE.Vector3(0, 0.7, 0)).addScaledVector(dir, 1.4),
        dir,
        speed: 22,
        damage: 14,
        radius: 1.4,
        color: '#84cc16',
        shape: 'wave',
        life: 0.9,
        knockSpeed: 19,
        knockUp: 7.5,
        pierce: true
      });
    } else if (attacker.elementId === 'fire') {
      // API SKILL 2: Tornado Api
      const forward = attacker.getForwardVector();
      const startPos = attacker.position.clone().addScaledVector(forward, 2.4);
      startPos.y = 0;
      this.spawnFireTornado(attacker, startPos, forward, 10.5, 2.8);
    } else if (attacker.elementId === 'water') {
      // AIR SKILL 2: Water Whip (Cambuk Air panjang menarik/menghentak lawan)
      const forward = attacker.getForwardVector();
      const whipOrigin = attacker.position.clone().add(new THREE.Vector3(0, 1.3, 0));
      this.emitEvent({
        type: 'vfx_whip',
        x: whipOrigin.x,
        y: whipOrigin.y,
        z: whipOrigin.z,
        fx: forward.x,
        fy: forward.y,
        fz: forward.z
      });
      const whipStart = attacker.position.clone().add(new THREE.Vector3(0, 1.2, 0));
      for (const def of this.getEnemies(attacker, allFighters)) {
        const toDef = new THREE.Vector3().subVectors(def.position, attacker.position);
        const dist = toDef.length();
        toDef.y = 0;
        const defCenter = def.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        if (
          dist <= 7.6 &&
          toDef.lengthSq() > 0.01 &&
          toDef.normalize().dot(forward) >= 0.45 &&
          !this.isBlockedByPlatform(whipStart, defCenter)
        ) {
          const pullDir = new THREE.Vector3().subVectors(attacker.position, def.position).setY(0).normalize();
          this.applyHit({
            attacker,
            defender: def,
            damage: 11,
            guardDrain: 24,
            knockDir: pullDir,
            knockSpeed: 14,
            knockUp: 4.5,
            hitStun: 0.5,
            isHeavy: true,
            applySlow: true
          });
        }
      }
    } else if (attacker.elementId === 'wind') {
      // ANGIN SKILL 2: Air Blast (Ledakan Udara bertekanan tinggi -> Wall Bounce!)
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.25, 0));
      const dir = this.aimDirection(attacker, target);
      this.spawnProjectile({
        owner: attacker,
        target,
        origin: origin.clone().addScaledVector(dir, 1.2),
        dir,
        speed: 34,
        damage: 13,
        radius: 1.5,
        color: '#e0f2fe',
        shape: 'crescent',
        life: 0.95,
        knockSpeed: 25,
        knockUp: 6.0,
        pierce: true
      });
    }
  }

  trySkill3(attacker, target, allFighters) {
    const s = attacker.stats;
    if (
      !attacker.isAlive() ||
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.skill3Cd > 0 ||
      attacker.chi < s.skill3Cost
    ) {
      return;
    }

    attacker.chi -= s.skill3Cost;
    attacker.skill3Cd = s.skill3Cd;
    if (target && target.isAlive()) attacker.faceTarget(target.position);
    this.emitEvent({ type: 'skill_sfx', elementId: attacker.elementId });

    if (attacker.elementId === 'earth') {
      // TANAH SKILL 3: Rock Armor (Armor Batu / Kristal)
      attacker.rockArmorTimer = 5.5;
      attacker.superArmorTimer = 5.5;
      this.emitEvent({ type: 'callout', text: 'ROCK ARMOR!', color: '#84cc16' });
      this.emitEvent({
        type: 'vfx_shockwave',
        x: attacker.position.x,
        y: attacker.position.y + 0.15,
        z: attacker.position.z,
        color: '#d97706',
        scale: 3.5
      });
    } else if (attacker.elementId === 'water') {
      // AIR SKILL 3: Tidal Wave (Gelombang Pasang Besar)
      const dir = this.aimDirection(attacker, target).setY(0).normalize();
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.1, 0)).addScaledVector(dir, 1.6);
      this.spawnProjectile({
        owner: attacker,
        target,
        origin,
        dir,
        speed: 20,
        damage: 17,
        radius: 2.3,
        color: '#06b6d4',
        shape: 'wave',
        life: 1.2,
        knockSpeed: 24,
        knockUp: 5.0,
        applySlow: true,
        pierce: true
      });
      this.emitEvent({ type: 'callout', text: 'TIDAL WAVE!', color: '#06b6d4' });
    } else if (attacker.elementId === 'fire') {
      // API SKILL 3: Fire Jets (Propulsi Jet melesat di udara)
      attacker.fireJetTimer = 0.62;
      attacker.isGrounded = false;
      attacker.position.y = Math.max(attacker.position.y, 0.5);
      const dir =
        target && target.isAlive()
          ? new THREE.Vector3().subVectors(target.position, attacker.position).setY(0).normalize()
          : attacker.getForwardVector();
      attacker.velocity.x = dir.x * 27;
      attacker.velocity.z = dir.z * 27;
      attacker.velocity.y = 4.2;
      this.emitEvent({ type: 'callout', text: 'FIRE JETS!', color: '#ff5722' });
    } else if (attacker.elementId === 'wind') {
      // ANGIN SKILL 3: Tornado & Vortex (Menjebak & menerbangkan lawan)
      const forward = attacker.getForwardVector();
      const startPos = attacker.position.clone().addScaledVector(forward, 2.5);
      startPos.y = 0;
      this.spawnFireTornado(attacker, startPos, forward, 11.5, 3.2, '#38bdf8');
      this.emitEvent({ type: 'callout', text: 'WIND VORTEX!', color: '#38bdf8' });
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
      text: `SUB-BENDING: ${attacker.stats.ultName.toUpperCase()}!`,
      color: attacker.stats.color
    });

    if (attacker.elementId === 'water') {
      // SUB-BENDING AIR: Bloodbending (Angkat & Remas di udara lalu Banting + Heal Ally!)
      for (const ally of this.getAllies(attacker, allFighters)) {
        ally.hp = Math.min(ally.stats.maxHp, ally.hp + 18);
      }

      for (const def of this.getEnemies(attacker, allFighters)) {
        if (def.position.distanceTo(attacker.position) <= 16.5) {
          def.bloodbentTimer = 1.35;
          def.isGuarding = false;
          def.hitStunTimer = 1.4;
          def.position.y = Math.max(def.position.y, 3.2);
          def.velocity.set(0, 0, 0);

          this.spawnHazard({
            owner: attacker,
            victim: def,
            kind: 'bloodgrip',
            pos: def.position.clone().add(new THREE.Vector3(0, 1.3, 0)),
            radius: 1.85,
            life: 1.25,
            color: '#dc2626'
          });
        }
      }
    } else if (attacker.elementId === 'earth') {
      // SUB-BENDING TANAH: Lavabending (Erupsi Magma di bawah target + Kolam Lava + 3 Batu Magma)
      const eruptPos =
        target && target.isAlive()
          ? target.position.clone().setY(0)
          : attacker.position.clone().addScaledVector(attacker.getForwardVector(), 6).setY(0);
      this.clampInsideArena(eruptPos, 3.0);

      this.spawnHazard({
        owner: attacker,
        kind: 'lava',
        pos: eruptPos,
        radius: 7.8,
        life: 6.5,
        color: '#f97316'
      });

      this.emitEvent({
        type: 'vfx_shockwave',
        x: eruptPos.x,
        y: 0.25,
        z: eruptPos.z,
        color: '#f97316',
        scale: 8.5
      });

      // Instant magma eruption hit
      for (const def of this.getEnemies(attacker, allFighters)) {
        if (Math.hypot(def.position.x - eruptPos.x, def.position.z - eruptPos.z) <= 7.8) {
          const away = new THREE.Vector3().subVectors(def.position, eruptPos).setY(0);
          if (away.lengthSq() < 0.01) away.copy(attacker.getForwardVector());
          away.normalize();
          this.applyHit({
            attacker,
            defender: def,
            damage: 22,
            guardDrain: 75,
            knockDir: away,
            knockSpeed: 12,
            knockUp: 11.5,
            hitStun: 0.75,
            isHeavy: true,
            applyBurn: true
          });
        }
      }

      // 3 Converging Molten Boulders toward target
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.6, 0));
      const baseDir = this.aimDirection(attacker, target);
      for (let i = -1; i <= 1; i++) {
        const dir = baseDir.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.22).normalize();
        this.spawnProjectile({
          owner: attacker,
          target,
          origin: origin.clone().addScaledVector(dir, 1.2),
          dir,
          speed: 24,
          damage: 14,
          radius: 0.95,
          color: '#ea580c',
          shape: 'sphere',
          life: 1.5,
          knockSpeed: 21,
          knockUp: 6.5,
          homing: 3.8
        });
      }
    } else if (attacker.elementId === 'fire') {
      // SUB-BENDING API: Lightning Generation + Blue Fire Impact Nova!
      const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.45, 0));
      const dir = this.aimDirection(attacker, target);
      this.emitEvent({
        type: 'vfx_lightning',
        x: origin.x,
        y: origin.y,
        z: origin.z,
        dx: dir.x,
        dy: dir.y,
        dz: dir.z
      });

      const impactPos =
        target && target.isAlive()
          ? target.position.clone()
          : origin.clone().addScaledVector(dir, 12).setY(0);
      this.emitEvent({
        type: 'vfx_shockwave',
        x: impactPos.x,
        y: Math.max(0.2, impactPos.y + 0.3),
        z: impactPos.z,
        color: '#38bdf8',
        scale: 7.5
      });

      this.hitStopTimer = 0.11;
      for (const def of this.getEnemies(attacker, allFighters)) {
        const defCenter = def.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        if (this.isBlockedByPlatform(origin, defCenter)) continue;
        const toDef = defCenter.clone().sub(origin);
        const proj = toDef.dot(dir);
        const perp = proj >= 0 ? toDef.clone().addScaledVector(dir, -proj).length() : 999;
        const nearImpact = def.position.distanceTo(impactPos) <= 5.5;

        if ((proj >= 0 && proj <= 28 && perp <= 3.6) || nearImpact) {
          this.applyHit({
            attacker,
            defender: def,
            damage: 42,
            guardDrain: 150,
            knockDir: dir.clone().setY(0).normalize(),
            knockSpeed: 29,
            knockUp: 7.5,
            hitStun: 1.0,
            isHeavy: true,
            applyBurn: true
          });
        }
      }
    } else if (attacker.elementId === 'wind') {
      // SUB-BENDING UDARA: Asphyxiation & Flight
      attacker.flightTimer = 6.5;
      attacker.isHovering = true;
      attacker.position.y = Math.max(attacker.position.y, 2.2);
      const vacPos = target && target.isAlive()
        ? target.position.clone().setY(1.2)
        : attacker.position.clone().addScaledVector(attacker.getForwardVector(), 6).setY(1.2);
      this.spawnHazard({
        owner: attacker,
        kind: 'vacuum',
        pos: vacPos,
        radius: 4.5,
        life: 4.2,
        color: '#818cf8'
      });
    }
  }

  // ========= SPECIAL OBJECT SPAWNERS =========

  spawnEarthPlatform(owner, pos, allFighters = []) {
    const id = nextObjId++;
    const width = 3.2;
    const height = 2.4;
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
      life: Infinity
    };
    this.platforms.push(platform);

    // Lift any fighter standing inside the spawning pillar onto its top
    for (const f of allFighters) {
      if (!f.isAlive()) continue;
      const halfW = width * 0.5 + 0.45;
      const halfD = depth * 0.5 + 0.45;
      if (
        Math.abs(f.position.x - pos.x) < halfW &&
        Math.abs(f.position.z - pos.z) < halfD &&
        f.position.y < pos.y + height
      ) {
        f.position.y = pos.y + height;
        f.velocity.y = Math.max(0, f.velocity.y);
        f.isGrounded = true;
      }
    }

    // High safety cap so placed pillars do not disappear on their own during normal play
    if (this.platforms.length > 12) {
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
    platform.life = 8.0;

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

  createTornadoMesh(color) {
    const group = new THREE.Group();
    const outerCone = new THREE.Mesh(
      new THREE.ConeGeometry(2.3, 6.6, 12, 5, true),
      new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.85 })
    );
    outerCone.rotation.x = Math.PI;
    outerCone.position.y = 3.3;

    const innerColor = color === '#ff5722' ? '#ffbe0b' : '#e0f2fe';
    const core = new THREE.Mesh(
      new THREE.ConeGeometry(1.15, 5.8, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: innerColor, transparent: true, opacity: 0.42, side: THREE.DoubleSide })
    );
    core.rotation.x = Math.PI;
    core.position.y = 3.0;
    group.add(outerCone, core);

    for (let i = 0; i < 3; i++) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.9 + i * 0.58, 0.08, 6, 20),
        new THREE.MeshBasicMaterial({ color: innerColor, transparent: true, opacity: 0.8 })
      );
      ring.rotation.x = Math.PI / 2 + (i % 2 === 0 ? 0.14 : -0.14);
      ring.position.y = 1.4 + i * 1.7;
      group.add(ring);
    }
    return group;
  }

  createProjectileMesh(shape, radius, color) {
    const group = new THREE.Group();
    if (shape === 'crescent') {
      const outer = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.15, 0.16, 6, 16, Math.PI * 0.9),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92 })
      );
      outer.rotation.x = Math.PI / 2;
      outer.rotation.z = -Math.PI * 0.45;
      const core = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.1, 0.07, 6, 16, Math.PI * 0.85),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      core.rotation.copy(outer.rotation);
      group.add(outer, core);
    } else if (shape === 'wave') {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.95, radius * 1.15, 1.8, 12, 1, false, -Math.PI * 0.4, Math.PI * 0.8),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.78, side: THREE.DoubleSide })
      );
      body.rotation.y = Math.PI;
      const crest = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 1.0, 0.22, 8, 16, Math.PI * 0.85),
        new THREE.MeshBasicMaterial({ color: color === '#84cc16' ? '#d97706' : '#e0f2fe' })
      );
      crest.rotation.x = Math.PI / 2;
      crest.rotation.z = -Math.PI * 0.42;
      crest.position.y = 0.75;
      group.add(body, crest);
    } else if (shape === 'spear') {
      const outerGeo = new THREE.ConeGeometry(radius * 0.85, radius * 4.2, 6);
      outerGeo.rotateX(Math.PI / 2);
      const outer = new THREE.Mesh(
        outerGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.88 })
      );
      const innerGeo = new THREE.ConeGeometry(radius * 0.4, radius * 3.8, 6);
      innerGeo.rotateX(Math.PI / 2);
      const inner = new THREE.Mesh(innerGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      group.add(outer, inner);
    } else {
      const aura = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 1.15, 10, 8),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72 })
      );
      const core = new THREE.Mesh(
        new THREE.SphereGeometry(radius * 0.65, 10, 8),
        new THREE.MeshBasicMaterial({ color: '#fef08a' })
      );
      group.add(aura, core);
    }
    return group;
  }

  createHazardMesh(kind, radius, color, dir) {
    if (kind === 'lava') {
      const group = new THREE.Group();
      const outer = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius, 0.24, 28),
        new THREE.MeshBasicMaterial({ color: '#ea580c', transparent: true, opacity: 0.78 })
      );
      const core = new THREE.Mesh(
        new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, 0.28, 22),
        new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0.9 })
      );
      const rim = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.14, 8, 28),
        new THREE.MeshBasicMaterial({ color: '#fb923c' })
      );
      rim.rotation.x = Math.PI / 2;
      group.add(outer, core, rim);
      return group;
    }
    if (kind === 'vacuum') {
      const group = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 18, 14),
        new THREE.MeshBasicMaterial({ color, wireframe: true, transparent: true, opacity: 0.55 })
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.85, 0.1, 8, 24),
        new THREE.MeshBasicMaterial({ color: '#c7d2fe', transparent: true, opacity: 0.8 })
      );
      ring.rotation.x = Math.PI / 2;
      group.add(sphere, ring);
      return group;
    }
    if (kind === 'bloodgrip') {
      const group = new THREE.Group();
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(radius, 14, 12),
        new THREE.MeshBasicMaterial({ color: '#dc2626', wireframe: true, transparent: true, opacity: 0.78 })
      );
      const ring1 = new THREE.Mesh(
        new THREE.TorusGeometry(radius * 0.95, 0.11, 8, 24),
        new THREE.MeshBasicMaterial({ color: '#ef4444' })
      );
      ring1.rotation.x = Math.PI / 2;
      const ring2 = ring1.clone();
      ring2.rotation.y = Math.PI / 3;
      group.add(sphere, ring1, ring2);
      return group;
    }
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.5, 25),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9 })
    );
    if (dir) mesh.lookAt(dir);
    return mesh;
  }

  spawnFireTornado(owner, pos, dir, speed, life, color = '#ff5722') {
    const id = nextObjId++;
    const group = this.createTornadoMesh(color);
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

  spawnHazard({ owner, victim = null, kind, pos, dir = null, radius = 5.0, life = 4.0, color = '#f97316' }) {
    const id = nextObjId++;
    const mesh = this.createHazardMesh(kind, radius, color, dir);
    if (kind === 'lava') mesh.position.set(pos.x, 0.08, pos.z);
    else mesh.position.copy(pos);
    this.scene.add(mesh);

    this.hazards.push({
      id,
      owner,
      victim,
      kind,
      mesh,
      position: pos.clone(),
      dir: dir ? dir.clone() : new THREE.Vector3(0, 0, 1),
      radius,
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
    const mesh = this.createProjectileMesh(shape, radius, color);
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

  isBlockedByPlatform(fromPos, toPos) {
    const dir = new THREE.Vector3().subVectors(toPos, fromPos);
    for (const pl of this.platforms) {
      if (pl.state !== 'placed') continue;
      const minX = pl.position.x - pl.width * 0.5;
      const maxX = pl.position.x + pl.width * 0.5;
      const minY = pl.position.y;
      const maxY = pl.position.y + pl.height;
      const minZ = pl.position.z - pl.depth * 0.5;
      const maxZ = pl.position.z + pl.depth * 0.5;

      let tMin = 0;
      let tMax = 1;
      const axes = [
        [fromPos.x, dir.x, minX, maxX],
        [fromPos.y, dir.y, minY, maxY],
        [fromPos.z, dir.z, minZ, maxZ]
      ];
      let hit = true;
      for (const [o, d, bMin, bMax] of axes) {
        if (Math.abs(d) < 1e-6) {
          if (o < bMin || o > bMax) {
            hit = false;
            break;
          }
        } else {
          let t1 = (bMin - o) / d;
          let t2 = (bMax - o) / d;
          if (t1 > t2) [t1, t2] = [t2, t1];
          tMin = Math.max(tMin, t1);
          tMax = Math.min(tMax, t2);
          if (tMin > tMax) {
            hit = false;
            break;
          }
        }
      }
      if (hit) return true;
    }
    return false;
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

    // Charge Ultimate for both attacker & defender (paced for longer tactical matches)
    attacker.ultCharge = Math.min(100, attacker.ultCharge + damage * 0.72);
    defender.ultCharge = Math.min(100, defender.ultCharge + damage * 0.42);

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

    const finalDamage = defender.rockArmorTimer > 0 ? damage * 0.65 : damage;
    defender.hp = Math.max(0, defender.hp - finalDamage);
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
      // Emit roaring flame plumes
      const pPos = f.position.clone().add(new THREE.Vector3(0, 1.4, 0)).addScaledVector(forward, 1.2);
      this.emitEvent({
        type: 'vfx_breath',
        x: pPos.x,
        y: pPos.y,
        z: pPos.z,
        fx: forward.x,
        fy: forward.y,
        fz: forward.z
      });
      if (!f._breathTick) f._breathTick = 0;
      f._breathTick -= dt;
      if (f._breathTick <= 0) {
        f._breathTick = 0.16;
        const fCenter = f.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        for (const def of this.getEnemies(f, allFighters)) {
          const toDef = new THREE.Vector3().subVectors(def.position, f.position);
          const dist = toDef.length();
          toDef.y = 0;
          const defCenter = def.position.clone().add(new THREE.Vector3(0, 1.2, 0));
          if (
            dist <= 6.2 &&
            toDef.lengthSq() > 0.001 &&
            toDef.normalize().dot(forward) >= 0.45 &&
            !this.isBlockedByPlatform(fCenter, defCenter)
          ) {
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

    // 2. Update Earth Platforms (placed pillars stay permanently until smashed!)
    for (let i = this.platforms.length - 1; i >= 0; i--) {
      const pl = this.platforms[i];
      if (pl.state === 'launched') {
        pl.life -= dt;
        pl.position.addScaledVector(pl.velocity, dt);
        pl.mesh.position.set(pl.position.x, pl.position.y + pl.height * 0.5, pl.position.z);
        pl.mesh.rotation.y += 6 * dt;

        // Check enemy player collision
        let hitSomething = false;
        for (const def of this.getEnemies(pl.owner, allFighters)) {
          const horizDist = Math.hypot(pl.position.x - def.position.x, pl.position.z - def.position.z);
          if (horizDist <= 2.35 && Math.abs(pl.position.y - def.position.y) <= 2.6) {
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

        // Check collision with another placed Earth pillar (shatters both!)
        if (!hitSomething) {
          for (let j = this.platforms.length - 1; j >= 0; j--) {
            if (i === j) continue;
            const other = this.platforms[j];
            if (other.state !== 'placed') continue;
            if (
              Math.abs(pl.position.x - other.position.x) < 3.0 &&
              Math.abs(pl.position.z - other.position.z) < 3.0 &&
              Math.abs(pl.position.y - other.position.y) < 2.5
            ) {
              this.emitEvent({
                type: 'vfx_shockwave',
                x: other.position.x,
                y: 0.3,
                z: other.position.z,
                color: '#a3e635',
                scale: 4.5
              });
              this.emitEvent({
                type: 'vfx_burst',
                x: other.position.x,
                y: other.position.y + 1.2,
                z: other.position.z,
                color: '#84cc16',
                count: 20,
                speed: 13
              });
              other.life = 0; // Mark other pillar for removal too
              hitSomething = true;
              break;
            }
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
            count: 20,
            speed: 12
          });
          pl.life = 0;
        }
      }
    }

    // Remove any shattered platforms (after loop so indices stay valid when both shatter)
    for (let i = this.platforms.length - 1; i >= 0; i--) {
      if (this.platforms[i].life <= 0) {
        this.scene.remove(this.platforms[i].mesh);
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
      // Deflect vortices off solid Earth platforms
      for (const pl of this.platforms) {
        if (pl.state !== 'placed') continue;
        const halfW = pl.width * 0.5 + 1.1;
        const halfD = pl.depth * 0.5 + 1.1;
        if (
          Math.abs(v.position.x - pl.position.x) < halfW &&
          Math.abs(v.position.z - pl.position.z) < halfD
        ) {
          v.vel.multiplyScalar(-0.75);
          v.position.addScaledVector(v.vel, dt * 2);
          break;
        }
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

    // 1b. Update Fire Jets & Air Scooter contact hits
    for (const f of allFighters) {
      if (!f.isAlive()) continue;
      if (f.fireJetTimer > 0) {
        if (Math.random() < 0.75) {
          this.emitEvent({
            type: 'vfx_burst',
            x: f.position.x,
            y: f.position.y + 0.5,
            z: f.position.z,
            color: '#ff5722',
            count: 3,
            speed: 6
          });
        }
        if (!f._jetTick) f._jetTick = 0;
        f._jetTick -= dt;
        if (f._jetTick <= 0) {
          f._jetTick = 0.18;
          for (const def of this.getEnemies(f, allFighters)) {
            if (def.position.distanceTo(f.position) <= 2.3) {
              const dir = f.getForwardVector();
              this.applyHit({
                attacker: f,
                defender: def,
                damage: 8.5,
                guardDrain: 20,
                knockDir: dir,
                knockSpeed: 15,
                knockUp: 4.5,
                hitStun: 0.38,
                isHeavy: false,
                applyBurn: true
              });
            }
          }
        }
      }
      if (f.airScooterTimer > 0) {
        if (!f._scootTick) f._scootTick = 0;
        f._scootTick -= dt;
        if (f._scootTick <= 0) {
          f._scootTick = 0.28;
          for (const def of this.getEnemies(f, allFighters)) {
            if (def.position.distanceTo(f.position) <= 2.2) {
              const dir = new THREE.Vector3().subVectors(def.position, f.position).setY(0).normalize();
              this.applyHit({
                attacker: f,
                defender: def,
                damage: 7.5,
                guardDrain: 18,
                knockDir: dir,
                knockSpeed: 16,
                knockUp: 5.0,
                hitStun: 0.35,
                isHeavy: false
              });
            }
          }
        }
      }
    }

    // 1c. Update Lavabending, Bloodbending, Asphyxiation & Lightning hazards
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;
      if (h.kind === 'vacuum') {
        h.mesh.rotation.y += 4 * dt;
      } else if (h.kind === 'bloodgrip' && h.victim && h.victim.isAlive()) {
        h.position.copy(h.victim.position).add(new THREE.Vector3(0, 1.3, 0));
        h.mesh.position.copy(h.position);
        h.mesh.rotation.y += 7 * dt;
      }

      if (h.kind === 'lava' || h.kind === 'vacuum' || h.kind === 'bloodgrip') {
        h.tickTimer -= dt;
        if (h.tickTimer <= 0) {
          h.tickTimer = h.kind === 'bloodgrip' ? 0.3 : 0.35;
          if (h.kind === 'bloodgrip' && h.victim && h.victim.isAlive()) {
            this.applyHit({
              attacker: h.owner,
              defender: h.victim,
              damage: 7.0,
              guardDrain: 30,
              knockDir: new THREE.Vector3(0, 0, 0),
              knockSpeed: 0,
              knockUp: 0,
              hitStun: 0.35,
              isHeavy: false,
              applySlow: true
            });
          } else {
            for (const def of this.getEnemies(h.owner, allFighters)) {
              const d = Math.hypot(def.position.x - h.position.x, def.position.z - h.position.z);
              if (d <= h.radius) {
                if (h.kind === 'lava' && def.position.y <= 1.35) {
                  const away = new THREE.Vector3().subVectors(def.position, h.position).setY(0);
                  if (away.lengthSq() < 0.01) away.set(1, 0, 0);
                  away.normalize();
                  this.applyHit({
                    attacker: h.owner,
                    defender: def,
                    damage: 9.5,
                    guardDrain: 18,
                    knockDir: away,
                    knockSpeed: 10,
                    knockUp: 6.0,
                    hitStun: 0.28,
                    isHeavy: false,
                    applyBurn: true
                  });
                } else if (h.kind === 'vacuum') {
                  def.asphyxiateTimer = 0.6;
                  const pull = new THREE.Vector3().subVectors(h.position, def.position).setY(0).normalize();
                  def.velocity.x += pull.x * 8;
                  def.velocity.z += pull.z * 8;
                }
              }
            }
          }
        }
      }
      if (h.life <= 0) {
        if (h.kind === 'bloodgrip' && h.victim && h.victim.isAlive()) {
          h.victim.bloodbentTimer = 0;
          const slamDir = new THREE.Vector3().subVectors(h.victim.position, h.owner.position).setY(0);
          if (slamDir.lengthSq() < 0.01) slamDir.copy(h.owner.getForwardVector());
          slamDir.normalize();
          this.applyHit({
            attacker: h.owner,
            defender: h.victim,
            damage: 25,
            guardDrain: 100,
            knockDir: slamDir,
            knockSpeed: 28,
            knockUp: 6.5,
            hitStun: 0.9,
            isHeavy: true,
            applySlow: true
          });
          this.emitEvent({
            type: 'vfx_shockwave',
            x: h.victim.position.x,
            y: 0.25,
            z: h.victim.position.z,
            color: '#dc2626',
            scale: 5.0
          });
        } else if (h.kind === 'vacuum') {
          this.emitEvent({
            type: 'vfx_shockwave',
            x: h.position.x,
            y: 0.2,
            z: h.position.z,
            color: '#818cf8',
            scale: 5.5
          });
        }
        this.scene.remove(h.mesh);
        this.hazards.splice(i, 1);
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
      if (Math.random() < 0.55) {
        this.vfx.spawnTrailOrb(p.mesh.position, p.color, p.radius * 0.85, 0.16);
      }

      let removeNow = false;

      // Solid Earth platforms block ALL projectiles from top & sides
      for (const pl of this.platforms) {
        if (pl.state !== 'placed') continue;
        const halfW = pl.width * 0.5 + p.radius * 0.7;
        const halfD = pl.depth * 0.5 + p.radius * 0.7;
        const botY = pl.position.y - p.radius * 0.5;
        const topY = pl.position.y + pl.height + p.radius * 0.6;
        if (
          Math.abs(p.mesh.position.x - pl.position.x) <= halfW &&
          Math.abs(p.mesh.position.z - pl.position.z) <= halfD &&
          p.mesh.position.y >= botY &&
          p.mesh.position.y <= topY
        ) {
          this.emitEvent({
            type: 'vfx_burst',
            x: p.mesh.position.x,
            y: p.mesh.position.y,
            z: p.mesh.position.z,
            color: p.color,
            count: 8,
            speed: 7
          });
          removeNow = true;
          break;
        }
      }

      if (!removeNow) {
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
      }

      const outOfBounds = Math.hypot(p.mesh.position.x, p.mesh.position.z) > ARENA_RADIUS + 1;
      if (removeNow || outOfBounds || p.life <= 0) {
        this.scene.remove(p.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  // Guest visual sync from host snapshot
  syncGuestObjects(snapshot) {
    this.syncVisualList(this.platforms, snapshot.platforms || [], (item) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(3.2, 2.4, 3.2),
        new THREE.MeshStandardMaterial({ color: '#65a30d', roughness: 0.85 })
      );
      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(3.32, 0.28, 3.32),
        new THREE.MeshBasicMaterial({ color: '#d97706' })
      );
      trim.position.y = 2.4 * 0.42;
      mesh.add(trim);
      this.scene.add(mesh);
      return {
        id: item.id,
        mesh,
        position: new THREE.Vector3(),
        width: 3.2,
        height: 2.4,
        depth: 3.2,
        state: item.st
      };
    }, (obj, item) => {
      obj.state = item.st;
      obj.position.set(item.x, item.y, item.z);
      obj.mesh.position.set(item.x, item.y + 1.2, item.z);
      obj.mesh.rotation.y = item.ry || 0;
    });

    this.syncVisualList(this.vortices, snapshot.vortices || [], (item) => {
      const group = this.createTornadoMesh(item.c);
      this.scene.add(group);
      return { id: item.id, mesh: group };
    }, (obj, item) => {
      obj.mesh.position.set(item.x, 0, item.z);
      obj.mesh.rotation.y = item.ry || 0;
    });

    this.syncVisualList(this.hazards, snapshot.hazards || [], (item) => {
      const mesh = this.createHazardMesh(item.k, item.r, item.c, null);
      if (item.k === 'lava') mesh.position.set(item.x, 0.08, item.z);
      else mesh.position.set(item.x, item.y, item.z);
      this.scene.add(mesh);
      return { id: item.id, mesh };
    }, (obj, item) => {
      if (item.k === 'vacuum' || item.k === 'bloodgrip') {
        obj.mesh.position.set(item.x, item.y, item.z);
        obj.mesh.rotation.y += 0.18;
      }
    });

    this.syncVisualList(this.projectiles, snapshot.projectiles || [], (item) => {
      const mesh = this.createProjectileMesh(item.sh, item.r, item.c);
      this.scene.add(mesh);
      return { id: item.id, mesh, color: item.c, r: item.r };
    }, (obj, item) => {
      obj.mesh.position.set(item.x, item.y, item.z);
      if (item.vx !== undefined) {
        obj.mesh.lookAt(item.x + item.vx, item.y + item.vy, item.z + item.vz);
      }
      if (Math.random() < 0.45) {
        this.vfx.spawnTrailOrb(obj.mesh.position, obj.color, obj.r * 0.85, 0.16);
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
