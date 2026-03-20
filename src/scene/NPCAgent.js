/**
 * @module NPCAgent
 * @description Agente NPC autônomo para o modo Live.
 * Carrega um GLB, usa um NPCBrain treinado para decidir estados,
 * e executa comportamentos de patrulha e reação ao player.
 */

import { NPCBrain } from '../core/NPCBrain.js';
import { BrainHUD  } from '../core/BrainHUD.js';

/** State colors for the ring indicator */
const STATE_COLORS = {
  idle:       0x47ffe8,
  walk:       0x00b894,
  run:        0xff9f43,
  patrol:     0x6c5ce7,
  attack:     0xff4757,
  flee:       0xfdcb6e,
  stop:       0x636e72,
  turn_left:  0x74b9ff,
  turn_right: 0x74b9ff,
};

export class NPCAgent {
  /**
   * @param {object}         opts
   * @param {THREE.Scene}    opts.scene
   * @param {THREE.Vector3}  opts.spawnPos
   * @param {string}         opts.brainJSON       serialized NPCBrain
   * @param {THREE.Group}    opts.templateMesh    clone source (shared GLB)
   * @param {THREE.AnimationClip[]} opts.clips
   * @param {Record<string,string>} opts.animMap  state → clip name
   * @param {HTMLCanvasElement}     [opts.hudCanvas]
   * @param {number}         [opts.id=0]
   */
  constructor(opts) {
    this.scene    = opts.scene;
    this.id       = opts.id ?? 0;

    // Brain
    this.brain = NPCBrain.load(opts.brainJSON, { stateMinTime: 600 });
    this.brain.onStateChange = (s) => this._onStateChange(s);

    // Mesh (clone from template)
    this.mesh = opts.templateMesh.clone();
    this.mesh.position.copy(opts.spawnPos);
    this.scene.add(this.mesh);

    // State ring indicator
    const ringGeo = new THREE.TorusGeometry(0.5, 0.04, 8, 32);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x47ffe8 });
    this._ring = new THREE.Mesh(ringGeo, ringMat);
    this._ring.rotation.x = Math.PI / 2;
    this._ring.position.y = 0.05;
    this.mesh.add(this._ring);

    // Animation mixer
    this.mixer   = new THREE.AnimationMixer(this.mesh);
    this.actions = {};
    this.animMap = opts.animMap ?? {};
    for (const clip of (opts.clips ?? [])) {
      const a = this.mixer.clipAction(clip);
      a.setLoop(THREE.LoopRepeat, Infinity);
      this.actions[clip.name] = a;
    }
    this._currentAnim = null;

    // Movement
    this.velocity   = new THREE.Vector3();
    this.modelH     = 1.8;
    this._waypoints = this._genWaypoints(opts.spawnPos, 6, 4);
    this._wpIdx     = 0;

    // HUD
    this.hud = null;
    if (opts.hudCanvas) {
      this.hud = new BrainHUD(opts.hudCanvas, { label: `NPC ${this.id}` });
      this.hud.bind(this.brain._nn, this.brain.states);
    }

    // Play initial anim
    this._playForState('idle');
  }

  // ── Update ────────────────────────────────────────────────────────────────

  /**
   * @param {number}         delta      seconds
   * @param {THREE.Vector3}  playerPos  player world position
   */
  update(delta, playerPos) {
    if (!this.mesh) return;

    const myPos     = this.mesh.position;
    const distToP   = myPos.distanceTo(playerPos);
    const maxDist   = 20;

    // Compute sensors
    const sensors = {
      nearPlayer:  Math.max(0, 1 - distToP / maxDist),
      health:      1,    // could be wired to a health system
      onPath:      this._onPathSensor(),
      obstacle:    0,    // could be wired to raycasting
      speed:       Math.min(1, this.velocity.length() / 6),
    };

    this.brain.sense(sensors);
    this.brain.step(delta * 1000);

    const state = this.brain.currentState;
    const speed = this._speedForState(state);

    this._executeMovement(state, speed, playerPos, delta);
    this._playForState(state);
    this._updateRingColor(state);

    if (this.mixer) this.mixer.update(delta);
    if (this.hud)   this.hud.render(delta * 1000);
  }

  // ── Movement execution ────────────────────────────────────────────────────

  _executeMovement(state, speed, playerPos, delta) {
    const myPos = this.mesh.position;
    let target  = null;

    switch (state) {
      case 'patrol': {
        const wp = this._waypoints[this._wpIdx % this._waypoints.length];
        target = wp;
        if (myPos.distanceTo(wp) < 0.8) this._wpIdx++;
        break;
      }
      case 'run':
      case 'attack':
        target = playerPos;
        break;
      case 'flee': {
        const away = myPos.clone().sub(playerPos).normalize().multiplyScalar(8);
        target = myPos.clone().add(away);
        break;
      }
      case 'walk':
        target = this._waypoints[this._wpIdx % this._waypoints.length];
        break;
      default:
        target = null;
    }

    if (target && speed > 0) {
      const dir = new THREE.Vector3().subVectors(target, myPos);
      dir.y = 0;
      if (dir.lengthSq() > 0.01) {
        dir.normalize();

        // Exponential velocity smoothing — frame-rate independent
        const VEL_RATE = 10;
        const vDecay   = 1 - Math.exp(-VEL_RATE * delta);
        this.velocity.x += (dir.x * speed - this.velocity.x) * vDecay;
        this.velocity.z += (dir.z * speed - this.velocity.z) * vDecay;

        // Exponential rotation toward movement direction
        const targetYaw = Math.atan2(this.velocity.x, this.velocity.z);
        let diff = targetYaw - this.mesh.rotation.y;
        while (diff >  Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const ROT_RATE = 8;
        this.mesh.rotation.y += diff * (1 - Math.exp(-ROT_RATE * delta));
      }
    } else {
      // Decelerate
      const decay = Math.exp(-12 * delta);
      this.velocity.x *= decay;
      this.velocity.z *= decay;
    }

    this.mesh.position.addScaledVector(this.velocity, delta);
    this.mesh.position.y = 0;

    // World bounds
    this.mesh.position.x = Math.max(-40, Math.min(40, this.mesh.position.x));
    this.mesh.position.z = Math.max(-40, Math.min(40, this.mesh.position.z));
  }

  _speedForState(state) {
    return { idle: 0, stop: 0, walk: 2, run: 5, patrol: 2.5, attack: 4, flee: 6 }[state] ?? 0;
  }

  _onPathSensor() {
    const wp = this._waypoints[this._wpIdx % this._waypoints.length];
    const d  = this.mesh.position.distanceTo(wp);
    return Math.max(0, 1 - d / 8);
  }

  // ── Animation ─────────────────────────────────────────────────────────────

  _playForState(state) {
    const name = this.animMap[state];
    if (!name || name === this._currentAnim) return;
    const next = this.actions[name];
    if (!next) return;
    next.reset().setEffectiveTimeScale(1).setEffectiveWeight(1);
    if (this._currentAnim && this.actions[this._currentAnim]) {
      next.fadeIn(0.25);
      this.actions[this._currentAnim].fadeOut(0.25);
    } else {
      next.play();
    }
    this._currentAnim = name;
  }

  // ── Visuals ───────────────────────────────────────────────────────────────

  _onStateChange(state) {
    this._updateRingColor(state);
  }

  _updateRingColor(state) {
    const col = STATE_COLORS[state] ?? 0x47ffe8;
    this._ring.material.color.setHex(col);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  _genWaypoints(center, radius, count) {
    const pts = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      pts.push(new THREE.Vector3(
        center.x + Math.cos(a) * radius * (0.7 + Math.random() * 0.6),
        0,
        center.z + Math.sin(a) * radius * (0.7 + Math.random() * 0.6),
      ));
    }
    return pts;
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────

  dispose() {
    this.scene.remove(this.mesh);
    if (this.mixer) this.mixer.stopAllAction();
  }
}