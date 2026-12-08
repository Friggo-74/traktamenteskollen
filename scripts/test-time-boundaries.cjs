const fs=require('node:fs'),vm=require('node:vm'),p=require('node:path'), assert=require('node:assert/strict');
const root=p.resolve(__dirname,'..');
function compute(s,changes){
  const js=s.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  new vm.Script(js);
  return vm.runInNewContext(js.split('/* ---------- Rendering ---------- */')[0]+
     '\nObject.assign(st, defaults(), given); return compute(); })()', {given:changes,localStorage:{getItem:()=>null}});
}
const next=fs.readFileSync(p.join(root,'index.html'),'utf8');
const params={regel:'skv',omfang:'hela',avresa:'2026-12-15',hemkomst:'2026-12-17',resmal:'sverige',logi:'egen',tillaggRatt:false,skvBelopp:'norm',over:{}};
const total=r=>r.rows.reduce((a,x)=>a+x.taxFree,0);
for(const [a,b,n] of [['11:59','19:01',1200],['12:00','19:00',900],['12:01','18:59',900],['12:00','19:01',1050],['11:59','19:00',1050]]){
  assert.equal(total(compute(next,{...params,avresaTid:a,hemTid:b})),n);
}
const border={...params,regel:'bygg',avresaTid:'12:00',hemTid:'19:00'};
const after=compute(next,border);
assert.equal(total(after),900);
assert.deepEqual(Array.from(after.rows,x=>x.paid),[450,450,450]);
const foreign={...params,resmal:'utland',land:'Tyskland',avresaTid:'12:00',hemTid:'19:00'};
assert.equal(total(compute(next,foreign)),2280);
console.log('PASS 5 Swedish boundary scenarios, agreement payment unchanged, foreign boundary scenario; source syntax valid.');
