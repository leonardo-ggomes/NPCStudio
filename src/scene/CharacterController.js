/**
 * @module CharacterController
 * Carrega GLB, gerencia AnimationMixer, movimento relativo à câmera e câmera orbital.
 *
 * NOTA Three.js r128: crossFadeFrom() encadeado acumula estado interno corrompido.
 * Solução robusta: parar tudo, tocar o alvo com peso 1. Sem crossfade.
 */

const ANIM_HINTS = {
  idle:       ['idle','stand','breathe','rest','wait','tpose','t-pose'],
  walk:       ['walk','walking','jog'],
  run:        ['run','running','sprint','dash'],
  patrol:     ['patrol','walk'],
  stop:       ['idle','stand','stop'],
  turn_left:  ['turn_l','turnleft','turn','strafe'],
  turn_right: ['turn_r','turnright','turn','strafe'],
  attack:     ['attack','punch','slash','strike','hit'],
  jump:       ['jump','leap','hop'],
  fall:       ['fall','falling'],
  crouch:     ['crouch','duck','sneak'],
  die:        ['die','death','dead'],
};

export const DEFAULT_MOVE_KEYS = {
  // ── Movement ──────────────────────────────────────────────
  fwd:       'KeyW',
  back:      'KeyS',
  left:      'KeyA',
  right:     'KeyD',
  run:       'ShiftLeft',
  stop:      'Space',
  // ── Actions (one-shot — trigger a state while held) ───────
  jump:      'KeyF',
  attack:    'KeyE',
  interact1: 'Digit1',
  interact2: 'Digit2',
  interact3: 'Digit3',
  interact4: 'Digit4',
};

/**
 * Action keys that trigger a state while held, then revert to idle.
 * Listed separately so the UI can group them differently from movement.
 */
export const ACTION_KEYS = ['jump','attack','interact1','interact2','interact3','interact4'];

export class CharacterController {
  constructor(scene, camera) {
    this.scene  = scene;
    this.camera = camera;

    this.mesh        = null;
    this.mixer       = null;
    this.anims       = {};   // clipName -> { name, clip, action }
    this.currentAnim = null;
    this.modelHeight = 1.8;

    this.speed      = 4;
    this.turnSpeed  = 3;
    this.velocity   = new THREE.Vector3();
    this.angularVel = 0;
    this.isRunning  = false;
    this.isStopped  = false;

    this.moveKeys = { ...DEFAULT_MOVE_KEYS };

    this.camYaw        = 0;
    this.camPitch      = 0.32;
    this.camDist       = 6;
    this.CAM_PITCH_MIN = 0.05;
    this.CAM_PITCH_MAX = 1.45;
    this._camTarget    = new THREE.Vector3();
    this._camTargetPos = new THREE.Vector3();

    this.keys    = {};
    this.animMap = {};  // state -> clipName

    /** Tracks which action key was pressed this tick so StudioApp can read it */
    this.activeActionKey = null; // e.g. 'jump', 'attack', 'interact1' …

    this._targetClip   = null;
    this.previewMode   = false;
    this._previewTimer = null;
    this.onAnimChange  = null;
  }

  // ─── Loading ───────────────────────────────────────────────────────────────

  async load(url) {
    return new Promise((resolve, reject) => {
      const loader = new THREE.GLTFLoader();
      try {
        const d = new THREE.DRACOLoader();
        d.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/libs/draco/');
        loader.setDRACOLoader(d);
      } catch (_) {}
      loader.load(url, gltf => {
        this._unload();
        this._setup(gltf);
        resolve(this._modelInfo(gltf));
      }, undefined, reject);
    });
  }

  _unload() {
    if (this._previewTimer) { clearTimeout(this._previewTimer); this._previewTimer = null; }
    this.previewMode = false;
    if (this.mixer) { this.mixer.stopAllAction(); this.mixer = null; }
    if (this.mesh)  { this.scene.remove(this.mesh); this.mesh = null; }
    this.anims = {}; this.currentAnim = null; this._targetClip = null;
    this.animMap = {}; this.velocity.set(0, 0, 0); this.angularVel = 0;
  }

  _setup(gltf) {
    this.mesh = gltf.scene;
    this.mesh.traverse(n => {
      if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; }
    });

    const box    = new THREE.Box3().setFromObject(this.mesh);
    const size   = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.mesh.position.sub(center);
    this.mesh.position.y += size.y / 2;
    this.mesh.scale.setScalar(1.8 / Math.max(size.y, 0.01));
    this.modelHeight = 1.8;
    this.scene.add(this.mesh);

    this.mixer = new THREE.AnimationMixer(this.mesh);
    for (const clip of (gltf.animations ?? [])) {
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = false;
      this.anims[clip.name] = { name: clip.name, clip, action };
    }

    this._autoMapAnims();

    // Play first clip immediately
    const initial = this.animMap['idle'] ?? Object.keys(this.anims)[0] ?? null;
    if (initial) this.playAnim(initial);
  }

  _autoMapAnims() {
    const rawNames   = Object.keys(this.anims);
    const lowerNames = rawNames.map(n => n.toLowerCase());
    for (const [state, hints] of Object.entries(ANIM_HINTS)) {
      for (const hint of hints) {
        const idx = lowerNames.findIndex(n => n.includes(hint));
        if (idx !== -1) { this.animMap[state] = rawNames[idx]; break; }
      }
      if (!this.animMap[state] && rawNames.length) this.animMap[state] = rawNames[0];
    }
  }

  _modelInfo(gltf) {
    let meshCount = 0, vertCount = 0, boneCount = 0;
    gltf.scene.traverse(n => {
      if (n.isMesh) { meshCount++; vertCount += n.geometry.attributes.position?.count ?? 0; }
      if (n.isBone) boneCount++;
    });
    return { anims: Object.keys(this.anims), meshCount, vertCount, boneCount };
  }

  // ─── Animation ─────────────────────────────────────────────────────────────

  /**
   * Switch to a named clip.
   *
   * Three.js r128: crossFadeFrom() acumula estado corrompido em trocas encadeadas.
   * Abordagem confiável: parar tudo, dar reset na action alvo, play com peso 1.
   * É instantâneo — sem dissolve visual — mas 100% estável.
   */
  playAnim(name) {
    if (!this.anims[name]) return;
    if (name === this.currentAnim) return;

    // Stop every action cleanly
    for (const { action } of Object.values(this.anims)) {
      action.stop();
    }

    // Play target at full weight from beginning
    const target = this.anims[name].action;
    target.reset();
    target.setEffectiveTimeScale(1);
    target.setEffectiveWeight(1);
    target.play();

    this.currentAnim = name;
    if (this.onAnimChange) this.onAnimChange(name);
  }

  /** Called every frame by the state machine. No-op during previewMode. */
  playForState(state) {
    if (this.previewMode) return;
    const clip = this.animMap[state];
    if (!clip) return;
    if (clip === this._targetClip) return;
    this._targetClip = clip;
    this.playAnim(clip);
  }

  /** Direct play from the UI panel — freezes state machine for `dur` ms. */
  playAnimDirect(name, dur = 5000) {
    if (!this.anims[name]) return;
    this._targetClip = name;
    this.previewMode = true;
    if (this._previewTimer) clearTimeout(this._previewTimer);
    this._previewTimer = setTimeout(() => {
      this.previewMode   = false;
      this._targetClip   = null;
      this._previewTimer = null;
    }, dur);
    this.playAnim(name);
  }

  // ─── Movement ──────────────────────────────────────────────────────────────

  update(delta) {
    if (!this.mesh) return { speed:0, angularVel:0, isRunning:false, isStopped:false, hasInput:false };

    const k = this.keys, mk = this.moveKeys;
    this.isRunning = !!(k[mk.run] || k['ShiftRight']) && !k[mk.stop];
    this.isStopped = !!k[mk.stop];

    const fwd   = k[mk.fwd]   ? 1 : 0;
    const back  = k[mk.back]  ? 1 : 0;
    const left  = k[mk.left]  ? 1 : 0;
    const right = k[mk.right] ? 1 : 0;

    const moveX    = right - left;
    const moveZ    = fwd - back;
    const hasInput = (moveX !== 0 || moveZ !== 0) && !this.isStopped;
    const spd      = this.isStopped ? 0 : this.speed * (this.isRunning ? 1.9 : 1);

    // Cancel preview when user moves
    if (hasInput && this.previewMode) {
      this.previewMode = false;
      this._targetClip = null;
      if (this._previewTimer) { clearTimeout(this._previewTimer); this._previewTimer = null; }
    }

    // Detect action key presses (jump, attack, interact1-4)
    this.activeActionKey = null;
    for (const ak of ACTION_KEYS) {
      if (k[mk[ak]]) { this.activeActionKey = ak; break; }
    }

    const moveDir = new THREE.Vector3();
    if (hasInput) {
      moveDir.x = -Math.sin(this.camYaw) * moveZ + Math.cos(this.camYaw) * moveX;
      moveDir.z = -Math.cos(this.camYaw) * moveZ - Math.sin(this.camYaw) * moveX;
      moveDir.normalize();
    }

    const ROT_RATE = 12;
    if (hasInput && moveDir.lengthSq() > 0.001) {
      const targetYaw = Math.atan2(moveDir.x, moveDir.z);
      let diff = targetYaw - this.mesh.rotation.y;
      while (diff >  Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const prev = this.mesh.rotation.y;
      this.mesh.rotation.y += diff * (1 - Math.exp(-ROT_RATE * delta));
      this.angularVel = (this.mesh.rotation.y - prev) / Math.max(delta, 0.0001);
    } else {
      this.angularVel *= Math.exp(-8 * delta);
    }

    const VD = 1 - Math.exp(-14 * delta);
    this.velocity.x += ((hasInput ? moveDir.x * spd : 0) - this.velocity.x) * VD;
    this.velocity.z += ((hasInput ? moveDir.z * spd : 0) - this.velocity.z) * VD;
    this.velocity.y  = 0;

    this.mesh.position.addScaledVector(this.velocity, delta);
    this.mesh.position.y = 0;

    return { speed: this.velocity.length(), angularVel: this.angularVel,
             isRunning: this.isRunning, isStopped: this.isStopped, hasInput };
  }

  // ─── Camera ────────────────────────────────────────────────────────────────

  orbitDrag(dx, dy, s = 0.006) {
    this.camYaw  -= dx * s;
    this.camPitch = Math.max(this.CAM_PITCH_MIN, Math.min(this.CAM_PITCH_MAX, this.camPitch + dy * s));
  }

  orbitZoom(d) {
    this.camDist = Math.max(1.5, Math.min(30, this.camDist + d * 0.01));
  }

  updateCamera(delta, rate = 10) {
    if (!this.mesh) return;
    const p = this.mesh.position;
    this._camTarget.set(p.x, p.y + this.modelHeight * 0.55, p.z);
    this._camTargetPos.set(
      p.x + this.camDist * Math.sin(this.camYaw)   * Math.cos(this.camPitch),
      p.y + this.camDist * Math.sin(this.camPitch) + 0.3,
      p.z + this.camDist * Math.cos(this.camYaw)   * Math.cos(this.camPitch)
    );
    this.camera.position.lerp(this._camTargetPos, 1 - Math.exp(-rate * delta));
    this.camera.lookAt(this._camTarget);
  }

  updateMixer(delta) { if (this.mixer) this.mixer.update(delta); }
  dispose()          { this._unload(); }
}