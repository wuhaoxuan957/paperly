import {recognizeTesseractImage} from './ocr.mjs?v=20261123-font22';
export async function readFormulaWitness(pixels,options={}){
  const canvas=document.createElement('canvas');canvas.width=pixels.width+16;canvas.height=pixels.height+16;
  try{
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
    const ink=document.createElement('canvas');ink.width=pixels.width;ink.height=pixels.height;
    const image=ink.getContext('2d').createImageData(pixels.width,pixels.height);image.data.set(pixels.data);ink.getContext('2d').putImageData(image,0,0);ctx.drawImage(ink,8,8);ink.width=ink.height=1;
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('公式局部读取失败。')),'image/png'));
    const result=await recognizeTesseractImage(new File([blob],'公式核对.png',{type:'image/png'}),{...options,language:'eng',quality:'best',pageMode:'6'});
    return result.alternatives.map(a=>a.text||'');
  }finally{canvas.width=canvas.height=1;}
}
