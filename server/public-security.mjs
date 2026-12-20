import {createHash} from 'node:crypto';
import {visitor} from './billing.mjs';
import {MAX_BODY,validateImage} from './ai-vision.mjs';

export const SECURITY_HEADERS={
  'x-content-type-options':'nosniff',
  'referrer-policy':'strict-origin-when-cross-origin',
  'x-frame-options':'DENY',
  'content-security-policy':"default-src 'self'; script-src 'self' blob: 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'permissions-policy':'camera=(), microphone=(), geolocation=(), payment=()',
  'cross-origin-opener-policy':'same-origin',
  'cross-origin-embedder-policy':'require-corp',
  'cross-origin-resource-policy':'same-origin',
};
export class PublicError extends Error{constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new PublicError(status,message);};
export const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}});
export function checkWrite(request){
  if(request.headers.get('origin')!==new URL(request.url).origin||request.headers.get('sec-fetch-site')==='cross-site')fail(403,'请在纸间网站内操作。');
  if(!/^application\/json\b/i.test(request.headers.get('content-type')||''))fail(415,'只接受 JSON 请求。');
}
export function createPublicSecurity({DB,ai,readOnly,accountDaily=60,siteDaily=500,clock=Date.now}){
  DB.raw.exec('CREATE TABLE IF NOT EXISTS public_request_limits (key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,attempts INTEGER NOT NULL)');
  const take=DB.raw.prepare(`INSERT INTO public_request_limits(key,window_start,attempts) VALUES (?,?,1)
    ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN window_start<>excluded.window_start THEN 1 ELSE MIN(attempts+1,?) END,window_start=excluded.window_start RETURNING attempts`);
  const prune=DB.raw.prepare('DELETE FROM public_request_limits WHERE key IN (SELECT key FROM public_request_limits WHERE window_start<? LIMIT 200)');
  let lastPrune=0,inFlight=0;
  function limit(scope,id,seconds,max){
    const stamp=Math.floor(clock()/1000),start=Math.floor(stamp/seconds)*seconds;
    if(stamp-lastPrune>60){prune.run(stamp-172800);lastPrune=stamp;}
    const key=createHash('sha256').update(scope+'\0'+id).digest('hex');
    const {attempts}=take.get(key,start,max+1);
    if(attempts>max)fail(429,'操作过于频繁或已达今日识别限额，请稍后再试。');
  }
  async function preflight(request){
    const url=new URL(request.url),route=url.pathname.replace(/\/$/,''),ip=request.headers.get('cf-connecting-ip')||'unknown';
    if(!route.startsWith('/api/'))return null;
    const autopay=route.startsWith('/api/billing/autopay/');
    const hasScanToken=route.startsWith('/api/billing/direct-recharge')&&/^[a-f0-9]{48}$/.test(request.headers.get('x-paperly-scan-token')||'');
    // School/campus NAT can put many paying users behind one IP. Authenticated billing
    // traffic therefore gets a per-account budget plus a much higher aggregate IP ceiling.
    // Anonymous traffic keeps the original strict per-IP budget.
    const account=!autopay&&route.startsWith('/api/billing/')?await visitor(request,DB):null;
    limit('api:minute',ip,60,autopay?2400:(account||hasScanToken)?24000:360);
    if(account)limit('api:account:minute',account.id,60,600);
    if(request.method==='POST'){
      if(autopay){
        if(!/^application\/json\b/i.test(request.headers.get('content-type')||''))fail(415,'只接受 JSON 请求。');
        if(!request.headers.get('x-paperly-signature'))fail(401,'缺少收款助手签名。');
        limit('autopay:minute',ip,60,2400);
      }else{
        checkWrite(request);
        limit('write:minute',ip,60,(account||hasScanToken)?3600:180);
        if(account)limit('write:account:minute',account.id,60,180);
        if(route==='/api/billing/session'&&!account)limit('guest:hour',ip,3600,300);
        if(route==='/api/billing/restore')limit('restore:15min',ip,900,10);
      }
    }
    if(route==='/api/ai/status')return null;
    if(route.startsWith('/api/ai/')||route.startsWith('/api/doubao/')){
      if(request.method!=='POST')fail(405,'请求方式不支持。');
      if(!['/api/ai/recognize','/api/ai/calibrate'].includes(route))fail(503,'此识别方式仅在原电脑上可用，请选择 DeepSeek AI 或本机识别。');
      if(readOnly)fail(503,'识别服务正在迁移，请稍后再试。');
      if(!ai?.status().enabled)fail(503,'AI 服务尚未配置，请使用本机识别。');
      const account=await visitor(request,DB);
      if(!account?.username)fail(401,'请先登录纸间账号，再使用 AI 识别。');
      limit('ai:minute:ip',ip,60,12);
      limit('ai:minute:account',account.id,60,12);
      return {account,ip};
    }
    return null;
  }
  async function handle(request,identity){
    const route=new URL(request.url).pathname;
    if(route==='/api/ai/status'){
      if(request.method!=='GET')return json({error:'请求方式不支持。'},405);
      const status=ai.status();
      return json({...status,localProof:false,requiresLogin:true,dailyLimit:accountDaily,doubao:{enabled:false,provider:'DoubaoDesktop',reason:'桌面识别仅在原电脑上可用'}});
    }
    if(!identity)fail(401,'请先登录纸间账号。');
    let input;try{input=JSON.parse(await request.text());}catch{fail(400,'识别请求格式无效。');}
    validateImage(input?.image);
    if(input?.model||input?.baseUrl||input?.apiKey)fail(400,'AI 服务配置只能在服务器设置。');
    if(inFlight)fail(429,'AI 正在识别，请稍后再试。');
    limit('ai:daily:account',identity.account.id,86400,accountDaily);
    limit('ai:daily:ip',identity.ip,86400,accountDaily*3);
    limit('ai:daily:site','all',86400,siteDaily);
    inFlight++;
    try{
      if(route==='/api/ai/calibrate'&&typeof ai.calibrate==='function')return json(await ai.calibrate(input,{signal:request.signal}));
      return json(await ai.recognize(input,{signal:request.signal}));
    }
    finally{inFlight--;}
  }
  return {preflight,handle};
}
export {MAX_BODY};
