const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

const source=fs.readFileSync(path.join(__dirname,'..','index.html'),'utf8');
const login=source.match(/async function phoneLogin\(\)\{[\s\S]*?\n\}\nasync function registerUser/)?.[0]||'';

assert.match(source,/@supabase\/supabase-js@2\.105\.0\/dist\/umd\/supabase\.js/,'the passkey-capable Supabase client must be pinned');
assert.match(source,/experimental:\{passkey:true\}/,'the experimental passkey API must be explicitly enabled');
assert.doesNotMatch(source,/id="faceIdLogin"/);
assert.match(source,/const FACE_ID_LOGIN_AVAILABLE=false/);
assert.match(source,/function faceIdEnabled\(\)\{return FACE_ID_LOGIN_AVAILABLE&&/);
assert.match(source,/faceChoice=FACE_ID_LOGIN_AVAILABLE&&/);
assert.doesNotMatch(source,/FACE ID-ААР НЭВТРЭХ/,'a second Face ID login button must not be added');
assert.match(source,/async function registerRequestedFaceId\(\)[\s\S]*sb\.auth\.registerPasskey\(\)/,'verified login must be able to enroll the passkey');
assert.match(login,/faceChoice&&faceIdEnabled\(\)/,'only a previously enrolled checked device may skip password entry');
assert.match(login,/sb\.auth\.signInWithPasskey\(\)/,'the existing yellow login button must invoke Face ID for enrolled devices');
assert.match(login,/\/functions\/v1\/phone-login[\s\S]*sb\.auth\.signInWithPassword\(\{email:result\.email,password\}\)/,'phone login must require the password before Face ID enrollment');
assert.match(login,/if\(!usingFaceId\)\{if\(faceChoice\)enrollment=await registerRequestedFaceId\(\)/,'Face ID enrollment must happen only after password authentication succeeds');
assert.match(source,/showAuthMode\("login"\);syncFaceIdChoice\(\)/,'the checkbox must restore the local Face ID preference on logout');
assert.match(source,/let faceIdUnlockRequired=faceIdEnabled\(\),faceIdUnlocking=false,faceIdBackgrounded=false/,'an enrolled device must start in the locked state');
assert.match(source,/else if\(session&&faceIdEnabled\(\)\)\{faceIdUnlockRequired=true;profileFromUser\(null\);await showLoginScreen\(\)\}/,'a restored session must remain hidden behind Face ID');
assert.match(source,/if\(faceIdUnlockRequired\)/,'auth refresh events must not bypass the Face ID lock');
assert.match(source,/document\.addEventListener\("visibilitychange"[\s\S]*faceIdBackgrounded=true[\s\S]*requestFaceIdLock\(\)/,'returning from the background must lock visible business data');
assert.match(source,/window\.addEventListener\("pageshow",event=>\{if\(event\.persisted\)requestFaceIdLock\(\)\}\)/,'restoring from the browser back-forward cache must lock the app');
assert.doesNotMatch(source,/service_role|secret[_-]?key/i,'the browser must not contain privileged Supabase credentials');

console.log('passkey-login: PASS — biometric entry and relock are disabled');
