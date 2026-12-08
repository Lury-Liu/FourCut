const test=require('node:test'),assert=require('node:assert/strict');
const {toSrt,englishCaptions}=require('../src/srt');
const ticks=n=>String(n*254016000000);
const cue=(start,end,text)=>({startTicks:ticks(start),endTicks:ticks(end),text});
const track=cues=>({cues,count:cues.length,unreadable:0});
test('automatic SRT includes only identified English tracks and validates saved identity',()=>{
 const inventory={captions:[{id:1,index:0,count:1},{id:2,index:1,count:1},{id:3,index:2,count:1}]};
 const saved={captions:inventory.captions.map(t=>({...t,...track([cue(t.index,t.index+1,t.id===2?'中文':'English')])}))};
 const roles={captions:{1:'en',2:'zh',3:'en'}};
 const merged=englishCaptions(inventory,roles,saved);
 assert.equal(merged.count,2);assert.deepEqual(merged.trackIds,[1,3]);assert.ok(!toSrt(merged).text.includes('中文'));
 assert.throws(()=>englishCaptions(inventory,{captions:{}},saved),/未识别到英文/);
 saved.captions[0].count=2;assert.throws(()=>englishCaptions(inventory,roles,saved),/已保存工程不一致/);
});
test('SRT preserves multilingual lines, sorts timings and supports hours',()=>{
 const result=toSrt(track([cue(3600,3601.234,'你好\nHello'),cue(0,1,'First\n\nsecond')]));
 assert.equal(result.count,2);
 assert.equal(result.text,'1\r\n00:00:00,000 --> 00:00:01,000\r\nFirst\r\nsecond\r\n\r\n2\r\n01:00:00,000 --> 01:00:01,234\r\n你好\r\nHello\r\n');
});
test('SRT clips to source marks and shifts timestamps to exported video zero',()=>{
 const result=toSrt(track([cue(0,5,'before'),cue(8,12,'cross in'),cue(13,25,'cross out'),cue(20,23,'after')]),{inPoint:{ticks:ticks(10)},outPoint:{ticks:ticks(20)}});
 assert.equal(result.count,2);assert.match(result.text,/00:00:00,000 --> 00:00:02,000/);assert.match(result.text,/00:00:03,000 --> 00:00:10,000/);
 assert.ok(!result.text.includes('before'));assert.ok(!result.text.includes('after'));
});
test('SRT rejects unreadable text, invalid timing, absent marks and empty ranges',()=>{
 assert.throws(()=>toSrt({...track([]),unreadable:1}),/正文/);
 assert.throws(()=>toSrt(track([{text:'test'}])),/时间/);
 assert.throws(()=>toSrt(track([cue(1,2,'text')]),{inPoint:{ticks:'-1'},outPoint:{ticks:ticks(3)}}),/入点/);
 assert.throws(()=>toSrt(track([cue(1,2,' ')])),/没有字幕/);
});
