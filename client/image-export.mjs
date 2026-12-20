import {withPngDpi} from './png-dpi.mjs?v=20261123-font22';
export const LIGHT_JPEG_QUALITY=.9;
export const ZIP_JPEG_QUALITY=.82;

export function zipPhotoQuality(dpi=150){
  const d=Number(dpi)||150;
  return d>=600?.76:d>=300?.80:ZIP_JPEG_QUALITY;
}

export async function withJpegDpi(blob,dpi){
  const bytes=new Uint8Array(await blob.arrayBuffer());
  if(bytes[0]!==0xff||bytes[1]!==0xd8)throw new Error('浏览器未能生成 JPG 图片。');
  const density=Math.max(1,Math.min(65535,Math.round(dpi)));
  for(let pos=2;pos+4<=bytes.length;){
    if(bytes[pos]!==0xff)break;
    const marker=bytes[pos+1];if(marker===0xda||marker===0xd9)break;
    const length=(bytes[pos+2]<<8)|bytes[pos+3];if(length<2||pos+2+length>bytes.length)break;
    if(marker===0xe0&&length>=16&&String.fromCharCode(...bytes.slice(pos+4,pos+9))==='JFIF\0'){
      bytes[pos+11]=1;bytes[pos+12]=density>>8;bytes[pos+13]=density&255;bytes[pos+14]=density>>8;bytes[pos+15]=density&255;
      return new Blob([bytes],{type:'image/jpeg'});
    }
    pos+=2+length;
  }
  const jfif=new Uint8Array([255,224,0,16,74,70,73,70,0,1,1,1,density>>8,density&255,density>>8,density&255,0,0]);
  return new Blob([bytes.slice(0,2),jfif,bytes.slice(2)],{type:'image/jpeg'});
}

export function exportImageBlob(canvas,dpi,format='png',quality=LIGHT_JPEG_QUALITY){
  const jpeg=format==='jpg';
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('浏览器无法生成图片，请降低清晰度后重试。')),jpeg?'image/jpeg':'image/png',jpeg?quality:undefined))
    .then(blob=>jpeg?withJpegDpi(blob,dpi):withPngDpi(blob,dpi));
}

export async function packZipEntry(canvas,dpi,entryFormat='jpg'){
  const ext=entryFormat==='png'?'png':'jpg';
  const blob=await exportImageBlob(canvas,dpi,ext,ext==='jpg'?zipPhotoQuality(dpi):undefined);
  return{ext,blob,bytes:new Uint8Array(await blob.arrayBuffer())};
}
