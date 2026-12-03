'use strict';
const {
  app, BrowserWindow, ipcMain, protocol, net, screen, Menu, Tray, dialog,
  nativeImage, session, shell, globalShortcut,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const DEFAULTS = require('./defaults');
const { toAccelerator } = require('./accel');
const { PhoneReceiver } = require('./phone');

const ROOT = path.join(__dirname, '..', '..');
const APP_NAME = 'Kaguya';

// ---------------------------------------------------------------- log
const LOG_FILE = () => path.join(app.getPath('userData'), 'kaguya.log');
let logReady = false;
function log(...a) {
  const line = `[${new Date().toISOString()}] ${a.map((x) => (typeof x === 'string' ? x : (() => { try { return JSON.stringify(x); } catch { return String(x); } })())).join(' ')}`;
  console.log(line);
  try {
    if (!logReady) { fs.mkdirSync(path.dirname(LOG_FILE()), { recursive: true }); fs.writeFileSync(LOG_FILE(), ''); logReady = true; }
    fs.appendFileSync(LOG_FILE(), line + '\n');
  } catch { /* ignore */ }
}
process.on('uncaughtException', (e) => log('uncaughtException', e?.stack || String(e)));
process.on('unhandledRejection', (e) => log('unhandledRejection', e?.stack || String(e)));

// ---------------------------------------------------------------- settings
const SETTINGS_FILE = () => path.join(app.getPath('userData'), 'settings.json');

function isObj(v) { return v && typeof v === 'object' && !Array.isArray(v); }
function deepMerge(base, patch) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  for (const [k, v] of Object.entries(patch || {})) {
    out[k] = isObj(v) && isObj(base?.[k]) ? deepMerge(base[k], v) : v;
  }
  return out;
}

let settings = structuredClone(DEFAULTS);
function loadSettings() {
  try {
    const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE(), 'utf8'));
    settings = deepMerge(DEFAULTS, raw);
  } catch (e) {
    if (e.code !== 'ENOENT') log('settings load failed', String(e));
    settings = structuredClone(DEFAULTS);
  }
}
function saveSettingsNow() {
  clearTimeout(saveTimer);
  try {
    fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
    fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2));
  } catch (e) { log('settings save failed', String(e)); }
}
let saveTimer = null;
function saveSettingsSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      fs.mkdirSync(path.dirname(SETTINGS_FILE()), { recursive: true });
      fs.writeFileSync(SETTINGS_FILE(), JSON.stringify(settings, null, 2));
    } catch (e) { console.error('settings save failed', e); }
  }, 300);
}

// ---------------------------------------------------------------- phone tracking
const phone = new PhoneReceiver((frame) => {
  if (avatarWin && !avatarWin.isDestroyed()) avatarWin.webContents.send('phone-frame', frame);
}, (...a) => log(...a));
let phoneCfgKey = null;
function applyPhone() {
  const on = settings.tracking.enabled && settings.tracking.source === 'phone';
  const p = settings.phone;
  const key = on ? JSON.stringify([p.protocol, p.ip, p.localPort]) : null;
  if (key === phoneCfgKey) return;
  phoneCfgKey = key;
  if (on) phone.start(p); else phone.stop();
}

function updateSettings(patch) {
  const prev = settings;
  settings = deepMerge(settings, patch);
  saveSettingsSoon();
  applyPhone();
  applyWindowSettings(prev);
  if (prev.hotkeys?.enabled !== settings.hotkeys?.enabled) registerHotkeys();
  broadcast('settings', settings);
  rebuildTrayMenu();
}

// ---------------------------------------------------------------- protocols
// app://app/<相対パス>  → アプリ同梱ファイル
// model://m/<絶対パス>   → 選択中モデルのフォルダ配下だけ
protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'model', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const APP_ALLOWED = ['dist', 'src/renderer', 'assets', 'vendor'];
const CORS = { 'Access-Control-Allow-Origin': '*' };

// Cubism Core は Live2D の規約によりアプリに同梱しない。
// 利用者が公式サイトから入手したものを設定フォルダにコピーして使う（開発時は vendor/ も見る）。
const CORE_NAME = 'live2dcubismcore.min.js';
const CORE_DOWNLOAD_URL = 'https://www.live2d.com/sdk/download/web/';
const userCorePath = () => path.join(app.getPath('userData'), 'vendor', CORE_NAME);
function cubismCoreCandidates() {
  const list = [userCorePath()];
  if (!app.isPackaged) list.push(path.join(ROOT, 'vendor', CORE_NAME));
  return list;
}
function findCore() { return cubismCoreCandidates().find((p) => fs.existsSync(p)) || null; }

/** 選ばれたファイルが Cubism Core らしいか（中身で判定） */
function validateCoreFile(file) {
  const st = fs.statSync(file);
  if (st.size < 20 * 1024 || st.size > 20 * 1024 * 1024) return 'ファイルサイズが Cubism Core のものではありません';
  const head = fs.readFileSync(file, 'utf8');
  if (!head.includes('Live2DCubismCore')) return 'Cubism Core（live2dcubismcore.min.js）ではないようです';
  if (!head.includes('getRenderOrders')) return 'Cubism Core が古いバージョンです。Cubism 5 SDK for Web R5 以降を使ってください';
  return null;
}

async function pickCore() {
  const r = await dialog.showOpenDialog(settingsWin ?? avatarWin, {
    title: 'Cubism SDK for Web の Core/live2dcubismcore.min.js を選択',
    filters: [{ name: 'Cubism Core (live2dcubismcore.min.js)', extensions: ['js'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const src = r.filePaths[0];
  const err = validateCoreFile(src);
  if (err) { dialog.showErrorBox(APP_NAME, err); return { ok: false, error: err }; }
  fs.mkdirSync(path.dirname(userCorePath()), { recursive: true });
  fs.copyFileSync(src, userCorePath());
  log('cubism core installed', { from: src, to: userCorePath() });
  avatarWin?.webContents.reload();
  return { ok: true, path: userCorePath() };
}

function notFound(what) {
  if (what) log('404', what);
  return new Response('not found', { status: 404, headers: CORS });
}

function isInside(child, parent) {
  const rel = path.relative(parent, child);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function serveFile(file) {
  const res = await net.fetch(pathToFileURL(file).toString());
  const headers = new Headers(res.headers);
  headers.set('Access-Control-Allow-Origin', '*');
  if (file.endsWith('.wasm')) headers.set('Content-Type', 'application/wasm');
  if (file.endsWith('.js') || file.endsWith('.mjs')) headers.set('Content-Type', 'text/javascript');
  return new Response(res.body, { status: res.status, headers });
}

function registerProtocols() {
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    const rel = decodeURIComponent(u.pathname).replace(/^\/+/, '');
    if (rel === 'vendor/live2dcubismcore.min.js') {
      const hit = findCore();
      return hit ? serveFile(hit) : notFound('cubism core (searched: ' + cubismCoreCandidates().join(' | ') + ')');
    }
    if (!APP_ALLOWED.some((a) => rel === a || rel.startsWith(a + '/'))) return notFound(req.url);
    const file = path.normalize(path.join(ROOT, rel));
    if (!isInside(file, ROOT) || !fs.existsSync(file)) return notFound(req.url);
    return serveFile(file);
  });

  protocol.handle('model', async (req) => {
    const mp = settings.model.path;
    if (!mp) return notFound('model (no path set) ' + req.url);
    const u = new URL(req.url);
    const file = path.normalize(decodeURIComponent(u.pathname).slice(1)); // 先頭の / を1つだけ除く (C:/… or /home/…)
    if (!isInside(file, path.dirname(path.normalize(mp)))) return notFound('model outside dir ' + file);
    if (!fs.existsSync(file)) return notFound('model file ' + file);
    return serveFile(file);
  });
}

// ---------------------------------------------------------------- windows
let avatarWin = null;
let settingsWin = null;
let tray = null;
let debugFrame = false;

function broadcast(ch, data) {
  for (const w of [avatarWin, settingsWin]) if (w && !w.isDestroyed()) w.webContents.send(ch, data);
}

function createAvatarWindow() {
  const s = settings.window;
  const wa = screen.getPrimaryDisplay().workArea;
  let x = s.x ?? wa.x + wa.width - s.width - 40;
  let y = s.y ?? wa.y + wa.height - s.height;
  // 保存位置がどのモニタにも掛かっていなければプライマリへ戻す
  if (!visibleOnSomeDisplay({ x, y, width: s.width, height: s.height })) {
    x = wa.x + Math.round((wa.width - s.width) / 2);
    y = wa.y + Math.max(0, Math.round((wa.height - s.height) / 2));
  }
  avatarWin = new BrowserWindow({
    x, y, width: s.width, height: s.height,
    transparent: s.transparent,
    frame: false,
    hasShadow: false,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: s.alwaysOnTop,
    backgroundColor: s.transparent ? '#00000000' : '#26262e',
    title: APP_NAME,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  if (s.alwaysOnTop) avatarWin.setAlwaysOnTop(true, 'screen-saver');
  avatarWin.loadURL('app://app/src/renderer/avatar.html');
  avatarWin.once('ready-to-show', () => log('avatar ready-to-show', avatarWin.getBounds()));
  log('avatar window created', { x, y, width: s.width, height: s.height, transparent: s.transparent, alwaysOnTop: s.alwaysOnTop });
  avatarWin.on('moved', () => {
    if (dragTimer) return;
    const [nx, ny] = avatarWin.getPosition();
    updateSettings({ window: { x: nx, y: ny } });
  });
  avatarWin.on('closed', () => { avatarWin = null; });
  // 最初はクリックを通す（不透明部分に乗ったらレンダラ側で解除する）
  avatarWin.setIgnoreMouseEvents(settings.window.clickThrough, { forward: true });
}

function visibleOnSomeDisplay(b) {
  return screen.getAllDisplays().some(({ workArea: a }) => {
    const ix = Math.min(b.x + b.width, a.x + a.width) - Math.max(b.x, a.x);
    const iy = Math.min(b.y + b.height, a.y + a.height) - Math.max(b.y, a.y);
    return ix >= 80 && iy >= 80;
  });
}

function centerAvatarWindow() {
  if (!avatarWin) return;
  const wa = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const { width, height } = settings.window;
  const x = wa.x + Math.round((wa.width - width) / 2);
  const y = wa.y + Math.max(0, Math.round((wa.height - height) / 2));
  avatarWin.setBounds({ x, y, width, height });
  avatarWin.showInactive();
  updateSettings({ window: { x, y } });
}

function applyWindowSettings(prev) {
  if (!avatarWin || avatarWin.isDestroyed()) return;
  const s = settings.window, p = prev.window;
  if (s.width !== p.width || s.height !== p.height) {
    const [x, y] = avatarWin.getPosition();
    avatarWin.setBounds({ x, y, width: s.width, height: s.height });
  }
  if (s.alwaysOnTop !== p.alwaysOnTop) avatarWin.setAlwaysOnTop(s.alwaysOnTop, 'screen-saver');
  if (s.clickThrough !== p.clickThrough && !s.clickThrough) avatarWin.setIgnoreMouseEvents(false);
}

function openSettingsWindow() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 560, height: 820, title: `${APP_NAME} ${app.getVersion()} 設定`,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  settingsWin.loadURL('app://app/src/renderer/settings.html');
  settingsWin.on('page-title-updated', (e) => e.preventDefault());
  settingsWin.on('closed', () => { settingsWin = null; });
}

async function pickModel() {
  const r = await dialog.showOpenDialog(settingsWin ?? avatarWin, {
    title: 'Live2D モデル (.model3.json) を選択',
    // Windows では 'model3.json' が "*.model3.json" になり、他の JSON は出ない
    filters: [{ name: 'Live2D モデル (*.model3.json)', extensions: ['model3.json'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const p = r.filePaths[0];
  if (!p.toLowerCase().endsWith('.model3.json')) {
    dialog.showErrorBox(APP_NAME, '*.model3.json を選んでください（Cubism 3 以降のモデル）。');
    return null;
  }
  updateSettings({ model: { path: p, scale: 1, offsetX: 0, offsetY: 0 } });
  return p;
}

// ---------------------------------------------------------------- drag
let dragTimer = null;
function startWindowDrag() {
  if (!avatarWin || settings.window.lockPosition) return;
  stopWindowDrag();
  const start = screen.getCursorScreenPoint();
  const b = avatarWin.getBounds();
  dragTimer = setInterval(() => {
    if (!avatarWin || avatarWin.isDestroyed()) return stopWindowDrag();
    const c = screen.getCursorScreenPoint();
    // setPosition だと DPI の違うモニタ間でサイズが変わることがあるので setBounds
    avatarWin.setBounds({ x: b.x + c.x - start.x, y: b.y + c.y - start.y, width: b.width, height: b.height });
  }, 8);
}
function stopWindowDrag() {
  if (!dragTimer) return;
  clearInterval(dragTimer);
  dragTimer = null;
  if (avatarWin && !avatarWin.isDestroyed()) {
    const [x, y] = avatarWin.getPosition();
    updateSettings({ window: { x, y } });
  }
}

// ---------------------------------------------------------------- menus
function menuTemplate() {
  const w = settings.window;
  return [
    { label: '設定…', click: openSettingsWindow },
    { label: 'モデルを選択…', click: pickModel },
    { label: '正面をキャリブレーション', click: () => avatarWin?.webContents.send('calibrate') },
    { type: 'separator' },
    {
      label: '表情',
      enabled: !!lastModelInfo?.expressions?.length,
      submenu: [
        ...(lastModelInfo?.expressions || []).map((e) => ({
          label: e.name + (e.keys?.length ? `\t${e.keys.join('+')}` : ''),
          type: 'checkbox',
          checked: activeExpressions().includes(e.file),
          click: () => toggleExpression(e.file),
        })),
        { type: 'separator' },
        { label: 'すべて解除', click: () => setActiveExpressions([]) },
      ],
    },
    {
      label: '待機モーション',
      enabled: !!lastModelInfo,
      submenu: [
        { label: 'モデル既定（Idle グループ）', type: 'radio', checked: !idleSetting('normal'), click: () => setIdle('normal', null) },
        ...(lastModelInfo?.idleMotions || []).map((m) => ({
          label: m.name + (m.keys?.length ? `\t${m.keys.join('+')}` : ''),
          type: 'radio',
          checked: idleSetting('normal') === m.file,
          click: () => setIdle('normal', m.file),
        })),
      ],
    },
    { type: 'separator' },
    { label: 'トラッキング', type: 'checkbox', checked: settings.tracking.enabled, click: (i) => updateSettings({ tracking: { enabled: i.checked } }) },
    { label: 'リップシンク', type: 'checkbox', checked: settings.lipsync.enabled, click: (i) => updateSettings({ lipsync: { enabled: i.checked } }) },
    { label: '鏡写し', type: 'checkbox', checked: settings.tracking.mirror, click: (i) => updateSettings({ tracking: { mirror: i.checked } }) },
    { type: 'separator' },
    { label: '常に最前面', type: 'checkbox', checked: w.alwaysOnTop, click: (i) => updateSettings({ window: { alwaysOnTop: i.checked } }) },
    { label: '透明部分のクリックを通す', type: 'checkbox', checked: w.clickThrough, click: (i) => updateSettings({ window: { clickThrough: i.checked } }) },
    { label: '位置をロック', type: 'checkbox', checked: w.lockPosition, click: (i) => updateSettings({ window: { lockPosition: i.checked } }) },
    { label: 'ウィンドウを画面中央へ', click: centerAvatarWindow },
    { label: 'デバッグ枠を表示', type: 'checkbox', checked: debugFrame, click: (i) => { debugFrame = i.checked; avatarWin?.webContents.send('debug-frame', debugFrame); } },
    { label: '大きさ・位置をリセット', click: () => updateSettings({ model: { scale: 1, offsetX: 0, offsetY: 0 } }) },
    { type: 'separator' },
    { label: '再読み込み', click: () => avatarWin?.webContents.reload() },
    { label: '開発者ツール', click: () => avatarWin?.webContents.openDevTools({ mode: 'detach' }) },
    { label: 'ログを開く', click: () => shell.openPath(LOG_FILE()) },
    { label: 'メッシュの状態を書き出す（診断用）', click: () => avatarWin?.webContents.send('dump-drawables') },
    { label: '設定フォルダを開く', click: () => shell.openPath(app.getPath('userData')) },
    { type: 'separator' },
    { label: '終了', click: () => app.quit() },
  ];
}

function rebuildTrayMenu() {
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));
}

function createTray() {
  const icon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 16, height: 16 }));
  tray.setToolTip(APP_NAME);
  tray.on('click', () => { avatarWin?.show(); });
  tray.on('double-click', openSettingsWindow);
  rebuildTrayMenu();
}

// ---------------------------------------------------------------- IPC
ipcMain.handle('get-settings', () => settings);
ipcMain.handle('get-defaults', () => DEFAULTS);
ipcMain.handle('pick-model', pickModel);
ipcMain.on('update-settings', (_e, patch) => updateSettings(patch));
ipcMain.on('set-ignore-mouse', (e, ignore) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  if (!w) return;
  if (ignore && settings.window.clickThrough) w.setIgnoreMouseEvents(true, { forward: true });
  else w.setIgnoreMouseEvents(false);
});
ipcMain.on('drag-start', startWindowDrag);
ipcMain.on('drag-end', stopWindowDrag);
ipcMain.on('context-menu', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender);
  Menu.buildFromTemplate(menuTemplate()).popup({ window: w });
});
ipcMain.on('status', (_e, st) => {
  st.phone = phone.status();
  if (avatarWin && !avatarWin.isDestroyed()) {
    st.window = { bounds: avatarWin.getBounds(), visible: avatarWin.isVisible(), onScreen: visibleOnSomeDisplay(avatarWin.getBounds()) };
  }
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('status', st);
});
ipcMain.on('calibrate', () => avatarWin?.webContents.send('calibrate'));
ipcMain.on('open-settings', openSettingsWindow);
ipcMain.on('center-window', centerAvatarWindow);
ipcMain.handle('core-status', () => ({ path: findCore(), userPath: userCorePath(), downloadUrl: CORE_DOWNLOAD_URL }));
ipcMain.handle('pick-core', pickCore);
ipcMain.on('open-core-download', () => shell.openExternal(CORE_DOWNLOAD_URL));

// ---- VTube Studio 設定の読み込み（モデルと同じフォルダの *.vtube.json）
ipcMain.handle('read-vtube-json', (_e, modelPath) => {
  try {
    if (!modelPath || modelPath !== settings.model.path) return null;
    const dir = path.dirname(modelPath);
    const base = path.basename(modelPath);
    const cands = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.vtube.json'));
    const parsed = [];
    for (const f of cands) {
      try {
        const txt = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '');
        parsed.push({ file: f, json: JSON.parse(txt) });
      } catch (e) { log('vtube.json parse failed', f, String(e)); }
    }
    const hit = parsed.find((p) => p.json?.FileReferences?.Model === base) ?? (parsed.length === 1 ? parsed[0] : null);
    log('vtube.json', { dir, candidates: cands, picked: hit?.file ?? null });
    return hit;
  } catch (e) {
    log('read-vtube-json failed', String(e));
    return null;
  }
});

// ---- 表情
function activeExpressions() {
  return settings.activeExpressions?.[settings.model.path] || [];
}
function setActiveExpressions(list) {
  if (!settings.model.path) return;
  updateSettings({ activeExpressions: { [settings.model.path]: list } });
}
function toggleExpression(file) {
  const cur = activeExpressions();
  setActiveExpressions(cur.includes(file) ? cur.filter((f) => f !== file) : [...cur, file]);
}
ipcMain.on('toggle-expression', (_e, file) => toggleExpression(file));

// ---- 待機モーション
function idleSetting(kind) {
  const saved = settings.idle?.[settings.model.path];
  if (saved && kind in saved) return saved[kind];
  return lastModelInfo?.idleDefaults?.[kind] ?? null;
}
function setIdle(kind, file) {
  if (!settings.model.path || !['normal', 'lost'].includes(kind)) return;
  updateSettings({ idle: { [settings.model.path]: { [kind]: file || null } } });
}
function toggleIdle(file) { setIdle('normal', idleSetting('normal') === file ? null : file); }
ipcMain.on('set-idle', (_e, kind, file) => setIdle(kind, file));
/** モデルフォルダ以下（3 階層まで）の、指定した拡張子のファイルを相対パスで返す */
function listModelFiles(modelPath, suffix) {
  if (!modelPath || modelPath !== settings.model.path) return [];
  const root = path.dirname(modelPath);
  const out = [];
  const walk = (dir, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (out.length > 1000) return;
      const p = path.join(dir, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && e.name.toLowerCase().endsWith(suffix)) out.push(path.relative(root, p).split(path.sep).join('/'));
    }
  };
  walk(root, 0);
  return out;
}
ipcMain.handle('list-motions', (_e, modelPath) => listModelFiles(modelPath, '.motion3.json'));
ipcMain.handle('list-expressions', (_e, modelPath) => listModelFiles(modelPath, '.exp3.json'));
ipcMain.on('clear-expressions', () => setActiveExpressions([]));

let registeredHotkeys = [];
function registerHotkeys() {
  globalShortcut.unregisterAll();
  registeredHotkeys = [];
  if (!settings.hotkeys.enabled || !lastModelInfo) return;
  const entries = [
    ...(lastModelInfo.expressions || []).filter((e) => e.active && e.keys?.length).map((e) => ({ keys: e.keys, label: e.name, fn: () => toggleExpression(e.file) })),
    ...(lastModelInfo.idleMotions || []).filter((m) => m.hotkey && m.active && m.keys?.length).map((m) => ({ keys: m.keys, label: `待機: ${m.name}`, fn: () => toggleIdle(m.file) })),
    ...(lastModelInfo.specialHotkeys || []).filter((h) => h.active && h.action === 'clear').map((h) => ({ keys: h.keys, label: '表情をすべて解除', fn: () => setActiveExpressions([]) })),
  ];
  for (const e of entries) {
    const acc = toAccelerator(e.keys);
    let ok = false;
    if (acc) { try { ok = globalShortcut.register(acc, e.fn); } catch { ok = false; } }
    registeredHotkeys.push({ label: e.label, keys: e.keys.join('+'), accelerator: acc, ok });
  }
  log('hotkeys', registeredHotkeys);
  broadcast('hotkeys', registeredHotkeys);
}
ipcMain.handle('get-hotkeys', () => registeredHotkeys);

// ---- 設定ウィンドウ ⇔ 本体の中継
let lastModelInfo = null;
ipcMain.on('model-info', (_e, info) => {
  lastModelInfo = info;
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.webContents.send('model-info', info);
  registerHotkeys();
  rebuildTrayMenu();
});
ipcMain.handle('get-model-info', () => lastModelInfo);
ipcMain.on('highlight-mesh', (_e, id) => avatarWin?.webContents.send('highlight-mesh', id));
ipcMain.on('reimport-vts', () => avatarWin?.webContents.send('reimport-vts'));
ipcMain.on('highlight-texture', (_e, t) => avatarWin?.webContents.send('highlight-texture', t));
ipcMain.on('dump-drawables', () => avatarWin?.webContents.send('dump-drawables'));
ipcMain.on('save-dump', (_e, data) => {
  try {
    const file = path.join(app.getPath('userData'), `drawables-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(data, null, 1));
    log('drawables dumped', file);
    shell.showItemInFolder(file);
  } catch (e) { log('dump failed', String(e)); }
});
ipcMain.on('relaunch', () => { saveSettingsNow(); app.relaunch(); app.exit(0); });
ipcMain.on('open-log', () => shell.openPath(LOG_FILE()));
ipcMain.on('debug-frame', (_e, v) => { debugFrame = !!v; avatarWin?.webContents.send('debug-frame', debugFrame); rebuildTrayMenu(); });
ipcMain.on('reload-avatar', () => avatarWin?.webContents.reload());

// ---------------------------------------------------------------- app
// HW アクセラレーション設定は ready 前に読む必要がある
loadSettings();
if (!settings.app.hardwareAcceleration) app.disableHardwareAcceleration();

if (!app.requestSingleInstanceLock()) {
  console.log('既に Kaguya が起動しています（タスクトレイを確認するか、タスクマネージャーで electron.exe を終了してください）');
  app.quit();
} else {
  app.on('second-instance', () => {
    log('second-instance');
    openSettingsWindow();
    if (avatarWin && !visibleOnSomeDisplay(avatarWin.getBounds())) centerAvatarWindow();
  });
  app.on('web-contents-created', (_e, wc) => {
    wc.on('console-message', (ev) => {
      const { level, message, sourceId, lineNumber } = ev;
      // MediaPipe の定型ログ (W1115 ... / INFO:) は出さない
      if (/^(W\d{4} |INFO: )/.test(message) || message.includes('odml.pa.googleapis.com')) return;
      if (level === 'warning' || level === 'error') log(`[renderer ${level}]`, message, sourceId ?? '', lineNumber ?? '');
    });
    wc.on('render-process-gone', (_ev, d) => log('render-process-gone', d));
    wc.on('did-fail-load', (_ev, code, desc, url) => log('did-fail-load', code, desc, url));
    wc.on('preload-error', (_ev, p, err) => log('preload-error', p, err?.stack || String(err)));
  });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); phone.stop(); });
  app.on('child-process-gone', (_e, d) => log('child-process-gone', d));
  app.whenReady().then(() => {
    log('start', { version: app.getVersion(), electron: process.versions.electron, chrome: process.versions.chrome, root: ROOT, hwAccel: settings.app.hardwareAcceleration });
    log('displays', screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, workArea: d.workArea, scale: d.scaleFactor })));
    log('gpu', app.getGPUFeatureStatus());
    registerProtocols();
    const allow = new Set(['media', 'mediaKeySystem']);
    session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(allow.has(perm)));
    session.defaultSession.setPermissionCheckHandler((_wc, perm) => allow.has(perm));
    createAvatarWindow();
    createTray();
    applyPhone();
    if (!findCore()) log('cubism core not installed', { expected: userCorePath() });
    if (settings.app.openSettingsOnStart || !settings.model.path || !findCore()) openSettingsWindow();
  }).catch((e) => {
    log('startup failed', e?.stack || String(e));
    dialog.showErrorBox(APP_NAME, '起動に失敗しました\n' + (e?.stack || e));
  });
  // トレイ常駐なので設定ウィンドウを閉じても終了しない
  app.on('window-all-closed', (e) => e?.preventDefault?.());
}
