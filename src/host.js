const { fromName } = require('./language');
const { plan, filename } = require('./plan');
const { toSrt } = require('./srt');
const { encodingForRange } = require('./encoding');
const key = seq => seq.guid.toString();

function adapter(ppro) {
    async function tracks(sequence, type) {
        const count = await sequence['get' + type + 'TrackCount'](), result = [];
        for (let index = 0; index < count; index++) {
            const track = await sequence['get' + type + 'Track'](index);
            const item = { index, id: track.id, name: track.name, muted: await track.isMuted() };
            if (type === 'Caption') item.count = (await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false)).length;
            result.push(item);
        }
        return result;
    }
    async function inventory(sequence) {
        return { id: key(sequence), name: sequence.name, captions: await tracks(sequence, 'Caption'),
            audio: await tracks(sequence, 'Audio'), video: await tracks(sequence, 'Video') };
    }
    async function read() {
        const project = await ppro.Project.getActiveProject();
        if (!project) throw new Error('请先打开测试工程');
        const sequences = await project.getSequences();
        const result = [];
        for (const seq of sequences) result.push(await inventory(seq));
        return { projectPath: project.path, projectId: project.guid.toString(), sequences: result };
    }
    function roles(inv, saved) {
        const captions = {}, evidence = {};
        for (const track of inv.captions) {
            const text = saved?.captions.find(c => c.id === track.id && c.index === track.index && c.count === track.count);
            captions[track.id] = text ? text.language : fromName(track.name);
            evidence[track.id] = text || { source: 'track-name', language: captions[track.id], samples: [] };
        }
        return { captions, evidence, bgm: inv.audio.filter(t => /\bbgm\b|背景音乐|配乐/i.test(t.name)).map(t => t.id) };
    }
    function signature(inv) {
        return JSON.stringify([inv.captions, inv.audio, inv.video].map(ts => ts.map(t => [t.id, t.index, t.muted, t.count])));
    }
    function transaction(project, action, title) {
        let ok;
        project.lockedAccess(() => { ok = project.executeTransaction(c => c.addAction(action), title); });
        if (!ok) throw new Error(title + '失败');
    }
    async function exportRange(sequence) {
        const inPoint = await sequence.getInPoint(), outPoint = await sequence.getOutPoint();
        try { return { inPoint, outPoint, encoding: encodingForRange(inPoint?.ticks, outPoint?.ticks) }; }
        catch (error) { throw new Error('序列「' + sequence.name + '」：' + error.message); }
    }
    async function ranges(snapshot, ids) {
        const project = await ppro.Project.getActiveProject();
        if (!project || project.guid.toString() !== snapshot.projectId) throw new Error('当前工程已改变，请重新读取');
        const sources = await project.getSequences(), result = {};
        for (const id of ids) {
            const source = sources.find(s => key(s) === id);
            if (!source) throw new Error('序列已移除，请重新读取');
            result[id] = await exportRange(source);
        }
        return result;
    }
    async function apply(sequence, job) {
        for (const [type, values] of [['Caption',job.captionMutes],['Audio',job.audioMutes],['Video',job.videoMutes]]) {
            for (let i = 0; i < values.length; i++) {
                const track = await sequence['get' + type + 'Track'](i);
                if (await track.isMuted() !== values[i]) {
                    if (!await track.setMute(values[i])) throw new Error(job.name + '：轨道设置失败');
                    if (await track.isMuted() !== values[i]) throw new Error(job.name + '：轨道状态未生效');
                }
            }
        }
    }
    async function disableBgmClips(project, sequence, job) {
        if (job.bgm) return [];
        const disabled = [];
        for (let index = 0; index < job.bgmTracks.length; index++) {
            if (!job.bgmTracks[index]) continue;
            const track = await sequence.getAudioTrack(index);
            const clips = await track.getTrackItems(ppro.Constants.TrackItemType.CLIP, false);
            for (const clip of clips) {
                if (!await clip.isDisabled()) transaction(project, await clip.createSetDisabledAction(true), '关闭副本中的 BGM 片段');
                if (!await clip.isDisabled()) throw new Error('清水版：BGM 片段未关闭');
            }
            disabled.push({ index, clips: clips.length });
        }
        return disabled;
    }
    // caller owns the batch ledger; failed/uncertain submissions are never automatically retried.
    async function queue(snapshot, selections, preparePresets, folder, ledger, progress = () => {}, writeSubtitles = async () => {}) {
        const project = await ppro.Project.getActiveProject();
        if (!project || project.guid.toString() !== snapshot.projectId) throw new Error('当前工程已改变，请重新读取');
        const manager = await ppro.EncoderManager.getManager();
        if (!manager.isAMEInstalled) throw new Error('PR 尚未识别到 Media Encoder，请先修复连接');
        const sources = await project.getSequences(), prepared = [], outputs = new Set(), subtitles = [], subtitleNames = new Set();
        // Validate every source and preset before any host mutation.
        for (const selection of selections) {
            const original = snapshot.sequences.find(s => s.id === selection.id);
            const source = sources.find(s => key(s) === selection.id);
            if (!source || signature(await inventory(source)) !== signature(original)) throw new Error('序列轨道已改变，请重新读取');
            const { inPoint, outPoint, encoding } = await exportRange(source);
            if(selection.englishTrack){
                const basename=filename(original.name)+'.srt';
                if(subtitleNames.has(basename.toLowerCase()))throw new Error('英文字幕文件重名：'+basename+'，请先区分序列名称');
                subtitleNames.add(basename.toLowerCase());
                let result;
                try { result=toSrt(selection.englishTrack,{inPoint,outPoint}); }
                catch(error){ throw new Error('序列「'+original.name+'」：'+error.message); }
                subtitles.push({sourceId:selection.id,basename,...result,trackIds:selection.englishTrack.trackIds,
                    range:{inTicks:inPoint.ticks,outTicks:outPoint.ticks}});
            }
            const presets=await preparePresets(encoding);
            for (const job of plan(original, selection.roles, selection.versionIds)) {
                const preset = presets[job.preset];
                if (!preset) throw new Error('请选择烧录字幕和无字幕两份编码预设');
                const ext = (await ppro.EncoderManager.getExportFileExtension(source, preset)).replace(/^\./, '');
                if (!/^[A-Za-z0-9]+$/.test(ext)) throw new Error('无法确定预设输出格式');
                const output = folder + '/' + job.folder + '/' + job.basename + '.' + ext;
                if (outputs.has(output.toLowerCase())) throw new Error('所选序列同名：' + job.basename + '，请先区分序列名称');
                outputs.add(output.toLowerCase());
                prepared.push({ source, job, preset, inPoint, outPoint, output, encoding });
            }
        }
        await writeSubtitles(subtitles);
        for (const entry of prepared) {
            const before = new Set((await project.getSequences()).map(key));
            transaction(project, await entry.source.createCloneAction(), '创建四版副本');
            const added = (await project.getSequences()).filter(s => !before.has(key(s)));
            if (added.length !== 1) throw new Error('无法定位新建的序列副本');
            entry.copy = added[0];
            const record = { name: entry.job.copyName, sequenceId: key(entry.copy), output: entry.output,
                encoding:entry.encoding, preset:entry.preset,
                intended: { captionMutes:entry.job.captionMutes, audioMutes:entry.job.audioMutes, bgmTracks:entry.job.bgmTracks },
                range:{inTicks:entry.inPoint.ticks,outTicks:entry.outPoint.ticks}, status: 'preparing' };
            ledger.push(record); entry.record = record; progress(ledger);
            const item = ppro.ClipProjectItem.cast(await entry.copy.getProjectItem());
            transaction(project, await item.createSetNameAction(entry.job.copyName), '命名四版副本');
            transaction(project, await entry.copy.createSetInPointAction(entry.inPoint), '沿用源序列入点');
            transaction(project, await entry.copy.createSetOutPointAction(entry.outPoint), '沿用源序列出点');
            await apply(entry.copy, entry.job);
            record.disabledBgm = await disableBgmClips(project, entry.copy, entry.job);
            record.status = 'prepared'; progress(ledger);
        }
        for (const entry of prepared) {
            await apply(entry.copy, entry.job);
            entry.record.actual = await inventory(entry.copy);
            entry.record.status = 'submitting'; progress(ledger);
            try {
                const accepted = await manager.exportSequence(entry.copy, ppro.Constants.ExportType.QUEUE_TO_AME, entry.output, entry.preset, false);
                entry.record.status = accepted ? 'accepted' : 'rejected';
                progress(ledger);
                if (!accepted) throw new Error(entry.job.name + '：PR 拒绝入队');
            } catch (error) {
                if (entry.record.status === 'submitting') entry.record.status = 'uncertain';
                progress(ledger); throw error;
            }
        }
        return ledger;
    }
    return { read, roles, ranges, queue };
}
module.exports = { adapter };
