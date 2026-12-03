// BOOTH にアップロードする zip を作る: release/Kaguya-<ver>-booth.zip
import AdmZip from 'adm-zip';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const ver = pkg.version;
const out = 'release';
const repo = pkg.homepage || 'https://github.com/nuko6925/kaguya';

const want = [`Kaguya-${ver}-portable.exe`, `Kaguya-Setup-${ver}.exe`];
const missing = want.filter((f) => !existsSync(join(out, f)));
if (missing.length) {
  console.error(`見つかりません: ${missing.join(', ')}\n先に electron-builder で nsis / portable をビルドしてください。`);
  process.exit(1);
}
// 念のため: 配布物に Cubism Core が紛れ込んでいないか確認
for (const f of readdirSync(out)) {
  if (/cubismcore/i.test(f)) { console.error(`配布物に Cubism Core が含まれています: ${f}`); process.exit(1); }
}

const readme = readFileSync('docs/README_BOOTH.txt', 'utf8').replaceAll('{{VERSION}}', ver).replaceAll('{{REPO_URL}}', repo);
const zip = new AdmZip();
for (const f of want) zip.addLocalFile(join(out, f));
zip.addFile('README.txt', Buffer.from('﻿' + readme.replace(/\r?\n/g, '\r\n'), 'utf8'));
zip.addLocalFile('LICENSE', '', 'LICENSE.txt');
zip.addLocalFile('THIRD_PARTY_NOTICES.md');
const dest = join(out, `Kaguya-${ver}-booth.zip`);
zip.writeZip(dest);
console.log(`作成しました: ${dest}`);
