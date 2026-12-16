const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync(f,'utf8');
const visit=(id,address)=>({id,name:'訪問先'+id,address,memo:'非公開のメモ',stay:20,priority:'中'});
const context=()=>{
  const c=vm.createContext({URLSearchParams,qrcode:require('../vendor/qrcode.js'),s:{mode:'DRIVING',start:'新大阪駅',time:'09:00',round:true,buffer:5,park:0}});
  for(const f of ['planner.js','handoff.js'])vm.runInContext(read(f),c);
  return c;
};
test('Google マップ検索は社名と住所だけを含み、記号をエンコードする',()=>{
  const c=context(),v={name:'甲 & 乙 #支店',address:'大阪府茨木市 A+B',memo:'秘密'};
  const u=new URL(c.mapsSearch(v));
  assert.equal(u.pathname,'/maps/search/');assert.equal(u.searchParams.get('query'),v.name+' '+v.address);
  assert.equal(u.searchParams.size,2);
  assert.throws(()=>c.mapsSearch({name:'',address:''}));
});
test('経由地の区切りを保護し、時刻・メモを転送しない',()=>{
  const c=context(),u=new URL(c.mapsURL([{name:'A'},visit('B','駅|支店'),{name:'C'}],'WALKING'));
  assert.equal(u.searchParams.get('waypoints'),'駅 支店');
  assert.equal(u.searchParams.get('travelmode'),'walking');
  assert.equal(u.searchParams.size,5);
});
test('PCは9経由地、QRは3経由地。区間の接続と順序を維持',()=>{
  const c=context(),rows=Array.from({length:11},(_,i)=>({v:visit(i,'訪問先'+i)}));
  for(const desktop of [true,false]){
    const groups=c.mapLinks({rows},desktop);
    assert.equal(groups.length,desktop?2:3);
    const all=[];
    groups.forEach(({url,part},i)=>{
      if(i)assert.equal(groups[i-1].part.at(-1),part[0]);
      all.push(...part.slice(1));
      assert.ok(url.length<=2048);
      assert.ok(part.length<=(desktop?11:5));
    });
    assert.deepEqual(all,rows.map(r=>r.v));
  }
});
test('長い日本語の住所では文字数上限でも区切る',()=>{
  const c=context(),rows=Array.from({length:4},(_,i)=>({v:visit(i,'大阪'.repeat(40)+i)}));
  const links=c.mapLinks({rows},true);
  assert.ok(links.length>1);assert.ok(links.every(l=>l.url.length<=2048));
  assert.throws(()=>c.mapLinks({rows:[{v:visit(1,'阪'.repeat(280))}]}),/長すぎます/);
});
test('現在地と次の訪問先ナビは出発地の文字列を送信しない',()=>{
  const c=context(),v=visit(1,'吹田市江坂町');
  c.s.start='';
  const u=new URL(c.mapLinks({rows:[{v}]})[0].url);
  assert.equal(u.searchParams.has('origin'),false);
  const n=new URL(c.mapsURL([v],'DRIVING',true));
  assert.equal(n.searchParams.get('dir_action'),'navigate');
  assert.equal(n.searchParams.has('origin'),false);
});
test('移動時間は入力した区間・方向・交通条件に限定し、元の値に戻せる',()=>{
  const c=context(),a=visit('a','茨木'),b=visit('b','高槻');
  const base=()=>({min:10,km:2}),key=c.timeKey(c.s,a,b);
  c.s.round=false;c.s.times={[key]:0};
  assert.equal(c.schedule([a,b],c.s,base).drive,10);
  c.s.times[key]=35;
  assert.equal(c.schedule([a,b],c.s,base).drive,45);
  assert.equal(c.schedule([a,b],c.s,base).rows[1].travel.original,10);
  assert.equal(c.schedule([b,a],c.s,base).drive,20);
  for(const mod of [{mode:'TRANSIT'},{avoidTolls:true},{avoidHighways:true}])assert.equal(c.schedule([a,b],{...c.s,...mod},base).drive,20);
  delete c.s.times[key];assert.equal(c.schedule([a,b],c.s,base).drive,20);
});
test('QRコードは端末内で生成し、長いURLにも対応',()=>{
  const c=context();
  for(const n of [185,485,1024,2048]){
    const qr=c.qrMatrix('https://www.google.com/maps/dir/?api=1&destination='.padEnd(n,'x'));
    assert.ok(qr.getModuleCount()>=21&&qr.getModuleCount()<=177);
    assert.ok(qr.isDark(0,0));
  }
});
test('外部通信を許さず、外部のスクリプトやタイルを読み込まない',()=>{
  const html=read('index.html');
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/script-src 'self';/);
  for(const [,file] of html.matchAll(/<script src="([^"?]+)/g)){
    assert.doesNotMatch(file,/^https?:/);
    assert.ok(fs.existsSync(file));
    if(file.includes('/'))continue;
    assert.doesNotMatch(read(file),/fetch\s*\(|XMLHttpRequest|navigator\.geolocation|sendBeacon|api\.geoapify|maps\.googleapis|tiles\.openfreemap|apiKey/);
  }
});

function defaultsScope(){
  const c=vm.createContext({crypto,Date,console});
  const app=read('app.js');
  vm.runInContext(app.slice(0,app.indexOf('const keyDB='))+
    app.slice(app.indexOf('function verifyBackup('),app.indexOf('function restore(')),c);
  return c;
}
test('既定の出発地は新規作成時だけ反映し、サンプルや別のプランを変更しない',()=>{
  const c=defaultsScope();
  const first=c.newPlan(false,'千里中央駅'),other=c.newPlan(false,'新大阪駅');
  assert.equal(first.s.start,'千里中央駅');
  assert.equal(other.s.start,'新大阪駅');
  assert.equal(c.newPlan(true,'千里中央駅').s.start,'新大阪駅');
  assert.equal(c.newPlan(false).s.start,'');
  first.s.start='高槻駅';
  assert.equal(other.s.start,'新大阪駅');
});
test('旧形式のバックアップも読めて、不正な既定値を拒否する',()=>{
  const c=defaultsScope(),plan=c.newPlan(false);
  plan.orders=[];
  const old={version:1,plan,saved:[],favorites:[],history:[]};
  assert.doesNotThrow(()=>c.verifyBackup(old));
  assert.doesNotThrow(()=>c.verifyBackup({...old,defaultStart:'吹田駅'}));
  assert.throws(()=>c.verifyBackup({...old,defaultStart:123}));
  assert.throws(()=>c.verifyBackup({...old,defaultStart:'駅'.repeat(201)}));
});
