import * as THREE from 'three';
import { H } from './terrain.js';
import { litMaterial } from './env.js';
import { PALETTE } from './world.js';

export class Skateboard {

  constructor(x, z, ui) {
    this.x = x; this.z = z; this.ui = ui; this.riding = false; this.wheelSpin = 0;
    this.group = new THREE.Group();
    this.group.name = 'skateboard';
    const deckMat = litMaterial({ color: '#17171a' });
    const truckMat = litMaterial({ color: '#b8b8b2' });
    const wheelMat = litMaterial({ color: '#f5f4ed' });

    const add = (geometry, material, x0, y0, z0) => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x0, y0, z0);
      mesh.castShadow = mesh.receiveShadow = true;
      this.group.add(mesh);
      return mesh;
    };

    const shape = new THREE.Shape();
    shape.moveTo(-0.12, -0.5);
    shape.quadraticCurveTo(-0.16, -0.5, -0.16, -0.4);
    shape.lineTo(-0.16, 0.4);
    shape.quadraticCurveTo(-0.16, 0.55, 0, 0.55);
    shape.quadraticCurveTo(0.16, 0.55, 0.16, 0.4);
    shape.lineTo(0.16, -0.4);
    shape.quadraticCurveTo(0.16, -0.5, 0.12, -0.5);
    shape.quadraticCurveTo(0, -0.55, -0.12, -0.5);
    const deck = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055, bevelEnabled: true, bevelThickness: 0.008,
      bevelSize: 0.012, bevelSegments: 1, curveSegments: 8,
    });
    deck.rotateX(-Math.PI / 2);
    add(deck, deckMat, 0, 0.16, 0);

    this.wheels = [];
    for (const z0 of [-0.31, 0.31]) {
      add(new THREE.BoxGeometry(0.36, 0.025, 0.045), truckMat, 0, 0.09, z0);
      for (const x0 of [-0.19, 0.19]) {
        const wheel = add(new THREE.CylinderGeometry(0.06, 0.06, 0.045, 8), wheelMat, x0, 0.065, z0);
        wheel.rotation.z = Math.PI / 2;
        this.wheels.push(wheel);
      }
    }

    this.place();
  }

  place() {
    this.group.position.set(this.x, H(this.x, this.z), this.z);
    this.group.rotation.set(0, 0, 0);
  }

  interact(x, z, input, player) {
    if (this.riding) return false;
    if (Math.hypot(this.x - x, this.z - z) > 2.8) return false;
    this.ui.prompt(this.ui.touch ? '🥤 tap to skateboard' : '<b>E</b> skateboard');
    if (input.consume('act')) this.mount(player);
    return true;
  }

  mount(player) {
    this.riding = true;
    this.savedDist = player.dist;
    player.speedMultiplier = 5;
    player.jumpMultiplier = 3;
    player.rideHeight = 0.2;
    player.ch.skateboarding = true;
    player.camYaw = player.face;
    player.ch.root.rotation.y = player.face + Math.PI + Math.PI / 2;
    this.group.rotation.y = player.face + Math.PI;
    document.body.classList.add('skateboarding');
    this.ui.banner('Skateboard', 'WASD ride · Space jump (3×) · E dismount');
  }

  dismount(player) {
    if (!this.riding) return;
    this.x = player.pos.x; this.z = player.pos.z;
    this.riding = false;
    player.speedMultiplier = 1;
    player.jumpMultiplier = 1;
    player.rideHeight = 0;
    player.ch.skateboarding = false;
    player.speed = 0;
    player.dist = this.savedDist || 4.6;
    player.place(this.x + Math.cos(player.face) * 0.8, this.z - Math.sin(player.face) * 0.8, player.face);
    document.body.classList.remove('skateboarding');
    this.place();
    this.ui.prompt('');
  }

  update(dt, input, player, camera, buzz = 0) {
    if (!this.riding) return;
    player.update(dt, input, camera, buzz);
    this.x = player.pos.x; this.z = player.pos.z;
    this.group.position.set(this.x, player.pos.y, this.z);
    this.group.rotation.set(
      player.onGround ? 0 : THREE.MathUtils.clamp(player.vy * -0.035, -0.35, 0.35),
      player.face + Math.PI,
      THREE.MathUtils.clamp(input.axis().x * -0.08, -0.12, 0.12),
    );
    this.wheelSpin += player.speed * dt / 0.06;
    for (const wheel of this.wheels) wheel.rotation.x = this.wheelSpin;
    this.ui.prompt(this.ui.touch ? '🥤 dismount · ⤒ jump' : '<b>E</b> dismount · <b>Space</b> jump');
    if (input.consume('act')) this.dismount(player);
  }
}