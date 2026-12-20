// All distances are measured on the paper, not in output pixels. The same
// seeded pigment field therefore survives preview, pagination and DPI changes.
export const INK_DEFAULTS=Object.freeze({inkGrain:30,paperRelief:20});
export const INK_BOUNDS=Object.freeze({inkGrain:[0,100],paperRelief:[0,100]});
export const INK_FIELDS=Object.keys(INK_DEFAULTS);
export const INK_CONTROLS_HTML=`<section class="ink-material-controls"><h3>墨粒与纸纤维细节</h3><label class="range-label" for="inkGrain"><span>墨水颗粒 / 纤维断墨</span><output id="inkGrainValue">30%</output></label><input id="inkGrain" type="range" min="0" max="100" value="30"><label class="range-label" for="paperRelief"><span>笔压凹痕 / 边缘微凸起</span><output id="paperReliefValue">20%</output></label><input id="paperRelief" type="range" min="0" max="100" value="20"><p class="paper-upload-note">颗粒越强，笔画中的留白越明显。压痕为实拍模式下笔画边缘的光影效果。</p><button type="button" id="naturalInkMaterial" class="text-button">自然墨迹</button> · <button type="button" id="resetInkMaterial" class="text-button">关闭细节</button></section>`;
const noise=(x,y,seed)=>{let n=Math.imul(x^Math.imul(y,374761393)^seed,1274126177);n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967296;};
export function pigmentAt(x,y,seed,strength){
  const fine=noise(Math.floor(x*5),Math.floor(y*5),seed),fiber=noise(Math.floor((x+y*.22)*1.7),Math.floor(y*11),seed^971);
  const patches=noise(Math.floor(x*.78+y*.32),Math.floor(y*.86),seed^613);
  return 1-strength*(.05+fine*.14+patches*.54+(fiber>.78?.20:0));
}
// Process short strips with a halo; a 600-DPI page never needs a full-page
// ImageData clone. Empty paper remains transparent and original images bypass it.
export function finishInk(canvas,{width,height,seed=1,inkGrain=0,paperRelief=0,relief=false}){
  const grain=Math.max(0,Math.min(1,inkGrain/100)),depth=relief?Math.max(0,Math.min(1,paperRelief/100)):0;
  if(!grain&&!depth)return canvas;
  const ctx=canvas.getContext('2d'),sx=canvas.width/width,sy=canvas.height/height;
  const reach=1.5*Math.sqrt(depth),dx=depth?Math.max(1,Math.round(sx*reach)):0,dy=depth?Math.max(1,Math.round(sy*reach)):0;
  // Preserve halo rows before overwriting the preceding strip.
  let previous=null;
  for(let top=0;top<canvas.height;top+=128){
    const rows=Math.min(128,canvas.height-top),end=Math.min(canvas.height,top+rows+dy),start=Math.max(0,top-dy),source=ctx.getImageData(0,start,canvas.width,end-start);
    if(previous)source.data.set(previous,0);
    const savedStart=Math.max(0,top+rows-dy-start)*canvas.width*4;
    previous=dy?source.data.slice(savedStart,(top+rows-start)*canvas.width*4):null;
    const out=ctx.createImageData(canvas.width,rows),src=source.data,dst=out.data,cw=canvas.width;
    const alpha=(x,y)=>x<0||x>=cw||y<start||y>=end?0:src[((y-start)*cw+x)*4+3]/255;
    for(let row=0;row<rows;row++)for(let col=0;col<cw;col++){
      const y=top+row,i=((y-start)*cw+col)*4,o=(row*cw+col)*4,a=src[i+3]/255;
      const edge=depth?depth*(alpha(col-dx,y-dy)-alpha(col+dx,y+dy))*.65:0;
      if(!a&&!edge)continue;
      const p=a&&grain?a*pigmentAt(col/sx,y/sy,seed,grain):a,e=Math.abs(edge)*(1-p),total=p+e;
      for(let c=0;c<3;c++)dst[o+c]=(src[i+c]*p+(edge>0?72+c*8:255)*e)/Math.max(.0001,total);
      dst[o+3]=Math.round(total*255);
    }
    ctx.putImageData(out,0,top);
  }
  return canvas;
}
