'use strict';
const RouteData=Object.create(null), loading=new Map();
const towns=['茨木市','高槻市','吹田市','摂津市','豊中市','池田市','箕面市','島本町','豊能町','能勢町'];
function completeAddress(address){
  address=String(address||'').trim();
  if(!address||/^(?:北海道|東京都|京都府|大阪府|.{2,3}県)/.test(address)||
     /^(?:[^\d\s]+市|[^\d\s]+郡[^\d\s]+[町村]|[^\d\s]+[町村])/.test(address)||
     /^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(address))return address;
  const input=addressKey(address),matches=new Set();
  for(const [city,street] of townNames){
    if(input.startsWith(street))matches.add(city);
  }
  return matches.size===1?'大阪府'+[...matches][0]+address:address;
}
const normalize=value=>String(value||'').normalize('NFKC').toLowerCase().replace(/[\s・]/g,'');
const companyKey=name=>normalize(name).replace(/株式会社|有限会社|合同会社|\([株有]\)/g,'').replace(/[ぁ-ゖ]/g,c=>String.fromCharCode(c.charCodeAt(0)+96));
const validCoords=xy=>Array.isArray(xy)&&xy.length===2&&xy.every(Number.isFinite)&&Math.abs(xy[0])<=180&&Math.abs(xy[1])<=90;

function loadPublicData(name){
  if(!loading.has(name)){
    const request=new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='./data/'+name+'.js';
      script.onload=()=>{script.remove();resolve(RouteData[name]);delete RouteData[name]};
      script.onerror=()=>reject(Error('同梱の地域データを読み込めません。ファイルの配置をご確認ください。'));
      document.head.append(script);
    }).then(async encoded=>{
      if(typeof DecompressionStream==='undefined')throw Error('地域データの展開には新しいブラウザが必要です。');
      const raw=atob(encoded),bytes=new Uint8Array(raw.length);
      for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
      const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      const res=new Response(stream);
      return name==='roads'?res.arrayBuffer():res.json();
    }).catch(e=>{loading.delete(name);throw e});
    loading.set(name,request);
  }
  return loading.get(name);
}

function searchCompanies(rows,query,area,exact=false){
  const q=companyKey(query),town=['北摂','大阪府','全国',''].includes(area)?'':normalize(area).replace(/^大阪府/,'');
  if(!q)return [];
  const top=[],others=[];
  for(const [name,address,kana] of rows){
    if(town&&!normalize(address).includes(town))continue;
    const key=companyKey(name);
    if(exact&&key!==q)continue;
    if(key===q||companyKey(kana)===q){
      top.push({name,address:'大阪府'+address});
      if(top.length>=20)break;
    }else if(others.length<20&&(key.includes(q)||companyKey(kana).includes(q)||normalize(address).includes(q))){
      others.push({name,address:'大阪府'+address});
    }
  }
  return top.concat(others).slice(0,20);
}
async function findCompanies(query,area,exact=false){
  const found=searchCompanies(await loadPublicData('north'),query,area,exact);
  if(area==='北摂'&&found.length||towns.includes(area)||found.length===20)return found;
  return found.concat(searchCompanies(await loadPublicData('osaka'),query,area,exact)).slice(0,20);
}

// Keep the full user-entered address for navigation. Town centroids are for estimates only.
function addressKey(value){
  return normalize(value).replace(/^〒?\d{3}-?\d{4}/,'').replace(/^大阪府/,'').replace(/^(三島郡|豊能郡)/,'')
    .replace(/大字/g,'').replace(/([一二三四五六七八九十]+)丁目/g,(_,num)=>{
      const digit=c=>'〇一二三四五六七八九'.indexOf(c);
      if(!num.includes('十'))return digit(num)+'-';
      const [a,b]=num.split('十');return ((a?digit(a):1)*10+(b?digit(b):0))+'-';
    }).replace(/丁目|番地?|号|[−ー‐―]/g,'-');
}
const townNames=[];
for(const [name] of addressTable){
  const match=name.match(/^((?:大阪市|堺市)[^区]+区|[^市郡]+市|[^郡]+郡[^町村]+[町村])(.+)$/);
  if(!match)continue;
  const street=addressKey(match[2]).replace(/[-0-9]+.*$/,'');
  if(street&&!townNames.some(([city,key])=>city===match[1]&&key===street))townNames.push([match[1],street]);
}
const townIndex=new Map();
for(const [name,x,y] of addressTable){
  const key=addressKey(name);
  townIndex.set(key,[x,y]);
}
function position(text){
  const str=normalize(text);
  if(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(str)){
    const xy=str.split(',').map(Number).reverse();
    if(validCoords(xy))return {xy,label:'座標'};
  }
  const station=str.replace(/^(jr|阪急|大阪メトロ|京阪|北大阪急行)/,'').replace(/駅$/,'')+'駅';
  if(Object.hasOwn(stations,station))return {xy:stations[station],label:'駅'};
  const key=addressKey(str)+'-';
  for(let i=Math.min(key.length,36);i>2;i--){
    const hit=townIndex.get(key.slice(0,i));
    if(hit&&(/^[0-9-]/.test(key.slice(i))||key[i-1]==='-'||i===key.length))return {xy:hit,label:'町丁目の代表点'};
  }
  return null;
}
function pointFor(v){
  if(validCoords(v.xy))return {xy:v.xy,label:'指定地点'};
  if(s.demo&&v.point!=null){
    const [x,y]=demoMap.points[v.point];
    return {xy:[(3588+x/4096)*360/4096-180,Math.atan(Math.sinh(Math.PI*(1-2*(1623+y/4096)/4096)))*180/Math.PI],label:'サンプル'};
  }
  return position(v.address||v.name);
}

// Match a pasted list in one pass over each directory, including duplicate names.
// Only one unambiguous match may be offered for confirmation.
async function resolveCompanies(nodes,area,valid){
  const wanted=new Map(),selections=[];
  for(const node of nodes){
    const key=companyKey(node.v.name);
    if(!key)continue;
    if(!wanted.has(key))wanted.set(key,{nodes:[],matches:[]});
    wanted.get(key).nodes.push(node);
  }
  if(!wanted.size)return selections;
  const region=['北摂','大阪府','全国',''].includes(area)?'':normalize(area).replace(/^大阪府/,'');
  for(const part of ['north','osaka']){
    if(!valid()||!wanted.size||part==='osaka'&&towns.includes(area))break;
    const rows=await loadPublicData(part);
    for(let i=0;i<rows.length;i++){
      if(i&&i%25000===0){
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!valid())return [];
      }
      const [name,address]=rows[i],item=wanted.get(companyKey(name));
      if(!item||item.matches.length>1||region&&!normalize(address).includes(region))continue;
      item.matches.push('大阪府'+address);
    }
    if(area==='北摂'&&part==='north'){
      for(const [key,item] of wanted){
        if(item.matches.length){selections.push(item);wanted.delete(key)}
      }
    }
  }
  return selections.concat([...wanted.values()]).flatMap(({nodes,matches})=>
    matches.length===1&&position(matches[0])?nodes.map(node=>({node,address:matches[0]})):[]);
}
