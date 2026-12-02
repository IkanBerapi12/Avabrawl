import * as THREE from 'three';
import {
  ARENA_RADIUS,
  ELEMENTS,
  GRAVITY,
  WALL_BOUNCE_DAMAGE,
  WALL_BOUNCE_RESTITUTION,
  WALL_BOUNCE_THRESHOLD
} from './constants.js';

export class Fighter {
  constructor({ id, elementId, isDummy = false, spawnPos, scene }) {
    this.id = id;
    this.isDummy = isDummy;
    this.scene = scene;
    this.position = spawnPos.clone();
    this.velocity = new THREE.Vector3();
    this.facingAngle = 0;

    this.group = new THREE.Group();
    this.group.position.copy(this.position);
    this.scene.add(this.group);

    this.setElement(elementId);
    this.resetCombatState();
  }

  setElement(elementId) {
    this.elementId = elementId;
    this.stats = ELEMENTS[elementId];
    this.hp = this.stats.maxHp;
    this.chi = this.stats.maxChi;
    this.guard = this.stats.maxGuard;
    this.evadeStocks = this.stats.maxEvades;
    this.evadeTimer = 0;
    this.buildMesh();
  }

  resetCombatState() {
    this.hp = this.stats.maxHp;
    this.chi = this.stats.maxChi;
    this.guard = this.stats.maxGuard;
    this.evadeStocks = this.stats.maxEvades;
    this.evadeTimer = 0;
    this.velocity.set(0, 0, 0);

    this.isGrounded = true;
    this.jumpsRemaining = 2;
    this.isGuarding = false;
    this.guardBrokenTimer = 0;
    this.hitStunTimer = 0;
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.comboStep = 0;
    this.comboResetTimer = 0;
    this.dashTimer = 0;
    this.dashDir = new THREE.Vector3();
    this.invulnTimer = 0;
    this.hitFlashTimer = 0;
    this.animTime = 0;
    this.wallBounceLock = 0;
  }

  buildMesh() {
    while (this.group.children.length > 0) {
      const child = this.group.children[0];
      this.group.remove(child);
    }

    const mainMat = new THREE.MeshStandardMaterial({
      color: this.stats.color,
      roughness: 0.45,
      metalness: 0.2
    });
    const accentMat = new THREE.MeshStandardMaterial({
      color: this.stats.accent,
      emissive: this.stats.color,
      emissiveIntensity: 0.28,
      roughness: 0.3
    });
    const darkMat = new THREE.MeshStandardMaterial({
      color: '#0f172a',
      roughness: 0.7
    });

    this.bodyMat = mainMat;

    // Torso
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.05, 0.55), mainMat);
    torso.position.y = 1.25;
    torso.castShadow = true;
    this.group.add(torso);
    this.torso = torso;

    // Head + Elemental Headband
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), darkMat);
    head.position.y = 2.15;
    head.castShadow = true;
    this.group.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.08), accentMat);
    visor.position.set(0, 2.18, 0.31);
    this.group.add(visor);

    // Arms (pivoted at shoulder)
    this.leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.78, 0.26), darkMat);
    this.leftArm.position.set(-0.62, 1.25, 0);
    this.leftArm.castShadow = true;
    this.group.add(this.leftArm);

    this.rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.78, 0.26), accentMat);
    this.rightArm.position.set(0.62, 1.25, 0);
    this.rightArm.castShadow = true;
    this.group.add(this.rightArm);

    // Legs
    this.leftLeg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.32), darkMat);
    this.leftLeg.position.set(-0.24, 0.36, 0);
    this.leftLeg.castShadow = true;
    this.group.add(this.leftLeg);

    this.rightLeg = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.72, 0.32), darkMat);
    this.rightLeg.position.set(0.24, 0.36, 0);
    this.rightLeg.castShadow = true;
    this.group.add(this.rightLeg);

    // Ground aura ring
    const auraGeo = new THREE.RingGeometry(0.62, 0.78, 24);
    const auraMat = new THREE.MeshBasicMaterial({
      color: this.stats.color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65
    });
    this.auraRing = new THREE.Mesh(auraGeo, auraMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.auraRing.position.y = 0.03;
    this.group.add(this.auraRing);

    // Guard Sphere (visible when holding Guard)
    const shieldGeo = new THREE.SphereGeometry(1.35, 16, 12);
    const shieldMat = new THREE.MeshBasicMaterial({
      color: this.stats.accent,
      wireframe: true,
      transparent: true,
      opacity: 0.45
    });
    this.guardSphere = new THREE.Mesh(shieldGeo, shieldMat);
    this.guardSphere.position.y = 1.25;
    this.guardSphere.visible = false;
    this.group.add(this.guardSphere);
  }

  getForwardVector() {
    return new THREE.Vector3(Math.sin(this.facingAngle), 0, Math.cos(this.facingAngle));
  }

  faceTarget(targetPos) {
    const dx = targetPos.x - this.position.x;
    const dz = targetPos.z - this.position.z;
    if (dx * dx + dz * dz > 0.001) {
      this.facingAngle = Math.atan2(dx, dz);
    }
  }

  updatePhysics(dt, arena, onWallBounce) {
    this.animTime += dt;

    // Cooldowns & regen
    if (this.guardBrokenTimer > 0) this.guardBrokenTimer = Math.max(0, this.guardBrokenTimer - dt);
    if (this.hitStunTimer > 0) this.hitStunTimer = Math.max(0, this.hitStunTimer - dt);
    if (this.attackTimer > 0) this.attackTimer = Math.max(0, this.attackTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboStep = 0;
    }
    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.wallBounceLock > 0) this.wallBounceLock = Math.max(0, this.wallBounceLock - dt);

    // Passive Chi & Guard & Evade regeneration
    if (!this.isGuarding && this.guardBrokenTimer <= 0) {
      this.guard = Math.min(this.stats.maxGuard, this.guard + 10 * dt);
    }
    this.chi = Math.min(this.stats.maxChi, this.chi + 9 * dt);

    if (this.evadeStocks < this.stats.maxEvades) {
      this.evadeTimer += dt;
      if (this.evadeTimer >= this.stats.evadeCooldown) {
        this.evadeTimer = 0;
        this.evadeStocks += 1;
      }
    }

    // Gravity
    if (!this.isGrounded && this.dashTimer <= 0) {
      this.velocity.y += GRAVITY * dt;
    }

    // Apply motion
    this.position.addScaledVector(this.velocity, dt);

    // Horizontal friction when stunned or idle
    if (this.dashTimer <= 0) {
      const damping = this.hitStunTimer > 0 ? 3.5 : 10;
      const factor = Math.exp(-damping * dt);
      if (this.hitStunTimer > 0 || !this.isMovingInput) {
        this.velocity.x *= factor;
        this.velocity.z *= factor;
      }
    }

    // Ground collision
    if (this.position.y <= 0) {
      this.position.y = 0;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.isGrounded = true;
      this.jumpsRemaining = 2;
    } else {
      this.isGrounded = false;
    }

    // Arena cylindrical boundary + WALL BOUNCE mechanic
    const distSq = this.position.x * this.position.x + this.position.z * this.position.z;
    const maxR = ARENA_RADIUS - 0.75;
    if (distSq > maxR * maxR) {
      const dist = Math.sqrt(distSq);
      const normalX = -this.position.x / dist;
      const normalZ = -this.position.z / dist;

      // Clamp back inside wall
      this.position.x = -normalX * maxR;
      this.position.z = -normalZ * maxR;

      // Project velocity onto inward normal
      const vDotN = this.velocity.x * normalX + this.velocity.z * normalZ;
      const impactSpeed = -vDotN;

      if (vDotN < 0) {
        // Reflect velocity
        this.velocity.x -= (1 + WALL_BOUNCE_RESTITUTION) * vDotN * normalX;
        this.velocity.z -= (1 + WALL_BOUNCE_RESTITUTION) * vDotN * normalZ;
      }

      if (impactSpeed >= WALL_BOUNCE_THRESHOLD && this.hitStunTimer > 0 && this.wallBounceLock <= 0) {
        this.wallBounceLock = 0.45;
        this.velocity.y = Math.max(this.velocity.y, 6.5);
        this.hitStunTimer = Math.max(this.hitStunTimer, 0.55);
        this.hp = Math.max(1, this.hp - WALL_BOUNCE_DAMAGE);
        this.hitFlashTimer = 0.18;

        const wallHitPos = new THREE.Vector3(
          -normalX * ARENA_RADIUS,
          Math.max(1.2, this.position.y + 1.2),
          -normalZ * ARENA_RADIUS
        );
        arena.spawnWallBounceFlash(wallHitPos, this.stats.accent);
        if (onWallBounce) onWallBounce(this, wallHitPos);
      }
    }

    this.syncVisuals();
  }

  syncVisuals() {
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingAngle;

    this.guardSphere.visible = this.isGuarding && this.guardBrokenTimer <= 0;

    // Hit flash tint
    if (this.hitFlashTimer > 0) {
      this.bodyMat.emissive.set('#ffffff');
      this.bodyMat.emissiveIntensity = 0.8;
    } else if (this.guardBrokenTimer > 0) {
      this.bodyMat.emissive.set('#ef4444');
      this.bodyMat.emissiveIntensity = 0.45;
    } else {
      this.bodyMat.emissive.set('#000000');
      this.bodyMat.emissiveIntensity = 0;
    }

    // Procedural limbs animation
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.attackTimer > 0) {
      this.rightArm.rotation.x = -1.65;
      this.leftArm.rotation.x = -0.5;
      this.torso.rotation.x = 0.25;
    } else if (this.dashTimer > 0) {
      this.torso.rotation.x = 0.45;
      this.leftArm.rotation.x = 0.8;
      this.rightArm.rotation.x = 0.8;
    } else if (this.hitStunTimer > 0) {
      this.torso.rotation.x = -0.35;
      this.leftArm.rotation.x = -0.8;
      this.rightArm.rotation.x = -0.8;
    } else if (horizSpeed > 1.0 && this.isGrounded) {
      const swing = Math.sin(this.animTime * 14) * 0.65;
      this.leftLeg.rotation.x = swing;
      this.rightLeg.rotation.x = -swing;
      this.leftArm.rotation.x = -swing * 0.7;
      this.rightArm.rotation.x = swing * 0.7;
      this.torso.rotation.x = 0.14;
    } else {
      const breath = Math.sin(this.animTime * 3.5) * 0.05;
      this.leftLeg.rotation.x = 0;
      this.rightLeg.rotation.x = 0;
      this.leftArm.rotation.x = breath;
      this.rightArm.rotation.x = -breath;
      this.torso.rotation.x = 0;
    }
  }
}
