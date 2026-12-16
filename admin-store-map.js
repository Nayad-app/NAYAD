const plans = {
  paid: ['♛', 'Төлбөртэй Plus', '#ffcc50'],
  trial: ['◷', 'Туршилт', '#8ac7ff'],
  gift: ['🎁', 'Админы Plus', '#d0acff'],
  free: ['●', 'Үнэгүй', '#c8cbd1']
};
let leaflet;
function loadLeaflet() {
  if (!leaflet) leaflet = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/vendor/leaflet/leaflet.css';
    document.head.append(css);
    const js = document.createElement('script');
    js.src = '/vendor/leaflet/leaflet.js';
    js.onload = () => resolve(window.L);
    js.onerror = () => { leaflet = null; reject(Error('Газрын зураг ачаалж чадсангүй.')); };
    document.head.append(js);
  });
  return leaflet;
}
function node(tag, text, parent) {
  const element = document.createElement(tag);
  element.textContent = text;
  parent.append(element);
  return element;
}
function button(parent, label, action) {
  const el = node('button', label, parent);
  el.type = 'button';
  el.className = 'nayadAdminChip';
  el.onclick = action;
  return el;
}
function located(s) { return Number.isFinite(s.lat) && Number.isFinite(s.lng); }

export async function mount(root, db, manage) {
  const [result, L] = await Promise.all([db.rpc('admin_store_map'), loadLeaflet()]);
  if (!root.isConnected) return;
  if (result.error) throw Error('Дэлгүүрүүдийг ачаалж чадсангүй.');
  const stores = result.data;
  let mode = 'map', filter = '', selected, map, pending, editing = false;
  function draw() {
    map?.remove();
    map = null;
    root.replaceChildren();
    const bar = node('div', '', root);
    bar.className = 'nayadAdminChips';
    for (const [key, title] of [['list','Жагсаалт'], ['map','Газрын зураг']]) {
      const b = button(bar, title, () => { mode = key; editing = false; draw(); });
      b.classList.toggle('active', mode === key);
      b.setAttribute('aria-pressed', mode === key);
    }
    const select = node('select', '', bar);
    select.setAttribute('aria-label','Багцаар шүүх');
    for (const [key, label] of [['','Бүх багц'], ...Object.entries(plans).map(([k,v])=>[k,v[1]])]) {
      select.add(new Option(label, key));
    }
    select.value = filter;
    select.onchange = () => { filter = select.value; selected = null; editing = false; draw(); };
    const rows = stores.filter(s => !filter || s.kind === filter);
    const list = (parent, entries) => entries.forEach(s => {
      const b = button(parent, s.name + ' · ' + plans[s.kind][1], () => show(s));
      b.style.display = 'block';
      b.style.margin = '6px 0';
    });
    const area = node('div','',root);
    let missing;
    if (mode === 'map') {
      area.style.cssText = 'height: min(50vh,420px);border-radius:16px;isolation:isolate';
      map = L.map(area).setView([46.85,103.85],5);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
      }).addTo(map);
      const points = [];
      for (const s of rows.filter(located)) {
        const [symbol,label,color] = plans[s.kind];
        const position = [s.lat,s.lng];
        points.push(position);
        const icon = L.divIcon({className:'',iconSize:[32,32],iconAnchor:[16,16],
          html:'<span style="display:grid;place-items:center;width:30px;height:30px;border:2px solid white;border-radius:50%;color:#191919;font:bold 19px sans-serif;background:'+color+'">'+symbol+'</span>'});
        L.marker(position,{icon,title:s.name+' · '+label}).addTo(map).on('click',()=>{if(!editing)show(s);});
      }
      if(points.length) map.fitBounds(points,{padding:[30,30],maxZoom:15});
      map.on('click', e => {
        if (!editing) return;
        pending?.remove();
        pending = L.circleMarker(e.latlng,{radius:9,color:'#a06b00',fillOpacity:1}).addTo(map);
        details.querySelector('[data-save]').disabled = false;
      });
      node('p',Object.values(plans).map(p=>p[0]+' '+p[1]).join('　'),root);
      missing = rows.filter(s=>!located(s));
    } else list(area,rows);
    const details = node('section','',root);
    details.setAttribute('aria-live','polite');
    function show(s) {
      selected = s;
      pending?.remove(); pending = null; editing = false;
      details.replaceChildren();
      details.className = 'nayadAdminCard';
      details.style.padding = '14px';
      node('b',s.name,details);
      node('p',s.address || 'Хаяг бүртгээгүй',details);
      const expires = s.until && !s.until.startsWith('9999');
      const remaining = expires ? Math.max(0,Math.ceil((Date.parse(s.until)-Date.now())/86400000)) : 0;
      node('p',plans[s.kind][1]+(expires?' · '+new Date(s.until).toLocaleDateString('mn-MN')+' хүртэл · '+remaining+' хоног үлдсэн':''),details);
      button(details,'Дэлгүүр удирдах',()=>manage(s));
      button(details,'Байршил тохируулах',()=>{
        if(mode!=='map'){ mode='map'; draw(); detailsEdit(); } else startEdit();
      });
      function detailsEdit(){root.querySelector('[data-edit]')?.click();}
      details.lastChild.dataset.edit='';
      function startEdit(){
        editing=true;
        details.replaceChildren();
        node('p',s.name+' · Газрын зураг дээр байршлыг товшино уу.',details);
        const save=button(details,'Хадгалах',async()=>{
          if(!pending)return;
          const {lat,lng}=pending.getLatLng();
          save.disabled=true;
          const r=await db.rpc('admin_set_store_pin',{p_store:s.id,p_lat:lat,p_lng:lng});
          if(!root.isConnected)return;
          if(r.error){node('p','Байршил хадгалахад алдаа гарлаа.',details);save.disabled=false;return;}
          s.lat=lat;s.lng=lng;editing=false;draw();
        });
        save.dataset.save='';save.disabled=true;
        button(details,'Цуцлах',()=>show(s));
      }
    }
    if(selected) show(selected);
    if(missing?.length){
      const group=node('details','',root);
      node('summary','Байршилгүй дэлгүүрүүд ('+missing.length+')',group);
      list(group,missing);
    }
    if(!rows.length)node('p','Энэ багцад дэлгүүр байхгүй.',root);
  }
  draw();
  const observer=new MutationObserver(()=>{if(!root.isConnected){map?.remove();observer.disconnect();}});
  observer.observe(root.parentElement.parentElement,{childList:true,subtree:true});
}
