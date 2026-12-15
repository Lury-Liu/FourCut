const test = require('node:test');
const assert = require('node:assert/strict');
const { plan } = require('../src/plan');

test('only review filenames format episode numbers with EP and at least two digits', () => {
    for (const [name, expected] of [['9', 'EP09'], ['09', 'EP09'], ['10', 'EP10'],
        ['100', 'EP100'], ['ep9', 'EP09'], ['EP10', 'EP10'], ['Trailer v2', 'Trailer v2']]) {
        const jobs = plan({ name, captions: [], audio: [], video: [] }, { captions: {}, bgm: [] });
        assert.deepEqual(jobs.map(job => job.basename), [expected, name, name, name]);
        assert.equal(jobs[0].copyName, name + '_审查版');
    }
});
