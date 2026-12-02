import * as THREE from 'three';
import { ARENA_RADIUS, WALL_HEIGHT } from './constants.js';

export class Arena {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.wallFlashes = [];
    this.scene.add(this.group);

    this.buildSkyAndLights();
    this.buildFloor();
    this.buildBoundaryWall();
  }

  buildSkyAndLights() {
    this.scene.background = new THREE.Color('#0c1426');
    this.scene.fog = new THREE.FogExp2('#0c1426', 0.011);

    const hemi = new THREE.HemisphereLight('#bae6fd', '#1e293b', 0.9);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight('#fff7ed', 1.5);
    dir.position.set(18, 32, 16);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 90;
    const d = 28;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    this.scene.add(dir);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.55);
    rimLight.position.set(-20, 12, -18);
    this.scene.add(rimLight);
  }

  buildFloor() {
    // Main arena platform (octagonal-ish 16-sided stone colosseum)
    const floorGeo = new THREE.CylinderGeometry(ARENA_RADIUS + 0.5, ARENA_RADIUS + 1.5, 2, 16);
    const floorMat = new THREE.MeshStandardMaterial({
      color: '#1e293b',
      roughness: 0.85,
      metalness: 0.15
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = -1;
    floor.receiveShadow = true;
    this.group.add(floor);

    // Center elemental emblem ring
    const innerRingGeo = new THREE.RingGeometry(4.2, 4.7, 32);
    const innerRingMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.45
    });
    const innerRing = new THREE.Mesh(innerRingGeo, innerRingMat);
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.02;
    this.group.add(innerRing);

    const midRingGeo = new THREE.RingGeometry(13.5, 13.85, 48);
    const midRingMat = new THREE.MeshBasicMaterial({
      color: '#64748b',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.35
    });
    const midRing = new THREE.Mesh(midRingGeo, midRingMat);
    midRing.rotation.x = -Math.PI / 2;
    midRing.position.y = 0.02;
    this.group.add(midRing);

    // Subtle grid lines for spatial depth while dashing
    const grid = new THREE.GridHelper(ARENA_RADIUS * 1.9, 24, '#334155', '#1e293b');
    grid.position.y = 0.01;
    this.group.add(grid);
  }

  buildBoundaryWall() {
    // Translucent energy barrier wall for clear wall-bounce feedback
    const wallGeo = new THREE.CylinderGeometry(
      ARENA_RADIUS,
      ARENA_RADIUS,
      WALL_HEIGHT,
      32,
      1,
      true
    );
    const wallMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.11,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    this.barrierMesh = new THREE.Mesh(wallGeo, wallMat);
    this.barrierMesh.position.y = WALL_HEIGHT / 2;
    this.group.add(this.barrierMesh);

    // Glowing top & bottom wall rim
    const rimGeo = new THREE.TorusGeometry(ARENA_RADIUS, 0.18, 8, 48);
    const rimMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });

    const bottomRim = new THREE.Mesh(rimGeo, rimMat);
    bottomRim.rotation.x = Math.PI / 2;
    bottomRim.position.y = 0.12;
    this.group.add(bottomRim);

    const topRim = new THREE.Mesh(rimGeo, rimMat);
    topRim.rotation.x = Math.PI / 2;
    topRim.position.y = WALL_HEIGHT;
    this.group.add(topRim);

    // Stone pillars around the perimeter
    const pillarCount = 12;
    const pillarGeo = new THREE.BoxGeometry(1.4, WALL_HEIGHT + 1.5, 1.4);
    const pillarMat = new THREE.MeshStandardMaterial({
      color: '#334155',
      roughness: 0.7,
      metalness: 0.25
    });

    for (let i = 0; i < pillarCount; i++) {
      const angle = (i / pillarCount) * Math.PI * 2;
      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(
        Math.cos(angle) * (ARENA_RADIUS + 0.75),
        (WALL_HEIGHT + 1.5) / 2 - 0.5,
        Math.sin(angle) * (ARENA_RADIUS + 0.75)
      );
      pillar.rotation.y = -angle;
      pillar.castShadow = true;
      pillar.receiveShadow = true;
      this.group.add(pillar);
    }
  }

  spawnWallBounceFlash(position, colorHex = '#38bdf8') {
    const geo = new THREE.RingGeometry(0.4, 0.9, 24);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95
    });
    const ring = new THREE.Mesh(geo, mat);
    ring.position.copy(position);

    // Face inward toward arena center
    const centerAtY = new THREE.Vector3(0, position.y, 0);
    ring.lookAt(centerAtY);

    this.scene.add(ring);
    this.wallFlashes.push({ mesh: ring, life: 0.35, maxLife: 0.35 });
  }

  update(dt) {
    for (let i = this.wallFlashes.length - 1; i >= 0; i--) {
      const f = this.wallFlashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.mesh);
        f.mesh.geometry.dispose();
        f.mesh.material.dispose();
        this.wallFlashes.splice(i, 1);
      } else {
        const t = 1 - f.life / f.maxLife;
        const scale = 1 + t * 5.2;
        f.mesh.scale.set(scale, scale, 1);
        f.mesh.material.opacity = (1 - t) * 0.9;
      }
    }
  }
}
