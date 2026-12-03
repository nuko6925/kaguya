// レンダラのバンドルと MediaPipe wasm のコピー
import { build, context } from 'esbuild';
import { cpSync, mkdirSync, rmSync, existsSync } from 'node:fs';

// Live2D Cubism Web Framework は git submodule（公式リポジトリ）から取得する
if (!existsSync('third_party/CubismWebFramework/src/live2dcubismframework.ts')) {
  console.error('third_party/CubismWebFramework が空です。次を実行してください:\n  git submodule update --init');
  process.exit(1);
}

const watch = process.argv.includes('--watch');
rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/wasm', { recursive: true });
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'dist/wasm', { recursive: true });
cpSync('third_party/CubismWebFramework/Shaders/WebGL', 'dist/shaders', { recursive: true });

const opts = {
  entryPoints: { avatar: 'src/renderer/avatar.js', settings: 'src/renderer/settings.js' },
  outdir: 'dist',
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'chrome130',
  sourcemap: true,
  minify: !watch,
  logLevel: 'info',
  alias: { '@framework': './third_party/CubismWebFramework/src' },
  loader: { '.ts': 'ts' },
};
if (watch) await (await context(opts)).watch();
else await build(opts);
