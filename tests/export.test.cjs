'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {gpx, name, zip, locationWarning} = require('../export.js');

// Synthetic coordinates, metadata and sensor values.
const first = {
  start: 0, end: 130.1254, name: 'secret-title', author: 'secret-author',
  segments: [
    [{lat: 90, lon: 180, ele: null, time: 'secret-time', hr: 132},
     {lat: -1.25e-10, lon: -180, ele: -3.5, estimated: true}],
    [{lat: -90, lon: 179.99999999999997, ele: 0},
     {lat: 0, lon: 1e-8, ele: 22.5, extensions: '<sensor>secret-data</sensor>'}]
  ]
};
const second = {start: first.end, end: 260.25,
  segments: [[{lat: 2, lon: 3, ele: null}, {lat: 2, lon: 3.1, ele: null}]]};

test('classic script and CommonJS supply the same export functions', () => {
  const context = {TextEncoder};
  vm.runInNewContext(fs.readFileSync(require.resolve('../export.js'), 'utf8'), context);
  assert.equal(context.RidgeExport.gpx(first, 1), gpx(first, 1));
  assert.equal(context.RidgeExport.name(500), 'part-500.gpx');
  assert.match(locationWarning, /位置/);
});

test('GPX keeps track breaks, valid decimals and zero elevation, removing metadata', () => {
  const xml = gpx(first, 7);
  assert.match(xml, /xmlns="http:\/\/www.topografix.com\/GPX\/1\/1" version="1.1"/);
  assert.match(xml, /<name>part-007<\/name>/);
  assert.equal(xml.match(/<trkseg>/g).length, 2);
  assert.equal(xml.match(/<trkpt /g).length, 4);
  assert.equal(xml.match(/<ele>/g).length, 3);
  assert.ok(xml.includes('lat="90.000000000" lon="-180.000000000"/>'));
  assert.ok(xml.includes('lat="-0.000000000125" lon="-180.000000000"><ele>-3.5</ele>'));
  assert.ok(xml.includes('lon="179.99999999999997"><ele>0</ele>'));
  assert.ok(xml.includes('lon="0.000000010"'));
  assert.doesNotMatch(xml, /secret|author|time|132|extensions|sensor|estimated/i);
  const tiny = gpx({segments: [[{lat: 1e-12, lon: 3e-13, ele: -3.75e-8}]]}, 1);
  assert.ok(tiny.includes('<ele>-0.0000000375</ele>'));
  assert.doesNotMatch(tiny, /\d[eE][+-]?\d/);
});

// Read ZIP from the end, validating each central entry against its local header.
function unpack(bytes) {
  const buf = Buffer.from(bytes);
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50);
  const count = buf.readUInt16LE(end + 10);
  let dir = buf.readUInt32LE(end + 16);
  assert.equal(dir + buf.readUInt32LE(end + 12), end);
  const entries = new Map();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(dir), 0x02014b50);
    const local = buf.readUInt32LE(dir + 42);
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    assert.equal(buf.readUInt16LE(local + 8), 0);
    const len = buf.readUInt16LE(dir + 28);
    const path = buf.toString('utf8', dir + 46, dir + 46 + len);
    assert.equal(buf.toString('utf8', local + 30, local + 30 + len), path);
    assert.ok(!entries.has(path));
    const start = local + 30 + len;
    const size = buf.readUInt32LE(dir + 24);
    assert.equal(buf.readUInt32LE(local + 18), size);
    assert.equal(buf.readUInt32LE(local + 22), size);
    const data = buf.subarray(start, start + size);
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let j = 0; j < 8; j++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    assert.equal(~crc >>> 0, buf.readUInt32LE(dir + 16));
    assert.equal(~crc >>> 0, buf.readUInt32LE(local + 14));
    entries.set(path, data.toString('utf8'));
    dir += 46 + len;
  }
  assert.equal(dir, end);
  return entries;
}

test('ZIP has stable bytes, complete GPX files and index with empty missing elevation', () => {
  const bytes = zip([first, second]);
  assert.ok(bytes instanceof Uint8Array);
  assert.deepEqual(bytes, zip([first, second]));
  const entries = unpack(bytes);
  assert.deepEqual([...entries.keys()], ['part-001.gpx', 'part-002.gpx', 'index.csv']);
  assert.equal(entries.get(name(1)), gpx(first, 1));
  assert.equal(entries.get(name(2)), gpx(second, 2));
  assert.deepEqual(entries.get('index.csv').split('\r\n'), [
    'index,filename,start_m,end_m,distance_m,segments,points,estimated_points,min_ele_m,max_ele_m',
    '1,part-001.gpx,0,130.125,130.125,2,4,1,-3.5,22.5',
    '2,part-002.gpx,130.125,260.25,130.125,1,2,0,,', ''
  ]);
});

test('a positive fraction of a millimetre never rounds to zero in the index', () => {
  const entry={...second,start:20000,end:20000.0002};
  const row=unpack(zip([entry])).get('index.csv').split('\r\n')[1].split(',');
  assert.ok(Number(row[3])>Number(row[2]));
  assert.ok(Math.abs(Number(row[4])-0.0002)<1e-10);
});

test('500 parts and their index fit, larger or empty inputs fail', () => {
  const entries = unpack(zip(Array(500).fill(second)));
  assert.equal(entries.size, 501);
  assert.equal(entries.get(name(500)), gpx(second, 500));
  assert.throws(() => zip([]), RangeError);
  assert.throws(() => zip(Array(501).fill(second)), RangeError);
});

test('reject impossible coordinates, nonfinite values and unsafe strings', () => {
  for (const index of [0, -1, 1.5, 501, '../escape']) assert.throws(() => name(index), RangeError);
  for (const bad of [{lat: NaN}, {lon: Infinity}, {lat: -91}, {lon: 181},
    {lon: '" bad="1'}, {ele: NaN}, {ele: '<tag/>'}]) {
    assert.throws(() => gpx({segments: [[{lat: 0, lon: 1, ...bad}]]}, 1), RangeError);
  }
  assert.throws(() => gpx({segments: [[]]}, 1), RangeError);
  assert.throws(() => zip([{...first, end: -1}]), RangeError);
  assert.throws(() => zip([{...first, start: '=1+2'}]), RangeError);
});
