import {drawPage} from './layout.mjs?v=20261206-controls1';

export const WRITING_CONTROLS_HTML=`<details class="advanced-settings writing-dynamics" open><summary>长文笔迹变化 · 0—100%<span>+</span></summary><div>
<label class="range-label" for="sizeGrowth"><span>越往后字越大</span><output id="sizeGrowthValue">关闭</output></label><input id="sizeGrowth" type="range" min="0" max="100" value="0">
<label class="range-label" for="inkGrowth"><span>越往后墨越浓 / 笔压越重</span><output id="inkGrowthValue">关闭</output></label><input id="inkGrowth" type="range" min="0" max="100" value="0">
<p class="paper-upload-note">变化按整篇进度跨页累积。强度达到 100% 时，末尾字可比开头大约 25%。</p>
<label class="range-label" for="sessionLength"><span>每次约写多少字</span><output id="sessionLengthValue">800 字</output></label><input id="sessionLength" type="range" min="100" max="6000" step="100" value="800">
<label class="range-label" for="sessionSize"><span>分段字号变化</span><output id="sessionSizeValue">关闭</output></label><input id="sessionSize" type="range" min="0" max="100" value="0">
<label class="range-label" for="sessionInk"><span>分段墨量变化</span><output id="sessionInkValue">关闭</output></label><input id="sessionInk" type="range" min="0" max="100" value="0">
<label class="range-label" for="sessionPressure"><span>分段笔压变化</span><output id="sessionPressureValue">关闭</output></label><input id="sessionPressure" type="range" min="0" max="100" value="0">
<label class="range-label" for="fatigue"><span>越写越潦草</span><output id="fatigueValue">关闭</output></label><input id="fatigue" type="range" min="0" max="100" value="0">
<label class="range-label" for="fatigueStart"><span>从正文的什么位置开始</span><output id="fatigueStartValue">40%</output></label><input id="fatigueStart" type="range" min="0" max="90" value="40">
<div id="writingComparison" class="writing-comparison" hidden>
  <figure><figcaption>正文开头</figcaption><canvas id="openingWriting" aria-label="正文开头的笔迹"></canvas></figure>
  <figure><figcaption>正文末尾</figcaption><canvas id="closingWriting" aria-label="正文末尾的笔迹"></canvas></figure>
  <p id="writingComparisonNote" class="paper-upload-note" hidden></p>
</div>
<button id="resetWritingDynamics" class="text-button">关闭全部长文变化</button></div></details>`;

const isText=glyph=>glyph.kind!=='figure'&&glyph.ch.trim();

function sampleLine(layout,fromEnd){
  const step=fromEnd?-1:1;
  for(let i=fromEnd?layout.pages.length-1:0;i>=0&&i<layout.pages.length;i+=step){
    const page=layout.pages[i],index=fromEnd?page.findLastIndex(isText):page.findIndex(isText);
    if(index<0)continue;
    const sample=[];
    for(let j=index;j>=0&&j<page.length&&sample.length<5;j+=step){
      const glyph=page[j];
      if(glyph.kind==='figure'||Math.abs(glyph.y-page[index].y)>layout.pitch*.42)break;
      sample.push(glyph);
    }
    return sample;
  }
  return [];
}

export function renderWritingComparison(layout){
  const panel=document.getElementById('writingComparison');
  const settings=layout.settings;
  const segmented=settings.sessionSize||settings.sessionInk||settings.sessionPressure;
  panel.hidden=!settings.humanize||!(segmented||settings.sizeGrowth||settings.inkGrowth||settings.fatigue);
  if(panel.hidden)return;
  const opening=sampleLine(layout,false),closing=sampleLine(layout,true);
  if(!opening.length||!closing.length){panel.hidden=true;return;}
  const note=document.getElementById('writingComparisonNote');
  note.hidden=!segmented||closing[0].writingSession>0;
  note.textContent=note.hidden?'':`目前只有一段。正文超过 ${settings.sessionLength} 字后，会出现分段变化。`;

  const width=144,height=52;
  const span=glyphs=>Math.max(...glyphs.map(g=>g.x+g.width))-Math.min(...glyphs.map(g=>g.x));
  const zoom=Math.min(1.15,25/settings.fontSize,(width-16)/Math.max(span(opening),span(closing)));
  const sampleSettings={...settings,fontSize:settings.fontSize*zoom,useRegion:false,inkGrain:0,pageNumbers:false};
  for(const [id,glyphs] of [['openingWriting',opening],['closingWriting',closing]]){
    const xmin=Math.min(...glyphs.map(g=>g.x)),baseline=glyphs[0].y;
    const page=glyphs.map(g=>({...g,x:8+(g.x-xmin)*zoom,y:37+(g.y-baseline)*zoom,
      pressure:g.pressure*zoom,width:g.width*zoom}));
    drawPage(document.getElementById(id).getContext('2d'),{width,height,settings:sampleSettings,pages:[page]},0,
      {scale:Math.min(2,devicePixelRatio||1),paperMode:'white'});
  }
}
