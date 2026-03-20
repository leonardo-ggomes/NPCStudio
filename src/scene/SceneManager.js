/**
 * @module SceneManager
 * @description Gerencia a cena Three.js, renderer, iluminação, chão e grid.
 * Único responsável pelo renderer e pelo loop de resize.
 */

export class SceneManager {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {HTMLElement}       container  viewport element (for ResizeObserver)
   */
  constructor(canvas, container) {
    this.canvas    = canvas;
    this.container = container;

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias:     true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type    = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding    = THREE.sRGBEncoding;
    this.renderer.toneMapping       = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this._resize();

    // Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0d0f12);
    this.scene.fog        = new THREE.FogExp2(0x0d0f12, 0.025);

    // Camera
    this.camera = new THREE.PerspectiveCamera(55, this._aspect(), 0.1, 300);
    this.camera.position.set(0, 3, 8);

    this._buildLights();
    this._buildFloor();
    this._buildGrid();

    // Resize observer
    this._ro = new ResizeObserver(() => {
      this._resize();
      this.camera.aspect = this._aspect();
      this.camera.updateProjectionMatrix();
    });
    this._ro.observe(container);
  }

  // ── Scene objects ─────────────────────────────────────────────────────────

  _buildLights() {
    this.ambLight = new THREE.AmbientLight(0xffffff, 0.35);
    this.scene.add(this.ambLight);

    this.sunLight = new THREE.DirectionalLight(0xfff4e0, 1.5);
    this.sunLight.position.set(12, 24, 10);
    this.sunLight.castShadow = true;
    Object.assign(this.sunLight.shadow, {
      mapSize: new THREE.Vector2(2048, 2048),
    });
    this.sunLight.shadow.camera.near = 0.5;
    this.sunLight.shadow.camera.far  = 100;
    this.sunLight.shadow.camera.left = this.sunLight.shadow.camera.bottom = -30;
    this.sunLight.shadow.camera.right = this.sunLight.shadow.camera.top   =  30;
    this.scene.add(this.sunLight);

    this.fillLight = new THREE.PointLight(0x47ffe8, 0.4, 40);
    this.fillLight.position.set(-8, 5, -5);
    this.scene.add(this.fillLight);

    // Live mode accent light (hidden by default)
    this.liveLight = new THREE.PointLight(0xe8ff47, 0, 20);
    this.liveLight.position.set(0, 8, 0);
    this.scene.add(this.liveLight);
  }

  _buildFloor() {
    const geo = new THREE.PlaneGeometry(100, 100);
    const mat = new THREE.MeshStandardMaterial({ color: 0x111518, roughness: 0.95, metalness: 0.0 });
    this.floor = new THREE.Mesh(geo, mat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.scene.add(this.floor);
  }

  _buildGrid() {
    this.grid = new THREE.GridHelper(100, 60, 0x1e2a28, 0x161c1a);
    this.grid.position.y = 0.001;
    this.scene.add(this.grid);
  }

  // ── Live mode visual ──────────────────────────────────────────────────────

  /** Fade in yellow accent for live mode */
  setLiveMode(active) {
    this.liveLight.intensity = active ? 0.6 : 0;
    this.scene.background    = new THREE.Color(active ? 0x0c0e0a : 0x0d0f12);
    this.scene.fog           = new THREE.FogExp2(active ? 0x0c0e0a : 0x0d0f12, 0.025);
  }

  // ── Render ────────────────────────────────────────────────────────────────

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  _resize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.renderer.setSize(w, h, false);
  }

  _aspect() {
    return this.container.clientWidth / Math.max(1, this.container.clientHeight);
  }

  dispose() {
    this._ro.disconnect();
    this.renderer.dispose();
  }
}
