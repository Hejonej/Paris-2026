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
test('each footprint carries its kind for the list',()=>{
  assert.deepEqual(f.dayFootprints(trip,trip.days[0],f.emptyMemory()).map(x=>typeof x.kind),['string','string']);
  const tagged={...trip,days:[{...trip.days[0],items:[{...trip.days[0].items[0],tag:'sightseeing'},{...trip.days[0].items[1],customTag:'골목'}]}]};
  assert.deepEqual(f.dayFootprints(tagged,tagged.days[0],f.emptyMemory()).map(x=>x.kind),['관광','골목']);
});
test('every pin lands in the clear part of the map card',()=>{
  const size={width:361,height:372},top=48,bottom=96;
  for(const pts of [[{lat:-37.814,lng:144.955},{lat:-37.868,lng:144.98},{lat:-37.847,lng:144.992}],[{lat:31.23,lng:121.4},{lat:31.231,lng:121.6}],[{lat:-37.8,lng:144.9}]]){
    const r=f.cardRegion(pts,size,top,bottom);
    for(const p of pts){
      const x=((p.lng-r.longitude)/r.longitudeDelta+0.5)*size.width,y=(0.5-(p.lat-r.latitude)/r.latitudeDelta)*size.height;
      assert.ok(x>=19&&x<=size.width-19,`x ${x}`);assert.ok(y>=top+19&&y<=size.height-bottom-19,`y ${y}`);
    }
  }
  assert.equal(f.cardRegion([],size,top,bottom),undefined);
});
test('the soft path passes through every stop in order',()=>{
  const pts=[{x:0,y:0},{x:10,y:10},{x:0,y:20},{x:20,y:30}];
  const path=f.softPath(pts);
  let at=-1;
  for(const p of pts){const i=path.findIndex((q,n)=>n>at&&q.x===p.x&&q.y===p.y);assert.ok(i>at);at=i;}
  assert.equal(f.softPath(pts.slice(0,2)).length,2);
});
// The day on the user's screen: 1 far from 2-3, then 4-7 close together.
const sydney=[{x:217,y:51},{x:145,y:277},{x:148,y:250},{x:234,y:100},{x:207,y:107},{x:214,y:80},{x:181,y:97}];
test('a far stop next to a near one does not swing the line out past the pin',()=>{
  assert.ok(Math.max(...f.softPath(sydney).map(p=>p.y))<=277+4);
});
test('the line walks from number to number and each is stamped as it arrives',()=>{
  const w=f.walkPlan(sydney);
  assert.equal(w.stampAt.length,7);assert.equal(w.legs.length,6);
  w.legs.forEach((leg,i)=>{
    assert.ok(leg.start>w.stampAt[i]);
    assert.ok(Math.abs(leg.start+leg.duration-w.stampAt[i+1])<1e-6);
    assert.ok(leg.until>(i?w.legs[i-1].until:0));
    assert.ok(leg.duration>=250,'a near place still gets a visible step');
  });
  assert.equal(w.legs[5].until,1);
  assert.ok(w.legs[0].duration>w.legs[1].duration);
});
test('a day with many places stays short; one place and none are fine',()=>{
  const many=Array.from({length:30},(_,i)=>({x:(i%2)*200,y:i*8}));
  assert.ok(f.walkPlan(many).stampAt.at(-1)<=6300);
  assert.equal(f.walkPlan([{x:1,y:1}]).stampAt.length,1);assert.equal(f.walkPlan([{x:1,y:1}]).length,0);
  assert.equal(f.walkPlan([]).stampAt.length,0);
  assert.equal(f.walkPlan([{x:1,y:1},{x:1,y:1}]).legs[0].until,1);
});
