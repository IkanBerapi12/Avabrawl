import * as THREE from 'three';

export class CombatSystem {
  constructor({ scene, vfx, cameraRig, onComboHit, onCallout }) {
    this.scene = scene;
    this.vfx = vfx;
    this.cameraRig = cameraRig;
    this.onComboHit = onComboHit;
    this.onCallout = onCallout;
    this.projectiles = [];
    this.hitStopTimer = 0;
  }

  tryMelee(attacker, defender) {
    if (
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.attackCooldown > 0 ||
      attacker.isGuarding
    ) {
      return;
    }

    attacker.faceTarget(defender.position);
    attacker.comboStep = (attacker.comboStep % 3) + 1;
    attacker.comboResetTimer = 1.05;
    attacker.attackTimer = 0.22;
    attacker.attackCooldown = attacker.comboStep === 3 ? 0.45 : 0.24;

    // Forward lunge toward target
    const forward = attacker.getForwardVector();
    attacker.velocity.x = forward.x * 10.5;
    attacker.velocity.z = forward.z * 10.5;

    const dist = attacker.position.distanceTo(defender.position);
    if (dist <= 3.35 && Math.abs(attacker.position.y - defender.position.y) <= 2.4) {
      const isFinisher = attacker.comboStep === 3;
      const dmg = attacker.stats.attackDamage * (isFinisher ? 1.55 : 1);
      const knockSpeed = isFinisher ? 21 : 5.5;
      const knockUp = isFinisher ? 5.5 : 1.5;

      this.applyHit({
        attacker,
        defender,
        damage: dmg,
        guardDrain: isFinisher ? 36 : 16,
        knockDir: forward,
        knockSpeed,
        knockUp,
        hitStun: isFinisher ? 0.55 : 0.3,
        isHeavy: isFinisher
      });
    }
  }

  tryChiDash(attacker, target) {
    const cost = 18;
    if (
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
    attacker.faceTarget(target.position);

    const dir = new THREE.Vector3().subVectors(target.position, attacker.position);
    dir.y = 0;
    if (dir.lengthSq() > 0.01) dir.normalize();
    else dir.copy(attacker.getForwardVector());

    attacker.velocity.x = dir.x * attacker.stats.dashSpeed;
    attacker.velocity.z = dir.z * attacker.stats.dashSpeed;

    this.vfx.spawnBurst(
      attacker.position.clone().add(new THREE.Vector3(0, 1.1, 0)),
      attacker.stats.color,
      10,
      7
    );
  }

  tryEvade(defender, attacker) {
    if (defender.evadeStocks <= 0 || defender.guardBrokenTimer > 0) return false;
    if (defender.hitStunTimer <= 0 && defender.attackTimer > 0) return false;

    defender.evadeStocks -= 1;
    defender.hitStunTimer = 0;
    defender.invulnTimer = 0.45;
    defender.velocity.set(0, 0, 0);

    // Vanish VFX at old spot
    this.vfx.spawnBurst(
      defender.position.clone().add(new THREE.Vector3(0, 1.2, 0)),
      defender.stats.accent,
      16,
      9
    );

    // Teleport behind attacker (Naruto substitution style)
    const behindOffset = attacker.getForwardVector().multiplyScalar(-2.8);
    defender.position.copy(attacker.position).add(behindOffset);
    defender.position.y = Math.max(0, attacker.position.y);
    defender.faceTarget(attacker.position);

    this.vfx.spawnShockwave(
      defender.position.clone().add(new THREE.Vector3(0, 0.2, 0)),
      defender.stats.color,
      2.5
    );
    if (this.onCallout) this.onCallout('SUBSTITUTION!');
    return true;
  }

  tryBlast(attacker, target) {
    const cost = 22;
    if (
      attacker.hitStunTimer > 0 ||
      attacker.guardBrokenTimer > 0 ||
      attacker.attackCooldown > 0 ||
      attacker.chi < cost
    ) {
      return;
    }

    attacker.chi -= cost;
    attacker.attackCooldown = 0.45;
    attacker.attackTimer = 0.2;
    attacker.faceTarget(target.position);

    const origin = attacker.position.clone().add(new THREE.Vector3(0, 1.35, 0));
    const targetCenter = target.position.clone().add(new THREE.Vector3(0, 1.2, 0));
    const dir = targetCenter.sub(origin).normalize();

    const geo = new THREE.SphereGeometry(0.45, 12, 10);
    const mat = new THREE.MeshBasicMaterial({ color: attacker.stats.accent });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(origin);
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      owner: attacker,
      target,
      vel: dir.multiplyScalar(28),
      life: 1.4,
      damage: attacker.stats.blastDamage
    });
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
    isHeavy
  }) {
    if (defender.invulnTimer > 0) return;

    const hitPos = defender.position.clone().add(new THREE.Vector3(0, 1.25, 0));

    if (defender.isGuarding && defender.guardBrokenTimer <= 0) {
      defender.guard -= guardDrain;
      defender.velocity.x = knockDir.x * (knockSpeed * 0.35);
      defender.velocity.z = knockDir.z * (knockSpeed * 0.35);
      this.vfx.spawnBurst(hitPos, '#fde047', 8, 6);

      if (defender.guard <= 0) {
        defender.guard = 0;
        defender.isGuarding = false;
        defender.guardBrokenTimer = 2.0;
        defender.hitStunTimer = 1.6;
        this.hitStopTimer = 0.08;
        this.cameraRig.addShake(0.45);
        this.vfx.spawnShockwave(defender.position.clone().add(new THREE.Vector3(0, 0.2, 0)), '#ef4444', 4);
        if (this.onCallout) this.onCallout('GUARD BREAK!');
      }
      return;
    }

    defender.hp = Math.max(0, defender.hp - damage);
    defender.hitStunTimer = hitStun;
    defender.hitFlashTimer = 0.14;
    defender.attackTimer = 0;
    defender.velocity.x = knockDir.x * knockSpeed;
    defender.velocity.z = knockDir.z * knockSpeed;
    defender.velocity.y = Math.max(defender.velocity.y, knockUp);

    this.vfx.spawnBurst(hitPos, attacker.stats.color, isHeavy ? 18 : 10, isHeavy ? 11 : 7);

    if (isHeavy) {
      this.hitStopTimer = 0.055;
      this.cameraRig.addShake(0.35);
    } else {
      this.cameraRig.addShake(0.12);
    }

    if (this.onComboHit) this.onComboHit(attacker);
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.mesh.position.addScaledVector(p.vel, dt);

      const targetCenter = p.target.position.clone().add(new THREE.Vector3(0, 1.2, 0));
      const hitDist = p.mesh.position.distanceTo(targetCenter);

      if (hitDist <= 1.25) {
        const knockDir = p.vel.clone().setY(0).normalize();
        this.applyHit({
          attacker: p.owner,
          defender: p.target,
          damage: p.damage,
          guardDrain: 28,
          knockDir,
          knockSpeed: 15,
          knockUp: 3.5,
          hitStun: 0.42,
          isHeavy: true
        });
        this.removeProjectile(i);
      } else if (p.life <= 0) {
        this.removeProjectile(i);
      }
    }
  }

  removeProjectile(index) {
    const p = this.projectiles[index];
    this.scene.remove(p.mesh);
    p.mesh.geometry.dispose();
    p.mesh.material.dispose();
    this.projectiles.splice(index, 1);
  }
}
