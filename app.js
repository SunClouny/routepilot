'use strict';
const $=q=>document.querySelector(q);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=(i,n=18)=>'<svg class="icon" aria-hidden="true" width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+glyphs[i]+'</svg>';
const colors=['#2165f5','#8555e9','#059e85'], titles=['移動時間優先','アポイント優先','移動距離優先'];
const modes={DRIVING:['CarFront','自動車'],TRANSIT:['TrainFront','電車・バス'],WALKING:['Footprints','徒歩']};
const yenText=n=>n==null?'取得不可':'¥'+Math.round(n).toLocaleString('ja-JP');
const kmText=n=>n==null?'取得不可':n.toFixed(1)+' km';
const duration=n=>n==null?'取得不可':(n>=60?Math.floor(n/60)+'時間':'')+(n%60||!n?n%60+'分':'');
const today=()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'});
const dateText=d=>new Date(d+'T12:00:00+09:00').toLocaleDateString('ja-JP',{year:'numeric',month:'long',day:'numeric',weekday:'short',timeZone:'Asia/Tokyo'});
const uid=()=>crypto.randomUUID();
function visit(name='',address='',at='',stay=30,point=null){
  return {id:uid(),name,address,at,stay,point,status:'未訪問',priority:'中',from:'',to:'',fixed:false,memo:'',travel:'',km:'',placeId:''};
}
function settings(demo=false){
  return {demo,date:today(),time:'09:00',start:demo?'新大阪駅':'',startPoint:demo?0:null,home:'',homePoint:null,round:demo,end:'',back:'18:00',mode:'DRIVING',lunch:'12:00',breakMin:60,buffer:5,park:0,allowance:20,returnMin:'',returnKm:'',avoidTolls:false,avoidHighways:false,times:{},economy:'',price:'',area:'北摂'};
}
function newPlan(demo,defaultStart=''){
  const visits=demo?[
    visit('株式会社北摂テクノ','豊中市走井1丁目','09:45',30,1),
    visit('箕面精機株式会社','箕面市船場東2丁目','',45,2),
    visit('茨木産業株式会社','茨木市駅前3丁目','11:55',30,3),
    visit('高槻フーズ株式会社','高槻市三島江1丁目','',45,4),
    visit('株式会社摂津物流','摂津市三島1丁目','15:45',30,5)
  ]:[];
  const config=settings(demo);
  if(!demo)config.start=defaultStart;
  return {s:config,visits,orders:null,index:0};

}
const keyDB='routepilot-v1';
function initial(){return {version:1,defaultStart:'',plan:newPlan(true),favorites:[],history:[],saved:[]}}
let db;
try{db=JSON.parse(localStorage.getItem(keyDB))||initial()}catch{db=initial()}
db.defaultStart??='';
let compared=false;
let inlineOpen=false,inlineDraft=null,inlineResults=[];
let {s,visits}=db.plan,plans=[],selected=db.plan.index||0,view='map',tab='map',rec=0,toastTimeout;
const active=()=>plans[selected],remaining=()=>visits.filter(v=>v.status==='未訪問');
const engine=()=>active()?.rows[0]?.travel.engine;
const local=(a,b)=>localLeg(s,a,b);
const orderedList=()=>[...(active()?.order||remaining()),...visits.filter(v=>v.status!=='未訪問')];
const matching=v=>db.favorites.findIndex(f=>f.name===v.name&&f.address===v.address);
function notify(msg){
  $('#toast').textContent=msg;$('#toast').classList.add('show');clearTimeout(toastTimeout);
  toastTimeout=setTimeout(()=>$('#toast').classList.remove('show'),4200);
}
function save(){
  delete db.limits;
  db.plan={s,visits,index:selected,compared,orders:plans.map(p=>p.order.map(v=>v.id))};
  if(engine()){
    const links=new Map();
    for(const p of plans)p.rows.forEach((r,i)=>{
      const key=pair(p.order[i-1]||startPoint(s),r.v);
      const {km,min,path}=r.travel;
      if(!path)return;
      const line=path.filter((v,j)=>j%Math.ceil(path.length/120)===0||j===path.length-1);
      links.set(key,{km,min:r.travel.original??min,path:line});
    });
    db.plan.route={source:engine(),links:[...links]};
  }
  try{localStorage.setItem(keyDB,JSON.stringify(db))}catch{notify('端末への保存に失敗しました。バックアップを取得してください。')}
}
function openPlan(plan){
  s=plan.s;visits=plan.visits;compared=plan.compared??(s.demo||!!plan.route);selected=plan.index||0;routed=null;
  const list=remaining();
  if(plan.route&&list.length){
    const matrix=new Map(plan.route.links.map(([key,v])=>[key,pricedLeg(s,v.min,v.km,{path:v.path,engine:plan.route.source})]));
    const nodes=vectors(list,s);
    if(nodes.every(n=>n.xy)){installMatrix(nodes,s,matrix,plan.route.source);routed.restored=true}
  }
  if(list.length&&plan.orders?.length===3){
    plans=plan.orders.map(ids=>{
      const p=schedule(ids.map(id=>list.find(v=>v.id===id)),s,(a,b)=>routed?.matrix.get(pair(a,b))||local(a,b));
      return {...p,basis:p.km!=null?'距離':'移動時間'};
    });
  }else plans=optimize(list,s,local);
  rec=recommend(plans);if(!active())selected=rec;
  view='map';tab=s.demo?'map':'editplan';save();render();fit();
}
function recalc(specified=false){
  // Preserve the displayed order after edits. A new search is always explicit.
  const pending=remaining(),before=active()?.order||[];
  const previous=before.filter(v=>pending.includes(v));
  const list=specified?pending:previous.concat(pending.filter(v=>!previous.includes(v)));
  visits=list.concat(visits.filter(v=>v.status!=='未訪問'));
  compared=false;
  if(list.length&&matchesMatrix(list,s)){
    const fresh=assemble(list,s,routed.matrix,true);
    if(fresh.length){plans=fresh;selected=rec=0;save();render();fit();return}
  }
  routed=null;
  plans=list.length?rankPlans([schedule(list,s,local)]):[];
  selected=rec=0;save();render();fit();
}
function useCurrent(){
  if(s.round&&s.start&&!s.home){s.home=s.start;s.homePoint=s.startPoint}
  s.start='';s.startPoint=null;
  if(!s.home)s.round=false;
}
function btn(a,i,t='',cls='',id='',title=''){
  return '<button type="button" class="'+cls+'" data-act="'+a+'" data-id="'+esc(id)+'" '+(title?'title="'+esc(title)+'" aria-label="'+esc(title)+'"':'')+'>'+(i?icon(i):'')+t+'</button>';
}
const small=(a,i,title,id='',extra='')=>btn(a,i,'','square '+extra,id,title);
const link=(url,label,i='ExternalLink')=>'<a class="btn" target="_blank" rel="noopener noreferrer" href="'+esc(url)+'">'+icon(i)+label+'</a>';
function header(){
  const navs=btn('plan','Route','ルート作成','nav active')+btn('favorites','Star','お気に入り','nav')+btn('history','History','訪問履歴','nav');
  $('#header').innerHTML='<div class="wordmark"><img width="35" height="35" src="logo.svg" alt="">RoutePilot</div><nav>'+navs+'</nav><div class="right">'+
  (s.demo?btn('sampleInfo','Info','サンプル','demo'):btn('settings','ShieldCheck','端末内','demo free'))+btn('new','Plus','<span>新規プラン</span>','btn new','','新規プラン')+'<i></i>'+small('settings','Settings','設定')+'</div>';
  $('#mobile').innerHTML=[['editplan','SlidersHorizontal','プラン'],['map','Map','地図'],['timeline','ListOrdered','予定'],['favorites','Star','お気に入り'],['history','History','履歴']].map(([a,i,t])=>btn(a,i,t,tab===a?'active':'')).join('');
  document.body.dataset.tab=tab;
}
function panel(){
  if(inlineOpen)rememberInline($('#inlineVisit'));
  const scroll=$('#panel .scroll')?.scrollTop||0;
  const order=orderedList();
  const timeField='<label class="control time">'+icon('Clock3',17)+'<input type="time" aria-label="出発時刻" data-set="time" value="'+s.time+'"></label>';
  $('#panel').innerHTML=`
  <div class="scroll">
    <section class="basic">
      <div class="heading"><h2>出発設定</h2>${btn('details','SlidersHorizontal','詳細設定','text')}</div>
      <div class="field"><span>訪問日</span><label class="control date">${icon('CalendarDays')} ${esc(dateText(s.date))} ${icon('ChevronDown',16)}<input type="date" aria-label="訪問日" data-set="date" value="${s.date}"></label></div>
      <div class="field"><span>交通手段</span><div class="transport">${Object.entries(modes).map(([k,[i,t]])=>btn('mode',i,t,s.mode===k?'chosen':'',k)).join('')}</div></div>
      <div class="field"><div class="split captions"><span class="originTitle">出発地点${btn('originSettings','Bookmark',db.defaultStart?'既定を変更':'既定を設定','preset','','既定の出発地を設定')}</span><span>出発時刻</span></div>
      <div class="split"><div class="control">${icon('MapPin',17)}<input aria-label="出発地点" maxlength="200" data-set="start" value="${esc(s.start)}" placeholder="空欄で現在地">${small('locate','LocateFixed','Google マップで現在地を使用')}</div>${timeField}</div></div>
      <label class="check"><input type="checkbox" data-set="round" ${s.round?'checked':''}>${s.home&&s.round?'帰着先：'+esc(s.home):'出発地点に戻る'}</label>
      ${!s.round?'<input data-set="end" aria-label="最終目的地" value="'+esc(s.end)+'" placeholder="最終目的地（任意）">':''}
    </section>
    <section class="stops"><div class="heading"><h2>訪問先 <b class="count">${visits.length}件</b></h2>${btn('bulk','Upload','一括登録','text')+small('add','Plus','訪問先を追加','','quick text')}</div>
    <div id="list">${order.map((v,i)=>stopRow(v,i)).join('')||'<div class="empty">住所や会社名を入力してください。<br>Excelから複数行を貼り付けられます。</div>'}</div>
    ${inlineOpen?inlineForm():btn('add','Plus','訪問先を追加','dashed')}
    ${active()?btn('optimize','Sparkles','訪問順を整理','btn full mobileSort'):''}
    </section>
  </div>`;
  $('#panel .scroll').scrollTop=scroll;
}
function inlineForm(){
  const v=inlineDraft||visit();
  return `<form id="inlineVisit" class="inlineVisit">
    <div class="inlineHead"><strong>訪問先を追加</strong>${small('cancelInline','X','追加を閉じる')}</div>
    <div class="form">
      ${input(v,'name','企業名','text','maxlength="150" placeholder="企業名・事業所名"','full')}
      ${input(v,'address','住所','text','maxlength="200" placeholder="例　鮎川4-7-28"','full')}
      <p class="hint">町名から市町を特定できる場合は自動補完します。</p>
      ${input(v,'at','希望到着時刻','time')}${num(v,'stay','滞在予定（分）')}
      ${select(v,'priority','訪問優先度',['高','中','低'])}
      ${check(v,'fixed','順序を固定')}${check(v,'star','お気に入り登録')}
      <label class="full">メモ<textarea name="memo" maxlength="2000">${esc(v.memo)}</textarea></label>
    </div>
    <div class="inlineActions">${btn('inlineSearch','Search','法人名簿で検索','btn')}${btn('inlineMap','MapPinSearch','Google マップで検索','btn')}</div>
    <div id="inlineMatches" aria-live="polite">${inlineResults.map((item,i)=>listBtn('inlinePick','MapPin','<span>'+esc(item.name)+'<small>'+esc(item.address)+'</small></span>',i)).join('')}</div>
    <div id="inlineError" role="alert" class="inlineError"></div>
    <button type="submit" class="primary full">追加する</button>
  </form>`;
}
function rememberInline(form){
  if(!form)return;
  inlineDraft||=visit();
  for(const el of form.elements){
    if(!el.name)continue;
    inlineDraft[el.name]=el.type==='checkbox'?el.checked:el.type==='number'&&el.value!==''?Number(el.value):el.value;
  }
}
function openInline(){
  inlineOpen=true;inlineDraft||=visit();
  if(modal.open)closeModal();
  if(matchMedia('(max-width:900px)').matches){tab='editplan';header()}
  panel();
  const form=$('#inlineVisit');
  form.scrollIntoView({block:'nearest'});
  form.elements.namedItem('name').focus({preventScroll:true});
}
function stopRow(v,i){
  const done=v.status!=='未訪問';
  return `<div class="stop ${done?'done':''}" data-row="${v.id}" ${!done?'draggable="true"':''}>
    <span class="grip">${icon('GripVertical',16)}</span><span class="number">${done?icon(v.status==='訪問完了'?'Check':'X',15):i+1}</span>
    <button class="company" data-act="edit" data-id="${v.id}"><strong>${v.fixed?icon('Lock',12):''}${esc(v.name)}</strong><small>${esc(v.address||(v.placeId?'Google Maps で選択済み':'住所未登録'))}</small></button>
    <button class="slot" data-act="edit" data-id="${v.id}">${done?esc(v.status):`<strong class="${v.at?'':'muted'}">${esc(v.at||'指定なし')}</strong><small>${v.stay}分</small>`}</button>
    ${small('companyMap','MapPinSearch',v.name+' をGoogle マップで検索',v.id,'lookup')}
    ${small('delete','Trash2',v.name+' を削除',v.id,'removeStop')}
    ${small('menu','EllipsisVertical','訪問先の操作',v.id)}
  </div>`;
}
function topbar(){
  const p=active();
  const actions=p?btn('times','Clock3','<span>移動時間を入力</span>','float','','移動時間を入力')+
    (view==='timeline'?btn('now','RefreshCw','再計算','float'):btn('navigate','Navigation','次へナビ','float goNext')):'';
  $('#topbar').innerHTML='<div class="switch">'+btn('map','Map','地図',view==='map'?'on':'')+btn('timeline','ListOrdered','予定表',view==='timeline'?'on':'')+'</div><div class="tools">'+actions+'</div>';
  $('#timeline').hidden=view!=='timeline';$('#map').hidden=view!=='map';
  const badge=!p?'':engine()?'道路の概算':s.demo?'':'移動の見込み';
  $('#controls').innerHTML='<div class="zoom">'+small('fit','Maximize','全体を表示')+'<div>'+small('in','Plus','拡大')+small('out','Minus','縮小')+'</div></div>'+
    '<div class="credit"><a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>'+
    '<div class="mapmode">'+(badge?btn('mapInfo','Info',badge,'float'):'')+'</div>';
  if(view==='map')paint();else $('#timeline').innerHTML=timeline(p);
  dock();
}
function risks(p){return p.missed?p.missed+'件の遅刻':p.over?'帰着 '+p.over+'分超過':p.risk?'余裕15分未満':'遅刻リスク低'}
function reason(p){return p.missed||p.over?'遅刻件数と超過時間を優先して選択しました。':p.risk?'所要時間が短く、予定時刻内に到着できる見込みです。':'各アポイントに余裕を確保し、所要時間を抑えられます。'}
function comparison(){
  const p=active();
  if(!p||!compared){
    $('#comparison').innerHTML='<div class="heading"><h2>入力したルート</h2><div class="actions">'+(p?btn('optimize','Sparkles','訪問順を整理','btn sort')+btn('export','Download','出力','text'):'')+'</div></div>'+
      (p?'<div class="orderLine">'+[currentLabel(),...p.rows.map(r=>r.v.name)].map(n=>'<span>'+esc(n)+'</span>').join(icon('ChevronRight',15))+'</div>'+
       '<div class="summary">'+icon('Clock3',16)+'移動の見込み '+duration(p.drive)+'　'+(s.round?'帰着':'終了')+' '+clock(p.finish)+'　'+risks(p)+'</div>':
       '<p class="hint">'+(visits.length?'未訪問の企業はありません。':'訪問先を入力すると、その順番でGoogle マップを開けます。')+'</p>');
    return;
  }
  $('#comparison').innerHTML=`
  <div class="heading"><h2>訪問順の比較</h2><div class="actions">${btn('optimize','Sparkles','訪問順を整理','btn sort')}${p?btn('compare','Table2','詳細比較','text')+'<i></i>'+btn('export','Download','出力'+icon('ChevronDown',14),'text'):''}</div></div>
  <div class="cards">${plans.map((r,k)=>`<div class="routeChoice"><button class="option ${k===selected?'active':''}" data-act="select" data-id="${k}" style="--color:${colors[k]}" aria-pressed="${k===selected}">
    <div class="cardhead"><b>${'ABC'[k]}</b><strong>${titles[k]}</strong>${k===rec?'<em>おすすめ</em>':''}</div>
    <div class="metrics"><div><small>移動時間</small><strong>${r.drive>=60?Math.floor(r.drive/60)+'<span>時間</span>':''}${r.drive%60}<span>分</span></strong></div><div><small>移動距離</small><strong>${r.km==null?'<span>取得不可</span>':r.km.toFixed(1)+'<span>km</span>'}</strong></div></div>
    <div class="cardfoot"><span>${icon('Flag',15)}${s.round?'帰着':'終了'} ${clock(r.finish)}</span><span class="${r.missed||r.over?'danger':r.risk?'caution':'safe'}">${icon(r.risk||r.over?'CircleAlert':'CircleCheck',15)}${risks(r)}</span></div>
  </button>${btn('routeMap','ExternalLink','マップで開く','text openChoice',k,'ルート'+'ABC'[k]+'をGoogle マップで開く')}</div>`).join('')}</div>
  ${p?'':'<div class="empty">'+(visits.length?'未訪問の企業はありません。':'訪問先を登録すると、3つのルートを比較できます。')+'</div>'}`;
}
function render(){header();panel();topbar();comparison();document.documentElement.style.setProperty('--route',colors[selected])}
function warnings(p){
  const late=p.rows.filter(r=>r.delay).map(r=>esc(r.v.name)+'に'+r.delay+'分遅刻');
  if(p.over)late.push('帰着希望を'+p.over+'分超過');
  if(!late.length)return '';
  const others=plans.findIndex(x=>x.missed<p.missed||x.missed===p.missed&&x.over<p.over);
  const alt=others>=0?'ルート'+('ABC'[others])+'もご確認ください。':'出発を早めるか、'+esc([...p.order].sort((a,b)=>priority(a)-priority(b)||b.stay-a.stay)[0].name)+'の訪問を別日に移す案をご検討ください。';
  return '<p class="warning">'+late.join('、')+'。'+alt+'</p>';
}
function timeline(p){
  if(!p)return '<div class="empty">未訪問の企業がありません。</div>'+completedRows();
  const next=p.order[0];
  const rest=p.rest?'<div class="rest">'+icon('Coffee')+clock(p.rest.at)+' 〜 '+clock(p.rest.end)+'　昼休憩</div>':'';
  let rows='<div class="originrow">'+icon('House')+s.time+'　'+esc(currentLabel())+' を出発</div>';
  p.rows.forEach((r,i)=>{
    const v=r.v,tr=r.travel,end=v.id==='end';
    if(p.rest?.end===r.go)rows+=rest;
    rows+='<div class="leg">'+icon(modes[s.mode][0],16)+duration(tr.min)+'　'+kmText(tr.km)+(r.extra?'　予備 '+r.extra+'分':'')+
    (tr.reported?'　入力済み':'')+small('times','Pencil','この区間の移動時間を入力',i)+'</div>';
    if(p.rest&&p.rest.at>=r.arrival&&p.rest.end<=r.begin)rows+=rest;
    if(end){rows+='<div class="originrow">'+icon('Flag')+clock(r.arrival)+'　'+esc(v.name)+' に到着</div>';return}
    rows+=`<div class="event" draggable="true" data-row="${v.id}"><span class="grip">${icon('GripVertical')}</span><span class="number">${i+1}</span>
      <div class="eventbody"><button data-act="edit" data-id="${v.id}"><strong>${esc(v.name)}</strong></button>
      <small>${esc(v.address||'住所未登録')}</small>
      <div>${clock(r.arrival)} 到着　${r.waiting?r.waiting+'分待機　':''}${clock(r.begin)} 〜 ${clock(r.leave)}（${v.stay}分）</div>
      ${r.delay?'<b class="danger">'+r.delay+'分遅刻</b>':''}${v.memo?'<small>'+esc(v.memo)+'</small>':''}</div>
      <label class="check"><input type="checkbox" data-complete="${v.id}">完了</label></div>`;
  });
  return '<div class="timelinebody"><div class="heading"><h2>'+routeTitle()+' の予定</h2>'+link(mapsURL([next],s.mode,true),'次へナビ','Navigation')+'</div>'+note(p)+warnings(p)+rows+btn('gaps','Clock','空き時間・飛び込み候補','btn full')+completedRows()+attribution(p)+'</div>';
}
function completedRows(){return visits.filter(v=>v.status!=='未訪問').map(v=>btn('edit','CircleCheck',esc(v.name)+'　'+v.status,'text full',v.id)).join('')}
function note(p){
  const hasTown=p.rows.some(r=>pointFor(r.v)?.label==='町丁目の代表点')||pointFor(startPoint(s))?.label==='町丁目の代表点';
  const text=engine()==='local'?'端末内の道路データによる概算です。':engine()?'以前の保存データです。':s.demo?'サンプルの概算です。':'手動の移動見込みです。';
  return '<p class="hint">'+text+(hasTown?' 町丁目の代表点を含みます。建物の入口はナビで確認してください。':'')+
    (p.rows.some(r=>r.travel.manual&&!r.travel.reported)?' 未入力の移動時間は一律'+s.allowance+'分で計画。':'')+
    (s.mode==='TRANSIT'?' 時刻表・乗換はGoogle マップで確認してください。':' 渋滞・実際の規制は反映しません。')+'</p>';
}
function attribution(p){
  const legacy=p.rows.some(r=>r.travel.engine==='geo'||r.v.source==='geo');
  return '<p class="hint">'+(legacy?'<a href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> · ':'')+'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a> · <a href="./privacy.html" target="_blank">出典・利用条件</a></p>';
}

const modal=$('#modal');
let submitAction=null,results=[],chosenPlace=null,suggestions=[];
function closeModal(){modal.close();submitAction=null;modal.innerHTML=''}
function show(title,body,action='',callback=null,wide=false){
  submitAction=callback;
  modal.className=wide?'wide':'';
  modal.innerHTML='<form id="dialogform"><div class="modalhead"><h2>'+esc(title)+'</h2>'+small('close','X','閉じる')+'</div><div class="body">'+body+'</div><div role="alert" class="error"></div>'+
   (action?'<div class="bottom">'+btn('close','','キャンセル','btn')+'<button type="submit" class="primary">'+esc(action)+'</button></div>':'')+'</form>';
  if(!modal.open)modal.showModal();
  modal.scrollTop=0;
}
function error(e){
  let message=String(e?.message||e);
  if(inlineOpen&&!modal.open&&$('#inlineError')){$('#inlineError').textContent=message;return}
  if(modal.open&&$('.error')){$('.error').textContent=message;$('.error').scrollIntoView({block:'nearest'})}
  else notify(message);
}
modal.onsubmit=async e=>{
  e.preventDefault();
  if(!submitAction)return;
  const b=e.submitter;
  if(b)b.disabled=true;
  try{
    const fields={};
    for(const el of e.target.elements){
      if(!el.name)continue;
      fields[el.name]=el.type==='checkbox'?el.checked:el.type==='number'&&el.value!==''?Number(el.value):el.value.trim();
    }
    await submitAction(fields);
  }catch(e){error(e)}finally{if(b)b.disabled=false}
};
const input=(obj,k,label,type='text',attrs='',cl='')=>'<label class="'+cl+'">'+label+'<input name="'+k+'" type="'+type+'" value="'+esc(obj[k])+'" '+attrs+'></label>';
const num=(o,k,t,required=true)=>input(o,k,t,'number','min="0" max="1440" '+(required?'required':''));
const check=(o,k,t)=>'<label class="check"><input type="checkbox" name="'+k+'" '+(o[k]?'checked':'')+'>'+t+'</label>';
const select=(o,k,t,opts)=>'<label>'+t+'<select name="'+k+'">'+opts.map(n=>'<option '+(o[k]===n?'selected':'')+'>'+n+'</option>').join('')+'</select></label>';
const listBtn=(act,i,t,id='',cls='')=>btn(act,i,t,'listbtn '+cls,id);
function validateVisit(v){
  if(!v.name?.trim()&&!v.address?.trim())throw Error('企業名または住所を入力してください。');
  if(!['高','中','低'].includes(v.priority))throw Error('優先度は高・中・低で指定してください。');
  for(const n of [v.stay,v.travel,v.km])if(n!==''&&(!Number.isFinite(+n)||+n<0||+n>10000))throw Error('滞在時間、移動時間、距離は0以上の数値で入力してください。');
  if(!Number.isInteger(+v.stay)||!Number.isInteger(+v.travel))throw Error('時間は分単位の整数を指定してください。');
}
function record(v,status){
  if(status!==v.status&&status==='訪問完了'){
    useCurrent();
    if(s.date===today())s.time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'});
  }
  if(status!==v.status&&status!=='未訪問')db.history.unshift({date:s.date,time:new Date().toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'}),name:v.name,address:v.address,status});
  v.status=status;
}
function editVisit(old){
  const v=old||visit();
  chosenPlace=null;
  results=[];
  show(old?'訪問先の編集':'訪問先を追加',`<div class="form">
    ${input(v,'name','企業名','text','maxlength="150" placeholder="企業名・事業所名"','full')}
    ${input(s,'area','検索エリア','text','list="areas"')}<datalist id="areas">${['北摂',...towns,'大阪府'].map(x=>'<option>'+x+'</option>').join('')}</datalist>
    ${btn('search','Search','法人名簿で検索','btn search')}
    <div class="full" id="matches"></div>
    ${btn('companyMap','MapPinSearch','Google マップで検索','btn full')}
    ${input(v,'address','住所','text','maxlength="200" placeholder="例　鮎川4-7-28"','full')}
    <p class="hint">町名から市町を特定できる場合は自動補完します。同じ町名が複数ある場合は市町名を入力してください。法人名簿は本店の情報です。</p>
    ${input(v,'at','希望到着時刻','time')}${num(v,'stay','滞在予定（分）')}
    ${select(v,'priority','訪問優先度',['高','中','低'])}${select(v,'status','状態',['未訪問','訪問完了','キャンセル'])}
    ${check(v,'fixed','順序を固定')}${check({star:matching(v)>=0},'star','お気に入り登録')}
    <label class="full">メモ<textarea name="memo" maxlength="2000">${esc(v.memo)}</textarea></label>
    ${old?btn('delete','Trash2','訪問先を削除','text danger',v.id):''}
  </div>`,old?'変更を保存':'追加する',data=>{
    const {area,star,...vals}=data;
    vals.address=completeAddress(vals.address);
    const updated={...v,...vals,name:vals.name||vals.address};
    validateVisit(updated);
    const index=matching(v);
    if(v.address!==vals.address||v.name!==vals.name||chosenPlace){
      updated.point=null;updated.placeId='';delete updated.xy;delete updated.source;
    }
    if(chosenPlace&&chosenPlace.address===vals.address&&chosenPlace.xy){
      updated.xy=chosenPlace.xy;updated.source=chosenPlace.source;
    }
    if(!old)visits.push(v);
    const status=updated.status;
    Object.assign(v,{...updated,status:v.status});
    record(v,status);
    if(index>=0)db.favorites.splice(index,1);
    if(star&&matching(v)<0)db.favorites.push({...v});
    s.area=area||'北摂';closeModal();recalc();notify(old?'訪問先を更新しました':'訪問先を追加しました');
  });
}
const companyCredit='<a href="https://www.houjin-bangou.nta.go.jp/download/zenken/index.html" target="_blank" rel="noopener">国税庁法人番号公表サイト（国税庁）</a>を加工 · 2026年11月末';
async function search(button){
  const form=$('#dialogform').elements,q=(form.namedItem('name').value.trim()||form.address.value.trim()),target=$('#matches');
  if(!q)throw Error('企業名または住所を入力してください。');
  const run=++jobId;
  const valid=()=>target.isConnected&&run===jobId;
  try{
    button.disabled=true;target.textContent='大阪府の法人名簿を検索中…';
    const found=await findCompanies(q,form.area.value);
    if(!valid())return;
    results=found;
    target.innerHTML='<div class="hint">'+companyCredit+'<br>'+(found.length?'所在地を選んでください。':'候補がありません。住所を直接入力できます。')+'</div>'+
     found.map((item,i)=>listBtn('pick','MapPin','<span>'+esc(item.name)+'<small>'+esc(item.address)+'</small></span>',i)).join('');
  }catch(e){target.textContent='検索できませんでした。';throw e}finally{button.disabled=false}
}
function detailDialog(){
  show('詳細設定',`<div class="form">
    ${input(s,'back','帰着希望時刻','time')}${num(s,'buffer','移動予備時間（分）')}
    ${input(s,'lunch','昼休憩の開始','time')}${num(s,'breakMin','休憩時間（分）')}
    ${num(s,'allowance','手動の標準移動（分）')}${num(s,'returnMin','最終区間の移動（分）',false)}
    ${input(s,'returnKm','最終区間の距離（km）','number','min="0" step="any"')}
    ${s.round&&s.home?input(s,'home','帰着地点','text','','full'):''}
    <p class="hint">休憩時間を0分にすると昼休憩を省きます。移動・面談中の場合は終了後に休憩します。</p>
    <h3>自動車</h3>
    ${check(s,'avoidTolls','有料道路を回避')}${check(s,'avoidHighways','高速道路を回避')}

    ${num(s,'park','駐車余裕（分）')}${input(s,'economy','燃費（km/L）','number','min="0.1" step="any"')}
    ${input(s,'price','燃料単価（円/L）','number','min="1" step="any"')}
    <p class="hint">道路回避は確約できません。渋滞・高速料金は取得しません。燃料費は走行距離と入力値から計算します。</p>
    <h3>予定の変更</h3>${btn('now','RefreshCw','現在時刻から再計算','btn full')}
    </div>`,'設定を保存',values=>{Object.assign(s,values);closeModal();recalc()});
}
function bulk(){
  show('訪問先の一括登録',`<div class="form">
    <p class="hint">1行に1社ずつ貼り付けます。住所だけ、または企業名だけでもGoogle マップで開けます。列はタブかカンマで区切ります。</p>
    <label class="full">企業名、住所、希望到着時刻、滞在時間（分）、優先度、メモ
    <textarea name="paste" style="height:140px" placeholder="株式会社サンプル,大阪府茨木市,10:00,30,高&#10;サンプル商事"></textarea></label>
    <label class="full">または Excel（.xlsx）・CSVを選択<input id="file" type="file" accept=".csv,.tsv,.xlsx,.txt"></label>
    <p class="hint">ファイル選択時は先頭シートを優先します。住所だけのリストも先頭列に貼り付けられます。</p>
    ${btn('template','FileDown','CSVひな形','text full')}
  </div>`,'一括追加',async({paste})=>{
    const file=$('#file').files[0],form=$('#dialogform');
    const incoming=asVisits(file?await tableFile(file):parseTable(paste));
    if(!form.isConnected)return;
    if(!incoming.length)throw Error('取り込める企業がありません。');
    if(incoming.length+visits.length>300)throw Error('1プラン300件以内に分けてください。');
    visits.push(...incoming);closeModal();recalc();notify(incoming.length+'件を登録しました');
  });
}
function menu(v){
  show(v.name,listBtn('edit','Pencil','訪問先を編集',v.id)+listBtn('star','Star',matching(v)<0?'お気に入りに追加':'お気に入りから削除',v.id)+
   (v.status==='未訪問'?listBtn('up','ArrowUp','上へ移動',v.id)+listBtn('down','ArrowDown','下へ移動',v.id)+listBtn('complete','CircleCheck','訪問完了',v.id)+listBtn('cancel','X','訪問をキャンセル',v.id):listBtn('reopen','RotateCcw','未訪問に戻す',v.id))+
   listBtn('delete','Trash2','削除',v.id,'danger'));
}
function favorites(){
  show('お気に入り',db.favorites.map((v,i)=>'<div class="item"><div>'+esc(v.name)+'<small>'+esc(v.address)+'</small></div>'+btn('useFav','Plus','追加','btn',i)+small('unstar','Star','お気に入りから削除',i,'favorite')+'</div>').join('')||'<p class="empty">訪問先の編集画面から登録できます。</p>');
}
function historyDialog(){
  show('訪問履歴','<h3>保存したプラン</h3>'+(db.saved.map((p,i)=>'<div class="item"><div>'+esc(p.s.date)+'　'+p.visits.length+'件<small>'+esc(p.s.start)+' 発</small></div>'+btn('loadPlan','FolderOpen','開く','btn',i)+'</div>').join('')||'<small>新規プラン作成時に現在の内容を保存します。</small>')+'<h3>活動記録</h3>'+(db.history.map(v=>'<div class="item"><div>'+esc(v.name)+'<small>'+esc(v.date)+' '+esc(v.time)+'　'+esc(v.address)+'</small></div>'+esc(v.status)+'</div>').join('')||'<small>訪問完了やキャンセルを記録します。</small>'));
}
function changePlan(next){
  inlineOpen=false;inlineDraft=null;inlineResults=[];
  if(visits.length)db.saved.unshift(structuredClone(db.plan));
  closeModal();openPlan(next);
  $('#panel .scroll').scrollTop=0;
  if(!visits.length){tab='editplan';header();$('[data-set="start"]').focus()}
}
function compare(){
  const sum=(p,k)=>p.rows.every(r=>r.travel[k]!=null)?p.rows.reduce((t,r)=>t+r.travel[k],0):null;
  const rows=[
    ['訪問順序',p=>p.order.map((v,i)=>(i+1)+'. '+v.name).join('\n')],
    ['移動時間',p=>duration(p.drive)],['移動距離',p=>kmText(p.km)],['総滞在時間',p=>duration(p.stay)],
    ['総待機時間',p=>duration(p.wait)],['休憩・予備',p=>duration((p.rest?s.breakMin:0)+p.buffer)],
    ['総所要時間',p=>duration(p.total)],['概算交通費',p=>yenText(p.cost)],
    ...(s.mode==='DRIVING'?[['高速料金',p=>yenText(sum(p,'toll'))],['燃料費',p=>yenText(sum(p,'fuel'))]]:[]),
    ['出発予定',p=>clock(p.start)],['帰着・終了',p=>clock(p.finish)],['遅刻リスク',risks],
    ['時間内に訪問',p=>p.order.length-p.missed+' / '+p.order.length+' 件']
  ];
  const html='<div class="table"><table><tr><th>比較項目</th>'+titles.map((t,i)=>'<th style="color:'+colors[i]+'">'+('ABC'[i])+' '+t+'</th>').join('')+'</tr>'+rows.map(([label,f])=>'<tr><th>'+label+'</th>'+plans.map(p=>'<td>'+esc(f(p))+'</td>').join('')+'</tr>').join('')+'</table></div>';
  show('ルートの詳細比較','<p class="info">ルート'+('ABC'[rec])+' がおすすめです。'+reason(plans[rec])+'</p>'+note(active())+warnings(active())+html+'<p class="hint">Cの比較基準は'+plans[2].basis+'です。費用不明時は距離、距離不明時は移動時間を使います。最適な訪問順が同一になる場合があります。</p>'+attribution(active()),'',null,true);
}
function setDefaultOrigin(){
  const existing=db.defaultStart;
  const prefill=existing||(!s.demo?s.start:'');
  show('既定の出発地',`<div class="form">
    ${input({origin:prefill},'origin','住所・会社名・駅名','text','maxlength="200" autocomplete="off" placeholder="例　新大阪駅"','full')}
    ${s.start&&s.start!==prefill?btn('fillOrigin','MapPin','今の出発地点を入力','btn full'):''}
    ${existing?btn('clearOrigin','RotateCcw','既定を解除する','text full'):''}
    <p class="hint">このブラウザで作成する新規プランに自動入力します。空欄で保存すると、Google マップで現在地を使用します。</p>
    <label class="check full"><input name="apply" type="checkbox">このプランにも反映</label>
    </div>`,'保存する',({origin,apply})=>{
      const previous=db.defaultStart;
      db.defaultStart=origin;
      try{localStorage.setItem(keyDB,JSON.stringify(db))}
      catch{db.defaultStart=previous;throw Error('保存できませんでした。ブラウザの保存設定や空き容量を確認してください。')}
      closeModal();
      if(apply&&origin!==s.start){
        if(!origin)useCurrent();
        else{s.start=origin;s.startPoint=null;s.home='';s.homePoint=null}
        recalc();
      }else panel();
      notify(origin?'既定の出発地を保存しました':'既定の出発地を解除しました');
    });
}
function preferences(){
  show('設定とデータ',`<div class="form">
    <h3>既定の出発地</h3>
    ${btn('originSettings','Bookmark','<span>'+esc(db.defaultStart||'未設定（現在地）')+'</span>'+icon('ChevronRight',16),'btn full originPref')}
    <h3>Google マップにまとめて入力</h3>
    <p class="hint">企業名や住所を入力し、一覧の左端をドラッグして並べ替えます。出発地点が空欄のときは、Google マップで現在地を使います。訪問完了後は残りの地点だけを開きます。</p>
    <p class="hint">カメラでQRコードを読み取ると、スマホで同じ訪問順を開けます。移動時間はマップで確認し「移動時間を入力」で予定に反映できます。</p>
    <h3>このブラウザのデータ</h3>
    ${btn('backup','Download','バックアップ','btn')}${btn('restore','Upload','復元する','btn')}
    ${btn('sampleInfo','Route','サンプルを開く','text full')}
    <p class="hint">訪問先と履歴はこのブラウザに保存します。バックアップやQRコードの共有先にご注意ください。<a href="./privacy.html" target="_blank" rel="noopener">出典・利用条件とプライバシー</a></p>
  </div>`);
}
function verifyBackup(data){
  const validTime=x=>typeof x==='string'&&(!x||/^([01]\d|2[0-3]):[0-5]\d$/.test(x));
  function validVisit(v){
    validateVisit(v);
    return typeof v.id==='string'&&/^[a-f0-9-]{36}$/.test(v.id)&&typeof v.name==='string'&&typeof v.address==='string'&&
      [v.at,v.to,v.from].every(validTime)&&Number.isInteger(v.stay)&&[null,0,1,2,3,4,5,6,7].includes(v.point)&&['訪問完了','キャンセル','未訪問'].includes(v.status);
  }
  function validPlan(p){
    const o=p.s;
    if(o.times&&(typeof o.times!=='object'||!Object.values(o.times).every(n=>Number.isInteger(n)&&n>=0&&n<=1440)))return false;
    if(p.route&&(!['local','geo'].includes(p.route.source)||!p.route.links.every(([key,v])=>typeof key==='string'&&Number.isInteger(v.min)&&v.min>=0&&v.min<=20000&&Number.isFinite(v.km)&&v.km>=0&&Array.isArray(v.path)&&v.path.length>0&&v.path.length<=121&&v.path.every(validCoords))))return false;
    if(!Object.hasOwn(modes,o.mode)||!/^\d{4}-\d\d-\d\d$/.test(o.date)||isNaN(Date.parse(o.date))||!o.time||![o.time,o.lunch,o.back].every(validTime))return false;
    if(![o.start,o.home,o.end,o.area].every(v=>typeof v==='string')||![o.returnMin,o.returnKm??'',o.price,o.economy].every(v=>v===''||Number.isFinite(v)))return false;
    if(![o.startPoint,o.homePoint].every(v=>v===null||v===0)||![o.breakMin,o.buffer,o.park,o.allowance].every(v=>Number.isInteger(v)&&v>=0&&v<=1440))return false;
    if(p.visits.length>300||!p.visits.every(validVisit)||new Set(p.visits.map(v=>v.id)).size!==p.visits.length)return false;
    const keys=p.visits.filter(v=>v.status==='未訪問').map(v=>v.id).sort().join(',');
    return [0,1,2].includes(p.index)&&[0,3].includes(p.orders.length)&&p.orders.every(ids=>ids.slice().sort().join(',')===keys);
  }
  if(data.defaultStart!==undefined&&(typeof data.defaultStart!=='string'||data.defaultStart.length>200))throw Error('既定の出発地を確認してください。');
  if(data.version!==1||!validPlan(data.plan)||!data.saved.every(validPlan)||!data.favorites.every(validVisit)||!Array.isArray(data.history))throw Error('RoutePilot のバックアップ形式を確認してください。');
}
function restore(){
  show('バックアップの復元','<p class="warning">この端末のプラン・履歴・設定を選択したファイルの内容で置き換えます。必要に応じて先にバックアップを取得してください。</p><input type="file" id="restore" accept=".json" required>','置き換えて復元',async()=>{
    const file=$('#restore').files[0];
    if(file.size>5000000)throw Error('5MB以下のファイルを選んでください。');
    const data=JSON.parse(await file.text());
    verifyBackup(data);localStorage.setItem(keyDB,JSON.stringify(data));location.reload();
  });
}
function exportDialog(){
  show('スケジュールの出力',note(active())+listBtn('copy','Copy','コピー')+listBtn('csv','FileSpreadsheet','CSVをダウンロード')+listBtn('print','Printer','印刷')+listBtn('backup','Database','登録データをバックアップ'));
}
async function sendOutput(a){
  const table=outputTable(active());
  if(a==='copy'){
    const text=table.map(row=>row.join('\t')).join('\n');
    try{await navigator.clipboard.writeText(text);closeModal();notify('コピーしました')}
    catch{show('テキストを選択してコピー','<textarea id="copytext" style="height:240px">'+esc(text)+'</textarea>');$('#copytext').select()}
  }else if(a==='csv'){
    download('訪問予定-'+s.date+'.csv','text/csv;charset=utf-8',csv(table));closeModal();
  }else{
    $('#print').innerHTML='<h2>'+s.date+'　訪問スケジュール</h2>'+note(active())+warnings(active())+'<table>'+table.map(row=>'<tr>'+row.map(cell=>'<td>'+esc(cell)+'</td>').join('')+'</tr>').join('')+'</table>'+attribution(active());
    closeModal();window.print();
  }
}
function nowDialog(){
  show('残りの訪問を再計算','<p class="hint">未訪問の'+remaining().length+'件を、日本時間の現在時刻から再計算します。帰着地点は維持します。</p><div class="form">'+input(s,'start','出発地点','text','placeholder="空欄でGoogle マップの現在地"','full')+'</div>','再計算する',({start})=>{
    if(s.round&&!s.home){s.home=s.start;s.homePoint=s.startPoint}
    if(start!==s.start)s.startPoint=null;
    s.start=start;s.time=new Date().toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'});s.date=today();closeModal();recalc();view=tab='timeline';render();
  });
}
function run(ordered=false){
  const list=remaining();
  if(!list.length){notify('未訪問の訪問先を登録してください');return}
  if(!s.start){manualPlan(ordered);return}
  if(s.mode==='TRANSIT'||s.demo&&list.every(v=>v.point!=null)&&s.startPoint!=null&&(s.round||!s.end)){
    manualPlan(ordered);return;
  }
  calculate(ordered).catch(error);
}
function manualPlan(ordered=false){
  closeModal();routed=null;
  const list=remaining();
  plans=ordered?rankPlans([schedule(list,s,local)]):optimize(list,s,local);
  compared=!ordered;selected=rec=recommend(plans);view=tab='map';save();render();fit();
  notify(s.demo?'サンプルのルートを計算しました':'手入力の移動時間で予定を計算しました');
}
async function calculate(ordered){
  const list=remaining(),run=++jobId;
  show('訪問順を整理','<p id="progress">地点を確認中…</p>'+btn('close','X','中断','btn full'));
  const status=$('#progress'),valid=()=>status.isConnected&&run===jobId;
  const progress=(i,n)=>{status.textContent='端末内で道路を探索中'+'　'+i+' / '+n};
  try{
    const nodes=vectors(list,s);
    const unknown=nodes.filter(n=>!n.xy&&!n.v.address);
    const resolved=await resolveCompanies(unknown,s.area,valid);
    if(!valid())return;
    if(resolved.length){
      show('本店所在地を確認', '<p class="hint">'+companyCredit+'。訪問する場所と一致するか確認してください。</p>'+
       resolved.map(({node,address})=>'<div class="item"><span>'+esc(node.v.name)+'<small>'+esc(address)+'</small></span></div>').join(''),'住所を適用して続ける',()=>{
         for(const {node:{v},address} of resolved){
           if(v.id==='start')s.start=address;
           else if(v.id==='end'){if(s.round)s.home=address;else s.end=address}
           else v.address=address;
         }
         save();panel();return calculate(ordered);
       });return;
    }
    const unresolved=nodes.filter(n=>!n.xy);
    if(unresolved.length){
      show('位置を確認してください','<p class="hint">大阪府の町丁目、北摂周辺の駅名、または緯度,経度を指定してください。同名の法人は編集画面から所在地を選べます。</p>'+
       unresolved.map(n=>listBtn(['start','end'].includes(n.v.id)?'fixOrigin':'edit','MapPin',esc(n.v.name),n.v.id==='end'&&s.round?'start':n.v.id)).join('')+btn('manual','ListOrdered','手動の見込み時間で計画する','btn full'));return;
    }
    if(nodes.length>42)throw Error('道路計算は発着を含む42地点までです。プランを分けるか手動計算をお使いください。');
    const matrix=await roadMatrix(nodes,s,progress,valid);
    if(valid())finishRoute(nodes,list,matrix,ordered,'local');
  }catch(e){if(valid())routeError(e,ordered)}
}
function finishRoute(nodes,list,matrix,ordered,source){
  const fresh=assemble(list,s,matrix,ordered);
  if(!fresh.length)throw Error('全地点を結ぶ経路がありません。位置と道路条件を確認してください。');
  installMatrix(nodes,s,matrix,source);
  compared=!ordered;plans=fresh;selected=rec=recommend(plans);closeModal();view=tab='map';save();render();fit();
  const approx=nodes.filter(n=>n.label==='町丁目の代表点').length;
  notify('端末内で道路経路を計算しました'+(approx?' · 町丁目の代表点 '+approx+'地点':''));
}
function routeError(e,ordered){
  show('経路の検索を停止しました','<p class="warning">'+esc(e.message)+'</p>'+
    btn('maps','ExternalLink','入力順でGoogle マップを開く','primary full')+
    btn('manual','ListOrdered','手動の移動時間を使用','btn full',ordered?'1':'0'));
}
function registered(){
  const list=[...db.favorites,...db.saved.flatMap(x=>x.visits)];
  if(s.demo)list.push(visit('千里オフィス（例）','吹田市山田南','',15,6),visit('江坂商事（例）','吹田市江坂町','',15,7));
  const unique=new Map();
  for(const v of list)if(!visits.some(x=>x.name===v.name&&x.address===v.address))unique.set(v.name+'|'+v.address,{...v,id:uid(),at:'',from:'',to:'',fixed:false,status:'未訪問'});
  return [...unique.values()];
}
function gaps(){
  suggestions=[];
  const p=active(),pool=registered();
  const existing=new Map(p.rows.map((r,i)=>[pair(p.order[i-1]||startPoint(s),r.v),r.travel]));
  const list=openings(p,pool,s,(a,b)=>existing.get(pair(a,b))||local(a,b));
  show('空き時間・飛び込み候補','<p class="hint">お気に入りと保存プランの企業を追加の移動時間順に表示します。新規区間は手動の見込み時間で判定します。実際の訪問前に経路を再確認してください。</p>'+
    (list.map(({r,i,ideas})=>'<h3>'+esc(r.v.name)+' の前に '+r.waiting+'分</h3>'+ (ideas.map(idea=>{
      suggestions.push({...idea,i});
      return '<div class="item"><div>'+esc(idea.v.name)+'<small>滞在 '+idea.v.stay+'分・移動差 '+idea.extra+'分・次の予定までの余裕 '+idea.slack+'分</small></div>'+btn('insert','Plus','追加','btn',suggestions.length-1)+'</div>';
    }).join('')||'<small>時間内に訪問できる候補はありません。</small>')).join('')||'<div class="empty">待機時間はありません。</div>'));
}
function reorder(id,target){
  const list=active().order.slice(),from=list.findIndex(v=>v.id===id);
  const to=typeof target==='number'?target:list.findIndex(v=>v.id===target);
  if(from<0||to<0||to>=list.length||from===to)return;
  if(list[from].fixed||list[to].fixed){notify('順序の固定を解除してから移動してください');return}
  const loose=list.filter(v=>!v.fixed),pos=loose.indexOf(list[to]);
  loose.splice(pos,0,...loose.splice(loose.indexOf(list[from]),1));
  const hadRoute=engine();
  visits=[...list.map(v=>v.fixed?v:loose.shift()),...visits.filter(v=>v.status!=='未訪問')];
  closeModal();recalc(true);
  if(hadRoute&&!engine())run(true);else notify('指定順で再計算しました');
}
async function action(b){
  const {act:a,id}=b.dataset,v=visits.find(v=>v.id===id),p=active();
  switch(a){
    case 'close':jobId++;closeModal();break;
    case 'plan':case 'map':case 'timeline':case 'editplan':
      tab=a==='plan'?'map':a;if(tab!=='editplan')view=tab;header();topbar();break;
    case 'settings':preferences();break;
    case 'originSettings':setDefaultOrigin();break;
    case 'fillOrigin':case 'clearOrigin':{
      const field=$('#dialogform').elements.namedItem('origin');
      field.value=a==='fillOrigin'?s.start:'';
      field.focus();break;
    }
    case 'companyMap':searchCompany(v);break;
    case 'times':timesDialog(id);break;
    case 'maps':case 'qr':case 'links':sendRoute(a);break;
    case 'routeMap':sendRoute('maps',+id);break;
    case 'toggleCode':toggleQR();break;
    case 'copyAll':await copySegment(true);break;
    case 'copySegment':await copySegment();break;
    case 'prevSegment':case 'nextSegment':transfer.index+=a==='prevSegment'?-1:1;transferDialog();break;
    case 'navigate':window.open(mapsURL([p.order[0]],s.mode,true),'_blank','noopener,noreferrer');break;
    case 'mapInfo':show('経路と位置の精度',note(p)+attribution(p)+p.rows.map(r=>'<div class="item"><span>'+esc(r.v.name)+'</span><small>'+esc(pointFor(r.v)?.label||'位置未指定')+'</small></div>').join(''));break;
    case 'fixOrigin':closeModal();tab='editplan';header();document.querySelector('[data-set="'+id+'"]')?.focus();break;
    case 'sampleInfo':show('サンプルプラン','<p>北摂エリアの架空の企業5社を巡る体験用プランです。道路形状を参考にした概算で、方向規制、渋滞、時刻表や通行料金は反映しません。実際の運転や移動には使用しないでください。</p><p class="hint">現在のプランは訪問履歴から開けます。</p>','サンプルを読み込む',()=>changePlan(newPlan(true)));break;
    case 'new':show('新規プラン','<p>訪問先があるプランは履歴に保存します。</p><p class="info">出発地点　'+esc(db.defaultStart||'現在地（Google マップで指定）')+'</p><p class="hint">データはこのブラウザに保存されます。北摂の道路経路と大阪府の法人検索を無料で利用できます。</p>','新規作成',()=>changePlan(newPlan(false,db.defaultStart)));break;
    case 'history':historyDialog();break;
    case 'loadPlan':changePlan(db.saved.splice(+id,1)[0]);break;
    case 'favorites':favorites();break;
    case 'useFav':visits.push({...db.favorites[+id],id:uid(),status:'未訪問'});closeModal();recalc();notify('訪問先に追加しました');break;
    case 'unstar':db.favorites.splice(+id,1);save();favorites();break;
    case 'star':if(matching(v)<0)db.favorites.push({...v});else db.favorites.splice(matching(v),1);save();closeModal();notify('お気に入りを更新しました');break;
    case 'mode':s.mode=id;recalc();break;
    case 'details':detailDialog();break;
    case 'add':openInline();break;
    case 'cancelInline':inlineOpen=false;inlineDraft=null;inlineResults=[];panel();break;
    case 'inlineSearch':{
      const form=$('#inlineVisit'),target=$('#inlineMatches');
      rememberInline(form);
      const query=inlineDraft.name.trim()||inlineDraft.address.trim();
      if(!query)throw Error('企業名または住所を入力してください。');
      const id=++jobId;
      b.disabled=true;target.textContent='大阪府の法人名簿を検索中…';
      try{
        const found=await findCompanies(query,s.area);
        if(!target.isConnected||id!==jobId)return;
        inlineResults=found;
        target.innerHTML='<div class="hint">'+companyCredit+'<br>'+(found.length?'所在地を選んでください。':'候補がありません。住所を直接入力できます。')+'</div>'+found.map((item,i)=>listBtn('inlinePick','MapPin','<span>'+esc(item.name)+'<small>'+esc(item.address)+'</small></span>',i)).join('');
      }finally{if(b.isConnected)b.disabled=false}
      break;
    }
    case 'inlinePick':{
      const form=$('#inlineVisit'),item=inlineResults[+id];
      rememberInline(form);inlineDraft.name=item.name;inlineDraft.address=item.address;
      form.elements.namedItem('name').value=item.name;form.elements.address.value=item.address;
      $('#inlineMatches').innerHTML='<div class="hint">'+esc(item.name)+' · '+esc(item.address)+'<br>'+companyCredit+'</div>';
      break;
    }
    case 'inlineMap':{
      const form=$('#inlineVisit');rememberInline(form);
      window.open(mapsSearch({name:inlineDraft.name,address:completeAddress(inlineDraft.address)}),'_blank','noopener,noreferrer');break;
    }
    case 'edit':editVisit(v);break;
    case 'menu':menu(v);break;
    case 'search':await search(b);break;
    case 'pick':{
      const item=results[+id],form=$('#dialogform').elements;
      form.namedItem('name').value=item.name;
      form.address.value=item.address;
      chosenPlace=item;
      $('#matches').innerHTML='<small>'+esc(item.name)+' · '+esc(item.address)+'</small><div class="hint">'+companyCredit+'</div>';break;
    }
    case 'delete':show('訪問先を削除','<p>'+esc(v.name)+' をプランから削除しますか？</p>','削除する',()=>{visits=visits.filter(x=>x!==v);closeModal();recalc()});break;
    case 'up':case 'down':reorder(id,p.order.indexOf(v)+(a==='up'?-1:1));break;
    case 'complete':case 'cancel':case 'reopen':
      record(v,{complete:'訪問完了',cancel:'キャンセル',reopen:'未訪問'}[a]);
      closeModal();recalc();notify(v.status==='訪問完了'?'完了しました。次は現在地から出発します':v.status+'に変更しました');break;
    case 'bulk':bulk();break;
    case 'template':download('企業リスト.csv','text/csv',csv([['企業名','住所','希望到着時刻','滞在時間','優先度','メモ','開始','終了','移動時間','距離']]));break;
    case 'locate':useCurrent();recalc();notify('Google マップを開いたときに現在地を使用します');break;
    case 'now':nowDialog();break;
    case 'optimize':run();break;
    case 'manual':manualPlan(id==='1');break;
    case 'select':{
      const left=$('.cards').scrollLeft;selected=+id;save();render();$('.cards').scrollLeft=left;
      if(tab==='map'&&matchMedia('(max-width:900px)').matches)document.querySelectorAll('.option')[selected].scrollIntoView({block:'nearest',inline:'center'});
      break;
    }
    case 'compare':compare();break;
    case 'export':exportDialog();break;
    case 'backup':download('RoutePilot-'+today()+'.json','application/json',JSON.stringify(db));break;
    case 'restore':restore();break;
    case 'print':case 'csv':case 'copy':await sendOutput(a);break;
    case 'in':case 'out':zoom(a==='in'?1.3:1/1.3);break;
    case 'fit':fit();break;
    case 'gaps':gaps();break;
    case 'insert':{
      const {v,i}=suggestions[+id],order=p.order.slice(),real=engine();
      order.splice(i,0,v);visits=order.concat(visits.filter(x=>x.status!=='未訪問'));closeModal();recalc(true);if(real&&!engine())run(true);break;
    }
  }
}
document.addEventListener('input',e=>{
  if(e.target.closest('#inlineVisit')){
    rememberInline($('#inlineVisit'));
    if(['name','address'].includes(e.target.name)){inlineResults=[];$('#inlineMatches').replaceChildren()}
  }
});
document.addEventListener('submit',e=>{
  if(e.target.id!=='inlineVisit')return;
  e.preventDefault();
  const form=e.target;
  try{
    rememberInline(form);
    const v={...inlineDraft,address:completeAddress(inlineDraft.address.trim())};
    v.name=v.name.trim()||v.address;
    validateVisit(v);
    if(visits.length>=300)throw Error('1プラン300件以内に分けてください。');
    if(v.star&&matching(v)<0)db.favorites.push({...v});
    delete v.star;visits.push(v);
    inlineDraft=visit();inlineResults=[];form.remove();recalc();
    const next=$('#inlineVisit');
    next.scrollIntoView({block:'nearest'});
    next.elements.namedItem('name').focus({preventScroll:true});
    notify('訪問先を追加しました');
  }catch(err){$('#inlineError').textContent=err.message}
});
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');
  if(b)action(b).catch(error);
});
document.addEventListener('change',e=>{
  const el=e.target,k=el.dataset.set;
  if(k){
    if(!el.value&&['date','time'].includes(k)){el.value=s[k];return}
    s[k]=el.type==='checkbox'?el.checked:el.value.trim();
    if(k==='start'){
      s.startPoint=null;
      if(s.start)s.home='';
      else if(!s.home)s.round=false;
      if(!s.round&&!$('[data-set=end]'))$('[data-set=round]').parentElement.insertAdjacentHTML('afterend','<input data-set="end" aria-label="最終目的地" value="'+esc(s.end)+'" placeholder="最終目的地（任意）">');
      $('[data-set=round]').nextSibling.textContent=s.home&&s.round?'帰着先：'+s.home:'出発地点に戻る';
    }
    if(k==='start'||k==='end'){
      routed=null;
      const list=remaining();
      const order=active()?.order||list;
      plans=order.length?rankPlans([schedule(order,s,local)]):[];compared=false;selected=rec=0;save();topbar();comparison();
      $('[data-set=round]').checked=s.round;
      const rows=orderedList();$('#list').innerHTML=rows.map((v,i)=>stopRow(v,i)).join('')||'<div class="empty">訪問先を登録してください。</div>';
      document.documentElement.style.setProperty('--route',colors[selected]);return;
    }
    recalc();
  }
  if(el.dataset.complete)action({dataset:{act:'complete',id:el.dataset.complete}}).catch(error);
});
modal.oncancel=()=>{jobId++};
let dragging=null;
function highlight(row){
  document.querySelectorAll('.dragover').forEach(el=>el.classList.remove('dragover'));
  if(row&&row.dataset.row!==dragging)row.classList.add('dragover');
}
document.ondragstart=e=>{
  const row=e.target.closest('[data-row]');
  if(!row||row.classList.contains('done'))return;
  dragging=row.dataset.row;e.dataTransfer.setData('text/plain',dragging);
};
document.ondragover=e=>{if(dragging){e.preventDefault();highlight(e.target.closest('[data-row]'))}};
document.ondrop=e=>{
  if(!dragging)return;
  e.preventDefault();const target=e.target.closest('[data-row]');
  if(target)reorder(dragging,target.dataset.row);
  dragging=null;highlight();
};
document.ondragend=()=>{dragging=null;highlight()};
document.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch'||!e.target.closest('.grip'))return;
  const row=e.target.closest('[data-row]');dragging=row.dataset.row;
  row.setPointerCapture(e.pointerId);
  row.onpointermove=ev=>highlight(document.elementFromPoint(ev.clientX,ev.clientY)?.closest('[data-row]'));
  row.onpointerup=()=>{const t=$('.dragover');if(t)reorder(dragging,t.dataset.row);dragging=null;highlight()};
  row.onpointercancel=()=>{dragging=null;highlight()};
});
setupMap();
openPlan(db.plan);
