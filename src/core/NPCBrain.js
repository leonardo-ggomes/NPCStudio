/**
 * @module NPCBrain
 * @description Controller de alto nível: mapeia sensores → estados via rede neural.
 * Suporta treinamento online (teach), offline (trainFromDataset) e experience replay.
 */

import { NeuralNetwork } from './NeuralNetwork.js';

export class NPCBrain {
  /**
   * @param {object} opts
   * @param {string[]} opts.states            Required. e.g. ['idle','walk','run']
   * @param {string[]} [opts.sensorKeys]      Auto-detected on first sense() if omitted
   * @param {number[]} [opts.hiddenLayers=[8,8]]
   * @param {number}   [opts.lr=0.03]         Learning rate
   * @param {string}   [opts.activation='sigmoid']
   * @param {number}   [opts.stateMinTime=500] Min ms before state can change
   * @param {number}   [opts.replaySize=300]
   * @param {boolean}  [opts.debug=false]
   */
  constructor(opts = {}) {
    if (!opts.states?.length >= 2)
      throw new TypeError('NPCBrain: provide at least 2 states');

    this.states        = opts.states;
    this.sensorKeys    = opts.sensorKeys   ?? null;
    this.hiddenLayers  = opts.hiddenLayers ?? [8, 8];
    this.stateMinTime  = opts.stateMinTime ?? 500;
    this._replayMax    = opts.replaySize   ?? 300;
    this.debug         = opts.debug        ?? false;
    this._nnOpts       = { lr: opts.lr ?? 0.03, activation: opts.activation ?? 'sigmoid' };

    /** @type {NeuralNetwork|null} */
    this._nn           = null;
    this.currentState  = this.states[0];
    this.currentIdx    = 0;
    this._timeInState  = 0;
    this._sensors      = [];
    this._replay       = [];

    /** @type {function(string,string):void|null} */
    this.onStateChange = null;
    /** @type {function(string,number[]):void|null} */
    this.onTick        = null;
  }

  // ── Public API ────────────────────────────────────────────────────────────

  /**
   * Feed sensor values. Call before step().
   * Values are clamped to [0,1].
   * @param {Record<string,number>} sensors  e.g. { speed: 0.5, nearPlayer: 0.8 }
   */
  sense(sensors) {
    if (!this.sensorKeys) {
      this.sensorKeys = Object.keys(sensors);
      this._build();
    }
    this._sensors = this.sensorKeys.map(k => Math.min(1, Math.max(0, sensors[k] ?? 0)));
    // append normalized time-in-state as implicit sensor
    this._sensors.push(Math.min(1, this._timeInState / 5000));
  }

  /**
   * Advance the brain one tick. Call every frame inside your game loop.
   * @param {number} deltaMs  frame time in milliseconds
   */
  step(deltaMs = 16) {
    if (!this._nn || !this._sensors.length) return;

    this._timeInState += deltaMs;

    const idx      = this._nn.predictClass(this._sensors);
    const newState = this.states[idx];

    if (newState !== this.currentState && this._timeInState >= this.stateMinTime) {
      const prev         = this.currentState;
      this.currentState  = newState;
      this.currentIdx    = idx;
      this._timeInState  = 0;
      if (this.onStateChange) this.onStateChange(newState, prev);
      if (this.debug) console.log(`[NPCBrain] ${prev} → ${newState}`);
    }

    if (this.onTick) this.onTick(this.currentState, this._sensors);
  }

  /**
   * Supervised teach — correct the brain for current sensor snapshot.
   * Also pushes to experience replay buffer.
   * @param {string} targetState
   * @returns {number} training error
   */
  teach(targetState) {
    if (!this._nn) return 0;
    const idx = this.states.indexOf(targetState);
    if (idx === -1) { console.warn(`[NPCBrain] Unknown state: ${targetState}`); return 0; }

    const target = this.states.map((_, i) => i === idx ? 1 : 0);
    const err    = this._nn.train(this._sensors, target);

    this._replay.push({ s: [...this._sensors], t: target });
    if (this._replay.length > this._replayMax) this._replay.shift();
    this._replayStep(3);

    return err;
  }

  /**
   * Offline training from a labeled dataset.
   * @param {{sensors:Record<string,number>, state:string}[]} dataset
   * @param {number}   epochs
   * @param {function} [onProgress]  (epoch:number, error:number) => void
   * @returns {number} final error
   */
  trainFromDataset(dataset, epochs = 400, onProgress = null) {
    if (!dataset.length) return 0;
    if (!this.sensorKeys) {
      this.sensorKeys = Object.keys(dataset[0].sensors);
      this._build();
    }

    const ds = {
      inputs:  dataset.map(d => {
        const v = this.sensorKeys.map(k => Math.min(1, Math.max(0, d.sensors[k] ?? 0)));
        v.push(0); // time-in-state placeholder
        return v;
      }),
      outputs: dataset.map(d => {
        const idx = this.states.indexOf(d.state);
        return this.states.map((_, i) => i === idx ? 1 : 0);
      }),
    };

    return this._nn.trainBatch(ds, epochs, Math.max(1, epochs / 20 | 0), onProgress);
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  /** @returns {string} JSON for localStorage / file export */
  save() {
    if (!this._nn) return null;
    return JSON.stringify({
      v:          2,
      states:     this.states,
      sensorKeys: this.sensorKeys,
      hiddenLayers: this.hiddenLayers,
      nn:         JSON.parse(this._nn.serialize()),
    });
  }

  /**
   * @param {string|object} json
   * @param {object} [opts]  override constructor opts
   * @returns {NPCBrain}
   */
  static load(json, opts = {}) {
    const d     = typeof json === 'string' ? JSON.parse(json) : json;
    const brain = new NPCBrain({ ...opts, states: d.states, sensorKeys: d.sensorKeys, hiddenLayers: d.hiddenLayers });
    brain.sensorKeys    = d.sensorKeys;
    brain.hiddenLayers  = d.hiddenLayers ?? [8, 8];
    brain._build(d.nn);
    return brain;
  }

  // ── HUD data ──────────────────────────────────────────────────────────────

  /** @returns {object|null} snapshot for BrainHUD rendering */
  getHUDState() {
    if (!this._nn) return null;
    return {
      activations:  this._nn._acts,
      weights:      this._nn.weights.map(m => m.toArray()),
      topology:     this._nn.topology,
      states:       this.states,
      currentState: this.currentState,
      currentIdx:   this.currentIdx,
      trainCount:   this._nn.trainCount,
      lastError:    this._nn.lastError,
    };
  }

  // ── Internal ──────────────────────────────────────────────────────────────

  _build(savedNN = null) {
    const nIn  = (this.sensorKeys?.length ?? 0) + 1;
    const topo = [nIn, ...this.hiddenLayers, this.states.length];
    this._nn   = savedNN ? NeuralNetwork.deserialize(savedNN) : new NeuralNetwork(topo, this._nnOpts);
  }

  _replayStep(n = 3) {
    if (this._replay.length < 5) return;
    for (let i = 0; i < n; i++) {
      const s = this._replay[(Math.random() * this._replay.length) | 0];
      this._nn.train(s.s, s.t);
    }
  }
}
