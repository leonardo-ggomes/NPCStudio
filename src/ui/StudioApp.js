/**
 * @module StudioApp
 * @description Orquestrador principal do NPCBrain Studio.
 * Conecta SceneManager, CharacterController, NPCBrain, BrainHUD,
 * InputManager e TrainingSession em um loop coeso.
 *
 * Modos:
 *  - STUDIO  : editor com painéis, gravação de treino, inspeção de animações
 *  - LIVE    : gameplay fullscreen com player controlado + NPCs treinados autônomos
 */

import { SceneManager       } from '../scene/SceneManager.js';
import { CharacterController } from '../scene/CharacterController.js';
import { NPCAgent            } from '../scene/NPCAgent.js';
import { NPCBrain            } from '../core/NPCBrain.js';
import { NeuralNetwork       } from '../core/NeuralNetwork.js';
import { BrainHUD            } from '../core/BrainHUD.js';
import { InputManager        } from '../utils/InputManager.js';
import { TrainingSession     } from '../utils/TrainingSession.js';
import { StudioUI            } from './StudioUI.js';

/** @typedef {'studio'|'live'} AppMode */

const STATES    = ['idle', 'walk', 'run', 'patrol', 'stop', 'turn_left', 'turn_right', 'attack', 'jump', 'interact1', 'interact2', 'interact3', 'interact4'];
const SNSR_KEYS = ['speed', 'angular', 'isMoving', 'isRunning', 'turning', 'stopped'];
const DEFAULT_MODEL_URL = './assets/human_model.glb';

export class StudioApp {
  constructor() {
    // ── DOM refs ──────────────────────────────────────────────
    this._vp          = document.getElementById('viewport');
    this._canvas3d    = document.getElementById('three-canvas');
    this._hudCanvas   = document.getElementById('brain-hud');
    this._liveOverlay = document.getElementById('live-overlay');

    // ── Mode ──────────────────────────────────────────────────
    /** @type {AppMode} */
    this.mode = 'studio';

    // ── Modules ───────────────────────────────────────────────
    this.scene    = new SceneManager(this._canvas3d, this._vp);
    this.input    = new InputManager(this._canvas3d);
    this.player   = new CharacterController(this.scene.scene, this.scene.camera);
    this.training = new TrainingSession();
    this.ui       = new StudioUI(this);

    // Bind input → orbit
    this.input.onOrbitDrag = (dx, dy) => this.player.orbitDrag(dx, dy);
    this.input.onZoom      = (d)      => {
      this.player.orbitZoom(d);
      this.ui.syncCamDist(this.player.camDist);
    };
    this.player.keys = this.input.keys;

    // ── Brain & HUD ───────────────────────────────────────────
    this.nn  = null; // NeuralNetwork (built when model loads)
    this.hud = new BrainHUD(this._hudCanvas, { label: 'PLAYER BRAIN' });

    // ── Live NPCs ─────────────────────────────────────────────
    /** @type {NPCAgent[]} */
    this._npcs = [];

    // ── Training session callbacks ────────────────────────────
    this.training.onSampleAdded = n => this.ui.updateSampleCount(n);

    // ── Animation key bindings: state → key char ─────────────
    // e.g. { idle: 'q', walk: 'w', run: 'r' }
    /** @type {Record<string,string>} */
    this._animKeyBindings = {};

    // ── Performance ───────────────────────────────────────────
    this._lastTime     = performance.now();
    this._fpsBuffer    = new Float32Array(60);
    this._fpsIdx       = 0;
    this._fpsNext      = 0;

    // ── Auto-load default model ───────────────────────────────
    this._tryLoadDefault();
  }

  // ── Initialization ────────────────────────────────────────────────────────

  async _tryLoadDefault() {
    try {
      const res = await fetch(DEFAULT_MODEL_URL, { method: 'HEAD' });
      if (res.ok) await this.loadModel(DEFAULT_MODEL_URL, false);
    } catch (_) {
      // No default model — wait for user import
    }
  }

  /**
   * Load a GLB from URL or File object.
   * @param {string|File} src
   * @param {boolean}     [revokeURL=true]
   */
  async loadModel(src, revokeURL = true) {
    const url = src instanceof File ? URL.createObjectURL(src) : src;
    this.ui.setStatus('LOADING…', 'idle');

    try {
      const info = await this.player.load(url);

      // Build / rebuild brain topology
      this._buildBrain();

      // Bind HUD
      this.hud.bind(this.nn, STATES);
      this.hud.setState(STATES[0]);

      // Notify UI
      this.ui.onModelLoaded(info, this.player);

      this.ui.setStatus('MODEL LOADED', 'live');
    } catch (err) {
      this.ui.setStatus('LOAD ERROR', 'idle');
      console.error('[StudioApp] load error:', err);
    } finally {
      if (revokeURL && src instanceof File) URL.revokeObjectURL(url);
    }
  }

  // ── Brain ─────────────────────────────────────────────────────────────────

  _buildBrain(opts = {}) {
    const h1  = opts.h1 ?? parseInt(document.getElementById('ctrl-h1')?.value ?? 8);
    const h2  = opts.h2 ?? parseInt(document.getElementById('ctrl-h2')?.value ?? 8);
    const lr  = opts.lr ?? parseFloat(document.getElementById('ctrl-lr')?.value ?? 4) / 100;
    const hidden = h2 > 0 ? [h1, h2] : [h1];
    const topo   = [SNSR_KEYS.length, ...hidden, STATES.length];

    this.nn = new NeuralNetwork(topo, { lr, activation: 'sigmoid' });
    if (this.hud) this.hud.bind(this.nn, STATES);
  }

  resetBrain() {
    this._buildBrain();
    this.training.trainedStates.clear();
    this.ui.onBrainReset();
  }

  loadBrain(json) {
    try {
      const d  = typeof json === 'string' ? JSON.parse(json) : json;
      this.nn  = NeuralNetwork.deserialize(d.nn ?? d);
      this.hud.bind(this.nn, STATES);
      this.ui.log('Brain loaded.', true);
    } catch (e) {
      this.ui.log('Failed to load brain: ' + e.message);
    }
  }

  exportBrain() {
    if (!this.nn) return;
    const data = JSON.stringify({
      v:          3,
      states:     STATES,
      sensorKeys: SNSR_KEYS,
      nn:         JSON.parse(this.nn.serialize()),
    });
    const a = document.createElement('a');
    a.href     = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    a.download = 'npc-brain.json';
    a.click();
    this.ui.log('Brain exported.', true);
  }

  // ── Training ──────────────────────────────────────────────────────────────

  startRecording(state) {
    this.training.startRecording(state);
    this.ui.setStatus('RECORDING', 'rec');
  }

  stopRecording() {
    this.training.stopRecording();
    this.ui.setStatus('MODEL LOADED', 'live');
    this.ui.log(`Recording stopped — ${this.training.dataset.length} samples.`);
  }

  startTraining() {
    if (!this.nn) this._buildBrain();
    const epochs  = parseInt(document.getElementById('ctrl-epochs')?.value ?? 400);
    const REPORT  = Math.max(1, (epochs / 20) | 0);
    let   lastRep = 0;

    this.ui.onTrainingStart();
    this.training.trainAsync(
      this.nn,
      STATES,
      epochs,
      (ep, err) => {
        const pct = ep / epochs;
        this.ui.setTrainProgress(pct);
        if (ep - lastRep >= REPORT) {
          this.ui.log(`ep ${ep}/${epochs}  err ${(err * 100).toFixed(3)}%`);
          lastRep = ep;
        }
      },
      () => this.ui.onTrainingDone(this.training.trainedStates)
    );
  }

  // ── Mode switching ────────────────────────────────────────────────────────

  enterLive() {
    if (!this.player.mesh) { this.ui.log('Load a model first.'); return; }
    this.mode = 'live';
    this.scene.setLiveMode(true);
    this._liveOverlay.classList.add('active');
    this._spawnNPCs();
    this.ui.onModeChange('live');
  }

  exitLive() {
    this.mode = 'studio';
    this.scene.setLiveMode(false);
    this._liveOverlay.classList.remove('active');
    this._destroyNPCs();
    this.ui.onModeChange('studio');
  }

  toggleLive() {
    this.mode === 'live' ? this.exitLive() : this.enterLive();
  }

  // ── NPCs ──────────────────────────────────────────────────────────────────

  _spawnNPCs() {
    if (!this.nn || this.nn.trainCount === 0) return;
    const brainJSON = JSON.stringify({
      v: 3, states: STATES, sensorKeys: SNSR_KEYS,
      nn: JSON.parse(this.nn.serialize()),
    });

    const spawnPositions = [
      new THREE.Vector3( 8, 0,  8),
      new THREE.Vector3(-8, 0,  8),
      new THREE.Vector3( 8, 0, -8),
    ];

    const template = this.player.mesh.clone();
    // Dim NPC slightly
    template.traverse(n => {
      if (n.isMesh && n.material) {
        n.material = n.material.clone();
        n.material.color?.multiplyScalar(0.6);
      }
    });

    spawnPositions.forEach((pos, i) => {
      const npc = new NPCAgent({
        scene:        this.scene.scene,
        spawnPos:     pos,
        brainJSON,
        templateMesh: template,
        clips:        Object.values(this.player.anims).map(a => a.clip),
        animMap:      { ...this.player.animMap },
        id:           i + 1,
      });
      this._npcs.push(npc);
    });
  }

  _destroyNPCs() {
    this._npcs.forEach(n => n.dispose());
    this._npcs = [];
  }

  // ── Sensors ───────────────────────────────────────────────────────────────

  /**
   * Compute sensor vector from current movement state.
   * @param {{speed:number, angularVel:number, isRunning:boolean, isStopped:boolean}} mv
   * @returns {number[]}
   */
  _computeSensors(mv) {
    return [
      Math.min(1, mv.speed / Math.max(this.player.speed, 0.01)),
      Math.min(1, Math.abs(mv.angularVel) / (this.player.turnSpeed * 1.2)),
      mv.speed > 0.05 ? 1 : 0,
      mv.isRunning && mv.speed > 0.05 ? 1 : 0,
      Math.abs(mv.angularVel) > 0.3 ? Math.min(1, Math.abs(mv.angularVel) / this.player.turnSpeed) : 0,
      mv.isStopped ? 1 : 0,
    ];
  }

  /** Derive rule-based state (used when brain has no training) */
  _deriveState(mv) {
    // Action keys take priority — they trigger a specific state while held
    const ak = this.player.activeActionKey;
    if (ak) {
      // Map action key name to state name
      // 'attack' -> 'attack', 'jump' -> 'jump', 'interact1' -> 'interact1', etc.
      if (STATES.includes(ak)) return ak;
    }
    if (mv.isStopped) return 'stop';
    if (mv.speed > 0.1) {
      if (mv.isRunning) return 'run';
      if (Math.abs(mv.angularVel) > this.player.turnSpeed * 0.5)
        return mv.angularVel > 0 ? 'turn_right' : 'turn_left';
      return 'walk';
    }
    if (Math.abs(mv.angularVel) > 0.3)
      return mv.angularVel > 0 ? 'turn_right' : 'turn_left';
    return 'idle';
  }

  // ── Main loop ─────────────────────────────────────────────────────────────

  start() {
    const loop = () => {
      requestAnimationFrame(loop);

      const now   = performance.now();
      const delta = Math.min((now - this._lastTime) / 1000, 0.1);
      this._lastTime = now;

      this._updateFPS(delta, now);

      if (this.player.mesh) {
        // Movement
        const mv      = this.player.update(delta);
        const sensors = this._computeSensors(mv);

        // State inference
        let state;
        if (this.nn && this.nn.trainCount > 0) {
          state = STATES[this.nn.predictClass(sensors)];
        } else {
          state = this._deriveState(mv);
        }

        // Action keys cancel preview mode so the state machine fires immediately
        if (this.player.activeActionKey) {
          this.player.previewMode  = false;
          this.player._targetClip  = null;
          if (this.player._previewTimer) {
            clearTimeout(this.player._previewTimer);
            this.player._previewTimer = null;
          }
        }

        // Play animation for state
        this.player.playForState(state);

        // Camera
        this.player.updateCamera(delta);
        this.player.updateMixer(delta);

        // HUD
        if (this.nn) {
          this.nn.predict(sensors); // updates _acts
          this.hud.setState(state);
        }

        // Training
        if (this.training.isRecording)
          this.training.tryRecord(sensors);

        // Teach: live key binding (hold state key while in studio)
        this._checkTeachKeys(sensors);

        // Update UI
        this.ui.updateFrame(state, mv, sensors, this.player.mesh.position);

        // Live mode NPCs
        if (this.mode === 'live') {
          const playerPos = this.player.mesh.position;
          for (const npc of this._npcs) npc.update(delta, playerPos);
        }
      }

      if (this._hudCanvas.style.display !== 'none')
        this.hud.render(delta * 1000);

      this.scene.render();
    };

    loop();
  }

  // ── Animation key bindings ────────────────────────────────────────────────

  /**
   * Get the key char bound to a state's animation.
   * @param {string} state
   * @returns {string}
   */
  getAnimKeyBinding(state) {
    return this._animKeyBindings[state] ?? '';
  }

  /**
   * Bind a single key char to a state animation.
   * Pressing that key while in Studio will immediately play the animation.
   * @param {string} state
   * @param {string} key  single lowercase character, or '' to clear
   */
  setAnimKeyBinding(state, key) {
    if (key) {
      // Remove any existing binding for this key (one key → one state)
      for (const s of Object.keys(this._animKeyBindings)) {
        if (this._animKeyBindings[s] === key && s !== state)
          delete this._animKeyBindings[s];
      }
      this._animKeyBindings[state] = key;
    } else {
      delete this._animKeyBindings[state];
    }
  }

  // ── Teach hotkeys (1–8 while recording) ──────────────────────────────────

  _checkTeachKeys(sensors) {
    // 1–8: select recording state
    if (this.training.isRecording && this.nn) {
      const map = ['Digit1','Digit2','Digit3','Digit4','Digit5','Digit6','Digit7','Digit8'];
      for (let i = 0; i < map.length && i < STATES.length; i++) {
        if (this.input.keys[map[i]]) {
          this.training.setRecordingState(STATES[i]);
          this.training.tryRecord(sensors, true);
          const tgt = STATES.map((_, si) => si === i ? 1 : 0);
          this.nn.train(sensors, tgt);
          break;
        }
      }
    }

    // Custom anim key bindings — play animation directly when key held
    // (only when a text input is NOT focused, to avoid conflicts)
    if (document.activeElement?.tagName === 'INPUT') return;
    for (const [state, key] of Object.entries(this._animKeyBindings)) {
      if (!key) continue;
      // Convert key char to KeyboardEvent.code for input.keys lookup
      const code = `Key${key.toUpperCase()}`;
      if (this.input.keys[code] || this.input.keys[key]) {
        this.player.playAnimDirect(this.player.animMap[state] ?? '');
        break;
      }
    }
  }

  // ── FPS counter ───────────────────────────────────────────────────────────

  _updateFPS(delta, now) {
    this._fpsBuffer[this._fpsIdx++ % 60] = delta > 0 ? 1 / delta : 60;
    if (now > this._fpsNext) {
      const avg = this._fpsBuffer.reduce((a, b) => a + b, 0) / 60;
      this.ui.setFPS(avg | 0);
      this._fpsNext = now + 500;
    }
  }

  // ── Public getters ────────────────────────────────────────────────────────

  get states()     { return STATES;    }
  get sensorKeys() { return SNSR_KEYS; }
}