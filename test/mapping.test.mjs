import test from 'node:test';
import assert from 'node:assert/strict';
import { eulerFromMatrix, computeTargets, micLevelFromRms, smoothStep } from '../src/renderer/mapping.js';
import DEFAULTS from '../src/main/defaults.js';

const D = Math.PI / 180;
function mul(A, B) { return A.map((r, i) => B[0].map((_, j) => r.reduce((s, _, k) => s + A[i][k] * B[k][j], 0))); }
function rot(yaw, pitch, roll) {
  const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw*D), Math.sin(yaw*D), Math.cos(pitch*D), Math.sin(pitch*D), Math.cos(roll*D), Math.sin(roll*D)];
  const Ry = [[cy,0,sy],[0,1,0],[-sy,0,cy]], Rx = [[1,0,0],[0,cp,-sp],[0,sp,cp]], Rz = [[cr,-sr,0],[sr,cr,0],[0,0,1]];
  const R = mul(mul(Ry, Rx), Rz);
  const data = new Array(16).fill(0); data[15] = 1;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) data[j*4+i] = R[i][j]; // column-major
  return data;
}

test('euler roundtrip', () => {
  for (const [y, p, r] of [[20, -10, 5], [-25, 15, -12], [0, 0, 0]]) {
    const e = eulerFromMatrix(rot(y, p, r));
    assert.ok(Math.abs(e.yaw - y) < 1e-6 && Math.abs(e.pitch - p) < 1e-6 && Math.abs(e.roll - r) < 1e-6, JSON.stringify(e));
  }
});

test('mirror flips X and Z, keeps Y', () => {
  const cfg = { ...DEFAULTS.tracking };
  const e = { yaw: 10, pitch: -10, roll: 5 };
  const a = computeTargets(e, {}, { ...cfg, mirror: false });
  const b = computeTargets(e, {}, { ...cfg, mirror: true });
  assert.equal(a.ParamAngleX, 10); assert.equal(b.ParamAngleX, -10);
  assert.equal(a.ParamAngleY, 10); assert.equal(b.ParamAngleY, 10);  // 上向き(+)
  assert.equal(a.ParamAngleZ, 5);  assert.equal(b.ParamAngleZ, -5);
});

test('wink maps to correct side', () => {
  const cfg = { ...DEFAULTS.tracking, eyeSync: false };
  const bs = { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.05 }; // 本人の左目を閉じる
  const nm = computeTargets({ yaw: 0, pitch: 0, roll: 0 }, bs, { ...cfg, mirror: false });
  const mi = computeTargets({ yaw: 0, pitch: 0, roll: 0 }, bs, { ...cfg, mirror: true });
  assert.equal(nm.ParamEyeLOpen, 0); assert.equal(nm.ParamEyeROpen, 1);
  assert.equal(mi.ParamEyeROpen, 0); assert.equal(mi.ParamEyeLOpen, 1);
});

test('calibration offsets & clamp', () => {
  const cfg = { ...DEFAULTS.tracking, mirror: false, calibration: { yaw: 5, pitch: 0, roll: 0 } };
  assert.equal(computeTargets({ yaw: 5, pitch: 0, roll: 0 }, {}, cfg).ParamAngleX, 0);
  assert.equal(computeTargets({ yaw: 90, pitch: 0, roll: 0 }, {}, cfg).ParamAngleX, 30);
});

test('mic level & smoothing', () => {
  assert.equal(micLevelFromRms(0, -50, -18), 0);
  assert.equal(micLevelFromRms(1, -50, -18), 1);
  assert.ok(smoothStep(0, 1, 0, 1/60) === 1);
  const v = smoothStep(0, 1, 0.5, 1/30); assert.ok(Math.abs(v - 0.5) < 1e-9);
});
