import {inkGlyphHeight} from './ink-cutout.mjs';
import {inkComponents} from './formula-handwriting.mjs';
export function cropInk(image,x,y,w,h){
  const data=new Uint8ClampedArray(w*h*4);for(let row=0;row<h;row++)data.set(image.data.subarray(((y+row)*image.width+x)*4,((y+row)*image.width+x+w)*4),row*w*4);return{width:w,height:h,data};
}
const inkCount=image=>{let n=0;for(let p=3;p<image.data.length;p+=4)if(image.data[p])n++;return n;};
// Fraction rules are source geometry. Numerator, rule and denominator own every
// pixel separately; recognition never decides where a division bar was printed.
function scanSourceFractionBars(image,barriers=[]){
  const {width,height}=image,em=inkGlyphHeight(image),runs=[];
  for(let y=0;y<height;y++)for(let x=0;x<width;){
    if(image.data[(y*width+x)*4+3]<65){x++;continue;}const start=x;while(x<width&&image.data[(y*width+x)*4+3]>=65)x++;
    if(x-start>=Math.max(5,em*.4)){
      const previous=runs.find(r=>r.y+r.h===y&&Math.abs(r.x-start)<=1&&Math.abs(r.w-(x-start))<=1);
      if(previous){const right=Math.max(previous.x+previous.w,x);previous.x=Math.min(previous.x,start);previous.w=right-previous.x;previous.h++;}else runs.push({x:start,y,w:x-start,h:1});
    }
  }
  const original=inkComponents(image).parts,owners=new Int32Array(width*height);original.forEach((p,i)=>{for(const q of p.points)owners[q]=i+1;});
  const bars=[],checked=new Set();
  for(const run of runs.filter(r=>r.w/r.h>=5&&r.h<=Math.max(2,em*.25))){
    const ids=new Set();
    for(let y=run.y;y<run.y+run.h;y++)for(let x=run.x;x<run.x+run.w;x++){const id=owners[y*width+x];if(id)ids.add(id);}
    if(ids.size!==1)continue;
    const ownerIndex=[...ids][0]-1,owner=original[ownerIndex];
    if(!owner||checked.has(ownerIndex)||run.w<owner.w*.8)continue;
    // Antialiasing can shorten the first scanline of a rule. Its complete
    // connected outline is one bar, not several overlapping fractions.
    const bar=owner.h<=Math.max(2,em*.25)?{x:owner.left,y:owner.top,w:owner.w,h:owner.h}:run;
    const mask={width,height,data:new Uint8ClampedArray(image.data)};
    for(let y=bar.y;y<bar.y+bar.h;y++)for(let x=bar.x;x<bar.x+bar.w;x++)mask.data[(y*width+x)*4+3]=0;
    const {parts}=inkComponents(mask),inside=p=>p.left>=bar.x-2&&p.right<bar.x+bar.w+2;
    const above=parts.filter(p=>inside(p)&&p.bottom<bar.y&&bar.y-p.bottom<em*2&&p.h>=3),below=parts.filter(p=>inside(p)&&p.top>=bar.y+bar.h&&p.top-bar.y-bar.h<em*2&&p.h>=3);
    if(!above.length||!below.length)continue;
    // A glyph's own cross-stroke (theta, 4, etc.) touches ink on both sides.
    // A joined fraction still needs a clear gap on at least one side of its rule.
    if(owner.h>bar.h+2&&bar.y-Math.max(...above.map(p=>p.bottom))-1<1&&Math.min(...below.map(p=>p.top))-bar.y-bar.h<1)continue;
    const upper=Math.max(...above.map(p=>p.bottom)),lower=Math.min(...below.map(p=>p.top));
    if([...runs,...barriers].some(other=>other!==run&&other.w>=bar.w*1.25&&other.w/other.h>=5&&other.x<=bar.x+1&&other.x+other.w>=bar.x+bar.w-1&&((other.y>upper&&other.y+other.h<=bar.y)||(other.y>=bar.y+bar.h&&other.y+other.h<=lower))))continue;
    const x=Math.max(0,Math.min(bar.x,...above.map(p=>p.left),...below.map(p=>p.left))),right=Math.min(width,Math.max(bar.x+bar.w,...above.map(p=>p.right+1),...below.map(p=>p.right+1)));
    // A root glyph crossing the proposed division rule makes this ambiguous.
    if(parts.some(p=>inside(p)&&p.top<bar.y&&p.bottom>=bar.y+bar.h))continue;
    bars.push({...bar,left:x,right});checked.add(ownerIndex);
  }
  return bars;
}
export function sourceFractionBars(image){
  const mask={width:image.width,height:image.height,data:new Uint8ClampedArray(image.data)},bars=[];
  // Removing a proved outer rule can expose an inner fraction whose denominator
  // was joined to that outer rule. Each pass keeps the original coordinates;
  // callers retain every removed rule as an independently owned ink component.
  for(let pass=0;pass<4;pass++){
    const found=scanSourceFractionBars(mask,bars);if(!found.length)break;
    for(const bar of found){bars.push(bar);for(let y=bar.y;y<bar.y+bar.h;y++)for(let x=bar.x;x<bar.x+bar.w;x++)mask.data[(y*image.width+x)*4+3]=0;}
  }
  return bars;
}
export function partitionSourceFractions(image){
  const {width,height}=image,em=inkGlyphHeight(image),bars=sourceFractionBars(image);
  if(!bars.length)return{parts:[],bars:[],coverage:null};
  const widest=[...bars].sort((a,b)=>b.w-a.w)[0],axis=widest.y+widest.h/2;
  const roots=bars.filter(b=>Math.abs(b.y+b.h/2-axis)<=Math.max(2,em*.25)).sort((a,b)=>a.left-b.left);
  if(roots.some((r,i)=>i&&r.left<roots[i-1].right))return{parts:[],bars,coverage:null};
  const parts=[];let left=0;
  const text=(x,w)=>{if(w<1)return;const pixels=cropInk(image,x,0,w,height),ink=inkCount(pixels);if(ink)parts.push({kind:'text',x,y:0,image:pixels,ink});};
  for(const bar of roots){
    text(left,bar.left-left);const w=bar.right-bar.left,top=bar.y,bottom=bar.y+bar.h;
    const numerator=cropInk(image,bar.left,0,w,top),rule=cropInk(image,bar.left,top,w,bar.h),denominator=cropInk(image,bar.left,bottom,w,height-bottom);
    if(!inkCount(numerator)||!inkCount(denominator))return{parts:[],bars,coverage:null};
    parts.push({kind:'fraction',x:bar.left,y:0,bar,numerator,rule,denominator,ink:inkCount(numerator)+inkCount(rule)+inkCount(denominator)});left=bar.right;
  }
  text(left,width-left);const source=inkCount(image),emitted=parts.reduce((n,p)=>n+p.ink,0);if(source!==emitted)throw new Error('Fraction partition lost source ink');
  return{parts,bars:roots,coverage:{source,emitted,missing:0,duplicated:0}};
}
