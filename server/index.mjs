import { handleBilling } from './billing.mjs';
export default { async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname.startsWith('/api/billing'))return handleBilling(request,env);
  if(!env.ASSETS)return new Response('Static assets are unavailable',{status:503});
  if(url.pathname==='/admin'){url.pathname='/admin.html';return env.ASSETS.fetch(new Request(url,request));}
  return env.ASSETS.fetch(request);
}};
