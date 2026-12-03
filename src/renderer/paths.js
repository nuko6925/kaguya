// モデルフォルダ内のファイル参照の解決

/** "a\\b.exp3.json" → "a/b.exp3.json" */
export const normPath = (f) => String(f || '').replace(/\\/g, '/').replace(/^\.\//, '');
export const baseName = (f) => normPath(f).split('/').pop();

/**
 * 参照パスを実在するファイルに解決する。
 * VTube Studio はサブフォルダにあるファイルもファイル名だけで記録するため、
 * そのままのパスが無ければファイル名（大文字小文字無視）で探す。
 * @param ref 参照パス
 * @param files モデルフォルダ内の実ファイル（相対パス）。null なら解決せずそのまま返す
 */
export function resolveModelFile(ref, files) {
  const r = normPath(ref);
  if (!files) return r;
  if (files.includes(r)) return r;
  const lower = r.toLowerCase();
  const exact = files.find((f) => f.toLowerCase() === lower);
  if (exact) return exact;
  const b = baseName(r).toLowerCase();
  const hits = files.filter((f) => baseName(f).toLowerCase() === b);
  if (hits.length) return hits.sort((x, y) => x.split('/').length - y.split('/').length)[0]; // 浅い方を優先
  return r;
}
