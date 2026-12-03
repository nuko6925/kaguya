# Third-party notices / サードパーティーのライセンス

Kaguya 本体のコードは MIT License（`LICENSE`）です。以下の部品はそれぞれのライセンスに従います。

## Live2D Cubism Web Framework
- ソースコードはこのリポジトリに含めず、公式リポジトリ https://github.com/Live2D/CubismWebFramework を
  git submodule（`third_party/CubismWebFramework/`）として参照しています
- ビルドした配布物（exe）には組み込まれています
- ライセンス: Live2D Open Software License
  - https://www.live2d.com/eula/live2d-open-software-license-agreement_jp.html
  - 詳細は公式リポジトリの `LICENSE.md`
- 著作権: © Live2D Inc.

## Live2D Cubism Core（同梱していません）
- Live2D Proprietary Software License Agreement に基づき、Kaguya には **含まれていません**。
- 利用者が Live2D 公式サイトから Cubism SDK for Web を入手して配置します（README 参照）。
  - https://www.live2d.com/sdk/download/web/
  - https://www.live2d.com/eula/live2d-proprietary-software-license-agreement_jp.html

## MediaPipe Tasks Vision / Face Landmarker モデル
- 同梱場所: `dist/wasm/`、`assets/face_landmarker.task`
- ライセンス: Apache License 2.0 — https://www.apache.org/licenses/LICENSE-2.0
- 著作権: © Google LLC
- https://github.com/google-ai-edge/mediapipe

## Electron
- ライセンス: MIT License — 配布物の `LICENSE.electron.txt`
- Chromium および同梱ライブラリのライセンス: 配布物の `LICENSES.chromium.html`
- https://github.com/electron/electron

## ビルドのみに使用（配布物には含まれません）
- esbuild（MIT）、TypeScript（Apache-2.0）、electron-builder（MIT）
