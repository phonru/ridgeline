const test=require('node:test');
const assert=require('node:assert/strict');
const {inspect,limits,profile,unitStep,testRoute}=require('../profile.js');
const {split}=require('../geo.js');
test('高程缺失留空，断口不可连线，孤点单独显示',()=>{
  const pts=[[0,100],[1,null],[2,99],[3,50],[3,120],[4,80]].map(([d,ele])=>({d,ele}));
  const part={start:0,end:4,segments:[pts.slice(0,4),pts.slice(4)]};
  const stats=inspect(part);
  assert.deepEqual(stats,{low:50,high:120,missing:1,estimated:0,gaps:[3],samples:6,measuredLength:2});
  const p=profile(part,[0,150],100,150);
  assert.deepEqual(p.markers,[[0,50]]);
  assert.deepEqual(p.lines,[[[50,51],[75,100]],[[75,30],[100,70]]]);
});
test('缩减显示点保留极值与时间顺序，不改原始海拔',()=>{
  const segment=Array.from({length:3000},(_,d)=>({d,ele:d===40?-100:d===12?301:30}));
  const part={segments:[segment],start:0,end:2999};
  const out=profile(part,[-100,400],15,500).lines[0];
  assert.ok(out.length<=64);
  assert.deepEqual(out.slice(1,3).map(p=>p[1]),[99,500]);
  assert.equal(segment.length,3000);
});
test('合成轨迹含两个连续段，缺高程不会当作零',()=>{
  const data=testRoute().tracks[0];
  const slice=split(data.segments,200000);
  assert.equal(inspect(slice.parts[0]).missing,13);
  assert.ok(inspect(slice.parts[0]).low>0);
  assert.equal(limits({low:null,high:null}),null);
});
test('英里为 1609.344 米，拒绝指数、小数歧义和超限',()=>{
  assert.equal(unitStep('1','mi'),1609.344);
  assert.equal(unitStep('8.4','km'),8400);
  for(const v of ['','0','0.001','10001','1e3','1,25','-3'])assert.throws(()=>unitStep(v,'km'));
});
