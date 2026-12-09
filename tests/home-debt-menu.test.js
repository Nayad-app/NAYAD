const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'contact-types.js'),'utf8');
const indexSource=fs.readFileSync(path.join(root,'index.html'),'utf8');
const stored={};
let renders=0;
const documentNodes={};

const addDays=days=>{
  const now=new Date(),date=new Date(now.getFullYear(),now.getMonth(),now.getDate()+days);
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
};
const invoice=(id,due,status='confirmed',date='2026-08-01')=>({id,no:id,due_date:due,date,amount:100,paid:0,status});
const companies=[
  {id:1,name:'Alpha',contactType:'organization',debt:100,invoices:[invoice('A',addDays(3),'confirmed','2026-08-08')]},
  {id:2,name:'Beta',contactType:'organization',debt:500,invoices:[invoice('B',addDays(20),'confirmed','2026-08-03')]},
  {id:3,name:'Gamma',contactType:'organization',debt:300,invoices:[invoice('C',addDays(-2),'confirmed','2026-08-05')]},
  {id:4,name:'Delta',contactType:'organization',debt:200,invoices:[invoice('D',null,'confirmed','2026-08-01')]},
  {id:5,name:'Paid',contactType:'organization',debt:0,invoices:[{...invoice('E',addDays(1)),paid:100}]},
  {id:6,name:'Draft',contactType:'organization',debt:0,invoices:[invoice('F',addDays(2),'draft')]},
  {id:7,name:'Cancelled',contactType:'organization',debt:0,invoices:[invoice('G',addDays(2),'cancelled')]}
];

const context={
  console,Date,Number,String,Math,Intl,Array,JSON,
  document:{
    head:{appendChild(){}},
    getElementById:id=>documentNodes[id]||null,
    createElement:()=>({id:'',textContent:''}),
    querySelectorAll:()=>[],
    addEventListener(){}
  },
  localStorage:{getItem:key=>stored[key]||null,setItem:(key,value)=>{stored[key]=String(value);}},
  setTimeout:()=>1,clearTimeout(){},
  data:{companies,payments:[]},
  render(){renders++;},sync(){},save(){},sheet(){},closeSheet(){},toast(){},
  money:value=>`${value} ₮`,tel:()=>'',escapeHtml:value=>String(value??''),
  bankSelect:()=>'',bankAccountField:()=>'',v:()=>'',window:null
};
context.window=context;
vm.createContext(context);
vm.runInContext(fs.readFileSync(path.join(root,'statement-search.js'),'utf8'),context);
vm.runInContext(source,context,{filename:'contact-types.js'});

const controls=context.__nayadHomeDebtControls();
for(const label of ['Бүгд','7 хоногт төлөх','Энэ сард','Төлөх хугацаа хамгийн ойр','Хугацаа хэтэрсэн','Хугацаагүй','Их өртэй','Анх авсан огноо ↑','Нэрээр A–Я'])assert.match(controls,new RegExp(label));
assert.equal((controls.match(/homeDebtMenuIcon/g)||[]).length,9,'every menu row must have a leading icon');
assert.equal((controls.match(/class="homeQuickFilter /g)||[]).length,0,'quick icons are replaced by inline search');
assert.doesNotMatch(controls,/homeQuickFilter[^>]*>[^<]*Бүгд/,'quick filters must display icons only');
assert.doesNotMatch(controls,/ЭРЭМБЭЛЭХ|ХУГАЦААГААР ШҮҮХ|<hr/,'the anchored menu must contain only the approved list');
assert.match(controls,/homeDebtMenu hide/,'the list must open as an anchored dropdown, not a bottom sheet');
assert.match(source,/if\(!event\.target\?\.closest\?\.\('\.homeUrgentHead'\)\)closeHomeDebtMenu/,'outside taps must close the dropdown');
assert.match(source,/event\.key==='Escape'/,'Escape must close the dropdown');
assert.match(indexSource,/class="title homeUrgentHead"/);
assert.doesNotMatch(indexSource,/filter\(c=>c\.debt>0\)\.slice\(0,4\)/,'matching home debts must not be silently limited to four');

context.setHomeDebtView('next7');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha']);
context.setHomeDebtView('next30');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha','Beta']);
context.setHomeDebtView('overdue');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Gamma']);
context.setHomeDebtView('missing');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Delta']);
context.setHomeDebtView('debt');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Beta','Gamma','Delta','Alpha']);
context.setHomeDebtView('name');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha','Beta','Delta','Gamma']);
context.setHomeDebtView('name');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Gamma','Delta','Beta','Alpha']);
assert.equal(stored.NAYAD_HOME_DEBT_VIEW,'name-desc');
context.setHomeDebtView('invoice-date');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Delta','Beta','Gamma','Alpha']);
assert.match(context.__nayadHomeDebtControls(),/Анх авсан огноо ↑/);
context.setHomeDebtView('invoice-date');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha','Gamma','Beta','Delta']);
assert.match(context.__nayadHomeDebtControls(),/Анх авсан огноо ↓/);
assert.equal(stored.NAYAD_HOME_DEBT_VIEW,'invoice-date-desc');
const todayCompany={id:8,name:'Today',contactType:'organization',debt:250,invoices:[invoice('TODAY',addDays(0))]};
context.setHomeDebtView('today');
assert.deepEqual(Array.from(context.__nayadHomeDebtList([...companies,todayCompany]),row=>row.name),['Today']);
const todaySummary=context.__nayadTodayDebtSummary([...companies,todayCompany]);
assert.equal(todaySummary.amount,100);
assert.equal(todaySummary.count,1);
context.setHomeDebtView('next3');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha']);
assert.equal(context.__nayadHomePeriodLabel(false),'3 хоногт төлөх');
assert.equal(context.__nayadPeriodDebtSummary(companies).amount,100);
context.setHomeDebtView('next14');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha']);
assert.equal(context.__nayadHomePeriodLabel(true),'14 хоногт авах');
documentNodes.homePeriodStart={value:addDays(2)};
documentNodes.homePeriodEnd={value:addDays(4)};
context.applyHomeCustomDateFilter();
assert.deepEqual(Array.from(context.__nayadHomeDebtList(companies),row=>row.name),['Alpha']);
assert.equal(stored.NAYAD_HOME_DEBT_RANGE,JSON.stringify({start:addDays(2),end:addDays(4)}));
assert.equal(context.__nayadHomePeriodLabel(false),'Сонгосон хугацаанд төлөх');
context.setHomeDebtView('all');
const homeCard=context.card(companies[0],true);
const countedInvoices=[
  invoice('OPEN',addDays(30)),
  {...invoice('PARTIAL',addDays(30)),paid:50},
  {...invoice('PAID',addDays(30)),paid:100},
  {...invoice('OVERPAID',addDays(30)),paid:120},
  invoice('DRAFT',addDays(30),'draft'),
  invoice('CANCELLED',addDays(30),'cancelled')
];
const countedContact={id:98,name:'Invoice count',contactType:'organization',debt:150,invoices:countedInvoices};
assert.match(context.card(countedContact,true),/<span>2 падаан<\/span>/,'Home counts only invoices with unpaid balances');
assert.equal(countedContact.invoices.length,6,'paid invoice history is preserved');
countedInvoices[0].paid=100;
assert.match(context.card(countedContact,true),/<span>1 падаан<\/span>/,'the count decreases after full payment');
countedInvoices[0].paid=0;
assert.match(context.card(countedContact,true),/<span>2 падаан<\/span>/,'reversing payment restores the count');
assert.doesNotMatch(homeCard,/Төлөх<\/button>|Байгууллага|Дугааргүй|13 хоногийн дараа/,'home cards must keep only the compact approved content');
assert.match(homeCard,/homeDebtChevron/,'the whole compact card must advertise navigation');
const colorCard=(id,date,due)=>context.card({id,name:`Color ${id}`,contactType:'organization',debt:100,invoices:[invoice(id,due,'confirmed',date)]},true);
assert.match(colorCard('GREEN',addDays(0),addDays(30)),/color:#16A34A"/,'the first day must be green');
assert.match(colorCard('YELLOW',addDays(-30),addDays(30)),/color:#EAB308"/,'the midpoint of any invoice term must be yellow');
assert.match(colorCard('RED',addDays(-30),addDays(0)),/color:#DC2626"/,'the due date must be red');
const overdueColorCard=colorCard('BROWN',addDays(-31),addDays(-1));
assert.match(overdueColorCard,/color:#8B2B22"/,'the day after the due date must be dark red-brown');
assert.match(overdueColorCard,new RegExp(`Хугацаа хэтэрсэн <time datetime="${addDays(-1)}">${addDays(-1).replaceAll('-','\\.')}`),'overdue cards must label their due date clearly');
const mixedRiskCard=context.card({id:99,name:'Mixed',contactType:'organization',debt:200,invoices:[invoice('SAFE',addDays(30),'confirmed',addDays(0)),invoice('LATE',addDays(-1),'confirmed',addDays(-31))]},true);
assert.match(mixedRiskCard,/color:#8B2B22"/,'a contact total must use the riskiest unpaid invoice color');
assert.equal(renders,14);
const sortedInvoices=[
  {...invoice('PAID-OLD',addDays(1),'confirmed','2026-07-01'),paid:100},
  invoice('OPEN-OLD',addDays(-1),'confirmed','2026-08-01'),
  {...invoice('PAID-NEW',addDays(2),'confirmed','2026-10-01'),paid:100},
  {...invoice('PARTIAL-NEW',addDays(30),'confirmed','2026-09-01'),paid:50},
  invoice('HIDDEN-DRAFT',addDays(1),'draft','2026-10-02'),
  invoice('CANCELLED-LAST',addDays(1),'cancelled','2026-10-03')
];
const orderBefore=sortedInvoices.map(i=>i.id);
companies.push({id:100,name:'Sort test',contactType:'organization',debt:150,invoices:sortedInvoices});
documentNodes.content={innerHTML:''};
context.company(100);
const rendered=documentNodes.content.innerHTML;
const renderedOrder=Array.from(rendered.matchAll(/onclick="window.showInvoiceDetails\('([^']+)'\)"/g),m=>m[1]);
assert.deepEqual(renderedOrder,['PARTIAL-NEW','OPEN-OLD','PAID-NEW','PAID-OLD','CANCELLED-LAST'],'unpaid first, newest invoice date first within each group');
assert.deepEqual(sortedInvoices.map(i=>i.id),orderBefore,'display sorting must not reorder the stored invoice data');

console.log('home-debt-menu: PASS — anchored icon menu, date filters, amount sort and name toggle are correct');

context.setHomeDebtView('all');
const names=[{name:'Батболд',debt:100},{name:'BAT store',debt:100},{name:'Сарбат',debt:100},{name:'Номин',debt:100},{name:'Бат paid',debt:0}];
context.filterHomeCompanies('bAt');
assert.deepEqual(Array.from(context.__nayadHomeDebtList(names),c=>c.name),['Батболд','BAT store','Сарбат']);
context.filterHomeCompanies('Б');
assert.equal(context.__nayadHomeDebtList(names).length,3);
context.filterHomeCompanies('not found');assert.equal(context.__nayadHomeDebtList(names).length,0);
context.filterHomeCompanies('');assert.equal(context.__nayadHomeDebtList(names).length,4);
context.filterHomeCompanies('bat');context.__nayadActiveStoreId='another-store';
assert.equal(context.__nayadHomeDebtList(names).length,4,'new store clears prior search');
assert.match(context.__nayadHomeDebtControls(),/Байгууллага хайх/);

// Exercise the real payment calculation through the actual home card renderer.
const paymentSource=fs.readFileSync(path.join(root,'payment-center.js'),'utf8');
const discountFunction=paymentSource.slice(paymentSource.indexOf('  function discountInfo('),paymentSource.indexOf('  function dueMeta('));
context.today=()=> '2026-10-31';
context.balanceOf=i=>Math.max(i.amount-(i.paid||0),0);
vm.runInContext(discountFunction,context);
const timely={id:99,name:'Свитрөүд',contactType:'organization',debt:1236440,invoices:[{id:'timely',amount:1236440,paid:0,status:'confirmed',discount_percent:26952/1236440*100,discount_deadline:'2026-10-31',due_date:'2026-10-31'}]};
assert.match(context.card(timely,true),/>1209488 ₮</,'home shows timely cash amount');
timely.invoices[0].paid=500000;
assert.match(context.card(timely,true),/>709488 ₮</,'partial payment still shows timely remainder before deadline');
context.today=()=> '2026-11-01';
assert.match(context.card(timely,true),/>736440 ₮</,'after deadline the unpaid principal is due, with no discount');
timely.invoices.push({id:'other',amount:10000,paid:0,status:'confirmed'});
assert.match(context.card(timely,true),/>746440 ₮</,'multiple invoices sum independently');
timely.invoices[0].paid=1236440;timely.invoices[0].discount_taken=26952;
assert.match(context.card(timely,true),/>10000 ₮</,'settled discounted invoice never reopens after expiry');
assert.equal(timely.debt,1236440,'display must not mutate stored accounting debt');

// The contact opened from the home row must show the same current cash balance.
timely.invoices=[{id:'timely',amount:1236440,paid:0,status:'confirmed',discount_percent:26952/1236440*100,discount_deadline:'2026-10-31',due_date:'2026-10-31'}];
context.data.companies.push(timely);documentNodes.content={innerHTML:''};
context.today=()=> '2026-10-31';context.company(99);
assert.match(documentNodes.content.innerHTML,/Нийт өр<\/span><b>1209488 ₮/);
assert.doesNotMatch(documentNodes.content.innerHTML,/1236440 ₮/,'no undiscounted balance in the open contact');
timely.invoices[0].paid=500000;context.today=()=> '2026-11-01';context.company(99);
assert.match(documentNodes.content.innerHTML,/Нийт өр<\/span><b>736440 ₮/);

// Invoice date is irrelevant: aggregate only the open balance due in this calendar month.
context.setHomeDebtView('this-month');
const monthPrefix=addDays(0).slice(0,7);
const mixed={id:103,name:'Month boundary',debt:200,invoices:[invoice('old',monthPrefix+'-01','confirmed','2019-01-01'),invoice('future','2099-01-01')]};
assert.equal(context.__nayadHomeDebtList([mixed]).length,1);
assert.match(context.card(mixed,true),/1 падаан/);
assert.match(context.card(mixed,true),/>100 ₮</);
