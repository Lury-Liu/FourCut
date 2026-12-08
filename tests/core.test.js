const test = require('node:test'), assert = require('node:assert/strict');
const { gzipSync } = require('node:zlib');
const { classify } = require('../src/language');
const { plan } = require('../src/plan');
const { readProject, captionText } = require('../src/project-reader');
const { verifyPreset, derivePreset } = require('../src/preset');
function encoded(text) {
    const str=Buffer.from(text), b=Buffer.alloc(165+str.length);
    b.writeUInt32LE(0x11223344,8);b.writeUInt32LE(12,12);
    for(const [table,vt] of [[24,18],[64,58],[128,122]]) {b.writeUInt16LE(6,vt);b.writeUInt16LE(8,vt+2);b.writeUInt16LE(4,vt+4);b.writeInt32LE(table-vt,table);}
    b.writeUInt32LE(36,28);b.writeUInt32LE(28,68);b.writeUInt32LE(1,96);b.writeUInt32LE(28,100);b.writeUInt32LE(28,132);
    b.writeUInt32LE(str.length,160);str.copy(b,164);return b.toString('base64');
}
test('caption text reads only text runs, preserving Unicode and newlines',()=>{
    assert.equal(captionText(encoded('你好\nHello world')), '你好\nHello world');
    assert.throws(()=>captionText('AAAA'));
});
test('language aggregates cues and ignores short numbers or isolated names',()=>{
    assert.equal(classify(['Hello there friend','Where are you going','This is a test','123','Sam']).language,'en');
    assert.equal(classify(['你好世界','我们回家','这是测试','Sam']).language,'zh');
    assert.equal(classify(['123','Sam']).language,'unknown');
    assert.equal(classify(Array(4).fill('我们回家吧\nLet us all go back home')).language,'mixed');
    assert.equal(classify(['This is one caption']).language,'en');
    assert.equal(classify(['我们回家吧']).language,'zh');
    assert.equal(classify(['Yes','No','Okay']).language,'en');
});
test('preset pair uses the same explicit encoding parameters and distinct caption modes',()=>{
    const xml='<PremiereData><DoVideo>true</DoVideo><DoAudio>true</DoAudio><DoCaptions>true</DoCaptions><CaptionParamContainer ObjectRef="100"/><PresetName>Source</PresetName><PresetID>source-id</PresetID><ExporterParam ObjectID="1"><ParamIdentifier>ADBEVideoMatchSource</ParamIdentifier><ParamArbData Encoding="base64" Checksum="550866317">f2AAAA==</ParamArbData></ExporterParam><ExporterParam ObjectID="2"><ParamIdentifier>ADBECaptionExportOption</ParamIdentifier><ParamValue>2</ParamValue></ExporterParam><ExporterParam ObjectID="3"><ParamIdentifier>ADBEVideoTargetBitrate</ParamIdentifier><ParamValue>20</ParamValue></ExporterParam></PremiereData>';
    const burn=derivePreset(xml,'burn'),none=derivePreset(xml,'none');verifyPreset(burn,'burn');verifyPreset(none,'none');
    const {XMLParser}=require('fast-xml-parser'),parser=new XMLParser({ignoreAttributes:false});
    const a=parser.parse(burn).PremiereData,b=parser.parse(none).PremiereData;
    assert.notEqual(a.PresetID,b.PresetID);
    assert.deepEqual(a.ExporterParam.filter(p=>p.ParamIdentifier!=='ADBECaptionExportOption'),b.ExporterParam.filter(p=>p.ParamIdentifier!=='ADBECaptionExportOption'));
    assert.ok(burn.includes('<ParamArbData Encoding="base64" Checksum="2374864269">AAAAAA==</ParamArbData>'));
    assert.throws(()=>derivePreset('<PremiereData/>','burn'));
});
test('legacy caption-only presets are rejected; bundled presets include modern caption container and explicit portrait settings',()=>{
    const fs=require('node:fs'),{XMLParser}=require('fast-xml-parser');
    const xml=fs.readFileSync(require.resolve('../local-assets/base.epr'),'utf8');
    for(const mode of ['burn','none']){
        const output=derivePreset(xml,mode),r=new XMLParser({ignoreAttributes:false}).parse(output).PremiereData;
        assert.ok(r.CaptionParamContainer);
        assert.equal(r.ExporterParam.find(p=>p.ParamIdentifier==='ADBECaptionExportOption').ParamValue,mode==='burn'?2:0);
        assert.equal(r.ExporterParam.find(p=>p.ParamIdentifier==='ADBEVideoMatchSource').ParamArbData['#text'],'AAAAAA==');
        assert.equal(r.ExporterParam.find(p=>p.ParamIdentifier==='ADBEVideoWidth').ParamValue,1080);
        assert.equal(r.ExporterParam.find(p=>p.ParamIdentifier==='ADBEVideoHeight').ParamValue,1920);
        assert.equal(r.ExporterParam.find(p=>p.ParamIdentifier==='ADBEVideoAspect').ParamValue,'1,1');
        assert.equal(r.FilterParamContainer,undefined);
        assert.equal(r.PostProcParamContainer,undefined);
        verifyPreset(output,mode);
    }
    assert.throws(()=>verifyPreset('<PremiereData><DoVideo>true</DoVideo><DoAudio>true</DoAudio><ExporterParam><ParamIdentifier>ADBECaptionsExportOption</ParamIdentifier><ParamValue>2</ParamValue></ExporterParam></PremiereData>','burn'));
});
test('saved project resolves sequence/track references and shared binary blobs',()=>{
    const data=encoded('This is the caption text');
    const xml=`<PremiereData><Sequence ObjectUID="seq"><Name>demo</Name><TrackGroups><TrackGroup><Second ObjectRef="group"/></TrackGroup></TrackGroups></Sequence>
    <DataTrackGroup ObjectID="group"><TrackGroup><Tracks><Track Index="0" ObjectURef="track"/></Tracks></TrackGroup></DataTrackGroup>
    <CaptionDataClipTrack ObjectUID="track"><DataClipTrack><ClipTrack><Track><Index>0</Index><ID>7</ID></Track><ClipItems><TrackItems>${[1,2,3].map(i=>`<TrackItem ObjectRef="${i}"/>`).join('')}</TrackItems></ClipItems></ClipTrack></DataClipTrack></CaptionDataClipTrack>
    ${[1,2,3].map(i=>`<CaptionDataClipTrackItem ObjectID="${i}"><DataClipTrackItem><ClipTrackItem><TrackItem><Start>${i*254016000000}</Start><End>${(i+1)*254016000000}</End></TrackItem></ClipTrackItem></DataClipTrackItem><BlockVector><BlockVectorItem ObjectRef="b${i}"/></BlockVector></CaptionDataClipTrackItem><Block ObjectID="b${i}"><FormattedTextData Encoding="base64" BinaryHash="same">${i===1?data:''}</FormattedTextData></Block>`).join('')}</PremiereData>`;
    const result=readProject(gzipSync(xml));
    assert.equal(result[0].captions[0].language,'en');assert.equal(result[0].captions[0].unreadable,0);
    assert.equal(result[0].captions[0].count,3);
    assert.equal(result[0].captions[0].cues,undefined);
    const full=readProject(gzipSync(xml),{includeCues:true})[0].captions[0];
    assert.equal(full.cues.length,3);assert.equal(full.cues[0].text,'This is the caption text');
    assert.equal(full.cues[0].startTicks,'254016000000');
});
const inv={name:'04',captions:[{id:9},{id:3}],audio:[{id:1,muted:false},{id:2,muted:true},{id:3,muted:false}],video:[{id:1,muted:false},{id:2,muted:true}]};
test('four versions obey language roles and isolate BGM, preserve original voice/effects/video',()=>{
    const before=JSON.stringify(inv),jobs=plan(inv,{captions:{9:'zh',3:'en'},bgm:[2]});
    assert.deepEqual(jobs.map(j=>j.captionMutes),[[true,false],[true,true],[true,true],[false,false]]);
    assert.deepEqual(jobs.map(j=>j.audioMutes),[[false,false,false],[false,false,false],[false,true,false],[false,false,false]]);
    assert.deepEqual(jobs[0].videoMutes,[false,true]);assert.equal(JSON.stringify(inv),before);
});
test('unknown/mixed need explicit choice; absent languages do not gate export',()=>{
    assert.throws(()=>plan(inv,{captions:{9:'unknown',3:'en'},bgm:[]}));
    assert.throws(()=>plan(inv,{captions:{9:'mixed',3:'en'},bgm:[]}));
    assert.equal(plan(inv,{captions:{9:'ignore',3:'ignore'},bgm:[]}).length,4);
});

test('selected versions alone determine jobs and caption requirements',()=>{
    const roles={captions:{9:'unknown',3:'unknown'},bgm:[2]};
    assert.deepEqual(plan(inv,roles,['clean','water']).map(j=>j.id),['clean','water']);
    assert.throws(()=>plan(inv,roles,['review']));
    assert.throws(()=>plan(inv,roles,[]),/至少选择/);
    roles.captions={9:'mixed',3:'en'};
    assert.deepEqual(plan(inv,roles,['domestic']).map(j=>j.captionMutes),[[false,false]]);
    assert.throws(()=>plan(inv,roles,['review']),/中英文/);
});
test('presets reject sidecar/disabled audio and accept burn/none without rewriting XML',()=>{
    const xml=(mode,audio=true)=>`<PremiereData><AMEPreset><DoVideo>true</DoVideo><DoAudio>${audio}</DoAudio><DoCaptions>true</DoCaptions><CaptionParamContainer ObjectRef="100"/></AMEPreset><ExporterParam><ParamIdentifier>ADBECaptionExportOption</ParamIdentifier><ParamValue>${mode}</ParamValue></ExporterParam></PremiereData>`;
    verifyPreset(xml(2),'burn');verifyPreset(xml(0),'none');
    assert.throws(()=>verifyPreset(xml(1),'burn'));assert.throws(()=>verifyPreset(xml(2,false),'burn'));
});
