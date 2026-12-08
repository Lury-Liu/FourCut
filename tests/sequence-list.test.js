const test=require('node:test'),assert=require('node:assert/strict');
const {rows}=require('../src/sequence-list');
test('sequence rows retain every item with three cards per row',()=>{
    const items=['26','27','28','29','30','31','32'];
    assert.deepEqual(rows(items).map(r=>r.length),[3,3,1]);
    assert.deepEqual(rows(items).flat(),items);
    assert.deepEqual(rows([]),[]);
});
