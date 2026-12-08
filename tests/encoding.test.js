const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {XMLParser}=require('fast-xml-parser');
const {encodingForRange}=require('../src/encoding');
const {derivePreset,createBatchPresets}=require('../src/preset');
const ticks=seconds=>String(seconds*254016000000);
test('missing marks never enter bitrate calculation; an explicit zero in point is valid',()=>{
    const unset='-101606400000000000';
    assert.throws(()=>encodingForRange(unset,ticks(118.58)),/缺少有效入点/);
    assert.throws(()=>encodingForRange('0',unset),/缺少有效出点/);
    assert.throws(()=>encodingForRange(unset,unset),/入点和出点/);
    for(const missing of [undefined,null,'',NaN])assert.throws(()=>encodingForRange(missing,ticks(90)),/入点/);
    assert.equal(encodingForRange('0',ticks(90)).seconds,90);
    assert.equal(encodingForRange('0',ticks(118.58)).targetMbps,19.92);
});
test('full episode ranges target about 300 MB including audio; short samples use bounded bitrate',()=>{
    for(const seconds of [76.7,90,120,180]){
        const e=encodingForRange(ticks(15),ticks(15+seconds));
        assert.ok(Math.abs(e.estimatedMB-300)<=1);assert.equal(e.fps,24);
        assert.ok(e.maxMbps>e.targetMbps);
    }
    assert.equal(encodingForRange('0',ticks(5)).targetMbps,50);
    assert.throws(()=>encodingForRange(ticks(5),ticks(4)));
});
test('per-sequence presets retain native captions and exact 24 fps, with independent bitrate and identifiers',async()=>{
    const xml=fs.readFileSync(require.resolve('../local-assets/base.epr'),'utf8'),written=new Map();
    const storage={getDataFolder:async()=>({createFolder:async()=>({createFile:async name=>({nativePath:name,write:async content=>written.set(name,content)})})})};
    const build=await createBatchPresets(storage,{burn:{read:async()=>xml},none:{read:async()=>xml}});
    const ids=new Set();
    for(const seconds of [90,120]){
        const e=encodingForRange('0',ticks(seconds)),paths=await build(e);
        for(const mode of ['burn','none']){
            const r=new XMLParser({ignoreAttributes:false}).parse(written.get(paths[mode])).PremiereData;
            const value=id=>r.ExporterParam.find(p=>p.ParamIdentifier===id).ParamValue;
            assert.equal(value('ADBEVideoFPS'),10584000000);
            assert.equal(value('ADBEVideoWidth'),1080);assert.equal(value('ADBEVideoHeight'),1920);
            assert.equal(value('ADBEVideoAspect'),'1,1');
            assert.equal(value('ADBEVideoTargetBitrate'),e.targetMbps);assert.equal(value('ADBEVideoMaxBitrate'),e.maxMbps);
            assert.equal(value('ADBECaptionExportOption'),mode==='burn'?2:0);assert.ok(r.CaptionParamContainer);
            ids.add(r.PresetID);
        }
    }
    assert.equal(written.size,4);assert.equal(ids.size,4);
});
