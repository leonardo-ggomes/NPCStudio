/**
 * @module InputManager
 * @description Gerenciador centralizado de input: teclado, mouse e touch.
 * Fornece estado de teclas e callbacks de orbit para CharacterController.
 */

export class InputManager {
  /**
   * @param {HTMLElement} target  element to attach pointer events to
   */
  constructor(target) {
    this.target = target;

    /** @type {Record<string,boolean>} current key state */
    this.keys = {};

    /** @type {boolean} */
    this.orbitDragging = false;
    this._lastX = 0;
    this._lastY = 0;

    /** @type {function(dx:number, dy:number):void|null} */
    this.onOrbitDrag = null;
    /** @type {function(delta:number):void|null} */
    this.onZoom      = null;

    this._bind();
  }

  // ── Binding ───────────────────────────────────────────────────────────────

  _bind() {
    // Keyboard
    this._onKeyDown = e => {
      this.keys[e.code] = true;
      // Prevent space from scrolling page
      if (e.code === 'Space') e.preventDefault();
    };
    this._onKeyUp = e => { this.keys[e.code] = false; };
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup',   this._onKeyUp);

    // Mouse orbit
    this._onMouseDown = e => {
      if (e.button === 0 || e.button === 2) {
        this.orbitDragging = true;
        this._lastX = e.clientX;
        this._lastY = e.clientY;
        this.target.style.cursor = 'grabbing';
      }
    };
    this._onMouseMove = e => {
      if (!this.orbitDragging) return;
      const dx = e.clientX - this._lastX;
      const dy = e.clientY - this._lastY;
      this._lastX = e.clientX;
      this._lastY = e.clientY;
      if (this.onOrbitDrag) this.onOrbitDrag(dx, dy);
    };
    this._onMouseUp = () => {
      this.orbitDragging = false;
      this.target.style.cursor = 'default';
    };
    this._onWheel = e => {
      e.preventDefault();
      if (this.onZoom) this.onZoom(e.deltaY);
    };
    this._onContextMenu = e => e.preventDefault();

    this.target.addEventListener('mousedown',   this._onMouseDown);
    window.addEventListener(     'mousemove',   this._onMouseMove);
    window.addEventListener(     'mouseup',     this._onMouseUp);
    this.target.addEventListener('wheel',       this._onWheel,       { passive: false });
    this.target.addEventListener('contextmenu', this._onContextMenu);

    // Touch orbit (single finger)
    this._onTouchStart = e => {
      if (e.touches.length === 1) {
        this.orbitDragging = true;
        this._lastX = e.touches[0].clientX;
        this._lastY = e.touches[0].clientY;
      }
    };
    this._onTouchMove = e => {
      if (!this.orbitDragging || e.touches.length !== 1) return;
      const dx = e.touches[0].clientX - this._lastX;
      const dy = e.touches[0].clientY - this._lastY;
      this._lastX = e.touches[0].clientX;
      this._lastY = e.touches[0].clientY;
      if (this.onOrbitDrag) this.onOrbitDrag(dx, dy);
    };
    this._onTouchEnd = () => { this.orbitDragging = false; };
    this.target.addEventListener('touchstart', this._onTouchStart, { passive: true });
    this.target.addEventListener('touchmove',  this._onTouchMove,  { passive: true });
    this.target.addEventListener('touchend',   this._onTouchEnd);
  }

  // ── Cleanup ───────────────────────────────────────────────────────────────

  dispose() {
    window.removeEventListener('keydown',   this._onKeyDown);
    window.removeEventListener('keyup',     this._onKeyUp);
    this.target.removeEventListener('mousedown',   this._onMouseDown);
    window.removeEventListener(     'mousemove',   this._onMouseMove);
    window.removeEventListener(     'mouseup',     this._onMouseUp);
    this.target.removeEventListener('wheel',       this._onWheel);
    this.target.removeEventListener('contextmenu', this._onContextMenu);
    this.target.removeEventListener('touchstart',  this._onTouchStart);
    this.target.removeEventListener('touchmove',   this._onTouchMove);
    this.target.removeEventListener('touchend',    this._onTouchEnd);
  }
}
