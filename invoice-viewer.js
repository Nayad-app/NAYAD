/* The receipt remains in its own scrollable viewport at every zoom level. */
window.showInvoicePages = function(urls, number) {
  let page = 0;
  window.sheet('<div class="row"><h2>Падааны зураг</h2><button class="secondary" aria-label="Хаах" onclick="closeSheet()">×</button></div><p class="sub" data-number></p><div data-viewport style="overflow:auto;height:min(56dvh,620px);overscroll-behavior:contain"><img alt="Падааны зураг" draggable="false"></div><div class="viewerNav"><button class="secondary" data-prev aria-label="Өмнөх хуудас">←</button><b data-count aria-live="polite"></b><button class="secondary" data-next aria-label="Дараагийн хуудас">→</button></div><div class="viewerNav"><button class="secondary" data-minus aria-label="Жижигрүүлэх">−</button><button class="secondary" data-plus aria-label="Томруулах">＋</button></div>');
  const root = document.getElementById('sheet');
  const get = key => root.querySelector('[data-' + key + ']');
  const viewport = get('viewport'), img = viewport.querySelector('img');
  let scale = 1, startDistance = 0, startScale = 1;
  function zoom(value) {
    scale = Math.max(1, Math.min(5, value));
    img.style.cssText = 'display:block;max-width:none;object-fit:contain;width:' + scale*100 + '%;height:' + scale*100 + '%';
    get('minus').disabled = scale === 1;
    get('plus').disabled = scale === 5;
  }
  function draw() {
    img.src = urls[page];
    get('count').textContent = (page+1) + '/' + urls.length;
    get('prev').disabled = page === 0;
    get('next').disabled = page === urls.length-1;
    zoom(1);
    viewport.scrollTop = viewport.scrollLeft = 0;
  }
  const distance = touches => Math.hypot(touches[0].clientX-touches[1].clientX,touches[0].clientY-touches[1].clientY);
  viewport.addEventListener('touchstart', e => {
    if(e.touches.length === 2){startDistance = distance(e.touches); startScale = scale; e.preventDefault();}
  },{passive:false});
  viewport.addEventListener('touchmove', e => {
    if(e.touches.length === 2 && startDistance){e.preventDefault(); zoom(startScale * distance(e.touches)/startDistance);}
  },{passive:false});
  get('plus').onclick = () => zoom(scale+1);
  get('minus').onclick = () => zoom(scale-1);
  img.ondblclick = () => zoom(scale>1?1:2);
  get('prev').onclick = () => {if(page>0){page--; draw();}};
  get('next').onclick = () => {if(page+1<urls.length){page++; draw();}};
  get('number').textContent = number || '';
  document.getElementById('modal')?.classList.add('invoiceDetailModal');
  draw();
};
