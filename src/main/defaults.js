// 設定の既定値。保存ファイルはこれとディープマージされる。
module.exports = {
  app: {
    openSettingsOnStart: true,
    hardwareAcceleration: true,  // 変更は再起動後に反映
  },
  model: {
    path: null,          // *.model3.json の絶対パス
    scale: 1.0,          // ホイールで変更
    offsetX: 0,          // Shift+ドラッグで変更（ウィンドウ内での位置）
    offsetY: 0,
    idleMotion: true,    // モデルの Idle モーションを流す
    breath: true,        // 呼吸
  },
  window: {
    width: 600,
    height: 900,
    x: null,
    y: null,
    alwaysOnTop: true,
    transparent: true,   // OFF にすると背景付きで表示（切り分け用、再起動後に反映）
    clickThrough: true,  // 透明部分のクリックを下のウィンドウへ通す
    lockPosition: false,
  },
  tracking: {
    enabled: true,
    source: 'webcam',    // 'webcam' | 'phone'
    deviceId: '',
    width: 640,
    height: 480,
    fps: 30,
    gpu: true,
    mirror: true,        // 鏡写し
    swapLR: false,       // 目・眉の左右が逆なら ON
    invertX: false,      // 首の左右が逆なら ON
    invertY: false,      // 首の上下が逆なら ON
    invertZ: false,      // 首の傾きが逆なら ON
    headGain: 1.0,
    bodyGain: 0.33,
    eyeGain: 1.4,
    browGain: 1.5,
    mouthGain: 1.3,
    mouthFormGain: 1.0,
    mouthFormOffset: 0.0,
    eyeWideGain: 0.0,    // 0..2 の目パラメータを持つモデル用
    blinkOpen: 0.15,     // blink スコアがこれ以下なら全開
    blinkClosed: 0.55,   // これ以上なら全閉
    eyeSync: true,
    headSmoothing: 0.55,
    eyeSmoothing: 0.25,
    mouthSmoothing: 0.3,
    lostTimeoutMs: 800,
    calibration: { yaw: 0, pitch: 0, roll: 0 },
  },
  vts: {
    autoImportColors: true, // 色設定が未保存のモデルを開いたとき、隣の *.vtube.json から取り込む
  },
  // モデルパス → [{ id, multiply:[r,g,b,a], screen:[r,g,b,a], enabled }]
  meshColors: {},
  // モデルパス → 有効な表情ファイル名の配列
  activeExpressions: {},
  // モデルパス → { normal: 待機モーション, lost: 顔ロスト時 }（未設定なら *.vtube.json の値）
  idle: {},
  hotkeys: {
    enabled: false,      // VTS のホットキー（表情）をグローバルショートカットとして登録
  },
  // スマホのフェイストラッキング（tracking.source = 'phone' のとき）
  phone: {
    protocol: 'vts',     // 'vts' (VTube Studio / MeowFace) | 'ifm' (iFacialMocap)
    ip: '',              // スマホの IP アドレス
    localPort: 21413,    // VTS 形式で受信する PC 側ポート
    // スマホから届く回転 (x/y/z) のどれを 左右/上下/傾き に使うか
    axisYaw: 'x',
    axisPitch: 'y',
    axisRoll: 'z',
    swapLR: false,
    invertX: true,       // VTS 形式は左右の符号が逆（実機で確認）
    invertY: false,
    invertZ: false,
    calibration: { yaw: 0, pitch: 0, roll: 0 },
  },
  lipsync: {
    enabled: true,
    deviceId: '',
    mode: 'max',         // 'max' | 'mic' | 'track'
    minDb: -50,
    maxDb: -18,
    gain: 1.0,
    attack: 0.15,        // 開くときの平滑(小さいほど速い)
    release: 0.45,       // 閉じるときの平滑
    noiseSuppression: true,
  },
};
