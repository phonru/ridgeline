const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const { distance, split } = require("../geo.js");

// 全部为模拟数据。赤道上的解析距离可独立校验分段结果。
const radius = 6371008.8;
const degrees = m => m / radius * 180 / Math.PI;
const point = (m, ele = null) => ({ lat: 0, lon: degrees(m), ele });
const close = (actual, expected, tol = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tol, actual + " 与 " + expected + " 相差超过 " + tol);
const first = part => part.segments[0][0];
const last = part => part.segments.at(-1).at(-1);

function verify(result, widths) {
  assert.equal(result.parts.length, widths.length);
  let end = 0;
  for (const [i, part] of result.parts.entries()) {
    assert.equal(part.start, end);
    assert.equal(first(part).d, part.start);
    assert.equal(last(part).d, part.end);
    assert.ok(part.end > part.start);
    close(part.end - part.start, widths[i]);
    for (const line of part.segments) {
      assert.ok(line.length >= 2);
      for (let j = 1; j < line.length; j++) {
        const a = line[j - 1], b = line[j];
        assert.ok(b.d >= a.d);
        close(distance(a, b), b.d - a.d);
      }
    }
    end = part.end;
  }
  assert.equal(result.total, end);
}

test("浏览器经典脚本导出 RidgeGeo", () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../geo.js"), "utf8"), context);
  close(context.RidgeGeo.distance(point(0), point(10)), 10);
  assert.equal(context.RidgeGeo.split([[point(0), point(10)]], 5).parts.length, 2);
});

test("23 公里单边跨越两个切点，插值位置和高程共享，保留输入", () => {
  const input = [[point(0, 0), point(23000, 230)]];
  const result = split(input, 10000);
  verify(result, [10000, 10000, 3000]);
  assert.deepEqual(input, [[point(0, 0), point(23000, 230)]]);
  for (let i = 0; i < 2; i++) {
    const p = last(result.parts[i]);
    assert.equal(p, first(result.parts[i + 1]));
    assert.equal(p.estimated, true);
    close(p.ele, (i + 1) * 100);
    close(p.lon, degrees(10000 * (i + 1)));
  }
  assert.equal(first(result.parts[0]).estimated, false);
  assert.equal(last(result.parts[2]).estimated, false);
});

test("断轨不增加长度，断口正好换页时保留两侧端点", () => {
  const input = [[point(0), point(6000, 1)], [point(8000000, 9), point(8004000)]];
  const across = split(input, 8000);
  verify(across, [8000, 2000]);
  const [a, b] = across.parts[0].segments;
  assert.equal(a.at(-1).d, b[0].d);
  assert.equal(a.at(-1).ele, 1);
  assert.equal(b[0].ele, 9);
  const at = split(input, 6000);
  verify(at, [6000, 4000]);
  assert.deepEqual(at.parts.map(p => p.segments.length), [1, 1]);
  assert.equal(last(at.parts[0]).lon, input[0][1].lon);
  assert.equal(first(at.parts[1]).lon, input[1][0].lon);
});

test("采样点恰好换页时共享原点，重复点与折返按原顺序保留", () => {
  const result = split([[point(0, 0), point(10, 5), point(10, 8), point(0, 3), point(0, 7)]], 10);
  verify(result, [10, 10]);
  assert.deepEqual(result.parts.map(p => p.segments[0].map(q => q.ele)), [[0, 5, 8], [8, 3, 7]]);
  assert.equal(last(result.parts[0]), first(result.parts[1]));
  assert.equal(first(result.parts[1]).estimated, false);
});

test("全部或局部缺高程时不补值，保留真零", () => {
  const result = split([[point(0, 0), point(10), point(20, 100)]], 5);
  verify(result, [5, 5, 5, 5]);
  assert.equal(first(result.parts[0]).ele, 0);
  assert.deepEqual(result.parts.map(p => last(p).ele), [null, null, null, 100]);
  assert.equal(last(split([[point(0), point(10)]], 5).parts[0]).ele, null);
});

test("整除无空尾，420 公里恰好 50 页，真实毫米尾段保留", () => {
  verify(split([[point(0), point(20000)]], 10000), [10000, 10000]);
  verify(split([[point(0), point(420000)]], 8400), Array(50).fill(8400));
  assert.equal(split([[point(0), point(420000.00005)]], 8400).parts.length, 50);
  verify(split([[point(0), point(20000.001)]], 10000), [10000, 10000, 0.001]);
});

test("跨日界线走短弧，高纬度大圆中点向极地偏移", () => {
  for (const direction of [-1, 1]) {
    const a = { lat: 60, lon: direction * 179 };
    const b = { lat: 60, lon: -direction * 179 };
    const half = radius * Math.asin(0.5 * Math.sin(Math.PI / 180));
    const result = split([[a, b]], half);
    verify(result, [half, half]);
    const mid = last(result.parts[0]);
    close(Math.abs(mid.lon), 180, 1e-10);
    close(mid.lat, Math.atan(Math.sqrt(3) / Math.cos(Math.PI / 180)) * 180 / Math.PI, 1e-10);
  }
  assert.equal(distance({ lat: 90, lon: 60 }, { lat: 90, lon: -10 }), 0);
  assert.equal(distance({ lat: -80, lon: 180 }, { lat: -80, lon: -180 }), 0);
});

test("近对跖但路径唯一的过极大圆保持在同一经线圈", () => {
  const a = { lat: 30, lon: 0 }, b = { lat: -29.99999999, lon: 180 };
  const half = (180 - 1e-8) * Math.PI / 360 * radius;
  const result = split([[a, b]], half);
  verify(result, [half, half]);
  const mid = last(result.parts[0]);
  close(mid.lat, 60.000000005, 1e-10);
  close(Math.abs(mid.lon), 180, 1e-10);
});

test("轨迹和分段数量上限可达，超出拒绝", () => {
  const many = Array(100000).fill(point(0));
  many[99999] = point(500);
  const result = split([many], 1);
  verify(result, Array(500).fill(1));
  assert.equal(result.parts[0].segments[0].length, 100000);
  assert.throws(() => split([many.concat(point(500))], 1), /100000/);
  assert.throws(() => split([[point(0), point(501)]], 1), /500/);
});

test("空轨、非法点、零长度、对跖歧义和不合法间隔都有中文提示", () => {
  assert.throws(() => split([], 1), /轨迹/);
  assert.throws(() => split([[point(0)]], 1), /两个点/);
  assert.throws(() => split([[point(0), point(0)], [point(10), point(10)]], 1), /长度/);
  assert.throws(() => split([[{ lat: 53, lon: -23 }, { lat: -53, lon: 157 }]], 1), /对跖/);
  assert.throws(() => split([[point(0), point(1, Infinity)]], 1), /高程/);
  for (const p of [null, { lat: NaN, lon: 0 }, { lat: -91, lon: 1 }, { lat: 0, lon: 181 }]) {
    assert.throws(() => split([[point(0), p]], 1), /经纬/);
  }
  for (const step of [0, -1, Infinity, NaN, "10"]) {
    assert.throws(() => split([[point(0), point(100)]], step), /间隔/);
  }
});
