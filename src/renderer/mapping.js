// トラッキング結果(MediaPipe) → Live2D 標準パラメータへの変換。
// DOM非依存の純粋関数だけを置く（Nodeでテストできるように）。

const RAD2DEG = 180 / Math.PI;

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const remap01 = (v, lo, hi) => clamp((v - lo) / (hi - lo || 1e-6), 0, 1);

/**
 * MediaPipe の facialTransformationMatrix (4x4, column-major) から
 * カメラ座標系での yaw / pitch / roll [deg] を取り出す。
 * R = Ry(yaw) * Rx(pitch) * Rz(roll) (Y-up, Z はカメラ側) を仮定。
 *   yaw   > 0 : 顔が画像の右(=本人の左)を向く
 *   pitch < 0 : 顔が上を向く
 *   roll  > 0 : 画像上で反時計回りに傾く
 */
export function eulerFromMatrix(data) {
  const R = (i, j) => data[j * 4 + i];
  const pitch = Math.asin(clamp(-R(1, 2), -1, 1));
  const yaw = Math.atan2(R(0, 2), R(2, 2));
  const roll = Math.atan2(R(1, 0), R(1, 1));
  return { yaw: yaw * RAD2DEG, pitch: pitch * RAD2DEG, roll: roll * RAD2DEG };
}

/** blendshape 配列 → { name: score } */
export function blendshapeMap(categories) {
  const m = Object.create(null);
  for (const c of categories) m[c.categoryName] = c.score;
  return m;
}

/**
 * 1フレーム分のトラッキング結果から、Live2D パラメータの「目標値」を作る。
 * @param {{yaw:number,pitch:number,roll:number}} euler カメラ座標系の頭部回転
 * @param {Record<string,number>} bs blendshapes
 * @param {object} cfg settings.tracking
 */
export function computeTargets(euler, bs, cfg) {
  const g = (k) => bs[k] ?? 0;
  const cal = cfg.calibration || { yaw: 0, pitch: 0, roll: 0 };

  // 頭の向き。mirror=true なら鏡写し（右を向くと画面上でも右へ）。
  const sx = (cfg.mirror ? -1 : 1) * (cfg.invertX ? -1 : 1);
  const sy = cfg.invertY ? -1 : 1;
  const sz = (cfg.mirror ? -1 : 1) * (cfg.invertZ ? -1 : 1);

  const angleX = clamp(sx * (euler.yaw - cal.yaw) * cfg.headGain, -30, 30);
  const angleY = clamp(sy * -(euler.pitch - cal.pitch) * cfg.headGain, -30, 30);
  const angleZ = clamp(sz * (euler.roll - cal.roll) * cfg.headGain, -30, 30);

  // 左右: MediaPipe の *Left は本人の左（ARKit 準拠）。
  // 非ミラーでは 本人の左 → モデルの左、ミラーでは入れ替え。
  let swap = !!cfg.mirror;
  if (cfg.swapLR) swap = !swap;
  const userL = (k) => g(k + 'Left');
  const userR = (k) => g(k + 'Right');
  const modelL = (k) => (swap ? userR(k) : userL(k));
  const modelR = (k) => (swap ? userL(k) : userR(k));

  const eyeOpen = (blink) => 1 - remap01(blink, cfg.blinkOpen, cfg.blinkClosed);
  let eyeL = eyeOpen(modelL('eyeBlink'));
  let eyeR = eyeOpen(modelR('eyeBlink'));
  if (cfg.eyeSync) {
    // 差が小さいときは両目をそろえる（ウインクは通す）
    if (Math.abs(eyeL - eyeR) < 0.35) eyeL = eyeR = (eyeL + eyeR) / 2;
  }
  // 目を見開くと 1 を超えて開く（モデルが 0..2 の範囲を持つ場合用）
  const wide = (g('eyeWideLeft') + g('eyeWideRight')) / 2;
  if (eyeL > 0.95) eyeL += wide * cfg.eyeWideGain;
  if (eyeR > 0.95) eyeR += wide * cfg.eyeWideGain;

  // 視線: カメラ座標系で「画像の右(=本人の左)を見る」が +
  const gazeCamX =
    (g('eyeLookOutLeft') + g('eyeLookInRight')) / 2 -
    (g('eyeLookInLeft') + g('eyeLookOutRight')) / 2;
  const gazeUp =
    (g('eyeLookUpLeft') + g('eyeLookUpRight')) / 2 -
    (g('eyeLookDownLeft') + g('eyeLookDownRight')) / 2;
  const eyeBallX = clamp(sx * gazeCamX * cfg.eyeGain, -1, 1);
  const eyeBallY = clamp(sy * gazeUp * cfg.eyeGain, -1, 1);

  // 眉: 上げる + / 下げる -
  const brow = (outer, down) => clamp((g('browInnerUp') * 0.5 + outer * 0.8 - down) * cfg.browGain, -1, 1);
  const browL = brow(modelL('browOuterUp'), modelL('browDown'));
  const browR = brow(modelR('browOuterUp'), modelR('browDown'));

  // 口
  const jaw = g('jawOpen') - g('mouthClose') * 0.5;
  const mouthOpen = clamp(remap01(jaw, 0.03, 0.6) * cfg.mouthGain, 0, 1);
  const smile = (g('mouthSmileLeft') + g('mouthSmileRight')) / 2;
  const frown = (g('mouthFrownLeft') + g('mouthFrownRight')) / 2;
  const mouthForm = clamp((smile * 1.6 - frown * 1.2 - g('mouthPucker') * 0.5) * cfg.mouthFormGain + cfg.mouthFormOffset, -1, 1);

  const cheek = clamp((g('cheekSquintLeft') + g('cheekSquintRight')) / 2 * 2, 0, 1);

  return {
    ParamAngleX: angleX,
    ParamAngleY: angleY,
    ParamAngleZ: angleZ,
    ParamBodyAngleX: angleX * cfg.bodyGain,
    ParamBodyAngleY: angleY * cfg.bodyGain * 0.5,
    ParamBodyAngleZ: angleZ * cfg.bodyGain,
    ParamEyeLOpen: eyeL,
    ParamEyeROpen: eyeR,
    ParamEyeBallX: eyeBallX,
    ParamEyeBallY: eyeBallY,
    ParamBrowLY: browL,
    ParamBrowRY: browR,
    ParamMouthOpenY: mouthOpen,
    ParamMouthForm: mouthForm,
    ParamCheek: cheek,
  };
}

/** 顔をロストしたときに戻っていく中立値 */
export const NEUTRAL = {
  ParamAngleX: 0, ParamAngleY: 0, ParamAngleZ: 0,
  ParamBodyAngleX: 0, ParamBodyAngleY: 0, ParamBodyAngleZ: 0,
  ParamEyeLOpen: 1, ParamEyeROpen: 1,
  ParamEyeBallX: 0, ParamEyeBallY: 0,
  ParamBrowLY: 0, ParamBrowRY: 0,
  ParamMouthOpenY: 0, ParamMouthForm: 0, ParamCheek: 0,
};

/** フレームレート非依存の指数平滑。smoothing: 0(なし)〜0.95(強) */
export function smoothStep(current, target, smoothing, dtSec) {
  const k = 1 - Math.pow(clamp(smoothing, 0, 0.98), dtSec * 30);
  return current + (target - current) * k;
}

/** マイク RMS → 口の開き (0..1) */
export function micLevelFromRms(rms, minDb, maxDb) {
  const db = 20 * Math.log10(Math.max(rms, 1e-8));
  return remap01(db, minDb, maxDb);
}
