'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { distance, split } = require('../geo.js');

// Synthetic fixtures only. Equatorial arc lengths are known analytically.
const R = 6371008.8;
const rad = Math.PI / 180;
const equator = (metres, ele = null, origin = 0) => {
  const lon = origin + metres / (R * rad);
  return { lat: 0, lon: lon > 180 ? lon - 360 : lon, ele };
};

function near(actual, expected, label) {
  assert.ok(Number.isFinite(actual) && Math.abs(actual - expected) <= 0.001,
    `${label}: expected ${expected} ± 0.001 m, got ${actual}`);
}

// Independent geometry check using Earth-centred unit vectors. Never use
// the implementation's own distance() to validate its split intervals.
function arc(a, b) {
  function vector({ lat, lon }) {
    const r = Math.cos(lat * rad);
    return [r * Math.cos(lon * rad), r * Math.sin(lon * rad), Math.sin(lat * rad)];
  }
  const [x, y, z] = vector(a);
  const [u, v, w] = vector(b);
  return R * Math.atan2(Math.hypot(y*w - z*v, z*u - x*w, x*v - y*u), x*u + y*v + z*w);
}

function checkPoint(point, expected, d, estimated = false) {
  near(arc(point, expected), 0, 'position error');
  near(point.d, d, 'track distance');
  assert.equal(point.estimated, estimated);
  if (expected.ele === null) assert.equal(point.ele, null);
  else near(point.ele, expected.ele, 'elevation');
}

function checkParts(input, step, ends) {
  const { total, parts } = split(input, step);
  near(total, ends.at(-1), 'total');
  assert.equal(parts.length, ends.length);
  parts.forEach(({ start, end, segments }, i) => {
    const from = i ? ends[i - 1] : 0;
    near(start, from, 'part start');
    near(end, ends[i], 'part end');
    assert.ok(segments.length > 0);
    let cursor = from;
    for (const segment of segments) {
      assert.ok(segment.length >= 2, 'no isolated boundary points');
      segment.forEach((p, j) => {
        if (j) cursor += arc(segment[j - 1], p);
        near(p.d, cursor, 'distance along continuous edges');
      });
    }
    near(cursor, ends[i], 'reconstructed end');
  });
  return parts.map(part => part.segments);
}

test('horizontal spherical distance ignores altitude, including on a high-latitude arc', () => {
  const a = { lat: 60, lon: -45, ele: -30 };
  const b = { lat: 60, lon: 45, ele: 4300 };
  near(distance(a, { ...a, ele: 1000 }), 0, 'vertical only');
  for (const [p, q] of [[a, b], [b, a]]) {
    near(distance(p, q), R * Math.acos(0.75), 'spherical distance');
  }
});

test('a symmetric high-latitude edge reaches its most northerly point at the cut', () => {
  const a = { lat: 70, lon: -0.75, ele: -40 };
  const b = { lat: 70, lon: 0.75, ele: 40 };
  const length = arc(a, b);
  const middle = {
    lat: Math.atan(Math.tan(70 * rad) / Math.cos(0.75 * rad)) / rad,
    lon: 0,
    ele: 0,
  };
  const [[first], [second]] = checkParts([[a, b]], length / 2, [length / 2, length]);
  checkPoint(first.at(-1), middle, length / 2, true);
  checkPoint(second[0], middle, length / 2, true);
});

test('one 23 km edge yields 10 + 10 + 3 km with shared interpolated cuts', () => {
  const input = [[equator(0, -20), equator(23000, 210)]];
  const parts = checkParts(input, 10000, [10000, 20000, 23000]);
  for (const [i, [segment]] of parts.entries()) {
    assert.equal(parts[i].length, 1);
    assert.equal(segment.length, 2);
    const start = i * 10000;
    const end = Math.min(start + 10000, 23000);
    checkPoint(segment[0], equator(start, start / 100 - 20), start, i > 0);
    checkPoint(segment[1], equator(end, end / 100 - 20), end, i < 2);
  }
});

const gap = () => [
  [equator(0, 0), equator(6000, 60)],
  [equator(0, 800, 100), equator(4000, 400, 100)],
];

test('a gap inside an 8 km part preserves both segments and carries the remaining distance', () => {
  const input = gap();
  const [first, last] = checkParts(input, 8000, [8000, 10000]);
  assert.equal(first.length, 2);
  assert.equal(last.length, 1);
  checkPoint(first[0].at(-1), input[0][1], 6000);
  checkPoint(first[1][0], input[1][0], 6000);
  checkPoint(first[1].at(-1), equator(2000, 600, 100), 8000, true);
  checkPoint(last[0][0], equator(2000, 600, 100), 8000, true);
});

test('a 6 km cut exactly at a gap keeps distinct endpoints at the same mileage', () => {
  const input = gap();
  const [first, last] = checkParts(input, 6000, [6000, 10000]);
  assert.equal(first.length, 1);
  assert.equal(last.length, 1);
  checkPoint(first[0].at(-1), input[0][1], 6000);
  checkPoint(last[0][0], input[1][0], 6000);
});

test('out-and-back cuts follow travel order and preserve the original turning point', () => {
  const input = [[equator(0, 0), equator(7500, 75), equator(0, 150)]];
  const [[a], [b], [c]] = checkParts(input, 5000, [5000, 10000, 15000]);
  checkPoint(a.at(-1), equator(5000, 50), 5000, true);
  checkPoint(b[0], equator(5000, 50), 5000, true);
  checkPoint(b[1], equator(7500, 75), 7500);
  checkPoint(b.at(-1), equator(5000, 100), 10000, true);
  checkPoint(c[0], equator(5000, 100), 10000, true);
  checkPoint(c.at(-1), equator(0, 150), 15000);
});

test('zero elevation survives and neither side of a missing sample invents heights', () => {
  const input = [[equator(0, 0), equator(2000), equator(4000, 100)]];
  const parts = checkParts(input, 1000, [1000, 2000, 3000, 4000]);
  for (const [i, [segment]] of parts.entries()) {
    for (const k of [0, 1]) {
      const n = i + k;
      const ele = [0, null, null, null, 100][n];
      checkPoint(segment.at(k ? -1 : 0), equator(n * 1000, ele), n * 1000, n % 2 === 1);
    }
  }
});

test('dateline crossings take the short arc in both directions with no elevation', () => {
  const at = metres => equator(metres, null, 179.986);
  for (const direction of [1, -1]) {
    const point = d => at(direction === 1 ? d : 2500 - d);
    const input = [[point(0), point(2500)]];
    near(distance(...input[0]), 2500, 'dateline distance');
    const parts = checkParts(input, 1000, [1000, 2000, 2500]);
    for (const [i, [segment]] of parts.entries()) {
      for (const p of segment) {
        assert.ok(Math.abs(p.lon) <= 180, 'longitude in degrees');
        assert.equal(p.ele, null);
      }
      checkPoint(segment[0], point(i * 1000), i * 1000, i > 0);
    }
  }
});

test('floating-point drift and duplicate samples never create a spurious 20 km tail', () => {
  const samples = Array.from({ length: 201 }, (_, i) => equator(i * 100, i, 123));
  const input = [[...samples.slice(0, 101), ...samples.slice(100), samples.at(-1)]];
  const [[a], [b]] = checkParts(input, 10000, [10000, 20000]);
  checkPoint(a.at(-1), samples[100], 10000);
  checkPoint(b[0], samples[100], 10000);
  checkPoint(b.at(-1), samples[200], 20000);
});

test('a real 5 cm overrun survives even when very close to a cut', () => {
  checkParts([[equator(0), equator(20000.05)]], 10000, [10000, 20000, 20000.05]);
});

test('a fractional-metre mile carries across two gaps without rounding the cut', () => {
  const input = [
    [equator(0, 10, -40), equator(300, 40, -40)],
    [equator(0, 50, 10), equator(900, 50, 10)],
    [equator(0, 0, 50), equator(2800, 280, 50)],
  ];
  const parts = checkParts(input, 1609.344, [1609.344, 3218.688, 4000]);
  assert.deepEqual(parts.map(segments => segments.length), [3, 1, 1]);
  checkPoint(parts[0][2].at(-1), equator(409.344, 40.9344, 50), 1609.344, true);
  checkPoint(parts[1][0].at(-1), equator(2018.688, 201.8688, 50), 3218.688, true);
});

test('a 420 km meridian preserves original samples across 50 equal intervals', () => {
  const point = d => ({ lat: -35 + d / (R * rad), lon: 148, ele: d / 1000 });
  const input = Array.from({ length: 421 }, (_, i) => point(i * 1000));
  const ends = Array.from({ length: 50 }, (_, i) => (i + 1) * 8400);
  const parts = checkParts([input], 8400, ends);
  for (const [i, segments] of parts.entries()) {
    assert.equal(segments.length, 1);
    const start = i * 8400;
    const distances = [start];
    for (let d = Math.floor(start / 1000) * 1000 + 1000; d < ends[i]; d += 1000) {
      distances.push(d);
    }
    distances.push(ends[i]);
    assert.equal(segments[0].length, distances.length);
    distances.forEach((d, j) => checkPoint(segments[0][j], point(d), d, d % 1000 !== 0));
  }
});
