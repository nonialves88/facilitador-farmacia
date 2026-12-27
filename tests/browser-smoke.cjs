const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const htmlPath = path.join(__dirname, '..', 'index.html');
const vendorDir = process.env.NONI_VENDOR_DIR;
async function main(){
  const pageHtml = await fs.readFile(htmlPath,'utf8');
  // Access closure-scoped functions in a test-only copy; production HTML is unchanged.
  const originalScript=pageHtml.match(/<script>([\s\S]*?)<\/script>/)[1];
  const hookedScript=originalScript.replace(/\}\)\(\);\s*$/, 'window.__noniTest={ensureLib,parseFile,ensurePdfReader,ensurePdfComposer,extractPdfPages,handleDdePdf,convertZipToSinglePdf};\n})();\n');
  assert.notEqual(hookedScript,originalScript);
  const sha=s=>'sha256-'+crypto.createHash('sha256').update(s).digest('base64');
  const hookedHtml=pageHtml.replace(originalScript,hookedScript).replace(sha(originalScript),sha(hookedScript));
  const server = http.createServer((req,res)=>{
    if(req.url==='/' || req.url==='/index.html' || req.url==='/?internals=1'){
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end(req.url==='/?internals=1'?hookedHtml:pageHtml);
    }else{res.writeHead(404);res.end();}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({
      executablePath:process.env.NONI_CHROMIUM_PATH||undefined,
      headless:true,args:['--no-sandbox','--disable-dev-shm-usage']
    });
    const url='http://127.0.0.1:'+server.address().port;
    const context=await browser.newContext({acceptDownloads:true});
    // Optional deterministic mode: use the exact CDN bytes downloaded for review.
    if(vendorDir){
      const manifest=JSON.parse(await fs.readFile(path.join(vendorDir,'manifest.json'),'utf8'));
      const names={xlsx:'xlsx.full.min.js',pdfjs:'pdf.min.mjs','pdfjs.worker':'pdf.worker.min.mjs'};
      const assets=Object.fromEntries(Object.entries(manifest).map(([k,v])=>[v.url,path.join(vendorDir,names[k]||k)]));
      await context.route('**/*',async route=>{
        const target=route.request().url();
        if(target.startsWith(url)) return route.continue();
        if(assets[target]) return route.fulfill({path:assets[target],headers:{
          'content-type':'application/javascript; charset=utf-8','access-control-allow-origin':'*'
        }});
        return route.abort();
      });
    } else {
      await context.route('https://fonts.googleapis.com/**',route=>route.abort());
      await context.route('https://fonts.gstatic.com/**',route=>route.abort());
    }
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>window.XLSX?.version==='0.20.3');
    console.log('PASS inicialização, CSP e SheetJS 0.20.3');
    for(const item of [{sample:'btn-sample',export:'btn-download',module:'reposição'},{sample:'f-btn-sample',export:'f-btn-download',module:'faltas'}]){
      await page.evaluate(id=>document.getElementById(id).click(),item.sample);
      const pending=page.waitForEvent('download',{timeout:35000});
      await page.evaluate(id=>document.getElementById(id).click(),item.export);
      const download=await pending;
      const downloaded=await fs.readFile(await download.path());
      const stats=await page.evaluate(async(b64)=>{
        const bytes=Uint8Array.from(atob(b64),c=>c.charCodeAt(0));
        const XLSX=window.XLSX, zip=await window.JSZip.loadAsync(bytes);
        const wb=XLSX.read(bytes,{type:'array'});
        const styleXML=await zip.file('xl/styles.xml').async('string');
        return {sheets:wb.SheetNames,styles:/FF0A463C/.test(styleXML),red:/FFFDECEC/.test(styleXML),
          filters:/autoFilter/.test(await zip.file('xl/worksheets/sheet1.xml').async('string')),
          frozen:/state="frozen"/.test(await zip.file('xl/worksheets/sheet1.xml').async('string'))};
      },downloaded.toString('base64'));
      assert.equal(stats.sheets.length,3);
      assert.equal(stats.styles,true);assert.equal(stats.red,true);assert.equal(stats.filters,true);assert.equal(stats.frozen,true);
      if(process.env.NONI_TEST_OUTPUT) await fs.writeFile(path.join(process.env.NONI_TEST_OUTPUT,item.export+'.xlsx'),downloaded);
      console.log('PASS exportação '+item.module+': três abas, estilos, filtro e congelamento');
    }
    await page.goto(url+'/?internals=1',{waitUntil:'domcontentloaded'});
    const sheetRoundTrip=await page.evaluate(async()=>{
      const {ensureLib,parseFile}=window.__noniTest;
      const XLSX=await ensureLib();
      const wb=XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb,XLSX.utils.aoa_to_sheet([['Código','Consumo'],['000123',17]]),'Sintético');
      const file=new File([XLSX.write(wb,{type:'array',bookType:'xlsx'})],'sintetico.xlsx');
      return (await parseFile(file)).sheets[0].rows;
    });
    assert.deepEqual(sheetRoundTrip,[['Código','Consumo'],['000123',17]]);
    console.log('PASS importação XLSX sintética e zeros à esquerda');
    const pdfResult=await page.evaluate(async()=>{
      const {ensurePdfComposer,extractPdfPages,handleDdePdf,ensurePdfReader}=window.__noniTest;
      const composer=await ensurePdfComposer(); // carregar primeiro para detectar colisão
      const pdf=await composer.PDFDocument.create();
      const pg=pdf.addPage();
      const font=await pdf.embedFont(composer.StandardFonts.Helvetica);
      pg.drawText('000123456 12,5',{x:60,y:740,size:12,font});
      const file=new File([await pdf.save()],'sintetico.pdf',{type:'application/pdf'});
      const pages=await extractPdfPages(file);
      handleDdePdf(file);
      return {pages,reader:(await ensurePdfReader()).version,worker:window.pdfjsLib.GlobalWorkerOptions.workerSrc,
        fileBytes:Array.from(new Uint8Array(await file.arrayBuffer()))};
    });
    assert.equal(pdfResult.reader,'6.5.438');
    assert.ok(pdfResult.worker.startsWith('blob:'));
    assert.match(pdfResult.pages.flat().join(' '),/000123456\s+12,5/);
    await page.waitForFunction(()=>document.getElementById('f-dde-texto').value.includes('123456; 12,5'));
    console.log('PASS extração PDF, DDE, worker verificado e loaders independentes');
    const merge=await page.evaluate(async(bytes)=>{
      const {convertZipToSinglePdf,ensurePdfComposer}=window.__noniTest;
      const f=new File([new Uint8Array(bytes)],'sintetico.pdf',{type:'application/pdf'});
      const m=await convertZipToSinglePdf(new File([],'sintetico.zip'),[f,f]);
      const c=await ensurePdfComposer();
      return (await c.PDFDocument.load(await m.blob.arrayBuffer())).getPageCount();
    },pdfResult.fileBytes);
    assert.equal(merge,2);
    console.log('PASS montagem PDF com duas páginas');
    assert.deepEqual(errors,[]);
    const bad=await context.newPage();
    await bad.route('**/pdf.worker.min.mjs',route=>route.fulfill({
      body:'/* adulterado */',headers:{'content-type':'application/javascript','access-control-allow-origin':'*'}
    }));
    await bad.goto(url+'/?internals=1',{waitUntil:'domcontentloaded'});
    assert.equal(await bad.evaluate(()=>window.__noniTest.ensurePdfReader().then(()=>false,()=>true)),true);
    console.log('PASS worker adulterado bloqueado');
  }finally{
    if(browser)await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
}
main().catch(err=>{console.error(err);process.exitCode=1});
