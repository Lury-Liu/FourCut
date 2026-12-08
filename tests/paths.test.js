const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalize, fileUrl } = require('../src/paths');
test('PR long paths match file picker paths, including UNC shares', () => {
    assert.equal(normalize('\\\\?\\C:\\Test\\04.prproj'), normalize('c:/test/04.prproj'));
    assert.equal(normalize('\\\\?\\UNC\\server\\share\\04.prproj'), normalize('\\\\server\\share\\04.prproj'));
    assert.notEqual(normalize('C:\\one.prproj'), normalize('C:\\two.prproj'));
    assert.equal(fileUrl('\\\\?\\C:\\测试 副本\\04.prproj'),'file:/C:/测试 副本/04.prproj');
    assert.equal(fileUrl('\\\\?\\UNC\\server\\share\\04.prproj'),'file://server/share/04.prproj');
});
