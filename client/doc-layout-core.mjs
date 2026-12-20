export function layoutTensorPixels(image){
  if(image.width!==480||image.height!==480)throw new Error('Layout input must be 480 × 480.');
  const size=480*480,data=new Float32Array(size*3),mean=[.485,.456,.406],std=[.229,.224,.225];
  for(let i=0;i<size;i++)for(let c=0;c<3;c++)data[c*size+i]=(image.data[i*4+c]/255-mean[c])/std[c];return data;
}
export function decodeDocumentBoxes(data,labels,width,height){
  const boxes=[];
  for(let i=0;i<data.length;i+=6){
    const label=labels[Math.round(data[i])],score=data[i+1],x=Math.max(0,data[i+2]),y=Math.max(0,data[i+3]),right=Math.min(width,data[i+4]),bottom=Math.min(height,data[i+5]);
    if(!label||score<(label==='formula'?.3:.45)||right-x<3||bottom-y<3)continue;
    boxes.push({label,score,x,y,w:right-x,h:bottom-y});
  }
  return boxes;
}
