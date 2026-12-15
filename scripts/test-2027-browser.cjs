/* Run against a local build: node scripts/build-pages.mjs; serve dist/ on localhost.
 * Set TEST_URL, PLAYWRIGHT_MODULE, CHROMIUM, SHEETJS_FILE as needed.
 * Requires Chromium, Playwright, SheetJS 0.18.5 and pdftotext. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const exec=require('node:child_process').execFileSync;
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const XLSX=require(process.env.SHEETJS_FILE||'xlsx');
const base=process.env.TEST_URL||'http://127.0.0.1:8766/';
const data=require('./skatteverket-utland-2027.json');
const norm=s=>s.replace(/\s+/gu,' ').trim();
const cases=[
  {name:'mixed-de',a:'2026-12-31',b:'2027-01-01',at:'06:30',bt:'19:01',country:'Tyskland',total:2007,display:'2 007 kr',ys:[2026,2027],values:[760,867],night:[2026,null]},
  {name:'new-de',a:'2027-01-04',b:'2027-01-05',at:'12:00',bt:'19:00',country:'Tyskland',total:1300.5,display:'1 300,50 kr',ys:[2027,2027],values:[867,867],night:[2027,null]},
  {name:'2026-control',a:'2026-12-07',b:'2026-12-08',at:'12:00',bt:'19:00',country:'Tyskland',total:1140,display:'1 140 kr',ys:[2026,2026],values:[760,760],night:[2026,null]},
  {name:'greenland',a:'2027-01-04',b:'2027-01-05',at:'06:30',bt:'19:01',country:'Grönland',total:3175,display:'3 175 kr',ys:[2027,2027],values:[1270,1270],night:[2027,null]},
  {name:'iran-fallback',a:'2027-01-04',b:'2027-01-05',at:'06:30',bt:'19:01',country:'Iran',total:1320,display:'1 320 kr',ys:[2027,2027],values:[528,528],night:[2027,null]},
  {name:'2024-fallback',a:'2024-01-04',b:'2024-01-05',at:'12:00',bt:'19:00',country:'Tyskland',total:1161,display:'1 161 kr',ys:[2025,2025],values:[774,774],night:[2025,null],warning:'Utlandstraktamente: 2024 stöds inte i kalkylatorn. Belopp från 2025 används.'},
  {name:'domestic-2027',a:'2027-01-04',b:'2027-01-06',at:'12:00',bt:'19:00',total:900,display:'900 kr',ys:[2027,2027,2027],night:[2027,2027,null]},
  {name:'bygg-2027',a:'2027-01-04',b:'2027-01-05',at:'12:00',bt:'19:00',bygg:true,total:450,display:'450 kr',ys:[2027,2027],night:[2027,null]},
];
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'traktamente-test-'));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,args:['--no-sandbox']});
 try{
  const ctx=await browser.newContext({locale:'sv-SE',acceptDownloads:true});
  await ctx.addInitScript(()=>{window.print=()=>{};});
  if(process.env.SHEETJS_FILE) await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',r=>r.fulfill({path:process.env.SHEETJS_FILE,contentType:'application/javascript'}));
  const page=await ctx.newPage(); const errors=[];page.on('pageerror',err=>errors.push(err.message));
  const el=id=>page.locator('#'+id);
  async function set(c){
   await page.goto(base);
   await el('resetAll').click();
   await el(c.bygg?'rv-bygg':'rv-skv').click();
   if(c.bygg) await el('tillaggRatt').uncheck();
   if(c.country){await el('rm-utland').click();await el('land').selectOption({value:c.country});}
   await el('avresa').fill(c.a); await el('hemkomst').fill(c.b);
   await el('avresaTid').fill(c.at); await el('hemTid').fill(c.bt);
   await el('hemTid').blur();
  }
  for(const c of cases){
   await set(c);
   assert.equal(norm(await el('s-free').innerText()),c.display,c.name+' screen total');
   assert.match(await page.title(),/2027/);
   assert.match(await page.locator('meta[name=description]').getAttribute('content'),/2027/);
   assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://traktamenteskollen.se/');
   const msgs=norm(await el('msgs').innerText());
   if(c.warning) assert.ok(msgs.includes(c.warning));
   else assert.doesNotMatch(msgs,/stöds inte/);
   for(const y of new Set(c.ys)) assert.ok(msgs.includes(String(y)),msgs);
   if(c.country){ const h=await el('land-info').innerText(); for(const y of new Set(c.ys)) assert.ok(h.includes('Normalbelopp '+y),h); }
   await el('exportPdf').click();
   const pdf=path.join(dir,c.name+'.pdf');
   await page.pdf({path:pdf,format:'A4',printBackground:true});
   const printed=norm(exec('pdftotext',[pdf,'-'],{encoding:'utf8'}));
   assert.ok(printed.includes(c.display),c.name+' PDF '+printed.slice(0,400));
   for(const y of new Set(c.ys)) assert.ok(printed.includes(String(y)));
   if(c.warning) assert.ok(printed.includes(c.warning));
   const pending=page.waitForEvent('download'); await el('exportXlsx').click(); const dl=await pending;
   const dest=path.join(dir,c.name+'.xlsx');await dl.saveAs(dest);
   const wb=XLSX.read(fs.readFileSync(dest),{type:'buffer',cellFormula:true});
   const summary=XLSX.utils.sheet_to_json(wb.Sheets.Sammanfattning,{header:1});
   assert.equal(summary.find(r=>r[0]==='Skattefritt')[1],c.total);
   if(c.warning) assert.ok(summary.some(r=>r[0]==='Kontrollera beloppsår'&&r[1]===c.warning));
   const ws=wb.Sheets['Dag för dag'];const [headers,...rest]=XLSX.utils.sheet_to_json(ws,{header:1,defval:null});
   const cols=x=>headers.indexOf(x); const rr=rest.filter(r=>r[0]!=='Summa');
   assert.deepEqual(rr.map(r=>r[cols('Beloppsår dag')]),c.ys);
   assert.deepEqual(rr.map(r=>r[cols('Beloppsår natt')]),c.night);
   if(c.country){
    const ci=cols('Normalbelopp (kr)');
    assert.deepEqual(rr.map(r=>r[ci]),c.values);
    assert.equal(ws[XLSX.utils.encode_cell({r:rr.length+1,c:ci})],undefined);
   }
   assert.equal(rest.find(r=>r[0]==='Summa')[cols('Skattefritt (kr)')],c.total);
   console.log('PASS',c.name,c.total);
  }
  await set(cases[0]);await el('tripYear').selectOption('2027');
  assert.equal(await el('avresa').inputValue(),'2027-12-31');
  assert.equal(await el('hemkomst').inputValue(),'2028-01-01');
  assert.match(await el('msgs').innerText(),/Utlandstraktamente: 2028 stöds inte.*2027 används/);
  await el('tripYear').selectOption('2026');
  assert.equal(await el('hemkomst').inputValue(),'2027-01-01');
  assert.equal(norm(await el('s-free').innerText()),'2 007 kr');
  await set({...cases[0],a:'2024-02-29',b:'2024-03-01'});
  await el('tripYear').selectOption('2027');
  assert.equal(await el('avresa').inputValue(),'2027-02-28');
  assert.equal(await el('hemkomst').inputValue(),'2027-03-01');
  // Compare every app value and alias to the pinned official snapshot without formatting loss.
  const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
  const js=source.match(/<script>\s*([\s\S]*?)<\/script>/)[1].split('/* ---------- Rendering ---------- */')[0];
  const vm=require('node:vm'); const actual=vm.runInNewContext(js+'return JSON.stringify({table:UTLAND[2027],aliases:ALIASES,values:Object.fromEntries(LANDER.map(c=>[c,normFor(c,2027)]))});})()',{localStorage:{getItem:()=>null}});
  const obj=JSON.parse(actual);assert.deepEqual(obj.table,data.amounts);assert.deepEqual(obj.aliases,data.aliases);
  for(const [k,v] of Object.entries(data.aliases))assert.equal(obj.values[k],data.amounts[v]);
  assert.deepEqual(errors,[]);
  console.log('PASS start year, leap day, cross-year rollover, 191 source amounts and 10 aliases, SEO, no browser errors');
 } finally{ await browser.close(); if(!process.env.KEEP_OUTPUTS) fs.rmSync(dir,{recursive:true,force:true}); else console.log(dir); }
})().catch(err=>{console.error(err);process.exitCode=1;});
