const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {zipSync,strToU8}=require('fflate');
async function build(){
    const root=path.resolve(__dirname,'..'),out=path.join(root,'dist','plugin');fs.mkdirSync(out,{recursive:true});
    await require('esbuild').build({entryPoints:[path.join(root,'src/main.js')],bundle:true,platform:'browser',target:'es2020',format:'iife',external:['premierepro','uxp'],outfile:path.join(out,'main.js')});
    for(const name of ['manifest.json','index.html','style.css'])fs.copyFileSync(path.join(root,'plugin',name),path.join(out,name));
    const template=fs.readFileSync(process.env.FOURCUT_PRESET_SOURCE || path.join(root,'local-assets','base.epr'),'utf8');
    for(const mode of ['burn','none'])fs.writeFileSync(path.join(out,'default-'+mode+'.epr'),require('../src/preset').derivePreset(template,mode));
    const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'),'utf8'));
    const deps=Object.entries(lock.packages).filter(([p,m])=>p.startsWith('node_modules/')&&!m.dev).map(([p])=>p);
    let notices='FourCut third-party notices\n\n';
    for(const dep of deps){const dir=path.join(root,dep);for(const file of fs.readdirSync(dir).filter(n=>/^licen[sc]e/i.test(n)))notices+='\n'+dep+'\n'+fs.readFileSync(path.join(dir,file),'utf8');}
    fs.writeFileSync(path.join(out,'THIRD-PARTY-NOTICES.txt'),notices);
    const files={},hashes={};for(const file of fs.readdirSync(out)){const data=fs.readFileSync(path.join(out,file));files[file]=data;hashes[file]=crypto.createHash('sha256').update(data).digest('hex');}
    const version=JSON.parse(fs.readFileSync(path.join(out,'manifest.json'),'utf8')).version;
    const ccx=zipSync(files),name='FourCut-'+version+'.ccx';fs.writeFileSync(path.join(root,'dist',name),ccx);
    hashes[name]=crypto.createHash('sha256').update(ccx).digest('hex');fs.writeFileSync(path.join(root,'dist','SHA256.json'),JSON.stringify(hashes,null,2));console.log(name,hashes[name]);
}
build().catch(e=>{console.error(e);process.exitCode=1;});
