// 表情 (*.exp3.json) を VTube Studio と同じく「トグル・複数同時」で重ねるレイヤー
import { resolveModelFile, baseName } from './paths.js';

const DEFAULT_FADE = 0.5; // 秒（exp3.json に指定が無いとき）

/**
 * exp3.json → { params: [{id, value, blend}], fadeIn, fadeOut }
 * Blend: "Add" | "Multiply" | "Overwrite"（省略時 Add）
 */
export function parseExp3(json) {
  const params = [];
  for (const p of json?.Parameters || []) {
    if (!p?.Id || typeof p.Value !== 'number') continue;
    params.push({ id: p.Id, value: p.Value, blend: p.Blend || 'Add' });
  }
  const f = (v) => (typeof v === 'number' && v >= 0 ? v : DEFAULT_FADE);
  return { params, fadeIn: f(json?.FadeInTime), fadeOut: f(json?.FadeOutTime) };
}

/** 1 パラメータに表情を weight で適用した値 */
export function blendValue(cur, p, w) {
  switch (p.blend) {
    case 'Multiply': return cur * (1 + (p.value - 1) * w);
    case 'Overwrite': return cur + (p.value - cur) * w;
    default: return cur + p.value * w;
  }
}

/**
 * VTS の ToggleExpression ホットキー・model3.json の Expressions・フォルダ内の *.exp3.json をまとめた一覧を作る
 * @param folderFiles モデルフォルダ内の *.exp3.json（相対パス、サブフォルダ含む）
 * @returns [{ file, name, keys, global, active }]
 */
export function collectExpressions(model3List, vtsJson, folderFiles = null) {
  const out = new Map();
  const stem = (f) => baseName(f).replace(/\.exp3\.json$/i, '');
  for (const h of vtsJson?.Hotkeys || []) {
    if (h?.Action !== 'ToggleExpression' || !h.File) continue;
    const file = resolveModelFile(h.File, folderFiles);
    if (out.has(file)) continue;
    const keys = [h.Triggers?.Trigger1, h.Triggers?.Trigger2, h.Triggers?.Trigger3].filter(Boolean);
    out.set(file, { file, name: h.Name || stem(file), keys, global: h.IsGlobal !== false, active: h.IsActive !== false });
  }
  for (const e of model3List || []) {
    const file = resolveModelFile(e.file, folderFiles);
    if (!out.has(file)) out.set(file, { file, name: e.name || stem(file), keys: [], global: false, active: true });
  }
  // ホットキーにも model3.json にも無いが、フォルダにある表情（VTS と同じく一覧に出す）
  for (const f of folderFiles || []) {
    if (!out.has(f)) out.set(f, { file: f, name: stem(f), keys: [], global: false, active: true });
  }
  return [...out.values()];
}

/** VTS の「全表情解除」ホットキー */
export function collectSpecialHotkeys(vtsJson) {
  const out = [];
  for (const h of vtsJson?.Hotkeys || []) {
    if (h?.Action !== 'RemoveAllExpressions') continue;
    const keys = [h.Triggers?.Trigger1, h.Triggers?.Trigger2, h.Triggers?.Trigger3].filter(Boolean);
    if (keys.length) out.push({ action: 'clear', keys, active: h.IsActive !== false });
  }
  return out;
}

export class ExpressionLayer {
  constructor() {
    /** file → { params, fadeIn, fadeOut, weight } */
    this.items = new Map();
    this.activeSet = new Set();
  }

  async load(list, fetchJson) {
    this.items.clear();
    for (const e of list) {
      try {
        const def = parseExp3(await fetchJson(e.file));
        this.items.set(e.file, { ...def, weight: 0 });
      } catch (err) {
        console.warn('expression load failed', e.file, err);
      }
    }
  }

  setActive(files) {
    this.activeSet = new Set(files || []);
  }

  /** onHook から毎フレーム呼ぶ */
  apply(model, dt) {
    for (const [file, it] of this.items) {
      const on = this.activeSet.has(file);
      const fade = on ? it.fadeIn : it.fadeOut;
      const step = fade > 0 ? dt / fade : 1;
      it.weight = on ? Math.min(1, it.weight + step) : Math.max(0, it.weight - step);
      if (it.weight <= 0) continue;
      // Cubism と同じくイージングを掛ける
      const w = 0.5 - 0.5 * Math.cos(it.weight * Math.PI);
      for (const p of it.params) model.setParam(p.id, blendValue(model.getParam(p.id), p, w));
    }
  }
}
