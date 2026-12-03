// WebGL2 キャンバス + Cubism Framework の初期化と描画ループ
import { CubismFramework, LogLevel, Option } from '@framework/live2dcubismframework';
import { CubismMatrix44 } from '@framework/math/cubismmatrix44';
import { KaguyaModel } from './model';

const SHADER_PATH = 'app://app/dist/shaders/';

let frameworkReady = false;
function ensureFramework() {
  if (frameworkReady) return;
  const opt = new Option();
  opt.logFunction = (msg: string) => console.log(msg);
  opt.loggingLevel = LogLevel.LogLevel_Warning;
  CubismFramework.startUp(opt);
  CubismFramework.initialize();
  frameworkReady = true;
}

export interface Layout { scale: number; offsetX: number; offsetY: number; }

export class Stage {
  readonly gl: WebGL2RenderingContext;
  model: KaguyaModel | null = null;
  layout: Layout = { scale: 1, offsetX: 0, offsetY: 0 };
  /** 毎フレーム model.update() の前に呼ばれる */
  onBeforeUpdate: ((dt: number) => void) | null = null;
  private last = performance.now();
  private raf = 0;
  private proj = new CubismMatrix44();
  /** モデル描画矩形 (CSS px) */
  bounds = { x: 0, y: 0, w: 0, h: 0 };

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: true });
    if (!gl) throw new Error('WebGL2 が使えません');
    this.gl = gl;
    ensureFramework();
    this.resize();
    window.addEventListener('resize', () => this.resize());
    this.raf = requestAnimationFrame(this.frame);
  }

  get dpr() { return window.devicePixelRatio || 1; }

  resize() {
    const w = Math.max(1, Math.round(window.innerWidth * this.dpr));
    const h = Math.max(1, Math.round(window.innerHeight * this.dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.model?.resize(w, h);
    }
  }

  async loadModel(url: string): Promise<KaguyaModel> {
    this.unloadModel();
    const m = await KaguyaModel.load(this.gl, url, SHADER_PATH, { width: this.canvas.width, height: this.canvas.height });
    this.model = m;
    return m;
  }

  unloadModel() {
    if (this.model) { this.model.release(); this.model = null; }
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const m = this.model;
    if (!m) return;
    try {
      this.onBeforeUpdate?.(dt);
      m.update(dt);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      m.draw(this.projection(m), null, [0, 0, this.canvas.width, this.canvas.height]);
    } catch (e) {
      // 毎フレーム同じエラーを出さない
      const msg = (e as Error)?.stack || String(e);
      if (msg !== this.lastError) { this.lastError = msg; console.error('[kaguya] 描画エラー', msg); }
    }
  };
  private lastError = '';

  /** モデル行列空間（高さ 2.0, 原点中心）→ NDC */
  private projection(m: KaguyaModel): CubismMatrix44 {
    const W = this.canvas.width, H = this.canvas.height;
    const L = this.layout;
    // モデルキャンバス (2*aspect × 2) を窓に 95% で収める
    const fit = Math.min(W / (2 * m.aspect), H / 2) * 0.95;
    const ppu = fit * (L.scale > 0 ? L.scale : 1); // device px / model unit
    const ox = (L.offsetX || 0) * this.dpr, oy = (L.offsetY || 0) * this.dpr;
    const p = this.proj;
    p.loadIdentity();
    p.scale((2 * ppu) / W, (2 * ppu) / H);
    p.translate((2 * ox) / W, (-2 * oy) / H);
    const cssW = (2 * m.aspect * ppu) / this.dpr, cssH = (2 * ppu) / this.dpr;
    this.bounds = {
      x: Math.round(window.innerWidth / 2 + (L.offsetX || 0) - cssW / 2),
      y: Math.round(window.innerHeight / 2 + (L.offsetY || 0) - cssH / 2),
      w: Math.round(cssW), h: Math.round(cssH),
    };
    return p;
  }

  /** CSS 座標の画素のアルファ値 (0..255) */
  alphaAt(cssX: number, cssY: number): number {
    const gl = this.gl;
    const x = Math.floor(cssX * this.dpr), y = Math.floor(this.canvas.height - cssY * this.dpr);
    if (x < 0 || y < 0 || x >= this.canvas.width || y >= this.canvas.height) return 0;
    const px = new Uint8Array(4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return px[3];
  }

  renderer(): string {
    try {
      const ext = this.gl.getExtension('WEBGL_debug_renderer_info');
      return ext ? this.gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : this.gl.getParameter(this.gl.RENDERER);
    } catch { return '?'; }
  }
}
