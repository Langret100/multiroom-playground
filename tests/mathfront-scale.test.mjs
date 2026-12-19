import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const C = createRequire(import.meta.url)('../games/mathfront/core.js'), g = C.createGeometry();

test('a 4.4 m wall is too high to vault but can be scaled, with a free landing on top', () => {
  const x = 8, z = -43, h = g.wallBeside(x, z, 0, 0, 1, .75, true);
  assert.deepEqual([h.nx, h.nz], [0, -1]);
  assert.equal(g.ledge(x, z, 0, 0, 1, .55, 2.3), null);
  const l = g.ledge(x, z, 0, 0, 1, 1.6, 4.9);
  assert.ok(Math.abs(l.top - 4.4) < .01);
  assert.equal(g.collides(l.x, l.z, {y: l.top + 1.7, eyeHeight: 1.68}), false);
});
test('the tall buildings around the map cannot be scaled', () => {
  assert.equal(g.ledge(8, -57, 0, 0, -1, 1.6, 4.9), null);
});
test('running along a wall still counts as beside it, not ahead', () => {
  assert.ok(g.wallBeside(8, -43, 0, 1, 0));
  assert.equal(g.wallBeside(8, -43, 0, 1, 0, .75, true), null);
});
