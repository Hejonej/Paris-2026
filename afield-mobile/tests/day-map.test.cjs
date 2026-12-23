const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),ts=require('typescript'),vm=require('vm');
const cache={};
function load(file){
  const full=path.resolve(file);if(cache[full])return cache[full].exports;
  const m={exports:{}};cache[full]=m;
  const out=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React}}).outputText;
  const req=(n)=>{
    if(n.startsWith('.')){for(const ext of ['.ts','.tsx']){const f=path.resolve(path.dirname(full),n+ext);if(fs.existsSync(f))return load(f);}return {};}
    if(n.startsWith('react-native')||n.startsWith('expo')||n.startsWith('@'))return {};
    return require(n);
  };
  vm.runInNewContext(out,{module:m,exports:m.exports,require:req,Date,Math,Set,Map,JSON,Number,Object,String,Array,URL,console});
  return m.exports;
}
const d=load('src/dayMap.ts');
const date='2099-12-24';
const loc=(q)=>({label:q,query:q,description:''});
const item=(id,time,name,tag,extra={})=>({id,time,name,tag,location:loc(name+', Melbourne'),...extra});
const trip=(items,planning)=>({id:'t',name:'T',city:'Melbourne',start:date,end:date,candidates:[],days:[{date,items}],planning});
test('stops keep the schedule order and its numbers; stays have an icon, not a number',()=>{
  const t=trip([item('a','09:00','Lune','cafe'),item('h','11:00','Hotel check-in','stay'),item('b','12:00','NGV','sightseeing',{visitedOn:date}),{id:'c',time:'15:00',name:'쉬기',tag:'other'}]);
  const s=d.dayMapStops(t,t.days[0]);
  assert.deepEqual([...s.map(x=>[x.key,x.number,x.kind].join())],['a,1,place','h,,stay','b,2,place','c,3,place']);
  assert.equal(s[2].visited,true);assert.equal(s[3].query,'');
});
test('distances skip stops without an address and flights',()=>{
  const at={A:{lat:-37.8,lng:145},B:{lat:-37.81,lng:145},S:{lat:-33.9,lng:151.2}};
  const stop=(key,query,flown)=>({key,query,flown});
  const legs=d.legKms([stop('1','A'),stop('2',''),stop('3','B'),stop('4','S',true)],q=>at[q]);
  assert.deepEqual([...legs.keys()],['3']);assert.ok(Math.abs(legs.get('3')-1.11)<0.02);
  assert.equal(d.kmText(0),'같은 곳');assert.equal(d.kmText(0.43),'약 400m');assert.equal(d.kmText(2.34),'약 2.3km');assert.equal(d.kmText(0.97),'약 1.0km');
});
test('the map opens on the city, not on an airport in another one',()=>{
  const near=[{lat:-37.8,lng:144.95},{lat:-37.82,lng:144.97}];
  assert.equal(d.mainPoints([{lat:-33.9,lng:151.2},...near]).length,2);
  assert.equal(d.mainPoints([]).length,0);
});
test('every pin fits on the map and none covers another, even at one address',()=>{
  const size={width:390,height:380};
  const pts=Array.from({length:19},(_,i)=>({lat:-37.81+((i*7)%5)*0.0012,lng:144.96+((i*3)%4)*0.0015}));
  pts.push({lat:-37.87,lng:144.98},{...pts[0]});
  const r=d.fitRegion(pts,size);
  for(const p of pts){assert.ok(Math.abs(p.lat-r.latitude)<=r.latitudeDelta/2);assert.ok(Math.abs(p.lng-r.longitude)<=r.longitudeDelta/2);}
  const shown=d.spreadPins(pts,r.longitudeDelta,390);
  const perLng=390/r.longitudeDelta,c=Math.cos(37.81*Math.PI/180);
  for(let i=0;i<shown.length;i++)for(let j=i+1;j<shown.length;j++){
    const gap=Math.hypot((shown[i].lng-shown[j].lng)*perLng,(shown[i].lat-shown[j].lat)*perLng/c);
    assert.ok(gap>25,`${i}-${j} ${gap}`);
  }
  // Zoomed in, a pin away from others sits exactly on its place.
  const alone=d.spreadPins(pts,0.002,390)[19];
  assert.ok(Math.abs(alone.lat+37.87)<1e-9);
});
