export const WRITING_DEFAULTS = Object.freeze({sessionLength:800,sessionSize:0,sessionInk:0,sessionPressure:0,sizeGrowth:0,inkGrowth:0,fatigue:0,fatigueStart:40});
export const WRITING_BOUNDS = Object.freeze({sessionLength:[100,6000],sessionSize:[0,12],sessionInk:[0,40],sessionPressure:[0,100],sizeGrowth:[0,100],inkGrowth:[0,100],fatigue:[0,100],fatigueStart:[0,90]});
export const WRITING_FIELDS = Object.keys(WRITING_DEFAULTS);
export const MAX_PEN_STROKE = 2.1;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
export function randomAt(seed,index,salt=0){
  let n=Math.imul((seed|0)^Math.imul(index+1,374761393)^Math.imul(salt+1,668265263),1274126177);
  n=Math.imul(n^(n>>>13),1274126177);
  return ((n^(n>>>16))>>>0)/4294967296;
}

// Session state is coherent over a passage. Source offsets make it independent
// of page boundaries, so preview and every export use the same pen state.
export function writingDynamics(settings,offset,total,steady=false){
  if(!settings.humanize)return{size:1,opacity:1,pressure:0,roughness:0,session:0,fatigue:0};
  const n=key=>clamp(Number.isFinite(Number(settings[key]))?Number(settings[key]):WRITING_DEFAULTS[key],...WRITING_BOUNDS[key]);
  const length=Math.round(n('sessionLength')),position=Math.max(0,Number(offset)||0),session=Math.floor(position/length);
  const transition=clamp((position%length)/Math.min(36,length*.08),0,1),blend=transition*transition*(3-2*transition);
  const state=(part,salt)=>{
    if(part<=0)return 0;
    const variation=randomAt(settings.seed,part,salt)*2-1;
    return (variation<0?-1:1)*(.48+.52*Math.abs(variation));
  };
  const sessionValue=salt=>state(session-1,salt)*(1-blend)+state(session,salt)*blend;
  const start=n('fatigueStart')/100,progress=clamp(position/Math.max(1,total-1),0,1);
  const tired=Math.pow(clamp((progress-start)/(1-start),0,1),1.25)*n('fatigue')/100;
  const fatigueNoise=steady?0:tired;
  const inkGrowth=progress*n('inkGrowth')/100;
  return{
    size:1+progress*n('sizeGrowth')/100*.25+sessionValue(31)*n('sessionSize')/100+(randomAt(settings.seed,position,41)-.5)*.1*fatigueNoise,
    opacity:clamp(1+inkGrowth*.20+sessionValue(32)*n('sessionInk')/100-randomAt(settings.seed,position,42)*.16*fatigueNoise,.42,1.6),
    pressure:inkGrowth*.85+sessionValue(33)*n('sessionPressure')/100*.48+(randomAt(settings.seed,position,43)-.3)*.28*fatigueNoise,
    roughness:tired,session,fatigue:tired,
  };
}

export function writingPen(settings,{opacity=1,pressure=0}={}){
  if(!settings.humanize)return {opacity:1,pressure:0};
  const weight=clamp((settings.pressure??30)/100,0,1);
  const baseOpacity=.60+.38*(1-Math.pow(1-weight,3.7));
  const stroke=weight<=.3 ? .18*weight/.3 : .18+.99*Math.pow((weight-.3)/.7,1.2);
  const inkChange=opacity-1+pressure*(pressure<0?.50:.14);
  const weightedOpacity=inkChange<0 ? baseOpacity*(1+inkChange) : baseOpacity+(1-baseOpacity)*Math.min(1,inkChange/.4);
  const width=pressure<0 ? stroke*Math.max(.15,1+pressure*1.6) : stroke+pressure*1.08;
  return {
    opacity:clamp(weightedOpacity,.32,1),
    pressure:Math.min(MAX_PEN_STROKE,width),
  };
}

import {plainZeroGlyph} from './plain-zero.mjs?v=20261206-controls1';
export function drawPenText(ctx,text,pressure,penSeed=0,deformBoost=1){
  const zero=String(text).includes('0')&&plainZeroGlyph(ctx);
  if(!zero){paintPenText(ctx,text,pressure,penSeed,deformBoost);return;}
  for(const run of String(text).matchAll(/[^0]+|0/g)){
    ctx.save();ctx.translate(ctx.measureText(String(text).slice(0,run.index)).width,0);
    if(run[0]!=='0')paintPenText(ctx,run[0],pressure,penSeed+run.index*17,deformBoost);
    else if(zero.ch==='ellipse'){
      const t=Math.min(zero.w,zero.h)*.09+pressure*.45;ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=t;ctx.beginPath();ctx.ellipse(zero.x+zero.w/2,zero.y+zero.h/2,Math.max(.1,(zero.w-t)/2),Math.max(.1,(zero.h-t)/2),0,0,Math.PI*2);ctx.stroke();
    }else{ctx.translate(zero.x,zero.y);ctx.scale(zero.sx,zero.sy);paintPenText(ctx,zero.ch,pressure/Math.sqrt(zero.sx*zero.sy),penSeed+run.index*17,deformBoost);}
    ctx.restore();
  }
}

function paintPenText(ctx,text,pressure,penSeed=0,deformBoost=1){
  if(penSeed){
    // Real neutral gel-pen biometrics distilled from student homework corpus:
    // 1) Same-character micro-variation (`同字异形` aspect & shear drift per occurrence, amplified on rigid fonts via `deformBoost`)
    // 2) Slight right-upward stroke momentum (`横画微扬`)
    // 3) Nib-start / turn ink pooling (`起收笔墨池`) + natural rollerball ink flow breathing
    const boost=clamp(Number(deformBoost)||1,0.7,2.0);
    const rSx=1+(randomAt(penSeed,1,71)-.5)*.082*boost;
    const rSy=1+(randomAt(penSeed,2,72)-.5)*.072*boost;
    const rSkew=(randomAt(penSeed,3,73)-.5)*.078*boost-.018*boost;
    const rUp=(randomAt(penSeed,4,74)-.5)*.032*boost-.018;
    const poolAng=randomAt(penSeed,5,75)*Math.PI*2;
    const poolDist=(.20+randomAt(penSeed,6,76)*.22)*Math.sqrt(boost);
    const inkBreath=.88+randomAt(penSeed,8,78)*.20;
    ctx.save();
    ctx.rotate(rUp);
    ctx.transform(rSx,0,rSkew,rSy,0,0);
    const alpha=clamp(ctx.globalAlpha*inkBreath,0.25,1);
    if(pressure>0){
      const dynPressure=pressure*(.76+randomAt(penSeed,7,77)*.46*Math.sqrt(boost));
      ctx.globalAlpha=alpha*.60;
      ctx.strokeStyle=ctx.fillStyle;
      ctx.lineJoin='round';
      ctx.lineCap='round';
      ctx.lineWidth=dynPressure;
      ctx.strokeText(text,0,0);
    }
    // Nib-turn ink pooling pass
    ctx.globalAlpha=alpha*.24;
    ctx.fillText(text,Math.cos(poolAng)*poolDist,Math.sin(poolAng)*poolDist);
    // Main rollerball core pass (slightly translucent so overlapping strokes pool darker naturally!)
    ctx.globalAlpha=alpha*.86;
    ctx.fillText(text,0,0);
    ctx.restore();
    return;
  }
  if(pressure>0){
    const alpha=ctx.globalAlpha;
    ctx.globalAlpha=alpha*.70;
    ctx.strokeStyle=ctx.fillStyle;
    ctx.lineJoin='round';
    ctx.lineWidth=pressure;
    ctx.strokeText(text,0,0);
    ctx.globalAlpha=alpha;
  }
  ctx.fillText(text,0,0);
}
