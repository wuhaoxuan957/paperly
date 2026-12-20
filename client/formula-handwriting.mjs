// A source formula remains a source formula: no invented glyphs or changes to
// fractions / scripts. The display mask gets a round pen and bounded variation.
const noise=(seed,n)=>{let x=Math.imul((seed|0)^Math.imul(n+1,374761393),1274126177);x=Math.imul(x^(x>>>13),1274126177);return((x^(x>>>16))>>>0)/4294967296;};
export function inkComponents({data,width,height}) {
  const mask=new Uint8Array(width*height),seen=new Uint8Array(mask.length),parts=[],stack=[];
  for(let p=0;p<mask.length;p++)mask[p]=data[p*4+3]>=65?1:0;
  for(let p=0;p<mask.length;p++){
    if(!mask[p]||seen[p])continue;let left=width,right=0,top=height,bottom=0;
    const points=[];stack.push(p);seen[p]=1;
    while(stack.length){const q=stack.pop(),x=q%width,y=Math.floor(q/width);points.push(q);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const nx=x+dx,ny=y+dy;if(nx<0||nx>=width||ny<0||ny>=height)continue;const next=ny*width+nx;if(mask[next]&&!seen[next]){seen[next]=1;stack.push(next);}}
    }
    parts.push({left,right,top,bottom,w:right-left+1,h:bottom-top+1,points});
  }
  return {mask,parts};
}
export function complexMathInk(image) {
  const {parts}=inkComponents(image),heights=parts.filter(p=>p.points.length>=6&&p.h>=5&&p.w/p.h<5).map(p=>p.h).sort((a,b)=>a-b);
  const em=heights[Math.floor(heights.length/2)];
  if(!em)return true;
  const significant=parts.filter(p=>p.points.length>=5),totalHeight=Math.max(...significant.map(p=>p.bottom))-Math.min(...significant.map(p=>p.top))+1;
  const main=significant.filter(p=>p.h>=em*.8&&p.h<=em*1.35).map(p=>p.bottom).sort((a,b)=>a-b),baseline=main[Math.floor(main.length/2)];
  const scripts=main.length>=3&&significant.some(p=>p.h>=em*.35&&p.h<em*.8&&p.bottom<baseline-em*.55);
  return scripts||totalHeight>em*2.3||parts.some(p=>p.points.length>=5&&(p.h>em*1.55 || (p.w>em*1.2&&p.h<em*.17)));
}
function thin(mask,w,h) {
  const remove=[];let changed=true;
  for(let iteration=0;changed&&iteration<80;iteration++){
    changed=false;
    for(let pass=0;pass<2;pass++){
      remove.length=0;
      for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){
        const i=y*w+x;if(!mask[i])continue;
        const a=mask[i-w],b=mask[i-w+1],c=mask[i+1],d=mask[i+w+1],e=mask[i+w],f=mask[i+w-1],g=mask[i-1],k=mask[i-w-1];
        const count=a+b+c+d+e+f+g+k;if(count<2||count>6)continue;
        const transitions=(!a&&b)+(!b&&c)+(!c&&d)+(!d&&e)+(!e&&f)+(!f&&g)+(!g&&k)+(!k&&a);
        if(transitions!==1)continue;
        if(pass===0?(a*c*e||c*e*g):(a*c*g||a*e*g))continue;
        remove.push(i);
      }
      if(remove.length)changed=true;for(const i of remove)mask[i]=0;
    }
  }
}
export const thinInkMask=thin;
export function handInkPixels(image,{amount=.5,variation=amount,seed=1,em=24,pressure=0}={}) {
  amount=Math.max(0,Math.min(1,Number(amount)||0));
  variation=Math.max(0,Math.min(1,Number(variation)||0));
  if(!amount)return image;
  const {width:w,height:h}=image,{mask,parts}=inkComponents(image);
  thin(mask,w,h);
  const data=new Uint8ClampedArray(w*h*4),radius=Math.max(.75,Math.min(4,em*(.039+.008*amount+.008*Math.min(1,pressure))));
  const stamp=(x,y,r,alpha)=>{
    for(let py=Math.max(0,Math.floor(y-r-1));py<=Math.min(h-1,Math.ceil(y+r+1));py++)for(let px=Math.max(0,Math.floor(x-r-1));px<=Math.min(w-1,Math.ceil(x+r+1));px++){
      const a=Math.max(0,Math.min(1,r+.5-Math.hypot(px-x,py-y)))*alpha,i=(py*w+px)*4+3;data[i]=Math.max(data[i],Math.round(a));
    }
  };
  parts.forEach((part,index)=>{
    const bar=part.w>em*.8&&part.h<em*.2,dot=part.points.length<5||part.h<em*.12;
    const lean=(noise(seed,index*4)-.5)*.10*variation,size=1+(noise(seed,index*4+1)-.5)*.035*variation,cx=(part.left+part.right)/2;
    for(const p of part.points){
      if(!bar&&!dot&&!mask[p])continue;
      const x=p%w,y=Math.floor(p/w);
      if(bar||dot){data[p*4+3]=image.data[p*4+3];continue;}
      const wave=Math.sin(x/em*2.9+index*.7+noise(seed,index+500)*6.28),dx=(x-cx)*(size-1)+lean*(part.bottom-y)+em*.007*variation*wave,dy=em*.006*variation*Math.sin(x/em*3.7+index);
      const pen=radius*(1+.14*amount*wave),alpha=245*(1-.08*amount*noise(seed,index*4+2));
      stamp(x+dx,y+dy,pen,alpha);
    }
  });
  // Blend toward the original when the slider is near zero. At everyday values
  // the round centreline removes most typeset thick/thin contrast.
  const blend=Math.min(1,amount*2.8);
  for(let p=0;p<w*h;p++)data[p*4+3]=Math.round(data[p*4+3]*blend+image.data[p*4+3]*(1-blend));
  return {data,width:w,height:h};
}
