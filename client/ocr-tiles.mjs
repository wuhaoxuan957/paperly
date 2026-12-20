// Slice before resizing. Overlap keeps text baselines intact at cut boundaries.
export function planOcrTiles(width, height, { mode = 'auto' } = {}) {
  if (!(width > 0 && height > 0)) throw new Error('图片尺寸无效。');
  const tiled = mode !== 'single' && (mode === 'tiles' || (height > 2000 && height / width > 2));
  if (!tiled) return [{x:0,y:0,width,height}];
  const tileHeight = Math.min(height, Math.max(900, Math.min(1800, Math.round(width * 1.45))));
  const overlap = Math.min(180, Math.max(100, Math.round(tileHeight * .12)));
  const frames = [];
  for (let y = 0; y < height;) {
    frames.push({x:0,y,width,height:Math.min(tileHeight,height-y)});
    if (y + tileHeight >= height) break;
    y += tileHeight - overlap;
  }
  return frames;
}

function bounds(item) {
  const points = (item.poly || []).map(p=>Array.isArray(p)?p:[p.x,p.y]);
  if (!points.length) return null;
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};
}
const normalize = text => String(text || '').replace(/\s/g,'');

// Deduplication requires matching spatial positions in adjacent slices. Repeated
// headings or identical sentences elsewhere on the page are never removed.
export function mergeOcrTileResults(frames) {
  const lines = [];
  for (let tileIndex = 0; tileIndex < frames.length; tileIndex++) {
    const {result,tile,scale=1} = frames[tileIndex];
    for (const item of result?.items || []) {
      const local=bounds(item); if(!local || !item.text) continue;
      const nearCut = (tile.y>0 && local.top/scale<10) || (tileIndex<frames.length-1 && tile.height-local.bottom/scale<10);
      const candidate = {...item,tileIndex,nearCut,poly:item.poly.map(p=>{const [x,y]=Array.isArray(p)?p:[p.x,p.y];return [x/scale+tile.x,y/scale+tile.y];})};
      const b=bounds(candidate), height=b.bottom-b.top,width=b.right-b.left;
      const duplicate=lines.findIndex(previous=>{
        if(previous.tileIndex===tileIndex)return false;
        const a=bounds(previous), ah=a.bottom-a.top,aw=a.right-a.left;
        return Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>Math.min(ah,height)*.55 && Math.min(a.right,b.right)-Math.max(a.left,b.left)>Math.min(aw,width)*.55 && Math.abs((a.top+a.bottom)-(b.top+b.bottom))<Math.max(ah,height)*.9;
      });
      if(duplicate<0) {lines.push(candidate);continue;}
      const old=lines[duplicate], conflict=normalize(old.text)!==normalize(candidate.text);
      const rank=line=>(Number(line.score)||0)-(line.nearCut ? .18 : 0)+Math.min(.12,normalize(line.text).length*.003);
      const chosen=rank(candidate)>rank(old)?candidate:old;
      lines[duplicate]={...chosen,review:old.review||conflict};
    }
  }
  return {items:lines};
}
