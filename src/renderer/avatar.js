// 透過ウィンドウ上に Live2D モデルを描画し、トラッキング / リップシンク / メッシュ色を適用する
// Stage（公式 Framework）はモジュール読み込み時に Live2DCubismCore を参照するので、Core を確認してから動的に読む
import { FaceTracker, PhoneTracker } from './tracking.js';
import { MicLipSync } from './lipsync.js';
import { computeTargets, NEUTRAL, smoothStep, clamp } from './mapping.js';
import { parseVtsColors } from './vts.js';
import { ExpressionLayer, collectExpressions, collectSpecialHotkeys } from './expressions.js';
import { collectIdleMotions, vtsIdleDefaults, resolveIdle } from './idle.js';

const api = window.kaguya;
const canvas = document.getElementById('stage');
const msgEl = document.getElementById('msg');

let settings = null;
let stage = null;
let modelError = null;
let loadedPath = null;
let colorInfo = null;     // { source, applied, missing }

const camTracker = new FaceTracker();
const phoneTracker = new PhoneTracker(api.onPhoneFrame, () => settings?.phone);
/** 今使っているトラッカー */
const active = () => (settings?.tracking?.source === 'phone' ? phoneTracker : camTracker);
/** ソースごとの設定（スマホは左右・反転・キャリブレーションを別に持つ） */
function trackCfg() {
  const tc = settings.tracking;
  if (tc.source !== 'phone') return tc;
  const p = settings.phone;
  return { ...tc, swapLR: p.swapLR, invertX: p.invertX, invertY: p.invertY, invertZ: p.invertZ, calibration: p.calibration };
}
const mic = new MicLipSync();
const cur = { ...NEUTRAL };   // 平滑後の現在値
let trackWeight = 0;          // トラッキングの効き具合 (顔ロストで 0 へ)
let highlight = null;         // { ids: Set, until } 設定画面で選んだメッシュを点滅
const exprLayer = new ExpressionLayer();
let exprList = [];            // [{ file, name, keys, ... }]
let specialHotkeys = [];
let lastScale = null;         // 拡大率の変化元を判定する用
let idleList = [];            // 待機モーション候補
let idleDefaults = { normal: null, lost: null };
let idleError = null;
let idlePending = false;
const idleFailed = new Set();

// ------------------------------------------------------------------ util
function showMsg(text) {
  msgEl.textContent = text || '';
  msgEl.style.display = text ? 'block' : 'none';
}

function modelUrl(p) {
  const norm = p.replace(/\\/g, '/');
  return 'model://m/' + norm.split('/').map(encodeURIComponent).join('/');
}

function changed(a, b, keys) { return keys.some((k) => a?.[k] !== b?.[k]); }

function coreVersion() {
  try {
    const v = Live2DCubismCore.Version.csmGetVersion();
    return `${(v >>> 24) & 0xff}.${(v >> 16) & 0xff}.${v & 0xffff}`;
  } catch { return null; }
}

function syncLayout() {
  if (!stage) return;
  const s = settings.model;
  stage.layout.scale = Number.isFinite(s.scale) && s.scale > 0 ? s.scale : 1;
  stage.layout.offsetX = Number(s.offsetX) || 0;
  stage.layout.offsetY = Number(s.offsetY) || 0;
}

// ------------------------------------------------------------------ mesh colors
function meshColorsFor(path) { return settings.meshColors?.[path] || null; }

function applyMeshColors() {
  const m = stage?.model;
  if (!m) return;
  const list = (meshColorsFor(loadedPath) || []).filter((c) => c.enabled !== false);
  let eff = list;
  if (highlight && performance.now() < highlight.until) {
    // 選択中メッシュを赤く点滅
    const on = Math.floor(performance.now() / 250) % 2 === 0;
    if (on) eff = [...list.filter((c) => !highlight.ids.has(c.id)), ...[...highlight.ids].map((id) => ({ id, multiply: [1, 0.2, 0.2, 1], screen: [0.6, 0, 0, 1] }))];
  } else highlight = null;
  const r = m.applyMeshColors(eff);
  if (!highlight) colorInfo = { ...(colorInfo || {}), applied: r.applied, missing: r.missing };
}

/** 初回読み込み時、保存済みの色が無ければ VTS の設定を取り込む */
async function maybeImportVts(path, force = false, vtsCached = undefined) {
  if (!force && (meshColorsFor(path) || !settings.vts?.autoImportColors)) return;
  const vts = vtsCached !== undefined ? vtsCached : await api.readVtubeJson(path);
  if (!vts) { colorInfo = { source: 'なし（.vtube.json が見つからない）' }; return; }
  const list = parseVtsColors(vts.json);
  colorInfo = { source: `VTS: ${vts.file}（${list.length} 件）` };
  api.updateSettings({ meshColors: { [path]: list } });
  settings.meshColors = { ...(settings.meshColors || {}), [path]: list };
}

// ------------------------------------------------------------------ model
async function loadModel() {
  modelError = null;
  colorInfo = null;
  idleList = [];
  idleDefaults = { normal: null, lost: null };
  stage.unloadModel();
  loadedPath = null;
  const p = settings.model.path;
  if (!p) { showMsg('モデルが未設定です。右クリック →「モデルを選択…」'); return; }
  try {
    await stage.loadModel(modelUrl(p));
  } catch (e) {
    modelError = String(e?.message || e);
    showMsg(`モデルの読み込みに失敗しました\n${p}\n${modelError}`);
    console.error(e);
    return;
  }
  loadedPath = p;
  stage.model.onHook = onHook;
  applyModelOptions();
  syncLayout();
  let vts = null;
  try { vts = await api.readVtubeJson(p); } catch (e) { console.warn('vtube.json', e); }
  try { await maybeImportVts(p, false, vts); } catch (e) { console.warn('vts import', e); }
  applyMeshColors();

  // 表情
  let folderExprs = [];
  try { folderExprs = await api.listExpressions(p); } catch (e) { console.warn('list expressions', e); }
  exprList = collectExpressions(stage.model.expressionFiles, vts?.json, folderExprs);
  specialHotkeys = collectSpecialHotkeys(vts?.json);
  const base = modelUrl(p);
  await exprLayer.load(exprList, async (file) => {
    const r = await fetch(new URL(file, base));
    if (!r.ok) throw new Error(`${r.status} ${file}`);
    return JSON.parse((await r.text()).replace(/^\uFEFF/, ''));
  });
  const missingExpr = exprList.filter((e) => !exprLayer.items.has(e.file)).map((e) => e.file);
  if (missingExpr.length) console.warn('[kaguya] 読み込めなかった表情:', missingExpr.join(', '));
  exprList = exprList.filter((e) => exprLayer.items.has(e.file));
  exprLayer.setActive(settings.activeExpressions?.[p]);

  // 待機モーション
  let folderMotions = [];
  try { folderMotions = await api.listMotions(p); } catch (e) { console.warn('list motions', e); }
  idleList = collectIdleMotions(stage.model.motionFiles, folderMotions, vts?.json);
  idleDefaults = vtsIdleDefaults(vts?.json, folderMotions);
  idleError = null;
  idleFailed.clear();
  updateIdle(false);

  lastScale = settings.model.scale;
  sendModelInfo();
  showMsg('');
}

function sendModelInfo() {
  if (!stage?.model) return;
  api.sendModelInfo({ path: loadedPath, drawables: stage.model.drawableIds(), expressions: exprList, specialHotkeys, idleMotions: idleList, idleDefaults });
}

function applyModelOptions() {
  const m = stage?.model;
  if (!m) return;
  m.setBreath(!!settings.model.breath);
  m.setIdleMotion(!!settings.model.idleMotion);
}

// ------------------------------------------------------------------ per frame
function isFaceOk(now = performance.now()) {
  const tc = settings.tracking;
  const tracker = active();
  const l = tracker.latest;
  return !!(tc.enabled && tracker.running && l && now - tracker.lastSeen < tc.lostTimeoutMs);
}

/** 設定と顔ロスト状態から待機モーションを決めて差し替える */
function updateIdle(faceLost) {
  const m = stage?.model;
  if (!m || idlePending) return;
  let file = resolveIdle(settings.idle?.[loadedPath], idleDefaults, faceLost);
  if (file && idleFailed.has(file)) file = null;
  if (file === m.currentIdleFile) return;
  idlePending = true;
  m.setIdleFile(file)
    .then(() => { if (file) idleError = null; })
    .catch((e) => { idleFailed.add(file); idleError = `${file}: ${e?.message || e}`; console.warn('idle', e); })
    .finally(() => { idlePending = false; });
}

let micLevelNow = 0;
function onBeforeUpdate(dt) {
  updateIdle(settings.tracking.enabled && active().running && !isFaceOk());
  const lc = settings.lipsync;
  micLevelNow = lc.enabled && mic.running ? mic.update(lc, dt) : 0;
  if (highlight) applyMeshColors();
}

/** モーション適用後・表情/物理の前に呼ばれる */
function onHook(core, dt) {
  const m = stage.model;
  const tc = trackCfg();
  const lc = settings.lipsync;
  const now = performance.now();
  const tracker = active();

  const latest = tracker.latest;
  const faceOk = !!(tc.enabled && tracker.running && latest && now - tracker.lastSeen < tc.lostTimeoutMs);
  const target = faceOk ? computeTargets(latest.euler, latest.bs, tc) : NEUTRAL;

  trackWeight = smoothStep(trackWeight, faceOk ? 1 : 0, 0.8, dt);

  for (const k of Object.keys(cur)) {
    let sm = tc.headSmoothing;
    if (k.startsWith('ParamEye') && !k.startsWith('ParamEyeBall')) sm = tc.eyeSmoothing;
    else if (k.startsWith('ParamMouth')) sm = tc.mouthSmoothing;
    cur[k] = smoothStep(cur[k], target[k], sm, dt);
  }

  // 顔が見えている間はモデル側の自動まばたきを止めて、こちらで目を制御
  m.suppressBlink = faceOk;

  if (trackWeight > 0.001) {
    for (const k of ['ParamAngleX', 'ParamAngleY', 'ParamAngleZ',
      'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBodyAngleZ',
      'ParamEyeBallX', 'ParamEyeBallY', 'ParamBrowLY', 'ParamBrowRY',
      'ParamMouthForm', 'ParamCheek']) {
      m.setParam(k, cur[k], trackWeight);
    }
    if (faceOk) {
      m.setParam('ParamEyeLOpen', cur.ParamEyeLOpen);
      m.setParam('ParamEyeROpen', cur.ParamEyeROpen);
    }
  }

  // 口: トラッキングとマイクを合成
  const trackMouth = faceOk ? cur.ParamMouthOpenY : 0;
  const useMic = lc.enabled && mic.running;
  let mouth = null;
  if (useMic && lc.mode === 'mic') mouth = micLevelNow;
  else if (lc.mode === 'track' || !useMic) mouth = faceOk ? trackMouth : null;
  else mouth = Math.max(micLevelNow, trackMouth);
  if (mouth !== null) {
    for (const id of new Set(['ParamMouthOpenY', ...m.lipSyncIds])) m.setParam(id, mouth);
  }

  // 表情はトラッキング値の上に重ねる
  exprLayer.apply(m, dt);
}

// ------------------------------------------------------------------ input
let ignoring = null;
let modelDrag = null;   // Shift+ドラッグでウィンドウ内のモデル位置を動かす
let windowDragging = false;

function hitTest(e) {
  if (e.target?.closest?.('.ui')) return true;
  if (!stage?.model) return false;
  try { return stage.alphaAt(e.clientX, e.clientY) > 12; } catch { return true; }
}

function setIgnore(v) {
  if (ignoring === v) return;
  ignoring = v;
  api.setIgnoreMouse(v);
}

window.addEventListener('mousemove', (e) => {
  if (modelDrag) {
    const s = settings.model;
    s.offsetX = modelDrag.ox + (e.screenX - modelDrag.sx);
    s.offsetY = modelDrag.oy + (e.screenY - modelDrag.sy);
    syncLayout();
    return;
  }
  if (windowDragging) return;
  setIgnore(!hitTest(e));
});

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target?.closest?.('button')) return;
  if (!hitTest(e)) return;
  if (e.shiftKey) {
    modelDrag = { sx: e.screenX, sy: e.screenY, ox: settings.model.offsetX, oy: settings.model.offsetY };
  } else {
    windowDragging = true;
    api.dragStart();
  }
});

function endDrag() {
  if (modelDrag) {
    api.updateSettings({ model: { offsetX: settings.model.offsetX, offsetY: settings.model.offsetY } });
    modelDrag = null;
  }
  if (windowDragging) { windowDragging = false; api.dragEnd(); }
}
window.addEventListener('mouseup', endDrag);
window.addEventListener('blur', endDrag);

window.addEventListener('contextmenu', (e) => { e.preventDefault(); api.contextMenu(); });

let wheelSave = null;
window.addEventListener('wheel', (e) => {
  if (!stage?.model || !hitTest(e)) return;
  e.preventDefault();
  const s = settings.model;
  const next = clamp(s.scale * Math.exp(-e.deltaY * 0.0012), 0.1, 8);
  zoomAround(s.scale, next, e.clientX, e.clientY, false);
  clearTimeout(wheelSave);
  wheelSave = setTimeout(() => api.updateSettings({ model: { scale: s.scale, offsetX: s.offsetX, offsetY: s.offsetY } }), 300);
}, { passive: false });

/** (ax, ay) [CSS px] の点を動かさずに拡大率を from → to に変える */
function zoomAround(from, to, ax, ay, save) {
  const s = settings.model;
  if (!(from > 0) || !(to > 0)) return;
  const k = to / from;
  const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
  s.offsetX = (ax - cx) - ((ax - cx) - (Number(s.offsetX) || 0)) * k;
  s.offsetY = (ay - cy) - ((ay - cy) - (Number(s.offsetY) || 0)) * k;
  s.scale = to;
  lastScale = to;
  syncLayout();
  if (save) api.updateSettings({ model: { offsetX: s.offsetX, offsetY: s.offsetY } });
}

window.addEventListener('dblclick', (e) => { if (hitTest(e)) api.openSettings(); });

// ------------------------------------------------------------------ settings / status
async function applySettings(next, prev) {
  if (changed(prev?.tracking, next.tracking, ['enabled', 'source', 'deviceId', 'width', 'height', 'fps', 'gpu'])) {
    const t = next.tracking;
    if (t.enabled && t.source === 'phone') phoneTracker.start(); else phoneTracker.stop();
    if (t.enabled && t.source !== 'phone') await camTracker.start(t); else camTracker.stop();
  }
  if (changed(prev?.lipsync, next.lipsync, ['enabled', 'deviceId', 'noiseSuppression'])) {
    if (next.lipsync.enabled) await mic.start(next.lipsync); else mic.stop();
  }
  if (stage && prev?.model?.path !== next.model.path) await loadModel();
  else {
    applyModelOptions();
    if (!modelDrag) syncLayout();
    if (prev && JSON.stringify(prev.meshColors?.[loadedPath]) !== JSON.stringify(next.meshColors?.[loadedPath])) applyMeshColors();
    exprLayer.setActive(next.activeExpressions?.[loadedPath]);
    // 設定画面のスライダーで拡大率が変わったときは頭のあたりを基準に拡大
    if (lastScale != null && next.model.scale !== lastScale && stage?.model && !modelDrag) {
      const b = stage.bounds;
      zoomAround(lastScale, next.model.scale, window.innerWidth / 2, b.y + b.h * 0.2, true);
    }
    lastScale = next.model.scale;
  }
}

// カメラ/マイクの再起動が重ならないように直列化
let applyChain = Promise.resolve();
let appliedSettings = null;
api.onSettings((s) => {
  settings = s; // 毎フレームの処理には即反映
  applyChain = applyChain.then(async () => {
    const prev = appliedSettings;
    await applySettings(s, prev);
    appliedSettings = s;
  }).catch(console.error);
});

api.onDebugFrame((on) => {
  document.body.style.outline = on ? '3px solid #ff3b6b' : '';
  document.body.style.outlineOffset = '-3px';
  document.body.style.background = on ? 'rgba(255, 59, 107, .15)' : 'transparent';
});

api.onCalibrate(() => {
  const l = active().latest;
  if (!l) { showMsg('顔が検出されていないためキャリブレーションできません'); setTimeout(() => showMsg(''), 2500); return; }
  if (settings.tracking.source === 'phone') api.updateSettings({ phone: { calibration: { ...l.euler } } });
  else api.updateSettings({ tracking: { calibration: { ...l.euler } } });
});

api.onHighlightMesh((id) => { highlight = id ? { ids: new Set([id]), until: performance.now() + 2000 } : null; applyMeshColors(); });
api.onHighlightTexture((t) => {
  const ids = stage?.model?.drawablesOfTexture(Number(t)) || [];
  highlight = ids.length ? { ids: new Set(ids), until: performance.now() + 3000 } : null;
  applyMeshColors();
});
api.onDumpDrawables(() => {
  if (stage?.model) api.saveDump({ model: loadedPath, time: new Date().toISOString(), tracking: { ...cur }, ...stage.model.dumpDrawables() });
});
api.onReimportVts(async () => {
  if (!loadedPath) return;
  try { await maybeImportVts(loadedPath, true); } catch (e) { colorInfo = { source: 'VTS 取り込み失敗: ' + (e?.message || e) }; }
  applyMeshColors();
});
api.onRequestModelInfo(sendModelInfo);

let GL_RENDERER = '?';
setInterval(() => {
  const now = performance.now();
  const tracker = active();
  const l = tracker.latest;
  api.sendStatus({
    core: !!window.Live2DCubismCore,
    coreVersion: window.Live2DCubismCore ? coreVersion() : null,
    coreCompat: 'Cubism Web Framework 5-r.5',
    model: settings?.model?.path || null,
    modelLoaded: !!stage?.model,
    modelError,
    colors: colorInfo,
    idle: stage?.model ? { file: stage.model.currentIdleFile, error: idleError } : null,
    tracking: {
      running: tracker.running,
      delegate: tracker.delegate,
      fps: Math.round(tracker.fps),
      face: !!(l && now - tracker.lastSeen < (settings?.tracking?.lostTimeoutMs ?? 800)),
      raw: l ? l.euler : null,
      phoneRot: tracker === phoneTracker ? phoneTracker.rawRot : null,
      error: tracker.error,
    },
    mic: { running: mic.running, db: Math.round(mic.db), level: mic.level, error: mic.error },
    params: { ...cur },
    render: {
      gl: GL_RENDERER,
      canvas: stage ? `${stage.canvas.width}x${stage.canvas.height} @${stage.dpr}` : '-',
      model: stage?.model ? { ...stage.bounds, scale: +stage.layout.scale.toFixed(3) } : null,
      maxTexture: stage?.model?.maxTextureSize || null,
      textures: stage?.model ? (() => {
        const usage = new Map(stage.model.textureUsage().map((u) => [u.index, u]));
        return stage.model.textureInfo.map((t) => ({ i: t.index, w: t.width, h: t.height, up: t.uploaded, scaled: t.scaled, error: t.error, use: usage.get(t.index) || null }));
      })() : null,
    },
  });
}, 200);

// GPU メモリ不足やドライバのリセットで WebGL が失われたら作り直す
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  console.error('[kaguya] WebGL コンテキストが失われました。再読み込みします');
  showMsg('描画が停止しました（GPU メモリ不足の可能性）。再読み込みします…');
  setTimeout(() => location.reload(), 1500);
});

// ------------------------------------------------------------------ boot
(async () => {
  settings = await api.getSettings();
  if (window.Live2DCubismCore && typeof Live2DCubismCore.Model?.prototype?.getRenderOrders !== 'function') {
    showMsg(`Cubism Core が古すぎます（v${coreVersion()}）。\n設定画面の「Cubism Core」から、Cubism 5 SDK for Web R5 以降の live2dcubismcore.min.js を選び直してください。`);
  } else if (!window.Live2DCubismCore) {
    showMsg('Cubism Core が設定されていません。\n設定画面の「Cubism Core」から、Live2D 公式サイトで入手した\nlive2dcubismcore.min.js を選んでください。');
  } else {
    try {
      const { Stage } = await import('./live2d/stage.ts');
      stage = new Stage(canvas);
      stage.onBeforeUpdate = onBeforeUpdate;
      GL_RENDERER = stage.renderer();
    } catch (e) {
      showMsg('描画の初期化に失敗しました\n' + (e?.message || e));
      console.error(e);
    }
  }
  const first = settings;
  applyChain = applyChain.then(async () => {
    await applySettings(first, null);
    appliedSettings = first;
  });
})();
