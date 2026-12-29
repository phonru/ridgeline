(function(){
  'use strict';
  const P=RidgeProfile;
  const f=n=>Number(n.toFixed(2));
  function dist(n,scale=1000,span=100000){
    const v=n/scale;
    if(v===0)return '0';
    const places=Math.min(9,Math.max(3,Math.ceil(-Math.log10(span/scale))+1));
    return String(Number(v.toFixed(places)));
  }
  function points(line){
    return 'M'+line.map(([x,y])=>f(x)+' '+f(y)).join('L');
  }
  function shape(part,extent,w,h,color,fill){
    const {lines,markers}=P.profile(part,extent,w,h);
    const line=lines.map(points).join('');
    const area=lines.map(p=>points(p)+'V'+h+'H'+f(p[0][0])+'Z').join('');
    const dots=markers.map(([x,y])=>'M'+f(x)+' '+f(y)+'h0.1').join('');
    return `<path d="${area}" fill="${fill}"/>
      <path d="${line}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="${dots}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"/>`;
  }
  function mini(part){
    const stats=P.inspect(part),ext=P.limits(stats);
    if(!ext)return '无海拔';
    return `<svg viewBox="0 0 110 36" aria-hidden="true">${shape(part,ext,110,36,'#297f73','#d3e9e1')}</svg>`;
  }
  function interval(wide,width){
    const left=width<400?40:52,right=width<400?9:17;
    const w=width-left-right,h=wide?(width>760?170:138):150;
    return {left,right,w,h};
  }
  function draw(id,part,scale,selection=null){
    const host=document.getElementById(id);
    const width=Math.max(210,Math.floor(host.clientWidth)),wide=id==='wide';
    const {w,h,left}=interval(wide,width);
    const info=P.inspect(part),ext=P.limits(info);
    const x=d=>Math.max(0,Math.min(w,(d-part.start)/(part.end-part.start)*w));
    const accent='#dd5823',stroke=wide?'#136a64':'#1b716a';
    const unit=scale===1000?'km':'mi';
    const text=(a,b,v,anchor='middle')=>`<text x="${f(a)}" y="${f(b)}" text-anchor="${anchor}" fill="#536d69" font-size="11.5">${v}</text>`;
    const grid=[],labels=[];
    if(ext){
      for(let i=0;i<=3;i++){
        const y=h*i/3;
        grid.push(`<path d="M0 ${f(y)}H${w}" stroke="#dce6df" stroke-dasharray="3 4"/>`);
        const n=Math.round(ext[1]-(ext[1]-ext[0])*i/3);
        labels.push(text(-6,y+4,n+(i||width<400?'':' m'),'end'));
      }
    }
    const span=part.end-part.start;
    const ticks=Math.min(8,Math.max(1,Math.floor(w/(span<20?175:115))));
    for(let i=0;i<=ticks;i++){
      const d=part.start+(part.end-part.start)*i/ticks;
      const x0=w*i/ticks;
      grid.push(`<path d="M${f(x0)} 0V${h}" stroke="#e7ede9"/>`);
      labels.push(text(x0,h+19,dist(d,scale,span)+(i===ticks?' '+unit:''),!i?'start':i===ticks?'end':'middle'));
    }
    const rect=(x1,x2,fill)=>`<rect x="${f(x1)}" width="${f(Math.max(.5,x2-x1))}" y="0" height="${h}" fill="${fill}"/>`;
    const misses=[];
    for(const seg of part.segments){
      for(let i=1;i<seg.length;i++)if(seg[i].ele===null||seg[i-1].ele===null){
        const a=x(seg[i-1].d),b=x(seg[i].d);
        if(misses.length&&a<=misses.at(-1)[1]+.5)misses.at(-1)[1]=b;
        else misses.push([a,b]);
      }
    }
    const gaps=info.gaps.map(d=>'M'+f(x(d))+' 0v'+h).join('');
    const stripe='url(#'+id+'-hatch)',grad='url(#'+id+'-linear)';
    let bands='';
    if(selection){
      const from=x(selection.start),to=x(selection.end);
      bands=rect(from,to,'#ffbb7b55')+`<path d="M${f(from)} 0v${h}M${f(to)} 0v${h}" stroke="${accent}" stroke-width="1.7"/>`;
    }
    host.innerHTML=`<svg viewBox="0 0 ${width} ${h+40}" role="img" aria-label="${ext?'海拔剖面，纵轴单位米':'此段无海拔数据'}">
      <defs><pattern id="${id}-hatch" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="#ced6d1"/></pattern>
      <linearGradient id="${id}-linear" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#3c9585" stop-opacity=".55"/><stop offset="1" stop-color="#8bcab3" stop-opacity=".17"/></linearGradient></defs>
      <g transform="translate(${left},12)">${grid.join('')}${misses.map(([a,b])=>rect(a,b,stripe)).join('')}
      ${ext?shape(part,ext,w,h,stroke,grad):''}${bands}
      <path d="${gaps}" stroke="#a54324" stroke-dasharray="5 3" stroke-width="2"/>
      ${labels.join('')}${ext?'':text(w/2,h/2,'此段无海拔数据')}
      ${wide?'':`<g id="hair" pointer-events="none"><line x1="0" x2="0" y1="0" y2="${h}" stroke="#a24c24" stroke-dasharray="2 3"/><circle cx="0" cy="0" r="4.5" fill="#eb612d" stroke="#fff" stroke-width="1.5"/></g>`}
      </g></svg>`;
    const meter=pixel=>part.start+(part.end-part.start)*Math.min(1,Math.max(0,(pixel-left)/w));
    if(!wide)meter.mark=p=>{
      const hair=host.querySelector('#hair'),dot=hair.querySelector('circle');
      hair.setAttribute('transform','translate('+f(x(p.d))+',0)');
      if(p.ele===null||!ext)dot.setAttribute('visibility','hidden');
      else{
        dot.setAttribute('visibility','visible');
        dot.setAttribute('cy',f(h*(ext[1]-p.ele)/(ext[1]-ext[0])));
      }
    };
    return meter;
  }
  globalThis.RidgeChart=Object.freeze({mini,draw,dist});
})();
