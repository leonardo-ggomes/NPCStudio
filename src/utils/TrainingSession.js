/**
 * @module TrainingSession
 * @description Gerencia gravação de datasets, histórico de treino e
 * treinamento assíncrono em batches sem bloquear o render loop.
 */

export class TrainingSession {
  constructor() {
    /** @type {{sensors:number[], state:string}[]} */
    this.dataset    = [];
    this.isRecording = false;
    /** @type {string|null} */
    this.recState   = null;
    /** @type {Set<string>} */
    this.trainedStates = new Set();
    this.isTraining = false;

    /** @type {function(number):void|null} called when sample added */
    this.onSampleAdded = null;
  }

  // ── Recording ─────────────────────────────────────────────────────────────

  startRecording(state = null) {
    this.isRecording = true;
    if (state) this.recState = state;
  }

  stopRecording() {
    this.isRecording = false;
  }

  setRecordingState(state) {
    this.recState = state;
  }

  /**
   * Try to push a sample. Respects sample rate (15% chance per frame).
   * @param {number[]} sensors
   * @param {boolean}  [force=false]  bypass probability
   */
  tryRecord(sensors, force = false) {
    if (!this.isRecording || !this.recState) return;
    if (!force && Math.random() > 0.15) return;

    this.dataset.push({ sensors: [...sensors], state: this.recState });
    if (this.onSampleAdded) this.onSampleAdded(this.dataset.length);
  }

  clear() {
    this.dataset = [];
    this.trainedStates.clear();
  }

  // ── Training ──────────────────────────────────────────────────────────────

  /**
   * Async batch training — runs in rAF slices to avoid frame drops.
   * @param {import('../core/NeuralNetwork.js').NeuralNetwork} nn
   * @param {string[]} states
   * @param {number}   epochs
   * @param {function(number,number):void} onProgress  (epoch, error) => void
   * @param {function():void}              onDone
   */
  trainAsync(nn, states, epochs, onProgress, onDone) {
    if (this.dataset.length < 5) {
      console.warn('[TrainingSession] Need at least 5 samples');
      return;
    }
    this.isTraining = true;

    const n   = this.dataset.length;
    const ds  = [...this.dataset]; // snapshot
    const idx = Array.from({ length: n }, (_, i) => i);
    let   ep  = 0;
    const SLICE = 25; // epochs per rAF slice

    const step = () => {
      if (!this.isTraining) { onDone?.(); return; }

      for (let b = 0; b < SLICE && ep < epochs; b++, ep++) {
        // shuffle
        for (let i = n - 1; i > 0; i--) {
          const j = (Math.random() * (i + 1)) | 0;
          [idx[i], idx[j]] = [idx[j], idx[i]];
        }
        let err = 0;
        for (const i of idx) {
          const d   = ds[i];
          const tgt = states.map((_, si) => si === states.indexOf(d.state) ? 1 : 0);
          err      += nn.train(d.sensors, tgt);
        }
        err /= n;
        if (onProgress) onProgress(ep + 1, err);
      }

      if (ep < epochs) {
        requestAnimationFrame(step);
      } else {
        this.isTraining = false;
        // mark trained states
        ds.forEach(d => this.trainedStates.add(d.state));
        onDone?.();
      }
    };

    requestAnimationFrame(step);
  }

  stopTraining() {
    this.isTraining = false;
  }

  // ── Persistence ───────────────────────────────────────────────────────────

  exportDataset() {
    return JSON.stringify(this.dataset);
  }

  importDataset(json) {
    const data = typeof json === 'string' ? JSON.parse(json) : json;
    if (!Array.isArray(data)) throw new TypeError('Dataset must be an array');
    this.dataset.push(...data);
  }
}
