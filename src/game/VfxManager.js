import * as THREE from 'three';

export class VfxManager {
  constructor(scene) {
    this.scene = scene;
    this.particles = [];
    this.rings = [];
  }

  spawnBurst(position, colorHex, count = 12, speed = 8) {
    const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 1
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(position);

      const dir = new THREE.Vector3(
        Math.random() - 0.5,
        Math.random() * 0.8 + 0.1,
        Math.random() - 0.5
      ).normalize();

      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: dir.multiplyScalar(speed * (0.5 + Math.random() * 0.7)),
        life: 0.28 + Math.random() * 0.22,
        maxLife: 0.5
      });
    }
  }

  spawnShockwave(position, colorHex, maxScale = 4.5) {
    const geo = new THREE.RingGeometry(0.35, 0.6, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(position);
    ring.rotation.x = -Math.PI / 2;
    this.scene.add(ring);

    this.rings.push({
      mesh: ring,
      life: 0.3,
      maxLife: 0.3,
      maxScale
    });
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
        p.vel.y -= 18 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += 8 * dt;
        p.mesh.rotation.y += 8 * dt;
        const alpha = Math.max(0, p.life / p.maxLife);
        p.mesh.material.opacity = alpha;
        p.mesh.scale.setScalar(0.5 + alpha * 0.8);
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
  }
}
