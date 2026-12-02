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
  constructor({ id, displayName, team = 'A', elementId, isDummy = false, isBot = false, spawnPos, scene }) {
    this.id = id;
    this.displayName = displayName || id;
    this.team = team;
    this.isDummy = isDummy;
    this.isBot = isBot;
    this.scene = scene;
    this.position = spawnPos.clone();
    this.netTargetPos = spawnPos.clone();
    this.netTargetYaw = 0;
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
    this.ultCharge = 0;
    this.skill1Cd = 0;
    this.skill2Cd = 0;
    this.skill3Cd = 0;
    this.velocity.set(0, 0, 0);

    this.isGrounded = true;
    this.jumpsRemaining = 2;
    this.isGuarding = false;
    this.isHovering = false;
    this.isMovingInput = false;
    this.guardBrokenTimer = 0;
    this.hitStunTimer = 0;
    this.attackTimer = 0;
    this.attackCooldown = 0;
    this.comboStep = 0;
    this.comboResetTimer = 0;
    this.dashTimer = 0;
    this.invulnTimer = 0;
    this.hitFlashTimer = 0;
    this.animTime = 0;
    this.wallBounceLock = 0;
    this.burnTimer = 0;
    this.slowTimer = 0;
    this.superArmorTimer = 0;
    this.flameBreathTimer = 0;
    this.rockArmorTimer = 0;
    this.airScooterTimer = 0;
    this.fireJetTimer = 0;
    this.bloodbentTimer = 0;
    this.asphyxiateTimer = 0;
    this.flightTimer = 0;
    this.group.visible = true;
  }

  isAlive() {
    return this.hp > 0;
  }

  dispose() {
    this.scene.remove(this.group);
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
      emissiveIntensity: 0.3,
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

    // Head + Visor
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.62, 0.62), darkMat);
    head.position.y = 2.15;
    head.castShadow = true;
    this.group.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.16, 0.08), accentMat);
    visor.position.set(0, 2.18, 0.31);
    this.group.add(visor);

    // Flowing Anime Headband Ribbon behind head
    this.headbandTail = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.72), accentMat);
    this.headbandTail.position.set(0, 2.15, -0.58);
    this.group.add(this.headbandTail);

    // Element-specific silhouette detail
    if (this.elementId === 'fire') {
      const crest = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.5, 4), accentMat);
      crest.position.set(0, 2.65, -0.05);
      this.group.add(crest);
    } else if (this.elementId === 'water') {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.45, 0.42), accentMat);
      fin.position.set(0, 2.55, -0.1);
      this.group.add(fin);
    } else if (this.elementId === 'earth') {
      const pauldronL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.55), accentMat);
      pauldronL.position.set(-0.62, 1.72, 0);
      const pauldronR = pauldronL.clone();
      pauldronR.position.x = 0.62;
      this.group.add(pauldronL, pauldronR);
    } else if (this.elementId === 'wind') {
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.14, 0.35), accentMat);
      wingL.position.set(-0.65, 1.55, -0.22);
      wingL.rotation.z = 0.35;
      const wingR = wingL.clone();
      wingR.position.x = 0.65;
      wingR.rotation.z = -0.35;
      this.group.add(wingL, wingR);
    }

    // Arms with Elemental Gauntlet Glow
    this.leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.78, 0.26), darkMat);
    this.leftArm.position.set(-0.62, 1.25, 0);
    this.leftArm.castShadow = true;
    const leftFist = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), accentMat);
    leftFist.position.y = -0.34;
    this.leftArm.add(leftFist);
    this.group.add(this.leftArm);

    this.rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.78, 0.26), mainMat);
    this.rightArm.position.set(0.62, 1.25, 0);
    this.rightArm.castShadow = true;
    const rightFist = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), accentMat);
    rightFist.position.y = -0.34;
    this.rightArm.add(rightFist);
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

    // Team ground ring (Team A = blue/cyan, Team B = red/orange)
    const teamColor = this.team === 'A' ? '#3b82f6' : '#ef4444';
    const auraGeo = new THREE.RingGeometry(0.64, 0.84, 24);
    const auraMat = new THREE.MeshBasicMaterial({
      color: teamColor,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.75
    });
    this.auraRing = new THREE.Mesh(auraGeo, auraMat);
    this.auraRing.rotation.x = -Math.PI / 2;
    this.auraRing.position.y = 0.03;
    this.group.add(this.auraRing);

    // Wind hover ring (under feet when hovering)
    const hoverGeo = new THREE.RingGeometry(0.85, 1.15, 24);
    const hoverMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.7
    });
    this.hoverRing = new THREE.Mesh(hoverGeo, hoverMat);
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.position.y = 0.08;
    this.hoverRing.visible = false;
    this.group.add(this.hoverRing);

    // Guard Sphere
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

    // Rock Armor Visual (Earth Skill 3)
    this.rockArmorGroup = new THREE.Group();
    const rockMat = new THREE.MeshStandardMaterial({
      color: '#57534e',
      roughness: 0.9,
      metalness: 0.15
    });
    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(1.12, 1.18, 0.78), rockMat);
    chestPlate.position.y = 1.25;
    const armPlateL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.84, 0.38), rockMat);
    armPlateL.position.set(-0.66, 1.25, 0);
    const armPlateR = armPlateL.clone();
    armPlateR.position.x = 0.66;
    this.rockArmorGroup.add(chestPlate, armPlateL, armPlateR);
    this.rockArmorGroup.visible = false;
    this.group.add(this.rockArmorGroup);

    // Air Scooter Sphere (Wind Skill 1)
    this.scooterSphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 12, 10),
      new THREE.MeshBasicMaterial({
        color: '#e0f2fe',
        wireframe: true,
        transparent: true,
        opacity: 0.78
      })
    );
    this.scooterSphere.position.y = 0.55;
    this.scooterSphere.visible = false;
    this.group.add(this.scooterSphere);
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

  getEffectiveMoveSpeed() {
    let spd = this.stats.moveSpeed;
    if (this.slowTimer > 0) spd *= 0.62;
    if (this.asphyxiateTimer > 0) spd *= 0.45;
    if (this.isHovering || this.flightTimer > 0) spd *= 1.18;
    if (this.airScooterTimer > 0) spd *= 1.55;
    return spd;
  }

  updatePhysics(dt, arena, platforms = [], onWallBounce = null) {
    this.animTime += dt;

    if (!this.isAlive()) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;

    // Timers & cooldowns
    if (this.guardBrokenTimer > 0) this.guardBrokenTimer = Math.max(0, this.guardBrokenTimer - dt);
    if (this.hitStunTimer > 0) {
      this.hitStunTimer = Math.max(0, this.hitStunTimer - dt);
      if (this.hitStunTimer > 0) {
        this.isHovering = false;
        this.airScooterTimer = 0;
      }
    }
    if (this.attackTimer > 0) this.attackTimer = Math.max(0, this.attackTimer - dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.skill1Cd > 0) this.skill1Cd = Math.max(0, this.skill1Cd - dt);
    if (this.skill2Cd > 0) this.skill2Cd = Math.max(0, this.skill2Cd - dt);
    if (this.skill3Cd > 0) this.skill3Cd = Math.max(0, this.skill3Cd - dt);
    if (this.comboResetTimer > 0) {
      this.comboResetTimer -= dt;
      if (this.comboResetTimer <= 0) this.comboStep = 0;
    }
    if (this.dashTimer > 0) this.dashTimer = Math.max(0, this.dashTimer - dt);
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    if (this.wallBounceLock > 0) this.wallBounceLock = Math.max(0, this.wallBounceLock - dt);
    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.superArmorTimer > 0) this.superArmorTimer = Math.max(0, this.superArmorTimer - dt);
    if (this.flameBreathTimer > 0) this.flameBreathTimer = Math.max(0, this.flameBreathTimer - dt);
    if (this.rockArmorTimer > 0) {
      this.rockArmorTimer = Math.max(0, this.rockArmorTimer - dt);
      this.superArmorTimer = Math.max(this.superArmorTimer, 0.08);
    }
    if (this.airScooterTimer > 0) this.airScooterTimer = Math.max(0, this.airScooterTimer - dt);
    if (this.fireJetTimer > 0) this.fireJetTimer = Math.max(0, this.fireJetTimer - dt);
    if (this.bloodbentTimer > 0) {
      this.bloodbentTimer = Math.max(0, this.bloodbentTimer - dt);
      this.hitStunTimer = Math.max(this.hitStunTimer, 0.1);
    }
    if (this.asphyxiateTimer > 0) {
      this.asphyxiateTimer = Math.max(0, this.asphyxiateTimer - dt);
      this.hp = Math.max(1, this.hp - 5.5 * dt);
    }
    if (this.flightTimer > 0) {
      this.flightTimer = Math.max(0, this.flightTimer - dt);
      this.isHovering = true;
    }

    // Fire Burn DoT
    if (this.burnTimer > 0) {
      this.burnTimer = Math.max(0, this.burnTimer - dt);
      this.hp = Math.max(1, this.hp - 4.2 * dt);
    }

    // Wind Hover Chi Drain & Float (free during Ult Flight!)
    if (this.isHovering && this.flightTimer <= 0) {
      this.chi -= 10 * dt;
      if (this.chi <= 0 || this.guardBrokenTimer > 0) {
        this.chi = Math.max(0, this.chi);
        this.isHovering = false;
      }
    }

    // Passive Guard, Chi & Evade regeneration
    if (!this.isGuarding && this.guardBrokenTimer <= 0) {
      this.guard = Math.min(this.stats.maxGuard, this.guard + 10 * dt);
    }
    if (!this.isHovering || this.flightTimer > 0) {
      this.chi = Math.min(this.stats.maxChi, this.chi + 9.5 * dt);
    }

    if (this.evadeStocks < this.stats.maxEvades) {
      this.evadeTimer += dt;
      if (this.evadeTimer >= this.stats.evadeCooldown) {
        this.evadeTimer = 0;
        this.evadeStocks += 1;
      }
    }

    // Gravity vs Wind Hover vs Bloodbent suspension vs Fire Jets
    if (!this.isGrounded && this.dashTimer <= 0) {
      if (this.bloodbentTimer > 0) {
        this.velocity.multiplyScalar(Math.exp(-8 * dt));
      } else if (this.isHovering || this.fireJetTimer > 0) {
        this.velocity.y *= Math.exp(-8 * dt);
      } else {
        this.velocity.y += GRAVITY * dt;
      }
    }

    const prevY = this.position.y;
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

    // Ground & Earth Platform solid collisions (top, bottom, and sides)
    let supportY = 0;
    const bodyRadius = 0.45;
    const bodyHeight = 2.2;
    for (const p of platforms) {
      if (p.state !== 'placed') continue;
      const halfW = p.width * 0.5 + bodyRadius;
      const halfD = p.depth * 0.5 + bodyRadius;
      const dx = this.position.x - p.position.x;
      const dz = this.position.z - p.position.z;
      const botY = p.position.y;
      const topY = p.position.y + p.height;

      if (Math.abs(dx) <= halfW && Math.abs(dz) <= halfD) {
        if (prevY >= topY - 0.55 && this.position.y <= topY + 0.08 && this.velocity.y <= 0.5) {
          // Land / stand solidly on top of platform
          supportY = Math.max(supportY, topY);
        } else if (prevY + bodyHeight <= botY + 0.25 && this.position.y + bodyHeight > botY) {
          // Hit underside of elevated platform
          this.position.y = botY - bodyHeight;
          if (this.velocity.y > 0) this.velocity.y = 0;
        } else if (this.position.y < topY - 0.2 && this.position.y + bodyHeight > botY) {
          // Solid side wall push-out (cannot walk, dash, or pass through!)
          const penX = halfW - Math.abs(dx);
          const penZ = halfD - Math.abs(dz);
          if (penX < penZ) {
            const nx = dx >= 0 ? 1 : -1;
            this.position.x = p.position.x + nx * halfW;
            if (this.velocity.x * nx < 0) {
              this.velocity.x = this.hitStunTimer > 0 ? -this.velocity.x * 0.5 : 0;
            }
          } else {
            const nz = dz >= 0 ? 1 : -1;
            this.position.z = p.position.z + nz * halfD;
            if (this.velocity.z * nz < 0) {
              this.velocity.z = this.hitStunTimer > 0 ? -this.velocity.z * 0.5 : 0;
            }
          }
        }
      }
    }

    if (this.position.y <= supportY) {
      this.position.y = supportY;
      if (this.velocity.y < 0) this.velocity.y = 0;
      this.isGrounded = true;
      this.jumpsRemaining = 2;
      if (supportY === 0) {
        // Keep hover off if landed on arena floor
        this.isHovering = false;
      }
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

      this.position.x = -normalX * maxR;
      this.position.z = -normalZ * maxR;

      const vDotN = this.velocity.x * normalX + this.velocity.z * normalZ;
      const impactSpeed = -vDotN;

      if (vDotN < 0) {
        this.velocity.x -= (1 + WALL_BOUNCE_RESTITUTION) * vDotN * normalX;
        this.velocity.z -= (1 + WALL_BOUNCE_RESTITUTION) * vDotN * normalZ;
      }

      if (impactSpeed >= WALL_BOUNCE_THRESHOLD && this.hitStunTimer > 0 && this.wallBounceLock <= 0) {
        this.wallBounceLock = 0.45;
        this.velocity.y = Math.max(this.velocity.y, 6.8);
        this.hitStunTimer = Math.max(this.hitStunTimer, 0.58);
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

  interpolateGuest(dt) {
    this.animTime += dt;
    if (!this.isAlive()) {
      this.group.visible = false;
      return;
    }
    this.group.visible = true;
    const alpha = 1 - Math.exp(-18 * dt);
    this.position.lerp(this.netTargetPos, alpha);

    // Smooth angle lerp
    let diff = this.netTargetYaw - this.facingAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.facingAngle += diff * alpha;

    if (this.hitFlashTimer > 0) this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    this.syncVisuals();
  }

  syncVisuals() {
    this.group.position.copy(this.position);
    this.group.rotation.y = this.facingAngle;

    this.guardSphere.visible = this.isGuarding && this.guardBrokenTimer <= 0;
    this.hoverRing.visible = this.isHovering;
    if (this.hoverRing.visible) {
      this.hoverRing.rotation.z += 0.12;
    }
    this.rockArmorGroup.visible = this.rockArmorTimer > 0;
    this.scooterSphere.visible = this.airScooterTimer > 0;
    if (this.scooterSphere.visible) {
      this.scooterSphere.rotation.x += 0.25;
      this.scooterSphere.rotation.y += 0.2;
    }

    if (this.hitFlashTimer > 0) {
      this.bodyMat.emissive.set('#ffffff');
      this.bodyMat.emissiveIntensity = 0.85;
    } else if (this.bloodbentTimer > 0) {
      this.bodyMat.emissive.set('#dc2626');
      this.bodyMat.emissiveIntensity = 0.75;
    } else if (this.asphyxiateTimer > 0) {
      this.bodyMat.emissive.set('#6366f1');
      this.bodyMat.emissiveIntensity = 0.65;
    } else if (this.superArmorTimer > 0) {
      this.bodyMat.emissive.set('#f59e0b');
      this.bodyMat.emissiveIntensity = 0.65;
    } else if (this.guardBrokenTimer > 0) {
      this.bodyMat.emissive.set('#ef4444');
      this.bodyMat.emissiveIntensity = 0.5;
    } else if (this.burnTimer > 0) {
      this.bodyMat.emissive.set('#ea580c');
      this.bodyMat.emissiveIntensity = 0.4;
    } else if (this.slowTimer > 0) {
      this.bodyMat.emissive.set('#0ea5e9');
      this.bodyMat.emissiveIntensity = 0.4;
    } else {
      this.bodyMat.emissive.set('#000000');
      this.bodyMat.emissiveIntensity = 0;
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (this.headbandTail) {
      this.headbandTail.rotation.x = 0.25 + Math.min(0.6, horizSpeed * 0.04) + Math.sin(this.animTime * 12) * 0.14;
      this.headbandTail.rotation.y = Math.sin(this.animTime * 9) * 0.18;
    }

    this.torso.rotation.y = 0;
    if (this.attackTimer > 0 || this.flameBreathTimer > 0) {
      if (this.comboStep === 2) {
        // Hit 2: Left cross + kick
        this.leftArm.rotation.x = -1.75;
        this.rightArm.rotation.x = 0.5;
        this.rightLeg.rotation.x = -1.15;
        this.leftLeg.rotation.x = 0.25;
        this.torso.rotation.x = 0.22;
        this.torso.rotation.y = -0.45;
      } else if (this.comboStep === 3) {
        // Hit 3: Heavy double slam / uppercut finisher
        this.rightArm.rotation.x = -2.1;
        this.leftArm.rotation.x = -2.1;
        this.leftLeg.rotation.x = -0.3;
        this.rightLeg.rotation.x = 0.35;
        this.torso.rotation.x = 0.38;
        this.torso.rotation.y = 0.25;
      } else {
        // Hit 1: Right punch lunge
        this.rightArm.rotation.x = -1.75;
        this.leftArm.rotation.x = 0.45;
        this.torso.rotation.x = 0.22;
        this.torso.rotation.y = 0.45;
      }
    } else if (this.isHovering) {
      this.torso.rotation.x = 0.18;
      this.leftArm.rotation.x = 0.45;
      this.rightArm.rotation.x = 0.45;
      this.leftLeg.rotation.x = 0.22;
      this.rightLeg.rotation.x = -0.15;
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
