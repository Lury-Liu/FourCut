const test=require('node:test'),assert=require('node:assert/strict');
const {adapter}=require('../src/host');
function fixture({reject=0,throwAt=0,ignoreMute=false}={}) {
    let n=0,trackReads=0;const submissions=[];
    function track(id,muted=false){const clips=Array.from({length:3},()=>({disabled:false,isDisabled:async function(){return this.disabled;},createSetDisabledAction:async function(v){return()=>{this.disabled=v;};}}));return{clips,id,name:'Track '+id,muted,isMuted:async function(){trackReads++;return this.muted;},setMute:async function(v){if(!ignoreMute)this.muted=v;return true;},getTrackItems:async()=>clips};}
    function sequence(id){return{guid:{toString:()=>id},name:'04',Caption:[track(1),track(2)],Audio:[track(1),track(2),track(3)],Video:[track(1)],
        inPoint:{ticks:'0'},outPoint:{ticks:'100000000000'},
        getInPoint:async function(){return this.inPoint;},getOutPoint:async function(){return this.outPoint;},
        createSetInPointAction:async function(time){return()=>{this.inPoint=time;};},
        createSetOutPointAction:async function(time){return()=>{this.outPoint=time;};},
        createCloneAction:async function(){return()=>{const copy=sequence('copy'+(++n));for(const type of ['Caption','Audio','Video'])copy[type]=this[type].map(t=>track(t.id,t.muted));sequences.push(copy);};},
        getProjectItem:async function(){return {createSetNameAction:async name=>()=>{this.name=name;}};}};}
    const source=sequence('source'),sequences=[source];source.inPoint={ticks:'20000000000'};source.outPoint={ticks:'70000000000'};
    const addMethods=s=>{for(const type of ['Caption','Audio','Video']){s['get'+type+'TrackCount']=async()=>s[type].length;s['get'+type+'Track']=async i=>s[type][i];}return s;};
    const project={guid:{toString:()=>'project'},path:'test.prproj',getSequences:async()=>sequences.map(addMethods),lockedAccess:fn=>fn(),executeTransaction:fn=>{fn({addAction:a=>a()});return true;}};
    const manager={isAMEInstalled:true,exportSequence:async(seq,type,output,preset,exportFull)=>{
        submissions.push({id:seq.guid.toString(),type,output,preset,exportFull,inTicks:seq.inPoint.ticks,outTicks:seq.outPoint.ticks,c:seq.Caption.map(t=>t.muted),a:seq.Audio.map(t=>t.muted),disabled:seq.Audio.map(t=>t.clips.map(c=>c.disabled))});
        if(submissions.length===throwAt)throw new Error('connection lost');return submissions.length!==reject;
    }};
    const api={Project:{getActiveProject:async()=>project},ClipProjectItem:{cast:x=>x},Constants:{TrackItemType:{CLIP:1},ExportType:{QUEUE_TO_AME:'queue'}},EncoderManager:{getManager:()=>manager,getExportFileExtension:async()=> 'mp4'}};
    return{host:adapter(api),source,sequences,submissions,manager,project,trackReads:()=>trackReads};
}
async function setup(f){const snapshot=await f.host.read();return{snapshot,selections:[{id:'source',roles:{captions:{1:'en',2:'zh'},bgm:[2]}}]};}
test('one English SRT per episode shares the exact live range with all video versions',async()=>{
 const f=fixture(),{snapshot,selections}=await setup(f),ledger=[];let writes=0;
 const ticks=n=>String(n*254016000000);
 selections[0].englishTrack={count:2,unreadable:0,trackIds:[1],cues:[{startTicks:ticks(8),endTicks:ticks(12),text:'First'},{startTicks:ticks(15),endTicks:ticks(25),text:'Last'}]};
 f.source.inPoint={ticks:ticks(10)};f.source.outPoint={ticks:ticks(20)};
 await f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',ledger,()=>{},async files=>{
  writes++;assert.equal(files.length,1);assert.equal(files[0].basename,'04.srt');
  assert.match(files[0].text,/00:00:00,000 --> 00:00:02,000/);assert.match(files[0].text,/00:00:05,000 --> 00:00:10,000/);
  assert.deepEqual(files[0].range,{inTicks:ticks(10),outTicks:ticks(20)});
  assert.equal(f.sequences.length,1);assert.equal(f.submissions.length,0);
  f.source.inPoint={ticks:ticks(11)};f.source.outPoint={ticks:ticks(19)};
 });
 assert.equal(writes,1);assert.equal(f.submissions.length,4);
 assert.ok(f.submissions.every(j=>j.inTicks===ticks(10)&&j.outTicks===ticks(20)));
});
test('subtitle validation or write failure prevents cloning and ME submission',async()=>{
 const f=fixture(),{snapshot,selections}=await setup(f);
 selections[0].englishTrack={count:1,unreadable:1,cues:[]};let writes=0;
 await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[],()=>{},async()=>{writes++;}),/字幕正文不完整/);
 assert.equal(writes,0);assert.equal(f.sequences.length,1);
 selections[0].englishTrack={count:1,unreadable:0,cues:[{startTicks:'0',endTicks:'100000000000',text:'English'}]};
 await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[],()=>{},async()=>{throw new Error('disk full');}),/disk full/);
 assert.equal(f.sequences.length,1);assert.equal(f.submissions.length,0);
});
test('four isolated clones go to ME with correct caption and BGM state; source untouched',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f),ledger=[];
    await f.host.queue(snapshot,selections,async()=>({burn:'burn.epr',none:'none.epr'}),'output',ledger);
    assert.equal(f.sequences.length,5);assert.equal(new Set(f.submissions.map(j=>j.id)).size,4);
    assert.deepEqual(f.submissions.map(j=>j.c),[[false,true],[true,true],[true,true],[false,false]]);
    assert.deepEqual(f.submissions.map(j=>j.a),[[false,false,false],[false,false,false],[false,true,false],[false,false,false]]);
    assert.deepEqual(f.source.Caption.map(t=>t.muted),[false,false]);assert.deepEqual(f.source.Audio.map(t=>t.muted),[false,false,false]);
    assert.deepEqual(f.submissions.map(j=>j.output.split('/').pop()),['EP04.mp4','04.mp4','04.mp4','04.mp4']);
    assert.deepEqual(f.submissions.map(j=>j.disabled[1]),[[false,false,false],[false,false,false],[true,true,true],[false,false,false]]);
    assert.ok(f.source.Audio.every(t=>t.clips.every(c=>!c.disabled)));
    assert.ok(ledger.every(j=>j.status==='accepted'));assert.ok(f.submissions.every(j=>j.type==='queue'));
    assert.deepEqual(f.submissions.map(j=>j.output.split('/')[1]),['审片','有背景音乐无字幕版','无背景音乐无字幕版','国内']);
    assert.deepEqual(ledger.map(j=>j.output),f.submissions.map(j=>j.output));
    assert.ok(f.submissions.every(j=>j.exportFull===false&&j.inTicks==='20000000000'&&j.outTicks==='70000000000'));
    assert.ok(ledger.every(j=>j.range.inTicks==='20000000000'&&j.range.outTicks==='70000000000'));
    assert.equal(f.source.inPoint.ticks,'20000000000');assert.equal(f.source.outPoint.ticks,'70000000000');
});
test('queue uses current source marks even when they changed after reading the list',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f);
    f.source.inPoint={ticks:'30000000000'};f.source.outPoint={ticks:'60000000000'};
    await f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[]);
    assert.ok(f.submissions.every(j=>!j.exportFull&&j.inTicks==='30000000000'&&j.outTicks==='60000000000'));
});
test('missing source marks block all clones and can be corrected and retried in the same session',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f),ledger=[];
    f.source.inPoint={ticks:'-101606400000000000'};
    f.source.outPoint={ticks:String(118.58*254016000000)};
    await assert.rejects(f.host.ranges(snapshot,['source']),/序列「04」.*缺少有效入点/);
    let presets=0;
    const prepare=async()=>{presets++;return{burn:'b',none:'n'};};
    await assert.rejects(f.host.queue(snapshot,selections,prepare,'out',ledger),/序列「04」.*缺少有效入点/);
    assert.equal(presets,0);assert.equal(f.sequences.length,1);assert.equal(f.submissions.length,0);
    f.source.inPoint={ticks:'0'};
    const ranges=await f.host.ranges(snapshot,['source']);
    assert.equal(ranges.source.encoding.seconds,118.58);
    await f.host.queue(snapshot,selections,prepare,'out',ledger);
    assert.equal(f.submissions.length,4);assert.ok(ledger.every(j=>j.encoding.targetMbps===19.92));
});
test('an incomplete range on a later sequence stops the whole batch before host mutation',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f);
    await (await f.source.createCloneAction())();
    const second=f.sequences[1];second.name='bad';second.outPoint={ticks:'-101606400000000000'};
    const current=await f.host.read();
    const both=[...selections,{...selections[0],id:second.guid.toString()}];
    await assert.rejects(f.host.queue(current,both,async()=>({burn:'b',none:'n'}),'out',[]),/序列「bad」.*缺少有效出点/);
    assert.equal(f.sequences.length,2);assert.equal(f.submissions.length,0);
});

test('one or two selected versions create and enqueue only their own copies',async()=>{
    for(const versionIds of [['domestic'],['review','domestic'],['clean']]){
        const f=fixture(),{snapshot,selections}=await setup(f),ledger=[];
        selections[0].versionIds=versionIds;
        await f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',ledger);
        assert.equal(f.sequences.length,1+versionIds.length);
        assert.equal(f.submissions.length,versionIds.length);
        assert.deepEqual(f.submissions.map(j=>j.output.split('/')[1]),versionIds.map(id=>({review:'审片',domestic:'国内',clean:'有背景音乐无字幕版'})[id]));
        assert.deepEqual(f.source.Caption.map(t=>t.muted),[false,false]);
    }
});

test('bitrate calculation uses live in/out range once and all four versions share it',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f),settings=[],ledger=[];
    f.source.inPoint={ticks:String(20*254016000000)};
    f.source.outPoint={ticks:String(110*254016000000)};
    await f.host.queue(snapshot,selections,async e=>{settings.push(e);return{burn:'90-burn.epr',none:'90-none.epr'};},'out',ledger);
    assert.equal(settings.length,1);assert.equal(settings[0].seconds,90);
    assert.ok(ledger.every(j=>j.encoding.estimatedMB===300&&j.encoding.fps===24));
    assert.deepEqual(f.submissions.map(j=>j.preset),['90-burn.epr','90-none.epr','90-none.epr','90-burn.epr']);
});
test('partial rejection is recorded and remaining submissions stop',async()=>{
    const f=fixture({reject:2}),{snapshot,selections}=await setup(f),ledger=[];
    await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',ledger));
    assert.deepEqual(ledger.map(j=>j.status),['accepted','rejected','prepared','prepared']);assert.equal(f.submissions.length,2);
});
test('transport failure records uncertainty, does not retry',async()=>{
    const f=fixture({throwAt:2}),{snapshot,selections}=await setup(f),ledger=[];
    await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',ledger));
    assert.equal(ledger[1].status,'uncertain');assert.equal(f.submissions.length,2);
});
test('ignored track writes stop before encoding',async()=>{
    const f=fixture({ignoreMute:true}),{snapshot,selections}=await setup(f);
    await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[]));assert.equal(f.submissions.length,0);
});
test('changed source or missing ME fails before creating copies',async()=>{
    const f=fixture(),{snapshot,selections}=await setup(f);f.source.Audio[0].muted=true;
    await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[]));assert.equal(f.sequences.length,1);
    f.source.Audio[0].muted=false;f.manager.isAMEInstalled=false;
    await assert.rejects(f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[]));assert.equal(f.sequences.length,1);
});
test('saved text evidence is matched by actual track id/index/count',async()=>{
    const f=fixture(),{snapshot}=await setup(f),inv=snapshot.sequences[0];
    const r=f.host.roles(inv,{captions:[{id:1,index:0,count:3,language:'en'},{id:2,index:1,count:99,language:'zh'}]});
    assert.equal(r.captions[1],'en');assert.equal(r.captions[2],'unknown');
});

test('four-version batch limits host mute reads while preserving write verification',async()=>{
 const f=fixture(),{snapshot,selections}=await setup(f);
 await f.host.queue(snapshot,selections,async()=>({burn:'b',none:'n'}),'out',[]);
 assert.ok(f.trackReads()<=90);
});
