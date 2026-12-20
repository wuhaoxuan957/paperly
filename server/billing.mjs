import { MIN_RECHARGE_FEN, PAYMENT_PLANS, MERCHANT_NAME, MERCHANT_COMMAND, parseMoney } from '../client/payment-plans.mjs';
import { AuthError, authenticateRegistration, authenticateLogin, normalizeUsername } from './auth.mjs';
import { MAX_MERCHANT_RECORDS, normalizeMerchantRecord, matchMerchantRecords } from '../client/merchant-records.mjs';
const COOKIE='__Host-paperly_session', YEAR=365*86400, now=()=>Math.floor(Date.now()/1000);
const random=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),n=>n.toString(16).padStart(2,'0')).join('');
export async function digest(value){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');}
class HttpError extends Error { constructor(status,message){super(message);this.status=status;} }
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','x-accel-buffering':'no',...headers}});
const stmt=(db,sql,...args)=>db.prepare(sql).bind(...args);
const cookie=(request,token)=>`${COOKIE}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${YEAR}`;
async function rawBodyAndJson(request,limit=8000){
  if(Number(request.headers.get('content-length'))>limit)throw new HttpError(413,'提交内容过长。');
  const reader=request.body?.getReader(),decoder=new TextDecoder();let length=0,text='';
  if(reader)try{while(true){const item=await reader.read();if(item.done)break;length+=item.value.byteLength;if(length>limit){await reader.cancel();throw new HttpError(413,'提交内容过长。');}text+=decoder.decode(item.value,{stream:true});}text+=decoder.decode();}finally{reader.releaseLock();}
  try{const value=JSON.parse(text);if(!value||Array.isArray(value)||typeof value!=='object')throw new Error();return {rawText:text,value};}catch{throw new HttpError(400,'请求内容无效。');}
}
async function body(request,limit=5000){return (await rawBodyAndJson(request,limit)).value;}
function writeOrigin(request,allowSignedWebhook=false){
  if(request.method==='GET'||request.method==='HEAD')return;
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw new HttpError(415,'只接受 JSON 请求。');
  if(allowSignedWebhook)return;
  const expected=new URL(request.url).origin;
  if(request.headers.get('origin')!==expected)throw new HttpError(403,'请从本站页面操作。');
}
const AUTOPAY_MATCH_WINDOW = 600; // 10-minute auto-match & claim pool window
const AUTOPAY_HEARTBEAT_TTL = 300; // Phone considered live if heartbeat within 300s (tolerates OEM/Doze heartbeat jitter)
const AUTOPAY_AMOUNT_SPAN = 99; // Legacy order-endpoint compatibility span
const DIRECT_SCAN_FOREGROUND_SEC = 35; // Modal actively open & long-polling right now
let lastPhoneListenerState = { listenerConnected: null, listenerPerm: null, updatedAt: 0 };
// All critical billing sections run through this in-process promise queue. Node is the
// only production writer, so this removes await-gap races between order creation and payment
// matching while SQL conditional updates remain as a second line of defense.
let billingCriticalQueue = Promise.resolve();
function withBillingCritical(task){
  const run = billingCriticalQueue.then(task, task);
  billingCriticalQueue = run.catch(() => {});
  return run;
}
// In-memory zero-latency wakeup bus for active QR scan long-polls (< 15ms push to browser)
const scanWaiters = new Set();
function notifyScanWaiters(){
  for(const wake of [...scanWaiters]){
    scanWaiters.delete(wake);
    try{wake();}catch{}
  }
}
function waitForScanEvent(timeoutMs,signal){
  return new Promise(resolve=>{
    if(signal?.aborted){resolve();return;}
    let done=false;
    const finish=()=>{
      if(done)return;
      done=true;
      clearTimeout(timer);
      scanWaiters.delete(finish);
      signal?.removeEventListener('abort',finish);
      resolve();
    };
    const timer=setTimeout(finish,timeoutMs);
    scanWaiters.add(finish);
    signal?.addEventListener('abort',finish,{once:true});
  });
}
export function isWechatSummaryNotification(title='',text=''){
  const combined=`${title} ${text}`;
  // Real single-payment arrival cards (e.g. "经营码收款到账通知 ... 收款金额 ¥ 0.90 ... 店铺今日收款 0.90元(1笔)")
  // contain explicit arrival phrases and must NEVER be treated as a daily summary!
  if(/收款到账|微信支付收款|二维码收款到账|个人收款码到账|收款金额/u.test(combined))return false;
  return /(?:昨日|今日|本周|上周|本月|上月|累计|汇总|日报|周报|月报)[^0-9]{0,10}收款|收款\s*\d+\s*笔|总计\s*[¥￥]?\s*\d/u.test(combined);
}
const initializedAutoPay = new WeakSet();
async function ensureAutoPayTables(db){
  if(!db||initializedAutoPay.has(db))return;
  const ddl1="CREATE TABLE IF NOT EXISTS billing_autopay_config (id TEXT PRIMARY KEY NOT NULL, secret_plain TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, last_heartbeat_at INTEGER NOT NULL DEFAULT 0, device_name TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL)";
  const ddl2="CREATE TABLE IF NOT EXISTS billing_autopay_events (id TEXT PRIMARY KEY NOT NULL, event_hash TEXT UNIQUE NOT NULL, fen INTEGER NOT NULL, raw_title TEXT NOT NULL DEFAULT '', raw_text TEXT NOT NULL DEFAULT '', source_pkg TEXT NOT NULL DEFAULT '', matched_order_id TEXT, matched_account_id TEXT, matched_username TEXT, status TEXT NOT NULL, created_at INTEGER NOT NULL)";
  const ddl3="CREATE TABLE IF NOT EXISTS billing_direct_scans (order_id TEXT PRIMARY KEY NOT NULL, account_id TEXT NOT NULL, username TEXT NOT NULL, token_hash TEXT NOT NULL, claimed_fen INTEGER NOT NULL DEFAULT 0, claimed_at INTEGER NOT NULL DEFAULT 0, wrong_attempts INTEGER NOT NULL DEFAULT 0, earliest_open_at INTEGER NOT NULL, active_until INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'watching', credited_fen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)";
  if(db.raw?.exec){db.raw.exec(ddl1);db.raw.exec(ddl2);db.raw.exec(ddl3);}
  else{await stmt(db,ddl1).run();await stmt(db,ddl2).run();await stmt(db,ddl3).run();}
  initializedAutoPay.add(db);
}
const initializedSuggestions = new WeakSet();
async function ensureSuggestionsTable(db){
  if(!db||initializedSuggestions.has(db))return;
  const ddl="CREATE TABLE IF NOT EXISTS billing_suggestions (id TEXT PRIMARY KEY NOT NULL, account_id TEXT, username TEXT, content TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', page TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'new', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)";
  if(db.raw?.exec)db.raw.exec(ddl); else await stmt(db,ddl).run();
  initializedSuggestions.add(db);
}
async function activeDirectScanMetrics(db,stamp=now()){
  await ensureAutoPayTables(db);
  const fg=await stmt(db,"SELECT COUNT(*) AS total FROM billing_direct_scans WHERE status='watching' AND active_until>=?",stamp).first();
  const bg=await stmt(db,"SELECT COUNT(*) AS total FROM billing_direct_scans WHERE status='watching' AND updated_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
  const p=await stmt(db,"SELECT COUNT(*) AS total FROM billing_autopay_events WHERE status='pending_claim' AND created_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
  const fgCount=Number(fg?.total||0),bgCount=Number(bg?.total||0);
  return {concurrentWatchers:fgCount>0?fgCount:bgCount,foregroundWatchers:fgCount,recentWatchers:bgCount,pendingPoolCount:Number(p?.total||0)};
}
async function getOrInitAutoPayConfig(db){
  await ensureAutoPayTables(db);
  let cfg=await stmt(db,"SELECT * FROM billing_autopay_config WHERE id='default'").first();
  if(!cfg){
    const secret=random();
    await stmt(db,"INSERT OR IGNORE INTO billing_autopay_config (id,secret_plain,enabled,last_heartbeat_at,device_name,updated_at) VALUES ('default',?,1,0,'',?)",secret,now()).run();
    cfg=await stmt(db,"SELECT * FROM billing_autopay_config WHERE id='default'").first();
  }
  return cfg;
}
async function isAutoPayOnline(db){
  try{
    await ensureAutoPayTables(db);
    const cfg=await stmt(db,"SELECT enabled,last_heartbeat_at FROM billing_autopay_config WHERE id='default'").first();
    return Boolean(cfg&&cfg.enabled===1&&(now()-Number(cfg.last_heartbeat_at||0))<=AUTOPAY_HEARTBEAT_TTL);
  }catch{return false;}
}
export async function hmacSha256Hex(secret,message){
  const enc=new TextEncoder();
  const key=await crypto.subtle.importKey('raw',enc.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sig=await crypto.subtle.sign('HMAC',key,enc.encode(message));
  return Array.from(new Uint8Array(sig),n=>n.toString(16).padStart(2,'0')).join('');
}
function timingSafeEqualHex(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||a.length<32)return false;
  let diff=0;
  for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);
  return diff===0;
}
async function verifyAutoPayWebhook(request,db,rawText){
  const cfg=await getOrInitAutoPayConfig(db);
  if(!cfg||cfg.enabled!==1)throw new HttpError(403,'自动收款功能当前已暂停。');
  const tsRaw=String(request.headers.get('x-paperly-timestamp')||'').trim();
  const sig=String(request.headers.get('x-paperly-signature')||'').trim().toLowerCase();
  const ts=Number(tsRaw);
  if(!Number.isSafeInteger(ts)||Math.abs(now()-ts)>300)throw new HttpError(401,'手机与服务器时间相差超过 5 分钟，请开启手机自动对时。');
  const expected=await hmacSha256Hex(cfg.secret_plain,`${tsRaw}.${rawText}`);
  if(!timingSafeEqualHex(sig,expected))throw new HttpError(401,'收款助手配对密钥不正确，请在管理后台重新复制密钥。');
  return cfg;
}
const initializedBans=new WeakSet();
async function ensureBansTable(db){
  if(!db||initializedBans.has(db))return;
  const ddl="CREATE TABLE IF NOT EXISTS billing_account_bans (account_id TEXT PRIMARY KEY NOT NULL, reason TEXT NOT NULL DEFAULT '', banned_at INTEGER NOT NULL, banned_by TEXT NOT NULL DEFAULT '')";
  if(db.raw?.exec)db.raw.exec(ddl);
  else await stmt(db,ddl).run();
  initializedBans.add(db);
}
async function getBanRecord(db,accountId){
  if(!accountId)return null;
  await ensureBansTable(db);
  return stmt(db,'SELECT reason,banned_at FROM billing_account_bans WHERE account_id=?',accountId).first();
}
export async function visitor(request,db){
  await ensureBansTable(db);
  const token=request.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
  if(!token||!/^[a-f0-9]{48}$/.test(token))return null;
  const account=await stmt(db,'SELECT a.* FROM billing_accounts a JOIN billing_sessions s ON s.account_id=a.id WHERE s.hash=? AND s.expires_at>?',await digest(token),now()).first();
  if(!account)return null;
  if(await getBanRecord(db,account.id))return null;
  return account;
}
async function admin(request,env,enroll=false){
  if(env.PAPERLY_AUTH_MODE==='standalone')return false;
  const user=request.headers.get('oai-authenticated-user-id');if(!user)return false;
  const bound=await stmt(env.DB,"SELECT site_user_id FROM billing_admins WHERE id='owner'").first();
  if(bound)return bound.site_user_id===user;
  const email=request.headers.get('oai-authenticated-user-email')?.trim().toLowerCase(),expected=env.PAPERLY_ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  if(!enroll||!expected||email!==expected)return false;
  await stmt(env.DB,"INSERT OR IGNORE INTO billing_admins (id,site_user_id,created_at) VALUES ('owner',?,?)",user,now()).run();
  return (await stmt(env.DB,"SELECT site_user_id FROM billing_admins WHERE id='owner'").first())?.site_user_id===user;
}
function configuredAccountAdmin(env){
  const raw=env.PAPERLY_USER_ADMIN_USERNAME!==undefined?env.PAPERLY_USER_ADMIN_USERNAME:(env.PAPERLY_AUTH_MODE==='standalone'?'':'');
  const value=String(raw||'').trim().normalize('NFKC').toLowerCase().normalize('NFC');
  if(!value)return null;
  return value;
}
async function adminAccess(request,env,enroll=false,knownAccount){
  if(await admin(request,env,enroll))return {role:'owner',account:null};
  const username=configuredAccountAdmin(env);if(!username)return null;
  const account=knownAccount===undefined?await visitor(request,env.DB):knownAccount;
  if(!account||account.username!==username)return null;
  if(env.PAPERLY_USER_ADMIN_ACCOUNT_ID&&account.id!==env.PAPERLY_USER_ADMIN_ACCOUNT_ID)return null;
  return {role:'account-admin',account};
}
async function readiness(env){
  if(env.PAPERLY_READ_ONLY==='true'||env.PAPERLY_BILLING_ENABLED!=='true')return false;
  if(env.PAPERLY_AUTH_MODE==='standalone'){
    const username=configuredAccountAdmin(env);if(!username)return false;
    if(env.PAPERLY_USER_ADMIN_ACCOUNT_ID){
      const pinned=await stmt(env.DB,'SELECT id FROM billing_accounts WHERE id=? AND username=? AND password_hash IS NOT NULL',env.PAPERLY_USER_ADMIN_ACCOUNT_ID,username).first();
      return Boolean(pinned);
    }
    return true;
  }
  return Boolean(await stmt(env.DB,"SELECT id FROM billing_admins WHERE id='owner'").first());
}
async function sessionData(account,request,env){const access=await adminAccess(request,env,false,account);const autopayOnline=await isAutoPayOnline(env.DB);return {balance:account?.balance||0,walletFen:account?.wallet_fen||0,username:account?.username||null,isAdmin:Boolean(access),adminRole:access?.role||null,enabled:false,autopayOnline,merchant:MERCHANT_NAME,command:MERCHANT_COMMAND,plans:[],qr:'/assets/support/support-qr.png',verification:'manual'};}
const publicOrder=order=>({id:order.id,kind:order.kind,planId:order.plan_id,fen:order.fen,credits:order.credits,status:order.status,createdAt:order.created_at,reviewReason:order.review_reason||'',expiresAt:order.kind==='recharge'&&order.status==='pending'?Number(order.updated_at||order.created_at)+AUTOPAY_MATCH_WINDOW:null});
const publicPurchase=p=>({id:p.request_id,planId:p.plan_id,fen:p.fen,credits:p.credits,createdAt:p.created_at});
async function balances(db,id){const row=await stmt(db,'SELECT balance,wallet_fen FROM billing_accounts WHERE id=?',id).first();return {balance:row.balance,walletFen:row.wallet_fen};}
function requireHash(hash){if(!/^[a-f0-9]{64}$/.test(hash||''))throw new HttpError(400,'文稿标识无效。');}

export async function handleBilling(request,env){
  try{
    if(!env.DB)throw new HttpError(503,'额度服务尚未配置，未收款。');
    const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
    // Paperly is free now. Retire every paid endpoint so no order, charge or
    // auto-credit can ever be created again, even by an old cached client.
    const retiredPaymentPath=path.startsWith('/api/billing/autopay/')
      ||path.startsWith('/api/billing/direct-recharge')
      ||path.startsWith('/api/billing/recharges')
      ||path==='/api/billing/purchases'
      ||path==='/api/billing/orders'||path.startsWith('/api/billing/orders/')
      ||path.startsWith('/api/billing/admin/autopay')
      ||path.startsWith('/api/billing/admin/orders')
      ||path.startsWith('/api/billing/admin/review')
      ||/^\/api\/billing\/admin\/users\/[a-f0-9-]{36}\/credits$/.test(path);
    if(retiredPaymentPath)return json({error:'纸间已取消所有付款功能，全部功能免费使用。'},410);
    const isAutoPayHook=path.startsWith('/api/billing/autopay/');
    writeOrigin(request,isAutoPayHook);
    // Old cached pages may still ask for an entitlement or consume one credit.
    // Both are now free pass-throughs; no account or payment is needed.
    if(path==='/api/billing/entitlement'&&request.method==='GET')return json({free:true,alreadyPaid:true,isAdmin:false,balance:1,walletFen:0,enabled:false});
    if(path==='/api/billing/exports/consume'&&request.method==='POST'){await body(request);return json({free:true,charged:false,balance:0,walletFen:0,alreadyPaid:true});}
    if(env.PAPERLY_READ_ONLY==='true'&&!['GET','HEAD'].includes(request.method))throw new HttpError(503,'账户服务正在迁移，暂时停止注册、充值和购买，请稍后重试。');

    if(isAutoPayHook&&request.method==='POST'){
      const {rawText,value}=await rawBodyAndJson(request,8000);
      await verifyAutoPayWebhook(request,env.DB,rawText);
      const device=String(value.device||'Android收款助手').trim().slice(0,80);
      if(typeof value.listenerConnected==='boolean'||typeof value.listenerPerm==='boolean'){
        lastPhoneListenerState={
          listenerConnected:typeof value.listenerConnected==='boolean'?value.listenerConnected:lastPhoneListenerState.listenerConnected,
          listenerPerm:typeof value.listenerPerm==='boolean'?value.listenerPerm:lastPhoneListenerState.listenerPerm,
          updatedAt:now(),
        };
      }
      await stmt(env.DB,"UPDATE billing_autopay_config SET last_heartbeat_at=?,device_name=CASE WHEN ?<>'' THEN ? ELSE device_name END WHERE id='default'",now(),device,device).run();
      if(path==='/api/billing/autopay/heartbeat'){
        await ensureAutoPayTables(env.DB);
        const stamp=now();
        const waitingFixed=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_orders WHERE kind='recharge' AND plan_id<>'direct_scan' AND status IN ('pending','review') AND updated_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
        const waitingDirect=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_direct_scans WHERE status='watching' AND updated_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
        const matchedToday=await stmt(env.DB,"SELECT COUNT(*) AS total,COALESCE(SUM(fen),0) AS totalFen FROM billing_autopay_events WHERE status='matched' AND created_at>?",stamp-86400).first();
        return json({ok:true,serverTime:stamp,waitingOrders:Number(waitingFixed?.total||0)+Number(waitingDirect?.total||0),matched24h:matchedToday?.total||0,matchedFen24h:matchedToday?.totalFen||0});
      }
      if(path==='/api/billing/autopay/notify'){
        return await withBillingCritical(async()=>{
        await ensureAutoPayTables(env.DB);
        const stamp=now();
        if(value.dryRun===true){
          const waitingFixed=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_orders WHERE kind='recharge' AND plan_id<>'direct_scan' AND status IN ('pending','review') AND updated_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
          const waitingDirect=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_direct_scans WHERE status='watching' AND active_until>=?",stamp).first();
          return json({ok:true,dryRun:true,waitingOrders:Number(waitingFixed?.total||0)+Number(waitingDirect?.total||0),message:'通信与 HMAC 签名校验成功！手机与纸间服务器已打通。'});
        }
        const rawTitle=String(value.title||'').trim().slice(0,120);
        const rawTextMsg=String(value.text||'').trim().slice(0,300);
        if(isWechatSummaryNotification(rawTitle,rawTextMsg)){
          return json({ok:true,ignored:true,matched:false,reason:'已自动忽略微信收款日报/汇总通知'});
        }
        const fen=Number(value.fen);
        if(!Number.isSafeInteger(fen)||fen<1||fen>1000000)throw new HttpError(400,'收款金额无效。');
        const pkg=String(value.pkg||'com.tencent.mm').trim().slice(0,80);
        const rawNonce=String(value.nonce||'').trim().slice(0,180);
        const eventHash=await digest(rawNonce||`${pkg}:${fen}:${rawTitle}:${rawTextMsg}:${Math.floor(stamp/10)}`);
        const dup=await stmt(env.DB,'SELECT * FROM billing_autopay_events WHERE event_hash=?',eventHash).first();
        if(dup)return json({ok:true,duplicate:true,matched:dup.status==='matched',orderId:dup.matched_order_id||null,username:dup.matched_username||null,creditedFen:dup.status==='matched'?dup.fen:0});

        const eventId=crypto.randomUUID();
        const creditDirectScan=async(scan,reviewTag)=>{
          const txRef=`AUTOPAY_${eventId.replace(/-/g,'').slice(0,20)}`;
          await env.DB.batch([
            stmt(env.DB,"UPDATE billing_accounts SET wallet_fen=wallet_fen+? WHERE id=? AND EXISTS (SELECT 1 FROM billing_direct_scans WHERE order_id=? AND status='watching')",fen,scan.account_id,scan.order_id),
            stmt(env.DB,"UPDATE billing_direct_scans SET status='approved',credited_fen=?,active_until=0,updated_at=? WHERE order_id=? AND status='watching'",fen,stamp,scan.order_id),
            stmt(env.DB,"UPDATE billing_orders SET fen=?,status='approved',verified_transaction=?,reviewed_by=?,updated_at=? WHERE id=? AND status='pending'",fen,txRef,reviewTag,stamp,scan.order_id),
            stmt(env.DB,"INSERT INTO billing_autopay_events (id,event_hash,fen,raw_title,raw_text,source_pkg,matched_order_id,matched_account_id,matched_username,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,'matched',?)",eventId,eventHash,fen,rawTitle,rawTextMsg,pkg,scan.order_id,scan.account_id,scan.username,stamp),
          ]);
          notifyScanWaiters();
          return json({ok:true,matched:true,direct:true,orderId:scan.order_id,username:scan.username,creditedFen:fen});
        };

        // 1) Check direct-scan orders that freshly confirmed this exact payment amount `fen` within the last 20s
        const claimedScans=(await stmt(env.DB,`SELECT s.* FROM billing_direct_scans s JOIN billing_orders o ON o.id=s.order_id
          WHERE s.status='watching' AND o.plan_id='direct_scan' AND o.status='pending' AND s.updated_at>? AND s.claimed_fen=? AND s.claimed_at>=?
          ORDER BY s.claimed_at ASC,s.created_at ASC LIMIT 2`,stamp-AUTOPAY_MATCH_WINDOW,fen,stamp-20).all()).results;
        if(claimedScans.length>=1){
          return await creditDirectScan(claimedScans[0],'autopay-direct-claimed');
        }

        // 2) Check legacy fixed-amount recharge orders (`plan_id <> 'direct_scan'`)
        const candidates=(await stmt(env.DB,`SELECT o.*,a.username FROM billing_orders o JOIN billing_accounts a ON a.id=o.account_id
          WHERE o.kind='recharge' AND o.plan_id<>'direct_scan' AND o.status IN ('pending','review') AND o.fen=? AND o.updated_at>?
          ORDER BY CASE WHEN o.status='pending' THEN 0 ELSE 1 END,o.created_at ASC LIMIT 2`,fen,stamp-AUTOPAY_MATCH_WINDOW).all()).results;
        if(candidates.length===1){
          const order=candidates[0];
          const txRef=`AUTOPAY_${eventId.replace(/-/g,'').slice(0,20)}`;
          await env.DB.batch([
            stmt(env.DB,"UPDATE billing_accounts SET wallet_fen=wallet_fen+? WHERE id=? AND EXISTS (SELECT 1 FROM billing_orders WHERE id=? AND status IN ('pending','review'))",order.fen,order.account_id,order.id),
            stmt(env.DB,"UPDATE billing_orders SET status='approved',verified_transaction=?,reviewed_by='autopay-android',updated_at=? WHERE id=? AND status IN ('pending','review')",txRef,stamp,order.id),
            stmt(env.DB,"UPDATE billing_direct_scans SET status='approved',credited_fen=?,active_until=0,updated_at=? WHERE order_id=? AND status='watching'",order.fen,stamp,order.id),
            stmt(env.DB,"INSERT INTO billing_autopay_events (id,event_hash,fen,raw_title,raw_text,source_pkg,matched_order_id,matched_account_id,matched_username,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,'matched',?)",eventId,eventHash,fen,rawTitle,rawTextMsg,pkg,order.id,order.account_id,order.username||'',stamp),
          ]);
          notifyScanWaiters();
          return json({ok:true,matched:true,orderId:order.id,username:order.username,creditedFen:order.fen});
        }

        // 3) Check foreground open-amount direct-scan orders (`active_until >= stamp`, modal currently open!)
        const foregroundWatching=(await stmt(env.DB,`SELECT s.* FROM billing_direct_scans s JOIN billing_orders o ON o.id=s.order_id
          WHERE s.status='watching' AND o.plan_id='direct_scan' AND o.status='pending' AND s.active_until>=?
          ORDER BY s.created_at ASC`,stamp).all()).results;
        if(foregroundWatching.length===1&&candidates.length===0){
          const sole=foregroundWatching[0];
          if(sole.claimed_fen===0||sole.claimed_fen===fen){
            return await creditDirectScan(sole,'autopay-direct-solo');
          }
        }

        // 4) If user closed the QR modal / switched to WeChat app on mobile (`foregroundWatching.length === 0`),
        // check recent uncancelled watching orders opened within the last 10 minutes!
        const recentWatching=(await stmt(env.DB,`SELECT s.* FROM billing_direct_scans s JOIN billing_orders o ON o.id=s.order_id
          WHERE s.status='watching' AND o.plan_id='direct_scan' AND o.status='pending' AND s.updated_at>?
          ORDER BY s.created_at DESC`,stamp-AUTOPAY_MATCH_WINDOW).all()).results;
        if(foregroundWatching.length===0&&recentWatching.length===1&&candidates.length===0){
          const soleRecent=recentWatching[0];
          if(soleRecent.claimed_fen===0||soleRecent.claimed_fen===fen){
            return await creditDirectScan(soleRecent,'autopay-direct-background');
          }
        }

        // 5) Multiple users have recharge orders open in the window:
        // Hold arrival in `pending_claim` pool (never discard, never guess wrong user!) and wake all active QR screens in <15ms!
        if((foregroundWatching.length>=1||recentWatching.length>=1)&&candidates.length===0){
          await stmt(env.DB,"INSERT INTO billing_autopay_events (id,event_hash,fen,raw_title,raw_text,source_pkg,matched_order_id,matched_account_id,matched_username,status,created_at) VALUES (?,?,?,?,?,?,NULL,NULL,NULL,'pending_claim',?)",eventId,eventHash,fen,rawTitle,rawTextMsg,pkg,stamp).run();
          notifyScanWaiters();
          return json({ok:true,matched:false,pooled:true,status:'pending_claim',fen,activeWatchers:Math.max(foregroundWatching.length,recentWatching.length),reason:'多人同时在充值，已唤醒付款用户确认实付金额秒入账'});
        }

        const st=candidates.length>1?'ambiguous':'unmatched';
        await stmt(env.DB,'INSERT INTO billing_autopay_events (id,event_hash,fen,raw_title,raw_text,source_pkg,matched_order_id,matched_account_id,matched_username,status,created_at) VALUES (?,?,?,?,?,?,NULL,NULL,NULL,?,?)',eventId,eventHash,fen,rawTitle,rawTextMsg,pkg,st,stamp).run();
        return json({ok:true,matched:false,status:st,fen,reason:st==='ambiguous'?'存在多笔同金额待确认单，请在后台人工确认':'当前没有打开中的扫码充值订单'});
        });
      }
      throw new HttpError(404,'找不到该收款助手接口。');
    }
    if(path==='/api/billing/session'&&request.method==='GET'){const account=await visitor(request,env.DB);return json({...await sessionData(account,request,env),hasSession:Boolean(account)});}
    if(path==='/api/billing/session'&&request.method==='POST'){
      const existing=await visitor(request,env.DB);if(existing)return json({...await sessionData(existing,request,env),hasSession:true});
      const id=crypto.randomUUID(),token=random(),recovery=random();
      await env.DB.batch([stmt(env.DB,'INSERT INTO billing_accounts (id,recovery_hash,balance,created_at) VALUES (?,?,0,?)',id,await digest(recovery),now()),stmt(env.DB,'INSERT INTO billing_sessions (hash,account_id,expires_at) VALUES (?,?,?)',await digest(token),id,now()+YEAR)]);
      return json({...await sessionData({id,balance:0},request,env),hasSession:true,recoveryCode:recovery},201,{'set-cookie':cookie(request,token)});
    }
    if(path==='/api/billing/restore'&&request.method==='POST'){
      const value=await body(request),code=String(value.code||'').trim();if(!/^[a-f0-9]{48}$/.test(code))throw new HttpError(400,'恢复码格式不正确。');
      const account=await stmt(env.DB,'SELECT * FROM billing_accounts WHERE recovery_hash=?',await digest(code)).first();if(!account)throw new HttpError(404,'恢复码不正确。');
      const ban=await getBanRecord(env.DB,account.id);if(ban)throw new HttpError(403,ban.reason?`该账号已被管理员封禁：${ban.reason}`:'该账号已被管理员封禁，无法恢复会话。');
      const token=random();await stmt(env.DB,'INSERT INTO billing_sessions (hash,account_id,expires_at) VALUES (?,?,?)',await digest(token),account.id,now()+YEAR).run();return json(await sessionData(account,request,env),200,{'set-cookie':cookie(request,token)});
    }
    if((path==='/api/billing/register'||path==='/api/billing/login')&&request.method==='POST'){
      const value=await body(request),ip=request.headers.get('cf-connecting-ip')||'unknown',register=path.endsWith('/register');
      const existing=await visitor(request,env.DB);
      if(register&&!existing)throw new HttpError(401,'请先打开账号注册页面，再提交注册。');
      const account=register?await authenticateRegistration(env.DB,{...value,account:existing,ip}):await authenticateLogin(env.DB,{...value,ip});
      if(!register){
        const ban=await getBanRecord(env.DB,account.id);
        if(ban)throw new HttpError(403,ban.reason?`该账号已被管理员封禁：${ban.reason}`:'该账号已被管理员封禁，暂无法登录。');
      }
      const token=random(),session=stmt(env.DB,'INSERT INTO billing_sessions (hash,account_id,expires_at) VALUES (?,?,?)',await digest(token),account.id,now()+YEAR);
      if(register)await env.DB.batch([stmt(env.DB,'DELETE FROM billing_sessions WHERE account_id=?',account.id),session]);else await session.run();
      return json({...await sessionData(account,request,env),hasSession:true},register?201:200,{'set-cookie':cookie(request,token)});
    }
    if(path==='/api/billing/logout'&&request.method==='POST'){
      await body(request);
      const token=request.headers.get('cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1);
      if(token&&/^[a-f0-9]{48}$/.test(token))await stmt(env.DB,'DELETE FROM billing_sessions WHERE hash=?',await digest(token)).run();
      return json({...await sessionData(null,request,env),hasSession:false},200,{'set-cookie':`${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`});
    }
    if(path==='/api/billing/suggestions'&&request.method==='POST'){
      await ensureSuggestionsTable(env.DB);
      const value=await body(request);
      const content=String(value.content??'').trim().slice(0,1500);
      const contact=String(value.contact??'').trim().slice(0,80);
      const page=String(value.page??'/').trim().slice(0,200);
      if(Array.from(content).length<2)throw new HttpError(400,'请先写下你的建议内容。');
      const account=await visitor(request,env.DB);
      const stamp=now();
      if(account?.id){
        const recent=await stmt(env.DB,'SELECT COUNT(*) AS total FROM billing_suggestions WHERE account_id=? AND created_at>?',account.id,stamp-3600).first();
        if(Number(recent?.total||0)>=20)throw new HttpError(429,'建议提交次数过多，请稍后再试。');
      }
      const id=crypto.randomUUID();
      await stmt(env.DB,'INSERT INTO billing_suggestions (id,account_id,username,content,contact,page,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',id,account?.id||null,account?.username||null,content,contact,page,'new',stamp,stamp).run();
      return json({ok:true,id,message:'建议已收到，感谢你的反馈！'},201);
    }
    if(path.startsWith('/api/billing/admin')){
      const access=await adminAccess(request,env,path==='/api/billing/admin/session');if(!access)throw new HttpError(request.headers.has('oai-authenticated-user-id')?403:401,'请使用网站所有者或指定管理员账号登录。');
      if(path==='/api/billing/admin/session')return json({isAdmin:true,role:access.role,enabled:await readiness(env)});
      if(path==='/api/billing/admin/suggestions'&&request.method==='GET'){
        await ensureSuggestionsTable(env.DB);
        const result=await stmt(env.DB,"SELECT id,account_id AS accountId,username,content,contact,page,status,created_at AS createdAt,updated_at AS updatedAt FROM billing_suggestions ORDER BY created_at DESC,id DESC LIMIT 100").all();
        const counts=await stmt(env.DB,"SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN status='new' THEN 1 ELSE 0 END),0) AS pending FROM billing_suggestions").first();
        return json({suggestions:result.results,total:Number(counts?.total||0),pending:Number(counts?.pending||0)});
      }
      const suggestionAction=path.match(/^\/api\/billing\/admin\/suggestions\/([a-f0-9-]{36})\/(handled|delete)$/);
      if(suggestionAction&&request.method==='POST'){
        await ensureSuggestionsTable(env.DB);
        const value=await body(request);
        if(suggestionAction[2]==='handled'){
          const status=value.handled===false?'new':'done';
          const result=await stmt(env.DB,'UPDATE billing_suggestions SET status=?,updated_at=? WHERE id=?',status,now(),suggestionAction[1]).run();
          if(!Number(result.meta?.changes||0))throw new HttpError(404,'建议不存在。');
          return json({ok:true,status});
        }
        if(value.confirmed!==true)throw new HttpError(400,'请确认删除。');
        const result=await stmt(env.DB,'DELETE FROM billing_suggestions WHERE id=?',suggestionAction[1]).run();
        if(!Number(result.meta?.changes||0))throw new HttpError(404,'建议不存在。');
        return json({ok:true,deleted:true});
      }
      if(path==='/api/billing/admin/overview'&&request.method==='GET'){
        await ensureBansTable(env.DB);
        const totals=await stmt(env.DB,`SELECT COUNT(*) AS totalAccounts,
          COALESCE(SUM(CASE WHEN username IS NOT NULL THEN 1 ELSE 0 END),0) AS registeredAccounts,
          COALESCE(SUM(CASE WHEN username IS NULL THEN 1 ELSE 0 END),0) AS temporaryAccounts,
          COALESCE(SUM(balance),0) AS exportCredits,
          COALESCE(SUM(wallet_fen),0) AS walletFen FROM billing_accounts`).first();
        const banned=await stmt(env.DB,'SELECT COUNT(*) AS bannedAccounts FROM billing_account_bans b JOIN billing_accounts a ON a.id=b.account_id').first();
        const used=await stmt(env.DB,'SELECT COUNT(*) AS totalExportsUsed FROM billing_exports WHERE debited=1').first();
        const sessions=await stmt(env.DB,'SELECT COUNT(*) AS activeSessions FROM billing_sessions WHERE expires_at>?',now()).first();
        const orders=await stmt(env.DB,"SELECT COUNT(*) AS pendingOrders FROM billing_orders WHERE status IN ('pending','review')").first();
        return json({...totals,...banned,...used,...sessions,...orders});
      }
      if(path==='/api/billing/admin/users'&&request.method==='GET'){
        await ensureBansTable(env.DB);
        const search=(url.searchParams.get('q')||'').trim();if(search.length>40)throw new HttpError(400,'搜索内容不能超过 40 个字符。');
        const filter=url.searchParams.get('filter')||'all';
        if(!['all','registered','banned'].includes(filter))throw new HttpError(400,'筛选条件无效。');
        const offset=Number(url.searchParams.get('offset')||0);if(!Number.isSafeInteger(offset)||offset<0||offset>10000)throw new HttpError(400,'账户列表页码无效。');
        const filterClause=filter==='registered'?'AND a.username IS NOT NULL':filter==='banned'?'AND b.account_id IS NOT NULL':'';
        const where=`WHERE (?='' OR instr(COALESCE(a.username,''),?)>0 OR instr(a.id,?)>0) ${filterClause}`;
        const total=await stmt(env.DB,`SELECT COUNT(*) AS total FROM billing_accounts a LEFT JOIN billing_account_bans b ON b.account_id=a.id ${where}`,search,search,search).first();
        const result=await stmt(env.DB,`SELECT a.id,a.username,a.created_at,a.balance,a.wallet_fen,
          CASE WHEN a.password_hash IS NOT NULL THEN 1 ELSE 0 END AS has_password,
          b.banned_at AS banned_at,b.reason AS ban_reason,
          (SELECT COUNT(*) FROM billing_sessions s WHERE s.account_id=a.id AND s.expires_at>?) AS active_sessions,
          (SELECT COUNT(*) FROM billing_exports e WHERE e.account_id=a.id AND e.debited=1) AS exports_used
          FROM billing_accounts a LEFT JOIN billing_account_bans b ON b.account_id=a.id ${where}
          ORDER BY CASE WHEN a.username IS NOT NULL THEN 0 ELSE 1 END,a.created_at DESC,a.id DESC LIMIT 25 OFFSET ?`,now(),search,search,search,offset).all();
        const adminUsername=configuredAccountAdmin(env);
        return json({users:result.results.map(row=>({
          id:row.id,
          username:row.username,
          hasPassword:Boolean(row.has_password),
          createdAt:row.created_at,
          balance:row.balance,
          walletFen:row.wallet_fen,
          activeSessions:row.active_sessions,
          exportsUsed:row.exports_used,
          isBanned:Boolean(row.banned_at),
          bannedAt:row.banned_at||null,
          banReason:row.ban_reason||'',
          isAdmin:Boolean(adminUsername&&row.username===adminUsername),
        })),total:total.total,offset,nextOffset:result.results.length===25?offset+25:null});
      }
      const setCredits=path.match(/^\/api\/billing\/admin\/users\/([a-f0-9-]{36})\/credits$/);
      if(setCredits&&request.method==='POST'){
        const value=await body(request);
        const nextBalance=Number(value.balance);
        if(!Number.isSafeInteger(nextBalance)||nextBalance<0||nextBalance>100000000)throw new HttpError(400,'请输入 0 至 100,000,000 之间的整数使用次数。');
        const account=await stmt(env.DB,'SELECT id,username FROM billing_accounts WHERE id=?',setCredits[1]).first();
        if(!account)throw new HttpError(404,'账户不存在。');
        await stmt(env.DB,'UPDATE billing_accounts SET balance=? WHERE id=?',nextBalance,account.id).run();
        return json({id:account.id,username:account.username,balance:nextBalance});
      }
      const setBan=path.match(/^\/api\/billing\/admin\/users\/([a-f0-9-]{36})\/ban$/);
      if(setBan&&request.method==='POST'){
        await ensureBansTable(env.DB);
        const value=await body(request);
        if(typeof value.banned!=='boolean')throw new HttpError(400,'请指明封禁或解封操作。');
        const reason=String(value.reason||'').trim().slice(0,120);
        const account=await stmt(env.DB,'SELECT id,username FROM billing_accounts WHERE id=?',setBan[1]).first();
        if(!account)throw new HttpError(404,'账户不存在。');
        const adminUsername=configuredAccountAdmin(env);
        if(adminUsername&&account.username===adminUsername)throw new HttpError(400,'不能封禁当前管理员自己的账号。');
        const actor=access.account?.username||'site-admin';
        if(value.banned){
          await env.DB.batch([
            stmt(env.DB,'INSERT INTO billing_account_bans (account_id,reason,banned_at,banned_by) VALUES (?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET reason=excluded.reason,banned_at=excluded.banned_at,banned_by=excluded.banned_by',account.id,reason,now(),actor),
            stmt(env.DB,'DELETE FROM billing_sessions WHERE account_id=?',account.id),
          ]);
        }else{
          await stmt(env.DB,'DELETE FROM billing_account_bans WHERE account_id=?',account.id).run();
        }
        return json({id:account.id,username:account.username,isBanned:value.banned,banReason:value.banned?reason:''});
      }
      const deleteUser=path.match(/^\/api\/billing\/admin\/users\/([a-f0-9-]{36})\/delete$/);
      if(deleteUser&&request.method==='POST'){
        await ensureBansTable(env.DB);
        const value=await body(request);
        if(value.confirmed!==true)throw new HttpError(400,'请先确认要永久注销该用户账号。');
        const account=await stmt(env.DB,'SELECT id,username FROM billing_accounts WHERE id=?',deleteUser[1]).first();
        if(!account)throw new HttpError(404,'账户不存在。');
        const adminUsername=configuredAccountAdmin(env);
        if(adminUsername&&account.username===adminUsername)throw new HttpError(400,'不能注销当前管理员自己的账号。');
        await env.DB.batch([
          stmt(env.DB,'DELETE FROM billing_account_bans WHERE account_id=?',account.id),
          stmt(env.DB,'DELETE FROM billing_sessions WHERE account_id=?',account.id),
          stmt(env.DB,'DELETE FROM billing_exports WHERE account_id=?',account.id),
          stmt(env.DB,'DELETE FROM billing_purchases WHERE account_id=?',account.id),
          stmt(env.DB,'DELETE FROM billing_orders WHERE account_id=?',account.id),
          stmt(env.DB,'DELETE FROM billing_accounts WHERE id=?',account.id),
        ]);
        return json({id:account.id,username:account.username,deleted:true});
      }
      const forceLogout=path.match(/^\/api\/billing\/admin\/users\/([a-f0-9-]{36})\/logout$/);
      if(forceLogout&&request.method==='POST'){
        const value=await body(request);if(value.confirmed!==true)throw new HttpError(400,'请确认要注销这个账户的所有登录会话。');
        const account=await stmt(env.DB,'SELECT id,username FROM billing_accounts WHERE id=?',forceLogout[1]).first();if(!account)throw new HttpError(404,'账户不存在。');
        const deleted=await stmt(env.DB,'DELETE FROM billing_sessions WHERE account_id=?',account.id).run();
        return json({username:account.username,revokedSessions:deleted.meta?.changes||0});
      }
      if(path==='/api/billing/admin/autopay'&&request.method==='GET'){
        const cfg=await getOrInitAutoPayConfig(env.DB);
        const events=(await stmt(env.DB,'SELECT id,fen,raw_title,raw_text,source_pkg,matched_order_id,matched_username,status,created_at FROM billing_autopay_events ORDER BY created_at DESC LIMIT 30').all()).results;
        let apkAvailable=false;
        try{
          const fsMod=await import('node:fs');
          const apkUrl=new URL('./assets/paperly-pay-helper.apk',import.meta.url);
          apkAvailable=fsMod.existsSync(apkUrl);
        }catch{}
        const online=cfg.enabled===1&&(now()-Number(cfg.last_heartbeat_at||0))<=AUTOPAY_HEARTBEAT_TTL;
        return json({
          enabled:cfg.enabled===1,
          secret:cfg.secret_plain,
          deviceName:cfg.device_name||'',
          lastHeartbeatAt:cfg.last_heartbeat_at||0,
          isOnline:online,
          listenerConnected:lastPhoneListenerState.listenerConnected,
          listenerPerm:lastPhoneListenerState.listenerPerm,
          apkAvailable,
          events,
        });
      }
      if(path==='/api/billing/admin/autopay/config'&&request.method==='POST'){
        const value=await body(request);
        const cfg=await getOrInitAutoPayConfig(env.DB);
        const nextSecret=value.rotateSecret===true?random():cfg.secret_plain;
        const nextEnabled=typeof value.enabled==='boolean'?(value.enabled?1:0):cfg.enabled;
        await stmt(env.DB,"UPDATE billing_autopay_config SET secret_plain=?,enabled=?,updated_at=? WHERE id='default'",nextSecret,nextEnabled,now()).run();
        return json({enabled:nextEnabled===1,secret:nextSecret});
      }
      if(path==='/api/billing/admin/autopay/apk'&&request.method==='GET'){
        let bytes;
        try{
          const fsMod=await import('node:fs');
          bytes=fsMod.readFileSync(new URL('./assets/paperly-pay-helper.apk',import.meta.url));
        }catch{throw new HttpError(404,'安卓收款助手安装包尚未生成。');}
        return new Response(bytes,{
          status:200,
          headers:{
            'content-type':'application/vnd.android.package-archive',
            'content-disposition':'attachment; filename="paperly-pay-helper.apk"',
            'cache-control':'no-store',
            'x-content-type-options':'nosniff',
          },
        });
      }
      if(path==='/api/billing/admin/orders'&&request.method==='GET'){const result=await stmt(env.DB,"SELECT o.*,a.username FROM billing_orders o JOIN billing_accounts a ON a.id=o.account_id ORDER BY CASE WHEN o.status='review' THEN 0 ELSE 1 END,o.created_at DESC,o.id DESC LIMIT 100").all();return json({orders:result.results});}
      if(path==='/api/billing/admin/review/preview'&&request.method==='POST'){
        const value = await body(request, 50000);
        if (!Array.isArray(value.records) || !value.records.length || value.records.length > MAX_MERCHANT_RECORDS) {
          throw new HttpError(400, '每批需提供 1 至 100 条商家收款记录。');
        }
        const normalized = value.records.map(normalizeMerchantRecord);
        const transactions = [...new Set(normalized.filter(record => !record.errors.length).map(record => record.transaction))];
        let orders = [];
        if (transactions.length) {
          const placeholders = transactions.map(() => '(?)').join(',');
          const result = await stmt(env.DB, `WITH imported(reference) AS (VALUES ${placeholders})
            SELECT o.*, a.username FROM billing_orders o
            JOIN billing_accounts a ON a.id=o.account_id
            WHERE (o.status='review' AND o.claimed_transaction IN (SELECT reference FROM imported))
              OR o.verified_transaction IN (SELECT reference FROM imported)
            LIMIT 1001`, ...transactions).all();
          if (result.results.length > 1000) throw new HttpError(409, '同单号关联订单过多，请减少导入记录并人工核实。');
          orders = result.results;
        }
        return json({ matches: matchMerchantRecords(value.records, orders) });
      }
      const match=path.match(/^\/api\/billing\/admin\/orders\/([a-f0-9-]{36})\/(approve|reject)$/);if(!match||request.method!=='POST')throw new HttpError(404,'找不到该操作。');
      const order=await stmt(env.DB,'SELECT * FROM billing_orders WHERE id=?',match[1]).first();if(!order)throw new HttpError(404,'订单不存在。');
      if(order.status==='approved')return json({order:publicOrder(order),alreadyApproved:true});
      if(order.status!=='review')throw new HttpError(409,'订单当前不在待核实状态。');
      const value=await body(request),user=request.headers.get('oai-authenticated-user-id')||access.account?.username||'site-admin';
      if(match[2]==='reject'){const reason=String(value.reason||'').trim();if(!reason||reason.length>160)throw new HttpError(400,'请填写不通过的原因（160字内）。');await stmt(env.DB,"UPDATE billing_orders SET status='rejected',reviewed_by=?,review_reason=?,updated_at=? WHERE id=? AND status='review'",user,reason,now(),order.id).run();}
      else{
        const transaction=String(value.transaction||'').trim();if(!/^[A-Za-z0-9_-]{12,64}$/.test(transaction)||value.verified!==true||value.receivedFen!==order.fen)throw new HttpError(400,'请先在微信核对实际到账金额和完整交易单号。');
        const recharge=order.kind==='recharge';
        if(recharge){if(!Number.isSafeInteger(order.fen)||order.fen<1||order.fen>1000000||order.credits!==0)throw new HttpError(409,'充值订单金额异常，请人工处理。');}
        else{const plan=PAYMENT_PLANS.find(p=>p.id===order.plan_id);if(order.kind!=='package'||!plan||plan.fen!==order.fen||plan.credits!==order.credits)throw new HttpError(409,'订单套餐不匹配，请人工处理。');}
        const used=await stmt(env.DB,'SELECT id FROM billing_orders WHERE verified_transaction=?',transaction).first();if(used&&used.id!==order.id)throw new HttpError(409,'该微信交易已入账，不能重复使用。');
        try{await env.DB.batch([
          stmt(env.DB,recharge?"UPDATE billing_accounts SET wallet_fen=wallet_fen+? WHERE id=? AND EXISTS (SELECT 1 FROM billing_orders WHERE id=? AND status='review')":"UPDATE billing_accounts SET balance=balance+? WHERE id=? AND EXISTS (SELECT 1 FROM billing_orders WHERE id=? AND status='review')",recharge?order.fen:order.credits,order.account_id,order.id),
          stmt(env.DB,"UPDATE billing_orders SET status='approved',verified_transaction=?,reviewed_by=?,updated_at=? WHERE id=? AND status='review'",transaction,user,now(),order.id),
        ]);}catch(error){if(/unique|constraint/i.test(error.message))throw new HttpError(409,'该微信交易已核实过，未重复入账。');throw error;}
      }
      return json({order:publicOrder(await stmt(env.DB,'SELECT * FROM billing_orders WHERE id=?',order.id).first())});
    }
    // Account-gated open-amount direct QR recharge endpoints (works for both logged-in users and direct account entry)
    if(path==='/api/billing/direct-recharge/open'&&request.method==='POST'){
      if(!await readiness(env))throw new HttpError(503,'商家尚未启用收款，请暂勿付款。');
      const value=await body(request);
      const inputName=normalizeUsername(String(value.username??''));
      if(!inputName)throw new HttpError(400,'请先输入有效的纸间账号名称（3–24 位）。');
      let baseFen=null;
      if(value.amount!==undefined&&value.amount!==null&&String(value.amount).trim()!==''){
        const minFen=Number.isSafeInteger(MIN_RECHARGE_FEN)?MIN_RECHARGE_FEN:70;
        baseFen=parseMoney(String(value.amount).trim());
        if(baseFen===null||baseFen<minFen||baseFen>1000000)throw new HttpError(400,`最低付款金额为 ${(minFen/100).toFixed(2)} 元（支持 ${(minFen/100).toFixed(2)} 至 10000 元，最多两位小数）。`);
      }
      const target=await stmt(env.DB,'SELECT id,username,wallet_fen,balance FROM billing_accounts WHERE username=? AND password_hash IS NOT NULL',inputName).first();
      if(!target)throw new HttpError(404,'该纸间账号不存在，请核对拼写或先注册账号后再充值。');
      const currentVisitor=await visitor(request,env.DB);
      if(currentVisitor?.username&&currentVisitor.username!==target.username){
        throw new HttpError(409,`输入的账号「${inputName}」与当前已登录账号「${currentVisitor.username}」不一致，请核对后重新输入，或先退出当前账号。`);
      }
      if(await getBanRecord(env.DB,target.id))throw new HttpError(403,'该账号已被封禁，无法充值。');
      return await withBillingCritical(async()=>{
        await ensureAutoPayTables(env.DB);
        const stamp=now();
        // Preserve earliest_open_at if this user refreshed an active scan within the last 10 minutes
        const prev=await stmt(env.DB,"SELECT earliest_open_at FROM billing_direct_scans WHERE account_id=? AND status='watching' AND updated_at>? ORDER BY created_at DESC LIMIT 1",target.id,stamp-AUTOPAY_MATCH_WINDOW).first();
        const earliestOpenAt=prev?Math.min(Number(prev.earliest_open_at||stamp),stamp):stamp;
        await env.DB.batch([
          stmt(env.DB,"UPDATE billing_direct_scans SET status='cancelled',active_until=0,updated_at=? WHERE account_id=? AND status='watching'",stamp,target.id),
          stmt(env.DB,"DELETE FROM billing_orders WHERE account_id=? AND kind='recharge' AND plan_id IN ('direct_scan','direct_a') AND status='pending'",target.id),
        ]);
        const orderId=crypto.randomUUID(),scanToken=random(),tokenHash=await digest(scanToken);
        const activeUntil=stamp+DIRECT_SCAN_FOREGROUND_SEC;
        let assignedFen=0;
        if(baseFen!==null){
          const activeCutoff=stamp-AUTOPAY_MATCH_WINDOW;
          let chosen=null;
          for(let delta=0;delta<=AUTOPAY_AMOUNT_SPAN;delta++){
            const candidate=baseFen+delta;
            const claim=await stmt(env.DB,`INSERT INTO billing_orders (id,account_id,kind,plan_id,fen,credits,status,created_at,updated_at)
              SELECT ?,?,'recharge','direct_a',?,0,'pending',?,?
              WHERE NOT EXISTS (SELECT 1 FROM billing_orders WHERE kind='recharge' AND plan_id<>'direct_scan' AND status IN ('pending','review') AND fen=? AND updated_at>?)`,
              orderId,target.id,candidate,stamp,stamp,candidate,activeCutoff).run();
            if(Number(claim.meta?.changes||0)===1){chosen=candidate;break;}
          }
          if(chosen===null)throw new HttpError(429,'当前充值人数较多，请更换充值金额后重试。');
          assignedFen=chosen;
        }else{
          await stmt(env.DB,"INSERT INTO billing_orders (id,account_id,kind,plan_id,fen,credits,status,created_at,updated_at) VALUES (?,?,'recharge','direct_scan',0,0,'pending',?,?)",orderId,target.id,stamp,stamp).run();
        }
        await stmt(env.DB,"INSERT INTO billing_direct_scans (order_id,account_id,username,token_hash,claimed_fen,claimed_at,wrong_attempts,earliest_open_at,active_until,status,credited_fen,created_at,updated_at) VALUES (?,?,?,?,0,0,0,?,?,'watching',0,?,?)",orderId,target.id,target.username,tokenHash,earliestOpenAt,activeUntil,stamp,stamp).run();
        const metrics=await activeDirectScanMetrics(env.DB,stamp);
        const autopayOnline=await isAutoPayOnline(env.DB);
        const sameOwner=Boolean(currentVisitor&&currentVisitor.id===target.id);
        notifyScanWaiters();
        return json({
          orderId,
          scanToken,
          username:target.username,
          status:'watching',
          creditedFen:0,
          claimedFen:0,
          autopayOnline,
          ...metrics,
          ...(sameOwner?{walletFen:target.wallet_fen,balance:target.balance}:{}),
          ...(baseFen!==null?{payableFen:assignedFen,requestedFen:baseFen,adjusted:assignedFen!==baseFen,expiresAt:stamp+AUTOPAY_MATCH_WINDOW}:{}),
        },201);
      });
    }
    const directMatch=path.match(/^\/api\/billing\/direct-recharge\/([a-f0-9-]{36})(?:\/(claim-amount|cancel|blur))?$/);
    if(directMatch){
      await ensureAutoPayTables(env.DB);
      const orderId=directMatch[1],action=directMatch[2]||'';
      const scan=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
      if(!scan)throw new HttpError(404,'充值扫码会话不存在或已结束。');
      const currentVisitor=await visitor(request,env.DB);
      const headerToken=String(request.headers.get('x-paperly-scan-token')||'').trim();
      const validToken=/^[a-f0-9]{48}$/.test(headerToken)&&(await digest(headerToken))===scan.token_hash;
      const sameOwner=Boolean(currentVisitor&&currentVisitor.id===scan.account_id);
      if(!sameOwner&&!validToken)throw new HttpError(401,'无权访问该扫码充值订单。');

      const buildDirectPayload=async(row)=>{
        const stamp=now();
        const metrics=await activeDirectScanMetrics(env.DB,stamp);
        const autopayOnline=await isAutoPayOnline(env.DB);
        const ownerBalances=sameOwner?await balances(env.DB,row.account_id):{};
        return {
          orderId:row.order_id,
          username:row.username,
          status:row.status,
          creditedFen:Number(row.credited_fen||0),
          claimedFen:Number(row.claimed_fen||0),
          autopayOnline,
          ...metrics,
          ...ownerBalances,
        };
      };

      if(!action&&request.method==='GET'){
        const stamp=now();
        if(scan.status==='watching'){
          await stmt(env.DB,"UPDATE billing_direct_scans SET active_until=?,updated_at=? WHERE order_id=? AND status='watching'",stamp+DIRECT_SCAN_FOREGROUND_SEC,stamp,orderId).run();
        }
        const wantWait=url.searchParams.get('wait')==='1'&&scan.status==='watching';
        if(wantWait){
          const clientW=Number(url.searchParams.get('w')||-1);
          const clientP=Number(url.searchParams.get('p')||-1);
          const m0=await activeDirectScanMetrics(env.DB,stamp);
          if(m0.concurrentWatchers===clientW&&m0.pendingPoolCount===clientP){
            await waitForScanEvent(4000,request.signal);
          }
        }
        const latest=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
        if(latest?.status==='watching'&&!request.signal?.aborted){
          const s2=now();
          await stmt(env.DB,"UPDATE billing_direct_scans SET active_until=?,updated_at=? WHERE order_id=? AND status='watching'",s2+DIRECT_SCAN_FOREGROUND_SEC,s2,orderId).run();
        }
        return json(await buildDirectPayload(latest||scan));
      }

      // Leaving the QR modal drops foreground priority (so another live user isn't blocked)
      // while keeping the order alive in background `watching` state for 10 minutes so late WeChat pushes still auto-credit!
      if(action==='blur'&&request.method==='POST'){
        await body(request);
        return await withBillingCritical(async()=>{
          const latest=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          if(latest&&latest.status==='watching'){
            await stmt(env.DB,"UPDATE billing_direct_scans SET active_until=0 WHERE order_id=? AND status='watching'",orderId).run();
            notifyScanWaiters();
          }
          const after=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          return json(await buildDirectPayload(after||scan));
        });
      }

      if(action==='cancel'&&request.method==='POST'){
        await body(request);
        return await withBillingCritical(async()=>{
          const latest=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          if(latest&&latest.status==='watching'){
            const stamp=now();
            await env.DB.batch([
              stmt(env.DB,"UPDATE billing_direct_scans SET status='cancelled',active_until=0,updated_at=? WHERE order_id=? AND status='watching'",stamp,orderId),
              stmt(env.DB,"DELETE FROM billing_orders WHERE id=? AND kind='recharge' AND plan_id='direct_scan' AND status='pending'",orderId),
            ]);
            notifyScanWaiters();
          }
          const after=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          return json(await buildDirectPayload(after||scan));
        });
      }

      if(action==='claim-amount'&&request.method==='POST'){
        const value=await body(request);
        const fen=parseMoney(String(value.amount??''));
        if(fen===null||fen<1||fen>1000000)throw new HttpError(400,'请输入你在微信实际支付的有效金额（0.01 至 10000 元）。');
        return await withBillingCritical(async()=>{
          const latest=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          if(!latest)throw new HttpError(404,'订单不存在。');
          if(latest.status==='approved')return json({...await buildDirectPayload(latest),matched:true});
          if(latest.status!=='watching')throw new HttpError(409,'当前扫码订单已关闭，请重新打开扫码页面。');
          if(Number(latest.wrong_attempts||0)>=5)throw new HttpError(429,'多次核对金额未匹配，为保护资金安全，请使用微信交易单号联系管理员人工核实。');

          const stamp=now();
          const minEventTs=Math.max(stamp-AUTOPAY_MATCH_WINDOW,Number(latest.earliest_open_at||latest.created_at)-15);
          const matchingEvents=(await stmt(env.DB,`SELECT * FROM billing_autopay_events
            WHERE status='pending_claim' AND fen=? AND created_at>=?
            ORDER BY created_at ASC LIMIT 5`,fen,minEventTs).all()).results;

          if(matchingEvents.length>0){
            const ev=matchingEvents[0];
            const txRef=`AUTOPAY_${ev.id.replace(/-/g,'').slice(0,20)}`;
            await env.DB.batch([
              stmt(env.DB,"UPDATE billing_accounts SET wallet_fen=wallet_fen+? WHERE id=? AND EXISTS (SELECT 1 FROM billing_direct_scans WHERE order_id=? AND status='watching') AND EXISTS (SELECT 1 FROM billing_autopay_events WHERE id=? AND status='pending_claim')",fen,latest.account_id,orderId,ev.id),
              stmt(env.DB,"UPDATE billing_autopay_events SET status='matched',matched_order_id=?,matched_account_id=?,matched_username=? WHERE id=? AND status='pending_claim'",orderId,latest.account_id,latest.username,ev.id),
              stmt(env.DB,"UPDATE billing_direct_scans SET status='approved',credited_fen=?,claimed_fen=?,claimed_at=?,active_until=0,updated_at=? WHERE order_id=? AND status='watching'",fen,fen,stamp,stamp,orderId),
              stmt(env.DB,"UPDATE billing_orders SET fen=?,status='approved',verified_transaction=?,reviewed_by='autopay-direct-pool',updated_at=? WHERE id=? AND status='pending'",fen,txRef,stamp,orderId),
            ]);
            notifyScanWaiters();
            const updated=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
            return json({...await buildDirectPayload(updated),matched:true});
          }

          // No matching pending_claim event yet: if there ARE other pending_claim events of DIFFERENT amounts and user keeps guessing different wrong amounts, count attempt
          const anyPending=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_autopay_events WHERE status='pending_claim' AND created_at>?",stamp-AUTOPAY_MATCH_WINDOW).first();
          const incWrong=Number(anyPending?.total||0)>0&&latest.claimed_fen!==fen?1:0;
          await stmt(env.DB,"UPDATE billing_direct_scans SET claimed_fen=?,claimed_at=?,wrong_attempts=wrong_attempts+?,active_until=?,updated_at=? WHERE order_id=? AND status='watching'",fen,stamp,incWrong,stamp+DIRECT_SCAN_FOREGROUND_SEC,stamp,orderId).run();
          notifyScanWaiters();
          const updated=await stmt(env.DB,'SELECT * FROM billing_direct_scans WHERE order_id=?',orderId).first();
          return json({...await buildDirectPayload(updated),matched:false,waitingNotification:true});
        });
      }
      throw new HttpError(405,'请求方式不支持。');
    }

    const account=await visitor(request,env.DB);if(!account)throw new HttpError(401,'请重新建立额度会话，或使用恢复码找回。');
    if(path==='/api/billing/entitlement'&&request.method==='GET'){const hash=url.searchParams.get('hash');requireHash(hash);const paid=await stmt(env.DB,'SELECT debited FROM billing_exports WHERE account_id=? AND content_hash=?',account.id,hash).first();return json({balance:account.balance,alreadyPaid:paid?.debited===1,isAdmin:Boolean(await adminAccess(request,env)),enabled:await readiness(env)});}
    if(path==='/api/billing/exports/consume'&&request.method==='POST'){
      const {hash}=await body(request);requireHash(hash);if(await adminAccess(request,env))return json({isAdmin:true,charged:false,balance:account.balance});if(!await readiness(env))throw new HttpError(503,'商家尚未启用收款，未扣次数。');
      await env.DB.batch([
        stmt(env.DB,'INSERT OR IGNORE INTO billing_exports (account_id,content_hash,debited,created_at) SELECT ?,?,0,? WHERE (SELECT balance FROM billing_accounts WHERE id=?)>0',account.id,hash,now(),account.id),
        stmt(env.DB,'UPDATE billing_accounts SET balance=balance-1 WHERE id=? AND balance>0 AND EXISTS (SELECT 1 FROM billing_exports WHERE account_id=? AND content_hash=? AND debited=0)',account.id,account.id,hash),
        stmt(env.DB,'UPDATE billing_exports SET debited=1 WHERE account_id=? AND content_hash=? AND debited=0',account.id,hash),
      ]);
      const paid=await stmt(env.DB,'SELECT debited FROM billing_exports WHERE account_id=? AND content_hash=?',account.id,hash).first();if(paid?.debited!==1)throw new HttpError(402,'次数不足，请先选择套餐购买。');
      return json({alreadyPaid:true,balance:(await stmt(env.DB,'SELECT balance FROM billing_accounts WHERE id=?',account.id).first()).balance});
    }
    if(path==='/api/billing/purchases'&&request.method==='POST'){
      if(!account.username)throw new HttpError(401,'请先注册或登录，再用余额购买套餐。');
      if(!await readiness(env))throw new HttpError(503,'商家尚未启用购买，未扣余额。');
      const value=await body(request),plan=PAYMENT_PLANS.find(p=>p.id===value.planId),key=value.requestId;
      if(!plan)throw new HttpError(400,'请选择有效套餐。');
      if(typeof key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/.test(key))throw new HttpError(400,'购买标识无效，请重新选择套餐。');
      const existing=await stmt(env.DB,'SELECT * FROM billing_purchases WHERE account_id=? AND request_id=?',account.id,key).first();
      if(existing&&existing.plan_id!==plan.id)throw new HttpError(409,'该购买标识已用于其他套餐，请重新选择。');
      const results=await env.DB.batch([
        stmt(env.DB,'INSERT OR IGNORE INTO billing_purchases (account_id,request_id,plan_id,fen,credits,completed,created_at) SELECT ?,?,?,?,?,0,? WHERE (SELECT wallet_fen FROM billing_accounts WHERE id=?)>=?',account.id,key,plan.id,plan.fen,plan.credits,now(),account.id,plan.fen),
        stmt(env.DB,'UPDATE billing_accounts SET wallet_fen=wallet_fen-?,balance=balance+? WHERE id=? AND wallet_fen>=? AND EXISTS (SELECT 1 FROM billing_purchases WHERE account_id=? AND request_id=? AND plan_id=? AND completed=0)',plan.fen,plan.credits,account.id,plan.fen,account.id,key,plan.id),
        stmt(env.DB,'UPDATE billing_purchases SET completed=1 WHERE account_id=? AND request_id=? AND plan_id=? AND completed=0',account.id,key,plan.id),
      ]);
      const purchase=await stmt(env.DB,'SELECT * FROM billing_purchases WHERE account_id=? AND request_id=?',account.id,key).first();
      if(purchase&&purchase.plan_id!==plan.id)throw new HttpError(409,'该购买标识已用于其他套餐，请重新选择。');
      if(purchase?.completed!==1)throw new HttpError(402,'余额不足，请先充值。');
      return json({purchase:publicPurchase(purchase),...await balances(env.DB,account.id),alreadyPurchased:results[0].meta?.changes===0});
    }
    if(path==='/api/billing/purchases'&&request.method==='GET'){const result=await stmt(env.DB,'SELECT * FROM billing_purchases WHERE account_id=? AND completed=1 ORDER BY created_at DESC,request_id DESC LIMIT 100',account.id).all();return json({purchases:result.results.map(publicPurchase)});}
    if(path==='/api/billing/orders'&&request.method==='POST')throw new HttpError(409,'购买方式已更新：请刷新页面，先充值余额，再用余额购买套餐。');
    if(path==='/api/billing/recharges'&&request.method==='POST'){
      if(!account.username)throw new HttpError(401,'请先注册或登录，充值将保存在你的账号中。');
      if(!await readiness(env))throw new HttpError(503,'商家尚未启用收款，请暂勿付款。');
      const value=await body(request),fen=parseMoney(String(value.amount??''));
      const minFen=Number.isSafeInteger(MIN_RECHARGE_FEN)?MIN_RECHARGE_FEN:70;
      if(fen===null||fen<minFen||fen>1000000)throw new HttpError(400,`最低付款金额为 ${(minFen/100).toFixed(2)} 元（支持 ${(minFen/100).toFixed(2)} 至 10000 元，最多两位小数）。`);
      return await withBillingCritical(async()=>{
      // 10-minute unique dynamic payment amount lock.
      // Concurrency: a SELECT-then-INSERT has an await gap, so two users requesting the same
      // base amount at the same moment could both pick 0.70. Their two ¥0.70 notifications would
      // then be "ambiguous" and neither account would be credited. Claim the cent atomically with
      // INSERT ... SELECT ... WHERE NOT EXISTS so simultaneous users always get distinct amounts.
      await ensureAutoPayTables(env.DB);
      const activeCutoff=now()-AUTOPAY_MATCH_WINDOW;
      // 1) If THIS user already holds an active pending order in `[fen .. fen + AUTOPAY_AMOUNT_SPAN]`, reuse it.
      const myExisting=await stmt(env.DB,"SELECT * FROM billing_orders WHERE account_id=? AND kind='recharge' AND plan_id<>'direct_scan' AND status='pending' AND fen>=? AND fen<=? AND updated_at>? ORDER BY CASE WHEN fen=? THEN 0 ELSE 1 END,updated_at DESC LIMIT 1",account.id,fen,fen+AUTOPAY_AMOUNT_SPAN,activeCutoff,fen).first();
      if(myExisting){
        const stamp=now();
        await stmt(env.DB,'UPDATE billing_orders SET updated_at=? WHERE id=?',stamp,myExisting.id).run();
        return json({order:{...publicOrder({...myExisting,updated_at:stamp}),requestedFen:fen,adjusted:myExisting.fen!==fen,expiresAt:stamp+AUTOPAY_MATCH_WINDOW},autopayOnline:await isAutoPayOnline(env.DB)},200);
      }
      // 2) Only rate-limit orders already submitted for manual review; release this user's older unclaimed pending drafts so their previous locked cent frees immediately!
      const inReview=await stmt(env.DB,"SELECT COUNT(*) AS total FROM billing_orders WHERE account_id=? AND status='review' AND created_at>?",account.id,now()-86400).first();
      if(inReview.total>=20)throw new HttpError(429,'待核实付款单过多，请等待管理员核实后再提交新订单。');
      await stmt(env.DB,"DELETE FROM billing_orders WHERE account_id=? AND kind='recharge' AND plan_id<>'direct_scan' AND status='pending'",account.id).run();
      let assignedFen=null,id=null,stamp=null;
      for(let delta=0;delta<=AUTOPAY_AMOUNT_SPAN;delta++){
        const candidate=fen+delta;
        const candidateId=crypto.randomUUID();
        const candidateStamp=now();
        const claim=await stmt(env.DB,`INSERT INTO billing_orders (id,account_id,kind,plan_id,fen,credits,status,created_at,updated_at)
          SELECT ?,?,'recharge','wallet',?,0,'pending',?,?
          WHERE NOT EXISTS (SELECT 1 FROM billing_orders WHERE kind='recharge' AND plan_id<>'direct_scan' AND status IN ('pending','review') AND fen=? AND updated_at>?)`,
          candidateId,account.id,candidate,candidateStamp,candidateStamp,candidate,activeCutoff).run();
        if(Number(claim.meta?.changes||0)===1){assignedFen=candidate;id=candidateId;stamp=candidateStamp;break;}
      }
      if(assignedFen===null)throw new HttpError(429,'当前同一金额的可用付款金额已用完，请更换充值金额后重试。');
      const created=await stmt(env.DB,'SELECT * FROM billing_orders WHERE id=?',id).first();
      return json({order:{...publicOrder(created),requestedFen:fen,adjusted:assignedFen!==fen,expiresAt:stamp+AUTOPAY_MATCH_WINDOW},autopayOnline:await isAutoPayOnline(env.DB)},201);
      });
    }
    if(path==='/api/billing/orders'&&request.method==='GET'){const result=await stmt(env.DB,"SELECT * FROM billing_orders WHERE account_id=? AND NOT (plan_id='direct_scan' AND status='pending' AND fen=0) ORDER BY created_at DESC LIMIT 20",account.id).all();return json({orders:result.results.map(publicOrder)});}
    const match=path.match(/^\/api\/billing\/orders\/([a-f0-9-]{36})(\/claim)?$/);
    if(match){const order=await stmt(env.DB,'SELECT * FROM billing_orders WHERE id=? AND account_id=?',match[1],account.id).first();if(!order)throw new HttpError(404,'订单不存在。');
      if(match[2]&&request.method==='POST'){const {transaction}=await body(request),reference=String(transaction||'').trim();if(!/^[A-Za-z0-9_-]{8,64}$/.test(reference))throw new HttpError(400,'请填写微信账单中的交易单号（至少8位）。');if(order.status==='pending'||order.status==='rejected')await stmt(env.DB,"UPDATE billing_orders SET status='review',claimed_transaction=?,submitted_at=?,updated_at=?,review_reason=NULL WHERE id=? AND status IN ('pending','rejected')",reference,now(),now(),order.id).run();}
      else if(request.method!=='GET')throw new HttpError(405,'请求方式不支持。');
      return json({order:publicOrder(await stmt(env.DB,'SELECT * FROM billing_orders WHERE id=?',order.id).first()),...await balances(env.DB,account.id),autopayOnline:await isAutoPayOnline(env.DB)});
    }
    throw new HttpError(404,'找不到该接口。');
  }catch(error){const expected=error instanceof HttpError||error instanceof AuthError;if(!expected)console.error('Billing request failed',error.name,error.message);return json({error:expected?error.message:'额度服务暂时不可用，未确认收款，请稍后重试。'},expected?error.status:500);}
}
