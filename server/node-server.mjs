import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { isIP } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import worker from './index.mjs';
import { openDatabase } from './sqlite-store.mjs';
import {createAiVision} from './ai-vision.mjs';
import {createPublicSecurity,SECURITY_HEADERS,PublicError,json,MAX_BODY} from './public-security.mjs';

const TYPES={'.html':'text/html; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf','.otf':'font/otf','.pdf':'application/pdf','.txt':'text/plain; charset=utf-8','.gz':'application/gzip','.bin':'application/octet-stream','.onnx':'application/octet-stream','.traineddata':'application/octet-stream'};
const loopback=address=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(address);
const plain=(message,status)=>new Response(message,{status,headers:{'content-type':'text/plain; charset=utf-8','cache-control':'no-store'}});

export function validatePublicOrigin(value){
  const url=new URL(value);
  if(url.username||url.password||url.search||url.hash||url.pathname!=='/'||!['http:','https:'].includes(url.protocol))throw new Error('PUBLIC_ORIGIN must contain only the public scheme and hostname.');
  if(url.protocol!=='https:'&&!['localhost','127.0.0.1','[::1]'].includes(url.hostname))throw new Error('Public accounts require HTTPS. HTTP is permitted only for loopback tests.');
  return url.origin;
}

export function createAssets(root){
  root=fs.realpathSync(root);
  return{async fetch(request){
    if(!['GET','HEAD'].includes(request.method))return plain('Method not allowed',405);
    const url=new URL(request.url);let pathname;
    try{pathname=decodeURIComponent(url.pathname);}catch{return plain('Bad path',400);}
    if(pathname.includes('\\')||pathname.includes('\0')||pathname.startsWith('/deployment/')||pathname.split('/').some(part=>part==='..'||part.startsWith('.')))return plain('Not found',404);
    const filename=path.resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
    if(!filename.startsWith(root+path.sep))return plain('Not found',404);
    let actual,stat;
    try{actual=fs.realpathSync(filename);stat=fs.statSync(actual);}catch{return plain('Not found',404);}
    if(!actual.startsWith(root+path.sep)||!stat.isFile())return plain('Not found',404);
    const extension=path.extname(filename).toLowerCase();
    if(extension==='.html'){
      let html=await fs.promises.readFile(actual,'utf8');
      if(path.basename(actual)==='admin.html')html=html.replace('<html lang="zh-CN">','<html lang="zh-CN" data-platform-login="false">');
      return new Response(request.method==='HEAD'?null:html,{headers:{'content-type':TYPES['.html'],'cache-control':'no-store'}});
    }
    const etag=`"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;
    const headers={'content-type':TYPES[extension]||'application/octet-stream','cache-control':url.searchParams.has('v')?'public, max-age=31536000, immutable':'public, max-age=3600',etag,'accept-ranges':'bytes'};
    if(request.headers.get('if-none-match')===etag)return new Response(null,{status:304,headers});
    let start=0,end=stat.size-1,status=200;
    const range=request.headers.get('range');
    if(range){
      const match=/^bytes=(\d*)-(\d*)$/.exec(range);
      if(!match||(!match[1]&&!match[2]))return new Response(null,{status:416,headers:{...headers,'content-range':`bytes */${stat.size}`}});
      if(match[1]){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
      else{start=Math.max(0,stat.size-Number(match[2]));}
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=stat.size)return new Response(null,{status:416,headers:{...headers,'content-range':`bytes */${stat.size}`}});
      status=206;headers['content-range']=`bytes ${start}-${end}/${stat.size}`;
    }
    headers['content-length']=String(Math.max(0,end-start+1));
    const body=request.method==='HEAD'||stat.size===0?null:Readable.toWeb(fs.createReadStream(actual,{start,end}));
    return new Response(body,{status,headers});
  }};
}

export function createNodeServer({database,databaseFile='data/paperly.sqlite',publicOrigin,clientRoot=fileURLToPath(new URL('../client/',import.meta.url)),readOnly=true,billingEnabled=false,adminUsername='',adminAccountId='',trustProxy=false,ai=createAiVision(),accountDaily=60,siteDaily=500}={}){
  publicOrigin=validatePublicOrigin(publicOrigin);
  const DB=database||openDatabase(databaseFile),assets=createAssets(clientRoot);
  const env={DB,ASSETS:assets,PAPERLY_AUTH_MODE:'standalone',PAPERLY_USER_ADMIN_USERNAME:adminUsername,PAPERLY_USER_ADMIN_ACCOUNT_ID:adminAccountId,PAPERLY_BILLING_ENABLED:String(billingEnabled),PAPERLY_READ_ONLY:String(readOnly)};
  const security=createPublicSecurity({DB,ai,readOnly,accountDaily,siteDaily});
  const server=http.createServer({maxHeaderSize:16384},async(req,res)=>{
    let closeInput=false;
    const controller=new AbortController();
    res.on('close',()=>{if(!res.writableFinished)controller.abort();});
    async function send(response){
      if(res.destroyed||res.writableEnded||controller.signal.aborted)return;
      const outgoing={...Object.fromEntries(response.headers),...SECURITY_HEADERS};
      if(response.status===429)outgoing['retry-after']='60';
      if(closeInput)outgoing.connection='close';
      res.writeHead(response.status,outgoing);
      if(req.method==='HEAD'||!response.body)res.end();
      else await pipeline(Readable.fromWeb(response.body),res);
      if(closeInput)req.destroy();
    }
    try{
      if(req.url==='/healthz'){
        await DB.prepare('SELECT 1 AS ready').first();await send(json({status:'ok',runtime:'standalone',readOnly,billingEnabled}));return;
      }
      if(!req.url?.startsWith('/')||req.url.startsWith('//')){res.writeHead(400);res.end();return;}
      const requestUrl=new URL(req.url,publicOrigin);
      if(requestUrl.origin!==publicOrigin){res.writeHead(400);res.end();return;}
      if(requestUrl.pathname==='/signin-with-chatgpt'){res.writeHead(302,{location:'/admin'});res.end();return;}
      const headers=new Headers();
      for(const [name,value]of Object.entries(req.headers)){
        if(/^(oai-|cf-|x-forwarded-|forwarded$|x-real-ip$|host$|connection$|transfer-encoding$|content-length$)/i.test(name))continue;
        if(value!==undefined)headers.set(name,Array.isArray(value)?value.join(', '):value);
      }
      let ip=req.socket.remoteAddress||'unknown';
      if(trustProxy&&loopback(ip)){
        const forwarded=String(req.headers['x-real-ip']||'').trim();if(isIP(forwarded))ip=forwarded;
      }
      headers.set('cf-connecting-ip',ip);
      const isAI=requestUrl.pathname.startsWith('/api/ai/')||requestUrl.pathname.startsWith('/api/doubao/');
      const bodyLimit=['/api/ai/recognize','/api/ai/calibrate'].includes(requestUrl.pathname)?MAX_BODY:requestUrl.pathname==='/api/billing/admin/review/preview'?50000:8192;
      if(Number(req.headers['content-length'])>bodyLimit){closeInput=true;await send(json({error:'提交内容过长，请裁剪后重试。'},413));return;}
      const identity=await security.preflight(new Request(requestUrl,{method:req.method,headers}));
      const chunks=[];let length=0;
      if(!['GET','HEAD'].includes(req.method))for await(const chunk of req.iterator({destroyOnReturn:false})){
        length+=chunk.length;
        if(length>bodyLimit){closeInput=true;req.pause();break;}
        chunks.push(chunk);
      }
      if(closeInput){await send(json({error:'提交内容过长，请裁剪后重试。'},413));return;}
      const request=new Request(requestUrl,{method:req.method,headers,signal:controller.signal,...(['GET','HEAD'].includes(req.method)?{}:{body:Buffer.concat(chunks)})});
      const response=isAI?await security.handle(request,identity):await worker.fetch(request,env);
      await send(response);
    }catch(error){
      if(controller.signal.aborted||res.destroyed||res.writableEnded)return;
      const status=error instanceof PublicError||Number.isInteger(error.status)?error.status:500;
      if(status===500)console.error('HTTP request failed:',error.name);
      if(!res.headersSent&&!res.destroyed){closeInput=!req.complete;await send(json({error:status<500||error.status?error.message:'服务暂时不可用，请稍后重试。'},status));}else res.destroy();
    }
  });
  // Allow a class-sized crowd behind Caddy to keep polling and uploading while staying
  // well below the process FD limit. 128 was too close to the 100-user payment burst.
  server.requestTimeout=60000;server.headersTimeout=10000;server.keepAliveTimeout=5000;server.maxConnections=2048;server.maxRequestsPerSocket=1000;
  return{server,DB,env,async close(){if(server.listening){await new Promise((resolve,reject)=>{server.close(error=>error?reject(error):resolve());server.closeIdleConnections();});}if(!database)DB.close();}};
}

export async function startFromEnvironment(){
  const publicOrigin=process.env.PAPERLY_PUBLIC_ORIGIN;if(!publicOrigin)throw new Error('Set PAPERLY_PUBLIC_ORIGIN before starting the production server.');
  const host=process.env.PAPERLY_HOST||'127.0.0.1';if(!['127.0.0.1','::1'].includes(host))throw new Error('Keep the application on loopback behind the HTTPS proxy.');
  const port=Number(process.env.PAPERLY_PORT||3000);if(!Number.isInteger(port)||port<1||port>65535)throw new Error('Invalid PAPERLY_PORT.');
  if(process.env.PAPERLY_READ_ONLY==='false'&&process.env.PAPERLY_BILLING_ENABLED==='true'&&!process.env.PAPERLY_USER_ADMIN_USERNAME&&!process.env.PAPERLY_USER_ADMIN_ACCOUNT_ID)throw new Error('Configure administrator username or account ID before enabling billing.');
  const quota=name=>{const n=Number(process.env[name]);if(!Number.isSafeInteger(n)||n<1||n>100000)throw new Error('Set a positive bounded quota: '+name);return n;};
  const ai=createAiVision({key:(process.env.PAPERLY_AI_API_KEY||'').trim()});
  const app=createNodeServer({publicOrigin,databaseFile:process.env.PAPERLY_DATABASE||'data/paperly.sqlite',adminUsername:process.env.PAPERLY_USER_ADMIN_USERNAME||'',adminAccountId:process.env.PAPERLY_USER_ADMIN_ACCOUNT_ID||'',trustProxy:process.env.PAPERLY_TRUST_PROXY==='true',readOnly:process.env.PAPERLY_READ_ONLY!=='false',billingEnabled:process.env.PAPERLY_BILLING_ENABLED==='true',ai,accountDaily:process.env.PAPERLY_AI_ACCOUNT_DAILY?quota('PAPERLY_AI_ACCOUNT_DAILY'):60,siteDaily:process.env.PAPERLY_AI_SITE_DAILY?quota('PAPERLY_AI_SITE_DAILY'):500});
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(port,host,resolve);});
  console.log(`Paperly standalone listening on ${host}:${port}; readOnly=${app.env.PAPERLY_READ_ONLY}`);
  let closing=false;const stop=async()=>{if(closing)return;closing=true;try{await app.close();process.exit(0);}catch{process.exit(1);}};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);return app;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)startFromEnvironment().catch(error=>{console.error(error.message);process.exitCode=1;});
