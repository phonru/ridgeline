const {test}=require('node:test');
const assert=require('node:assert/strict');
const {split}=require('../geo.js');
const P=require('../profile.js');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const point=(m,ele)=>({lat:0,lon:m/6371008.8*180/Math.PI,ele});
test('断口前不足 0.1 mm 的两个采样都属于前一文件',()=>{
  const {parts}=split([[point(0,1),point(9999.99995,2),point(10000,3)],[point(20000,4),point(21000,5)]],10000);
  assert.deepEqual(parts.map(p=>p.segments.map(line=>line.map(s=>s.ele))),[[[1,2,3]],[[4,5]]]);
});
test('同一极点不同经度仍无距离',()=>{
  for(const lat of [-90,90])assert.throws(()=>split([[{lat,lon:10,ele:null},{lat,lon:175,ele:null}]],1000),/零/);
});

test('浮点短尾在图例保持可区分的非零长度',()=>{
  const ctx={RidgeProfile:P};
  runInNewContext(readFileSync(require.resolve('../chart.js'),'utf8'),ctx);
  for(const delta of [0.0002,0.05,2,20]){
    const {dist}=ctx.RidgeChart;
    assert.notEqual(dist(20000,1000,delta),dist(20000+delta,1000,delta));
  }
});
test('缺高程间的同位置、同海拔重复观测合成可见标记',()=>{
  const part={start:0,end:200,segments:[[{d:0,ele:null},{d:100,ele:80},{d:100,ele:80},{d:200,ele:null}]]};
  assert.deepEqual(P.profile(part,[75,85],600,150).markers,[[300,75]]);
});
