import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { parseExp3, blendValue, collectExpressions, collectSpecialHotkeys } from '../src/renderer/expressions.js';
const { toAccelerator } = createRequire(import.meta.url)('../src/main/accel.js');

test('exp3 parse & blend', () => {
  const d = parseExp3({ Type: 'Live2D Expression', Parameters: [
    { Id: 'A', Value: 1, Blend: 'Add' }, { Id: 'M', Value: 0, Blend: 'Multiply' }, { Id: 'O', Value: 5, Blend: 'Overwrite' }, { Id: 'D', Value: 2 }] });
  assert.equal(d.params.length, 4);
  assert.equal(d.params[3].blend, 'Add');
  assert.equal(blendValue(0.5, d.params[0], 1), 1.5);
  assert.equal(blendValue(0.8, d.params[1], 1), 0);
  assert.equal(blendValue(0.8, d.params[1], 0.5), 0.4);
  assert.equal(blendValue(1, d.params[2], 0.5), 3);
});

test('accelerators', () => {
  assert.equal(toAccelerator(['LeftControl', 'N3']), 'Control+3');
  assert.equal(toAccelerator(['LeftShift', 'N8']), 'Shift+8');
  assert.equal(toAccelerator(['Alt', 'N1']), 'Alt+1');
  assert.equal(toAccelerator(['F4']), 'F4');
  assert.equal(toAccelerator(['LeftControl', 'O']), 'Control+O');
  assert.equal(toAccelerator(['LeftControl']), null);
  assert.equal(toAccelerator(['Mouse0']), null);
});


import { collectIdleMotions, vtsIdleDefaults, resolveIdle } from '../src/renderer/idle.js';
test('idle motions', () => {
  const vts = { FileReferences: { IdleAnimation: '', IdleAnimationWhenTrackingLost: 'lost.motion3.json' },
    Hotkeys: [{ Action: 'ChangeIdleAnimation', Name: '第一次使用开启', File: '小猫动画.motion3.json', Triggers: { Trigger1: 'LeftControl', Trigger2: 'O' } }] };
  const list = collectIdleMotions([{ group: 'Idle', file: 'motions/idle.motion3.json' }], ['小猫动画.motion3.json', 'x/y.motion3.json'], vts);
  assert.deepEqual(list.map((e) => e.file), ['小猫动画.motion3.json', 'lost.motion3.json', 'motions/idle.motion3.json', 'x/y.motion3.json']);
  assert.deepEqual(list[0].keys, ['LeftControl', 'O']);
  const d = vtsIdleDefaults(vts);
  assert.deepEqual(d, { normal: null, lost: 'lost.motion3.json' });
  assert.equal(resolveIdle(undefined, d, false), null);
  assert.equal(resolveIdle(undefined, d, true), 'lost.motion3.json');
  assert.equal(resolveIdle({ normal: 'a' }, d, false), 'a');
  assert.equal(resolveIdle({ normal: 'a', lost: null }, d, true), 'a');
});
