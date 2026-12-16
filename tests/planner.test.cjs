const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const {optimize,schedule,openings,clock,manualLeg,recommend}=require('../planner.js');
const s={time:'09:00',mode:'DRIVING',start:'X',round:false,buffer:0,park:0,back:'18:00',allowance:20};
const visit=(id,opts={})=>({name:id,id,stay:30,priority:'中',...opts});
const legs=()=>({min:10,km:2,cost:null});
const ids=p=>p.order.map(v=>v.id).join('');
test('時間指定と待機、帰着を考慮',()=>{
 const p=schedule([visit('a',{at:'10:00'}),visit('b')],{...s,round:true,buffer:2,park:3},legs);
 assert.deepEqual([clock(p.finish),p.drive,p.wait,p.stay,p.buffer],['11:25',30,45,60,10]);
 assert.equal(p.total,p.drive+p.wait+p.stay+p.buffer);
});
test('昼休憩を待機から除外し、早着・遅刻を別に記録',()=>{
 const p=schedule([visit('a',{at:'13:30'}),visit('b',{from:'13:00',to:'14:00'})],{...s,lunch:'12:00',breakMin:60,back:'14:00'},legs);
 assert.equal(p.wait,200);assert.equal(p.missed,1);assert.equal(p.rows[1].delay,10);
 assert.equal(p.over,40);assert.equal(p.total,p.drive+p.wait+p.stay+60);
});
test('空き時間へ訪問を組み込み、固定位置を維持',()=>{
 const v=[visit('a',{at:'11:00'}),visit('b',{fixed:true}),visit('c')];
 const [a]=optimize(v,s,legs);
 assert.equal(ids(a),'cba');assert.equal(a.missed,0);
});
test('コスト最小、時間最小、余裕重視、距離フォールバック',()=>{
 const v=[visit('a',{at:'10:00'}),visit('b')];
 const leg=(x,y)=>({min:x.id==='start'?10:y.id==='b'?25:12,cost:y.id==='a'&&x.id==='start'?2:10,km:x.id==='start'&&y.id==='b'?5:1});
 const plans=optimize(v,s,leg);
 assert.deepEqual(plans.map(ids),['ba','ab','ab']);
 assert.equal(ids(optimize(v,s,(a,b)=>({...leg(a,b),cost:null}))[2]),'ab');
 assert.equal(optimize(v,s,legs)[2].basis,'距離');
});
test('飛び込みの遅刻を除外し迂回順に提示',()=>{
 const p=schedule([visit('a',{at:'10:00'})],s,legs);
 const pool=[visit('x',{stay:42}),visit('y',{stay:15}),visit('z',{stay:20})];
 const list=openings(p,pool,s,(a,b)=>({...legs(),min:b.id==='z'?8:10}));
 assert.deepEqual(list[0].ideas.map(x=>x.v.id),['z','y']);
});
test('100件でも固定位置と全件を保持',()=>{
 const v=Array.from({length:100},(_,i)=>visit(i,{fixed:i%7===0,stay:1}));
 const p=optimize(v,s,legs);
 assert.equal(p.length,3);assert.ok(p[recommend(p)].order.every((v,i)=>i%7||v.id===i));
 assert.equal(new Set(p[0].order).size,100);
});
test('未取得の距離と料金が0にならない',()=>{
 const v=visit('a');assert.equal(manualLeg(s,null,v).min,20);
 assert.equal(manualLeg(s,null,v).km,null);assert.equal(manualLeg(s,null,v).cost,null);
});
function context(extra={}){
 const ctx=vm.createContext({s,URLSearchParams,Date,console,...extra});
 for(const f of ['planner','files','handoff'])vm.runInContext(fs.readFileSync(f+'.js','utf8'),ctx);
 return ctx;
}
test('CSVの引用符、セル内改行、数式対策とExcel時刻',()=>{
 const c=context();assert.equal(c.parseTable('x,"abc,def","a\nb"')[0][2],'a\nb');
 assert.match(c.csv([['=SUM(A1:A2)']]),/'=SUM/);
 assert.equal(c.readTime(.5),'12:00');assert.equal(c.readTime('9:30'),'09:30');
});
test('モバイル用URLは3経由地ずつ分割し、公共交通は1区間ずつ',()=>{
 const c=context({s:{...s,avoidTolls:true,avoidHighways:true}});
 const rows=Array.from({length:9},(_,i)=>({v:visit('住所'+i)}));
 const links=c.mapLinks({rows});assert.equal(links.length,3);
 const params=new URL(links[0].url).searchParams;assert.equal(params.get('waypoints').split('|').length,3);
 assert.equal(params.get('avoid'),'tolls,highways');assert.equal(params.get('travelmode'),'driving');
 c.s.mode='TRANSIT';assert.equal(c.mapLinks({rows}).length,9);
});
test('Excelの先頭シートを実ファイル形式から読み込む',async()=>{
 const bytes=Buffer.from('UEsDBBQAAAAAACqekF15CEmGogAAAKIAAAAPAAAAeGwvd29ya2Jvb2sueG1sPHdvcmtib29rIHhtbG5zOnI9Imh0dHA6Ly9zY2hlbWFzLm9wZW54bWxmb3JtYXRzLm9yZy9vZmZpY2VEb2N1bWVudC8yMDA2L3JlbGF0aW9uc2hpcHMiPjxzaGVldHM+PHNoZWV0IG5hbWU9IlNoZWV0MSIgc2hlZXRJZD0iMSIgcjppZD0icklkMSIvPjwvc2hlZXRzPjwvd29ya2Jvb2s+UEsDBBQAAAAAACqekF2YIlAdrAAAAKwAAAAaAAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHM8UmVsYXRpb25zaGlwcz48UmVsYXRpb25zaGlwIElkPSJySWQxIiBUeXBlPSJodHRwOi8vc2NoZW1hcy5vcGVueG1sZm9ybWF0cy5vcmcvb2ZmaWNlRG9jdW1lbnQvMjAwNi9yZWxhdGlvbnNoaXBzL3dvcmtzaGVldCIgVGFyZ2V0PSJ3b3Jrc2hlZXRzL3NoZWV0MS54bWwiLz48L1JlbGF0aW9uc2hpcHM+UEsDBBQAAAAAACqekF2c3AjgrwAAAK8AAAAYAAAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1sPHdvcmtzaGVldD48c2hlZXREYXRhPjxyb3cgcj0iMSI+PGMgcj0iQTEiIHQ9ImlubGluZVN0ciI+PGlzPjx0PuODhuOCueODiOS8muekvjwvdD48L2lzPjwvYz48YyByPSJCMSIgdD0iaW5saW5lU3RyIj48aXM+PHQ+5ZC555Sw5biCPC90PjwvaXM+PC9jPjwvcm93Pjwvc2hlZXREYXRhPjwvd29ya3NoZWV0PlBLAQIUAxQAAAAAACqekF15CEmGogAAAKIAAAAPAAAAAAAAAAAAAACAAQAAAAB4bC93b3JrYm9vay54bWxQSwECFAMUAAAAAAAqnpBdmCJQHawAAACsAAAAGgAAAAAAAAAAAAAAgAHPAAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwECFAMUAAAAAAAqnpBdnNwI4K8AAACvAAAAGAAAAAAAAAAAAAAAgAGzAQAAeGwvd29ya3NoZWV0cy9zaGVldDEueG1sUEsFBgAAAAADAAMAywAAAJgCAAAAAA==','base64');
 const readXlsxFile=require('../vendor/excel.js');
 const c=context({readXlsxFile});
 const result=await c.tableFile(new File([bytes],'visits.xlsx'));
 assert.deepEqual(result,[['テスト会社','吹田市']]);
});
