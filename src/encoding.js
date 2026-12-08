const TICKS_PER_SECOND = 254016000000;
// Aim for 300 decimal MB including AAC audio. Short samples do not need extreme bitrates.
function encodingForRange(inTicks, outTicks) {
    const missing = [[inTicks, '入点'], [outTicks, '出点']]
        .filter(([ticks]) => ticks == null || String(ticks).trim() === '' || !Number.isFinite(Number(ticks)) || Number(ticks) < 0)
        .map(([, label]) => label);
    if (missing.length) throw new Error('缺少有效' + missing.join('和') + '，请在 PR 中补齐入点和出点后重试');
    const seconds = (Number(outTicks) - Number(inTicks)) / TICKS_PER_SECOND;
    if (seconds <= 0) throw new Error('出点必须晚于入点，请在 PR 中重新设置');
    const targetMbps = Math.round(Math.min(50, Math.max(1, 300 * 8 / seconds - 0.32)) * 100) / 100;
    return { width:1080, height:1920, fps:24, seconds, targetMB:300, targetMbps,
        maxMbps:Math.round(targetMbps * 1.25 * 100) / 100,
        estimatedMB:Math.round((targetMbps + 0.32) * seconds / 8) };
}
module.exports = { encodingForRange };
