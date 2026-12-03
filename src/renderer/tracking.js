// Webカメラ + MediaPipe Face Landmarker によるフェイストラッキング
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { eulerFromMatrix, blendshapeMap } from './mapping.js';

const WASM_BASE = 'app://app/dist/wasm';
const MODEL_URL = 'app://app/assets/face_landmarker.task';

export class FaceTracker {
  constructor() {
    this.landmarker = null;
    this.delegate = null;
    this.stream = null;
    this.video = document.createElement('video');
    this.video.muted = true;
    this.video.playsInline = true;
    // display:none だとフレームが止まる環境があるので 1px で画面外に置く
    Object.assign(this.video.style, { position: 'fixed', left: '-10px', top: '-10px', width: '1px', height: '1px', opacity: '0' });
    document.body.appendChild(this.video);
    this.timer = null;
    this.lastVideoTime = -1;
    /** 最新の結果: { euler, bs, t } | null */
    this.latest = null;
    this.lastSeen = 0;
    this.fps = 0;
    this._frames = 0;
    this._fpsT = performance.now();
    this.error = null;
  }

  async _ensureLandmarker(gpu) {
    const want = gpu ? 'GPU' : 'CPU';
    if (this.landmarker && this.delegate === want) return;
    this.landmarker?.close();
    this.landmarker = null;
    const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
    const make = (delegate) => FaceLandmarker.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: MODEL_URL, delegate },
      runningMode: 'VIDEO',
      numFaces: 1,
      outputFaceBlendshapes: true,
      outputFacialTransformationMatrixes: true,
    });
    try {
      this.landmarker = await make(want);
      this.delegate = want;
    } catch (e) {
      if (want !== 'GPU') throw e;
      console.warn('GPU delegate failed, falling back to CPU', e);
      this.landmarker = await make('CPU');
      this.delegate = 'CPU';
    }
  }

  async start(cfg) {
    this.stop();
    this.error = null;
    try {
      await this._ensureLandmarker(cfg.gpu);
      const video = (deviceId) => ({
        audio: false,
        video: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          width: { ideal: cfg.width },
          height: { ideal: cfg.height },
          frameRate: { ideal: cfg.fps },
        },
      });
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(video(cfg.deviceId));
      } catch (e) {
        if (!cfg.deviceId || !['OverconstrainedError', 'NotFoundError'].includes(e?.name)) throw e;
        console.warn('[kaguya] 指定のカメラが見つからないため既定のカメラを使います');
        this.stream = await navigator.mediaDevices.getUserMedia(video(''));
      }
      this.video.srcObject = this.stream;
      await this.video.play();
      const interval = Math.max(5, Math.floor(1000 / (cfg.fps * 1.5)));
      this.timer = setInterval(() => this._tick(), interval);
    } catch (e) {
      this.error = `${e?.name || 'Error'}: ${e?.message || e}`;
      console.error('tracking start failed', this.error);
      this.stop();
    }
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.latest = null;
    this.fps = 0;
  }

  get running() { return !!this.timer; }

  _tick() {
    const v = this.video;
    if (!this.landmarker || v.readyState < 2 || v.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = v.currentTime;
    const now = performance.now();
    let r;
    try { r = this.landmarker.detectForVideo(v, now); } catch (e) { console.error(e); return; }

    this._frames++;
    if (now - this._fpsT >= 1000) {
      this.fps = (this._frames * 1000) / (now - this._fpsT);
      this._frames = 0;
      this._fpsT = now;
    }

    const m = r.facialTransformationMatrixes?.[0];
    const b = r.faceBlendshapes?.[0];
    if (!m || !b) return;
    this.latest = { euler: eulerFromMatrix(m.data), bs: blendshapeMap(b.categories), t: now };
    this.lastSeen = now;
  }

  async listDevices() {
    const ds = await navigator.mediaDevices.enumerateDevices();
    return ds.filter((d) => d.kind === 'videoinput');
  }
}

/** スマホ (main プロセスの UDP 受信) からのトラッキング。FaceTracker と同じ形で値を出す */
export class PhoneTracker {
  /**
   * @param onFrame main からのフレーム購読関数
   * @param getCfg  () => settings.phone
   */
  constructor(onFrame, getCfg = () => ({})) {
    this.getCfg = getCfg;
    this.rawRot = null;
    this.latest = null;
    this.lastSeen = 0;
    this.fps = 0;
    this.delegate = 'phone';
    this.error = null;
    this.enabled = false;
    this._frames = 0;
    this._fpsT = performance.now();
    onFrame((f) => this._onFrame(f));
  }

  get running() { return this.enabled; }

  start() { this.enabled = true; }
  stop() { this.enabled = false; this.latest = null; this.fps = 0; }

  _onFrame(f) {
    if (!this.enabled) return;
    const now = performance.now();
    this._frames++;
    if (now - this._fpsT >= 1000) {
      this.fps = (this._frames * 1000) / (now - this._fpsT);
      this._frames = 0;
      this._fpsT = now;
    }
    this.rawRot = f.rot;
    if (!f.face) return;
    // 頭部回転の軸の割り当ては設定で変えられる（既定: x=左右, y=上下, z=傾き）
    const c = this.getCfg() || {};
    const ax = (k, d) => (['x', 'y', 'z'].includes(c[k]) ? c[k] : d);
    const euler = { yaw: f.rot[ax('axisYaw', 'x')], pitch: f.rot[ax('axisPitch', 'y')], roll: f.rot[ax('axisRoll', 'z')] };
    this.latest = { euler, bs: f.bs, t: now };
    this.lastSeen = now;
  }
}
