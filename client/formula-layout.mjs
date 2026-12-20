export const FORMULA_LAYOUT_DEFAULTS=Object.freeze({formulaScale:100,formulaGap:2,formulaAlign:'left',preserveFontShape:false});
export const FORMULA_LAYOUT_BOUNDS=Object.freeze({formulaScale:[60,160],formulaGap:[0,40]});
export const FORMULA_LAYOUT_FIELDS=Object.keys(FORMULA_LAYOUT_BOUNDS);
export const FORMULA_LAYOUT_HTML=`<section class="formula-layout-settings" aria-labelledby="formulaLayoutTitle"><h3 id="formulaLayoutTitle">公式与正文排版</h3>
<label class="checkbox-row"><input id="preserveFontShape" type="checkbox">保持字库原始字形</label><p class="paper-upload-note">默认开启真实手写字形微变（模拟真人手腕倾角、轻重快慢与同字异形）；勾选后保留字库原始等宽比例。</p>
<label class="range-label" for="formulaScale"><span id="formulaScaleLabel">公式整体大小</span><output id="formulaScaleValue">100%</output></label><input id="formulaScale" type="range" min="60" max="160" value="100">
<label class="range-label" for="formulaGap"><span>独立公式前后留白</span><output id="formulaGapValue">2 px</output></label><input id="formulaGap" type="range" min="0" max="40" value="2">
<label class="figure-field" for="formulaAlign">公式对齐<select id="formulaAlign"><option value="left">左对齐</option><option value="center">居中</option></select></label>
<p class="paper-upload-note">数学、电子信息、物理等公式共用排版与笔迹参数。识别并对照原图通过的内容转成文字；其余保留原形，去底色并统一大小、墨色和轻重。分式与上下标保持结构，连续项自然紧贴。</p><button id="resetFormulaLayout" class="text-button">恢复公式排版</button></section>`;
