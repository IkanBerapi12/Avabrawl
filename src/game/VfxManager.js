import * as THREE from 'three';

export class VfxManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.rings = [];
    this.slashes = [];
    this.beams = [];

    this.sharedSparkGeo = new THREE.OctahedronGeometry(0.18, 0);
    this.sharedOrbGeo = new THREE.SphereGeometry(0.22, 8, 6);
  }

  spawnBurst(position, colorHex, count = 12, speed = 8) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? '#ffffff' : colorHex,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(this.sharedSparkGeo, mat);
      mesh.position.copy(position);

      const dir = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() * 0.9 + 0.05,
        Math.random() - 0.5
      ).normalize();

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: dir.multiplyScalar(speed * (0.45 + Math.random() * 0.75)),
        life: 0.25 + Math.random() * 0.25,
        maxLife: 0.5,
        gravity: 16
      });
    }
  }

  spawnTrailOrb(position, colorHex, scale = 1.0, life = 0.2) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85
    });
    const mesh = new THREE.Mesh(this.sharedOrbGeo, mat);
    mesh.position.copy(position);
    mesh.scale.setScalar(scale);
    this.scene.add(mesh);
    this.particles.push({
      mesh,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 1.2, (Math.random() - 0.5) * 1.4),
      life,
      maxLife: life,
      gravity: 0
    });
  }

  spawnShockwave(position, colorHex, maxScale = 4.5) {
    const geo = new THREE.RingGeometry(0.4, 0.75, 28);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(position);
    ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);

    this.rings.push({
      mesh: ring,
      life: 0.34,
      maxLife: 0.34,
      maxScale
    });
  }

  spawnSlashArc(position, yaw, step = 1, elementId = 'fire', colorHex = '#ff5722', accentHex = '#ffbe0b') {
    const group = new THREE.Group();
    const radius = elementId === 'water' ? 2.4 : step === 3 ? 2.3 : 1.85;
    const arcLen = step === 3 ? Math.PI * 1.35 : Math.PI * 0.95;

    const outer = new THREE.Mesh(
      new THREE.TorusGeometry(radius, step === 3 ? 0.16 : 0.11, 6, 18, arcLen),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.9 })
    );
    const inner = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.96, 0.055, 6, 18, arcLen),
      new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.95 })
    );
    group.add(outer, inner);

    group.position.copy(position).add(new THREE.Vector3(0, 1.25, 0));
    group.rotation.order = 'YXZ';
    group.rotation.y = yaw - arcLen * 0.5;
    group.rotation.x = Math.PI / 2;

    if (step === 1) group.rotation.z = 0.42;
    else if (step === 2) group.rotation.z = -0.42;
    else group.rotation.z = 0.08;

    this.scene.add(group);
    this.slashes.push({
      group,
      outer,
      inner,
      life: step === 3 ? 0.24 : 0.18,
      maxLife: step === 3 ? 0.24 : 0.18,
      spinDir: step === 2 ? -1 : 1
    });

    // Add elemental flourish sparks along slash front
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const frontPos = position.clone().add(new THREE.Vector3(0, 1.2, 0)).addScaledVector(forward, 1.65);
    this.spawnBurst(frontPos, accentHex, step === 3 ? 10 : 5, step === 3 ? 9 : 6);
  }

  spawnWaterWhip(startPos, forwardDir, length = 7.4) {
    const group = new THREE.Group();
    const segments = 10;
    for (let i = 0; i < segments; i++) {
      const t = i / (segments - 1);
      const r = 0.22 * (1 - t * 0.65);
      const seg = new THREE.Mesh(
        new THREE.SphereGeometry(r, 8, 6),
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#06b6d4' : '#e0f2fe',
          transparent: true,
          opacity: 0.92
        })
      );
      const waveOffset = Math.sin(t * Math.PI * 2.2) * 0.55;
      seg.position.set(waveOffset, Math.sin(t * Math.PI) * 0.35, t * length);
      group.add(seg);
    }
    group.position.copy(startPos);
    group.lookAt(startPos.clone().add(forwardDir));
    this.scene.add(group);
    this.beams.push({ mesh: group, life: 0.24, maxLife: 0.24 });
  }

  spawnBreathFlame(origin, forwardDir) {
    const spread = new THREE.Vector3(
      forwardDir.x + (Math.random() - 0.5) * 0.42,
      forwardDir.y + (Math.random() - 0.3) * 0.25,
      forwardDir.z + (Math.random() - 0.5) * 0.42
    ).normalize();

    const mat = new THREE.MeshBasicMaterial({
      color: Math.random() < 0.4 ? '#fde047' : '#ff5722',
      transparent: true,
      opacity: 0.92
    });
    const mesh = new THREE.Mesh(this.sharedOrbGeo, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(1.2);
    this.scene.add(mesh);

    this.particles.push({
      mesh,
      vel: spread.multiplyScalar(15 + Math.random() * 6),
      life: 0.34,
      maxLife: 0.34,
      gravity: -4, // Fire rises slightly!
      grow: true
    });
  }

  spawnLightningBolt(origin, dir, length = 26) {
    const group = new THREE.Group();
    const segments = 12;
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, dir).normalize();

    let prev = origin.clone();
    for (let i = 1; i <= segments; i++) {
      const t = i / segments;
      const jitter = i === segments ? 0 : 0.85;
      const next = origin
        .clone()
        .addScaledVector(dir, t * length)
        .addScaledVector(right, (Math.random() - 0.5) * jitter * 2)
        .addScaledVector(up, (Math.random() - 0.5) * jitter * 1.4);

      const segVec = new THREE.Vector3().subVectors(next, prev);
      const segLen = segVec.length();
      const mid = prev.clone().addScaledVector(segVec, 0.5);

      const outer = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, segLen, 6),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.85 })
      );
      const inner = new THREE.Mesh(
        new THREE.CylinderGeometry(0.1, 0.1, segLen, 6),
        new THREE.MeshBasicMaterial({ color: '#ffffff' })
      );
      const segGroup = new THREE.Group();
      segGroup.add(outer, inner);
      segGroup.position.copy(mid);
      segGroup.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), segVec.clone().normalize());
      group.add(segGroup);

      prev = next;
    }

    this.scene.add(group);
    this.beams.push({ mesh: group, life: 0.42, maxLife: 0.42 });
  }

  update(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.mesh);
        p.mesh.material.dispose();
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= p.gravity * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += 8 * dt;
        p.mesh.rotation.y += 8 * dt;
        const alpha = Math.max(0, p.life / p.maxLife);
        p.mesh.material.opacity = alpha;
        if (p.grow) {
          p.mesh.scale.setScalar(1.2 + (1 - alpha) * 2.4);
        } else {
          p.mesh.scale.setScalar(0.35 + alpha * 0.75);
        }
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        this.rings.splice(i, 1);
      } else {
        const t = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(1 + t * r.maxScale);
        r.mesh.material.opacity = 1 - t;
      }
    }

    for (let i = this.slashes.length - 1; i >= 0; i--) {
      const s = this.slashes[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.group);
        this.slashes.splice(i, 1);
      } else {
        const t = 1 - s.life / s.maxLife;
        s.group.rotation.y += s.spinDir * 7.5 * dt;
        s.group.scale.setScalar(1 + t * 0.35);
        s.outer.material.opacity = (1 - t) * 0.9;
        s.inner.material.opacity = 1 - t;
      }
    }

    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.scene.remove(b.mesh);
        this.beams.splice(i, 1);
      } else {
        const alpha = b.life / b.maxLife;
        b.mesh.traverse((child) => {
          if (child.material && child.material.transparent) {
            child.material.opacity = alpha;
          }
        });
      }
    }
  }
}
