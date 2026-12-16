'use strict';

// Google Maps URLs are navigation links, never fetched or embedded by this app.
const mapsBase='https://www.google.com/maps/';
const placeText=v=>String(v.address||v.name||'').trim().replaceAll('|',' ');
function mapsSearch(v){
  const name=String(v.name||'').trim(),address=String(v.address||'').trim();
  const query=address&&name!==address?[name,address].filter(Boolean).join(' '):name||address;
  if(!query)throw Error('企業名または住所を入力してください。');
  const args=new URLSearchParams({api:'1',query});
  if(v.placeId)args.set('query_place_id',v.placeId);
  const url=mapsBase+'search/?'+args;
  if(url.length>2048)throw Error('企業名か住所が長すぎます。短くしてください。');
  return url;
}
function mapsURL(nodes,mode,nav=false){
  const q=new URLSearchParams({api:'1',travelmode:mode.toLowerCase()});
  const add=(key,v)=>{q.set(key,placeText(v));if(v.placeId)q.set(key+'_place_id',v.placeId)};
  if(nav)q.set('dir_action','navigate');
  else if(placeText(nodes[0]))add('origin',nodes[0]);
  add('destination',nodes.at(-1));
  const via=nodes.slice(1,-1);
  if(via.length){
    q.set('waypoints',via.map(placeText).join('|'));
    if(via.every(v=>v.placeId))q.set('waypoint_place_ids',via.map(v=>v.placeId).join('|'));
  }
  const avoid=[s.avoidTolls&&'tolls',s.avoidHighways&&'highways'].filter(Boolean);
  if(mode==='DRIVING'&&avoid.length)q.set('avoid',avoid.join(','));
  return mapsBase+'dir/?'+q;
}
function mapLinks(p,desktop=false){
  const nodes=[startPoint(s),...p.rows.map(r=>r.v)],links=[];
  const span=s.mode==='TRANSIT'?1:desktop?10:4;
  for(let i=0;i<nodes.length-1;){
    let j=Math.min(i+span,nodes.length-1);
    while(j>i+1){
      const part=nodes.slice(i,j+1),via=part.slice(1,-1);
      if(mapsURL(part,s.mode).length<=2048&&(!via.some(v=>v.placeId)||via.every(v=>v.placeId)))break;
      j--;
    }
    const part=nodes.slice(i,j+1),url=mapsURL(part,s.mode);
    if(url.length>2048)throw Error('「'+nodes[j].name+'」付近の住所が長すぎます。短くしてから開いてください。');
    links.push({part,url,first:i,last:j,text:(nodes[i].name||'現在地')+' → '+nodes[j].name});i=j;
  }
  return links;
}
function qrMatrix(url){
  // All non-ASCII names are already UTF-8 percent encoded by URLSearchParams.
  const code=qrcode(0,'M');
  code.addData(url,'Byte');code.make();
  return code;
}
function drawQR(canvas,url){
  const code=qrMatrix(url),side=code.getModuleCount(),quiet=4,scale=6;
  canvas.width=canvas.height=(side+quiet*2)*scale;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle='#000';
  for(let y=0;y<side;y++)for(let x=0;x<side;x++)if(code.isDark(y,x))
    ctx.fillRect((x+quiet)*scale,(y+quiet)*scale,scale,scale);
}
const currentLabel=()=>s.start||'現在地';
const routeTitle=(i=selected)=>db.plan.compared?'ルート'+('ABC'[i]):'入力した順番';
const phoneView=()=>matchMedia('(max-width:900px), (pointer:coarse)').matches;

function dock(){
  const p=active();
  const home=endPoint(s);
  if(!p&&home&&visits.some(v=>v.status==='訪問完了')){
    $('#handoff').innerHTML='<a class="primary big" rel="noopener noreferrer" target="_blank" href="'+esc(mapsURL([home],s.mode,true))+'">'+icon('Navigation')+(s.round?'帰着先':'最終目的地')+'へナビ</a>';
    return;
  }
  $('#handoff').innerHTML=p?
    btn('maps','ExternalLink','Google マップで開く','primary big')+
    btn('qr','QrCode','QRコード','btn qrBtn','','スマホ用QRコード')+
    btn('links','Link2','','btn shareLink','','リンクをコピー'):
    btn('add','Plus','訪問先を追加','primary big');
}
let transfer=null;
function sendRoute(kind,i=selected){
  const plan=plans[i];
  if(!plan)throw Error('先に訪問先を追加してください。');
  if(s.round&&!s.start&&!s.home)throw Error('出発地点に戻るには、帰着先の住所または駅名を入力してください。');
  const desktop=kind==='maps'&&!phoneView();
  const parts=mapLinks(plan,desktop);
  if(kind==='maps'&&parts.length===1){
    window.open(parts[0].url,'_blank','noopener,noreferrer');return;
  }
  transfer={parts,index:0,showCode:kind==='qr',route:i,desktop};
  if(kind==='links'&&parts.length===1){
    const fallback=()=>{transferDialog();const result=$('#linkResult');result.innerHTML='<label>選択してコピー<textarea readonly>'+esc(parts[0].url)+'</textarea></label>';result.querySelector('textarea').select()};
    if(!navigator.clipboard?.writeText)return fallback();
    navigator.clipboard.writeText(parts[0].url).then(()=>notify('Google マップのリンクをコピーしました'),fallback);
    return;
  }
  transferDialog();
}
function transferDialog(){
  const {parts,index,showCode,route,desktop}=transfer;
  const part=parts[index],multi=parts.length>1;
  const reason=s.mode==='TRANSIT'?'乗換検索は1区間ずつ開きます。':(desktop?'PCは9':'スマホは3')+'経由地までを目安に、同じ地点で次の区間につなぎます。';
  const options=s.mode!=='DRIVING'?'':[s.avoidTolls&&'有料道路回避',s.avoidHighways&&'高速道路回避'].filter(Boolean).join('・');
  const step=multi?'<div class="pager">'+small('prevSegment','ChevronLeft','前の区間')+'<strong>区間 '+(index+1)+' / '+parts.length+'</strong>'+small('nextSegment','ChevronRight','次の区間')+'</div>':'';
  const stops=part.part.map((v,j)=>{
    const n=part.first+j;
    const label=v.id==='start'?'発':v.id==='end'?'着':n;
    return '<li><b>'+label+'</b><div>'+esc(v.name||'現在地')+(v.address&&v.name!==v.address?'<small>'+esc(v.address)+'</small>':'')+'</div></li>';
  }).join('');
  show(showCode?'スマホでルートを開く':'Google マップへの入力',
    '<div class="transfer"><div class="transferInfo">'+icon(modes[s.mode][0])+modes[s.mode][1]+' ・ '+routeTitle(route)+(options?' ・ '+options:'')+'</div>'+
    (multi?'<p class="hint">'+reason+'</p>':'')+step+
    (showCode?'<canvas id="routeQR" aria-label="区間のGoogle マップ用QRコード"></canvas><p class="scan">スマホのカメラで読み取ってください</p>':'')+
    '<ol class="sendStops">'+stops+'</ol>'+
    '<a class="primary big" rel="noopener noreferrer" target="_blank" href="'+esc(part.url)+'">'+icon('ExternalLink')+(multi?'区間 '+(index+1)+' を開く':'Google マップで開く')+'</a>'+
    '<div class="linkActions">'+btn('copySegment','Copy','リンクをコピー','btn')+btn('toggleCode',showCode?'List':'QrCode',showCode?'地点のみ表示':'QRコード','btn')+'</div>'+
    (multi?btn('copyAll','Copy','全区間のリンクをまとめてコピー','text full'):'')+
    '<div id="linkResult"  role="status"></div><p class="hint">リンクに含めるのは地点と移動条件です。時刻やメモは含みません。道路回避などの反映はGoogle マップで確認してください。</p></div>');
  if(multi){
    modal.querySelector('[data-act="prevSegment"]').disabled=index===0;
    modal.querySelector('[data-act="nextSegment"]').disabled=index===parts.length-1;
  }
  if(showCode)drawQR($('#routeQR'),part.url);
}
function toggleQR(){
  if(transfer.desktop&&!transfer.showCode){
    const offset=transfer.parts[transfer.index].first;
    transfer.parts=mapLinks(plans[transfer.route],false);
    transfer.index=transfer.parts.findIndex(p=>p.first<=offset&&p.last>offset);
    transfer.desktop=false;
  }
  transfer.showCode=!transfer.showCode;
  transferDialog();
}
async function copySegment(all=false){
  const result=$('#linkResult');
  const url=all?transfer.parts.map((p,i)=>'区間 '+(i+1)+' / '+transfer.parts.length+'\n'+p.url).join('\n\n'):transfer.parts[transfer.index].url;
  try{await navigator.clipboard.writeText(url);result.textContent=all?'全区間のリンクをコピーしました。':'この区間のリンクをコピーしました。'}
  catch{result.innerHTML='<label>リンクを選択してコピー<textarea readonly>'+esc(url)+'</textarea></label>';result.querySelector('textarea').select()}
}
function searchCompany(v){
  if(!v){
    const fields=$('#dialogform').elements;
    v={name:fields.namedItem('name').value,address:completeAddress(fields.city.value,fields.address.value)};
  }
  window.open(mapsSearch(v),'_blank','noopener,noreferrer');
}
function timesDialog(focusIndex){
  const p=active(),legs=p.rows.map((r,i)=>({r,from:p.order[i-1]||startPoint(s)}));
  const rows=legs.map(({r,from},i)=>{
    const val=r.travel.reported?r.travel.min:'';
    const url=mapsURL([from,r.v],s.mode);
    return '<div class="timeEntry"><div><small>'+esc(from.name||'現在地')+' から</small><strong>'+esc(r.v.name)+'</strong>'+
     (url.length<=2048?'<a target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+icon('ExternalLink',14)+'マップで確認</a>':'')+'</div>'+
     '<label><input type="number" min="0" max="1440" inputmode="numeric" aria-label="区間'+(i+1)+'の移動時間" name="leg'+i+'" value="'+val+'" placeholder="'+(r.travel.original??r.travel.min)+'">分</label></div>';
  }).join('');
  show('移動時間を反映','<p class="hint">Google マップで確認した時間を区間ごとに入力します。空欄は元の見込み時間に戻ります。訪問順を保ったまま予定を更新します。</p>'+rows,'予定に反映',fields=>{
    s.times??={};
    legs.forEach(({r,from},i)=>{
      const key=timeKey(s,from,r.v),value=fields['leg'+i];
      if(value==='')delete s.times[key];else s.times[key]=value;
    });
    // Preserve all selected alternatives, including schedules restored from disk.
    plans=plans.map(plan=>{
      const edges=new Map();
      plan.rows.forEach((r,i)=>{
        const {reported,original,...base}=r.travel;
        if(reported)base.min=original;
        edges.set(pair(plan.order[i-1]||startPoint(s),r.v),base);
      });
      return {...schedule(plan.order,s,(a,b)=>edges.get(pair(a,b))),basis:plan.basis};
    });
    rec=recommend(plans);closeModal();save();view=tab='timeline';render();notify('移動時間を反映しました');
  });
  if(focusIndex!=='')modal.querySelector('[name="leg'+focusIndex+'"]')?.focus();
}
