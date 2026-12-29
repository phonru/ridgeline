(function(){
  'use strict';
  const MAX=12*1024*1024;
  const namespaces=new Set(['http://www.topografix.com/GPX/1/1','http://www.topografix.com/GPX/1/0','']);
  function decode(buffer){
    if(buffer.byteLength>MAX)throw Error('仅支持 12 MiB 以内的 GPX 文件。');
    try{return new TextDecoder('utf-8',{fatal:true}).decode(buffer);}
    catch{throw Error('请先将 GPX 另存为 UTF-8 文本。');}
  }
  function parse(text){
    if(typeof text!=='string'||!text.trim())throw Error('未读到文件内容。');
    if(text.length>MAX||new TextEncoder().encode(text).length>MAX)throw Error('仅支持 12 MiB 以内的 GPX 文件。');
    if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('不支持带文档类型或实体声明的 GPX。');
    for(let i=0,n=0;i<text.length;i++)if(text[i]==='<'&&++n>850000)throw Error('XML 节点过多，请简化扩展信息。');
    const xml=new DOMParser().parseFromString(text,'application/xml');
    const root=xml.documentElement;
    if(!root||root.localName==='parsererror'||xml.getElementsByTagName('parsererror').length)
      throw Error('XML 不完整，请检查 GPX 文件。');
    const ns=root.namespaceURI||'';
    if(root.localName!=='gpx'||!namespaces.has(ns))throw Error('请选择 GPX 1.0 或 1.1 文件。');
    const version=root.getAttribute('version');
    if(version&&!['1.0','1.1'].includes(version))throw Error('不支持此 GPX 版本。');
    const children=(node,tag)=>{
      const out=[];
      for(let n=node.firstElementChild;n;n=n.nextElementSibling){
        if(n.localName===tag){
          if((n.namespaceURI||'')!==ns)throw Error('检测到不一致的 GPX 命名空间，无法确定轨迹结构。');
          out.push(n);
        }
      }
      return out;
    };
    const trks=children(root,'trk');
    if(!trks.length)throw Error('找不到 trk 轨迹。转向点或独立地点不能表示沿路的实际线形，请导出轨迹格式。');
    if(trks.length>128)throw Error('每个文件最多 128 条轨迹。');
    const count=xml.getElementsByTagNameNS('*','trkpt').length;
    if(count>100000)throw Error('一个文件最多 100,000 个轨迹点。');
    const list=trks.map((node,ti)=>{
      const trk='第 '+(ti+1)+' 条轨迹';
      const rawName=children(node,'name')[0]?.textContent.trim()||'';
      const name=rawName.replace(/[\p{Cc}\p{Cf}]/gu,' ').slice(0,100)||'未命名';
      let points=0,missing=0;
      try{
        const groups=children(node,'trkseg');
        if(!groups.length)throw Error(trk+' 没有轨迹段。');
        if(groups.length>2000)throw Error(trk+' 超过 2,000 个连续段。');
        const segments=groups.map((segment,si)=>{
          const loc=trk+'、段 '+(si+1);
          const samples=children(segment,'trkpt');
          if(samples.length<2)throw Error(loc+' 不足两个点，无法计算连续距离。');
          points+=samples.length;
          return samples.map((pt,pi)=>{
            const here=loc+'、点 '+(pi+1);
            function decimal(raw,label,max){
              if(typeof raw!=='string'||raw.length>80||!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw.trim())||Math.abs(Number(raw))>max)
                throw Error(here+' 的'+label+'无效。');
              return Number(raw);
            }
            const lat=decimal(pt.getAttribute('lat'),'纬度',90),lon=decimal(pt.getAttribute('lon'),'经度',180);
            const heights=children(pt,'ele');
            if(heights.length>1||heights[0]?.childElementCount)throw Error(here+' 的海拔字段重复或格式异常。');
            const ele=heights.length?decimal(heights[0].textContent,'海拔',100000):null;
            if(ele===null)missing++;
            return {lat,lon,ele};
          });
        });
        return {name,points,missing,segments};
      }catch(err){return {name,error:err.message};}
    });
    return {tracks:list,ignoredRoutes:children(root,'rte').length,ignoredPlaces:children(root,'wpt').length};
  }
  globalThis.RidgeInput=Object.freeze({parse,decode,MAX});
})();
