const { encodingForRange } = require('./encoding');
const TICKS_PER_MS = 254016000;
function timestamp(ms) {
    const hours=Math.floor(ms/3600000), minutes=Math.floor(ms/60000)%60, seconds=Math.floor(ms/1000)%60;
    return [hours,minutes,seconds].map(n=>String(n).padStart(2,'0')).join(':')+','+String(ms%1000).padStart(3,'0');
}
function toSrt(track, range) {
    if(track.unreadable || !track.cues || track.cues.length!==track.count)
        throw new Error('字幕正文不完整，请保存工程并重新读取');
    let start=0,end=Infinity;
    if(range){
        encodingForRange(range.inPoint?.ticks,range.outPoint?.ticks);
        start=Number(range.inPoint.ticks)/TICKS_PER_MS;end=Number(range.outPoint.ticks)/TICKS_PER_MS;
    }
    const cues=[];
    for(const cue of track.cues){
        const a=Number(cue.startTicks)/TICKS_PER_MS,b=Number(cue.endTicks)/TICKS_PER_MS;
        if(cue.startTicks==null || cue.endTicks==null || !Number.isFinite(a) || !Number.isFinite(b) || a<0 || b<=a)
            throw new Error('字幕时间不可读取，请保存工程并重新读取');
        const text=cue.text.replace(/\r\n?/g,'\n').split('\n').filter(line=>line.trim()).join('\n').trim();
        const from=Math.round(Math.max(a,start)-start),to=Math.round(Math.min(b,end)-start);
        if(text && b>start && a<end && to>from)cues.push({from,to,text});
    }
    cues.sort((a,b)=>a.from-b.from);
    if(!cues.length)throw new Error('所选轨道在导出范围内没有字幕');
    return {count:cues.length,text:cues.map((c,i)=>(i+1)+'\r\n'+timestamp(c.from)+' --> '+timestamp(c.to)+'\r\n'+c.text.replace(/\n/g,'\r\n')).join('\r\n\r\n')+'\r\n'};
}
function englishCaptions(inventory, roles, savedSequence) {
    const selected=inventory.captions.filter(t=>roles.captions[t.id]==='en');
    if(!selected.length)throw new Error('未识别到英文字幕轨，请在“字幕与 BGM”确认英文轨');
    const tracks=selected.map(t=>{
        const saved=savedSequence?.captions.find(c=>c.id===t.id && c.index===t.index && c.count===t.count);
        if(!saved || !saved.cues)throw new Error('英文字幕与已保存工程不一致，请先保存工程并刷新');
        return saved;
    });
    return {count:tracks.reduce((n,t)=>n+t.count,0),unreadable:tracks.reduce((n,t)=>n+t.unreadable,0),
        cues:tracks.flatMap(t=>t.cues),trackIds:selected.map(t=>t.id)};
}
module.exports={toSrt,englishCaptions};
