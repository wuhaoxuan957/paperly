import test from 'node:test';
import assert from 'node:assert/strict';
import {createNodeServer} from '../server/node-server.mjs';
import {openDatabase} from '../server/sqlite-store.mjs';
import {digest,handleBilling} from '../server/billing.mjs';

const origin='https://paperly.test';

async function fixture(t){
  const DB=openDatabase();
  const token='a'.repeat(48),id=crypto.randomUUID();
  DB.raw.prepare('INSERT INTO billing_accounts(id,recovery_hash,username,password_hash,balance,wallet_fen,created_at) VALUES (?,?,?,?,7,123,1)').run(id,'b'.repeat(64),'free_tester','test-only');
  DB.raw.prepare('INSERT INTO billing_sessions(hash,account_id,expires_at) VALUES (?,?,?)').run(await digest(token),id,Math.floor(Date.now()/1000)+1000);
  const app=createNodeServer({database:DB,publicOrigin:origin,readOnly:false});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const local='http://127.0.0.1:'+app.server.address().port;
  const cookie='__Host-paperly_session='+token;
  const call=(path,data,headers={})=>fetch(local+path,{
    method:data===undefined?'GET':'POST',
    headers:{origin,'content-type':'application/json',...headers},
    ...(data===undefined?{}:{body:JSON.stringify(data)}),
  });
  t.after(async()=>{await app.close();DB.close();});
  return {DB,app,local,cookie,call,id};
}

test('every paid API is retired; no old or cached client can create a charge',async t=>{
  const f=await fixture(t);
  const before=f.DB.raw.prepare('SELECT COUNT(*) AS n FROM billing_orders').get().n;
  const retired=[
    ['/api/billing/direct-recharge/open',{username:'free_tester',amount:'0.70'}],
    ['/api/billing/recharges',{amount:'0.70'}],
    ['/api/billing/purchases',{planId:'trial',requestId:'old-request'}],
    ['/api/billing/admin/autopay/config',{enabled:true}],
    ['/api/billing/admin/review/preview',{records:[]}],
    [`/api/billing/admin/users/${f.id}/credits`,{balance:10}],
  ];
  for(const [path,value] of retired){
    const response=await f.call(path,value,{cookie:f.cookie});
    assert.equal(response.status,410,path);
    const data=await response.json();
    assert.match(data.error,/取消所有付款功能/);
  }
  for(const path of ['/api/billing/orders','/api/billing/purchases','/api/billing/admin/autopay','/api/billing/admin/orders']){
    const response=await f.call(path,undefined,{cookie:f.cookie});
    assert.equal(response.status,410,path);
  }
  const orderCall=await f.call(`/api/billing/orders/${crypto.randomUUID()}/claim`,{transaction:'420000000000000001'},{cookie:f.cookie});
  assert.equal(orderCall.status,410);
  const notify=await handleBilling(new Request(origin+'/api/billing/autopay/notify',{
    method:'POST',
    headers:{origin,'content-type':'application/json','x-paperly-signature':'old-helper'},
    body:JSON.stringify({fen:70,dryRun:true}),
  }),f.app.env);
  assert.equal(notify.status,410);
  const after=f.DB.raw.prepare('SELECT COUNT(*) AS n FROM billing_orders').get().n;
  assert.equal(after,before);
});

test('old cached clients still export free: entitlement and consume are free pass-throughs',async t=>{
  const f=await fixture(t);
  const before=f.DB.raw.prepare('SELECT balance,wallet_fen FROM billing_accounts WHERE id=?').get(f.id);
  const entitlement=await f.call('/api/billing/entitlement?hash='+await digest('free test'),undefined,{cookie:f.cookie});
  assert.equal(entitlement.status,200);
  assert.deepEqual({...await entitlement.json()},{free:true,alreadyPaid:true,isAdmin:false,balance:1,walletFen:0,enabled:false});
  for(const hash of ['first','second','third']){
    const consumed=await f.call('/api/billing/exports/consume',{hash:await digest(hash)},{cookie:f.cookie});
    assert.equal(consumed.status,200);
    assert.equal((await consumed.json()).charged,false);
  }
  const after=f.DB.raw.prepare('SELECT balance,wallet_fen FROM billing_accounts WHERE id=?').get(f.id);
  assert.deepEqual({...after},{...before});
  assert.equal(f.DB.raw.prepare('SELECT COUNT(*) AS n FROM billing_exports').get().n,0);
});

test('the public page is free and the personal support popup and QR stay out of the main repository',async t=>{
  const f=await fixture(t);
  const response=await f.call('/');
  assert.equal(response.status,200);
  const html=await response.text();
  assert.match(html,/完全免费 · 不限次数/);
  assert.match(html,/全部功能免费，编辑和导出无需登录/);
  assert.doesNotMatch(html,/♥|支持主包/);
  assert.doesNotMatch(html,/supportGate|supportGateTitle|supportBtn|support-qr\.png/);
  assert.doesNotMatch(html,/支持主包|一定要看|套餐原本是 0\.7 元两次|至少 500 块钱|不想让我的心血被埋没|没有营业执照/);
  assert.doesNotMatch(html,/creditBalance/);
  assert.doesNotMatch(html,/查询导出额度/);
  assert.doesNotMatch(html,/用户与收款管理后台/);
  assert.ok(html.includes('account.css'));
  const qr=await f.call('/assets/support/support-qr.png');
  assert.equal(qr.status,404);
  const css=await f.call('/account.css');
  assert.equal(css.status,200);
  assert.doesNotMatch(await css.text(),/support-gate|support-gate-qr|support-entry/);
});

test('the client and admin no longer expose recharge, purchase or payment-review UI',async t=>{
  const f=await fixture(t);
  const admin=await f.call('/admin');
  assert.equal(admin.status,200);
  const adminHtml=await admin.text();
  assert.match(adminHtml,/用户与建议管理后台/);
  assert.doesNotMatch(adminHtml,/付款核实/);
  assert.doesNotMatch(adminHtml,/adminPaymentReview/);
  assert.doesNotMatch(adminHtml,/设置次数与余额/);
  assert.doesNotMatch(adminHtml,/adminAutopayPanel/);

  const billing=await f.call('/billing-client.mjs');
  assert.equal(billing.status,200);
  const billingSource=await billing.text();
  for(const term of ['showRecharge','showDirectScan','showDirectUniqueScan','PAYMENT_URL','direct-recharge','renderAutoPayAdminCard','showHistory','showRestore']){
    assert.equal(billingSource.includes(term),false,term);
  }
  const app=await f.call('/app.mjs');
  const appSource=await app.text();
  assert.equal(appSource.includes('billing.ensure'),false);
  assert.equal(appSource.includes('billing.consume'),false);
  assert.equal(appSource.includes('contentHash'),false);
  assert.equal(appSource.includes('supportGate'),false);
  assert.equal(appSource.includes('支持主包'),false);
  assert.equal(appSource.includes('support-qr.png'),false);
});

test('normal account registration and suggestions still work without any payment',async t=>{
  const f=await fixture(t);
  const guest=await fetch(f.local+'/api/billing/session',{method:'POST',headers:{origin,'content-type':'application/json'},body:'{}'});
  assert.equal(guest.status,201);
  const cookie=guest.headers.get('set-cookie').split(';')[0];
  const register=await fetch(f.local+'/api/billing/register',{
    method:'POST',
    headers:{origin,'content-type':'application/json',cookie},
    body:JSON.stringify({username:'free_new_user',password:'paperly-free-password-123'}),
  });
  assert.equal(register.status,201);
  const suggestion=await f.call('/api/billing/suggestions',{content:'免费后使用很顺畅',contact:'',page:'/'});
  assert.equal(suggestion.status,201);
});
