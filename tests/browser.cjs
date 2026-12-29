'use strict';
const {browserTest}=require('../tools/browser.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const dir=path.resolve(__dirname,'../.studio/ridgeline-qa');
fs.mkdirSync(dir,{recursive:true});
const file=name=>path.join(dir,name);
const point=(km,ele=100,lat=0)=>'<trkpt lat="'+lat+'" lon="'+(km*1000/6371008.8*180/Math.PI).toFixed(13)+'">'+
  (ele==null?'':'<ele>'+ele+'</ele>')+'<time>2000-01-01T00:00:00Z</time></trkpt>';
const trk=(seg,name='合成 · 定距校验')=>'<trk><name>'+name+'</name>'+seg.map(s=>'<trkseg>'+s+'</trkseg>').join('')+'</trk>';
const xml=body=>'<gpx creator="qa" version="1.1" xmlns="http://www.topografix.com/GPX/1/1">'+body+'</gpx>';
const edge=point(0,10)+point(23,240);
browserTest(process.argv[2]||path.resolve(__dirname,'../index.html'),async page=>{
  const q=s=>page.locator(s),click=s=>q(s).click(),text=s=>q(s).innerText();
  const matches=async(count)=>page.waitForFunction(n=>!document.querySelector('#dash').hidden&&document.querySelectorAll('.segment').length===n,count,{timeout:12000});
  const upload=async content=>{
    await q('#file').setInputFiles({name:'synthetic.gpx',mimeType:'application/gpx+xml',buffer:Buffer.from(content)});
    await page.waitForFunction(()=>!document.querySelector('#title').textContent.includes('正在读取'),null,{timeout:12000});
  };
  async function get(button){
    await click(button);assert.match(await text('#body'),/仍含精确位置/);
    const [dl]=await Promise.all([page.waitForEvent('download'),click('#confirm')]);
    const p=file(dl.suggestedFilename());await dl.saveAs(p);return p;
  }
  async function apply(v){await q('#step').fill(v);await q('#step').press('Enter');}
  await page.waitForSelector('#wide svg');
  assert.match(await text('#wideHelp'),/1 处断口.*13 点无海拔/);
  await click('[data-index="2"]');
  await page.screenshot({path:file('desktop.png'),fullPage:true});
  const bbox=await q('#wide').boundingBox();
  await q('#wide').click({position:{x:bbox.width*.62,y:60}});
  assert.notEqual(await q('#jump').inputValue(),'2');
  await q('[aria-current=true]').press('ArrowUp');await click('#next');
  await click('#help');await page.keyboard.press('Escape');
  for(const width of [320,390,620,860,1050,1440]){
    await page.setViewportSize({width,height:875});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const overflow=await page.evaluate(()=>['html','.info','.actions','.lower','.controls','.list'].filter(s=>{
      const el=document.querySelector(s);return el.scrollWidth>el.clientWidth+1;
    }));
    assert.deepEqual(overflow,[],'overflow at '+width+' '+overflow);
    if(width===390||width===320)await page.screenshot({path:file('mobile'+width+'.png'),fullPage:true});
  }
  await upload(xml(trk([edge],'&lt;img src=x&gt; 测试')));
  await matches(3);assert.equal(await q('#title img').count(),0);
  assert.equal(await text('#distance'),'23 km');assert.equal(await text('#range'),'第 01 段');
  await click('#next');assert.equal(await text('#piece'),'part-002.gpx');
  assert.deepEqual(await q('#numbers b').allTextContents(),['10 km','110 m','210 m','2 / 2']);
  assert.match(await text('#position'),/插值点.*10 km.*110 m/);
  await q('#cursor').press('ArrowRight');
  assert.match(await text('#position'),/插值点.*20 km.*210 m/);
  await q('#zoom').click({position:{x:15,y:80}});
  assert.match(await text('#position'),/插值点.*110 m/);
  const single=await get('#single');
  assert.doesNotMatch(fs.readFileSync(single,'utf8'),/time|测试|synthetic/);
  const zip=await get('#zip');
  execFileSync('python',['-c',`import sys,csv,io
from zipfile import ZipFile
import xml.etree.ElementTree as XML
with ZipFile(sys.argv[1]) as z:
 assert z.testzip() is None and len(z.namelist())==4
 rows=list(csv.DictReader(io.StringIO(z.read("index.csv").decode("utf-8-sig"))))
 assert [float(row["distance_m"]) for row in rows]==[10000,10000,3000]
 assert z.read("part-002.gpx")==open(sys.argv[2],"rb").read()
 for i in (1,2,3):
  pts=XML.fromstring(z.read(f"part-{i:03}.gpx")).findall(".//{*}trkpt")
  assert len(pts)==2`,zip,single]);
  await q('#file').setInputFiles(single);await matches(1);
  assert.equal(await text('#distance'),'10 km');assert.equal(await text('#title'),'part-002');
  await upload(xml(trk([point(0)+point(6),point(90)+point(94,null)])+trk([edge],'另一轨迹')+'<wpt lat="1" lon="0"/><rte/>'));
  assert.ok(await q('#dash').isHidden());assert.ok(await q('#zip').isDisabled());
  await q('#tracks').selectOption('0');await matches(1);
  assert.equal(await text('#distance'),'10 km');assert.match(await text('#notes'),/1 处断口.*1 个点没有海拔/);
  await apply('6');await matches(2);assert.match(await text('#notes'),/分界与轨迹断口重合/);
  await click('#next');assert.match(await text('#notes'),/分界与轨迹断口重合/);
  await q('#cursor').press('End');assert.match(await text('#position'),/无海拔/);
  await q('#tracks').selectOption('1');await matches(4);
  await apply('0');assert.ok(await q('#zip').isDisabled());assert.ok(await q('#dash').isHidden());
  await apply('0.01');assert.match(await text('#error'),/500/);
  await apply('8.4');await upload(xml(trk([point(0,null)+point(420,null)])));await matches(50);
  assert.match(await text('#wide'),/此段无海拔数据/);
  await q('#jump').selectOption({value:'49'});assert.match(await text('#selected'),/411\.6.*420 km/);
  await q('#unit').selectOption('mi');await matches(32);assert.match(await text('#distance'),/mi/);
  for(const [bad,msg] of [[xml('<rte/>'),/trk/],['<gpx><trk>',/XML/],
    ['<!DOCTYPE gpx>'+xml(trk([edge])),/文档类型/],[xml(trk([edge.replace('lat="0"','lat="91"')])),/纬度/],
    [xml(trk([edge.replace('<ele>10','<ele>NaN')])),/海拔/],[xml(trk([point(0)+point(0)])),/零/]]){
    await upload(bad);assert.match(await text('#error'),msg);assert.ok(await q('#zip').isDisabled());assert.ok(await q('#dash').isHidden());
  }
  await click('#reset');
  await page.evaluate(()=>{
    const old=File.prototype.arrayBuffer;
    File.prototype.arrayBuffer=function(){
      File.prototype.arrayBuffer=old;return new Promise(resolve=>{window.lateRead=()=>resolve(old.call(this));});
    };
  });
  await q('#file').setInputFiles(single);await click('#reset');await page.evaluate(()=>window.lateRead());
  await page.waitForFunction(()=>document.querySelector('#type').textContent.includes('合成'));
  const many=Array.from({length:100000},(_,i)=>'<trkpt lat="0" lon="'+(i/100000).toFixed(5)+'"><ele>'+(i%20)+'</ele></trkpt>').join('');
  await upload(xml(trk([many])));await matches(12);assert.match(await text('#stats'),/100,000/);
  await click('#reset');
  console.log('Offline Edge: full GPX import, 100k points, sparse edge, split, gaps, ZIP+CSV, GPX reload, empty & error states, 6 responsive widths passed.');
}).catch(err=>{console.error(err.message.slice(0,600),err.stack.split('\n').slice(-4).join('\n'));process.exitCode=1;});
