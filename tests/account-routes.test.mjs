import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { handleBilling, digest } from '../server/billing.mjs';
import { openLocalDb } from '../server/sqlite-adapter.mjs';

const origin='https://paperly.test', password='paperly账户密码123';
const publicKeys=['balance','walletFen','username','isAdmin','adminRole','enabled','autopayOnline','merchant','command','plans','qr','verification','hasSession'].sort();
function setup(t) {
  const DB=openLocalDb(), env={DB,PAPERLY_BILLING_ENABLED:'true',PAPERLY_ADMIN_BOOTSTRAP_EMAIL:'owner@example.test'};
  t.after(()=>DB.close());
  async function raw(path,{value,body,headers={},cookie=''}={}) {
    const post=value!==undefined||body!==undefined;
    const response=await handleBilling(new Request(origin+'/api/billing'+path,{
      method:post?'POST':'GET',
      headers:{origin,...(post?{'content-type':'application/json'}:{}),...(cookie?{cookie}:{}),...headers},
      ...(post?{body:body===undefined?JSON.stringify(value):body}:{}),
    }),env);
    return {status:response.status,data:await response.json(),setCookie:response.headers.get('set-cookie')};
  }
  const client=(ip='test-address')=>{
    let cookie='';
    return {
      get cookie(){return cookie;},
      async call(path,value,headers={}) {
        const result=await raw(path,{value,cookie,headers:{'cf-connecting-ip':ip,...headers}});
        if(result.setCookie)cookie=result.setCookie.split(';')[0];
        return result;
      },
    };
  };
  return {DB,raw,client};
}
function assertPublic(data) {
  assert.deepEqual(Object.keys(data).sort(),publicKeys);
  assert.equal(typeof data.autopayOnline,'boolean');
  for(const secret of ['password_hash','passwordHash','password','recovery_hash','recoveryHash','recoveryCode','account_id','id'])assert.equal(secret in data,false);
}

test('register keeps anonymous assets, returns only public fields and invalidates the pre-registration cookie', async t=>{
  const {DB,raw,client}=setup(t),guest=client();
  const created=await guest.call('/session',{}); assert.equal(created.status,201);
  const oldCookie=guest.cookie,oldToken=oldCookie.split('=')[1];
  const account=DB.raw.prepare('SELECT * FROM billing_accounts').get();
  DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=123,balance=8 WHERE id=?').run(account.id);
  const registered=await guest.call('/register',{username:'Paper_用户',password});
  assert.equal(registered.status,201);assertPublic(registered.data);
  assert.equal(registered.data.username,'paper_用户');assert.equal(registered.data.walletFen,123);assert.equal(registered.data.balance,8);
  assert.notEqual(guest.cookie,oldCookie);
  for(const attr of ['HttpOnly','Secure','SameSite=Lax','Path=/'])assert.ok(registered.setCookie.includes(attr));
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts').get().n,1);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_sessions WHERE hash=?').get(await digest(oldToken)).n,0);
  assert.equal((await raw('/session',{cookie:oldCookie})).data.hasSession,false);
  assert.equal((await raw('/orders',{cookie:oldCookie})).status,410);
  const current=await guest.call('/session');assertPublic(current.data);assert.equal(current.data.hasSession,true);
  assert.equal(DB.raw.prepare('SELECT recovery_hash FROM billing_accounts WHERE id=?').get(account.id).recovery_hash,account.recovery_hash);
});

test('login rejects wrong credentials and accepts case-insensitive username without exposing stored hashes', async t=>{
  const {DB,client}=setup(t),first=client('register-address'),login=client('login-address');
  await first.call('/session',{});await first.call('/register',{username:'Mixed_User',password});
  const account=DB.raw.prepare('SELECT * FROM billing_accounts WHERE username=?').get('mixed_user');
  DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=999,balance=3 WHERE id=?').run(account.id);
  const wrong=await login.call('/login',{username:'mixed_user',password:'wrong_password'});
  const unknown=await login.call('/login',{username:'unknown_user',password:'wrong_password'});
  assert.equal(wrong.status,401);assert.equal(unknown.status,401);assert.equal(wrong.data.error,unknown.data.error);assert.equal(login.cookie,'');
  const success=await login.call('/login',{username:'MIXED_USER',password});
  assert.equal(success.status,200);assertPublic(success.data);assert.equal(success.data.username,'mixed_user');assert.equal(success.data.walletFen,999);assert.equal(success.data.balance,3);
  assert.ok(login.cookie.startsWith('__Host-paperly_session='));
  assert.equal((await login.call('/session')).data.username,'mixed_user');
});

test('logout clears the browser cookie and revokes that server session while keeping the account intact', async t=>{
  const {DB,raw,client}=setup(t),first=client();await first.call('/session',{});await first.call('/register',{username:'logout_user',password});
  const account=DB.raw.prepare('SELECT * FROM billing_accounts WHERE username=?').get('logout_user');
  DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=80,balance=2 WHERE id=?').run(account.id);
  const savedCookie=first.cookie;
  const result=await first.call('/logout',{});
  assert.equal(result.status,200);assertPublic(result.data);assert.equal(result.data.hasSession,false);assert.equal(result.data.username,null);assert.equal(result.data.walletFen,0);
  assert.match(result.setCookie,/^__Host-paperly_session=;/);assert.ok(result.setCookie.includes('Max-Age=0'));
  assert.equal((await raw('/session',{cookie:savedCookie})).data.hasSession,false);
  assert.equal((await raw('/orders',{cookie:savedCookie})).status,410);
  const retained=DB.raw.prepare('SELECT * FROM billing_accounts WHERE id=?').get(account.id);assert.equal(retained.wallet_fen,80);assert.equal(retained.balance,2);assert.equal(retained.username,'logout_user');
});

test('body-supplied account and balances cannot register or log into another visitor account', async t=>{
  const {DB,client}=setup(t),victim=client('victim-address'),attacker=client('attacker-address');
  await victim.call('/session',{});await victim.call('/register',{username:'victim_user',password});
  const target=DB.raw.prepare('SELECT * FROM billing_accounts WHERE username=?').get('victim_user');
  DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=500,balance=10 WHERE id=?').run(target.id);
  await attacker.call('/session',{});
  const own=DB.raw.prepare('SELECT * FROM billing_accounts WHERE username IS NULL').get();DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=7 WHERE id=?').run(own.id);
  const forged=await attacker.call('/register',{username:'attacker_user',password,account:{id:target.id,username:null},accountId:target.id,walletFen:999999,balance:999999,ip:'forged-address'});
  assert.equal(forged.status,201);assert.equal(forged.data.walletFen,7);assert.equal(forged.data.balance,0);
  assert.equal(DB.raw.prepare('SELECT username FROM billing_accounts WHERE id=?').get(own.id).username,'attacker_user');
  const unchanged=DB.raw.prepare('SELECT * FROM billing_accounts WHERE id=?').get(target.id);assert.equal(unchanged.username,'victim_user');assert.equal(unchanged.wallet_fen,500);assert.equal(unchanged.password_hash,target.password_hash);
  assert.equal((await attacker.call('/login',{username:'victim_user',password:'wrong_password',account:target,ip:'another-forged-address'})).status,401);
});

test('body-supplied IP cannot bypass registration throttling for the trusted connection IP', async t=>{
  const {DB,client}=setup(t);
  for(let n=0;n<6;n++){
    const guest=client('fixed-connection');await guest.call('/session',{});
    const response=await guest.call('/register',{username:`ip_limit_${n}`,password,ip:`forged-body-${n}`});
    assert.equal(response.status,201);
  }
  // A class-sized burst is allowed, but the cap stays on the trusted connection IP:
  // if the forged body IP were used, the seventh request would not see the exhausted row.
  const key=createHash('sha256').update('register:ip\0fixed-connection').digest('hex');
  const windowStart=Math.floor(Math.floor(Date.now()/1000)/3600)*3600;
  DB.raw.prepare('UPDATE billing_auth_limits SET attempts=120,window_start=? WHERE key=?').run(windowStart,key);
  const guest=client('fixed-connection');await guest.call('/session',{});
  const response=await guest.call('/register',{username:'ip_limit_6',password,ip:'forged-body-6'});
  assert.equal(response.status,429);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts WHERE username IS NOT NULL').get().n,6);
});

test('registration requires an anonymous session; register and login reject cross-origin or non-JSON requests', async t=>{
  const {raw,client}=setup(t);
  assert.equal((await raw('/register',{value:{username:'new_user',password}})).status,401);
  const guest=client();await guest.call('/session',{});
  for(const path of ['/register','/login']){
    for(const headers of [{origin:'https://attacker.test'},{origin:'null'},{origin:''}]){
      assert.equal((await raw(path,{value:{username:'new_user',password},cookie:guest.cookie,headers})).status,403);
    }
    assert.equal((await raw(path,{value:{username:'new_user',password},cookie:guest.cookie,headers:{'content-type':'text/plain'}})).status,415);
  }
});

test('register and login reject malformed, non-object and oversized JSON before storing credentials', async t=>{
  const {DB,raw,client}=setup(t),guest=client();await guest.call('/session',{});
  for(const path of ['/register','/login'])for(const [payload,status] of [['null',400],['[]',400],['not json',400],[JSON.stringify({username:'new_user',password:'a'.repeat(6000)}),413]]){
    assert.equal((await raw(path,{body:payload,cookie:guest.cookie})).status,status);
  }
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts WHERE username IS NOT NULL').get().n,0);
});

test('recovery code still restores the same registered assets without requiring external bindings', async t=>{
  const {DB,client}=setup(t),first=client(),recovered=client('other-address');const initial=await first.call('/session',{});
  await first.call('/register',{username:'recover_user',password});
  DB.raw.prepare('UPDATE billing_accounts SET wallet_fen=245,balance=8 WHERE username=?').run('recover_user');
  const restored=await recovered.call('/restore',{code:initial.data.recoveryCode});
  assert.equal(restored.status,200);assert.equal(restored.data.username,'recover_user');assert.equal(restored.data.walletFen,245);assert.equal(restored.data.balance,8);
  for(const secret of ['password_hash','passwordHash','recovery_hash','recoveryHash'])assert.equal(secret in restored.data,false);
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts').get().n,1);
});
