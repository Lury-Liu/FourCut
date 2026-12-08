// Render the real panel code with a simulated host; this never connects to Premiere or ME.
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('@playwright/test');
const root = path.resolve(__dirname, '..'), out = path.join(root, 'validation', 'ui');
async function main() {
    fs.mkdirSync(out, { recursive: true });
    const bundle = await require('esbuild').build({
        entryPoints: [path.join(root, 'src/main.js')], bundle: true, write: false,
        platform: 'browser', format: 'iife', external: ['premierepro', 'uxp'],
        plugins: [{ name: 'simulated-host', setup(build) {
            build.onLoad({filter: /[\\/]src[\\/]host\.js$/}, () => ({contents: 'exports.adapter = () => window.fixture.host;'}));
            build.onLoad({filter: /[\\/]src[\\/]project-reader\.js$/}, () => ({contents: 'exports.readProject = () => window.fixture.saved;'}));
        }}]
    });
    const files = { '/': fs.readFileSync(path.join(root,'plugin/index.html')), '/style.css': fs.readFileSync(path.join(root,'plugin/style.css')), '/main.js': bundle.outputFiles[0].contents };
    const server = http.createServer((req,res) => {
        res.setHeader('Content-Type', req.url.endsWith('.css') ? 'text/css' : req.url.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8');
        res.end(files[req.url] || '');
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    let browser;
    try {
        browser = await chromium.launch({channel: 'msedge', headless: true});
        const page = await browser.newPage();
        const errors = []; page.on('pageerror', e => errors.push(e.message));
        await page.addInitScript(() => {
            const names = ['04','05','26','27','28','29','30','31','32'];
            const sequences = names.map(name => ({ id:name, name, captions:[0,1].map(index=>({id:'c'+index,index,name:'字幕',count:32})), audio:['人物原声','背景音乐','音效','环境声'].map((name,index)=>({id:'a'+index,index,name,muted:false})), video:[{id:'v0',index:0,name:'画面',muted:false}] }));
            const saved = sequences.map(s=>({id:s.id,name:s.name,openWhenSaved:!['04','05'].includes(s.id),captions:s.captions.map(c=>({...c,language:c.index?'zh':'en',unreadable:0,cues:Array.from({length:32},(_,i)=>({startTicks:String(i*254016000000),endTicks:String((i+1)*254016000000),text:c.index?'测试字幕':'English caption '+i})),source:'saved-project-text',samples:[c.index?'我们明天在这里见。':'We will meet here tomorrow.']}))}));
            const writeFile = {write:async()=>{}};
            const projectFile = {name:'示例工程.prproj',nativePath:'C:\\Preview\\示例工程.prproj',read:async()=>new ArrayBuffer(0)};
            const folders=[];let queued;
            const directory=nativePath=>({nativePath,createFolder:async name=>{folders.push(name);return directory(nativePath+'/'+name);},createFile:async name=>({nativePath:nativePath+'/'+name,write:async text=>{fixture.written=fixture.written||[];fixture.written.push({name,path:nativePath+'/'+name,text});}})});
            window.fixture = { saved, folders, presetModes:{burn:2,none:0}, queueCalls:0, projectReads:0, pickerCalls:0, host: {
                read:async()=>({projectId:'preview',projectPath:'\\\\?\\C:\\Preview\\示例工程.prproj',sequences}),
                roles:(s,text)=>({captions:Object.fromEntries(s.captions.map(c=>[c.id,text?text.captions[c.index].language:'unknown'])),evidence:Object.fromEntries(s.captions.map(c=>[c.id,text?text.captions[c.index]:{source:'track-name',language:'unknown',samples:[]}])),bgm:['a1']}),
                ranges:async(snapshot,ids)=>{if(fixture.rangeError)throw new Error(fixture.rangeError);return Object.fromEntries(ids.map(id=>[id,{inPoint:{ticks:'0'},outPoint:{ticks:'22861440000000'},encoding:{seconds:90,targetMbps:26.35}}]));},
                queue:async(snapshot,selections,presets,batchPath,ledger,progress,writeSubtitles)=>{if(fixture.rangeError)throw new Error(fixture.rangeError);await writeSubtitles(selections.map(s=>({sourceId:s.id,basename:s.id+'.srt',count:s.englishTrack.count,text:s.englishTrack.cues.map(c=>c.text).join('\n'),range:{inTicks:'0',outTicks:'22861440000000'}})));window.fixture.queueCalls++;window.fixture.queued={count:selections.length,batchPath,versionIds:selections.map(s=>s.versionIds)};ledger.push({name:'示例任务',sequenceId:'generated'+fixture.queueCalls,status:'accepted'});}
            }};
            window.require = name => name === 'premierepro' ? {} : { storage: { formats:{binary:'binary'}, localFileSystem:{
                getDataFolder:async()=>({createFile:async()=>writeFile,createFolder:async()=>({createFile:async()=>writeFile})}),
                getFileForSaving:async(name)=>{fixture.saveCalls=(fixture.saveCalls||0)+1;if(fixture.cancelSave)return null;return{nativePath:'C:/Exports/'+name,write:async text=>{fixture.srtText=text;fixture.srtName=name;}};},
                getFileForOpening:async()=>{fixture.pickerCalls++;throw new Error('Unexpected manual picker');},
                getEntryWithUrl:async url=>{fixture.projectReads++;if(url!=='file:/C:/Preview/示例工程.prproj')throw new Error('Wrong project URL');if(fixture.projectUnavailable)throw new Error('Cannot read project');return projectFile;},
                getPluginFolder:async()=>({getEntry:async name=>{const mode=name==='default-burn.epr'?'burn':'none';return {nativePath:'C:\\Plugin\\'+name,read:async()=>'<PremiereData><DoVideo>true</DoVideo><DoAudio>true</DoAudio><DoCaptions>true</DoCaptions><CaptionParamContainer ObjectRef="100"/><ExporterParam><ParamIdentifier>ADBECaptionExportOption</ParamIdentifier><ParamValue>'+fixture.presetModes[mode]+'</ParamValue></ExporterParam></PremiereData>'};}}),
                getFolder:async()=>directory('C:\\Exports\\FourCut')
            }}};
        });
        const results = [];
        for (const size of [{width:440,height:480},{width:440,height:760},{width:620,height:760},{width:900,height:820}]) {
            await page.setViewportSize(size);
            await page.goto('http://127.0.0.1:'+server.address().port);
            await page.evaluate(()=>localStorage.clear());
            await page.waitForFunction(()=>document.querySelectorAll('.sequence').length===9);
            await page.waitForFunction(()=>document.querySelector('.badge').textContent==='英文');
            assert.equal(await page.evaluate(()=>fixture.projectReads),1);
            assert.equal(await page.evaluate(()=>fixture.pickerCalls),0);
            assert.equal(await page.locator('#encoding').textContent(),'1080×1920 · 24 fps · 约300 MB');
            assert.deepEqual(await page.locator('.sequence-row').evaluateAll(rows=>rows.map(r=>r.children.length)), [3,3,3]);
            await page.click('#select-visible'); assert.equal(await page.locator('#job-total').textContent(),'36 个视频任务');
            // New host inventory replaces the list on every refresh, regardless of saved open tabs.
            await page.evaluate(()=>{const read=fixture.host.read;fixture.host.read=async()=>{const result=await read();return {...result,sequences:result.sequences.slice(2)};};});
            await page.click('#read'); await page.waitForFunction(()=>document.querySelectorAll('.sequence').length===7);
            assert.deepEqual(await page.locator('.sequence-row').evaluateAll(rows=>rows.map(r=>r.children.length)),[3,3,1]);
            assert.equal(await page.locator('#selected-total').textContent(),'0 集');await page.click('#select-visible');
            const prefix=size.width+'x'+size.height;
            for (const tab of ['source','tracks','output']) {
                await page.click('#tab-'+tab);
                const geometry = await page.evaluate(()=>{
                    const footer=document.querySelector('.action-bar').getBoundingClientRect();
                    const visible=[...document.querySelectorAll('button,select,.surface,.sequence-card')].filter(el=>el.getClientRects().length);
                    const workspace=document.querySelector('.workspace');
                    const controls=[...document.querySelectorAll('.workspace button:not(.sequence-title),.workspace select,.footer-actions button')].filter(el=>el.getClientRects().length);
                    return {footerBottom:footer.bottom,footerTop:footer.top,scroll:workspace.scrollHeight-workspace.clientHeight,
                        controlHeights:controls.map(el=>el.getBoundingClientRect().height),
                        overflow:visible.some(el=>{const r=el.getBoundingClientRect();return r.right>innerWidth+1||r.left<0;})};
                });
                assert.ok(geometry.footerBottom<=size.height+1 && geometry.footerTop>0, prefix+' footer');
                assert.equal(geometry.overflow,false,prefix+' '+tab+' horizontal overflow');
                assert.ok(geometry.scroll<=1,prefix+' '+tab+' requires scrolling: '+geometry.scroll);
                assert.ok(geometry.controlHeights.every(height=>height===30),prefix+' '+tab+' inconsistent control height');
                await page.screenshot({path:path.join(out,prefix+'-'+tab+'.png')});
            }
            await page.click('#tab-tracks');
            assert.equal(await page.locator('#srt-track').inputValue(),'c0');
            await page.click('#srt-export');
            assert.match(await page.locator('#status').textContent(),/已导出 C1 · 32 条/);
            assert.match(await page.evaluate(()=>fixture.srtText),/English caption/);
            assert.equal(await page.evaluate(()=>fixture.srtName),'26.srt');
            assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
            await page.selectOption('#srt-track','c1');await page.selectOption('#srt-range','all');
            await page.click('#srt-export');assert.match(await page.evaluate(()=>fixture.srtText),/测试字幕/);
            await page.evaluate(()=>{fixture.cancelSave=true;});await page.click('#srt-export');
            assert.match(await page.locator('#status').textContent(),/已取消/);
            await page.evaluate(()=>{fixture.cancelSave=false;fixture.rangeError='缺少有效入点';});
            await page.selectOption('#srt-range','marks');
            const saveCalls=await page.evaluate(()=>fixture.saveCalls);await page.click('#srt-export');
            assert.match(await page.locator('#status').textContent(),/缺少有效入点/);
            assert.equal(await page.evaluate(()=>fixture.saveCalls),saveCalls);
            await page.evaluate(()=>{fixture.rangeError=null;});
            assert.deepEqual(await page.locator('.badge').allTextContents(),['英文','中文']);
            await page.locator('.track-actions button').first().click();
            await page.locator('.correction select').first().selectOption('zh');
            assert.equal(await page.locator('.badge').first().textContent(),'中文');
            await page.selectOption('#track-sequence','27'); await page.selectOption('#track-sequence','26');
            assert.equal(await page.locator('.badge').first().textContent(),'中文');
            // Explicit language corrections survive refresh; Auto removes the override.
            await page.click('#tab-source');await page.click('#read');await page.click('#select-visible');
            await page.click('#tab-tracks');
            assert.equal(await page.locator('.badge').first().textContent(),'中文');
            assert.equal(await page.locator('.track-detail').first().textContent(),'手动指定');
            await page.locator('.track-actions button').first().click();
            await page.locator('.correction select').first().selectOption('auto');
            assert.equal(await page.locator('.badge').first().textContent(),'英文');
            assert.match(await page.locator('.track-detail').first().textContent(),/正文识别/);
            await page.click('#tab-source');await page.click('#read');await page.click('#select-visible');
            await page.click('#tab-tracks');
            assert.equal(await page.locator('.badge').first().textContent(),'英文');
            await page.getByRole('checkbox',{name:'A2 是 BGM',exact:true}).uncheck();
            await page.getByRole('checkbox',{name:'A2 是 BGM',exact:true}).check();
            await page.click('#tab-output');
            // Defaults and captions are automatic; only the output folder is required.
            await page.click('#queue');
            assert.match(await page.locator('#status').textContent(),/尚未入队.*输出文件夹/);
            assert.equal(await page.locator('.file-field.missing').count(),1);
            assert.deepEqual(await page.evaluate(()=>fixture.folders),[]);
            assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
            await page.click('#folder');
            if(size.width!==440 || size.height!==480) {
                await page.click('#preview');
                assert.match(await page.locator('#status').textContent(),/共 28 项/);
                // Preview must not cache validation: a modified preset is checked again on enqueue.
                await page.evaluate(()=>{fixture.presetModes.burn=0;});
                await page.click('#queue');
                assert.match(await page.locator('#status').textContent(),/未设为烧录字幕/);
                assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
                await page.evaluate(()=>{fixture.presetModes.burn=2;});
            }
            assert.equal(await page.locator('#queue').isEnabled(),true);
            const chosen=size.width===440?(size.height===480?['domestic']:['review','domestic']):size.width===620?['clean']:['review','clean','water','domestic'];
            for(const id of ['review','clean','water','domestic'])await page.locator('.version-choice input[value="'+id+'"]').uncheck();
            assert.equal(await page.locator('#job-total').textContent(),'0 个视频任务');
            await page.click('#queue');
            assert.match(await page.locator('#status').textContent(),/至少选择一个导出版本/);
            assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
            assert.deepEqual(await page.evaluate(()=>fixture.folders),[]);
            for(const id of chosen)await page.locator('.version-choice input[value="'+id+'"]').check();
            assert.equal(await page.locator('#job-total').textContent(),7*chosen.length+' 个视频任务');
            await page.click('#preview');
            assert.match(await page.locator('#status').textContent(),new RegExp('共 '+7*chosen.length+' 项'));
            assert.match(await page.locator('#status').textContent(),/90.00 秒 · 目标 26.35 Mbps/);
            await page.evaluate(()=>{fixture.rangeError='序列「30」：缺少有效入点，请在 PR 中补齐入点和出点后重试';});
            await page.click('#preview');
            assert.match(await page.locator('#status').textContent(),/缺少有效入点/);
            await page.click('#queue');
            assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
            assert.equal(await page.locator('#queue').isEnabled(),true);
            assert.equal(await page.locator('#queue').textContent(),'加入 ME 队列');
            await page.evaluate(()=>{fixture.rangeError=null;fixture.folders.length=0;});
            if(chosen.length===1&&chosen[0]==='clean'){
                await page.evaluate(()=>{fixture.projectUnavailable=true;});await page.click('#queue');
                assert.equal(await page.evaluate(()=>fixture.queueCalls),0);
                await page.evaluate(()=>{fixture.projectUnavailable=false;});
            }
            await page.click('#queue');
            await page.waitForFunction(()=>!!fixture.queued);
            assert.deepEqual(await page.evaluate(()=>fixture.folders.slice(1)),[...chosen.map(id=>({review:'审片',clean:'有背景音乐无字幕版',water:'无背景音乐无字幕版',domestic:'国内'})[id]),'英文字幕']);
            assert.deepEqual(await page.evaluate(()=>fixture.queued.versionIds),Array(7).fill(chosen));
            assert.equal(await page.evaluate(()=>fixture.queued.count),7);
            const srts=await page.evaluate(()=>fixture.written.filter(f=>f.name.endsWith('.srt')));
            assert.equal(srts.length,7);assert.ok(srts.every(f=>f.path.includes('/英文字幕/')&&f.text.includes('English caption')&&!f.text.includes('测试字幕')));
            assert.equal(JSON.parse(await page.evaluate(()=>fixture.written.filter(f=>f.name==='batch.json').at(-1).text)).subtitles.length,7);
            assert.equal(await page.evaluate(()=>fixture.queueCalls),1);
            assert.equal(await page.evaluate(()=>fixture.pickerCalls),0);
            assert.ok(await page.evaluate(()=>fixture.projectReads)>=3);
            assert.equal(await page.locator('#queue').isEnabled(),true);
            assert.equal(await page.locator('#queue').textContent(),'新建批次');
            await page.click('#queue');
            assert.equal(await page.evaluate(()=>fixture.queueCalls),1);
            assert.equal(await page.locator('#queue').textContent(),'加入 ME 队列');
            assert.equal(await page.locator('#selected-total').textContent(),'7 集');
            await page.click('#tab-source');
            await page.click('#select-visible');
            await page.getByRole('checkbox',{name:'导出序列 26',exact:true}).check();
            await page.click('#tab-output');
            await page.click('#queue');
            assert.equal(await page.evaluate(()=>fixture.queueCalls),2);
            assert.equal(await page.evaluate(()=>fixture.queued.count),1);
            assert.equal(await page.locator('#queue').textContent(),'新建批次');
            await page.click('#tab-source');await page.click('#read');
            assert.equal(await page.locator('#queue').textContent(),'加入 ME 队列');
            // IDs, not names, distinguish generated copies; the record survives refresh.
            await page.evaluate(()=>{fixture.projectUnavailable=false;});
            await page.evaluate(()=>{
                const read=fixture.host.read;
                fixture.host.read=async()=>{
                    const current=await read(), source=current.sequences[0];
                    return {...current,sequences:[...current.sequences,
                        {...source,id:'generated1',name:'renamed copy'},
                        {...source,id:'ordinary',name:'26_国内版'}]};
                };
            });
            await page.click('#read');
            assert.equal(await page.locator('.sequence').count(),8);
            assert.match(await page.locator('#recognition').textContent(),/14\/16/);
            assert.equal(await page.getByRole('checkbox',{name:'导出序列 26_国内版',exact:true}).count(),1);
            assert.equal(await page.getByRole('checkbox',{name:'导出序列 renamed copy',exact:true}).count(),0);
            await page.click('#select-visible');assert.equal(await page.locator('#selected-total').textContent(),'8 集');
            await page.click('#toggle-copies');assert.equal(await page.locator('.sequence').count(),9);
            assert.match(await page.locator('#recognition').textContent(),/14\/18/);
            await page.getByRole('checkbox',{name:'导出序列 renamed copy',exact:true}).check();
            assert.equal(await page.locator('#selected-total').textContent(),'9 集');
            await page.click('#toggle-copies');assert.equal(await page.locator('#selected-total').textContent(),'8 集');
            assert.match(await page.locator('#recognition').textContent(),/14\/16/);
            await page.click('#tab-tracks');await page.selectOption('#track-sequence','ordinary');
            await page.locator('.track-actions button').first().click();await page.locator('.correction select').first().selectOption('en');
            assert.match(await page.locator('#recognition').textContent(),/15\/16/);
            await page.click('#tab-source');
            assert.equal(await page.locator('.list-toolbar').evaluate(el=>el.scrollWidth<=el.clientWidth),true);
            await page.screenshot({path:path.join(out,prefix+'-copy-filter.png')});
            await page.evaluate(()=>{const read=fixture.host.read;fixture.host.read=async()=>({...await read(),projectId:'different-project'});});
            await page.click('#read');assert.equal(await page.locator('.sequence').count(),9);
            assert.equal(await page.locator('#toggle-copies').isHidden(),true);
            results.push({...size,passed:true});
        }
        await page.goto('http://127.0.0.1:'+server.address().port);
        await page.waitForFunction(()=>document.querySelectorAll('.sequence').length===9);
        await page.evaluate(()=>{fixture.projectUnavailable=true;});await page.click('#read');
        assert.match(await page.locator('#status').textContent(),/字幕读取失败/);
        assert.equal(await page.locator('.sequence').count(),9);
        assert.equal(await page.evaluate(()=>fixture.pickerCalls),0);
        await page.evaluate(()=>{fixture.projectUnavailable=false;});await page.click('#read');
        assert.match(await page.locator('#recognition').textContent(),/18\/18/);
        assert.deepEqual(errors, []);
        fs.writeFileSync(path.join(out,'results.json'),JSON.stringify({host:'simulated; no PR/ME connection',viewports:results},null,2));
        console.log('UI checks passed:',results.length,'viewports; automatic captions and presets, zero manual file pickers, project read recovery, direct enqueue and preset revalidation.');
    } finally { if(browser)await browser.close(); server.close(); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
