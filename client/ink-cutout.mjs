// Preserve source shapes and their relative positions. Remove only the paper
// field; no character recognition or invented formula geometry is involved.
export function paperToInk(image){
  const {data,width,height}=image,hist=new Uint32Array(256),luma=new Float32Array(width*height);
  for(let p=0;p<width*height;p++){const i=p*4,a=data[i+3]/255,v=(data[i]*.299+data[i+1]*.587+data[i+2]*.114)*a+255*(1-a);luma[p]=v;hist[Math.round(v)]++;}
  const percentile=f=>{let sum=0;for(let i=0;i<256;i++){sum+=hist[i];if(sum>=width*height*f)return i;}return 255;};
  const background=percentile(.92),dark=percentile(.005),contrast=Math.max(35,background-Math.min(dark,background-35));let left=width,right=-1,top=height,bottom=-1;
  for(let p=0;p<width*height;p++){
    const i=p*4,a=Math.max(0,Math.min(1,(background-luma[p]-2)/Math.max(1,contrast-2))),alpha=a<.025?0:Math.round(Math.pow(a,.85)*data[i+3]);
    data[i]=data[i+1]=data[i+2]=0;data[i+3]=alpha;
    if(alpha>8){const x=p%width,y=Math.floor(p/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  }
  if(right<left)throw new Error('框内没有清晰笔迹，请重新框选。');
  const x=Math.max(0,left-2),y=Math.max(0,top-2);return{x,y,w:Math.min(width,right+3)-x,h:Math.min(height,bottom+3)-y,contrast};
}
export function inkGlyphHeight({data,width,height}){
  const seen=new Uint8Array(width*height),stack=[],heights=[];
  for(let start=0;start<seen.length;start++){
    if(seen[start]||data[start*4+3]<90)continue;seen[start]=1;stack.push(start);let left=width,right=0,top=height,bottom=0,count=0;
    while(stack.length){const p=stack.pop(),x=p%width,y=Math.floor(p/width);count++;left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if((!dx&&!dy)||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const q=(y+dy)*width+x+dx;if(!seen[q]&&data[q*4+3]>=90){seen[q]=1;stack.push(q);}}
    }
    const h=bottom-top+1,w=right-left+1;if(count>=8&&h>=5&&w/h<7&&h/w<5)heights.push(h);
  }
  heights.sort((a,b)=>a-b);return heights[Math.floor(heights.length*.65)]||Math.max(5,height*.4);
}

/**
 * Cleanly isolate hand-drawn or printed circuit diagrams & physics drawings from photographed notebook paper:
 * 1) Removes uneven indoor camera shadows via O(1) local integral-image background estimation.
 * 2) Removes thin background notebook horizontal ruled lines (while preserving crossing hand-drawn vertical/diagonal wires & arrows!).
 */
export function diagramPaperToInk(image){
  const {data,width,height}=image;
  const n=width*height;
  if(width<6||height<6)return paperToInk(image);
  const luma=new Float32Array(n),origA=new Uint8Array(n),redness=new Float32Array(n);
  for(let p=0;p<n;p++){
    const i=p*4,a=data[i+3]/255;
    origA[p]=data[i+3];
    const r=data[i]*a+255*(1-a),g=data[i+1]*a+255*(1-a),b=data[i+2]*a+255*(1-a);
    luma[p]=r*.299+g*.587+b*.114;
    redness[p]=Math.max(0,r-(g+b)*.5,b-r);
  }
  const stride=width+1,integral=new Float64Array((height+1)*stride);
  for(let y=0;y<height;y++){
    let rowSum=0;const rOff=(y+1)*stride,pOff=y*stride,sOff=y*width;
    for(let x=0;x<width;x++){rowSum+=luma[sOff+x];integral[rOff+x+1]=integral[pOff+x+1]+rowSum;}
  }
  const winR=Math.max(16,Math.min(54,Math.round(Math.min(width,height)*.16)));
  const diff=new Float32Array(n),samples=[];
  for(let y=0;y<height;y++){
    const y0=Math.max(0,y-winR),y1=Math.min(height,y+winR+1);
    for(let x=0;x<width;x++){
      const x0=Math.max(0,x-winR),x1=Math.min(width,x+winR+1);
      const bg=(integral[y1*stride+x1]-integral[y0*stride+x1]-integral[y1*stride+x0]+integral[y0*stride+x0])/((y1-y0)*(x1-x0));
      const d=Math.max(0,bg-luma[y*width+x]);
      diff[y*width+x]=d;
      if(d>7&&(x+y)%2===0)samples.push(d);
    }
  }
  if(samples.length<10)return paperToInk(image);
  samples.sort((a,b)=>a-b);
  const inkPeak=Math.max(28,samples[Math.min(samples.length-1,Math.floor(samples.length*.975))]);
  const peakContrast=Math.max(26,samples[Math.min(samples.length-1,Math.floor(samples.length*.94))]);
  const floorCut=Math.max(11,Math.min(26,inkPeak*.22));

  // Detect & suppress thin printed notebook ruled lines — BOTH flat horizontal (0°) AND camera-tilted / curved lines (up to ±6°)!
  // Preserves thicker hand-drawn axes and vertical/diagonal crossing wires & arrows!
  const ruleMask=new Uint8Array(n);
  const isThinRuleAt=(x,y)=>{
    const p=y*width+x,d=diff[p];
    if(d<floorCut*.68)return false;
    if(d>=inkPeak*.64&&redness[p]<=14)return false;
    const upClear=(y>=2&&diff[(y-2)*width+x]<floorCut*.68)||(y>=3&&diff[(y-3)*width+x]<floorCut*.58);
    const dnClear=(y+2<height&&diff[(y+2)*width+x]<floorCut*.68)||(y+3<height&&diff[(y+3)*width+x]<floorCut*.58);
    return upClear&&dnClear;
  };
  const markRulePixel=(x,yc)=>{
    for(let dy=-2;dy<=2;dy++){
      const y=yc+dy;
      if(y<1||y>=height-1)continue;
      const p=y*width+x;
      if(diff[p]<floorCut*.45)continue;
      const upHasStroke=y>=3&&diff[(y-3)*width+x]>=floorCut*1.22;
      const dnHasStroke=y+3<height&&diff[(y+3)*width+x]>=floorCut*1.22;
      if(!(upHasStroke&&dnHasStroke)&&(diff[p]<inkPeak*.65||redness[p]>12))ruleMask[p]=1;
    }
  };

  const colW=Math.max(24,Math.min(52,Math.round(width/Math.max(1,Math.round(width/44)))));
  const numCols=Math.max(1,Math.ceil(width/colW));
  const colPeaks=[];
  for(let c=0;c<numCols;c++){
    const x0=c*colW,x1=Math.min(width,x0+colW),span=Math.max(1,x1-x0);
    const rowScore=new Float32Array(height);
    for(let y=2;y<height-2;y++){
      let thin=0,act=0;
      for(let x=x0;x<x1;x++){
        if(diff[y*width+x]>=floorCut*.68){
          act++;
          if(isThinRuleAt(x,y))thin++;
        }
      }
      if(thin>=span*.36&&thin>=act*.62)rowScore[y]=thin/span;
    }
    const pks=[];
    for(let y=2;y<height-2;y++){
      if(rowScore[y]<=0)continue;
      if(rowScore[y]>=rowScore[y-1]&&rowScore[y]>=rowScore[y+1]){
        if(!pks.length||y-pks[pks.length-1].y>=5)pks.push({y,s:rowScore[y],used:false});
        else if(rowScore[y]>pks[pks.length-1].s)pks[pks.length-1]={y,s:rowScore[y],used:false};
      }
    }
    colPeaks.push({xMid:(x0+x1-1)*.5,x0,x1,pks});
  }

  const maxStep=Math.max(4,Math.round(colW*.12));
  for(let c=0;c<numCols;c++){
    for(const seed of colPeaks[c].pks){
      if(seed.used)continue;
      const chain=[{c,x:colPeaks[c].xMid,pk:seed}];
      let curY=seed.y,miss=0;
      for(let nc=c+1;nc<numCols;nc++){
        let best=null,bestD=maxStep*(1+miss)+.5;
        for(const cand of colPeaks[nc].pks){
          if(cand.used)continue;
          const d=Math.abs(cand.y-curY);
          if(d<=bestD){bestD=d;best=cand;}
        }
        if(best){chain.push({c:nc,x:colPeaks[nc].xMid,pk:best});curY=best.y;miss=0;}
        else if(++miss>1)break;
      }
      const firstC=chain[0].c,lastC=chain[chain.length-1].c;
      const coveredW=colPeaks[lastC].x1-colPeaks[firstC].x0;
      const touchesEdge=firstC===0||lastC===numCols-1;
      if(coveredW>=width*.38||(touchesEdge&&chain.length>=2&&coveredW>=Math.min(width*.26,72))){
        for(const it of chain)it.pk.used=true;
        const slope=chain.length>=2?(chain[chain.length-1].pk.y-chain[0].pk.y)/Math.max(1,chain[chain.length-1].x-chain[0].x):0;
        for(let x=0;x<width;x++){
          let yEst;
          if(x<=chain[0].x)yEst=chain[0].pk.y+(x-chain[0].x)*slope;
          else if(x>=chain[chain.length-1].x)yEst=chain[chain.length-1].pk.y+(x-chain[chain.length-1].x)*slope;
          else{
            let k=0;
            while(k+1<chain.length-1&&chain[k+1].x<x)k++;
            const t=(x-chain[k].x)/Math.max(1,chain[k+1].x-chain[k].x);
            yEst=chain[k].pk.y+(chain[k+1].pk.y-chain[k].pk.y)*t;
          }
          markRulePixel(x,Math.round(yEst));
        }
      }
    }
  }

  let left=width,right=-1,top=height,bottom=-1;
  const denom=Math.max(12,peakContrast-floorCut);
  for(let p=0;p<n;p++){
    const i=p*4;
    const effDiff=ruleMask[p]?0:diff[p];
    const norm=Math.max(0,Math.min(1,(effDiff-floorCut)/denom));
    const alpha=norm<.03?0:Math.round(Math.pow(norm,.74)*origA[p]);
    data[i]=data[i+1]=data[i+2]=0;
    data[i+3]=alpha;
    if(alpha>12){
      const x=p%width,y=(p-x)/width;
      if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
    }
  }
  if(right<left)return paperToInk(image);
  const pad=3,x=Math.max(0,left-pad),y=Math.max(0,top-pad);
  return{x,y,w:Math.min(width,right+pad+1)-x,h:Math.min(height,bottom+pad+1)-y,contrast:peakContrast};
}
