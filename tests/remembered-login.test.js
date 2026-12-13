const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const source=fs.readFileSync('remembered-login.js','utf8');
function setup(storage){
  const fields={loginPhone:{value:''},rememberMe:{},rememberPassword:{}};
  const calls=[];
  const c={document:{getElementById:id=>fields[id]},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},navigator:{credentials:{store:async item=>calls.push(item)}},PasswordCredential:class {constructor(data){Object.assign(this,data)}}};
  c.window=c;vm.runInNewContext(source,c);
  return {fields,calls,api:c.__nayadRememberLogin};
}
for(const name of [true,false])for(const password of [true,false]){
  test('remember name '+name+' and password '+password,()=>{
    const key='NAYAD_REMEMBERED_LOGIN',storage=new Map([[key,'{"username":"previous"}']]);
    const first=setup(storage);first.api.restore();
    assert.equal(first.fields.loginPhone.value,'previous');
    first.api.success('phone','private-secret',name,password);
    const next=setup(storage);next.api.restore();
    assert.equal(next.fields.loginPhone.value,name?'phone':'');
    assert.equal(next.fields.rememberMe.checked,name);
    assert.equal(next.fields.rememberPassword.checked,password);
    assert.equal(first.calls.length,password?1:0);
    assert(!storage.get(key).includes('private-secret'));
  });
}
