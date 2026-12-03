# Kaguya

Live2D モデルをデスクトップに透過表示する Windows 向けマスコットアプリ。
nizima LIVE / VTube Studio なしで、Web カメラによるフェイストラッキングとマイクによるリップシンクに対応。

- Electron + 公式 Cubism Web Framework 5-r.5（`third_party/` に git submodule で取得、Cubism 3〜5.3 モデル = `*.model3.json`）
- フェイストラッキング: MediaPipe Face Landmarker（52 blendshapes + 頭部姿勢、GPU 推論）
- リップシンク: マイク音量（RMS → dB）。顔の口の開きと「大きい方」で合成（切替可）
- 透過・枠なし・常に最前面、透明部分はクリックが下のウィンドウへ抜ける

## セットアップ

1. Node.js 20 以上を入れる
2. （開発時のみ）`vendor/live2dcubismcore.min.js` を置くか、起動後に設定画面の「Cubism Core」から選ぶ
3. ```
   git clone --recurse-submodules <このリポジトリ>
   npm install
   npm start
   ```
   すでに clone 済みなら `git submodule update --init` で Cubism Web Framework を取得する。
4. 初回は設定ウィンドウが開くので「モデルを選択…」で `*.model3.json` を選ぶ
5. 正面を向いて「正面をキャリブレーション」

配布用ビルド: `npm run dist` → `release/` に portable exe とインストーラ（`vendor/` の Core も同梱される）

## Cubism Core の入手と配置（利用者向け・必須）

Kaguya で Live2D モデルを表示するには、株式会社 Live2D の **Cubism Core** が必要です。
Cubism Core は Live2D 社のソフトウェアのため Kaguya には同梱していません。**各自で Live2D 公式サイトから Cubism SDK for Web を入手してください。**

- **ダウンロードページ**：[Cubism SDK for Web](https://www.live2d.com/sdk/download/web/)（利用許諾契約への同意が必要です）
- **必要なバージョン**：Cubism 5 SDK for Web R5 以降（Cubism Core v6 以降）

**配置方法**

1. 上のページから Cubism SDK for Web（zip）をダウンロードして展開する
2. Kaguya を起動し、設定画面の「Cubism Core」→「ファイルを選択…」で、展開したフォルダ内の
   `Core/live2dcubismcore.min.js` を選ぶ
3. 選んだファイルは `%APPDATA%\kaguya\vendor\live2dcubismcore.min.js` にコピーされ、次回以降は自動で読み込まれる
   （手動でこの場所に置いても構いません）

Cubism SDK・Cubism Core の利用条件は、Live2D 社の各ライセンス（Live2D Proprietary Software License Agreement 等）に従ってください。

## 操作

| 操作 | 動作 |
|---|---|
| ドラッグ | ウィンドウ移動 |
| Shift + ドラッグ | ウィンドウ内でモデルを移動 |
| ホイール | カーソル位置を基準に拡大縮小 |
| ダブルクリック | 設定 |
| 右クリック / トレイアイコン | メニュー |

## メッシュの色（乗算色 / スクリーン色）

設定の「メッシュの色」で ArtMesh ごとに乗算色・スクリーン色を上書きできる（モデルごとに保存）。
色設定が未保存のモデルを開くと、同じフォルダの `*.vtube.json`
（`FileReferences.Model` がそのモデルのもの）から `ArtMeshDetails.ArtMeshMultiplyAndScreenColors` を取り込む。
「VTS の設定から読み込み直す」で上書き取り込みも可能。ID をクリックするとそのメッシュが赤く点滅する。

## スマホでトラッキング

設定の「フェイストラッキング」で入力を「スマホ」にして、アプリと IP アドレスを指定する。PC とスマホは同じ LAN に。

| アプリ | 端末 | 設定 |
|---|---|---|
| VTube Studio | iPhone（Face ID 機） / Android | アプリでトラッキングを開始し、「スマホのアプリ」を VTube Studio に |
| MeowFace | Android | 同上（VTS と同じ形式） |
| iFacialMocap | iPhone | 「スマホのアプリ」を iFacialMocap に |

- VTS 形式は PC 側が UDP `21413`（変更可）で受信し、スマホの `21412` へ 1 秒ごとに要求を送る
- iFacialMocap は UDP `49983` を使う
- 初回は Windows ファイアウォールで Kaguya（electron.exe）の受信を許可（プライベート ネットワーク）
- 左右・反転・キャリブレーションは Webカメラとは別に保存される

## 表情

`*.exp3.json` を VTube Studio と同じく「トグル・複数同時」で重ねる（トラッキング値の上に Add / Multiply / Overwrite で適用）。
一覧は model3.json の Expressions と、`*.vtube.json` の `ToggleExpression` ホットキー（名前・キー付き）から作る。
設定画面のボタン、右クリック/トレイの「表情」メニューで切り替え。状態はモデルごとに保存。

「VTS のホットキーを使う」を ON にすると、vtube.json のショートカット（`RemoveAllExpressions` 含む）を
グローバルショートカットとして登録する。登録中はそのキーが他アプリに届かない点に注意（既定 OFF）。

## 待機モーション

VTS の ChangeIdleAnimation 相当。設定の「待機モーション」で「通常」と「顔をロストしたとき」を選べる（モデルごとに保存）。
候補は vtube.json の ChangeIdleAnimation ホットキー、`FileReferences.IdleAnimation(WhenTrackingLost)`、
model3.json の Motions、モデルフォルダ内の `*.motion3.json`。未設定のモデルは vtube.json の値を使う。
ChangeIdleAnimation ホットキーは「通常」のトグル（もう一度押すとモデル既定に戻る）。

## 向きが逆のとき

MediaPipe の座標系とモデルの作り次第で符号が合わないことがあるので、設定に反転スイッチがあります。

- 首の左右・上下・傾きが逆 → 「首 ○○ 反転」
- ウインクした目が逆 → 「目・眉の左右を入れ替え」
- 鏡写しにしたくない → 「鏡写し」OFF

## 制御しているパラメータ

`ParamAngleX/Y/Z`, `ParamBodyAngleX/Y/Z`, `ParamEyeLOpen/ROpen`, `ParamEyeBallX/Y`,
`ParamBrowLY/RY`, `ParamMouthOpenY`（+ model3.json の LipSync グループ）, `ParamMouthForm`, `ParamCheek`

標準 ID を使っていないモデルは動きません（`src/renderer/mapping.js` の返り値のキーを変える）。
顔をロストすると約 0.8 秒でモデル自身の Idle モーション・自動まばたきに戻ります。

## ファイル

```
src/main/main.js        メインプロセス（透過ウィンドウ、app:// model:// プロトコル、トレイ、設定保存）
src/main/preload.js     IPC ブリッジ
src/renderer/avatar.js  当たり判定・パラメータ適用・メッシュ色
src/renderer/live2d/   公式 Framework を使ったモデル読み込み・描画 (TypeScript)
src/renderer/vts.js     *.vtube.json の解析
third_party/CubismWebFramework/  公式リポジトリの git submodule（Live2D Open Software License）
src/renderer/tracking.js  カメラ + Face Landmarker
src/renderer/lipsync.js   マイク
src/renderer/mapping.js   blendshape → Live2D パラメータ変換（純粋関数, test/ あり）
assets/face_landmarker.task  MediaPipe モデル (Apache-2.0)
```

設定は `%APPDATA%\kaguya\settings.json`。

## ライセンス上の注意

- Kaguya の配布物には Cubism Core を含めない（Live2D 社との確認により、Core 非同梱・利用者が公式サイトから入手して配置する形式であれば無料公開に出版許諾契約は不要）。`npm run dist` の成果物にも `vendor/` は入らない。
- 配布時は README 等に「公式サイトから Cubism SDK for Web を取得する必要がある旨」「ダウンロードページへのリンク」「Cubism Core の配置方法」を必ず記載すること（上の節）。
- Cubism Web Framework はこのリポジトリに含めず、Live2D 公式リポジトリ( https://github.com/Live2D/CubismWebFramework )を git submodule として参照する。ビルドした配布物には組み込まれ、Live2D Open Software License に従う。

