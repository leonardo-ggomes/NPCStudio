/**
 * @module StudioUI
 * Gerencia toda a interação DOM do NPCBrain Studio.
 * StudioApp está em ../StudioApp.js
 * CharacterController em ../scene/CharacterController.js
 */

import { DEFAULT_MOVE_KEYS, ACTION_KEYS } from '../scene/CharacterController.js';

const MOVE_LABELS = {
  // Movement
  fwd:       'FORWARD',
  back:      'BACKWARD',
  left:      'STRAFE L',
  right:     'STRAFE R',
  run:       'RUN',
  stop:      'STOP',
  // Actions
  jump:      'JUMP',
  attack:    'ATTACK',
  interact1: 'INTERACT 1',
  interact2: 'INTERACT 2',
  interact3: 'INTERACT 3',
  interact4: 'INTERACT 4',
};

/** Visual separator labels — shown as divider rows in the key table */
const MOVE_KEY_GROUPS = {
  fwd:       'MOVEMENT',
  jump:      'ACTIONS',
};

function codeToLabel(code) {
  if (!code) return '—';
  return code
    .replace(/^Key/,   '')
    .replace(/^Digit/, '')
    .replace('ShiftLeft',  'L⇧')
    .replace('ShiftRight', 'R⇧')
    .replace('Space',      'SPC')
    .replace('ArrowUp',    '↑')
    .replace('ArrowDown',  '↓')
    .replace('ArrowLeft',  '←')
    .replace('ArrowRight', '→')
    .replace('ControlLeft','L⌃')
    .replace('AltLeft',    'L⌥');
}

export class StudioUI {
  /** @param {import('../StudioApp.js').StudioApp} app */
  constructor(app) {
    this.app = app;
    this._init();
  }

  _init() {
    this._bindImport();
    this._bindSceneControls();
    this._bindTrainPanel();
    this._bindBrainConfig();
    this._bindTopbar();
    this._bindLiveMode();
    this._bindPanelCollapse();
    this._buildStateButtons();
  }

  // ── Import ─────────────────────────────────────────────────────────────────

  _bindImport() {
    const drop  = document.getElementById('drop-zone');
    const input = document.getElementById('file-input');
    const gDrop = document.getElementById('global-drop-overlay');

    drop?.addEventListener('click', () => input?.click());
    input?.addEventListener('change', e => { if (e.target.files[0]) this.app.loadModel(e.target.files[0]); });
    drop?.addEventListener('dragover',  e => { e.preventDefault(); drop.classList.add('drag-over'); });
    drop?.addEventListener('dragleave', () => drop.classList.remove('drag-over'));
    drop?.addEventListener('drop', e => {
      e.preventDefault(); drop.classList.remove('drag-over');
      const f = e.dataTransfer.files[0]; if (f) this.app.loadModel(f);
    });
    document.addEventListener('dragover',  e => { e.preventDefault(); gDrop?.classList.add('show'); });
    document.addEventListener('dragleave', e => { if (!e.relatedTarget) gDrop?.classList.remove('show'); });
    document.addEventListener('drop', e => {
      e.preventDefault(); gDrop?.classList.remove('show');
      const f = e.dataTransfer.files[0];
      if (f && (f.name.endsWith('.glb') || f.name.endsWith('.gltf'))) this.app.loadModel(f);
    });
    document.getElementById('brain-file-input')?.addEventListener('change', e => {
      const f = e.target.files[0]; if (!f) return;
      const r = new FileReader();
      r.onload = ev => this.app.loadBrain(ev.target.result);
      r.readAsText(f);
    });
  }

  // ── Scene controls ─────────────────────────────────────────────────────────

  _bindSceneControls() {
    this._slider('ctrl-speed',   v => { this.app.player.speed     = v; });
    this._slider('ctrl-turn',    v => { this.app.player.turnSpeed  = v; });
    this._slider('ctrl-camdist', v => { this.app.player.camDist    = v; });
    this._slider('ctrl-camh',    v => {
      this.app.player.camPitch = Math.max(0.05, Math.min(1.45, v * 0.18));
    });
    this._toggle('tog-grid',    v => { this.app.scene.grid.visible            = v; });
    this._toggle('tog-floor',   v => { this.app.scene.floor.visible           = v; });
    this._toggle('tog-shadows', v => {
      this.app.scene.renderer.shadowMap.enabled = v;
      this.app.scene.sunLight.castShadow        = v;
    });
    this._toggle('tog-hud',     v => {
      const c = document.getElementById('brain-hud');
      if (c) c.style.display = v ? 'block' : 'none';
    });
    this._toggle('tog-autoinfer', () => {});
  }

  syncCamDist(val) {
    const el = document.getElementById('ctrl-camdist');
    const vl = document.getElementById('ctrl-camdist-val');
    if (el) el.value = val;
    if (vl) vl.textContent = val.toFixed(1);
  }

  // ── Training panel ─────────────────────────────────────────────────────────

  _bindTrainPanel() {
    document.getElementById('btn-rec-start')?.addEventListener('click', () => {
      const state = this.app.training.recState ?? this.app.states[0];
      this.app.startRecording(state);
      document.getElementById('btn-rec-start').style.display = 'none';
      document.getElementById('btn-rec-stop').style.display  = '';
    });
    document.getElementById('btn-rec-stop')?.addEventListener('click', () => {
      this.app.stopRecording();
      document.getElementById('btn-rec-start').style.display = '';
      document.getElementById('btn-rec-stop').style.display  = 'none';
      document.querySelectorAll('.teach-btn').forEach(b => b.classList.remove('recording'));
    });
    document.getElementById('btn-clear-ds')?.addEventListener('click', () => {
      this.app.training.clear(); this.updateSampleCount(0); this.log('Dataset cleared.');
    });
    document.getElementById('btn-train-brain')?.addEventListener('click',   () => this.app.startTraining());
    document.getElementById('btn-export-brain')?.addEventListener('click',  () => this.app.exportBrain());
    document.getElementById('btn-import-brain')?.addEventListener('click',  () => document.getElementById('brain-file-input')?.click());
    document.getElementById('btn-export-dataset')?.addEventListener('click', () => {
      if (!this.app.training.dataset.length) { this.log('No dataset.'); return; }
      const a = document.createElement('a');
      a.href     = URL.createObjectURL(new Blob([this.app.training.exportDataset()],{type:'application/json'}));
      a.download = 'npc-dataset.json'; a.click();
    });
    document.getElementById('ctrl-epochs')?.addEventListener('input', function() {
      document.getElementById('ctrl-epochs-val').textContent = this.value;
    });
    document.getElementById('ctrl-lr')?.addEventListener('input', function() {
      document.getElementById('ctrl-lr-val').textContent = (parseInt(this.value)/100).toFixed(2);
    });
  }

  _buildStateButtons() {
    const grid = document.getElementById('state-teach-grid');
    if (!grid) return;
    grid.innerHTML = '';
    this.app.states.forEach((state, i) => {
      const b = document.createElement('button');
      b.className = 'teach-btn'; b.dataset.state = state;
      b.innerHTML = `<span class="teach-key">${i+1}</span>${state.toUpperCase()}`;
      b.addEventListener('click', () => {
        if (!this.app.training.isRecording) return;
        this.app.training.setRecordingState(state);
        document.querySelectorAll('.teach-btn').forEach(x => x.classList.remove('recording'));
        b.classList.add('recording');
        this.log(`Recording → ${state}`);
      });
      grid.appendChild(b);
    });
  }

  // ── Brain config ───────────────────────────────────────────────────────────

  _bindBrainConfig() {
    this._slider('ctrl-h1', v => { const el = document.getElementById('ctrl-h1-val'); if(el) el.textContent = v; });
    this._slider('ctrl-h2', v => { const el = document.getElementById('ctrl-h2-val'); if(el) el.textContent = v; });
    document.getElementById('btn-reset-brain')?.addEventListener('click',   () => this.app.resetBrain());
    document.getElementById('btn-rebuild-brain')?.addEventListener('click', () => { this.app.resetBrain(); this.log('Brain rebuilt.', true); });
  }

  // ── Topbar ─────────────────────────────────────────────────────────────────

  _bindTopbar() {
    document.getElementById('btn-mode-studio')?.addEventListener('click', () => this.app.exitLive());
    document.getElementById('btn-mode-live')?.addEventListener('click',   () => this.app.enterLive());
    document.getElementById('btn-mode-brain')?.addEventListener('click',  () => {
      const hud = document.getElementById('brain-hud');
      if (hud) hud.style.display = hud.style.display === 'none' ? 'block' : 'none';
    });
  }

  _bindLiveMode() {
    document.getElementById('btn-exit-live')?.addEventListener('click', () => this.app.exitLive());
  }

  _bindPanelCollapse() {
    document.querySelectorAll('.p-header').forEach(h => {
      h.addEventListener('click', () => {
        const body = document.getElementById(h.id.replace('ph-','pb-'));
        if (!body) return;
        const open = h.classList.contains('open');
        body.style.display = open ? 'none' : '';
        h.classList.toggle('open', !open);
      });
    });
  }

  // ── onModelLoaded — rebuilds all dynamic panels ────────────────────────────

  onModelLoaded(info, player) {
    // Model info
    const infoEl = document.getElementById('model-info');
    if (infoEl) infoEl.innerHTML = [
      ['MESHES', info.meshCount],
      ['VERTS',  info.vertCount.toLocaleString()],
      ['BONES',  info.boneCount],
      ['ANIMS',  info.anims.length],
    ].map(([k,v]) =>
      `<div class="info-row"><span class="info-key">${k}</span><span class="info-val">${v}</span></div>`
    ).join('');

    this._buildAnimPanel(player);
    this._buildMoveKeyPanel(player);

    // Enable buttons
    ['btn-rec-start','btn-train-brain','btn-clear-ds','btn-mode-live']
      .forEach(id => { const el = document.getElementById(id); if (el) el.disabled = false; });

    // Show hidden sections
    ['section-model','section-anims','section-movekeys']
      .forEach(id => { const el = document.getElementById(id); if (el) el.style.display = 'block'; });

    document.getElementById('vp-empty')?.classList.add('hidden');
    document.getElementById('keys-hint')?.classList.remove('hidden');
    document.getElementById('train-phase-label') &&
      (document.getElementById('train-phase-label').textContent = 'PHASE: RECORDING');

    this.log(`Loaded: ${info.anims.length} anims, ${info.boneCount} bones.`, true);
  }

  // ── Animation panel (right side) ───────────────────────────────────────────
  // Each clip row: ▶ play button | clip name | duration | [state dropdown]

  _buildAnimPanel(player) {
    const container = document.getElementById('anim-panel-list');
    if (!container) return;
    container.innerHTML = '';

    const animNames = Object.keys(player.anims);
    if (!animNames.length) {
      container.innerHTML = '<div class="anim-empty">No animations in this GLB</div>';
      return;
    }

    // Reverse-lookup: clip name -> which states are mapped to it
    const clipToStates = () => {
      const map = {};
      for (const [state, clip] of Object.entries(player.animMap)) {
        if (!map[clip]) map[clip] = [];
        map[clip].push(state);
      }
      return map;
    };

    const rebuildBadges = () => {
      const c2s = clipToStates();
      container.querySelectorAll('.anim-row').forEach(row => {
        const name   = row.dataset.name;
        const badges = row.querySelector('.anim-badges');
        if (!badges) return;
        badges.innerHTML = '';
        (c2s[name] ?? []).forEach(state => {
          const b = document.createElement('span');
          b.className   = 'anim-state-badge';
          b.textContent = state;
          b.title       = `Remove "${state}" binding`;
          b.addEventListener('click', e => {
            e.stopPropagation();
            delete player.animMap[state];
            rebuildBadges();
          });
          badges.appendChild(b);
        });
      });
    };

    const updateHighlight = name => {
      container.querySelectorAll('.anim-row').forEach(r =>
        r.classList.toggle('active', r.dataset.name === name)
      );
      const bot = document.getElementById('bot-anim');
      if (bot) bot.textContent = name || '—';
    };

    // Build rows
    animNames.forEach(name => {
      const { clip } = player.anims[name];
      const row = document.createElement('div');
      row.className   = 'anim-row';
      row.dataset.name = name;

      // Play button
      const playBtn = document.createElement('button');
      playBtn.className   = 'anim-play-btn';
      playBtn.textContent = '▶';
      playBtn.title       = 'Preview animation';
      playBtn.addEventListener('click', e => {
        e.stopPropagation();
        player.playAnimDirect(name, 5000);
        updateHighlight(name);
        // Show preview indicator on this row
        container.querySelectorAll('.anim-row').forEach(r => r.classList.remove('previewing'));
        row.classList.add('previewing');
        setTimeout(() => row.classList.remove('previewing'), 5000);
      });

      // Clip name + duration
      const info = document.createElement('div');
      info.className = 'anim-info';
      info.innerHTML =
        `<span class="anim-clip-name" title="${name}">${name}</span>` +
        `<span class="anim-clip-dur">${clip.duration.toFixed(2)}s</span>`;

      // State badges
      const badges = document.createElement('div');
      badges.className = 'anim-badges';

      // "Link to state" dropdown
      const bindWrap = document.createElement('div');
      bindWrap.className = 'anim-bind-wrap';

      const sel = document.createElement('select');
      sel.className = 'anim-bind-sel';
      sel.title     = 'Bind this clip to a state';

      const placeholder = document.createElement('option');
      placeholder.value   = '';
      placeholder.textContent = '+ state';
      sel.appendChild(placeholder);

      this.app.states.forEach(state => {
        const opt = document.createElement('option');
        opt.value       = state;
        opt.textContent = state;
        sel.appendChild(opt);
      });

      sel.addEventListener('change', () => {
        const state = sel.value;
        if (!state) return;
        player.animMap[state] = name;
        sel.value = '';       // reset to placeholder
        // Invalidate dedup — the main loop will pick up the new mapping next tick
        player._targetClip = null;
        player.previewMode  = false;
        rebuildBadges();
        this.log(`"${state}" → "${name}"`);
      });

      bindWrap.appendChild(sel);
      row.append(playBtn, info, badges, bindWrap);
      container.appendChild(row);
    });

    // Initial badge render
    rebuildBadges();

    // Keep highlight in sync with mixer
    player.onAnimChange = name => updateHighlight(name);
    if (player.currentAnim) updateHighlight(player.currentAnim);
  }

  // ── Movement key panel (left side) ────────────────────────────────────────

  _buildMoveKeyPanel(player) {
    const container = document.getElementById('move-key-table');
    if (!container) return;
    container.innerHTML = '';

    const makeKeyRow = (action, code) => {
      // Section header
      if (MOVE_KEY_GROUPS[action]) {
        const hdr = document.createElement('div');
        hdr.className = 'move-key-group-header';
        hdr.textContent = MOVE_KEY_GROUPS[action];
        container.appendChild(hdr);
      }

      const row = document.createElement('div');
      row.className = 'anim-map-row';

      const label = document.createElement('span');
      label.className   = 'amap-state';
      label.textContent = MOVE_LABELS[action] ?? action.toUpperCase();

      const keyBtn = document.createElement('button');
      keyBtn.className   = 'move-key-btn';
      keyBtn.textContent = codeToLabel(code);

      let listening = false;
      keyBtn.addEventListener('click', () => {
        if (listening) return;
        listening = true;
        keyBtn.classList.add('listening');
        keyBtn.textContent = '…';
        const onKey = e => {
          e.preventDefault(); e.stopPropagation();
          player.moveKeys[action] = e.code;
          keyBtn.textContent = codeToLabel(e.code);
          keyBtn.classList.remove('listening');
          listening = false;
          window.removeEventListener('keydown', onKey, true);
        };
        window.addEventListener('keydown', onKey, true);
        // Cancel on outside click
        setTimeout(() => {
          window.addEventListener('click', function cancel() {
            if (listening) {
              keyBtn.textContent = codeToLabel(player.moveKeys[action]);
              keyBtn.classList.remove('listening');
              listening = false;
            }
            window.removeEventListener('click', cancel, true);
          }, true);
        }, 60);
      });

      const reset = document.createElement('button');
      reset.className   = 'move-key-reset';
      reset.textContent = '↺';
      reset.title       = 'Reset to default';
      reset.addEventListener('click', e => {
        e.stopPropagation();
        player.moveKeys[action] = DEFAULT_MOVE_KEYS[action];
        keyBtn.textContent = codeToLabel(DEFAULT_MOVE_KEYS[action]);
      });

      row.append(label, keyBtn, reset);
      container.appendChild(row);
    };

    // Render all keys in order
    Object.entries(player.moveKeys).forEach(([action, code]) => makeKeyRow(action, code));
  }

  // ── StudioApp callbacks ────────────────────────────────────────────────────

  onTrainingStart() {
    const btn = document.getElementById('btn-train-brain');
    if (btn) { btn.disabled = true; btn.textContent = 'TRAINING…'; }
    document.getElementById('train-phase-label') &&
      (document.getElementById('train-phase-label').textContent = 'PHASE: TRAINING');
    this.log('Training started…');
  }

  onTrainingDone(trainedStates) {
    const btn = document.getElementById('btn-train-brain');
    if (btn) { btn.disabled = false; btn.textContent = '▶  TRAIN NEURAL NET'; }
    document.getElementById('train-phase-label') &&
      (document.getElementById('train-phase-label').textContent = 'PHASE: INFERENCE ACTIVE');
    this.setTrainProgress(1);
    document.querySelectorAll('.teach-btn').forEach(b =>
      b.classList.toggle('trained', trainedStates.has(b.dataset.state))
    );
    this.log(`Training done. T=${this.app.nn?.trainCount}`, true);
  }

  onBrainReset() {
    document.querySelectorAll('.teach-btn').forEach(b => b.classList.remove('trained'));
    this.setTrainProgress(0);
    this.log('Brain reset.');
  }

  onModeChange(mode) {
    const isLive = mode === 'live';
    document.getElementById('btn-mode-studio')?.classList.toggle('active', !isLive);
    document.getElementById('btn-mode-live')?.classList.toggle('active',   isLive);
    document.getElementById('left-panel')  && (document.getElementById('left-panel').style.display  = isLive ? 'none' : '');
    document.getElementById('right-panel') && (document.getElementById('right-panel').style.display = isLive ? 'none' : '');
  }

  // ── Per-frame ──────────────────────────────────────────────────────────────

  updateFrame(state, mv, sensors, pos) {
    this._setText('bot-state', state.toUpperCase());
    this._setText('bot-pos',   `${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}`);
    this._setText('bot-train', this.app.training.dataset.length);
    const skeys = ['speed','angular','isMoving','isRunning','turning','stopped'];
    sensors.forEach((v, i) => {
      this._setText(`sv-${skeys[i]}`, v.toFixed(2));
      const bar = document.getElementById(`sb-${skeys[i]}`);
      if (bar) bar.style.width = (v * 100) + '%';
    });
  }

  updateSampleCount(n) { this._setText('ds-num', n); this._setText('bot-train', n); }
  setFPS(fps)          { this._setText('fps-val', fps); }

  setStatus(text, mode = 'idle') {
    this._setText('tb-status-text', text);
    const dot = document.getElementById('tb-dot');
    if (dot) dot.className = `tb-dot${mode==='live'?' live':mode==='rec'?' rec':''}`;
  }

  setTrainProgress(pct) {
    const el = document.getElementById('train-prog');
    if (el) el.style.width = (pct * 100) + '%';
  }

  log(msg, ok = false) {
    const el = document.getElementById('epoch-log');
    if (!el) return;
    const d = document.createElement('div');
    d.textContent = msg; if (ok) d.className = 'ok';
    el.appendChild(d); el.scrollTop = el.scrollHeight;
    if (el.children.length > 80) el.removeChild(el.children[0]);
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  _setText(id, val) { const el = document.getElementById(id); if (el) el.textContent = val; }

  _slider(id, cb) {
    const el = document.getElementById(id);
    const vl = document.getElementById(id + '-val');
    if (!el) return;
    const run = () => { const v = parseFloat(el.value); if (vl) vl.textContent = v; cb(v); };
    el.addEventListener('input', run);
    run();
  }

  _toggle(id, cb) {
    const el = document.getElementById(id);
    if (el) el.addEventListener('change', () => cb(el.checked));
  }
}