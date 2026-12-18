const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript'),vm=require('vm');
const cache={};
function load(file){
  const full=path.resolve(file);if(cache[full])return cache[full].exports;
  const m={exports:{}};cache[full]=m;
  const out=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const req=(n)=>{
    if(n==='@react-native-async-storage/async-storage')return{default:{getItem:async()=>null,setItem:async()=>{}}};
    if(n.startsWith('.')){for(const ext of ['.ts','.tsx']){const f=path.resolve(path.dirname(full),n+ext);if(fs.existsSync(f))return load(f);}}
    return require(n);
  };
  vm.runInNewContext(out,{module:m,exports:m.exports,require:req,Date,Math,Set,Map,JSON,Number,Object,String,Array,console});
  return m.exports;
}
const f=load('src/footprints.ts');
const trip={id:'t',name:'T',city:'Melbourne',start:'2026-12-19',end:'2026-12-19',candidates:[],days:[{date:'2026-12-19',items:[
  {id:'a',name:'Queen Victoria Market',time:'09:00',visitedOn:'2026-12-19',location:{label:'QVM',query:'Queen Victoria Market, Melbourne',description:''}},
  {id:'b',name:'Hosier Lane',time:'11:00',visitedOn:'2026-12-19',location:{label:'Hosier',query:'Hosier Lane, Melbourne',description:''}},
  {id:'c',name:'NGV',time:'14:00',location:{label:'NGV',query:'NGV, Melbourne',description:''}},
]}]};
test('footprints list only checked places, ordered by check time when known',()=>{
  const m=f.emptyMemory();
  assert.deepEqual(f.dayFootprints(trip,trip.days[0],m).map(x=>x.entryId),['a','b']);
  m.visitedAt[f.visitKey('t','2026-12-19','a')]='2026-12-19T05:00:00.000Z';
  m.visitedAt[f.visitKey('t','2026-12-19','b')]='2026-12-19T01:00:00.000Z';
  assert.deepEqual(f.dayFootprints(trip,trip.days[0],m).map(x=>x.entryId),['b','a']);
});
test('stored memory ignores broken values; steps and region helpers',()=>{
  const m=f.parseMemory(JSON.stringify({visitedAt:{x:'nope',y:'2026-12-19T01:00:00Z'},geo:{q:{lat:1,lng:2},r:{lat:'x'}}}));
  assert.deepEqual(Object.keys(m.visitedAt),['y']);assert.deepEqual(Object.keys(m.geo),['q']);
  assert.deepEqual(f.parseMemory('{bad'),f.emptyMemory());
  assert.equal(f.stepLine(12345),'12,345걸음');assert.equal(f.stepLine(0),'0걸음');
  const r=f.regionFor([{lat:-37.8,lng:144.95},{lat:-37.82,lng:144.97}]);assert.ok(r.latitudeDelta>=0.02);
  assert.equal(f.regionFor([]),undefined);
  assert.ok(Math.abs(f.pathKm([{lat:0,lng:0},{lat:0,lng:1}])-111.2)<0.5);
  const w=f.dayWindow('2026-12-19',new Date(2026,11,19,15));assert.equal(w.start.getDate(),19);assert.equal(w.end.getHours(),15);assert.equal(w.future,false);
  assert.equal(f.dayWindow('2026-12-25',new Date(2026,11,19)).future,true);
});
