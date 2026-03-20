/**
 * @module BrainHUD
 * @description Renderizador Canvas 2D do estado interno da rede neural.
 * Nós pulsam de acordo com ativação. Pulsos animados percorrem as conexões.
 * Projetado para overlay HUD sobre viewport ThreeJS.
 */

/** @param {number} p0 @param {number} p1 @param {number} p2 @param {number} p3 @param {number} t */
const cubicBezier = (p0, p1, p2, p3, t) => {
  const m = 1 - t;
  return m * m * m * p0 + 3 * m * m * t * p1 + 3 * m * t * t * p2 + t * t * t * p3;
};

export class BrainHUD {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {object} [opts]
   * @param {string} [opts.label='BRAIN']
   * @param {number} [opts.pulseSpeed=1]
   * @param {string} [opts.accentColor='#47ffe8']
   * @param {string} [opts.negColor='#ff4757']
   */
  constructor(canvas, opts = {}) {
    this.canvas     = canvas;
    this.ctx        = canvas.getContext('2d');
    this.W          = canvas.width;
    this.H          = canvas.height;
    this.label      = opts.label       ?? 'BRAIN';
    this.pulseSpeed = opts.pulseSpeed  ?? 1;
    this.accentColor = opts.accentColor ?? '#47ffe8';
    this.negColor    = opts.negColor    ?? '#ff4757';

    /** @type {{lf:number,lt:number,nf:number,nt:number,t:number,c:string}[]} */
    this._pulses = [];
    /** @type {NeuralNetwork|null} */
    this._nn     = null;
    this._states = [];
    this._state  = '';
  }

  /**
   * Bind a NeuralNetwork instance.
   * @param {import('./NeuralNetwork.js').NeuralNetwork} nn
   * @param {string[]} states
   */
  bind(nn, states) {
    this._nn     = nn;
    this._states = states;
  }

  /** @param {string} state */
  setState(state) { this._state = state; }

  /**
   * Render one frame. Call every animation frame.
   * @param {number} deltaMs
   */
  render(deltaMs) {
    if (!this._nn) return;
    const { ctx, W, H } = this;

    ctx.clearRect(0, 0, W, H);
    this._drawBackground();

    const tp   = this._nn.topology;
    const L    = tp.length;
    const lpos = tp.map((n, l) => this._layerPositions(l, L, n));

    this._drawConnections(lpos, tp, L);
    this._updatePulses(deltaMs);
    this._drawPulses(lpos, tp, L);
    this._drawNodes(lpos, tp, L);
    this._drawLabels();
  }

  // ── Private rendering ─────────────────────────────────────────────────────

  _drawBackground() {
    const { ctx, W, H } = this;
    ctx.save();
    this._rrect(0, 0, W, H, 8);
    ctx.fillStyle = 'rgba(11,12,14,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(71,255,232,0.12)';
    ctx.lineWidth   = 1;
    ctx.stroke();
    ctx.restore();
  }

  _drawConnections(lpos, tp, L) {
    const { ctx } = this;
    const ws = this._nn.weights;

    for (let l = 0; l < L - 1; l++) {
      for (let j = 0; j < tp[l + 1]; j++) {
        for (let i = 0; i < tp[l]; i++) {
          const w   = ws[l].data[j][i];
          const abs = Math.abs(w);
          if (abs < 0.05) continue;

          const from = lpos[l][i];
          const to   = lpos[l + 1][j];
          const mx   = (from.x + to.x) / 2;

          ctx.save();
          ctx.globalAlpha = Math.min(0.5, abs * 0.28);
          ctx.strokeStyle = w > 0 ? this.accentColor : this.negColor;
          ctx.lineWidth   = Math.min(1.2, abs * 0.55);
          ctx.beginPath();
          ctx.moveTo(from.x, from.y);
          ctx.bezierCurveTo(mx, from.y, mx, to.y, to.x, to.y);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  _drawPulses(lpos, tp, L) {
    const { ctx } = this;
    for (const p of this._pulses) {
      if (p.t > 1) continue;
      const from = lpos[p.lf]?.[p.nf];
      const to   = lpos[p.lt]?.[p.nt];
      if (!from || !to) continue;

      const mx = (from.x + to.x) / 2;
      const bx = cubicBezier(from.x, mx, mx, to.x, p.t);
      const by = cubicBezier(from.y, from.y, to.y, to.y, p.t);

      ctx.save();
      ctx.globalAlpha = (1 - p.t) * 0.9;
      ctx.beginPath();
      ctx.arc(bx, by, 2, 0, Math.PI * 2);
      ctx.fillStyle = p.c;
      ctx.fill();
      ctx.restore();
    }
  }

  _drawNodes(lpos, tp, L) {
    const { ctx } = this;
    const acts = this._nn._acts;

    for (let l = 0; l < L; l++) {
      for (let i = 0; i < tp[l]; i++) {
        const pos = lpos[l][i];
        const val = acts[l]?.[i] ?? 0;
        const r   = 4 + val * 3.5;

        // Glow
        if (val > 0.35) {
          const g = ctx.createRadialGradient(pos.x, pos.y, 0, pos.x, pos.y, r * 3.5);
          g.addColorStop(0, `rgba(71,255,232,${val * 0.28})`);
          g.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(pos.x, pos.y, r * 3.5, 0, Math.PI * 2);
          ctx.fill();
        }

        // Node fill
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, r, 0, Math.PI * 2);
        ctx.fillStyle = val > 0.5
          ? this.accentColor
          : `rgb(${(val * 20) | 0},${(val * 160 + 40) | 0},${(val * 120 + 60) | 0})`;
        ctx.fill();
        ctx.strokeStyle = `rgba(71,255,232,${0.1 + val * 0.5})`;
        ctx.lineWidth = 0.7;
        ctx.stroke();

        // Output label
        if (l === L - 1 && this._states[i]) {
          ctx.font      = '8px "IBM Plex Mono",monospace';
          ctx.fillStyle = val > 0.5 ? '#e8ff47' : 'rgba(132,146,164,0.7)';
          ctx.textAlign = 'left';
          ctx.fillText(this._states[i], pos.x + r + 3, pos.y + 3);
        }
      }
    }
  }

  _drawLabels() {
    const { ctx, W, H } = this;
    const MONO = '"IBM Plex Mono",monospace';

    ctx.font      = `bold 8px ${MONO}`;
    ctx.fillStyle = 'rgba(232,255,71,0.45)';
    ctx.textAlign = 'center';
    ctx.fillText(this.label, W / 2, 11);

    ctx.font      = `bold 10px ${MONO}`;
    ctx.fillStyle = '#e8ff47';
    ctx.textAlign = 'center';
    ctx.fillText((this._state || '—').toUpperCase(), W / 2, H - 18);

    if (this._nn) {
      ctx.font      = `7px ${MONO}`;
      ctx.fillStyle = 'rgba(74,82,100,0.9)';
      ctx.textAlign = 'left';
      ctx.fillText(`ERR ${(this._nn.lastError * 100).toFixed(2)}%`, 6, H - 5);
      ctx.textAlign = 'right';
      ctx.fillText(`T:${this._nn.trainCount}`, W - 6, H - 5);
    }
  }

  // ── Pulse system ──────────────────────────────────────────────────────────

  _updatePulses(deltaMs) {
    const speed = 0.0011 * this.pulseSpeed;
    for (const p of this._pulses) p.t += deltaMs * speed;
    if (this._pulses.length > 50) this._pulses.splice(0, this._pulses.length - 50);
    this._pulses = this._pulses.filter(p => p.t < 1.2);

    if (!this._nn || Math.random() > 0.2) return;
    const tp = this._nn.topology;
    const L  = tp.length;
    const l  = (Math.random() * (L - 1)) | 0;
    const nf = (Math.random() * tp[l])     | 0;
    const nt = (Math.random() * tp[l + 1]) | 0;
    const w  = this._nn.weights[l]?.data[nt]?.[nf] ?? 0;
    this._pulses.push({ lf: l, lt: l + 1, nf, nt, t: 0, c: w >= 0 ? this.accentColor : this.negColor });
  }

  // ── Layout helpers ────────────────────────────────────────────────────────

  /**
   * Compute [x,y] positions for all nodes in a layer.
   * Distributes nodes along a vertical arc centered at canvas mid-height.
   */
  _layerPositions(l, L, n) {
    const { W, H } = this;
    const t   = L === 1 ? 0.5 : l / (L - 1);
    const x   = 32 + t * (W - 64);
    const cy  = H / 2;
    const rad = Math.min(cy * 0.7, n * 12);
    const pos = [];
    for (let i = 0; i < n; i++) {
      const nt = n === 1 ? 0.5 : i / (n - 1);
      pos.push({ x, y: cy + Math.sin(Math.PI * nt - Math.PI / 2) * rad });
    }
    return pos;
  }

  _rrect(x, y, w, h, r) {
    const { ctx } = this;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }
}
