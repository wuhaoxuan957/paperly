import coverage from './font-coverage.mjs?v=20261123-font22';
const DISPLAY_NAMES=Object.freeze({like:'清秀细笔',pingfang:'舒展随写',xinye:'细笔信笺',wang:'随性快写',chill:'自然拙笔',xihuan:'轻松手记',chenyu:'纤长手记',wenkai:'工整楷写',iansui:'圆润楷写',longcang:'流动行草',mashan:'浓墨正楷',liujian:'连笔草写',zhimang:'舒朗行书',tekitou:'日文随笔',patrick:'英文手记',kalam:'斜体手记',nanumpen:'韩文手记'});

// Bespoke human biomechanical handwriting profiles for every built-in font:
// Breaks digital print uniformity via right-hand slant, organic width/size breathing,
// phrase-level wrist arc wave, variable character spacing rhythm, and matched handwritten CJK fallbacks.
export const BUILTIN_HAND_PROFILES = Object.freeze({
  like: Object.freeze({ stretchX: 0.96, slantSkew: -0.055, tiltBias: -0.018, sizeVariation: 0.085, baselineWave: 0.072, angleJitter: 0.095, spacingJitter: 0.20, deformBoost: 1.18 }),
  pingfang: Object.freeze({ stretchX: 0.98, slantSkew: -0.068, tiltBias: -0.022, sizeVariation: 0.102, baselineWave: 0.085, angleJitter: 0.112, spacingJitter: 0.24, deformBoost: 1.22 }),
  xinye: Object.freeze({ stretchX: 0.94, slantSkew: -0.064, tiltBias: -0.020, sizeVariation: 0.095, baselineWave: 0.078, angleJitter: 0.105, spacingJitter: 0.22, handFallback: 'like', deformBoost: 1.20 }),
  wang: Object.freeze({ stretchX: 0.97, slantSkew: -0.105, tiltBias: -0.028, sizeVariation: 0.145, baselineWave: 0.115, angleJitter: 0.155, spacingJitter: 0.32, trackingOffset: -0.35, cursiveFlow: 1.35, deformBoost: 1.35 }),
  // 自然拙笔: earnest boyish student notebook rhythm — distinct big/small contrast, alternating tilt, non-uniform spacing
  chill: Object.freeze({ stretchX: 0.94, slantSkew: -0.078, tiltBias: -0.026, sizeVariation: 0.175, baselineWave: 0.135, angleJitter: 0.185, spacingJitter: 0.38, strokeDelta: -0.04, handFallback: 'pingfang', cursiveFlow: 1.28, deformBoost: 1.55 }),
  xihuan: Object.freeze({ stretchX: 0.97, slantSkew: -0.066, tiltBias: -0.020, sizeVariation: 0.120, baselineWave: 0.095, angleJitter: 0.125, spacingJitter: 0.26, handFallback: 'pingfang', deformBoost: 1.28 }),
  // 纤长手记: seamless slender handwritten Simplified fallback (`like`) + graceful elongated right-hand posture
  chenyu: Object.freeze({ stretchX: 0.905, slantSkew: -0.095, tiltBias: -0.030, sizeVariation: 0.148, baselineWave: 0.118, angleJitter: 0.152, spacingJitter: 0.32, strokeDelta: -0.08, handFallback: 'like', cursiveFlow: 1.24, deformBoost: 1.50 }),
  // 工整楷写: transforms rigid digital WenKai into authentic neat student gel-pen handwriting (natural right-hand lean, organic stroke & size rhythm)
  wenkai: Object.freeze({ stretchX: 0.925, slantSkew: -0.108, tiltBias: -0.032, sizeVariation: 0.156, baselineWave: 0.115, angleJitter: 0.150, spacingJitter: 0.32, strokeDelta: -0.06, cursiveFlow: 1.24, deformBoost: 1.65 }),
  // 圆润楷写: warm rounded student pen posture + seamless handwritten Simplified fallback (`pingfang`)
  iansui: Object.freeze({ stretchX: 0.95, slantSkew: -0.092, tiltBias: -0.028, sizeVariation: 0.145, baselineWave: 0.112, angleJitter: 0.148, spacingJitter: 0.31, strokeDelta: -0.05, handFallback: 'pingfang', cursiveFlow: 1.24, deformBoost: 1.58 }),
  // 流动行草: fast, expressive, uninhibited running-cursive flow ("再乱一点") — strong forward lean, bold size contrast, tight rapid bursts
  longcang: Object.freeze({ stretchX: 0.93, slantSkew: -0.185, tiltBias: -0.046, sizeVariation: 0.265, baselineWave: 0.195, angleJitter: 0.265, spacingJitter: 0.52, trackingOffset: -0.90, handFallback: 'wang', cursiveFlow: 1.85, deformBoost: 1.75 }),
  mashan: Object.freeze({ stretchX: 0.96, slantSkew: -0.080, tiltBias: -0.024, sizeVariation: 0.125, baselineWave: 0.098, angleJitter: 0.130, spacingJitter: 0.26, handFallback: 'pingfang', deformBoost: 1.32 }),
  liujian: Object.freeze({ stretchX: 0.95, slantSkew: -0.155, tiltBias: -0.038, sizeVariation: 0.205, baselineWave: 0.155, angleJitter: 0.210, spacingJitter: 0.42, trackingOffset: -0.60, handFallback: 'wang', cursiveFlow: 1.60, deformBoost: 1.52 }),
  zhimang: Object.freeze({ stretchX: 0.95, slantSkew: -0.138, tiltBias: -0.034, sizeVariation: 0.180, baselineWave: 0.140, angleJitter: 0.185, spacingJitter: 0.36, trackingOffset: -0.50, handFallback: 'wang', cursiveFlow: 1.50, deformBoost: 1.45 }),
  // 日文随笔: just a touch looser & more organic ("再稍微乱那么一点点") with natural kana/kanji bounce
  tekitou: Object.freeze({ stretchX: 0.965, slantSkew: -0.064, tiltBias: -0.022, sizeVariation: 0.116, baselineWave: 0.094, angleJitter: 0.118, spacingJitter: 0.25, handFallback: 'like', cursiveFlow: 1.20, deformBoost: 1.30 }),
  // 英文手记: casual real notebook English ("稍微乱一点点") — tight natural letter kerning, per-word wrist arc, variable word gaps
  patrick: Object.freeze({ stretchX: 0.95, slantSkew: -0.092, tiltBias: -0.020, sizeVariation: 0.126, baselineWave: 0.108, angleJitter: 0.138, spacingJitter: 0.28, latinTracking: 0.10, wordSpaceJitter: 0.38, handFallback: 'like', cursiveFlow: 1.25, deformBoost: 1.42 }),
  // 斜体手记: expressive fountain/gel-pen italic English — connected italic kerning, fluid forward slant, natural ascender/baseline drift
  kalam: Object.freeze({ stretchX: 0.94, slantSkew: -0.148, tiltBias: -0.026, sizeVariation: 0.138, baselineWave: 0.118, angleJitter: 0.156, spacingJitter: 0.32, latinTracking: 0.03, wordSpaceJitter: 0.42, handFallback: 'pingfang', cursiveFlow: 1.42, deformBoost: 1.48 }),
  nanumpen: Object.freeze({ stretchX: 0.97, slantSkew: -0.072, tiltBias: -0.020, sizeVariation: 0.105, baselineWave: 0.086, angleJitter: 0.115, spacingJitter: 0.24, handFallback: 'like', deformBoost: 1.25 }),
});

const font = (id, family, originalName, style, author, source, options = {}) => ({ id, family, name:DISPLAY_NAMES[id]||originalName, originalName, style, author, source, language: '中文', sample: '见字如面，把平凡的日子写成诗。', license: 'SIL OFL 1.1', file: `assets/fonts/${id}.woff`, licenseFile: `assets/fonts/${id}-LICENSE.txt`, styleProfile: BUILTIN_HAND_PROFILES[id] || null, handFallback: BUILTIN_HAND_PROFILES[id]?.handFallback || 'like', ...options });

export const BUILTIN_FONTS = [
  font('like', 'LikeJianJianTi', '栗壳坚坚体', '日常手写', '栗壳字库 · SuJian', 'https://www.maoken.com/freefonts/24987.html', { css: 'assets/fonts/like/font.css', file: null, reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: '纤细、自然，有学生时代的书写感。' }),
  font('pingfang', 'PingFangSaTuoTi', '平方洒脱体', '日常手写', '平方造字', 'https://www.maoken.com/freefonts/21988.html', { css: 'assets/fonts/pingfang/font.css', file: null, reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: '舒展随性，适合中英文混排。' }),
  font('xinye', 'PaperlyXinye', '新叶念体', '日常手写', '新叶传媒 · 李雨', 'https://mp.weixin.qq.com/s/PSmL5_9spCv1ZwntvKgmFQ', { reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: '清秀细笔，写一封认真的信。' }),
  font('wang', 'WQSXT-46231', '王强手写体', '日常手写', '王强 · pigtruman', 'https://www.zcool.com.cn/work/ZMzQ2NDU4MzY=.html', { css: 'assets/fonts/wang/font.css', file: null, reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: '放松的快写，保留真实书写节奏。' }),
  font('chill', 'PaperlyChill', '寒蝉手拙体', '日常手写', '寒蝉字型', 'https://github.com/Warren2060/ChillShouZhuo', { reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: 'ChillZhuo，带一点生拙的亲切感。' }),
  font('xihuan', 'PaperlyXihuan', '喜脉喜欢体', '日常手写', '字制区 · 探火', 'https://www.maoken.com/freefonts/22002.html', { file: 'assets/fonts/xihuan.ttf', reference: true, license: '作者声明', licenseFile: 'assets/fonts/author-licenses.txt', description: '轻松、自由的文艺手写，保留作者原始字体文件。' }),
  font('chenyu', 'PaperlyChenyu', '辰宇落雁体', '日常手写', '刘韦辰 · 王立宇', 'https://github.com/Chenyu-otf/chenyuluoyan_thin', { reference: true, language: '繁体中文', sample: '見字如面，把平凡的日子寫成詩。', description: '轻盈修长的繁体手写。简体缺字会使用后备字体。' }),
  font('wenkai', 'WenKai', '霞鹜文楷', '工整书写', '落霞孤鹜', 'https://github.com/lxgw/LxgwWenKai', { file: 'assets/wenkai.woff', licenseFile: 'assets/WenKai-OFL.txt', description: '字形清楚，适合笔记与长篇正文。' }),
  font('iansui', 'PaperlyIansui', '芫荽', '工整书写', 'But Ko', 'https://github.com/ButTaiwan/iansui', { language: '繁体中文', description: '温润工整的繁体硬笔楷书。' }),
  font('longcang', 'LongCang', '龙藏体', '行草毛笔', 'Liu Zhengjiang', 'https://github.com/google/fonts/tree/main/ofl/longcang', { file: 'assets/longcang.woff', licenseFile: 'assets/LongCang-OFL.txt', description: '流动、舒展，适合随笔与诗句。' }),
  font('mashan', 'MaShan', '马善政毛笔楷书', '行草毛笔', 'Ma ShanZheng', 'https://github.com/google/fonts/tree/main/ofl/mashanzheng', { file: 'assets/mashan.woff', licenseFile: 'assets/MaShanZheng-OFL.txt', description: '鲜明的毛笔笔锋，浓淡有致。' }),
  font('liujian', 'PaperlyLiujian', '刘建毛草', '行草毛笔', 'Liu Jian', 'https://github.com/google/fonts/tree/main/ofl/liujianmaocao', { description: '连贯的草写笔意，适合短句。' }),
  font('zhimang', 'PaperlyZhimang', '志莽行书', '行草毛笔', 'Liu Zhengjiang', 'https://github.com/google/fonts/tree/main/ofl/zhimangxing', { description: '行笔洒脱，具有自然的轻重变化。' }),
  font('tekitou', 'PaperlyTekitou', 'TekitouPoem · 适当诗', '多语手写', 'Cockatrice Digital', 'https://cktrc.com/tekitoupoem-font/', { language: '日文', reference: true, sample: '手書きの温もりを、日々のことばに。', description: '参考站同款日文手写，支持日文汉字。' }),
  font('patrick', 'PaperlyPatrick', 'Patrick Hand', '多语手写', 'Patrick Wagesreiter', 'https://github.com/google/fonts/tree/main/ofl/patrickhand', { language: '英文', sample: 'Dear you, make room for the little things.', description: '干净轻松的英文字迹。' }),
  font('kalam', 'PaperlyKalam', 'Kalam', '多语手写', 'Indian Type Foundry', 'https://github.com/google/fonts/tree/main/ofl/kalam', { language: '英文 / 天城文', sample: 'Every ordinary day has a little poetry.', description: '带一点倾斜的英文与天城文手写。' }),
  font('nanumpen', 'PaperlyNanum', 'Nanum Pen Script', '多语手写', 'Sandoll Communications', 'https://github.com/google/fonts/tree/main/ofl/nanumpenscript', { language: '韩文', sample: '손글씨에 담긴 작은 마음을 전해요.', description: '自然轻快的韩文手写。' }),
];

export const REFERENCE_CATALOG = [
  { name: '硬笔楷书', note: '参考站未注明原字体名称，可导入取得的字体文件。' },
  { name: '手写体体1', note: '参考站编号字体，可导入字体文件使用。' },
  { name: '真实-手写体2', note: '参考站编号字体，可导入字体文件使用。' },
  ...Array.from({ length: 10 }, (_, i) => ({ name: `真实-手写体${i + 3} / 加粗版`, note: '参考站编号字体，未确认公开原始字库。支持本地导入。' })),
  { name: 'pigtruman手写体', note: 'pigtruman 是王强的作者名；已有王强手写体可试写。' },
  { name: 'KimjungchulScript', note: '保留原作者发布形式，可取得字体文件后本地导入。', source: 'https://designnews.kr/en/fonts/kimjungchul-script' },
];

export const FONTS = globalThis.__paperlyFontsMap || (globalThis.__paperlyFontsMap = Object.assign(Object.fromEntries(BUILTIN_FONTS.map(item => [item.id, item.family])), { custom: 'UserHandwriting' }));
const personal = globalThis.__paperlyPersonalFonts || (globalThis.__paperlyPersonalFonts = new Map());
export const allFonts = () => [...BUILTIN_FONTS, ...personal.values()];
export const getFont = id => BUILTIN_FONTS.find(item => item.id === id) || personal.get(id);
const clampNum = (v, lo, hi, fallback) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback; };
export function sanitizeStyleProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  return {
    stretchX: clampNum(raw.stretchX, 0.72, 1.32, 1),
    slantSkew: clampNum(raw.slantSkew, -0.32, 0.32, 0),
    slantDeg: clampNum(raw.slantDeg, -18, 18, 0),
    strokeDelta: clampNum(raw.strokeDelta, -0.55, 1.15, 0),
    sizeVariation: clampNum(raw.sizeVariation, 0, 0.22, 0.06),
    baselineWave: clampNum(raw.baselineWave, 0, 0.20, 0.05),
    charSpacingHint: clampNum(raw.charSpacingHint, 0, 6, 1.5),
    pressureHint: Math.round(clampNum(raw.pressureHint, 5, 95, 35)),
    naturalnessHint: Math.round(clampNum(raw.naturalnessHint, 15, 95, 55)),
    inkHex: /^#[\da-f]{6}$/i.test(raw.inkHex || '') ? raw.inkHex.toLowerCase() : '#29466c',
    strokeRatio: clampNum(raw.strokeRatio, 0.03, 0.22, 0.085),
    aspectRatio: clampNum(raw.aspectRatio, 0.65, 1.38, 0.96),
  };
}
export function registerPersonalFont(record) {
  if (record?.cloned || /^clone_[a-f\d]{16,24}$/.test(record?.id || '')) {
    if (!/^clone_[a-f\d]{16,24}$/.test(record.id || '')) throw new Error('克隆字体标识无效。');
    const base = BUILTIN_FONTS.find(f => f.id === record.baseFontId) || BUILTIN_FONTS[0];
    const styleProfile = sanitizeStyleProfile(record.styleProfile);
    if (!styleProfile) throw new Error('字迹特征参数无效。');
    const sampleThumb = typeof record.sampleThumb === 'string' && /^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(record.sampleThumb) && record.sampleThumb.length <= 450000 ? record.sampleThumb : null;
    const item = {
      id: record.id,
      name: String(record.name || '我的专属字迹').slice(0, 80),
      family: base.family,
      baseFontId: base.id,
      cloned: true,
      styleProfile,
      sampleThumb,
      style: '我的字体',
      language: base.language || '中文',
      author: '手写照片提取',
      personal: true,
      sample: '见字如面，把平凡的日子写成诗。',
      license: '个人手写提取',
      description: String(record.description || `基于手写照片特征提取（骨架：${base.name}）`).slice(0, 140),
    };
    personal.set(item.id, item);
    FONTS[item.id] = item.family;
    return item;
  }
  if (!/^user_[a-f\d]{24}$/.test(record.id)) throw new Error('字体标识无效。');
  const item = { id: record.id, name: String(record.name).slice(0, 80), family: `Paperly_${record.id}`, style: '我的字体', language: '自定义', author: '本机导入', personal: true, sample: '见字如面，把平凡的日子写成诗。', license: '本地字体', buffer: record.buffer };
  personal.set(item.id, item); FONTS[item.id] = item.family;
  return item;
}
export function unregisterPersonalFont(id) { personal.delete(id); delete FONTS[id]; }
export function missingCharacters(id, text) {
  const fontObj = personal.get(id);
  const lookupId = fontObj?.baseFontId || id;
  const ranges = coverage[lookupId];
  if (!ranges) return [];
  return [...new Set(text)].filter(ch => {
    if (/\s/u.test(ch)) return false;
    const code = ch.codePointAt(0); let lo = 0, hi = ranges.length - 1;
    while (lo <= hi) { const mid = (lo + hi) >>> 1, [a, b] = ranges[mid]; if (code < a) hi = mid - 1; else if (code > b) lo = mid + 1; else return false; }
    return true;
  });
}
