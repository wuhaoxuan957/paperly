export const PHOTO_LIGHT_DEFAULTS=Object.freeze({photoExposure:0,photoLightStrength:25,photoLightAngle:315,photoShadow:50,photoVignette:12});
export const PHOTO_LIGHT_BOUNDS=Object.freeze({photoExposure:[-30,30],photoLightStrength:[0,100],photoLightAngle:[0,360],photoShadow:[0,100],photoVignette:[0,100]});

export function applyPhotoLighting(ctx,width,height,settings={}, {binding={x:0,y:0,w:width,h:height}}={}) {
  const light={...PHOTO_LIGHT_DEFAULTS};
  for(const [key,[min,max]] of Object.entries(PHOTO_LIGHT_BOUNDS)){const n=Number(settings[key]);if(Number.isFinite(n))light[key]=Math.max(min,Math.min(max,n));}
  ctx.save();ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;
  if(light.photoLightStrength>0){
    const amount=Math.pow(light.photoLightStrength/100,1.24),angle=light.photoLightAngle/180*Math.PI;
    const x=Math.cos(angle),y=Math.sin(angle),radius=(Math.abs(x)*width+Math.abs(y)*height)/2;
    const dx=x*radius,dy=y*radius;
    const lighting=ctx.createLinearGradient(width/2-dx,height/2-dy,width/2+dx,height/2+dy);
    lighting.addColorStop(0,`rgba(25,31,28,${amount*.56})`);lighting.addColorStop(.48,'rgba(255,255,249,0)');lighting.addColorStop(1,`rgba(255,255,249,${amount*.34})`);
    ctx.fillStyle=lighting;ctx.fillRect(0,0,width,height);
  }
  const shadow=(light.photoShadow-50)/50;
  if(binding&&shadow){
    const {x,y,w,h}=binding;
    const color=shadow>0?'24,30,24':'255,253,239',alpha=Math.abs(shadow)*.58;
    const fold=ctx.createLinearGradient(x+w*.015,0,x+w*.32,0);
    fold.addColorStop(0,`rgba(${color},0)`);fold.addColorStop(.25,`rgba(${color},${alpha})`);fold.addColorStop(.57,`rgba(${color},${alpha*.31})`);fold.addColorStop(1,`rgba(${color},0)`);
    ctx.fillStyle=fold;ctx.fillRect(x,y,w,h);
  }
  if(light.photoVignette>0){
    const vignette=ctx.createRadialGradient(width*.5,height*.5,Math.min(width,height)*.17,width*.5,height*.5,Math.hypot(width,height)*.51);
    vignette.addColorStop(0,'rgba(20,25,22,0)');vignette.addColorStop(.33,'rgba(20,25,22,0)');vignette.addColorStop(1,`rgba(20,25,22,${Math.pow(light.photoVignette/100,1.18)*.72})`);
    ctx.fillStyle=vignette;ctx.fillRect(0,0,width,height);
  }
  if(light.photoExposure){ctx.fillStyle=light.photoExposure>0?`rgba(255,255,255,${light.photoExposure/30*.39})`:`rgba(0,0,0,${-light.photoExposure/30*.39})`;ctx.fillRect(0,0,width,height);}
  ctx.restore();
}
