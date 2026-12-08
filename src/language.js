// Script-based suggestions for Chinese/English projects, not a general language detector.
function classify(texts) {
    let zh = 0, en = 0, unknown = 0;
    for (const text of texts) {
        const han = (text.match(/[\u3400-\u9fff]/g) || []).length;
        const latin = (text.match(/[A-Za-z]/g) || []).length;
        if (han >= 2 && latin >= 12 && (text.match(/[A-Za-z]+/g) || []).length >= 4) { zh++; en++; }
        else if (han >= 2) zh++;
        else if (latin >= 8 && /\s/.test(text.trim())) en++;
        else unknown++;
    }
    const n = zh + en;
    let language = 'unknown';
    if (n > 0) language = zh / n >= 0.85 ? 'zh' : en / n >= 0.85 ? 'en' : 'mixed';
    else if(!/[\u3400-\u9fff]/.test(texts.join('')) && (texts.join('').match(/[A-Za-z]/g)||[]).length>=8) language='en';
    return { language, zh, en, unknown, samples: texts.filter(Boolean).slice(0, 3) };
}
function fromName(name) {
    const zh = /中文|汉语|简体|繁体|chinese|\bzh\b/i.test(name);
    const en = /英文|英语|english|\ben\b/i.test(name);
    return zh && en ? 'mixed' : zh ? 'zh' : en ? 'en' : 'unknown';
}
module.exports = { classify, fromName };
