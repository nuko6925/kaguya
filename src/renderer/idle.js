// 待機モーション (VTS の ChangeIdleAnimation / IdleAnimation 相当)
import { resolveModelFile } from './paths.js';

const baseName = (f) => f.split('/').pop().replace(/\.motion3\.json$/i, '');

/**
 * 待機モーション候補の一覧
 * @param model3Motions [{group, file}]  model3.json の Motions
 * @param folderMotions [file]           モデルフォルダ内の *.motion3.json（相対パス）
 * @param vts                            *.vtube.json の中身
 * @returns [{ file, name, keys, hotkey }]
 */
export function collectIdleMotions(model3Motions, folderMotions, vts) {
  const out = new Map();
  // VTS はサブフォルダのファイルもファイル名だけで記録するので、実ファイルに解決する
  const norm = (f) => resolveModelFile(f, folderMotions || null);
  for (const h of vts?.Hotkeys || []) {
    if (h?.Action !== 'ChangeIdleAnimation' || !h.File) continue;
    const keys = [h.Triggers?.Trigger1, h.Triggers?.Trigger2, h.Triggers?.Trigger3].filter(Boolean);
    const file = norm(h.File);
    out.set(file, { file, name: h.Name || baseName(file), keys, hotkey: true, active: h.IsActive !== false });
  }
  for (const f of [vts?.FileReferences?.IdleAnimation, vts?.FileReferences?.IdleAnimationWhenTrackingLost]) {
    if (f && !out.has(norm(f))) out.set(norm(f), { file: norm(f), name: baseName(f), keys: [], hotkey: false, active: true });
  }
  for (const m of model3Motions || []) {
    const file = norm(m.file);
    if (!out.has(file)) out.set(file, { file, name: `${m.group}: ${baseName(file)}`, keys: [], hotkey: false, active: true });
  }
  for (const f of folderMotions || []) {
    const file = norm(f);
    if (!out.has(file)) out.set(file, { file, name: baseName(file), keys: [], hotkey: false, active: true });
  }
  return [...out.values()];
}

/** VTS 側で設定されている既定の待機モーション */
export function vtsIdleDefaults(vts, folderMotions = null) {
  const n = (f) => (f ? resolveModelFile(f, folderMotions) : null);
  return { normal: n(vts?.FileReferences?.IdleAnimation), lost: n(vts?.FileReferences?.IdleAnimationWhenTrackingLost) };
}

/**
 * 実際に流す待機モーション
 * @param saved   settings.idle[path] ({ normal?, lost? } / undefined = 未設定 → VTS 既定)
 * @param faceLost 顔をロストしているか
 */
export function resolveIdle(saved, defaults, faceLost) {
  const normal = saved && 'normal' in saved ? saved.normal : defaults?.normal ?? null;
  const lost = saved && 'lost' in saved ? saved.lost : defaults?.lost ?? null;
  return (faceLost && lost) || normal || null;
}
