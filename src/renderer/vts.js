// VTube Studio の *.vtube.json から設定を取り出す

/** "RRGGBBAA" → [r, g, b, a] (0..1) */
export function hexToRgba(hex) {
  const h = String(hex || '').trim().replace(/^#/, '');
  const v = (i) => {
    const n = parseInt(h.slice(i, i + 2), 16);
    return Number.isFinite(n) ? n / 255 : 1;
  };
  return [v(0), v(2), v(4), h.length >= 8 ? v(6) : 1];
}

/** [r, g, b] (0..1) → "#rrggbb" */
export function rgbToCss(c) {
  return '#' + c.slice(0, 3).map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('');
}

/** "#rrggbb" → [r, g, b] */
export function cssToRgb(s) {
  const h = s.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

/**
 * ArtMeshDetails.ArtMeshMultiplyAndScreenColors
 *   [{ "ID": "ArtMesh18", "Value": "FFFFFFFF|BDBDBDFF" }, ...]
 *   Value = 乗算色(RRGGBBAA) | スクリーン色(RRGGBBAA)
 */
export function parseVtsColors(vts) {
  const arr = vts?.ArtMeshDetails?.ArtMeshMultiplyAndScreenColors;
  if (!Array.isArray(arr)) return [];
  const out = [];
  for (const e of arr) {
    if (!e?.ID || typeof e.Value !== 'string') continue;
    const [mul, scr] = e.Value.split('|');
    out.push({ id: e.ID, multiply: hexToRgba(mul), screen: hexToRgba(scr ?? '000000FF'), enabled: true });
  }
  return out;
}
