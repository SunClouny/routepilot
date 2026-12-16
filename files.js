'use strict';
function parseTable(text){
  const sep=text.split(/\r?\n/)[0].includes('\t')?'\t':',';
  let row=[],field='',quote=false,rows=[];
  text=text.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n')+'\n';
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(c==='"'){
      if(quote&&text[i+1]==='"'){field+='"';i++}
      else quote=!quote;
    }else if(!quote&&(c===sep||c==='\n')){
      row.push(field.trim());field='';
      if(c==='\n'){if(row.some(Boolean))rows.push(row);row=[]}
    }else field+=c;
  }
  if(quote)throw Error('引用符が閉じていません。');
  return rows;
}
function readTime(value){
  if(value==null||value==='')return '';
  if(value instanceof Date)return value.toISOString().slice(11,16);
  if(typeof value==='number'&&value>=0&&value<1)return clock(Math.round(value*1440));
  const m=String(value).normalize('NFKC').match(/^(\d{1,2}):(\d\d)(?::\d\d)?$/);
  if(!m||+m[1]>23||+m[2]>59)throw Error('時刻を確認してください（例 09:30）');
  return pad(m[1])+':'+m[2];
}
function asVisits(rows) {
  const names=['企業名','住所','希望到着時刻','滞在時間','優先度','メモ','開始','終了','移動時間','距離'];
  const hasHeader=rows[0]?.includes('企業名')||rows[0]?.includes('会社名')||rows[0]?.includes('住所');
  if(hasHeader){
    const headers=rows.shift().map(v=>String(v).replace('会社名','企業名').replace('滞在予定時間','滞在時間').replace('訪問優先度','優先度').replace(/[（(].*$/,''));
    rows=rows.map(r=>names.map(n=>r[headers.indexOf(n)]));
  }
  return rows.filter(r=>r[0]||r[1]).map(([n,a,at,stay,pr,m,from,to,travel,km])=>{
    const v=visit(String(n||a),String(a||''));
    Object.assign(v,{at:readTime(at),from:readTime(from),to:readTime(to),stay:stay==null||stay===''?30:Number(stay),priority:pr||'中',memo:String(m||''),travel:travel??'',km:km??''});
    validateVisit(v);return v;
  });
}
async function tableFile(f){
  if(!f||f.size>5*1024*1024)throw Error('5MB以下のファイルを選択してください。');
  if(/\.xlsx$/i.test(f.name))return (await readXlsxFile(f))[0].data;
  const buf=await f.arrayBuffer();
  let text=new TextDecoder().decode(buf);
  if(text.includes('\uFFFD'))text=new TextDecoder('shift-jis').decode(buf);
  return parseTable(text);
}
function download(name,type,data) {
  const url=URL.createObjectURL(new Blob([data],{type})),a=document.createElement('a');
  a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function outputTable(p) {
  const rows=[['訪問日','順番','企業名','住所','到着','開始時刻','出発','滞在(分)','状態','メモ'],[s.date,'','出発',s.start||'現在地','','',s.time,'','','']];
  for(const [i,r] of p.rows.entries()){
    const v=r.v;
    if(p.rest&&p.rest.at>= (p.rows[i-1]?.leave??p.start)&&p.rest.end<=r.begin)rows.push([s.date,'','昼休憩','','',clock(p.rest.at),clock(p.rest.end),s.breakMin,'','']);
    rows.push([s.date,v.id==='end'?'帰着':i+1,v.name,v.address||'',clock(r.arrival),clock(r.begin),clock(r.leave),v.stay??'',v.status||'',v.memo||'']);
  }
  return rows;
}
function csv(rows){
  return '\ufeff'+rows.map(row=>row.map(v=>'"'+String(v??'').replace(/^[\s]*[=+@\-＝＋＠－]/,"'$&").replaceAll('"','""')+'"').join(',')).join('\r\n');
}
