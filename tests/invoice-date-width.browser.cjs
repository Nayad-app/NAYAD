const assert = require('node:assert/strict');
const fs = require('node:fs');
const { webkit, devices } = require('playwright');

(async () => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage(devices['iPhone 13']);
    const styles = fs.readFileSync('index.html', 'utf8').match(/<style\b[^>]*>[\s\S]*?<\/style>/gi).join('\n');
    await page.setContent('<meta name="viewport" content="width=device-width,initial-scale=1">' + styles + '<div id="modal" class="modal"><div id="sheet" class="sheet"></div></div>');
    await page.evaluate(() => {window.__nayadState = {read: () => ({companies:[{id:1,name:'Test',invoices:[]}]})};});
    await page.addScriptTag({path:'invoice-cloud.js'});
    await page.evaluate(() => window.invoice(1));
    for (const width of [320,375,402,430]) {
      await page.setViewportSize({width,height:850});
      for (const date of ['', '2026-12-31']) {
        if (date) await page.locator('#cloudIDueDate').fill(date);
        else await page.locator('#cloudIDueDate').fill('');
        const [left,right] = await page.locator('.invoiceDatePair input').evaluateAll(inputs =>
          inputs.map(input => {
            const r=input.getBoundingClientRect(), parent=input.parentElement.getBoundingClientRect();
            return {left:r.left,right:r.right,top:r.top,width:r.width,fits:r.right<=parent.right+1 && r.left>=parent.left-1};
          }));
        assert.ok(left.fits && right.fits && left.width>0 && right.right<=width && right.left-left.right>=9);
        assert.ok(Math.abs(left.top-right.top)<1 && Math.abs(left.width-right.width)<=1);
        assert.equal(await page.locator('#cloudIDueDate').inputValue(),date);
      }
    }
    console.log('Mobile WebKit invoice dates fit their columns across four phone widths');
  } finally {await browser.close();}
})().catch(error => {console.error(error);process.exitCode=1;});
