const assert = require('node:assert/strict');

module.exports = async function checkInvoiceMouse(browser) {
    const page = await browser.newPage({viewport: {width: 1000, height: 800}});
    await page.setContent('<div id="modal"><div id="sheet" class="sheet" style="width:500px"></div></div>');
    await page.evaluate(() => { window.sheet = html => document.querySelector('#sheet').innerHTML = html; });
    await page.addScriptTag({path: 'mobile-fix.js'});
    await page.addScriptTag({path: 'invoice-viewer.js'});
    await page.evaluate(() => window.showInvoicePages(['data:image/svg+xml,' +
      encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="500" height="460"/>')], 'demo'));
    await page.locator('[data-viewport] img').evaluate(img => img.decode());
    assert.equal(await page.locator('.invoiceViewerScroll').count(), 0);
    const viewer = page.locator('[data-viewport]');
    const box = await viewer.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const matrix = () => viewer.locator('img').evaluate(img => {
      const m = new DOMMatrix(getComputedStyle(img).transform);
      return [m.a, m.e, m.f];
    });
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, -220);
    await page.waitForFunction(() => !document.querySelector('[data-minus]').disabled);
    const [scale, left, top] = await matrix();
    assert(scale > 1);
    for (const button of ['left', 'middle']) {
      await page.mouse.down({button});
      await page.mouse.move(x + 24, y + 18);
      await page.mouse.up({button});
      const [, dx, dy] = await matrix();
      assert(Math.abs(dx - left - 24) < 1 && Math.abs(dy - top - 18) < 1);
      await page.mouse.down({button});
      await page.mouse.move(x, y);
      await page.mouse.up({button});
    }
    await page.mouse.wheel(0, 240);
    await page.waitForFunction(() => document.querySelector('[data-minus]').disabled);
    await page.close();
};
