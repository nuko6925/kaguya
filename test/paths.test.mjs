import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveModelFile } from '../src/renderer/paths.js';
import { collectExpressions } from '../src/renderer/expressions.js';
import { collectIdleMotions } from '../src/renderer/idle.js';

const files = ['expressions/脸红.exp3.json', 'exp/sub/星星眼.exp3.json', 'Root.exp3.json', 'deep/Root.exp3.json'];

test('resolve by exact path, case, basename', () => {
  assert.equal(resolveModelFile('expressions/脸红.exp3.json', files), 'expressions/脸红.exp3.json');
  assert.equal(resolveModelFile('脸红.exp3.json', files), 'expressions/脸红.exp3.json');
  assert.equal(resolveModelFile('exp\\sub\\星星眼.exp3.json', files), 'exp/sub/星星眼.exp3.json');
  assert.equal(resolveModelFile('root.exp3.json', files), 'Root.exp3.json');     // 大文字小文字・浅い方優先
  assert.equal(resolveModelFile('nope.exp3.json', files), 'nope.exp3.json');     // 無ければそのまま
  assert.equal(resolveModelFile('a\\b.exp3.json', null), 'a/b.exp3.json');
});

test('VTS hotkey with bare filename resolves into subfolder, extra folder files listed', () => {
  const vts = { Hotkeys: [{ Action: 'ToggleExpression', Name: '脸红', File: '脸红.exp3.json', Triggers: { Trigger1: 'F1' } }] };
  const list = collectExpressions([], vts, files);
  assert.deepEqual(list.map((e) => e.file), ['expressions/脸红.exp3.json', 'exp/sub/星星眼.exp3.json', 'Root.exp3.json', 'deep/Root.exp3.json']);
  assert.equal(list[0].name, '脸红');
  assert.deepEqual(list[0].keys, ['F1']);
  assert.equal(list[1].name, '星星眼');
});

test('idle hotkey with bare filename resolves into subfolder', () => {
  const vts = { Hotkeys: [{ Action: 'ChangeIdleAnimation', Name: 'idle', File: '小猫动画.motion3.json' }] };
  const list = collectIdleMotions([], ['motions/小猫动画.motion3.json'], vts);
  assert.deepEqual(list.map((e) => e.file), ['motions/小猫动画.motion3.json']);
});
