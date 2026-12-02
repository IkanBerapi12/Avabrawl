import * as THREE from 'three';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.currentPos = new THREE.Vector3(0, 6, 14);
    this.currentLook = new THREE.Vector3(0, 1.5, 0);
    this.shakeIntensity = 0;
  }

  addShake(amount) {
    this.shakeIntensity = Math.min(1.2, Math.max(this.shakeIntensity, amount));
  }

  update(player, target, dt) {
    if (!player) return;

    const pPos = player.position;
    let toTarget = new THREE.Vector3(0, 0, -1);

    if (target) {
      toTarget.subVectors(target.position, pPos);
      toTarget.y = 0;
      if (toTarget.lengthSq() > 0.01) {
        toTarget.normalize();
      } else {
        toTarget.set(0, 0, -1);
      }
    }

    // Over-the-shoulder Naruto-style lock-on framing
    const right = new THREE.Vector3().crossVectors(toTarget, new THREE.Vector3(0, 1, 0)).normalize();
    const desiredPos = pPos
      .clone()
      .addScaledVector(toTarget, -7.8)
      .addScaledVector(right, 1.45);
    desiredPos.y = Math.max(2.6, pPos.y + 3.4);

    const desiredLook = target
      ? pPos.clone().lerp(target.position, 0.58).add(new THREE.Vector3(0, 1.4, 0))
      : pPos.clone().addScaledVector(toTarget, 6).add(new THREE.Vector3(0, 1.4, 0));

    const smooth = 1 - Math.exp(-9 * dt);
    this.currentPos.lerp(desiredPos, smooth);
    this.currentLook.lerp(desiredLook, smooth);

    this.camera.position.copy(this.currentPos);
    if (this.shakeIntensity > 0.005) {
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity *= Math.exp(-12 * dt);
    } else {
      this.shakeIntensity = 0;
    }

    this.camera.lookAt(this.currentLook);
  }
}
