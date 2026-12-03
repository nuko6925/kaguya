// 設定ウィンドウ
import { rgbToCss, cssToRgb } from './vts.js';
const api = window.kaguya;
let modelInfo = null;
let settings = null;

const get = (obj, key) => key.split('.').reduce((o, k) => o?.[k], obj);
function patchOf(key, value) {
  const parts = key.split('.');
  const root = {};
  let o = root;
  parts.slice(0, -1).forEach((p) => { o = o[p] = {}; });
  o[parts.at(-1)] = value;
  return root;
}
const fmt = (v) => (typeof v === 'number' ? (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(2)) : '');

const inputs = [...document.querySelectorAll('[data-key]')];

function render() {
  for (const el of inputs) {
    if (document.activeElement === el && el.type !== 'checkbox') continue;
    const v = get(settings, el.dataset.key);
    if (el.type === 'checkbox') el.checked = !!v;
    else if (el.tagName === 'SELECT') {
      const sv = String(v ?? '');
      if (![...el.options].some((o) => o.value === sv) && sv) {
        el.add(new Option(`(接続されていないデバイス)`, sv));
      }
      el.value = sv;
    } else el.value = v;
    const out = el.parentElement.querySelector('output');
    if (out) out.textContent = fmt(Number(v));
  }
  document.getElementById('modelPath').textContent = settings.model.path || '（未設定）';
  const phoneSrc = settings.tracking.source === 'phone';
  document.querySelectorAll('.phoneOnly').forEach((e) => { e.style.display = phoneSrc ? '' : 'none'; });
  document.querySelectorAll('.camOnly').forEach((e) => { e.style.display = phoneSrc ? 'none' : ''; });
  renderMeshes();
  renderExpressions();
  renderIdle();
}

// ---------------------------------------------------------------- idle
function idleValue(kind) {
  const saved = settings?.idle?.[settings.model.path];
  if (saved && kind in saved) return saved[kind] || '';
  return modelInfo?.idleDefaults?.[kind] || '';
}
function renderIdle() {
  for (const [kind, id, none] of [['normal', 'idleNormal', 'モデル既定（Idle グループ）'], ['lost', 'idleLost', '通常と同じ']]) {
    const sel = document.getElementById(id);
    if (document.activeElement === sel) continue;
    sel.innerHTML = '';
    sel.add(new Option(none, ''));
    for (const m of modelInfo?.idleMotions || []) sel.add(new Option(m.name + (m.keys?.length ? `（${m.keys.join('+')}）` : ''), m.file));
    const v = idleValue(kind);
    if (v && ![...sel.options].some((o) => o.value === v)) sel.add(new Option(`${v}（見つからない）`, v));
    sel.value = v;
    sel.onchange = () => api.setIdle(kind, sel.value || null);
  }
}
// ---------------------------------------------------------------- expressions
function renderExpressions() {
  const box = document.getElementById('exprs');
  const list = modelInfo?.expressions || [];
  if (!list.length) { box.innerHTML = '<span class="hint">モデルに表情がありません</span>'; return; }
  const active = new Set(settings?.activeExpressions?.[settings.model.path] || []);
  box.innerHTML = '';
  for (const e of list) {
    const b = document.createElement('button');
    b.className = active.has(e.file) ? 'on' : '';
    b.textContent = e.name;
    if (e.keys?.length) { const sm = document.createElement('small'); sm.textContent = e.keys.join('+'); b.appendChild(sm); }
    b.title = e.file;
    b.onclick = () => api.toggleExpression(e.file);
    box.appendChild(b);
  }
}
document.getElementById('clearExpr').onclick = () => api.clearExpressions();
function renderHotkeys(hk) {
  const el = document.getElementById('hotkeyInfo');
  if (!hk?.length) { el.textContent = ''; return; }
  const ng = hk.filter((h) => !h.ok);
  el.textContent = `登録 ${hk.length - ng.length}/${hk.length} 件` + (ng.length ? `　登録できなかったもの: ${ng.map((h) => `${h.label}(${h.keys})`).join(', ')}` : '');
}
api.onHotkeys(renderHotkeys);

// ---------------------------------------------------------------- mesh colors
const meshRows = document.getElementById('meshRows');
function currentColors() { return (settings.meshColors?.[settings.model.path] || []).map((c) => ({ ...c })); }
function saveColors(list) {
  if (!settings.model.path) return;
  api.updateSettings({ meshColors: { [settings.model.path]: list } });
}
function renderMeshes() {
  if (meshRows.contains(document.activeElement)) return; // 色選択中は再描画しない
  const list = currentColors();
  meshRows.innerHTML = '';
  list.forEach((c, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input type="checkbox" ${c.enabled !== false ? 'checked' : ''}></td>
      <td class="id"></td>
      <td><input type="color" value="${rgbToCss(c.multiply)}"></td>
      <td><input type="color" value="${rgbToCss(c.screen)}"></td>
      <td><button title="削除">×</button></td>`;
    tr.querySelector('.id').textContent = c.id;
    const [en, mul, scr] = tr.querySelectorAll('input');
    en.onchange = () => { const l = currentColors(); l[i].enabled = en.checked; saveColors(l); };
    const live = (key, el) => () => { const l = currentColors(); l[i][key] = [...cssToRgb(el.value), l[i][key][3] ?? 1]; saveColors(l); };
    mul.oninput = live('multiply', mul);
    scr.oninput = live('screen', scr);
    tr.querySelector('.id').onclick = () => api.highlightMesh(c.id);
    tr.querySelector('button').onclick = () => { const l = currentColors(); l.splice(i, 1); saveColors(l); };
    meshRows.appendChild(tr);
  });
}
function fillMeshList() {
  const dl = document.getElementById('meshList');
  dl.innerHTML = '';
  for (const id of modelInfo?.drawables || []) dl.appendChild(new Option(id, id));
}
document.getElementById('meshAddBtn').onclick = () => {
  const inp = document.getElementById('meshAdd');
  const id = inp.value.trim();
  if (!id) return;
  if (modelInfo?.drawables && !modelInfo.drawables.includes(id)) { inp.setCustomValidity('このモデルに無い ID です'); inp.reportValidity(); return; }
  inp.setCustomValidity('');
  const l = currentColors();
  if (!l.some((c) => c.id === id)) l.push({ id, multiply: [1, 1, 1, 1], screen: [0, 0, 0, 1], enabled: true });
  saveColors(l);
  api.highlightMesh(id);
  inp.value = '';
};
document.getElementById('meshAdd').addEventListener('change', (e) => { if (e.target.value) api.highlightMesh(e.target.value.trim()); });
document.getElementById('reimportVts').onclick = () => api.reimportVts();
document.getElementById('clearColors').onclick = () => { if (confirm('このモデルのメッシュ色の設定をすべて消しますか？')) saveColors([]); };
api.onModelInfo((info) => { modelInfo = info; fillMeshList(); renderExpressions(); renderIdle(); });

for (const el of inputs) {
  const ev = el.type === 'range' ? 'input' : 'change';
  el.addEventListener(ev, () => {
    const key = el.dataset.key;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'range' || el.type === 'number' || el.dataset.type === 'number') v = Number(el.value);
    else v = el.value;
    const out = el.parentElement.querySelector('output');
    if (out) out.textContent = fmt(v);
    const patch = patchOf(key, v);
    if (key === 'tracking.width') patch.tracking.height = v >= 1280 ? 720 : 480;
    api.updateSettings(patch);
  });
}

document.getElementById('pickModel').onclick = () => api.pickModel();
document.getElementById('coreDownload').onclick = () => api.openCoreDownload();
document.getElementById('corePick').onclick = async () => { await api.pickCore(); refreshCore(); };
async function refreshCore() {
  const st = await api.coreStatus();
  document.getElementById('coreState').innerHTML = st.path
    ? `<span class="ok">設定済み</span>　${esc(st.path)}`
    : `<span class="ng">未設定</span>（コピー先: ${esc(st.userPath)}）`;
}
document.getElementById('resetModel').onclick = () => api.updateSettings({ model: { scale: 1, offsetX: 0, offsetY: 0 } });
document.getElementById('reload').onclick = () => api.reloadAvatar();
document.getElementById('relaunch').onclick = () => api.relaunch();
document.getElementById('openLog').onclick = () => api.openLog();
document.getElementById('center').onclick = () => api.centerWindow();
document.getElementById('debugFrame').onchange = (e) => api.setDebugFrame(e.target.checked);
document.getElementById('calibrate').onclick = () => api.calibrate();
document.getElementById('resetCal').onclick = () => {
  const zero = { calibration: { yaw: 0, pitch: 0, roll: 0 } };
  api.updateSettings(settings.tracking.source === 'phone' ? { phone: zero } : { tracking: zero });
};

async function fillDevices() {
  let ds = [];
  try { ds = await navigator.mediaDevices.enumerateDevices(); } catch { /* ignore */ }
  const fill = (sel, kind, label) => {
    const keep = sel.value;
    sel.innerHTML = '';
    sel.add(new Option('既定のデバイス', ''));
    ds.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
      .forEach((d, i) => sel.add(new Option(d.label || `${label} ${i + 1}`, d.deviceId)));
    sel.value = keep;
  };
  fill(document.getElementById('camSel'), 'videoinput', 'カメラ');
  fill(document.getElementById('micSel'), 'audioinput', 'マイク');
  if (settings) render();
}
navigator.mediaDevices.addEventListener?.('devicechange', fillDevices);

// ---------------------------------------------------------------- status
const statusEl = document.getElementById('status');
statusEl.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  e.preventDefault();
  if (a.dataset.tex != null) api.highlightTexture(Number(a.dataset.tex));
  else if (a.id === 'dumpLink') api.dumpDrawables();
});
const paramsEl = document.getElementById('params');
const micBar = document.getElementById('micBar');
const RANGES = { ParamAngleX: 30, ParamAngleY: 30, ParamAngleZ: 30, ParamBodyAngleX: 10, ParamBodyAngleY: 10, ParamBodyAngleZ: 10 };

function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
const yn = (b, y = 'OK', n = 'NG') => `<span class="${b ? 'ok' : 'ng'}">${b ? y : n}</span>`;

function phoneStatus(p) {
  if (p.error) return `<span class="ng">${esc(p.error)}</span>`;
  if (p.receiving) return `${yn(true, '受信中')}　${p.fps} fps（${esc(p.from || '')}）`;
  const lines = [`<span class="ng">データが届いていない</span>　要求 ${p.requests} 回 / 受信 ${p.packets} 件${p.badPackets ? `（解析失敗 ${p.badPackets}）` : ''}`];
  if (p.sameLan === false) lines.push(`<span class="ng">スマホの IP が PC と別のネットワークです</span>（PC: ${esc((p.localAddrs || []).join(', '))}）`);
  if (p.packets === 0) lines.push('確認: VTS アプリの「3rd Party PC Clients」/ スマホと PC が同じルーター / ファイアウォールで electron.exe が許可されているか');
  return lines.join('<br>');
}

api.onStatus((st) => {
  const t = st.tracking, m = st.mic;
  const raw = t.raw ? `yaw ${t.raw.yaw.toFixed(1)} / pitch ${t.raw.pitch.toFixed(1)} / roll ${t.raw.roll.toFixed(1)}` : '-';
  // マウスが乗っている間は書き換えない（リンクをクリックできるように）
  if (!statusEl.matches(':hover')) statusEl.innerHTML = [
    ['Cubism Core', yn(st.core, '読み込み済み', '未設定（上の「Cubism Core」から設定）') + (st.coreVersion ? `　v${st.coreVersion}` : '') + (st.coreCompat ? `　${esc(st.coreCompat)}` : '')],
    ['モデル', st.modelLoaded ? yn(true, '表示中') : st.modelError ? `<span class="ng">${esc(st.modelError)}</span>` : '-'],
    ['トラッキング', t.error ? `<span class="ng">${esc(t.error)}</span>` : t.running ? `${yn(t.face, '顔を検出', '顔なし')}　${t.fps} fps（${t.delegate}）` : '停止'],
    ...(st.phone?.running || st.phone?.error ? [['スマホ受信', phoneStatus(st.phone)]] : []),
    ...(t.phoneRot ? [['スマホの回転(生値)', `x ${t.phoneRot.x.toFixed(1)} / y ${t.phoneRot.y.toFixed(1)} / z ${t.phoneRot.z.toFixed(1)}`]] : []),
    ['頭部(生値)', raw],
    ['ウィンドウ', st.window ? `${st.window.bounds.x}, ${st.window.bounds.y}  ${st.window.bounds.width}x${st.window.bounds.height}  ${yn(st.window.onScreen, '画面内', '画面外')}${st.window.visible ? '' : ' (非表示)'}` : '-'],
    ['描画', st.render ? `${esc(st.render.gl)}<br>canvas ${st.render.canvas}` : '-'],
    ['テクスチャ', st.render?.textures ? st.render.textures.map((t) => {
      const head = t.error ? `<span class="ng">#${t.i} ${esc(t.error)}</span>` : `#${t.i} ${t.w}x${t.h}${t.scaled ? `<span class="ng">→${t.up[0]}x${t.up[1]}に縮小</span>` : ''}`;
      const u = t.use ? `　見えているメッシュ ${t.use.visible}/${t.use.meshes}（平均不透明度 ${t.use.meanOpacity.toFixed(2)}${t.use.blend ? `、特殊ブレンド ${t.use.blend}` : ''}）` : '';
      return `${head}${u}　<a href="#" data-tex="${t.i}">点滅</a>`;
    }).join('<br>') + `<br>上限 ${st.render.maxTexture}　<a href="#" id="dumpLink">メッシュの状態を書き出す</a>` : '-'],
    ['モデル矩形', st.render?.model ? `x ${st.render.model.x}, y ${st.render.model.y}, ${st.render.model.w}x${st.render.model.h}  scale ${st.render.model.scale}` + (st.render.natural ? `<br>natural ${Math.round(st.render.natural.w)}x${Math.round(st.render.natural.h)}` : '') : '-'],
    ['メッシュ色', st.colors ? esc([st.colors.source, st.colors.applied != null ? `${st.colors.applied} 件適用` : '', st.colors.missing?.length ? `見つからない ID: ${st.colors.missing.join(', ')}` : ''].filter(Boolean).join(' / ')) : '-'],
    ['待機モーション', st.idle ? (st.idle.error ? `<span class="ng">${esc(st.idle.error)}</span>` : esc(st.idle.file || 'モデル既定')) : '-'],
    ['マイク', m.error ? `<span class="ng">${esc(m.error)}</span>` : m.running ? `${m.db} dB` : '停止'],
  ].map(([k, v]) => `<div>${k}</div><div>${v}</div>`).join('');
  document.getElementById('colorSource').textContent = st.colors?.source ? `取り込み元: ${st.colors.source}` : '';
  micBar.style.width = `${Math.round((m.level || 0) * 100)}%`;

  paramsEl.innerHTML = Object.entries(st.params).map(([k, v]) => {
    const r = RANGES[k] ?? 1;
    const signed = r !== 1 || /Ball|Brow|Form/.test(k);
    const pct = signed ? ((v / r) + 1) * 50 : v * 100;
    return `<div>${k}</div><div class="bar"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(0)}%"></i></div><div>${v.toFixed(2)}</div>`;
  }).join('');
});

api.onSettings((s) => { settings = s; render(); });

(async () => {
  settings = await api.getSettings();
  refreshCore();
  modelInfo = await api.getModelInfo();
  fillMeshList();
  renderHotkeys(await api.getHotkeys());
  await fillDevices();
  render();
})();
