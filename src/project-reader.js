const { gunzipSync, strFromU8 } = require('fflate');
const { XMLParser } = require('fast-xml-parser');
const { classify } = require('./language');
const list = value => value == null ? [] : Array.isArray(value) ? value : [value];

function base64(s) {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const result = []; let bits = 0, value = 0;
    for (const c of s.replace(/\s/g, '').replace(/=+$/, '')) {
        const n = chars.indexOf(c);
        if (n < 0) throw new Error('Invalid caption base64');
        value = (value << 6) | n; bits += 6;
        if (bits >= 8) { bits -= 8; result.push((value >> bits) & 255); }
    }
    return new Uint8Array(result);
}

// Premiere's saved FormattedTextData: wrapper -> style -> text-run vector.
// Read only; this is an observed file layout, not an Adobe public API.
function captionText(encoded) {
    const bytes = base64(encoded), d = new DataView(bytes.buffer);
    const u32 = p => d.getUint32(p, true);
    if (u32(8) !== 0x11223344) throw new Error('Unsupported caption text layout');
    function field(table, index) {
        const vt = table - d.getInt32(table, true), slot = 4 + index * 2;
        if (slot >= d.getUint16(vt, true)) return 0;
        const offset = d.getUint16(vt + slot, true);
        return offset ? table + offset : 0;
    }
    const indirect = p => p ? p + u32(p) : 0;
    const root = indirect(12), style = indirect(field(root, 0));
    const vector = indirect(field(style, 0));
    if (!vector) return '';
    const count = u32(vector), texts = [];
    if (count > bytes.length / 4) throw new Error('Invalid text-run vector');
    for (let i = 0; i < count; i++) {
        const run = indirect(vector + 4 + i * 4);
        const text = indirect(field(run, 0));
        if (!text) continue;
        const length = u32(text);
        if (text + 4 + length > bytes.length) throw new Error('Invalid caption text length');
        texts.push(strFromU8(bytes.subarray(text + 4, text + 4 + length)));
    }
    return texts.join('');
}

function readProject(input, { includeCues = false } = {}) {
    const bytes = new Uint8Array(input);
    const xml = strFromU8(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes);
    const data = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', parseTagValue: false }).parse(xml).PremiereData;
    if (!data) throw new Error('不是可读取的 Premiere 工程');
    const objects = new Map(), blobs = new Map();
    function collectBlobs(value) {
        if (!value || typeof value !== 'object') return;
        if (value['@BinaryHash'] && value['#text']) blobs.set(value['@BinaryHash'], value['#text']);
        Object.values(value).forEach(collectBlobs);
    }
    collectBlobs(data);
    for (const [type, values] of Object.entries(data)) {
        for (const value of list(values)) {
            if (value && typeof value === 'object') {
                const id = value['@ObjectID'] || value['@ObjectUID'];
                if (id) objects.set(id, { type, ...value });
            }
        }
    }
    const resolve = ref => objects.get(ref?.['@ObjectRef'] || ref?.['@ObjectURef']);
    return list(data.Sequence).filter(s => s['@ObjectUID']).map(sequence => {
        const tracks = [];
        for (const entry of list(sequence.TrackGroups?.TrackGroup)) {
            const group = resolve(entry.Second);
            if (group?.type !== 'DataTrackGroup') continue;
            for (const ref of list(group.TrackGroup?.Tracks?.Track)) {
                const obj = resolve(ref);
                if (obj?.type !== 'CaptionDataClipTrack') continue;
                const clip = obj.DataClipTrack.ClipTrack, track = clip.Track;
                const texts = [], cues = []; let unreadable = 0;
                const items = list(clip.ClipItems?.TrackItems?.TrackItem);
                for (const itemRef of items) {
                    const item = resolve(itemRef);
                    try {
                        const blocks = list(item?.BlockVector?.BlockVectorItem);
                        if (!blocks.length) throw new Error('Missing caption block');
                        const text = blocks.map(b => {
                            const field = resolve(b).FormattedTextData;
                            return captionText(blobs.get(field['@BinaryHash']));
                        }).join('\n');
                        texts.push(text);
                        if (includeCues) {
                            const time = item.DataClipTrackItem?.ClipTrackItem?.TrackItem;
                            cues.push({ text, startTicks: time?.Start, endTicks: time?.End });
                        }
                    } catch (_) { unreadable++; }
                }
                const result = classify(texts);
                if (unreadable) result.language = 'unknown';
                tracks.push({ index: Number(track.Index), id: Number(track.ID), count: items.length,
                    ...result, unreadable, source: 'saved-project-text', ...(includeCues ? { cues } : {}) });
            }
        }
        return { id: sequence['@ObjectUID'], name: sequence.Name, captions: tracks.sort((a,b) => a.index-b.index) };
    });
}
module.exports = { readProject, captionText };
