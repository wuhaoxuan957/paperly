import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {createNodeServer} from '../server/node-server.mjs';
import {openDatabase} from '../server/sqlite-store.mjs';
import {digest,hmacSha256Hex} from '../server/billing.mjs';
import {createPublicSecurity,PublicError} from '../server/public-security.mjs';
const origin='https://paperly.test';
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
async function fixture(t){
  const DB=openDatabase();let calls=0;
  const ai={status:()=>({enabled:true,provider:'test',model:'test'}),async recognize(){calls++;return {blocks:[{kind:'text',text:'测试'}]};}};
  const token='a'.repeat(48),id=crypto.randomUUID();
  DB.raw.prepare('INSERT INTO billing_accounts(id,recovery_hash,username,password_hash,balance,wallet_fen,created_at) VALUES (?,?,?,?,0,0,1)').run(id,'b'.repeat(64),'test_user','test-only');
  DB.raw.prepare('INSERT INTO billing_sessions(hash,account_id,expires_at) VALUES (?,?,?)').run(await digest(token),id,Math.floor(Date.now()/1000)+1000);
  const app=createNodeServer({database:DB,publicOrigin:origin,readOnly:false,ai,accountDaily:2,siteDaily:10});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  const local='http://127.0.0.1:'+app.server.address().port;
  const cookie='__Host-paperly_session='+token;
  const call=(path,data,headers={})=>fetch(local+path,{method:data===undefined?'GET':'POST',headers:{origin,'content-type':'application/json',...headers},...(data===undefined?{}:{body:JSON.stringify(data)})});
  t.after(async()=>{await app.close();DB.close();});
  return {DB,ai,app,local,cookie,call,get calls(){return calls;}};
}
test('public AI requires a registered session and exact same-origin JSON; status contains no key',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/api/ai/recognize',{image})).status,401);
  assert.equal((await f.call('/api/ai/recognize',{image},{cookie:f.cookie,origin:'https://evil.test'})).status,403);
  assert.equal((await f.call('/api/ai/recognize',{image},{cookie:f.cookie,'content-type':'text/plain'})).status,415);
  const status=await f.call('/api/ai/status');assert.equal(status.status,200);const data=await status.json();assert.equal(data.requiresLogin,true);assert.equal(data.doubao.enabled,false);assert.ok(!JSON.stringify(data).includes('apiKey'));
  assert.equal(f.calls,0);
});
test('bad image and injected upstream settings never reach a provider; daily quotas survive service recreation',async t=>{
  const f=await fixture(t),headers={cookie:f.cookie};
  assert.equal((await f.call('/api/ai/recognize',{image:'data:image/png;base64,YmFk' },headers)).status,400);
  assert.equal((await f.call('/api/ai/recognize',{image,baseUrl:'http://169.254.169.254/'},headers)).status,400);
  assert.equal(f.calls,0);
  assert.equal((await f.call('/api/ai/recognize',{image},headers)).status,200);
  assert.equal((await f.call('/api/ai/recognize',{image},headers)).status,200);
  assert.equal((await f.call('/api/ai/recognize',{image},headers)).status,429);assert.equal(f.calls,2);
  const recreated=createPublicSecurity({DB:f.DB,ai:f.ai,readOnly:false,accountDaily:2,siteDaily:10});
  const req=new Request(origin+'/api/ai/recognize',{method:'POST',headers:{...headers,origin,'content-type':'application/json'},body:JSON.stringify({image})});
  const identity=await recreated.preflight(req);
  await assert.rejects(recreated.handle(req,identity),e=>e instanceof PublicError&&e.status===429);
});
test('forged identity and IP headers cannot bypass admin or recovery throttling',async t=>{
  const f=await fixture(t);
  assert.equal((await f.call('/api/billing/admin/overview',undefined,{'oai-authenticated-user-id':'owner','cf-connecting-ip':'1.2.3.4'})).status,401);
  for(let i=0;i<10;i++)assert.equal((await f.call('/api/billing/restore',{code:'c'.repeat(48)},{'x-forwarded-for':'192.0.2.'+i,'x-real-ip':'192.0.2.'+i})).status,404);
  assert.equal((await f.call('/api/billing/restore',{code:'c'.repeat(48)},{'cf-connecting-ip':'8.8.8.8'})).status,429);
  assert.ok(f.DB.raw.prepare('SELECT key FROM public_request_limits').all().every(x=>/^[a-f0-9]{64}$/.test(x.key)));
});
test('chunked oversized requests stop at the body limit and return 413',async t=>{
  const f=await fixture(t);
  const status=await new Promise((resolve,reject)=>{
    const req=http.request(f.local+'/api/billing/login',{method:'POST',headers:{origin,'content-type':'application/json','transfer-encoding':'chunked'}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
    req.on('error',reject);req.write(Buffer.alloc(9000,97));req.end();
  });assert.equal(status,413);
});
test('documents have browser protection headers and private deployment helpers cannot be fetched',async t=>{
  const f=await fixture(t),r=await fetch(f.local+'/');
  assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/frame-ancestors 'none'/);assert.equal(r.headers.get('cross-origin-embedder-policy'),'require-corp');assert.equal(r.headers.get('x-frame-options'),'DENY');
  const html=await r.text();
  assert.match(html,/鲁ICP备2026077871号-1/);
  assert.match(html,/quickLoginBtn/);
  assert.match(html,/quickRegisterBtn/);
  for(const url of ['/server/ai-vision.mjs','/config/deepseek-key.dpapi','/deployment/Enable-Paperly-SSH.ps1','/.env'])assert.equal((await fetch(f.local+url)).status,404);
});

test('suggestion box accepts anonymous suggestions and admin can view, mark handled and delete them', async t => {
  const DB = openDatabase();
  const app = createNodeServer({ database: DB, publicOrigin: origin, readOnly: false, billingEnabled: true, adminUsername: 'paperly_admin' });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const local = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => { await app.close(); DB.close(); });

  const makeClient = () => {
    let ck = '';
    return {
      get cookie() { return ck; },
      async api(route, bodyObj, headers = {}) {
        const res = await fetch(local + '/api/billing' + route, {
          method: bodyObj === undefined ? 'GET' : 'POST',
          headers: { origin, ...(ck ? { cookie: ck } : {}), ...(bodyObj !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
          ...(bodyObj !== undefined ? { body: JSON.stringify(bodyObj) } : {}),
        });
        const setCk = res.headers.get('set-cookie');
        if (setCk) ck = setCk.split(';')[0];
        return { status: res.status, data: await res.json() };
      },
    };
  };

  const anonymous = makeClient();
  const empty = await anonymous.api('/suggestions', { content: ' ' });
  assert.equal(empty.status, 400);
  const submitted = await anonymous.api('/suggestions', { content: '希望增加夜间模式，并支持导出长图。', contact: 'wx: test_contact', page: '/' });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.data));
  assert.match(submitted.data.id, /^[a-f0-9-]{36}$/);
  const suggestionId = submitted.data.id;

  const admin = makeClient();
  await admin.api('/session', {});
  const registered = await admin.api('/register', { username: 'paperly_admin', password: 'admin_suggest_pwd_123' });
  assert.equal(registered.status, 201, JSON.stringify(registered.data));

  const listed = await admin.api('/admin/suggestions');
  assert.equal(listed.status, 200, JSON.stringify(listed.data));
  const found = listed.data.suggestions.find(s => s.id === suggestionId);
  assert.ok(found, 'admin must see the submitted suggestion');
  assert.equal(found.content, '希望增加夜间模式，并支持导出长图。');
  assert.equal(found.contact, 'wx: test_contact');
  assert.equal(found.status, 'new');
  assert.equal(found.username, null);

  const handled = await admin.api(`/admin/suggestions/${suggestionId}/handled`, { handled: true });
  assert.equal(handled.status, 200, JSON.stringify(handled.data));
  assert.equal(handled.data.status, 'done');
  const handledList = await admin.api('/admin/suggestions');
  assert.equal(handledList.data.suggestions.find(s => s.id === suggestionId).status, 'done');

  const deleted = await admin.api(`/admin/suggestions/${suggestionId}/delete`, { confirmed: true });
  assert.equal(deleted.status, 200, JSON.stringify(deleted.data));
  const finalList = await admin.api('/admin/suggestions');
  assert.ok(!finalList.data.suggestions.some(s => s.id === suggestionId), 'deleted suggestion must disappear');
});
