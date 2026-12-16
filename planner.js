'use strict';
const minute = s => s ? Number(s.slice(0,2))*60 + Number(s.slice(3,5)) : null;
const pad = x => String(x).padStart(2,'0');
const clock = n => n==null?'—':(n>=1440?'翌'.repeat(Math.floor(n/1440)):'')+pad(Math.floor(n/60)%24)+':'+pad(n%60);
const priority = v => ({高:3,中:2,低:1})[v.priority] || 2;
const deadline = v => minute(v.at) ?? minute(v.to);
const startPoint = s => ({id:'start',name:s.start,point:s.startPoint});
const endPoint = s => s.round && (s.home||s.start) ? {id:'end',name:s.home||s.start,point:s.home?s.homePoint:s.startPoint} : !s.round && s.end ? {id:'end',name:s.end} : null;
const pair = (a,b) => a.id+'>'+b.id;

// A reported travel time applies to one directed leg in one travel mode.
function timeKey(s,a,b){
  return JSON.stringify([s.mode,s.mode==='DRIVING'&&!!s.avoidTolls,s.mode==='DRIVING'&&!!s.avoidHighways,
    a.id,a.address||a.name,b.id,b.address||b.name]);
}
function withTime(s,a,b,edge){
  if(!edge||!s.times)return edge;
  const value=s.times[timeKey(s,a,b)];
  return Number.isInteger(value)&&value>=0&&value<=1440?{...edge,original:edge.min,min:value,reported:true}:edge;
}
function manualLeg(s,a,b) {
  const dist=b.id==='end'?s.returnKm:b.km;
  const km=dist===''||dist==null?null:Number(dist);
  const time=b.id==='end'?s.returnMin:b.travel;
  const fuel=s.mode==='DRIVING'&&s.price>0&&s.economy>0&&km!=null?km/s.economy*s.price:null;
  return {min:time===''||time==null?s.allowance:Number(time),km,fuel,cost:null,manual:true};
}
function localLeg(s,a,b) {
  if(a.point==null||b.point==null||!s.demo) return manualLeg(s,a,b);
  const [x,y]=[a.point,b.point].sort((a,b)=>a-b);
  const [km,,line]=demoMap.routes[''+x+y]||[0,0,[demoMap.points[x]]];
  const min=Math.ceil(km*60/({DRIVING:24,WALKING:4.5,TRANSIT:27}[s.mode]))+(s.mode==='TRANSIT'?10:0);
  return {km,min,cost:null,demo:true,line:a.point===x?line:[...line].reverse()};
}

// All constraints use minutes from midnight on the selected date (Japan time).
function schedule(order,s,leg) {
  const start=minute(s.time), lunch=minute(s.lunch), end=endPoint(s);
  let t=start,prev=startPoint(s),rest=null,drive=0,wait=0,stay=0,buffer=0,km=0,cost=0;
  let missed=0,late=0,risk=0,prio=0,rows=[];
  const pending=()=>lunch!=null && s.breakMin>0 && !rest && start<lunch+s.breakMin;
  function pause(at) {
    rest={at,end:at+s.breakMin};
    t=rest.end;
  }
  const stops=end?[...order,end]:order;
  for(const v of stops) {
    if(pending() && t>=lunch) pause(t);
    const go=t, travel=withTime(s,prev,v,leg(prev,v,t));
    if(!travel) return null;
    const extra=v===end?0:s.buffer+(s.mode==='DRIVING'?s.park:0);
    drive+=travel.min;
    km=km==null||travel.km==null?null:km+travel.km;
    cost=cost==null||travel.cost==null?null:cost+travel.cost;
    t+=travel.min+extra;
    buffer+=extra;
    const arrival=t, target=v===end?null:deadline(v);
    const earliest=v===end?0:(minute(v.at)??minute(v.from)??0);
    if(v!==end && pending() && Math.max(earliest,t)>=lunch) {
      wait+=Math.max(0,lunch-t);
      pause(Math.max(t,lunch));
    }
    const waiting=Math.max(0,earliest-t);
    wait+=waiting;
    const slack=target==null?null:target-t;
    const delay=Math.max(0,-slack);
    if(delay){missed++;late+=delay*priority(v)}
    if(slack!=null) risk+=Math.max(0,15-slack)*priority(v);
    t+=waiting;
    const begin=t;
    if(v!==end){stay+=v.stay;t+=v.stay;prio+=(t-start)*priority(v)}
    rows.push({v,travel,go,extra,arrival,begin,leave:t,waiting:begin-arrival-(rest&&rest.at>=arrival&&rest.end<=begin?s.breakMin:0),delay,slack});
    prev=v;
  }
  const over=s.back?Math.max(0,t-minute(s.back)):0;
  return {order,rows,rest,start,finish:t,total:t-start,drive,wait,stay,buffer,km,cost,missed,late,risk,over,prio};
}

function score(p,kind,byMoney=false) {
  const tie=p.prio/Math.max(1,p.order.length)*0.0001;
  let goal=kind===1?[p.risk,p.total,p.drive]:kind===2?[byMoney?p.cost:p.km,p.drive,p.total]:[p.drive,p.total,p.risk];
  return [p.missed,p.late+p.over,p.over,...goal.map(x=>x??Infinity),tie];
}
function better(a,b) {
  if(!b) return true;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])return a[i]<b[i];
  return false;
}
function rankPlans(candidates) {
  const cash=candidates.every(p=>p.cost!=null), dist=candidates.every(p=>p.km!=null);
  return [0,1,2].map(k=>{
    let top, best;
    for(const p of candidates) {
      const tuple=score(p,k===2&&!dist&&!cash?0:k,cash);
      if(better(tuple,best)){best=tuple;top=p}
    }
    return {...top,basis:cash?'費用':dist?'距離':'移動時間'};
  });
}
function recommend(plans) {
  let idx=0;
  for(let i=1;i<plans.length;i++){
    const r=p=>[p.missed,p.late+p.over,p.total+p.risk,p.drive];
    if(better(r(plans[i]),r(plans[idx])))idx=i;
  }
  return idx;
}
function optimize(visits,s,leg) {
  if(!visits.length)return [];
  const slots=visits.flatMap((v,i)=>v.fixed?[]:[i]);
  const order=visits.slice();
  const best=Array(4), scores=Array(4);
  let money=true,dist=true;
  function consider() {
    const p=schedule(order.slice(),s,leg);
    if(!p)return;
    if(p.cost==null)money=false;
    if(p.km==null)dist=false;
    for(let k=0;k<4;k++){
      const tuple=score(p,k===3?2:k,k===3);
      if(better(tuple,scores[k])){best[k]=p;scores[k]=tuple}
    }
  }
  function swap(i,j){[order[i],order[j]]=[order[j],order[i]]}
  function permutations(n){
    if(n===slots.length){consider();return}
    for(let j=n;j<slots.length;j++){
      swap(slots[n],slots[j]);permutations(n+1);swap(slots[n],slots[j]);
    }
  }
  if(slots.length<=7) permutations(0);
  else {
    // Bounded nearest-neighbour seeds, then local improvements with fixed slots untouched.
    consider();
    for(const timed of [true,false]){
      const pool=slots.map(i=>visits[i]);
      let prev=startPoint(s);
      for(let i=0;i<order.length;i++){
        if(!visits[i].fixed) {
          const weight=v=>(timed?(deadline(v)??3000)*1e4:0)+(withTime(s,prev,v,leg(prev,v,minute(s.time)))?.min??1e6)-priority(v);
          let j=0;
          for(let k=1;k<pool.length;k++)if(weight(pool[k])<weight(pool[j]))j=k;
          order[i]=pool.splice(j,1)[0];
        }
        prev=order[i];
      }
      consider();
    }
    const limit=Math.min(2400,Math.ceil(75000/visits.length));
    for(let n=0;n<limit;n++){
      const seed=best[n%4];
      if(seed)for(const i of slots)order[i]=seed.order[i];
      const i=Math.floor(n/4)%slots.length, j=(i+1+Math.floor(n/(4*slots.length)))%slots.length;
      swap(slots[i],slots[j]);consider();
    }
  }
  if(!best[0])return [];
  return [best[0],best[1],best[money?3:dist?2:0]].map(p=>({...p,basis:money?'費用':dist?'距離':'移動時間'}));
}
function openings(p,pool,s,leg) {
  const list=[];
  p.rows.forEach((r,i)=>{
    if(r.waiting<1||r.v.id==='end')return;
    const prev=i?p.order[i-1]:startPoint(s);
    const ideas=[];
    for(const v of pool){
      if(p.order.some(c=>c.name===v.name&&c.address===v.address))continue;
      const order=p.order.slice();order.splice(i,0,v);
      const test=schedule(order,s,leg);
      if(!test||test.rows[i+1].delay||test.rows[i].delay||test.over>p.over||test.missed>p.missed)continue;
      const a=test.rows[i].travel,b=test.rows[i+1].travel;
      ideas.push({v,extra:a.min+b.min-r.travel.min,slack:test.rows[i+1].slack,prev});
    }
    list.push({r,i,ideas:ideas.sort((a,b)=>a.extra-b.extra)});
  });
  return list;
}
if(typeof module!=='undefined')module.exports={schedule,optimize,manualLeg,rankPlans,openings,clock,recommend};
