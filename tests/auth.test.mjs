import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { openLocalDb } from '../server/sqlite-adapter.mjs';
import { authenticateRegistration, authenticateLogin, normalizeUsername, AuthError } from '../server/auth.mjs';

const password = 'paperly测试密码123';
function setup(t) {
  const DB = openLocalDb(); t.after(() => DB.close());
  const account = (wallet=0, credits=0) => {
    const id=crypto.randomUUID();
    DB.raw.prepare('INSERT INTO billing_accounts (id,recovery_hash,wallet_fen,balance,created_at) VALUES (?,?,?,?,?)').run(id,crypto.randomUUID(),wallet,credits,Date.now());
    return DB.raw.prepare('SELECT * FROM billing_accounts WHERE id=?').get(id);
  };
  return { DB, account };
}
const fails = status => error => error instanceof AuthError && error.status===status;

test('username normalization supports Chinese and case-insensitive canonical registration', () => {
  assert.equal(normalizeUsername('  Paper_123  '), 'paper_123');
  assert.equal(normalizeUsername('Ｐａｐｅｒ123'), 'paper123');
  assert.equal(normalizeUsername('纸间用户'), '纸间用户');
  for (const value of ['ab','a b','ab@123','_'.repeat(25),null,123]) assert.equal(normalizeUsername(value), null);
});

test('registration attaches credentials to the anonymous account and preserves wallet, credits and recovery', async t => {
  const { DB, account } = setup(t), guest=account(123,8);
  const registered=await authenticateRegistration(DB,{username:'Paper_User',password,account:guest,ip:'test-ip'});
  assert.equal(registered.id,guest.id); assert.equal(registered.username,'paper_user');
  assert.equal(registered.wallet_fen,123); assert.equal(registered.balance,8); assert.equal(registered.recovery_hash,guest.recovery_hash);
  assert.match(registered.password_hash,/^pbkdf2-sha256\$100000\$[a-f0-9]{32}\$[a-f0-9]{64}$/);
  assert.ok(!registered.password_hash.includes(password));
  const logged=await authenticateLogin(DB,{username:'PAPER_USER',password,ip:'test-ip'});
  assert.equal(logged.id,guest.id); assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts').get().n,1);
  await assert.rejects(authenticateRegistration(DB,{username:'another',password,account:registered,ip:'test-ip'}),fails(409));
});

test('salts differ and incorrect or unknown credentials never expose account existence', async t => {
  const { DB, account }=setup(t);
  const first=await authenticateRegistration(DB,{username:'first_user',password,account:account(),ip:'a'});
  const second=await authenticateRegistration(DB,{username:'second_user',password,account:account(),ip:'b'});
  assert.notEqual(first.password_hash,second.password_hash);
  const messages=[];
  for (const username of ['first_user','unknown_user']) {
    try { await authenticateLogin(DB,{username,password:'incorrect123',ip:'c'}); assert.fail('must reject'); }
    catch(error) { assert.equal(error.status,401); messages.push(error.message); }
  }
  assert.equal(messages[0],messages[1]);
});

test('concurrent registration cannot attach two names or reuse a normalized username', async t => {
  const { DB, account }=setup(t), first=account(50,2), second=account(70,3);
  const results=await Promise.allSettled([
    authenticateRegistration(DB,{username:'Same_Name',password,account:first,ip:'a'}),
    authenticateRegistration(DB,{username:'same_name',password,account:second,ip:'b'}),
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(results.find(r=>r.status==='rejected').reason.status,409);
  const third=account();
  const together=await Promise.allSettled([
    authenticateRegistration(DB,{username:'third_one',password,account:third,ip:'c'}),
    authenticateRegistration(DB,{username:'third_two',password,account:third,ip:'d'}),
  ]);
  assert.equal(together.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(together.find(r=>r.status==='rejected').reason.status,409);
});

test('invalid usernames and passwords are rejected before storing credentials', async t => {
  const { DB, account }=setup(t), guest=account();
  for (const fields of [{username:'ab',password},{username:'valid_user',password:'short'},{username:'valid_user',password:'x'.repeat(73)},{username:'valid_user',password:12345678}]) {
    await assert.rejects(authenticateRegistration(DB,{...fields,account:guest,ip:'a'}),fails(400));
  }
  const unchanged=DB.raw.prepare('SELECT * FROM billing_accounts WHERE id=?').get(guest.id);
  assert.equal(unchanged.username,null); assert.equal(unchanged.password_hash,null);
  await assert.rejects(authenticateRegistration(DB,{username:'valid_user',password,ip:'a'}),fails(401));
});

test('durable login throttles follow the username across IPs and only store hashed identifiers', async t => {
  const { DB, account }=setup(t);
  await authenticateRegistration(DB,{username:'limited_user',password,account:account(),ip:'private-address'});
  for(let n=0;n<10;n++) await assert.rejects(authenticateLogin(DB,{username:'limited_user',password:'wrong_password',ip:`address-${n}`}),fails(401));
  await assert.rejects(authenticateLogin(DB,{username:'LIMITED_USER',password,ip:'another-address'}),fails(429));
  const rows=DB.raw.prepare('SELECT * FROM billing_auth_limits').all();
  assert.ok(rows.length>0); for(const row of rows) assert.match(row.key,/^[a-f0-9]{64}$/);
  assert.ok(!JSON.stringify(rows).includes('private-address')); assert.ok(!JSON.stringify(rows).includes('limited_user'));
  // A new window permits a real password again without touching the account itself.
  DB.raw.prepare('UPDATE billing_auth_limits SET window_start=0').run();
  assert.equal((await authenticateLogin(DB,{username:'limited_user',password,ip:'another-address'})).username,'limited_user');
});

test('a class-sized registration burst behind one trusted IP fits, then the cap still blocks without creating credentials', async t => {
  const { DB, account }=setup(t);
  for(let n=0;n<6;n++) {
    const registered=await authenticateRegistration(DB,{username:`register_${n}`,password,account:account(),ip:'shared-address'});
    assert.equal(registered.username,`register_${n}`);
  }
  const next=account(500,20);
  const key=createHash('sha256').update('register:ip\0shared-address').digest('hex');
  const windowStart=Math.floor(Math.floor(Date.now()/1000)/3600)*3600;
  DB.raw.prepare('UPDATE billing_auth_limits SET attempts=120,window_start=? WHERE key=?').run(windowStart,key);
  await assert.rejects(authenticateRegistration(DB,{username:'register_6',password,account:next,ip:'shared-address'}),fails(429));
  const unchanged=DB.raw.prepare('SELECT * FROM billing_accounts WHERE id=?').get(next.id);
  assert.equal(unchanged.username,null); assert.equal(unchanged.wallet_fen,500); assert.equal(unchanged.balance,20);
});

test('login IP throttling cannot be bypassed by switching attempted usernames', async t => {
  const { DB }=setup(t);
  for(let n=0;n<31;n++) await assert.rejects(authenticateLogin(DB,{username:`unknown_${n}`,password,ip:'one-address'}),fails(401));
  const key=createHash('sha256').update('login:ip\0one-address').digest('hex');
  const windowStart=Math.floor(Math.floor(Date.now()/1000)/900)*900;
  DB.raw.prepare('UPDATE billing_auth_limits SET attempts=300,window_start=? WHERE key=?').run(windowStart,key);
  await assert.rejects(authenticateLogin(DB,{username:'unknown_31',password,ip:'one-address'}),fails(429));
  assert.equal(DB.raw.prepare('SELECT count(*) n FROM billing_accounts').get().n,0);
});
