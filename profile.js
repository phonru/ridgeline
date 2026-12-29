(function(){
  'use strict';
  function inspect(part){
    let low=Infinity,high=-Infinity,samples=0,estimated=0,missing=0,measuredLength=0;
    const gaps=[];
    for(const line of part.segments){
      for(let i=0;i<line.length;i++){
        const p=line[i];samples++;
        if(p.estimated)estimated++;
        if(p.ele==null){missing++;continue;}
        low=Math.min(low,p.ele);high=Math.max(high,p.ele);
        if(i&&line[i-1].ele!=null)measuredLength+=p.d-line[i-1].d;
      }
    }
    for(let i=1;i<part.segments.length;i++)gaps.push(part.segments[i][0].d);
    return {low:Number.isFinite(low)?low:null,high:Number.isFinite(high)?high:null,
            samples,estimated,missing,measuredLength,gaps};
  }
  function limits(stats){
    if(stats.low===null)return null;
    const padding=Math.max(5,(stats.high-stats.low)/8);
    return [Math.floor(stats.low-padding),Math.ceil(stats.high+padding)];
  }
  // Keep both extrema and the original order within each horizontal pixel.
  // Separate paths on unknown elevation or a GPX track-segment boundary.
  function profile(part,extent,w,h){
    if(!extent)return {lines:[],markers:[]};
    const [min,max]=extent;
    const x=p=>Math.max(0,Math.min(w,w*(p.d-part.start)/(part.end-part.start)));
    const y=p=>h*(max-p.ele)/(max-min);
    const lines=[],markers=[];
    for(const segment of part.segments){
      let run=[],last=-1,bucket=[];
      function emit(){
        if(bucket.length<=4)run.push(...bucket);
        else{
          let a=0,b=0;
          for(let i=1;i<bucket.length;i++){
            if(bucket[i].ele<bucket[a].ele)a=i;
            if(bucket[i].ele>bucket[b].ele)b=i;
          }
          for(const i of new Set([0,Math.min(a,b),Math.max(a,b),bucket.length-1]))run.push(bucket[i]);
        }
        bucket=[];
      }
      function flush(){
        emit();
        if(run.length){
          const line=run.map(p=>[x(p),y(p)]);
          if(line.every(p=>p[0]===line[0][0]&&p[1]===line[0][1]))markers.push(line[0]);else lines.push(line);
          run=[];
        }
      }
      for(const p of segment){
        if(p.ele==null){flush();continue;}
        const pixel=Math.floor(x(p));if(pixel!==last)emit();
        bucket.push(p);last=pixel;
      }
      flush();
    }
    return {lines,markers};
  }
  function unitStep(raw,unit){
    if(!['km','mi'].includes(unit)||!/^(\d{1,5})(?:\.\d{1,3})?$/.test(raw))throw Error('请输入有效间隔，保留最多三位小数。');
    const value=Number(raw);
    if(value<0.01||value>10000)throw Error('间隔应在 0.01 到 10,000 之间。');
    return value*(unit==='mi'?1609.344:1000);
  }
  function testRoute(){
    // Synthetic coordinates along an invented route. No personal tracks.
    const segments=[[],[]];
    for(let i=0;i<=560;i++){
      const lat=0.05*Math.sin(i/56)+i*0.00027+0.005*Math.sin(i/15);
      const lon=i*0.0013+0.025*Math.cos(i/29)+0.007*Math.sin(i/9);
      const ele=Math.round(470+170*Math.sin(i/59)+96*Math.sin(i/22)+46*Math.sin(i/8)+
          18*Math.sin(i/4)+6*Math.cos(i*1.99)+340*Math.exp(-(((i-290)/29)**2)));
      segments[+(i>=315)].push({lat,lon,ele:i>430&&i<444?null:ele});
    }
    return {tracks:[{name:'风岭山径 · 合成演示',points:561,missing:13,segments}],ignoredRoutes:0,ignoredPlaces:0};
  }
  const api=Object.freeze({inspect,limits,profile,unitStep,testRoute});
  if(typeof module==='object'&&module.exports)module.exports=api;else globalThis.RidgeProfile=api;
})();
