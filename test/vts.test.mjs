import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVtsColors, hexToRgba, rgbToCss, cssToRgb } from '../src/renderer/vts.js';

test('parse VTS ArtMeshMultiplyAndScreenColors', () => {
  const list = parseVtsColors({ ArtMeshDetails: { ArtMeshMultiplyAndScreenColors: [
    { ID: 'ArtMesh18', Value: 'FFFFFFFF|BDBDBDFF' },
    { ID: 'ArtMesh15', Value: 'FFFFFFFF|000000FF' },
    { ID: 'bad' },
  ] } });
  assert.equal(list.length, 2);
  assert.deepEqual(list[0].multiply, [1, 1, 1, 1]);
  assert.ok(Math.abs(list[0].screen[0] - 0xBD / 255) < 1e-9);
  assert.deepEqual(list[1].screen.slice(0, 3), [0, 0, 0]);
});

test('color conversions', () => {
  assert.deepEqual(hexToRgba('FF000080').map((x) => +x.toFixed(3)), [1, 0, 0, 0.502]);
  assert.equal(rgbToCss([1, 0.5, 0]), '#ff8000');
  assert.deepEqual(cssToRgb('#ff0000'), [1, 0, 0]);
  assert.deepEqual(parseVtsColors({}), []);
});
