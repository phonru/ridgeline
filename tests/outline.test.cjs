const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const {split} = require("../geo.js");
const {draw} = require("../outline.js");
const pt = (lon, lat = 0) => ({lon, lat});
const paths = svg => Array.from(svg.matchAll(/<path d="([^"]+)"/g), m => m[1]);

test("经典脚本和 Node 产生相同轮廓，忽略用户文字，切换选中段不改变全程", () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve("../outline.js"), "utf8"), context);
  const result = split([[pt(0), pt(0.02)]], 1000);
  result.parts[0].name = "<script>alert(1)</script>";
  const before = JSON.stringify(result);
  const first = draw(result, 0), last = draw(result, 2);
  assert.equal(context.RidgeOutline.draw(result, 0), first);
  assert.match(first, /viewBox="0 0 320 180"/);
  assert.doesNotMatch(first, /script|NaN|Infinity/);
  assert.equal(paths(first)[0], paths(last)[0]);
  assert.equal(paths(first)[0].match(/M/g).length, 1);
  assert.notEqual(paths(first)[1], paths(last)[1]);
  assert.equal(JSON.stringify(result), before);
});

test("日界线两侧等距，重复和折返保留起止位置", () => {
  const result = split([[179.7,179.9,-179.9,-179.9,179.9,179.7].map(x => pt(x))], 200000);
  const svg = draw(result, 0);
  assert.equal(paths(svg)[1], "M16,90L160,90L304,90L160,90L16,90");
  assert.equal((svg.match(/cx="16" cy="90"/g) || []).length, 2);
});

test("断口两侧分别起笔，南北向居中且北朝上", () => {
  const result = split([[pt(0,0),pt(0,1)], [pt(0,3),pt(0,4)]], 500000);
  for (const path of paths(draw(result, 0))) {
    assert.equal(path, "M160,164L160,127M160,53L160,16");
  }
});

test("同坐标断口不会误作共享切点", () => {
  const result = split([[pt(0),pt(1)], [pt(1),pt(2)]], 500000);
  assert.equal(paths(draw(result, 0))[0], "M16,90L160,90M160,90L304,90");
});

test("模拟十万点重复折返，限制输出体积且不跨越断口", () => {
  const line = start => Array.from({length:50000}, (_,i) => pt(start + (i % 2) * 0.0001));
  const svg = draw(split([line(0), line(0.0003)], 2000000), 0);
  assert.ok(svg.length < 160000);
  for (const path of paths(svg)) assert.equal(path, "M16,90h72M232,90h72");
});
