const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const source=fs.readFileSync(path.join(__dirname,'..','contact-types.js'),'utf8');
const indexSource=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
assert.doesNotMatch(`${source}\n${indexSource}`,/ХТ(?:-|\s|$)/,'user-facing code must spell out худалдааны төлөөлөгч');
let sheetHtml='';
const values={};
const data={companies:[],payments:[]};
const contactListNode={innerHTML:''};
const contactFilterMenuNode={hidden:false,classList:{add(name){if(name==='hide')contactFilterMenuNode.hidden=true;},contains(name){return name==='hide'&&contactFilterMenuNode.hidden;},toggle(name,force){if(name==='hide')contactFilterMenuNode.hidden=Boolean(force);}}};
const contactFilterToggleNode={attributes:{},setAttribute(name,value){this.attributes[name]=value;}};
const classNode=()=>{const names=new Set();return {classList:{add:name=>names.add(name),contains:name=>names.has(name),toggle(name,force){if(force===undefined){if(names.has(name))names.delete(name);else names.add(name);}else if(force)names.add(name);else names.delete(name);return names.has(name);}}};};
const modalNode=classNode(),sheetNode=classNode();
const typeButtons=['person','organization'].map(type=>{
  const button={dataset:{contactType:type},selected:false,attributes:{}};
  button.classList={toggle(name,value){if(name==='selected')button.selected=Boolean(value);}};
  button.setAttribute=(name,value)=>{button.attributes[name]=value;};
  return button;
});
const context={
  console,document:{
    head:{appendChild(){}},
    getElementById:id=>id==='nayadContactTypeStyle'?null:id==='contactUnifiedList'?contactListNode:id==='contactFilterMenu'?contactFilterMenuNode:id==='contactFilterToggle'?contactFilterToggleNode:id==='modal'?modalNode:id==='sheet'?sheetNode:{value:values[id]||''},
    createElement:()=>({id:'',textContent:'',appendChild(){}}),
    querySelectorAll:selector=>selector==='.contactTypeOption'?typeButtons:[]
  },
  setTimeout:()=>1,
  window:null,
  data,
  sheet:html=>{sheetHtml=html},
  closeSheet(){},
  toast(){},
  save(){},
  render(){},
  sync(){},
  money:n=>`${n} ₮`,
  tel:()=>'<span>—</span>',
  escapeHtml:value=>String(value??''),
  bankSelect:(id,label,value='')=>`<div data-bank="${id}">${label}:${value}</div>`,
  bankAccountField:(id,value='')=>`<input id="${id}" value="${value}">`,
  v:id=>values[id]||''
};
context.window=context;
context.window.__nayadActiveStore={
  id:'completed-store',role:'owner',operation_role:'buyer',business_type:'Эмийн сан',
  registration_completed_at:'2026-09-11T00:00:00Z'
};
vm.createContext(context);
vm.runInContext(source,context,{filename:'contact-types.js'});

context.showContactTypePicker();
assert.match(sheetHtml,/Хувь хүн/);
assert.match(sheetHtml,/Байгууллага/);
assert.match(sheetHtml,/contactTypeOption/);
assert.match(sheetHtml,/contactTypeIcon/);
assert.doesNotMatch(sheetHtml,/Хувийн харилцагч/);
assert.doesNotMatch(sheetHtml,/Дэлгүүр, компани/);
assert.match(source,/\.contactTypeOption\{appearance:none;background:transparent;border:0/);
context.selectContactType('person');
assert.equal(typeButtons[0].selected,true);
assert.equal(typeButtons[0].attributes['aria-pressed'],'true');
assert.equal(typeButtons[1].selected,false);
assert.match(source,/\.contactTypeOption\.selected \.contactTypeIcon/);

context.showContactForm('person');
assert.match(sheetHtml,/Хувь хүн бүртгэх/);
assert.match(sheetHtml,/Нэмэлт тэмдэглэл/);
assert.doesNotMatch(sheetHtml,/Регистр/);
assert.match(sheetHtml,/Данс эзэмшигчийн нэр/);

context.showContactForm('organization');
assert.match(sheetHtml,/Байгууллага бүртгэх/);
assert.match(sheetHtml,/Нэр 1/);
assert.match(sheetHtml,/Утасны дугаар 1/);
assert.match(sheetHtml,/Нэр 2/);
assert.match(sheetHtml,/Утасны дугаар 2/);
assert.doesNotMatch(sheetHtml,/<label for="newPhone">Утас \*<\/label>/,'organization form must remove the duplicate general phone field');
assert.match(sheetHtml,/<input id="newPhone" type="hidden"/,'legacy organization phone data must remain preservable');
assert.match(sheetHtml,/Ногоон залгах товчоор бүртгэсэн дугааруудаас сонгож залгана/);
assert.doesNotMatch(sheetHtml,/Регистр/);

context.showContactForm('organization',{id:99,name:'Эра жимс',contactType:'organization',phone:'70001122',logoPath:'store/logo.png',logoUrl:'https://example.test/logo.png'});
assert.match(sheetHtml,/Харилцагчийн мэдээлэл засах/);
assert.match(sheetHtml,/<input id="ePhone" type="hidden" value="70001122">/,'editing must preserve the hidden legacy organization phone');
assert.match(sheetHtml,/contactEditTypePicker/,'edit form must show person and organization icon choices');
assert.match(sheetHtml,/changeEditContactType\('person'\)/);
assert.match(sheetHtml,/changeEditContactType\('organization'\)/);
assert.match(sheetHtml,/Байгууллагын лого/);
assert.match(sheetHtml,/Лого солих/);
assert.match(sheetHtml,/https:\/\/example\.test\/logo\.png/);
context.showContactForm('person',{id:100,name:'Бат',contactType:'person'});
assert.match(sheetHtml,/contactEditTypePicker/);
assert.doesNotMatch(sheetHtml,/Байгууллагын лого/,'person edit must keep the person icon without an organization logo field');

const card=vm.runInContext('card({id:1,name:"Бат",contactType:"person",invoices:[],debt:0})',context);
assert.match(card,/Хувь хүн/);
assert.match(card,/<svg/);
const orgCard=vm.runInContext('card({id:2,name:"MCS",contactType:"organization",invoices:[],debt:0})',context);
assert.match(orgCard,/Байгууллага/);
const logoCard=vm.runInContext('card({id:7,name:"Logo org",contactType:"organization",logoUrl:"https:\/\/example.test\/logo.png",invoices:[],debt:0})',context);
assert.match(logoCard,/class="contactAvatar organization hasLogo"/);
assert.match(logoCard,/<img src="https:\/\/example\.test\/logo\.png"/);
const dueCard=vm.runInContext('card({id:4,name:"Due customer",contactType:"organization",invoices:[{id:"i1",no:"INV-2045",due_date:"2099-09-01",amount:1000,paid:0}],debt:1000},true)',context);
assert.doesNotMatch(dueCard,/INV-2045|Байгууллага|>Төлөх<\/button>/,'Home debt cards must omit invoice number, type text and pay button');
assert.match(dueCard,/Төлөх өдөр <time datetime="2099-09-01">2099\.09\.01<\/time>/,'future cards must always show their due date');
const overdueCard=vm.runInContext('card({id:6,name:"Overdue customer",contactType:"organization",invoices:[{id:"i2",date:"2000-01-01",due_date:"2000-01-31",amount:1000,paid:0}],debt:1000},true)',context);
assert.match(overdueCard,/color:#8B2B22"/,'overdue totals must use the approved dark red-brown');
assert.match(overdueCard,/homeDebtDue overdue">Хугацаа хэтэрсэн <time datetime="2000-01-31">2000\.01\.31<\/time>/,'overdue dates must be clearly labelled');
data.companies.push({id:3,name:'Minimal',contactType:'organization',phone:'99112233',director:'Бат',sales:'Сараа',directorPhone:'88112233',salesPhone:'77112233',status:'active',invoices:[],debt:0});
const companiesHtml=context.companies();
assert.match(companiesHtml,/contactListRow/);
assert.doesNotMatch(companiesHtml,/class="card"/);
assert.doesNotMatch(companiesHtml,/НЭГДСЭН ЖАГСААЛТ/);
assert.match(companiesHtml,/Нэр эсвэл утасны дугаараар хайх/);
assert.match(companiesHtml,/contactSearchRow/);
assert.match(companiesHtml,/contactFilterToggle/);
assert.match(companiesHtml,/contactFilterMenu hide/);
assert.match(companiesHtml,/data-contact-filter="person"/);
assert.match(companiesHtml,/data-contact-filter="organization"/);
assert.doesNotMatch(companiesHtml,/class="contactFilters"/,'type choices must live inside the anchored filter menu');
assert.match(companiesHtml,/contactListIdentity"><b>Minimal<\/b><span class="contactListDebt">0 ₮<\/span>/);
assert.match(companiesHtml,/showContactPhones\(3\)/);
context.showContactPhones(3);assert.match(sheetHtml,/Бат/);assert.match(sheetHtml,/Сараа/);assert.match(sheetHtml,/href="tel:88112233"/);assert.match(sheetHtml,/href="tel:77112233"/);assert.doesNotMatch(sheetHtml,/href="tel:99112233"/);
assert.doesNotMatch(companiesHtml,/href="tel:99112233"/,'organization call button must not fall back to the general phone');
assert.doesNotMatch(companiesHtml,/href="tel:77112233"/,'organization call button must not use phone number 2');
assert.doesNotMatch(companiesHtml,/contactListArrow|contactListBalance|Нийт үлдэгдэл/,'compact rows must show only the debt amount and call action');
assert.match(companiesHtml,/class="contactListTitleBlock"/,'store metadata must sit under the customer title');
assert.match(companiesHtml,/class="contactHeaderAddButton" onclick="addCompany\(\)" aria-label="Харилцагч нэмэх"/,'the header must expose the existing add-customer flow');
assert.doesNotMatch(companiesHtml,/contactAddButton|ХАРИЛЦАГЧ НЭМЭХ/,'the old bottom add button must be removed');
assert.match(source,/\.contactListHead\{[^}]*justify-content:space-between/,'the add button must stay at the right edge of the header');
assert.match(source,/\.contactHeaderAddButton\{[^}]*border-radius:50%[^}]*background:var\(--yellow\)/,'the header add control must be a yellow circle');
data.companies.push({id:5,name:'Missing phone 1',contactType:'organization',phone:'70001234',directorPhone:'',salesPhone:'70005678',status:'active',invoices:[],debt:0});
const missingPhoneHtml=context.companies();
assert.match(missingPhoneHtml,/showContactPhones\(5\)/,'the green call icon must remain visible when phone number 1 is missing');
assert.doesNotMatch(missingPhoneHtml,/href="tel:70001234"/,'a missing phone number 1 must not fall back to the legacy organization phone');
assert.doesNotMatch(missingPhoneHtml,/href="tel:70005678"/,'a missing phone number 1 must not fall back to phone number 2');
assert.doesNotMatch(source,/contactCallPlaceholder/,'missing phone rows must never hide the call icon');
context.showContactPhones(5);assert.match(sheetHtml,/href="tel:70005678"/);
context.showMissingContactPhone(5);
assert.match(sheetHtml,/Утасны дугаар 1 бүртгэгдээгүй/);
assert.match(sheetHtml,/Утасны дугаар 1-ийг оруулна уу/);
assert.match(sheetHtml,/openMissingContactEdit\(5\)/,'the warning must open the selected contact edit form directly');
assert.equal(modalNode.classList.contains('contactCallNoticeModal'),true);
assert.equal(sheetNode.classList.contains('contactCallNoticeSheet'),true);
context.openMissingContactEdit(5);
assert.match(sheetHtml,/id="eDirectorPhone"/);
assert.match(sheetHtml,/Утасны дугаар 1/);
assert.equal(modalNode.classList.contains('contactCallNoticeModal'),false);
assert.equal(sheetNode.classList.contains('contactCallNoticeSheet'),false);
data.companies.push({id:4,name:'Person',contactType:'person',phone:'+976 9900-2233',status:'active',invoices:[],debt:25});
context.setContactListFilter('person');
assert.match(contactListNode.innerHTML,/Person/);
assert.match(contactListNode.innerHTML,/showContactPhones\(4\)/);context.showContactPhones(4);assert.match(sheetHtml,/href="tel:\+97699002233"/);
assert.doesNotMatch(contactListNode.innerHTML,/Minimal/,'the anchored type filter must update the unified list');
assert.equal(contactFilterMenuNode.hidden,true);
assert.equal(contactFilterToggleNode.attributes['aria-expanded'],'false');
assert.match(source,/window\.filter=filterContacts/);
assert.match(source,/contact\.phone,contact\.directorPhone,contact\.salesPhone/,'search must include contact phone fields');
assert.match(source,/window\.setContactListFilter=setContactListFilter/);
assert.match(source,/\.contactCallButton\{[^}]*width:36px;height:36px;[^}]*background:#20A44B;color:#fff/,'call action must use the approved green circle and white icon');
assert.match(source,/if\(!event\.target\?\.closest\?\.\('\.contactSearchRow'\)\)closeContactFilterMenu/,'outside taps must close the contact dropdown');

for(const bankFields of [
  {bank:'',bankIban:'',bankAccount:'',bankAccountHolder:''},
  {bank:'',bankIban:'',bankAccount:'123456',bankAccountHolder:''},
  {bank:'ХААН банк',bankIban:'69000500',bankAccount:'123456',bankAccountHolder:'Holder'}
]){
  const contact={id:200+data.companies.length,name:'Optional '+data.companies.length,contactType:'organization',...bankFields,invoices:[]};
  data.companies.push(contact);
  context.editCompany(contact.id);
  values.eContactType='organization';values.eName=contact.name+' edited';
  values.eBank=bankFields.bank;values.eBankIban=bankFields.bankIban;
  values.eBankAccount=bankFields.bankAccount;values.eBankAccountHolder=bankFields.bankAccountHolder;
  values.ePaymentReference='Код 123';
  context.saveEdit();
  assert.equal(contact.paymentReference,'Код 123');
  context.editCompany(contact.id);

  assert.match(contact.name,/ edited$/,'editing must save with blank or partial bank information');
  for(const key of Object.keys(bankFields))assert.equal(contact[key],bankFields[key],'existing banking values are preserved');
}
console.log('contact-types: PASS — optional bank fields and contact controls work');

data.companies=[
  {id:1,name:'Яруу',contactType:'organization',directorPhone:'7711',debt:30,status:'inactive'},
  {id:2,name:'Амар',contactType:'organization',salesPhone:'7712',debt:10},
  {id:3,name:'Бат',contactType:'person',phone:'7713',debt:90}
];
context.setContactListFilter('organization');
context.filter('771');
for(const [order,first,last] of [['debt','Яруу','Амар'],['name-asc','Амар','Яруу'],['name-desc','Яруу','Амар']]){
  context.setContactListSort(order);
  const names=[...contactListNode.innerHTML.matchAll(/<b>(.*?)<\/b>/g)].map(match=>match[1]);
  assert.deepEqual(names,[first,last]);
}
