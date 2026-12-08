const ppro = require('premierepro');
const { storage } = require('uxp');
const { adapter } = require('./host');
const { readProject } = require('./project-reader');
const { plan, versions, filename } = require('./plan');
const { toSrt, englishCaptions } = require('./srt');
const { verifyPreset, loadDefaults, createBatchPresets } = require('./preset');
const { rows } = require('./sequence-list');
const { fileUrl } = require('./paths');
const host = adapter(ppro), fs = storage.localFileSystem;
const $ = id => document.getElementById(id);
let snapshot, saved = [], activeId, selected = new Set(), roleMap = {};
const selectedVersions = new Set(versions.map(v => v.id));
let busy = false, submitted = false, folder, presets = {}, presetFiles = {}, page = 'source';
let copyIds = new Set(), showCopies = false;
let captionReadError;
function visibleSequences() { return snapshot.sequences.filter(s => showCopies || !copyIds.has(s.id)); }
function copyStorageKey() { return 'fourcut:copies:' + snapshot.projectId; }
const names = {en:'英文',zh:'中文',mixed:'中英混合',unknown:'待确认',ignore:'不用于字幕'};
function expandStatus(expanded) {
    $('status-area').classList.toggle('expanded', expanded);
    $('toggle-status').setAttribute('aria-expanded', String(expanded));
    $('status-toggle-label').textContent = expanded ? '收起' : '展开';
}
function status(message, error = false) {
    $('status').textContent = message;
    $('status-area').classList.toggle('error', error);
    if (error) expandStatus(true);
}
function setPage(value) {
    page = value;
    for (const key of ['source','tracks','output']) {
        $('page-'+key).hidden = key !== page;
        $('tab-'+key).classList.toggle('active', key === page);
        $('tab-'+key).setAttribute('aria-current', key === page ? 'step' : 'false');
    }
    $('next').hidden = page === 'output';
    $('next').textContent = page === 'source' ? '下一步：轨道' : '下一步：输出';
    $('preview').hidden = $('queue').hidden = page !== 'output';
    document.querySelector('.workspace').scrollTop = 0;
}
function showSummary() {
    $('selected-total').textContent = selected.size + ' 集';
    $('job-total').textContent = selected.size * selectedVersions.size + ' 个视频任务';
}
function showRecognition() {
    const languages=visibleSequences().flatMap(s=>Object.values(roleMap[s.id].captions));
    const confirmed=languages.filter(l=>l!=='unknown').length;
    $('recognition').textContent=captionReadError?'字幕正文未读取，保存工程后刷新重试':
        !languages.length?'当前列表没有字幕轨':'字幕：'+confirmed+'/'+languages.length+' 已确认'+
        (confirmed===languages.length?'':' · 待确认的轨道可在第二页修正');
}
function syncQueueButton() {
    $('queue').disabled = busy;
    $('queue').textContent = submitted ? '新建批次' : '加入 ME 队列';
}
function node(tag, text, className) {
    const el = document.createElement(tag); if (text != null) el.textContent = text;
    if (className) el.className = className; return el;
}
function configKey(seq) { return 'fourcut:' + snapshot.projectId + ':' + seq.id; }
function loadRoles(seq) {
    const text = saved.find(s => s.id === seq.id), detected = host.roles(seq, text);
    const cached = localStorage.getItem(configKey(seq));
    if (cached) {
        const previous = JSON.parse(cached);
        const topology = JSON.stringify([seq.captions,seq.audio].map(ts => ts.map(t => [t.id,t.name])));
        if (previous.topology === topology) {
            // Explicit corrections persist while the track identities remain unchanged.
            detected.overrides = previous.overrides || {};
            Object.assign(detected.captions, detected.overrides);
            detected.bgm = previous.bgm; detected.noBgm = previous.noBgm;
        }
    }
    return detected;
}
function remember(seq) {
    const r = roleMap[seq.id];
    localStorage.setItem(configKey(seq), JSON.stringify({
        topology: JSON.stringify([seq.captions,seq.audio].map(ts => ts.map(t => [t.id,t.name]))),
        overrides:r.overrides || {},bgm:r.bgm,noBgm:r.noBgm
    }));
    syncQueueButton();
    showRecognition();
}
function showSequences() {
    $('sequences').textContent = '';
    const visible=visibleSequences().sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    if(!visible.some(s=>s.id===activeId))activeId=visible[0]?.id;
    $('sequence-count').textContent='显示 '+visible.length+' 个 · 已选 '+selected.size+' 个';
    const copies=snapshot.sequences.filter(s=>copyIds.has(s.id)).length;
    $('toggle-copies').hidden=!copies;
    $('toggle-copies').textContent=(showCopies?'隐藏':'显示')+'副本 ('+copies+')';
    $('select-visible').textContent=visible.length && visible.every(s=>selected.has(s.id)) ? '取消全选' : '全选当前列表';
    $('track-sequence').textContent='';
    for(const seq of visible){const option=node('option',seq.name+(selected.has(seq.id)?' · 已选':''));option.value=seq.id;$('track-sequence').appendChild(option);}
    $('track-sequence').value=activeId || '';
    showSummary();
    showRecognition();
    for (const group of rows(visible)) {
      const row=node('div',null,'sequence-row');
      for (const seq of group) {
        const card = node('div', null, 'sequence' + (seq.id === activeId ? ' active' : ''));
        const inner = node('div',null,'sequence-card'), top = node('div',null,'sequence-top');
        const button = node('button', seq.name,'sequence-title'); button.title=seq.name;
        button.onclick = () => { activeId = seq.id; showSequences(); showTracks(); };
        const check = node('input'); check.type = 'checkbox'; check.checked = selected.has(seq.id);
        check.setAttribute('aria-label','导出序列 '+seq.name);
        check.onchange = () => { check.checked ? selected.add(seq.id) : selected.delete(seq.id); showSequences(); };
        top.appendChild(button); top.appendChild(check); inner.appendChild(top);
        inner.appendChild(node('p',seq.captions.length+' 条字幕轨','sequence-meta'));
        card.appendChild(inner); row.appendChild(card);
      }
      $('sequences').appendChild(row);
    }
}
function showTracks() {
    $('tracks').textContent = '';
    const seq = snapshot.sequences.find(s => s.id === activeId);
    if (!seq) { $('srt-track').textContent='';$('srt-export').disabled=true;return; }
    const roles = roleMap[seq.id];
    $('srt-track').textContent='';
    for(const t of seq.captions){const o=node('option','C'+(t.index+1)+' · '+names[roles.captions[t.id]]);o.value=String(t.id);$('srt-track').appendChild(o);}
    const english=seq.captions.find(t=>roles.captions[t.id]==='en');
    if(english)$('srt-track').value=String(english.id);
    else $('srt-track').selectedIndex=-1;
    $('srt-export').disabled=!seq.captions.length;
    const captions=node('div',null,'caption-grid');$('tracks').appendChild(captions);
    if (!seq.captions.length) $('tracks').appendChild(node('p','本序列没有独立字幕轨。','empty'));
    for (const track of seq.captions) {
        const column=node('div',null,'caption-column'), row = node('div',null,'track-card'), top=node('div',null,'track-top'), identity=node('div',null,'track-identity');
        identity.appendChild(node('span','C'+(track.index+1),'track-id'));identity.appendChild(node('span',track.name,'track-name'));
        const actions=node('div',null,'track-actions'), edit=node('button','修改','text-button');
        actions.appendChild(node('span',names[roles.captions[track.id]],'badge '+roles.captions[track.id]));actions.appendChild(edit);
        top.appendChild(identity);top.appendChild(actions);row.appendChild(top);
        const select = node('select');
        select.hidden=true;select.setAttribute('aria-label','C'+(track.index+1)+' 字幕语言');
        const automatic=node('option','自动识别');automatic.value='auto';select.appendChild(automatic);
        for (const [value,text] of Object.entries(names)) { const o = node('option',text); o.value=value; select.appendChild(o); }
        select.value = roles.overrides?.[track.id] || 'auto';
        select.onchange = () => {
            roles.overrides=roles.overrides||{};
            if(select.value==='auto'){
                delete roles.overrides[track.id];
                roles.captions[track.id]=host.roles(seq,saved.find(s=>s.id===seq.id)).captions[track.id];
            }else roles.captions[track.id]=roles.overrides[track.id]=select.value;
            remember(seq);showTracks();
        };
        const e = roles.evidence[track.id];
        row.appendChild(node('p',roles.overrides?.[track.id] ? '手动指定' : e.source === 'saved-project-text' ? '正文识别 · '+e.count+' 条' : '名称推测 · 待读取正文','track-detail'));
        if (e.samples.length) {const sample=node('p',e.samples[0],'sample');sample.title=e.samples[0];row.appendChild(sample);}
        const correction=node('div',null,'correction');correction.hidden=true;
        edit.onclick=()=>{correction.hidden=!correction.hidden;select.hidden=correction.hidden;edit.textContent=correction.hidden?'修改':'收起';};
        correction.appendChild(select);row.appendChild(correction);
        column.appendChild(row);captions.appendChild(column);
    }
    const heading=node('div',null,'bgm-heading');heading.appendChild(node('h3','背景音乐'));heading.appendChild(node('p','清水版自动关闭勾选轨道'));$('tracks').appendChild(heading);
    const audio=node('div',null,'surface audio-list');$('tracks').appendChild(audio);
    for (const track of seq.audio) {
        const row=node('div',null,'audio-row'),identity=node('div',null,'track-identity'),label = node('label',null,'audio-choice'), check = node('input'); check.type='checkbox'; check.checked=roles.bgm.includes(track.id);
        check.onchange = () => {
            roles.bgm=seq.audio.filter(t => t.id===track.id ? check.checked : roles.bgm.includes(t.id)).map(t=>t.id);
            if(roles.bgm.length) roles.noBgm=false; remember(seq); showTracks();
        };
        identity.appendChild(node('span','A'+(track.index+1),'track-id'));identity.appendChild(node('span',track.name+(track.muted?'（静音）':''),'track-name'));
        check.setAttribute('aria-label','A'+(track.index+1)+' 是 BGM');label.appendChild(node('span','BGM'));label.appendChild(check);
        row.appendChild(identity);row.appendChild(label);audio.appendChild(row);
    }
    const absent = node('label',null,'no-bgm'), check = node('input'); check.type='checkbox'; check.checked=!!roles.noBgm;
    check.onchange=()=>{roles.noBgm=check.checked;if(check.checked)roles.bgm=[];remember(seq);showTracks();};
    absent.appendChild(check); absent.appendChild(node('span',' 本序列没有 BGM')); $('tracks').appendChild(absent);
}
async function readText(includeCues = false) {
    if (!snapshot) throw new Error('先读取 PR 序列');
    if(!snapshot.projectPath)throw new Error('请先保存当前测试工程，再刷新识别字幕。');
    const file=await fs.getEntryWithUrl(fileUrl(snapshot.projectPath));
    saved = readProject(await file.read({format:storage.formats.binary}), { includeCues });
}
async function run(action) {
    if(busy)return;busy=true;
    const controls = Array.from(document.querySelectorAll('button, input, select'));
    const states = controls.map(el=>el.disabled); controls.forEach(el=>{el.disabled=true;});
    try { await action(); } catch(error) { status(error.message, true); }
    finally { busy=false; controls.forEach((el,i)=>{el.disabled=states[i];}); syncQueueButton(); }
}
async function refreshSequences() {
    snapshot=null;selected.clear();saved=[];roleMap={};submitted=false;showSummary();
    $('sequences').textContent='正在读取当前 PR 工程…';$('tracks').textContent='';$('track-sequence').textContent='';
    $('sequence-count').textContent='正在读取';$('source').textContent='正在读取当前工程';
    $('recognition').textContent='正在自动识别字幕…';
    snapshot=await host.read();
    copyIds=new Set(JSON.parse(localStorage.getItem(copyStorageKey()) || '[]'));
    activeId=visibleSequences()[0]?.id;
    captionReadError=null;
    try { await readText(); } catch(error) {captionReadError=error.message;}
    roleMap={}; for(const s of snapshot.sequences)roleMap[s.id]=loadRoles(s);
    const dataFolder=await fs.getDataFolder();
    const record=await dataFolder.createFile('last-read.json',{overwrite:true});
    await record.write(JSON.stringify({version:'0.1.16',readAt:new Date().toISOString(),projectPath:snapshot.projectPath,captionReadError:captionReadError || null,
        sequences:snapshot.sequences.map(s=>({id:s.id,name:s.name,captions:s.captions.length,audio:s.audio.length,video:s.video.length,
            captionLanguages:roleMap[s.id].captions}))},null,2));
    $('source').textContent=snapshot.projectPath.split(/[\\/]/).pop();$('source').title=snapshot.projectPath; showSequences();showTracks();
    status(captionReadError?'字幕读取失败：'+captionReadError:'已读取 '+snapshot.sequences.length+' 个序列。',!!captionReadError);
}
async function prepareDefaults() {
    const defaults=await loadDefaults(fs);presets=defaults.paths;presetFiles=defaults.files;
    $('encoding').textContent='1080×1920 · 24 fps · 约300 MB';
}
$('read').onclick=()=>run(async()=>{
    await refreshSequences();await prepareDefaults();
});
for(const key of ['source','tracks','output'])$('tab-'+key).onclick=()=>setPage(key);
for(const checkbox of document.querySelectorAll('.version-choice input'))checkbox.onchange=()=>{
    checkbox.checked ? selectedVersions.add(checkbox.value) : selectedVersions.delete(checkbox.value);
    showSummary();
};
$('next').onclick=()=>setPage(page==='source'?'tracks':'output');
$('toggle-status').onclick=()=>expandStatus(!$('status-area').classList.contains('expanded'));
$('track-sequence').onchange=()=>{activeId=$('track-sequence').value;showSequences();showTracks();};
$('toggle-copies').onclick=()=>{
    showCopies=!showCopies;
    if(!showCopies)for(const id of copyIds)selected.delete(id);
    showSequences();showTracks();
};
$('select-visible').onclick=()=>{
    if(!snapshot)return;
    const visible=visibleSequences(), all=visible.every(s=>selected.has(s.id));
    for(const seq of visible)all?selected.delete(seq.id):selected.add(seq.id);
    showSequences();
};
$('folder').onclick=()=>run(async()=>{const entry=await fs.getFolder();if(entry){folder=entry;$('folder-name').textContent=entry.nativePath;$('folder-name').title=entry.nativePath;$('folder-field').classList.remove('missing');status('已选择输出文件夹。');}});
$('srt-export').onclick=()=>run(async()=>{
    const id=activeId,trackId=$('srt-track').value;
    if(!trackId)throw new Error('请选择需要导出的字幕轨');
    const current=await host.read();
    if(current.projectId!==snapshot.projectId || current.projectPath!==snapshot.projectPath)throw new Error('当前工程已改变，请刷新序列');
    const seq=current.sequences.find(s=>s.id===id),liveTrack=seq?.captions.find(t=>String(t.id)===trackId);
    if(!liveTrack)throw new Error('字幕轨已变化，请刷新序列');
    status('正在读取已保存字幕…');
    await readText(true);
    const track=saved.find(s=>s.id===id)?.captions.find(t=>String(t.id)===trackId && t.index===liveTrack.index);
    if(!track || track.count!==liveTrack.count)throw new Error('字幕轨与已保存工程不一致，请先保存工程');
    const range=$('srt-range').value==='marks'?(await host.ranges(snapshot,[id]))[id]:null;
    const result=toSrt(track,range);
    const file=await fs.getFileForSaving(filename(seq.name)+'.srt',{types:['srt']});
    if(!file){status('已取消 SRT 保存。');return;}
    await file.write(result.text);
    status('已导出 C'+(track.index+1)+' · '+result.count+' 条字幕：'+file.nativePath);
});
async function prepareExport() {
    if(!snapshot || !selected.size)throw new Error('请选择至少一个序列');
    const chosen=versions.filter(v=>selectedVersions.has(v.id)),versionIds=chosen.map(v=>v.id);
    if(!chosen.length)throw new Error('请至少选择一个导出版本');
    $('folder-field').classList.toggle('missing',!folder);
    if(!folder)throw new Error('尚未入队，请先选择输出文件夹。');
    if(!presets.burn||!presets.none)await prepareDefaults();
    const modes=[...new Set(chosen.map(v=>v.languages.length?'burn':'none'))];
    for(const mode of modes)verifyPreset(await presetFiles[mode].read(),mode);
    await readText(true);
    const selections=[],lines=[];
    for(const id of selected){
        const inv=snapshot.sequences.find(s=>s.id===id),roles=roleMap[id];
        {
            const detected=host.roles(inv,saved.find(s=>s.id===id));
            roles.captions={...detected.captions,...roles.overrides};roles.evidence=detected.evidence;
        }
        if(versionIds.includes('water')&&!roles.bgm.length&&!roles.noBgm)throw new Error(inv.name+'：请指定 BGM 轨');
        let englishTrack;
        try { englishTrack=englishCaptions(inv,roles,saved.find(s=>s.id===id)); }
        catch(error){throw new Error('序列「'+inv.name+'」：'+error.message);}
        const jobs=plan(inv,roles,versionIds); selections.push({id,roles:{captions:{...roles.captions},bgm:[...roles.bgm]},versionIds,englishTrack});
        for(const job of jobs)lines.push(job.folder+'/'+job.basename+'：字幕 '+(job.captionMutes.map((m,i)=>m?'':'C'+(i+1)).filter(Boolean).join('+')||'无')+'；BGM '+(job.bgm?'保留':'关闭'));
    }
    return {selections,lines,chosen,modes};
}
$('preview').onclick=()=>run(async()=>{
    status('正在核对导出设置…');
    const {lines,selections}=await prepareExport();
    const ranges=await host.ranges(snapshot,selections.map(s=>s.id));
    const durations=selections.map(s=>{
        const e=ranges[s.id].encoding,name=snapshot.sequences.find(seq=>seq.id===s.id).name;
        let subtitles;
        try {subtitles=toSrt(s.englishTrack,ranges[s.id]);}catch(error){throw new Error('序列「'+name+'」：'+error.message);}
        return name+'：'+e.seconds.toFixed(2)+' 秒 · 目标 '+e.targetMbps+' Mbps\n英文字幕/'+filename(name)+'.srt：'+subtitles.count+' 条';
    });
    status('共 '+lines.length+' 项 · 按各序列入点至出点导出。\n'+durations.join('\n')+'\n'+lines.join('\n'));expandStatus(true);
});
$('queue').onclick=()=>run(async()=>{
    if(submitted){
        const previous=[...selected];
        await refreshSequences();
        selected=new Set(previous.filter(id=>visibleSequences().some(s=>s.id===id)));
        showSequences();showTracks();
        status('新批次已就绪，可调整集数和版本后再次入队。原 ME 任务不会被取消。');
        return;
    }
    status('正在核对导出设置…');
    const {selections,lines,chosen,modes}=await prepareExport();
    const ledger=[], subtitleRecords=[];
    status('正在创建所选版本的输出文件夹…');
    const batch=await folder.createFolder('FourCut_'+new Date().toISOString().replace(/[:.]/g,'-'));
    for(const version of chosen)await batch.createFolder(version.folder);
    const labels={preparing:'正在设置',prepared:'副本就绪',submitting:'正在提交',accepted:'PR 已接受入队请求',rejected:'入队被拒绝',uncertain:'提交结果待核对'};
    const progress=()=>{localStorage.setItem('fourcut:last-batch',JSON.stringify(ledger));status('已保存 '+subtitleRecords.length+' 份英文 SRT\n'+ledger.map(j=>j.name+'：'+labels[j.status]).join('\n'));};
    const writeSubtitles=async files=>{
        const directory=await batch.createFolder('英文字幕');
        for(const {text, ...record} of files){
            const file=await directory.createFile(record.basename,{overwrite:false});
            await file.write(text);subtitleRecords.push({...record,path:file.nativePath});
        }
    };
    status('正在连接 ME 并准备 '+lines.length+' 个视频任务…');
    try { const preparePresets=await createBatchPresets(fs,presetFiles,modes);
        await host.queue(snapshot,selections,preparePresets,batch.nativePath,ledger,progress,writeSubtitles);status('入队请求已处理，请在 ME 核对任务后启动队列。\n'+$('status').textContent); }
    catch(error){progress();status('已停止：'+error.message+'\n'+$('status').textContent,true);}
    finally{
        for(const job of ledger)if(job.sequenceId)copyIds.add(job.sequenceId);
        localStorage.setItem(copyStorageKey(),JSON.stringify([...copyIds]));
        submitted=ledger.some(j=>j.status==='accepted'||j.status==='uncertain');
        if(submitted)$('status').textContent+='\n补导请点击“新建批次”；先核对旧 ME 任务，避免重复。';
        const file=await batch.createFile('batch.json',{overwrite:false});await file.write(JSON.stringify({createdAt:new Date().toISOString(),jobs:ledger,subtitles:subtitleRecords},null,2));
    }
});
$('read').onclick();
