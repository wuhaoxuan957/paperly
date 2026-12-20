// PP-FormulaNet_plus-M candidates remain subject to the separate source review.
export function decodeFormulaNetTokens(ids,tokenizer){
  const vocab=tokenizer?.model?.vocab;if(!vocab||tokenizer.decoder?.type!=='ByteLevel')throw Error('Formula tokenizer format is unsupported.');
  const bytes=[...Array.from({length:94},(_,i)=>i+33),...Array.from({length:12},(_,i)=>i+161),...Array.from({length:82},(_,i)=>i+174)],chars=[...bytes];let extra=0;
  for(let b=0;b<256;b++)if(!bytes.includes(b)){bytes.push(b);chars.push(256+extra++);}
  const map=new Map(chars.map((ch,i)=>[String.fromCodePoint(ch),bytes[i]])),inverse=new Map(Object.entries(vocab).map(([s,id])=>[id,s])),data=[];
  for(const value of ids){const id=Number(value);if(id===2)break;if(id<=2)continue;const token=inverse.get(id);if(token===undefined)throw Error('Unknown formula token.');for(const ch of token){if(!map.has(ch))throw Error('Invalid byte-level formula token.');data.push(map.get(ch));}}
  return new TextDecoder('utf-8',{fatal:true}).decode(Uint8Array.from(data)).trim();
}

export function prepareFormulaNetInput(image,canvasFactory){
  const {width,height,data}=image;if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>8e6||data?.length!==width*height*4)throw Error('Invalid formula pixels.');
  let alphaVariation=false;for(let i=3;i<data.length;i+=4)if(data[i]!==data[3]){alphaVariation=true;break;}
  const gray=new Uint8Array(width*height);let low=255,high=0;
  for(let i=0;i<gray.length;i++){const j=i*4;gray[i]=alphaVariation?255-data[j+3]:Math.round(data[j]*.299+data[j+1]*.587+data[j+2]*.114);low=Math.min(low,gray[i]);high=Math.max(high,gray[i]);}
  if(low===high)throw Error('No visible formula ink.');
  let left=width,right=-1,top=height,bottom=-1;for(let y=0;y<height;y++)for(let x=0;x<width;x++)if((gray[y*width+x]-low)/(high-low)*255<200){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
  if(right<left)throw Error('No visible formula ink.');
  const w=right-left+1,h=bottom-top+1,source=canvasFactory(w,h),ctx=source.getContext('2d'),pixels=ctx.createImageData(w,h);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,g=gray[(y+top)*width+x+left];pixels.data[i]=pixels.data[i+1]=pixels.data[i+2]=g;pixels.data[i+3]=255;}ctx.putImageData(pixels,0,0);
  const enlarged=canvasFactory(h<=w?Math.floor(384*w/h):384,h<=w?384:Math.floor(384*h/w)),large=enlarged.getContext('2d');large.imageSmoothingEnabled=true;large.imageSmoothingQuality='low';large.drawImage(source,0,0,enlarged.width,enlarged.height);
  const factor=Math.min(384/enlarged.width,384/enlarged.height),rw=Math.max(1,Math.round(enlarged.width*factor)),rh=Math.max(1,Math.round(enlarged.height*factor)),square=canvasFactory(384,384),out=square.getContext('2d');out.fillStyle='#000';out.fillRect(0,0,384,384);out.imageSmoothingEnabled=true;out.imageSmoothingQuality='high';out.drawImage(enlarged,Math.floor((384-rw)/2),Math.floor((384-rh)/2),rw,rh);
  const rgba=out.getImageData(0,0,384,384).data,tensor=Float32Array.from({length:384*384},(_,i)=>(rgba[i*4]/255-.7931)/.1738);
  source.width=source.height=enlarged.width=enlarged.height=square.width=square.height=1;return tensor;
}

export function formulaNetTex(text){
  let value=String(text).trim().replace(/(?<!\\)\$/gu,'');
  const array=value.match(/^\\begin\{array\}\s*\{\s*[clr]\s*\}\s*([\s\S]*?)\s*\\end\{array\}$/u);
  if(array&&!array[1].includes('\\\\')&&!array[1].includes('&'))value=array[1];
  // The model may emit Chinese outside math delimiters. MathJax must retain it
  // as text; it is never authorized by this syntactic conversion alone.
  value=value.replace(/[\u3400-\u9fff]+/gu,word=>`\\text{${word}}`);
  return value.replace(/\\text\{\\text\{([^{}]*)\}\}/gu,'\\text{$1}').trim();
}
