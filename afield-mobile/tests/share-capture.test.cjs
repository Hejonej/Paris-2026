const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const ts=require("typescript");
const vm=require("node:vm");
const moduleRef={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/shareCapture.ts","utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022},
}).outputText,{module:moduleRef,exports:moduleRef.exports,Date,Math,URL});
const {normalizeShare,isDuplicate,isInboxItem,extractSafeUrl}=moduleRef.exports;
test("shares from different sources stay as unverified source records",()=>{
  const date=new Date("2026-12-07T12:00:00Z");
  const item=normalizeShare({text:"Found this https://www.instagram.com/reel/xyz/?utm_source=x",meta:{title:"Places in Melbourne"}},date);
  assert.equal(item.title,"Places in Melbourne");
  assert.equal(item.source,"instagram.com");
  assert.equal(item.url.startsWith("https://www.instagram.com/reel/xyz/"),true);
  assert.equal(item.tripId,undefined);
  assert.equal(item.needsAttachmentImport,false);
  assert.equal(isInboxItem(item),true);
});
test("share link deduplication and manual text fallback",()=>{
  const a=normalizeShare({webUrl:"https://www.xiaohongshu.com/explore/abc"});
  const b=normalizeShare({text:"https://www.xiaohongshu.com/explore/abc"});
  assert.equal(isDuplicate(a,b),true);
  const c=normalizeShare({text:"A bookstore worth visiting"});
  assert.equal(c.url,"");
  assert.equal(c.text,"A bookstore worth visiting");
  assert.equal(isDuplicate(a,c),false);
});
test("unsafe schemes and empty input do not create external URLs",()=>{
  assert.equal(extractSafeUrl("javascript:alert(1)"),"");
  assert.equal(extractSafeUrl("file:///Users/secrets"),"");
  assert.equal(normalizeShare({text:"",webUrl:""}),null);
});
test("shared attachments are flagged as not persistently imported",()=>{
  const item=normalizeShare({files:[{path:"file:///tmp/clip.mp4",mimeType:"video/mp4"}]});
  assert.equal(item.attachmentCount,1);
  assert.equal(item.needsAttachmentImport,true);
  assert.equal(item.url,"");
});
