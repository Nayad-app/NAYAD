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
function located(s) { return Number.isFinite(s?.lat) && Number.isFinite(s?.lng); }

export async function mount(root, db, dashboard, initialStoreId) {
  const result = await db.rpc('admin_store_map');
  let L;
  if (!root.isConnected) return;
  if (result.error) throw Error('Дэлгүүрүүдийг ачаалж чадсангүй.');
  const stores = result.data;
  const phones = new Map(dashboard.packages.map(item=>[item.store_id,item.owner_phone]));
  let mode = 'list', filter = '', query = '', selected = stores.find(store=>store.id===initialStoreId), map, pending, editing = false;
  function draw() {
    map?.remove();
    map = null;
    root.replaceChildren();
    const search=node('input','',root);
    search.type='search';search.placeholder='Нэр, утсаар хайх';search.value=query;
    search.className='search';search.setAttribute('aria-label',search.placeholder);
    search.oninput=()=>{query=search.value;selected=null;draw();root.querySelector('input').focus();};
    const bar = node('div', '', root);
    bar.className = 'nayadAdminChips';
    for (const [key, title] of [['list','Жагсаалт'], ['map','Газрын зураг']]) {
      const b = button(bar, title, async () => { if(key==='map'){try{L=await loadLeaflet();}catch{window.toast?.('Газрын зураг ачаалж чадсангүй.');return;}} if(!root.isConnected)return;mode = key; selected=null;editing = false; draw(); });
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
    const rows = stores.filter(s => (!filter || s.kind===filter) && [s.name,s.phone,phones.get(s.id)].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
    const list = (parent, entries) => entries.forEach(s => {
      const b = button(parent,'',()=>show(s));
      b.className='storeDirectoryRow';
      node('span',s.name,b).className='storeDirectoryName';
      const [symbol,label,color]=plans[s.kind];
      const badge=node('span',symbol,b);badge.title=label;badge.setAttribute('aria-label',label);
      badge.className='storeDirectoryBadge';badge.style.backgroundColor=color;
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
      const remove = button(details,'🗑',() => {
        const dialog = node('dialog','',details);
        dialog.style.cssText='width:min(340px,88vw);box-sizing:border-box;border:0;border-radius:16px;padding:20px;color:inherit;background:var(--card,#fff)';
        dialog.setAttribute('aria-label','Дэлгүүр устгах');
        node('strong',s.name+' дэлгүүрийг устгах уу?',dialog);
        node('p','Дэлгүүр болон түүнтэй холбоотой бүртгэлүүд бүрмөсөн устна.',dialog);
        const label = node('label','Баталгаажуулахын тулд устгах гэж бичнэ үү.',dialog);
        const input = node('input','',label);
        input.className='search';
        input.autocapitalize='none';
        input.autocomplete='off';
        const status = node('p','',dialog);
        status.setAttribute('role','status');
        const cancel = button(dialog,'Болих',()=>dialog.close());
        const confirm = button(dialog,'Устгах',async()=>{
          if (confirm.disabled || input.value !== 'устгах') return;
          confirm.disabled=true;
          input.disabled=cancel.disabled=true;
          try {
            const result = await db.rpc('admin_delete_store',{p_store:s.id,p_confirmation:input.value});
            if (result.error) throw result.error;
          } catch {
            status.textContent='Устгаж чадсангүй. Дахин оролдоно уу.';
            input.disabled=cancel.disabled=confirm.disabled=false;
            return;
          }
          stores.splice(stores.indexOf(s),1);
          selected=null;
          if(root.isConnected) draw();
        });
        confirm.style.color='#c02020';
        confirm.disabled=true;
        input.oninput=()=>{confirm.disabled=input.value!=='устгах';};
        dialog.oncancel=e=>{if(input.disabled)e.preventDefault();};
        dialog.onclose=()=>dialog.remove();
        dialog.showModal();
        input.focus();
      });
      remove.style.cssText='float:right;color:#c02020;font-size:20px';
      remove.setAttribute('aria-label','Дэлгүүр устгах');
      node('b',s.name,details);
      const unknown='Бүртгэгдээгүй';
      function time(value){
        if(!value)return '—';
        return new Intl.DateTimeFormat('mn-MN',{timeZone:'Asia/Ulaanbaatar',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value));
      }
      function row(parent,label,value){
        const line=node('div','',parent);
        line.style.cssText='display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);gap:6px;border-bottom:1px solid var(--line);padding:3px 0;font-size:13px;line-height:1.35;overflow-wrap:anywhere';
        node('span',label,line);return node('span',value,line);
      }
      const body=node('div','',details);
      const loadDetail=async()=>{
        body.textContent='Ачаалж байна…';
        try{
          const {data,error}=await db.rpc('admin_store_detail',{p_store:s.id});
          if(error)throw error;
          if(!body.isConnected)return;
          body.replaceChildren();
          const r=data.registration;
          row(body,'Үүссэн',time(r.created));
          row(body,'Үүсгэсэн',r.creator?[r.name,r.creator].filter(Boolean).join(' · '):unknown);
          row(body,'Төхөөрөмж',r.device||unknown);
          row(body,'Бүртгэлийн төлөв',r.complete?'Бүрэн':'Дутуу');
          row(body,'Хаяг',s.address||unknown);
          row(body,'Багц',plans[s.kind][1]);
          const expires=s.until&&!s.until.startsWith('9999');
          if(expires)row(body,'Дуусах',time(s.until)+' · '+Math.max(0,Math.ceil((Date.parse(s.until)-Date.now())/86400000))+' хоног');
          const paymentLabel=o=>time(o.at)+' · '+Number(o.amount).toLocaleString('mn-MN')+' ₮';
          row(body,'Сүүлд төлсөн',data.payments.length?paymentLabel(data.payments[0]):unknown);
          const history=node('details','',body);node('summary','Төлбөрийн түүх',history);
          for(const order of data.payments)row(history,order.months+' сарын Plus',paymentLabel(order));
          if(!data.payments.length)node('small','Төлбөр бүртгэгдээгүй.',history);
          node('strong','Эзэмшигч ба гишүүд · '+data.members.length,body);
          for(const m of data.members){
            const identity=node('details','',body);
            node('summary',m.name+' · '+({owner:'Эзэмшигч',manager:'Менежер',staff:'Ажилтан'}[m.role]||'Гишүүн')+' · '+time(m.last),identity);
            row(identity,'Хэрэглэгчийн ID',m.id);
          }
          const access=node('details','',body);
          node('summary','Нэвтрэлтийн түүх',access);
          const entries=node('div','',access);
          let cursor=null,loading=false,started=false;
          const more=button(access,'Өмнөхийг харах',page);
          more.hidden=true;
          async function page(){
            if(loading)return;
            loading=true;more.disabled=true;
            try{
              const {data:events,error}=await db.rpc('admin_store_access_page',{p_store:s.id,p_before:cursor});
              if(error)throw error;
              if(!access.isConnected)return;
              started=true;
              for(const e of events.slice(0,20)){
                const entry=node('details','',entries);
                node('summary',time(e.at)+' · '+(e.name||e.user_id.slice(0,8))+' · '+e.device,entry);
                row(entry,'Хэрэглэгчийн ID',e.user_id);
              }
              if(!cursor&&!events.length)node('small','Сүүлийн 90 хоногт нэвтрэлт бүртгэгдээгүй.',entries);
              cursor=events[19]?.id;more.hidden=events.length<=20;more.textContent='Өмнөхийг харах';
            }catch{more.hidden=false;more.textContent='Дахин ачаалах';}
            finally{loading=false;more.disabled=false;}
          }
          access.ontoggle=()=>{if(access.open&&!started)page();};
          body.style.cssText='display:grid;gap:3px;font-size:13px;overflow-wrap:anywhere';
        }catch{if(body.isConnected){body.textContent='Мэдээлэл ачаалж чадсангүй. ';button(body,'Дахин ачаалах',loadDetail);}}
      };
      loadDetail();
      if(mode==='list'){
        area.hidden=true;bar.hidden=true;search.hidden=true;
        const back=button(details,'← Дэлгүүрүүд',()=>{selected=null;draw();});
        details.prepend(back);
      }
      details.scrollIntoView({block:'nearest'});
      button(details,'Байршил тохируулах',async()=>{
        if(mode!=='map'){try{L=await loadLeaflet();}catch{window.toast?.('Газрын зураг ачаалж чадсангүй.');return;} if(!root.isConnected)return;mode='map'; draw(); detailsEdit(); } else startEdit();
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

export async function editStorePin(root,db,store,stillCurrent) {
  const message = node('p','Ачаалж байна…',root);
  const [L,result] = await Promise.all([loadLeaflet(),db.rpc('store_map_pin',{p_store:store.id})]);
  const active=()=>root.isConnected && stillCurrent() && !document.getElementById('modal')?.classList.contains('hide');
  if(!active())return;
  if(result.error)throw Error('Байршил уншиж чадсангүй.');
  const old=result.data;
  const area=node('div','',root);
  area.style.cssText='height:34vh;min-height:190px;border-radius:14px;isolation:isolate';
  const map=L.map(area).setView(located(old||{})?[old.lat,old.lng]:[46.85,103.85],located(old||{})?15:5);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  message.textContent='Дэлгүүрийн цэг NAYAD-ийн админд харагдана. Газрын зураг дээр товшиж эсвэл одоогийн байршлаа ашиглан цэгээ сонгоно уу.';
  let marker,revision=0;
  function mark(lat,lng){
    marker?.remove();
    marker=L.circleMarker([lat,lng],{radius:9,fillOpacity:1,color:'#9e7200'}).addTo(map);
  }
  if(located(old||{}))mark(old.lat,old.lng);
  const gps=button(root,'Одоогийн байршлаар тэмдэглэх',()=>{
    if(!navigator.geolocation){message.textContent='Газрын зураг дээр цэгээ сонгоно уу.';return;}
    const attempt=++revision;
    gps.disabled=true;
    navigator.geolocation.getCurrentPosition(pos=>{
      gps.disabled=false;
      if(!active()||attempt!==revision)return;
      const {latitude,longitude}=pos.coords;
      mark(latitude,longitude);map.setView([latitude,longitude],17);save.disabled=false;
    },()=>{gps.disabled=false;if(active()&&attempt===revision)message.textContent='Байршил авах боломжгүй. Газрын зураг дээр товшиж сонгоно уу.';},{timeout:12000,maximumAge:0});
  });
  const save=button(root,'Байршил хадгалах',async()=>{
    if(!active()||!marker)return;
    ++revision;save.disabled=true;gps.disabled=true;map.off('click');
    const point=marker.getLatLng();
    try{
      const {error}=await db.rpc('admin_set_store_pin',{p_store:store.id,p_lat:point.lat,p_lng:point.lng});
      if(error)throw error;
      if(active()){window.toast?.('Дэлгүүрийн байршлыг хадгаллаа.');window.showProfileDetails();}
    }catch{
      if(active()){message.textContent='Хадгалж чадсангүй. Дахин оролдоно уу.';save.disabled=false;gps.disabled=false;map.on('click',pick);}
    }
  });
  save.disabled=true;
  function pick(e){++revision;mark(e.latlng.lat,e.latlng.lng);save.disabled=false;}
  map.on('click',pick);
  const observer=new MutationObserver(()=>{if(!active()){observer.disconnect();map.remove();}});
  observer.observe(document.getElementById('modal'),{subtree:true,childList:true,attributes:true,attributeFilter:['class']});
}
