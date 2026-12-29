(()=>{
  'use strict';
  const $=id=>document.getElementById(id);
  const P=RidgeProfile,G=RidgeGeo,C=RidgeChart,E=RidgeExport;
  let file,track,whole,result,active=0,scale=1000,toDistance=null;
  let revision=0,timer,probe=null,points=[];
  const unit=()=>scale===1000?'km':'mi';
  const distance=n=>(n>0&&n<1?(n<0.000001?'不足 0.000001':String(Number(n.toFixed(6))))+' m':C.dist(n,scale,n)+' '+unit());
  const band=p=>C.dist(p.start,scale,p.end-p.start)+' – '+C.dist(p.end,scale,p.end-p.start)+' '+unit();
  const num=n=>String(n+1).padStart(2,'0');
  const height=n=>n===null?'—':Math.round(n)+' m';
  function close(){$('dialog').close();}
  function clear(message=''){
    clearTimeout(timer);result=null;toDistance=null;
    $('error').hidden=!message;$('error').textContent=message;
    $('dash').hidden=true;$('zip').disabled=true;
    if($('dialog').open)close();
  }
  function showDialog(title,body,action){
    $('dt').textContent=title;$('body').innerHTML=body;
    $('buttons').hidden=!action;$('buttons').replaceChildren();
    if(action){
      const cancel=document.createElement('button'),go=document.createElement('button');
      cancel.textContent='取消';cancel.onclick=close;
      go.textContent='确认下载';go.className='open';go.id='confirm';
      go.onclick=()=>{try{action();close();}catch(err){$('body').textContent=err.message;$('buttons').hidden=true;}};
      $('buttons').append(cancel,go);
    }
    $('dialog').showModal();
  }
  $('close').onclick=close;
  $('help').onclick=()=>showDialog('计算与文件范围',`<h3>长度如何计算</h3>
    <p>沿原始点序累加水平球面距离，取平均地球半径 6,371,008.8 米。单位切换会按新单位解释输入数值。海拔不计入距离。单边横跨多个界点时，按最短大圆弧插入多个点。末段保留余量，0.1 毫米以内的尾差允许合并。</p>
    <h3>断口与海拔</h3><p>轨迹各连续段独立，断口不连线、不增加里程。恰好落在断口时，前后段各自保留原端点。切点的海拔只有在两端都已知时才按距离比例估算。阴影斜纹表示没有连续海拔，纵轴单位为米，局部图单独缩放。</p>
    <h3>输入与输出</h3><p>UTF-8 GPX 1.0 / 1.1，最多 12 MiB，10 万点，每条轨迹最多 2,000 个连续段，每段至少两点。仅处理指定轨迹的 trkseg 和 trkpt，不连接路线点。一次可拆 500 份，间隔 0.01–10,000 公里或英里。</p>
    <p>ZIP 含编号 GPX 和 index.csv，里程和海拔均按米记录。GPX 仅保留轨迹位置及可用海拔，既有和插入的高程在导出文件中使用相同字段。请保留原文件。轮廓图没有地理底图，不能用于导航。</p>`);
  function getFile(name,mime,content){
    const url=URL.createObjectURL(new Blob([content],{type:mime}));
    const a=document.createElement('a');a.href=url;a.download=name;
    document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  function save(all){
    if(!result)return;
    const group=result,index=active;
    showDialog('下载分段文件',`<p>${all?'共 '+group.parts.length+' 份 GPX 和一份里程清单，合并为 ZIP。':'第 '+(index+1)+' 段，'+band(group.parts[index])+'。'}</p>
      <p><b>${E.locationWarning}</b></p><p>将移除时间、名称和扩展。切点可能是插值结果，不能用于还原原始记录。</p>`,()=>{
      if(all)getFile('ridgeline-'+group.parts.length+'.zip','application/zip',E.zip(group.parts));
      else getFile(E.name(index+1),'application/gpx+xml',E.gpx(group.parts[index],index+1));
    });
  }
  $('zip').onclick=()=>save(true);$('single').onclick=()=>save(false);
  function inspect(index){
    if(!result||!probe||!points[index])return;
    const p=points[index];
    $('cursor').value=index;probe.mark(p);
    const location=C.dist(p.d,scale,result.parts[active].end-result.parts[active].start)+' '+unit();
    const source=p.estimated?'插值点':'输入点';
    $('position').textContent=source+' '+(index+1)+' / '+points.length+'　·　'+location+'　·　'+(p.ele===null?'无海拔':Number(p.ele.toFixed(2))+' m');
    $('cursor').setAttribute('aria-valuetext',$('position').textContent);
  }
  $('cursor').oninput=()=>inspect(Number($('cursor').value));
  function inspectNearest(e){
    if(!result||!probe)return;
    const d=probe(e.clientX-$('zoom').getBoundingClientRect().left);
    let lo=0,hi=points.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(points[mid].d<d)lo=mid+1;else hi=mid;
    }
    if(lo>0&&d-points[lo-1].d<points[lo].d-d)lo--;
    inspect(lo);
  }
  $('zoom').onpointermove=inspectNearest;$('zoom').onpointerdown=inspectNearest;
  function plots(){
    if(!result)return;
    const part=result.parts[active];
    toDistance=C.draw('wide',whole,scale,part);
    probe=C.draw('zoom',part,scale);inspect(Number($('cursor').value));
  }
  function select(i,focus=false){
    if(!result||i<0||i>=result.parts.length)return;
    active=i;
    const part=result.parts[i],stats=P.inspect(part);
    $('prev').disabled=!i;$('next').disabled=i===result.parts.length-1;
    $('jump').value=String(i);
    $('range').textContent='第 '+num(i)+' 段';
    $('piece').textContent=E.name(i+1);
    $('selected').textContent='已选 '+band(part);
    const values=[
      ['本段长度',distance(part.end-part.start)],['最低海拔',height(stats.low)],
      ['最高海拔',height(stats.high)],['轨迹点 / 插值',stats.samples+' / '+stats.estimated]
    ];
    $('numbers').innerHTML=values.map(([k,v])=>`<div><small>${k}</small><b>${v}</b></div>`).join('');
    const msg=[];
    if(stats.gaps.length)msg.push('本段有 '+stats.gaps.length+' 处断口，导出保留 '+part.segments.length+' 个连续段。');
    if(stats.missing)msg.push('有 '+stats.missing+' 个点没有海拔，图中不补零。');
    if(stats.estimated)msg.push('本段含 '+stats.estimated+' 个插值切点。');
    if(track.missing||whole.segments.length>1){
      const before=i>0&&part.segments[0][0]!==result.parts[i-1].segments.at(-1).at(-1);
      const after=i<result.parts.length-1&&part.segments.at(-1).at(-1)!==result.parts[i+1].segments[0][0];
      if(before||after)msg.push('分界与轨迹断口重合，前后文件不共享该切点。');
    }
    $('notes').textContent=msg.join(' ');
    points=part.segments.flat();
    $('cursor').max=points.length-1;$('cursor').value=0;
    $('outline').innerHTML=RidgeOutline.draw(result,active);
    plots();
    const list=$('list'),old=list.querySelector('[aria-current=true]'),item=list.children[i];
    if(old)old.removeAttribute('aria-current');item.setAttribute('aria-current','true');
    const rect=item.getBoundingClientRect(),bounds=list.getBoundingClientRect();
    if(rect.bottom>bounds.bottom)list.scrollTop+=rect.bottom-bounds.bottom;
    if(rect.top<bounds.top)list.scrollTop+=rect.top-bounds.top;
    if(focus)item.focus({preventScroll:true});
  }
  function render(){
    if(!track)return;
    clear();
    if(track.error)return clear(track.error);
    try{
      scale=$('unit').value==='km'?1000:1609.344;
      const step=P.unitStep($('step').value.trim(),$('unit').value);
      if(!whole)whole=G.split(track.segments,1e16).parts[0];
      const model=G.split(track.segments,step);
      result=model;
      const n=model.parts.length;
      $('count').textContent='· '+n;
      $('distance').textContent=distance(model.total);
      const notes=['点击剖面选段'];
      if(whole.segments.length>1)notes.push((whole.segments.length-1)+' 处断口');
      if(track.missing)notes.push(track.missing+' 点无海拔');
      $('wideHelp').textContent=notes.join('　·　');
      $('jump').replaceChildren(...model.parts.map((_,i)=>new Option(num(i),String(i))));
      $('list').innerHTML=model.parts.map((part,i)=>{
        const st=P.inspect(part);
        const note=st.low===null?'无海拔':Math.round(st.low)+' – '+Math.round(st.high)+' m';
        return `<button class="segment" data-index="${i}"><span class="n">${num(i)}</span>
          <span><strong>${band(part)}</strong><small>${note}${st.gaps.length?' · 有断口':''}</small></span>
          <span class="mini">${C.mini(part)}</span></button>`;
      }).join('');
      $('dash').hidden=false;$('zip').disabled=false;
      select(0);
    }catch(err){clear(err.message);}
  }
  function choose(index){
    whole=null;track=file.tracks[index];
    $('title').textContent=track.name;
    const ignored=file.ignoredRoutes+file.ignoredPlaces;
    $('stats').textContent=track.error?'轨迹待核':track.points.toLocaleString('zh-CN')+' 个点 · '+
      track.segments.length+' 个连续段'+(ignored?' · 已忽略路线与独立地点':'');
    render();
  }
  function install(input,demo){
    clear();file=input;track=null;whole=null;
    $('type').textContent=demo?'合成示例':'本地 GPX';
    $('switch').hidden=input.tracks.length===1;
    $('tracks').replaceChildren(...input.tracks.map((t,i)=>new Option((i+1)+' · '+t.name,String(i))));
    if(input.tracks.length===1)return choose(0);
    $('tracks').prepend(new Option('请选择轨迹',''));$('tracks').value='';
    $('title').textContent='文件内有 '+input.tracks.length+' 条轨迹';
    $('stats').textContent='请先选择一条，分别拆分';
    $('tracks').options[0].disabled=true;$('tracks').focus();
  }
  $('file').onchange=async ev=>{
    const input=ev.target,chosen=input.files[0];input.value='';if(!chosen)return;
    const ticket=++revision;file=null;track=null;whole=null;clear();
    $('switch').hidden=true;$('type').textContent='本地 GPX';$('title').textContent='正在读取…';$('stats').textContent='';
    try{
      if(chosen.size>RidgeInput.MAX)throw Error('文件超过 12 MiB。');
      const buffer=await chosen.arrayBuffer();if(ticket!==revision)return;
      install(RidgeInput.parse(RidgeInput.decode(buffer)),false);
    }catch(err){if(ticket===revision){$('title').textContent='无法打开这份 GPX';clear(err.message);}}
  };
  function demo(){
    revision++;$('unit').value='km';$('step').value='10';install(P.testRoute(),true);
  }
  $('tracks').onchange=()=>{if(file&&$('tracks').value!=='')choose(Number($('tracks').value));};
  $('reset').onclick=demo;
  $('step').oninput=()=>{if(track){clear();timer=setTimeout(render,180);}};
  $('step').onkeydown=e=>{if(e.key==='Enter')render();};
  $('unit').onchange=render;
  $('jump').onchange=()=>select(Number($('jump').value));
  $('wide').onclick=e=>{
    if(!result||!toDistance)return;
    const d=toDistance(e.clientX-$('wide').getBoundingClientRect().left);
    const i=result.parts.findIndex(p=>d<p.end);
    select(i<0?result.parts.length-1:i);
  };
  $('list').onclick=e=>{
    const item=e.target.closest('button[data-index]');if(item)select(Number(item.dataset.index));
  };
  $('list').onkeydown=e=>{
    if(!result||!['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();select(Number(e.target.dataset.index)+(e.key==='ArrowDown'?1:-1),true);
  };
  $('prev').onclick=()=>select(active-1);$('next').onclick=()=>select(active+1);
  let width;
  new ResizeObserver(entries=>{
    const w=Math.floor(entries[0].contentRect.width);
    if(w>0&&w!==width){width=w;plots();}
  }).observe($('wide'));
  demo();
})();
