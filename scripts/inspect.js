const fs = require('node:fs'), crypto = require('node:crypto');
const { readProject } = require('../src/project-reader');
const file = process.argv[2];
if (!file) throw new Error('Usage: node scripts/inspect.js path.prproj');
const bytes = fs.readFileSync(file);
const sequences = readProject(bytes);
console.log(JSON.stringify({ sha256: crypto.createHash('sha256').update(bytes).digest('hex'), sequences }, null, 2));
