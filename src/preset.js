const { XMLParser } = require('fast-xml-parser');
function verifyPreset(xml, mode) {
    const root = new XMLParser({ignoreAttributes:false}).parse(xml).PremiereData;
    const presets = [].concat(root?.AMEPreset || []);
    const preset = root?.DoVideo !== undefined ? root : presets.find(p => p.DoVideo !== undefined);
    const params = [].concat(root?.ExporterParam || []);
    const caption = params.find(p => p.ParamIdentifier === 'ADBECaptionExportOption');
    if (!preset || preset.DoVideo !== true || preset.DoAudio !== true) throw new Error('请选择同时导出视频和声音的编码预设');
    if (!preset.CaptionParamContainer) throw new Error('编码预设缺少 ME 字幕参数，不能保证烧录结果');
    const burn = preset.DoCaptions !== false && Number(caption?.ParamValue) === 2;
    const none = preset.DoCaptions === false || Number(caption?.ParamValue) === 0;
    if (!(mode === 'burn' ? burn : none)) throw new Error(mode === 'burn' ? '这份预设未设为烧录字幕' : '这份预设未设为无字幕');
}
// Retain the modern Adobe caption structure; explicitly set output parameters.
function derivePreset(xml, mode, encoding = {targetMbps:26.35,maxMbps:32.94}) {
    const value=mode==='burn'?2:0;
    const values = { ADBECaptionExportOption:value, ADBEVideoWidth:1080, ADBEVideoHeight:1920,
        ADBEVideoFPS:10584000000, ADBEVideoAspect:'1,1',
        ADBEVideoTargetBitrate:encoding.targetMbps, ADBEVideoMaxBitrate:encoding.maxMbps };
    let changed=false;
    let result=xml.replace(/<ExporterParam\b[^>]*>[\s\S]*?<\/ExporterParam>/g, block=>{
        const id=block.match(/<ParamIdentifier>([^<]+)<\/ParamIdentifier>/)?.[1];
        if(id==='ADBEVideoMatchSource')return block.replace(/<ParamArbData\b[^>]*>[\s\S]*?<\/ParamArbData>/,
            '<ParamArbData Encoding="base64" Checksum="2374864269">AAAAAA==</ParamArbData>');
        if(id==='ADBECaptionExportOption')changed=true;
        if(!Object.prototype.hasOwnProperty.call(values,id))return block;
        return block.replace(/<ParamValue>[^<]*<\/ParamValue>/,'<ParamValue>'+values[id]+'</ParamValue>')
            .replace(/<ParamIsDisabled>true<\/ParamIsDisabled>/,'<ParamIsDisabled>false</ParamIsDisabled>');
    });
    if(!changed)throw new Error('默认编码模板缺少字幕导出参数');
    if(!/<DoCaptions>/.test(result))result=result.replace(/(<PremiereData\b[^>]*>)/,'$1\n\t<DoCaptions>true</DoCaptions>');
    result=result.replace(/<PresetName>[\s\S]*?<\/PresetName>/,'<PresetName>FourCut - 竖屏24fps - '+encoding.targetMbps+'Mbps - '+(mode==='burn'?'烧录字幕':'无字幕')+'</PresetName>')
        .replace(/<PresetID>[^<]*<\/PresetID>/,'<PresetID>fcc00000-0000-4000-8009-'+String(Math.round(encoding.targetMbps*100)).padStart(10,'0')+'0'+value+'</PresetID>');
    verifyPreset(result,mode);return result;
}
async function loadDefaults(fs) {
    const plugin=await fs.getPluginFolder(), paths={}, files={};
    for(const mode of ['burn','none']) {
        const file=await plugin.getEntry('default-'+mode+'.epr');
        verifyPreset(await file.read(),mode);paths[mode]=file.nativePath;files[mode]=file;
    }
    return {paths,files};
}
async function createBatchPresets(fs, files, modes = ['burn','none']) {
    const templates={};
    for(const mode of modes)templates[mode]=await files[mode].read();
    const data=await fs.getDataFolder(), folder=await data.createFolder('encoding-'+Date.now());
    let index=0;
    return async encoding=>{
        const paths={};index++;
        for(const mode of modes){
            const file=await folder.createFile(index+'-'+mode+'.epr',{overwrite:false});
            await file.write(derivePreset(templates[mode],mode,encoding));paths[mode]=file.nativePath;
        }
        return paths;
    };
}
module.exports = { verifyPreset, derivePreset, loadDefaults, createBatchPresets };
