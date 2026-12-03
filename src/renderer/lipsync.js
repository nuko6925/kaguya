// マイク音量によるリップシンク
import { micLevelFromRms, clamp } from './mapping.js';

export class MicLipSync {
  constructor() {
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.buf = null;
    this.level = 0;      // 平滑後 0..1
    this.raw = 0;        // 平滑前 0..1
    this.db = -100;
    this.error = null;
  }

  async start(cfg) {
    this.stop();
    this.error = null;
    try {
      const audio = (deviceId) => ({
        video: false,
        audio: {
          deviceId: deviceId ? { exact: deviceId } : undefined,
          echoCancellation: false,
          autoGainControl: false,
          noiseSuppression: !!cfg.noiseSuppression,
        },
      });
      try {
        this.stream = await navigator.mediaDevices.getUserMedia(audio(cfg.deviceId));
      } catch (e) {
        // 保存されたマイクが見つからない（抜いた・ID が変わった）ときは既定のマイクで続ける
        if (!cfg.deviceId || !['OverconstrainedError', 'NotFoundError'].includes(e?.name)) throw e;
        console.warn('[kaguya] 指定のマイクが見つからないため既定のマイクを使います');
        this.stream = await navigator.mediaDevices.getUserMedia(audio(''));
        this.fallback = true;
      }
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      const src = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.buf = new Float32Array(this.analyser.fftSize);
      src.connect(this.analyser); // destination には繋がない（自分の声を鳴らさない）
    } catch (e) {
      this.error = `${e?.name || 'Error'}: ${e?.message || e}`;
      console.error('mic start failed', this.error);
      this.stop();
    }
  }

  stop() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.analyser = null;
    this.level = this.raw = 0;
    this.db = -100;
  }

  get running() { return !!this.analyser; }

  /** 毎フレーム呼ぶ。0..1 を返す */
  update(cfg, dtSec) {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) sum += this.buf[i] * this.buf[i];
    const rms = Math.sqrt(sum / this.buf.length);
    this.db = 20 * Math.log10(Math.max(rms, 1e-8));
    this.raw = clamp(micLevelFromRms(rms, cfg.minDb, cfg.maxDb) * cfg.gain, 0, 1);
    const sm = this.raw > this.level ? cfg.attack : cfg.release;
    const k = 1 - Math.pow(clamp(sm, 0, 0.98), dtSec * 30);
    this.level += (this.raw - this.level) * k;
    return this.level;
  }
}
