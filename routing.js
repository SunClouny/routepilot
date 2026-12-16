'use strict';
let roadGraph=null, routed=null, jobId=0;
const stopNodes=(list,s)=>[startPoint(s),...list,endPoint(s)].filter(Boolean);
const vectors=(list,s)=>stopNodes(list,s).map(v=>({v,...pointFor(v)}));
const coordinateKey=xy=>xy.join(',');
const optionsKey=s=>[s.mode,s.avoidTolls,s.avoidHighways,s.economy,s.price].join(':');
function pricedLeg(s,min,km,extra){
  const fuel=s.mode==='DRIVING'&&s.economy>0&&s.price>0?km/s.economy*s.price:null;
  return {min,km,fuel,cost:null,...extra};
}

class RoadGraph{
  constructor(data){
    const [n,m]=new Uint32Array(data,0,2);
    if(!n||8+4*n+12*m!==data.byteLength)throw Error('道路ファイルが不正です。');
    this.n=n;
    this.coords=new Uint16Array(data,8,n*2);
    const ints=new Uint32Array(data,8+n*4);
    this.head=new Int32Array(n).fill(-1);
    this.next=new Int32Array(m*2);
    this.to=new Uint32Array(m*2);
    this.info=new Uint32Array(m*2);
    for(let i=0;i<m;i++){
      const a=ints[3*i],b=ints[3*i+1],packed=ints[3*i+2];
      for(let j=0;j<2;j++){
        const k=2*i+j,u=j?b:a;
        this.to[k]=j?a:b;
        this.next[k]=this.head[u];this.head[u]=k;
        this.info[k]=packed;
      }
    }
    this.times=new Float64Array(n);this.dist=new Uint32Array(n);
    this.prev=new Int32Array(n);this.heap=new Uint32Array(n+1);this.pos=new Int32Array(n);
    this.ready='';
  }
  setup(s){
    const key=optionsKey(s);
    if(this.ready===key)return;
    this.ready=key;
    this.seconds=new Float32Array(this.info.length);
    const walk=s.mode==='WALKING';
    const incoming=new Uint8Array(this.n),outgoing=new Uint8Array(this.n);
    for(let k=0;k<this.info.length;k++){
      const value=this.info[k],flags=(value>>>16)&255;
      if(walk?!(flags&4):(!(flags&(k%2?2:1))||(s.avoidTolls&&(flags&8))||(s.avoidHighways&&(flags&16))))continue;
      const speed=walk?4.5:value>>>24;
      if(!speed)continue;
      this.seconds[k]=3.6*(value&65535)/speed;
      if(!(flags&16)){incoming[this.to[k]]=1;outgoing[this.to[k^1]]=1}
    }
    // Exclude detached paths and isolated parking lots when snapping a visit.
    const roots=new Int32Array(this.n).fill(-1);
    const root=i=>{while(roots[i]>=0)i=roots[i];return i};
    let main=0;
    for(let k=0;k<this.info.length;k++)if(this.seconds[k]){
      let a=root(this.to[k]),b=root(this.to[k^1]);
      if(a===b)continue;
      if(roots[b]<roots[a])[a,b]=[b,a];
      roots[a]+=roots[b];roots[b]=a;
      if(roots[a]<roots[main])main=a;
    }
    this.available=incoming;
    for(let i=0;i<this.n;i++)incoming[i]&=outgoing[i]&&root(i)===main?1:0;
  }
  coord(i){return [135.30+this.coords[i*2]/1e5,34.68+this.coords[i*2+1]/1e5]}
  snap([lon,lat]){
    const x=(lon-135.30)*1e5,y=(lat-34.68)*1e5;
    let best=700**2,node=-1;
    for(let i=0;i<this.n;i++){
      if(!this.available[i])continue;
      const dx=(x-this.coords[2*i])*.915,dy=(y-this.coords[2*i+1])*1.11;
      const d=dx*dx+dy*dy;
      if(d<best){node=i;best=d}
    }
    return node;
  }
  // Single-source Dijkstra. Keep one heap entry per node and stop after settling all targets.
  from(source,targets){
    const {times,prev,dist,heap,pos,next,head,to,seconds,info}=this;
    const pending=new Set(targets);
    times.fill(Infinity);pos.fill(0);
    times[source]=0;prev[source]=-1;dist[source]=0;
    let size=1;heap[1]=source;pos[source]=1;
    while(size&&pending.size){
      const u=heap[1],last=heap[size--];pos[u]=-1;
      if(size){
        let i=1;
        while(i*2<=size){
          let j=i*2;
          if(j<size&&times[heap[j+1]]<times[heap[j]])j++;
          if(times[heap[j]]>=times[last])break;
          heap[i]=heap[j];pos[heap[i]]=i;i=j;
        }
        heap[i]=last;pos[last]=i;
      }
      pending.delete(u);
      for(let k=head[u];k>=0;k=next[k]){
        const v=to[k],alt=times[u]+seconds[k];
        if(!seconds[k]||pos[v]<0||alt>=times[v])continue;
        times[v]=alt;dist[v]=dist[u]+(info[k]&65535);prev[v]=u;
        let i=pos[v]||++size;
        while(i>1&&times[heap[i>>1]]>alt){
          heap[i]=heap[i>>1];pos[heap[i]]=i;i>>=1;
        }
        heap[i]=v;pos[v]=i;
      }
    }
    const result=new Map();
    for(const dest of targets){
      if(!Number.isFinite(times[dest]))continue;
      const path=[];
      for(let u=dest;u!==-1;u=prev[u])path.push(this.coord(u));
      result.set(dest,{min:Math.ceil(times[dest]/60),km:dist[dest]/1000,path:path.reverse()});
    }
    return result;
  }
}

async function roadMatrix(nodes,s,progress,valid){
  if(!roadGraph)roadGraph=new RoadGraph(await loadPublicData('roads'));
  const g=roadGraph;g.setup(s);
  const ids=nodes.map(n=>g.snap(n.xy));
  const bad=ids.indexOf(-1);
  if(bad!==-1)throw Error(nodes[bad].v.name+' は北摂道路データの対象外、または付近に通行可能な道路がありません。');
  const matrix=new Map(),targets=[...new Set(ids)];
  for(const [i,a] of nodes.entries()){
    if(!valid())throw Error('計算を中断しました。');
    if(a.v.id==='end')continue;
    progress(i+1,nodes.length);
    await new Promise(resolve=>setTimeout(resolve,0));
    const row=g.from(ids[i],targets);
    for(const [j,b] of nodes.entries()){
      const edge=row.get(ids[j]);
      if(edge)matrix.set(pair(a.v,b.v),pricedLeg(s,edge.min,edge.km,{path:edge.path,engine:'local'}));
    }
  }
  return matrix;
}
function installMatrix(nodes,s,matrix,engine){
  routed={engine,options:optionsKey(s),locations:new Map(nodes.map(n=>[n.v.id,coordinateKey(n.xy)])),matrix};
}
function matchesMatrix(list,s){
  return routed&&routed.options===optionsKey(s)&&vectors(list,s).every(n=>n.xy&&routed.locations.get(n.v.id)===coordinateKey(n.xy));
}
function assemble(list,s,matrix,ordered){
  const lookup=(a,b)=>matrix.get(pair(a,b));
  if(!ordered)return optimize(list,s,lookup);
  const plan=schedule(list,s,lookup);
  return plan?rankPlans([plan]):[];
}
