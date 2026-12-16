const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),zlib=require('node:zlib');
const code=f=>fs.readFileSync(f+'.js','utf8');
const base={mode:'DRIVING',demo:false,time:'09:00',buffer:5,park:0,start:'新大阪駅',round:true};
function scope(){
  const c=vm.createContext({s:base,console,URLSearchParams,crypto,Uint8Array,Blob,Response,DecompressionStream,atob,setTimeout,clearTimeout});
  for(const file of ['planner','data/addresses','data/stations','directory','routing'])vm.runInContext(code(file),c);
  c.vectors=vm.runInContext('vectors',c);return c;
}
const free=scope();
const data=k=>{
  vm.runInContext(code('data/'+k),free);
  const bytes=zlib.gunzipSync(Buffer.from(vm.runInContext('RouteData.'+k,free),'base64'));
  return k==='roads'?bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength):JSON.parse(bytes);
};
test('大阪府の法人データと読み仮名、住所を端末内で検索',()=>{
  const rows=data('north');
  assert.equal(rows.length,53272);
  for(const q of ['阪急電鉄','はんきゅうでんてつ']){
    const [result]=free.searchCompanies(rows,q,'池田市');
    assert.equal(result.name,'阪急電鉄株式会社');
    assert.ok(free.position(result.address));
  }
  assert.equal(typeof free.fetch,'undefined');
});
test('住所の表記を正規化し、駅名・現在地を判定、町名が似た別住所は却下',()=>{
  const ref=free.position('茨木市駅前３丁目');
  assert.deepEqual(free.position('大阪府茨木市駅前三丁目1番地'),ref);
  assert.ok(free.position('吹田市江坂町1-1'));
  assert.ok(free.position('豊能郡能勢町宿野'));
  assert.equal(free.position('茨木市駅前存在しない町'),null);
  assert.equal(free.position('34.777,135.521').xy[0],135.521);
  assert.ok(free.position('新大阪駅'));
});
test('実道路を使った順序計算と帰着、車と徒歩、経路形状、通信ゼロ',async()=>{
  free.graph=data('roads');
  vm.runInContext('roadGraph=new RoadGraph(graph)',free);
  const list=['吹田市江坂町1丁目','茨木駅','千里中央駅'].map((name,i)=>({id:String(i),name,stay:30}));
  const plans=[];
  for(const mode of ['DRIVING','WALKING']){
    const settings={...base,mode};
    const nodes=free.vectors(list,settings);
    const matrix=await free.roadMatrix(nodes,settings,()=>{},()=>true);
    const p=free.assemble(list,settings,matrix,false);
    assert.equal(p.length,3);assert.equal(p[0].rows.length,4);
    assert.ok(p[0].km>15&&p[0].km<100);
    for(const r of p[0].rows)assert.ok(r.travel.path.length>1);
    plans.push(p[0]);
  }
  assert.ok(plans[0].drive<plans[1].drive);
  assert.equal(typeof free.fetch,'undefined');
});
test('同名企業は自動採用せず、一括照合で名簿は地域ごとに1回だけ読む',async()=>{
  const c=scope(),calls=[];
  c.loadPublicData=async key=>{
    calls.push(key);
    return key==='north'?[['試験株式会社','茨木市駅前3丁目'],['試験株式会社','池田市栄町'],['北摂確認','吹田市江坂町1丁目']]:[['広域確認','大阪市北区梅田1丁目']];
  };
  const result=await c.resolveCompanies(['試験','北摂確認','広域確認','北摂確認'].map(name=>({v:{name}})),'北摂',()=>true);
  assert.deepEqual(calls,['north','osaka']);
  assert.equal(result.length,3);
  assert.equal(result.some(r=>r.node.v.name==='試験'),false);
});

test('市町名を選択して町名から入力し、住所全体は二重にしない',()=>{
  assert.equal(free.completeAddress('茨木市','駅前1丁目1-1'),'大阪府茨木市駅前1丁目1-1');
  assert.equal(free.completeAddress('島本町','桜井1丁目'),'大阪府三島郡島本町桜井1丁目');
  assert.equal(free.completeAddress('茨木市','高槻市駅前1丁目'),'高槻市駅前1丁目');
  assert.equal(free.completeAddress('茨木市','大阪府吹田市江坂町'),'大阪府吹田市江坂町');
  assert.equal(free.completeAddress('茨木市','34.8,135.5'),'34.8,135.5');
});
