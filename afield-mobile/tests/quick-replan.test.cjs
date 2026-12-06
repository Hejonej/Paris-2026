const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm"), ts = require("typescript");
const cache=new Map();
function load(f) {
  f=path.resolve(f); if(cache.has(f))return cache.get(f);
  const m={exports:{}};cache.set(f,m.exports);
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(f,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{
    module:m,exports:m.exports,require:(n)=>n.startsWith(".")?load(path.resolve(path.dirname(f),n+".ts")):require(n),
    Date,Math,Map,Set,URL,AbortController,console,
  },{filename:f});
  return m.exports;
}
const {suggestQuickMove}=load("src/quickReplan.ts");
const {applyManualEdit,editSnapshot}=load("src/manualEditing.ts");
function fixture(){return {id:"t",name:"Melbourne",city:"Melbourne",start:"2026-12-19",end:"2026-12-22",candidates:[],days:[
{date:"2026-12-19",items:[{id:"a",name:"Bookshop",time:"13:00",placeId:"a"},{id:"done",name:"Visited café",time:"09:00",placeId:"b",visitedOn:"2026-12-19"},{id:"fixed",name:"Reservation",time:"16:00",anchorKey:"reservation",durationMinutes:60}]},
{date:"2026-12-20",items:[{id:"lunch",name:"Lunch",time:"13:00",anchorKey:"meal-fixed",durationMinutes:60}]},
{date:"2026-12-21",items:[]},{date:"2026-12-22",items:[]}
]};}
test("offline suggestion is a draft, not an applied edit",()=>{
const t=fixture(),before=JSON.stringify(t);
const suggestion=suggestQuickMove(t,"2026-12-19","a","2026-12-19");
assert.equal(suggestion.entryId,"a");
assert.ok(suggestion.toDate>"2026-12-19");
assert.equal(JSON.stringify(t),before);
assert.ok(suggestion.days[0].items.some(e=>e.id==="a")===false);
assert.ok(suggestion.days[0].items.find(e=>e.id==="done").visitedOn);
assert.equal(suggestion.notes.some(x=>x.includes("확인되지")),true);
const commit=applyManualEdit([t],"t",suggestion.days,suggestion.base);
assert.equal(commit.ok,true,commit.message);
assert.equal(commit.trips[0].days.reduce((n,d)=>n+d.items.filter(e=>e.id==="a").length,0),1);
});
test("must, visited, reserved, journal protected and past days untouched",()=>{
for(const id of ["fixed","done"])assert.throws(()=>suggestQuickMove(fixture(),"2026-12-19",id,"2026-12-19"));
const must=fixture();must.days[0].items[0].must=true;
assert.throws(()=>suggestQuickMove(must,"2026-12-19","a","2026-12-19"));
const journal=fixture();journal.journal=[{id:"j",entryId:"a",date:"2026-12-19",placeName:"Bookshop",note:"x",createdAt:"2026-12-19T10:00:00Z"}];
assert.throws(()=>suggestQuickMove(journal,"2026-12-19","a","2026-12-19"));
assert.throws(()=>suggestQuickMove(fixture(),"2026-12-19","a","2026-12-20"),/지난 날짜/);
});
test("no remaining dates or stale acceptance means no mutation",()=>{
const t=fixture();assert.throws(()=>suggestQuickMove(t,"2026-12-22","a","2026-12-22"));
const p=suggestQuickMove(t,"2026-12-19","a","2026-12-19");
t.days[1].items.push({id:"new",name:"Another booking",time:"18:00",must:true});
assert.equal(applyManualEdit([t],t.id,p.days,p.base).ok,false);
});
