const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { zipSync } = require('fflate');
const root = path.resolve(__dirname, '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'plugin/manifest.json'), 'utf8')).version;
const name = `FourCut-${version}-Windows`;
const out = path.join(root, 'dist', name);
fs.mkdirSync(out, { recursive: true });
const guide = fs.readFileSync(path.join(root, 'docs/安装与使用说明.txt'), 'utf8');
const escape = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const blocks = guide.trim().split(/\n\n+/);
const html = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FourCut 安装与使用说明</title><style>body{max-width:850px;margin:40px auto;padding:0 24px;color:#243142;background:#f7f8fa;font:16px/1.8 "Microsoft YaHei",sans-serif}h1{font-size:26px}h2{font-size:20px;margin-top:32px;border-bottom:1px solid #d8dfe8;padding-bottom:8px}p{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#185bc4}@media print{body{background:white;margin:0;font-size:11pt}h2{break-after:avoid}}</style>' + blocks.map((block, i) => {
    if (i === 0) { const [title, ...rest] = block.split('\n'); return '<h1>' + escape(title) + '</h1><p>' + escape(rest.join('\n')) + '</p>'; }
    return /^[一二三四五六七]、/.test(block) ? '<h2>' + escape(block) + '</h2>' : '<p>' + escape(block).replace(/https:\/\/[^\s<]+/g, url => '<a href="' + url + '">' + url + '</a>') + '</p>';
}).join('\n') + '</html>';
const files = {
    [`FourCut-${version}.ccx`]: fs.readFileSync(path.join(root, 'dist', `FourCut-${version}.ccx`)),
    '安装与使用说明.txt': Buffer.from('\ufeff' + guide),
    '安装与使用说明.html': Buffer.from(html),
    'THIRD-PARTY-NOTICES.txt': fs.readFileSync(path.join(root, 'dist/plugin/THIRD-PARTY-NOTICES.txt'))
};
const hashes = Object.entries(files).map(([file, data]) => crypto.createHash('sha256').update(data).digest('hex') + '  ' + file).join('\n') + '\n';
files['SHA256SUMS.txt'] = Buffer.from(hashes);
for (const [file, data] of Object.entries(files)) fs.writeFileSync(path.join(out, file), data);
const entries = Object.fromEntries(Object.entries(files).map(([file, data]) => [name + '/' + file, data]));
const archive = path.join(root, 'dist', name + '.zip');
fs.writeFileSync(archive, zipSync(entries));
console.log(archive);
