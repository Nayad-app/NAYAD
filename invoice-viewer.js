/* The receipt remains in its own viewport at every zoom level. */
window.showInvoicePages = function(urls, number) {
  let page = 0;
  window.sheet('<div class="row"><h2>Падааны зураг</h2><button class="secondary" aria-label="Хаах" onclick="closeSheet()">×</button></div><p class="sub" data-number></p><div data-viewport style="position:relative;overflow:hidden;touch-action:none;user-select:none;height:min(56dvh,620px);overscroll-behavior:contain"><img data-invoice-viewer-enhanced="1" alt="Падааны зураг" draggable="false"></div><div class="viewerNav"><button class="secondary" data-prev aria-label="Өмнөх хуудас">←</button><b data-count aria-live="polite"></b><button class="secondary" data-next aria-label="Дараагийн хуудас">→</button></div><div class="viewerNav"><button class="secondary" data-minus aria-label="Жижигрүүлэх">−</button><button class="secondary" data-plus aria-label="Томруулах">＋</button></div>');
  const root = document.getElementById('sheet');
  const get = key => root.querySelector('[data-' + key + ']');
  const viewport = get('viewport'), img = viewport.querySelector('img');
  let scale = 1, offsetX = 0, offsetY = 0;
  const pointers = new Map();
  img.style.cssText = 'display:block;width:100%;height:100%;object-fit:contain;transform-origin:0 0;pointer-events:none;will-change:transform';
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  function constrain(offset, frame, fitted) {
    const padding = (frame - fitted) * scale / 2;
    if (fitted * scale <= frame) return frame * (1 - scale) / 2;
    return clamp(offset, frame - padding - fitted * scale, -padding);
  }
  function paint() {
    const width = viewport.clientWidth, height = viewport.clientHeight;
    const fit = img.naturalWidth && img.naturalHeight
      ? Math.min(width / img.naturalWidth, height / img.naturalHeight) : 0;
    offsetX = constrain(offsetX, width, fit ? img.naturalWidth * fit : width);
    offsetY = constrain(offsetY, height, fit ? img.naturalHeight * fit : height);
    img.style.transform = 'translate3d(' + offsetX + 'px,' + offsetY + 'px,0) scale(' + scale + ')';
    viewport.style.cursor = scale > 1 ? (pointers.size ? 'grabbing' : 'grab') : 'default';
    get('minus').disabled = scale === 1;
    get('plus').disabled = scale === 5;
  }
  function move(value, from, to = from) {
    const next = clamp(value, 1, 5), ratio = next / scale;
    offsetX = to.x - (from.x - offsetX) * ratio;
    offsetY = to.y - (from.y - offsetY) * ratio;
    scale = next;
    paint();
  }
  function draw() {
    pointers.clear();
    scale = 1;
    offsetX = offsetY = 0;
    img.src = urls[page];
    get('count').textContent = (page+1) + '/' + urls.length;
    get('prev').disabled = page === 0;
    get('next').disabled = page === urls.length-1;
    paint();
  }
  function point(event) {
    const rect = viewport.getBoundingClientRect();
    return {x:event.clientX - rect.left, y:event.clientY - rect.top};
  }
  function gesture() {
    const [a,b] = pointers.values();
    if (!b) return {center:a, distance:0};
    return {center:{x:(a.x+b.x)/2, y:(a.y+b.y)/2}, distance:Math.hypot(a.x-b.x,a.y-b.y)};
  }
  viewport.onpointerdown = event => {
    const mousePan = event.pointerType === 'mouse' && event.button === 1;
    if ((event.button !== 0 && !mousePan) || pointers.size >= 2) return;
    if (event.pointerType === 'mouse') event.preventDefault();
    viewport.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, point(event));
    paint();
  };
  viewport.onpointermove = event => {
    if (!pointers.has(event.pointerId)) return;
    const before = gesture();
    pointers.set(event.pointerId, point(event));
    const after = gesture();
    move(before.distance ? scale * after.distance / before.distance : scale, before.center, after.center);
  };
  viewport.onpointerup = viewport.onpointercancel = viewport.onlostpointercapture =
    event => { if (pointers.delete(event.pointerId)) paint(); };
  viewport.addEventListener('wheel', event => {
    if (!event.deltaY) return;
    event.preventDefault();
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const step = clamp(event.deltaY * unit, -240, 240);
    move(scale * Math.exp(-step / 450), point(event));
  }, { passive:false });
  const center = () => ({x:viewport.clientWidth/2, y:viewport.clientHeight/2});
  get('plus').onclick = () => move(scale+1, center());
  get('minus').onclick = () => move(scale-1, center());
  viewport.ondblclick = event => move(scale>1?1:2, point(event));
  img.onload = paint;
  get('prev').onclick = () => {if(page>0){page--; draw();}};
  get('next').onclick = () => {if(page+1<urls.length){page++; draw();}};
  get('number').textContent = number || '';
  document.getElementById('modal')?.classList.add('invoiceDetailModal');
  draw();
};
