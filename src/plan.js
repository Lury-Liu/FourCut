const versions = [
    { id: 'review', name: '审查版', folder: '审片', languages: ['en'], bgm: true },
    { id: 'clean', name: '纯净版', folder: '有背景音乐无字幕版', languages: [], bgm: true },
    { id: 'water', name: '清水版', folder: '无背景音乐无字幕版', languages: [], bgm: false },
    { id: 'domestic', name: '国内版', folder: '国内', languages: ['zh', 'en', 'mixed'], bgm: true }
];
function filename(name) { return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '') || '序列'; }
function reviewBasename(name) {
    const match = /^(?:EP\s*)?(\d+)$/i.exec(name.trim());
    return match ? 'EP' + match[1].padStart(2, '0') : filename(name);
}
function plan(inventory, roles, versionIds = versions.map(v => v.id)) {
    const chosen = versions.filter(v => versionIds.includes(v.id));
    if (!chosen.length) throw new Error('请至少选择一个导出版本');
    const unresolved = inventory.captions.filter(t => !roles.captions[t.id] || roles.captions[t.id] === 'unknown');
    if (chosen.some(v => v.languages.length) && unresolved.length) throw new Error('请确认字幕用途：' + unresolved.map(t => 'C' + (t.index + 1)).join('、'));
    if (chosen.some(v => v.id === 'review') && inventory.captions.some(t => roles.captions[t.id] === 'mixed'))
        throw new Error('同一轨包含中英文，无法只保留英文；请拆成两轨，或手动指定该轨用途。');
    if (roles.bgm.some(id => !inventory.audio.some(t => t.id === id))) throw new Error('BGM 轨已变化，请重新读取');
    return chosen.map(v => ({ ...v,
        captionMutes: inventory.captions.map(t => !v.languages.includes(roles.captions[t.id])),
        audioMutes: inventory.audio.map(t => roles.bgm.includes(t.id) ? !v.bgm : t.muted),
        bgmTracks: inventory.audio.map(t => roles.bgm.includes(t.id)),
        videoMutes: inventory.video.map(t => t.muted),
        basename: v.id === 'review' ? reviewBasename(inventory.name) : filename(inventory.name),
        copyName: filename(inventory.name) + '_' + v.name,
        preset: v.languages.length ? 'burn' : 'none'
    }));
}
module.exports = { versions, plan, filename };
