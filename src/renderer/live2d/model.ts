// 公式 Cubism Web Framework (5-r.5) を使ったモデル。
// 公式サンプル LAppModel を元に、読み込みを async/await に整理し、
// トラッキング用の差し込み・まばたき抑制・メッシュ色の上書きを追加したもの。
import { CubismDefaultParameterId } from '@framework/cubismdefaultparameterid';
import { CubismModelSettingJson } from '@framework/cubismmodelsettingjson';
import { BreathParameterData, CubismBreath } from '@framework/effect/cubismbreath';
import { CubismEyeBlink } from '@framework/effect/cubismeyeblink';
import { ICubismModelSetting } from '@framework/icubismmodelsetting';
import { CubismIdHandle } from '@framework/id/cubismid';
import { CubismFramework } from '@framework/live2dcubismframework';
import { CubismMatrix44 } from '@framework/math/cubismmatrix44';
import { CubismUserModel } from '@framework/model/cubismusermodel';
import { CubismModel } from '@framework/model/cubismmodel';
import { ACubismMotion } from '@framework/motion/acubismmotion';
import { CubismMotion } from '@framework/motion/cubismmotion';
import { CubismUpdateScheduler } from '@framework/motion/cubismupdatescheduler';
import { ICubismUpdater } from '@framework/motion/icubismupdater';
import { CubismBreathUpdater } from '@framework/motion/cubismbreathupdater';
import { CubismEyeBlinkUpdater } from '@framework/motion/cubismeyeblinkupdater';
import { CubismPhysicsUpdater } from '@framework/motion/cubismphysicsupdater';
import { CubismPoseUpdater } from '@framework/motion/cubismposeupdater';

const PRIORITY_IDLE = 1;

/** 外部（トラッキング・表情）からパラメータを書き込むための Updater。
 *  まばたき(200)の後、呼吸(500)・物理(600)の前に実行 */
class HookUpdater extends ICubismUpdater {
  constructor(private fn: (model: CubismModel, dt: number) => void) { super(250); }
  onLateUpdate(model: CubismModel, dt: number): void { this.fn(model, dt); }
}

export interface TextureInfo {
  index: number;
  file: string;
  width: number;
  height: number;
  uploaded: [number, number];
  scaled: boolean;
  error: string | null;
}

export interface MeshColor {
  id: string;
  multiply: [number, number, number, number]; // 0..1
  screen: [number, number, number, number];   // 0..1 (a は未使用)
}

async function fetchBuf(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.arrayBuffer();
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('texture load failed: ' + url));
    img.src = url;
  });
}

export class KaguyaModel extends CubismUserModel {
  setting!: ICubismModelSetting;
  baseUrl = '';
  private scheduler = new CubismUpdateScheduler();
  private motions = new Map<string, ACubismMotion>();
  /** model3.json に定義された表情 */
  expressionFiles: { name: string; file: string }[] = [];
  private eyeBlinkIds: CubismIdHandle[] = [];
  lipSyncIds: string[] = [];
  private motionUpdated = false;
  private textures: WebGLTexture[] = [];
  private gl!: WebGL2RenderingContext;
  private idleGroup: string | null = null;
  /** 差し替え待機モーション (VTS の ChangeIdleAnimation 相当) */
  private customIdle: CubismMotion | null = null;
  private customIdleFile: string | null = null;
  private idleCache = new Map<string, CubismMotion>();
  /** テクスチャの読み込み結果（診断用） */
  textureInfo: TextureInfo[] = [];
  maxTextureSize = 0;
  /** model3.json の Motions 一覧 */
  motionFiles: { group: string; file: string }[] = [];

  /** true の間は自動まばたきを止める（顔トラッキング中） */
  suppressBlink = false;
  idleMotion = true;
  /** パラメータ差し込みコールバック */
  onHook: ((model: CubismModel, dt: number) => void) | null = null;

  static async load(gl: WebGL2RenderingContext, modelUrl: string, shaderPath: string, size: { width: number; height: number }): Promise<KaguyaModel> {
    const m = new KaguyaModel();
    await m._load(gl, modelUrl, shaderPath, size);
    return m;
  }

  private url(file: string): string { return new URL(file, this.baseUrl).toString(); }

  private async _load(gl: WebGL2RenderingContext, modelUrl: string, shaderPath: string, size: { width: number; height: number }) {
    this.gl = gl;
    this.baseUrl = modelUrl;
    const json = await fetchBuf(modelUrl);
    this.setting = new CubismModelSettingJson(json, json.byteLength);
    const s = this.setting;

    // moc3
    const moc = await fetchBuf(this.url(s.getModelFileName()));
    this.loadModel(moc, true);
    if (!this._model) throw new Error('moc3 の読み込みに失敗しました（Core が対応していない moc バージョンの可能性）');

    // expressions（適用は外側の ExpressionLayer で行う。ここでは一覧だけ）
    for (let i = 0; i < s.getExpressionCount(); i++) {
      this.expressionFiles.push({ name: s.getExpressionName(i), file: s.getExpressionFileName(i) });
    }

    // physics
    if (s.getPhysicsFileName()) {
      try {
        const buf = await fetchBuf(this.url(s.getPhysicsFileName()));
        this.loadPhysics(buf, buf.byteLength);
        if (this._physics) this.scheduler.addUpdatableList(new CubismPhysicsUpdater(this._physics));
      } catch (e) { console.warn('physics', e); }
    }

    // pose
    if (s.getPoseFileName()) {
      try {
        const buf = await fetchBuf(this.url(s.getPoseFileName()));
        this.loadPose(buf, buf.byteLength);
        if (this._pose) this.scheduler.addUpdatableList(new CubismPoseUpdater(this._pose));
      } catch (e) { console.warn('pose', e); }
    }

    // eye blink（モデル側で EyeBlink グループが定義されているときだけ）
    if (s.getEyeBlinkParameterCount() > 0) {
      this._eyeBlink = CubismEyeBlink.create(s);
      this.scheduler.addUpdatableList(new CubismEyeBlinkUpdater(() => this.motionUpdated || this.suppressBlink, this._eyeBlink));
    }
    for (let i = 0; i < s.getEyeBlinkParameterCount(); i++) this.eyeBlinkIds.push(s.getEyeBlinkParameterId(i));
    for (let i = 0; i < s.getLipSyncParameterCount(); i++) this.lipSyncIds.push(s.getLipSyncParameterId(i).getString());

    // breath
    this._breath = CubismBreath.create();
    this.setBreath(true);
    this.scheduler.addUpdatableList(new CubismBreathUpdater(this._breath));

    // tracking hook
    this.scheduler.addUpdatableList(new HookUpdater((model, dt) => this.onHook?.(model, dt)));
    this.scheduler.sortUpdatableList();

    // layout
    const layout = new Map<string, number>();
    s.getLayoutMap(layout);
    this._modelMatrix.setupFromLayout(layout);

    // motions
    for (let g = 0; g < s.getMotionGroupCount(); g++) {
      const group = s.getMotionGroupName(g);
      if (group.toLowerCase() === 'idle') this.idleGroup = group;
      for (let i = 0; i < s.getMotionCount(group); i++) {
        this.motionFiles.push({ group, file: s.getMotionFileName(group, i) });
        try {
          const buf = await fetchBuf(this.url(s.getMotionFileName(group, i)));
          const mo = this.loadMotion(buf, buf.byteLength, `${group}_${i}`, null, null, s, group, i, false) as CubismMotion;
          if (mo) { mo.setEffectIds(this.eyeBlinkIds, s.getLipSyncParameterCount() ? this.lipSyncIdHandles() : []); this.motions.set(`${group}_${i}`, mo); }
        } catch (e) { console.warn('motion', group, i, e); }
      }
    }
    this._motionManager.stopAllMotions();

    // renderer
    this.createRenderer(size.width, size.height);
    const r = this.getRenderer();
    r.startUp(gl);
    r.setIsPremultipliedAlpha(true);
    r.loadShaders(shaderPath);
    const maxSize: number = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    for (let t = 0; t < s.getTextureCount(); t++) {
      const file = s.getTextureFileName(t);
      if (!file) continue;
      const info: TextureInfo = { index: t, file, width: 0, height: 0, uploaded: [0, 0], scaled: false, error: null };
      this.textureInfo.push(info);
      let img: HTMLImageElement;
      try {
        img = await loadImage(this.url(file));
      } catch (e) {
        info.error = String((e as Error)?.message || e);
        console.warn(`[kaguya] テクスチャ ${t} (${file}) を読み込めません: ${info.error}`);
        continue;
      }
      info.width = img.naturalWidth;
      info.height = img.naturalHeight;
      // GPU の上限を超える・メモリに載らないテクスチャは何も描かれなくなるので、
      // 上限に収まるよう縮小し、転送に失敗したら半分の解像度で再試行する
      let limit = Math.min(maxSize, Math.max(img.naturalWidth, img.naturalHeight));
      let tex: WebGLTexture | null = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        let src: TexImageSource = img;
        let w = img.naturalWidth, h = img.naturalHeight;
        if (w > limit || h > limit) {
          // 2D キャンバス経由だと巨大なバッファを確保して WebGL コンテキストを失うことがあるので ImageBitmap で縮小
          const k = limit / Math.max(w, h);
          w = Math.max(1, Math.floor(w * k));
          h = Math.max(1, Math.floor(h * k));
          src = await createImageBitmap(img, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high' });
          info.scaled = true;
        }
        while (gl.getError() !== gl.NO_ERROR) { /* 以前のエラーを捨てる */ }
        tex = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
        gl.generateMipmap(gl.TEXTURE_2D);
        const err = gl.getError();
        if (src instanceof ImageBitmap) src.close();
        if (gl.isContextLost()) throw new Error('WebGL コンテキストが失われました（GPU メモリ不足の可能性）');
        gl.bindTexture(gl.TEXTURE_2D, null);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        info.uploaded = [w, h];
        if (err === gl.NO_ERROR) { info.error = null; break; }
        info.error = `WebGL エラー 0x${err.toString(16)}${err === gl.OUT_OF_MEMORY ? '（GPU メモリ不足）' : ''}`;
        console.warn(`[kaguya] テクスチャ ${t} (${file}) ${w}x${h} の転送に失敗: ${info.error}${attempt < 3 ? '、半分の解像度で再試行' : ''}`);
        gl.deleteTexture(tex);
        tex = null;
        limit = Math.max(256, Math.floor(Math.max(w, h) / 2));
      }
      if (!tex) continue;
      if (info.scaled) console.warn(`[kaguya] テクスチャ ${t} (${file}) を ${info.width}x${info.height} → ${info.uploaded[0]}x${info.uploaded[1]} に縮小して使用`);
      r.bindTexture(t, tex);
      this.textures.push(tex);
    }
    this.maxTextureSize = maxSize;
    this._initialized = true;
    this._updating = false;
  }

  private lipSyncIdHandles(): CubismIdHandle[] {
    const out: CubismIdHandle[] = [];
    for (let i = 0; i < this.setting.getLipSyncParameterCount(); i++) out.push(this.setting.getLipSyncParameterId(i));
    return out;
  }

  setBreath(on: boolean) {
    const id = (n: string) => CubismFramework.getIdManager().getId(n);
    this._breath.setParameters(on ? [
      new BreathParameterData(id(CubismDefaultParameterId.ParamAngleX), 0, 15, 6.5345, 0.5),
      new BreathParameterData(id(CubismDefaultParameterId.ParamAngleY), 0, 8, 3.5345, 0.5),
      new BreathParameterData(id(CubismDefaultParameterId.ParamAngleZ), 0, 10, 5.5345, 0.5),
      new BreathParameterData(id(CubismDefaultParameterId.ParamBodyAngleX), 0, 4, 15.5345, 0.5),
      new BreathParameterData(id(CubismDefaultParameterId.ParamBreath), 0.5, 0.5, 3.2345, 1),
    ] : []);
  }

  setIdleMotion(on: boolean) {
    this.idleMotion = on;
    if (!on) this._motionManager.stopAllMotions();
  }

  /** 待機モーションを差し替える。null でモデル既定 (Idle グループ) に戻す */
  async setIdleFile(file: string | null): Promise<void> {
    if (file === this.customIdleFile) return;
    const prevFile = this.customIdleFile;
    this.customIdleFile = file;
    let mo: CubismMotion | null = null;
    if (file) {
      mo = this.idleCache.get(file) ?? null;
      if (!mo) {
        try {
          const buf = await fetchBuf(this.url(file));
          mo = this.loadMotion(buf, buf.byteLength, 'idle:' + file) as CubismMotion;
          if (!mo) throw new Error('motion load failed: ' + file);
        } catch (e) {
          // 失敗したら直前の待機モーションのまま
          if (this.customIdleFile === file) this.customIdleFile = prevFile;
          throw e;
        }
        mo.setEffectIds(this.eyeBlinkIds, this.lipSyncIdHandles());
        mo.setLoop(true);
        this.idleCache.set(file, mo);
      }
      if (this.customIdleFile !== file) return; // 読み込み中に別の指定が来た
    }
    this.customIdle = mo;
    this._motionManager.stopAllMotions();
    if (this.idleMotion) this.startIdle();
  }

  get currentIdleFile() { return this.customIdleFile; }

  private startIdle() {
    if (this.customIdle) {
      if (this._motionManager.reserveMotion(PRIORITY_IDLE)) this._motionManager.startMotionPriority(this.customIdle, false, PRIORITY_IDLE);
    } else {
      this.startRandomIdle();
    }
  }

  private startRandomIdle() {
    if (!this.idleGroup) return;
    const n = this.setting.getMotionCount(this.idleGroup);
    if (!n) return;
    const mo = this.motions.get(`${this.idleGroup}_${Math.floor(Math.random() * n)}`);
    if (mo && this._motionManager.reserveMotion(PRIORITY_IDLE)) this._motionManager.startMotionPriority(mo, false, PRIORITY_IDLE);
  }

  update(dt: number) {
    if (!this._initialized) return;
    this._model.loadParameters();
    this.motionUpdated = false;
    if (this._motionManager.isFinished()) {
      if (this.idleMotion) this.startIdle();
    } else {
      this.motionUpdated = this._motionManager.updateMotion(this._model, dt);
    }
    this._model.saveParameters();
    this.scheduler.onLateUpdate(this._model, dt);
    this._model.update();
  }

  draw(projection: CubismMatrix44, fbo: WebGLFramebuffer | null, viewport: number[]) {
    if (!this._initialized) return;
    projection.multiplyByMatrix(this._modelMatrix);
    const r = this.getRenderer();
    r.setMvpMatrix(projection);
    r.setRenderState(fbo as WebGLFramebuffer, viewport);
    r.drawModel();
  }

  /** モデルのキャンバス縦横比 (幅/高さ) */
  get aspect(): number { return this._model.getCanvasWidth() / this._model.getCanvasHeight(); }

  getParam(id: string): number {
    return this._model.getParameterValueById(CubismFramework.getIdManager().getId(id));
  }

  /** Drawable ID の一覧 */
  drawableIds(): string[] {
    const out: string[] = [];
    for (let i = 0; i < this._model.getDrawableCount(); i++) out.push(this._model.getDrawableId(i).getString());
    return out;
  }

  /** メッシュの乗算色/スクリーン色を上書き（null で全解除） */
  applyMeshColors(list: MeshColor[] | null): { applied: number; missing: string[] } {
    const ov = this._model.getOverrideMultiplyAndScreenColor();
    const n = this._model.getDrawableCount();
    for (let i = 0; i < n; i++) { ov.setDrawableMultiplyColorEnabled(i, false); ov.setDrawableScreenColorEnabled(i, false); }
    const missing: string[] = [];
    let applied = 0;
    for (const c of list || []) {
      const idx = this._model.getDrawableIndex(CubismFramework.getIdManager().getId(c.id));
      if (idx < 0 || idx >= n) { missing.push(c.id); continue; }
      ov.setDrawableMultiplyColorEnabled(idx, true);
      ov.setDrawableMultiplyColorByRGBA(idx, ...c.multiply);
      ov.setDrawableScreenColorEnabled(idx, true);
      ov.setDrawableScreenColorByRGBA(idx, c.screen[0], c.screen[1], c.screen[2], 1);
      applied++;
    }
    return { applied, missing };
  }

  /** テクスチャごとのメッシュ数・現在見えている数（診断用） */
  textureUsage(): { index: number; meshes: number; visible: number; meanOpacity: number; blend: number }[] {
    const m = this._model;
    const n = m.getDrawableCount();
    const out = new Map<number, { index: number; meshes: number; visible: number; sum: number; blend: number }>();
    for (let i = 0; i < n; i++) {
      const t = m.getDrawableTextureIndex(i);
      const e = out.get(t) ?? { index: t, meshes: 0, visible: 0, sum: 0, blend: 0 };
      e.meshes++;
      const op = m.getDrawableOpacity(i);
      if (m.getDrawableDynamicFlagIsVisible(i) && op > 0.004) { e.visible++; e.sum += op; }
      if (Number(m.getDrawableBlendMode(i)) !== 0) e.blend++;
      out.set(t, e);
    }
    return [...out.values()].sort((a, b) => a.index - b.index)
      .map((e) => ({ index: e.index, meshes: e.meshes, visible: e.visible, meanOpacity: e.visible ? e.sum / e.visible : 0, blend: e.blend }));
  }

  /** 全メッシュの現在の状態（診断用の書き出し） */
  dumpDrawables() {
    const m = this._model;
    const n = m.getDrawableCount();
    const orders = m.getRenderOrders();
    const masks = m.getDrawableMasks();
    const rows = [];
    for (let i = 0; i < n; i++) {
      const pi = m.getDrawableParentPartIndex(i);
      rows.push({
        index: i,
        id: m.getDrawableId(i).getString(),
        texture: m.getDrawableTextureIndex(i),
        renderOrder: orders ? orders[i] : null,
        visible: m.getDrawableDynamicFlagIsVisible(i),
        opacity: +m.getDrawableOpacity(i).toFixed(4),
        blendMode: m.getDrawableBlendMode(i),
        culling: m.getDrawableCulling(i),
        parentPart: pi >= 0 ? m.getPartId(pi).getString() : null,
        parentPartOpacity: pi >= 0 ? +m.getPartOpacityByIndex(pi).toFixed(4) : null,
        masks: masks?.[i] ? Array.from(masks[i]) : [],
      });
    }
    const params = [];
    for (let i = 0; i < m.getParameterCount(); i++) params.push({ id: m.getParameterId(i).getString(), value: +m.getParameterValueByIndex(i).toFixed(4) });
    return { drawables: rows, parameters: params, textures: this.textureInfo };
  }

  /** 指定テクスチャを使うメッシュの一覧 */
  drawablesOfTexture(t: number): string[] {
    const m = this._model;
    const out: string[] = [];
    for (let i = 0; i < m.getDrawableCount(); i++) if (m.getDrawableTextureIndex(i) === t) out.push(m.getDrawableId(i).getString());
    return out;
  }

  setParam(id: string, v: number, w = 1) {
    this._model.setParameterValueById(CubismFramework.getIdManager().getId(id), v, w);
  }

  resize(width: number, height: number) { this.setRenderTargetSize(width, height); }

  release(): void {
    for (const t of this.textures) this.gl.deleteTexture(t);
    this.textures = [];
    this.scheduler.release();
    super.release();
  }
}
