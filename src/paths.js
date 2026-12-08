function normalize(path) {
    return path.replace(/^\\\\\?\\UNC\\/i, '//').replace(/^\\\\\?\\/, '').replace(/\\/g, '/').toLowerCase();
}
function fileUrl(path) {
    const clean=path.replace(/^\\\\\?\\UNC\\/i,'//').replace(/^\\\\\?\\/,'').replace(/\\/g,'/');
    return 'file:'+ (clean.startsWith('//') ? '' : '/') + clean;
}
module.exports = { normalize, fileUrl };
