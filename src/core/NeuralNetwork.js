/**
 * @module NeuralNetwork
 * @description Rede neural multicamada com backpropagation e momentum.
 * Suporta sigmoid, tanh, relu, leakyRelu.
 * Completamente serializável/deserializável via JSON.
 */

import { Matrix } from './Matrix.js';

// ── Activation functions ────────────────────────────────────────────────────

/** @type {Record<string,{fn:(x:number)=>number, dfn:(x:number)=>number}>} */
export const Activations = {
  sigmoid:   { fn: x => 1 / (1 + Math.exp(-x)),  dfn: x => x * (1 - x) },
  tanh:      { fn: x => Math.tanh(x),             dfn: x => 1 - x * x   },
  relu:      { fn: x => x > 0 ? x : 0,            dfn: x => x > 0 ? 1 : 0 },
  leakyRelu: { fn: x => x > 0 ? x : 0.01 * x,    dfn: x => x > 0 ? 1 : 0.01 },
};

// ── NeuralNetwork ───────────────────────────────────────────────────────────

export class NeuralNetwork {
  /**
   * @param {number[]} topology  e.g. [6, 8, 8, 4]
   * @param {object}   [opts]
   * @param {number}   [opts.lr=0.04]          learning rate
   * @param {string}   [opts.activation='sigmoid']
   * @param {boolean}  [opts.momentum=true]
   * @param {number}   [opts.momentumRate=0.9]
   */
  constructor(topology, opts = {}) {
    if (!Array.isArray(topology) || topology.length < 2)
      throw new TypeError('NeuralNetwork: topology must be number[] with length ≥ 2');

    this.topology      = topology;
    this.lr            = opts.lr            ?? 0.04;
    this.activation    = opts.activation    ?? 'sigmoid';
    this.useMomentum   = opts.momentum      ?? true;
    this.momentumRate  = opts.momentumRate  ?? 0.9;

    /** @type {Matrix[]} weights[l] : [topology[l+1] × topology[l]] */
    this.weights = [];
    /** @type {Matrix[]} biases[l]  : [topology[l+1] × 1] — zero-initialized */
    this.biases  = [];
    /** @type {Matrix[]} momentum buffers */
    this._vW = [];
    this._vB = [];
    /** @type {number[][]} last forward-pass activations per layer */
    this._acts = topology.map(n => new Array(n).fill(0));

    this.trainCount = 0;
    this.lastError  = 0;

    this._initWeights();
  }

  // ── Initialization ────────────────────────────────────────────────────────

  _initWeights() {
    for (let l = 0; l < this.topology.length - 1; l++) {
      this.weights.push(new Matrix(this.topology[l + 1], this.topology[l]).randomize());
      this.biases.push(new Matrix(this.topology[l + 1], 1));   // bias = 0
      this._vW.push(new Matrix(this.topology[l + 1], this.topology[l]));
      this._vB.push(new Matrix(this.topology[l + 1], 1));
    }
  }

  // ── Forward pass ──────────────────────────────────────────────────────────

  /**
   * @param {number[]} inputArr
   * @returns {Matrix[]} activations per layer
   */
  _forward(inputArr) {
    const act = Activations[this.activation].fn;
    const L   = this.topology.length;
    const layers = [Matrix.fromArray(inputArr)];

    for (let l = 0; l < L - 1; l++) {
      let a = Matrix.multiply(this.weights[l], layers[l]);
      a = Matrix.add(a, this.biases[l]);
      a.map(act);
      layers.push(a);
    }

    // Cache activations for HUD visualization
    this._acts = layers.map(m => Array.from({ length: m.rows }, (_, r) => m.data[r][0]));
    return layers;
  }

  // ── Training ─────────────────────────────────────────────────────────────

  /**
   * Single sample backpropagation.
   * @param {number[]} inputArr
   * @param {number[]} targetArr
   * @returns {number} MSE loss
   */
  train(inputArr, targetArr) {
    const L      = this.topology.length;
    const layers = this._forward(inputArr);
    const dfn    = Activations[this.activation].dfn;
    const deltas = new Array(L - 1);

    // Output delta
    deltas[L - 2] = Matrix.hadamard(
      Matrix.map(layers[L - 1], dfn),
      Matrix.subtract(Matrix.fromArray(targetArr), layers[L - 1])
    );

    // Hidden deltas (back to front)
    for (let l = L - 3; l >= 0; l--) {
      deltas[l] = Matrix.hadamard(
        Matrix.map(layers[l + 1], dfn),
        Matrix.multiply(Matrix.transpose(this.weights[l + 1]), deltas[l + 1])
      );
    }

    // Weight updates with optional momentum
    for (let l = 0; l < L - 1; l++) {
      const dW = Matrix.multiply(Matrix.scale(deltas[l], this.lr), Matrix.transpose(layers[l]));
      const dB = Matrix.scale(deltas[l], this.lr);

      if (this.useMomentum) {
        this._vW[l] = Matrix.add(Matrix.scale(this._vW[l], this.momentumRate), dW);
        this._vB[l] = Matrix.add(Matrix.scale(this._vB[l], this.momentumRate), dB);
        this.weights[l] = Matrix.add(this.weights[l], this._vW[l]);
        this.biases[l]  = Matrix.add(this.biases[l],  this._vB[l]);
      } else {
        this.weights[l] = Matrix.add(this.weights[l], dW);
        this.biases[l]  = Matrix.add(this.biases[l],  dB);
      }
    }

    // MSE
    const out = layers[L - 1];
    let mse = 0;
    for (let i = 0; i < targetArr.length; i++) {
      const e = targetArr[i] - out.data[i][0];
      mse += e * e;
    }
    this.lastError = mse / targetArr.length;
    this.trainCount++;
    return this.lastError;
  }

  /**
   * Non-destructive batch training with shuffle.
   * Reports progress every reportEvery epochs via callback.
   * @param {{inputs:number[][], outputs:number[][]}} dataset
   * @param {number}   epochs
   * @param {number}   reportEvery
   * @param {function} [onProgress]  (epoch:number, error:number) => void
   * @returns {number} final epoch MSE
   */
  trainBatch(dataset, epochs = 400, reportEvery = 50, onProgress = null) {
    const n   = dataset.inputs.length;
    const idx = Array.from({ length: n }, (_, i) => i);
    let err   = 0;

    for (let ep = 0; ep < epochs; ep++) {
      // Fisher-Yates shuffle on index array (no data mutation)
      for (let i = n - 1; i > 0; i--) {
        const j = (Math.random() * (i + 1)) | 0;
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      err = 0;
      for (const i of idx)
        err += this.train(dataset.inputs[i], dataset.outputs[i]);
      err /= n;

      if (onProgress && (ep + 1) % reportEvery === 0)
        onProgress(ep + 1, err);
    }
    return err;
  }

  // ── Inference ─────────────────────────────────────────────────────────────

  /**
   * @param {number[]} inputArr
   * @returns {number[]} output activations (flat array)
   */
  predict(inputArr) {
    const layers = this._forward(inputArr);
    const out    = layers[layers.length - 1];
    return Array.from({ length: out.rows }, (_, r) => out.data[r][0]);
  }

  /**
   * @param {number[]} inputArr
   * @returns {number} index of highest output (argmax)
   */
  predictClass(inputArr) {
    const p = this.predict(inputArr);
    let best = 0;
    for (let i = 1; i < p.length; i++) if (p[i] > p[best]) best = i;
    return best;
  }

  // ── Serialization ─────────────────────────────────────────────────────────

  /** @returns {string} JSON string */
  serialize() {
    return JSON.stringify({
      topology:     this.topology,
      lr:           this.lr,
      activation:   this.activation,
      useMomentum:  this.useMomentum,
      momentumRate: this.momentumRate,
      trainCount:   this.trainCount,
      weights:      this.weights.map(m => m.toArray()),
      biases:       this.biases.map(m  => m.toArray()),
    });
  }

  /** @param {string|object} json @returns {NeuralNetwork} */
  static deserialize(json) {
    const d  = typeof json === 'string' ? JSON.parse(json) : json;
    const nn = new NeuralNetwork(d.topology, {
      lr: d.lr, activation: d.activation,
      momentum: d.useMomentum, momentumRate: d.momentumRate,
    });
    nn.trainCount   = d.trainCount ?? 0;
    nn.weights      = d.weights.map(a => Matrix.fromData(a));
    nn.biases       = d.biases.map(a  => Matrix.fromData(a));
    nn._vW          = nn.weights.map(w => new Matrix(w.rows, w.cols));
    nn._vB          = nn.biases.map(b  => new Matrix(b.rows, b.cols));
    return nn;
  }
}
