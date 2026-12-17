// Manual integration check. Never accepts a user document, external URL or file path.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';

export function verifyRecognition(payload) {
  const fullText=payload?.result?.textAnnotation?.fullText;
  assert.ok(typeof fullText==='string' && /(?:^|\s)12,7\s+mg\/L(?:$|\s)/u.test(fullText),
    'Unexpected OCR result: verify decimal separator, value and unit');
}

async function syntheticPage() {
  const {chromium}=createRequire(new URL('../web/package.json',import.meta.url))('@playwright/test');
  const browser=await chromium.launch(process.platform==='darwin'?{channel:'chrome'}:{});
  try {
    const page=await browser.newPage();
    await page.setContent('<!doctype html><meta charset="utf-8"><h1>SYNTHETIC TEST</h1><p style="font:36px sans-serif">SAMPLE A &nbsp; 12,7 mg/L</p>');
    const pdf=await page.pdf({format:'A4',margin:{left:'20mm',top:'20mm'}});
    assert.equal(pdf.subarray(0,5).toString(),'%PDF-');
    assert.ok(pdf.length<10_000_000);
    return pdf;
  } finally {await browser.close();}
}

if(import.meta.main) {
  const mode=process.argv[2];
  assert.ok(mode==='pdf-only' || mode==='live','Use pdf-only or live');
  if(mode==='live'){
    for(const key of ['YANDEX_API_KEY','YANDEX_FOLDER_ID']) {
      if(!process.env[key]) throw Error('Missing '+key);
    }
  }
  const pdf=await syntheticPage();
  console.log('Synthetic PDF generated, bytes:',pdf.length);
  if(mode==='live') {
    const response=await fetch('https://ai.api.cloud.yandex.net/ocr/v1/recognizeText',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(30000),
      headers:{'Content-Type':'application/json','x-data-logging-enabled':'false',
        'x-folder-id':process.env.YANDEX_FOLDER_ID, Authorization:'Api-Key '+process.env.YANDEX_API_KEY},
      body:JSON.stringify({mimeType:'application/pdf',languageCodes:['*'],model:'page',content:pdf.toString('base64')})
    });
    if(!response.ok) throw Error('Vision HTTP '+response.status);
    verifyRecognition(await response.json());
    console.log('OCR preserved test number, comma and unit');
  }
}
