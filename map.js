'use strict';
const areaNames=[
 [135.459,34.797,'豊中市'],[135.531,34.762,'吹田市'],[135.576,34.798,'茨木市'],[135.609,34.848,'高槻市'],[135.574,34.763,'摂津市'],[135.477,34.842,'箕面市'],[135.428,34.824,'池田市'],[135.41,34.78,'伊丹市'],[135.651,34.811,'枚方市'],[135.627,34.766,'寝屋川市'],[135.57,34.736,'守口市'],[135.413,34.73,'尼崎市'],[135.597,34.721,'門真市'],[135.483,34.708,'大阪市'],
 [135.532,34.811,'万博記念公園',2],[135.437,34.787,'大阪国際空港',2],[135.488,34.774,'服部緑地',2],[135.502,34.803,'千里中央',1],[135.512,34.791,'南千里',1],[135.496,34.758,'江坂',1],[135.542,34.773,'岸辺',1],[135.558,34.812,'茨木',1],[135.585,34.824,'総持寺',1],[135.617,34.85,'高槻',1],[135.467,34.787,'豊中',1],[135.474,34.806,'少路',1],[135.46,34.758,'庄内',1],[135.453,34.82,'石橋阪大前',1],[135.579,34.775,'南摂津',1],[135.533,34.728,'淡路',1],[135.482,34.736,'三国',1],[135.513,34.853,'彩都西',1],[135.555,34.851,'豊川',1],[135.64,34.792,'香里園',1],[135.593,34.778,'淀　川',3],[135.545,34.744,'淀　川',3],
 [135.475,34.75,'176',4],[135.494,34.79,'423',4],[135.555,34.787,'14',4],[135.596,34.832,'171',4],[135.455,34.81,'176',4],[135.547,34.815,'E1',5],[135.471,34.768,'11',5],[135.513,34.766,'479',4],[135.607,34.752,'1',4],[135.585,34.804,'170',4],[135.42,34.75,'171',4],[135.632,34.786,'1',4]
];
function project(lon,lat){
  return [((lon+180)/360*4096-3588)*4096,((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)*2048-1623)*4096];
}
const paths={};
let camera={zoom:1,x:0,y:0},frame;
function fit(){camera={zoom:1,x:0,y:0};paint()}
function zoom(k){camera.zoom=Math.max(.75,Math.min(6,camera.zoom*k));paint()}
function paint(){
  cancelAnimationFrame(frame);
  frame=requestAnimationFrame(drawLocal);
}
function drawLocal(){
  const canvas=$('#local');
  if(canvas.hidden||!canvas.clientWidth)return;
  const g=canvas.getContext('2d'),w=canvas.clientWidth,h=canvas.clientHeight,d=Math.min(devicePixelRatio||1,2);
  canvas.width=w*d;canvas.height=h*d;
  const p=active(), color=colors[selected];
  const points=[startPoint(s),...(p?.rows.map(r=>r.v)||[])].filter(v=>pointFor(v));
  const loc=points.map(v=>project(...pointFor(v).xy));
  const xs=loc.map(p=>p[0]),ys=loc.map(p=>p[1]);
  const cx=loc.length>1?(Math.min(...xs)+Math.max(...xs))/2:8420,cy=loc.length>1?(Math.min(...ys)+Math.max(...ys))/2:10000;
  const rawScale=camera.zoom*Math.min((w-(w<540?94:175))/Math.max(5700,Math.max(...xs)-Math.min(...xs)),(h-(h<380?113:148))/Math.max(4000,Math.max(...ys)-Math.min(...ys)));
  const inside=xs.every(x=>x>=0&&x<16200)&&ys.every(y=>y>=2900&&y<14900);
  const scale=inside&&camera.zoom>=1?Math.max(w/17150,h/12600,rawScale):rawScale;
  const dx=!inside?w/2-cx*scale+camera.x:Math.min(480*scale,Math.max(w-16670*scale,w/2-cx*scale+camera.x));
  const dy=!inside?h/2+21-cy*scale+camera.y:Math.min(-2550*scale,Math.max(h-15400*scale,h/2+21-cy*scale+camera.y));
  const xy=([x,y])=>[x*scale+dx,y*scale+dy];
  g.setTransform(d*scale,0,0,d*scale,d*dx,d*dy);
  g.lineCap='round';g.lineJoin='round';
  function layer(k,c,l,dash=[]){
    if(!paths[k])paths[k]=new Path2D(baseMap[k]);
    if(l){g.lineWidth=l/scale;g.strokeStyle=c;g.setLineDash(dash.map(n=>n/scale));g.stroke(paths[k])}
    else {g.fillStyle=c;g.fill(paths[k])}
  }
  if(!inside&&roadGraph){
    if(!paths.extension){
      const line=new Path2D(),g=roadGraph;
      const xy=i=>project(...g.coord(i));
      for(let i=0;i<g.info.length;i+=2){
        if((g.info[i]>>>24)<17)continue;
        const [x,y]=xy(g.to[i]);
        if(x>=-530&&x<=16700&&y>=2390&&y<=15440)continue;
        line.moveTo(x,y);line.lineTo(...xy(g.to[i+1]));
      }
      paths.extension=line;
    }
    layer('extension','#fff',1.6);
  }
  layer('block','#e5e8e8');layer('green','#c2e5c4');layer('park','#c3e6c8');layer('airport','#d9dfe4');
  layer('minor','#fff',Math.min(2.2,scale*15));
  for(const [lon,lat,rx,ry] of [[135.531,34.81,585,371],[135.488,34.775,227,380],[135.51,34.8,183,193],[135.465,34.768,139,173],[135.553,34.795,124,202]]){
    g.beginPath();g.ellipse(...project(lon,lat),rx,ry,.43,0,7);g.fillStyle='#b6e4ba';g.fill()
  }
  layer('river','#9fd5f9',1.9);layer('water','#a1d6fa');
  layer('tertiary','#d8dfe3',3.2);layer('tertiary','#fff',2.3);
  for(const k of ['secondary','primary','trunk']){
    layer(k,'#d3d9df',5);layer(k,k==='trunk'?'#fff1bc':'#fffefb',4);
  }
  layer('rail','#b7c1ca',1.7);layer('rail','#fff',.85,[3,4]);
  layer('motorway','#fff',6);layer('motorway','#f7d587',4);
  g.setTransform(d,0,0,d,0,0);
  const occupied=loc.map(pt=>{const [x,y]=xy(pt);return [x-20,y-39,x+20,y+10]});
  for(const [lon,lat,name,kind] of areaNames){
    const [x,y]=xy(project(lon,lat));
    const size=kind?kind===2?12:kind>=4?9:11:w<500?13:16;
    g.font=(kind?500:600)+' '+size+'px "Hiragino Sans",sans-serif';
    g.textAlign='center';g.textBaseline='middle';
    const bw=g.measureText(name).width/2+5;
    if(occupied.some(([a,b,c,d])=>x+bw>a&&x-bw<c&&y+10>b&&y-10<d))continue;
    occupied.push([x-bw,y-10,x+bw,y+10]);
    if(kind>=4){
      g.fillStyle=kind===4?'#75a6d4':'#78ae99';
      g.beginPath();g.roundRect(x-bw,y-7,bw*2,14,5);g.fill();
    }else{
      g.strokeStyle='#ffffffdd';g.lineWidth=3;g.strokeText(name,x,y);
    }
    g.fillStyle=['#485768','#637589','#3c8950','#438ecc','#fff','#fff'][kind||0];g.fillText(name,x,y);
  }
  $('#pins').replaceChildren();
  const lines=(p?.rows||[]).map(r=>r.travel.path?.map(pt=>xy(project(...pt)))||r.travel.line?.map(xy)).filter(Boolean);
  for(const [stroke,l] of [['#ffffff',9],[color,5.7]]){
    g.strokeStyle=stroke;g.lineWidth=l;
    for(const line of lines){g.beginPath();line.forEach(([x,y])=>g.lineTo(x,y));g.stroke()}
  }
  for(const line of lines){
    let mid=line[Math.floor(line.length*.55)];
    let next=line.slice(Math.floor(line.length*.55)).find(v=>Math.hypot(v[0]-mid[0],v[1]-mid[1])>9);
    if(!next)continue;
    g.save();g.translate(...mid);g.rotate(Math.atan2(next[1]-mid[1],next[0]-mid[0]));
    g.fillStyle=color;g.beginPath();g.arc(0,0,6,0,7);g.fill();
    g.strokeStyle='white';g.lineWidth=2;g.beginPath();g.moveTo(-1.5,-3);g.lineTo(1.5,0);g.lineTo(-1.5,3);g.stroke();g.restore()
  }
  $('#pins').innerHTML=points.map((v,i)=>{
    if(v.id==='end'&&s.round&&!s.home)return '';
    const [x,y]=xy(loc[i]),n=(p?.order.indexOf(v)??-1)+1;
    return '<button class="pin '+(!n?'origin':'')+'" data-act="'+(n?'edit':'details')+'" data-id="'+esc(v.id)+'" style="left:'+x+'px;top:'+y+'px;--accent:'+color+'" title="'+esc(v.name)+'">'+(n||icon('House',18))+'</button>'+(v.id==='start'?'<span class="originLabel" style="left:'+x+'px;top:'+y+'px">'+esc(v.name)+'</span>':'')
  }).join('');
}
function setupMap(){
  const c=$('#local');
  let pan;
  c.onpointerdown=e=>{pan=[e.clientX-camera.x,e.clientY-camera.y];c.setPointerCapture(e.pointerId)};
  c.onpointermove=e=>{if(pan){camera.x=e.clientX-pan[0];camera.y=e.clientY-pan[1];paint()}};
  c.onlostpointercapture=()=>pan=null;
  c.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?1.13:1/1.13)};
  new ResizeObserver(paint).observe(c);
}
