// Local-only RapidLaTeXOCR 0.0.9 prototype. A result is a candidate, never a review decision.
const MEAN = Math.fround(Math.fround(0.7931) * 255);
const INV_STD = Math.fround(1 / Math.fround(Math.fround(0.1738) * 255));

function imagePixels(image) {
  if (ArrayBuffer.isView(image?.data) && Number.isInteger(image.width) && Number.isInteger(image.height)) {
    if (image.width < 1 || image.height < 1 || image.width * image.height > 32_000_000 || image.data.length !== image.width * image.height * 4) {
      throw new Error('Expected nonempty RGBA ImageData, at most 32 megapixels');
    }
    return image;
  }
  if (typeof image?.getContext === 'function') {
    return imagePixels(image.getContext('2d').getImageData(0, 0, image.width, image.height));
  }
  throw new TypeError('recognize expects ImageData or a 2D canvas');
}

function grayImage(image) {
  const {width, height, data} = imagePixels(image);
  const gray = new Uint8Array(width * height);
  let alpha = data[3], hasAlphaVariation = false;
  for (let i = 3; i < data.length; i += 4) if (data[i] !== alpha) { hasAlphaVariation = true; break; }
  for (let i = 0; i < gray.length; i++) {
    const j = i * 4;
    gray[i] = hasAlphaVariation ? 255 - data[j + 3] : Math.round((299 * data[j] + 587 * data[j + 1] + 114 * data[j + 2]) / 1000);
  }
  return {width, height, data: gray};
}

function padInk(image) {
  const {width, height, data} = image;
  let low = 255, high = 0, sum = 0;
  for (const value of data) { low = Math.min(low, value); high = Math.max(high, value); }
  if (low === high) throw new Error('Image has no distinguishable ink');
  const normalized = Uint8Array.from(data, value => (value - low) / (high - low) * 255);
  for (const value of normalized) sum += value;
  const darkBackground = sum / normalized.length <= 128;
  let left = width, right = -1, top = height, bottom = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const index = y * width + x;
    if (darkBackground ? normalized[index] > 128 : normalized[index] < 128) {
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
  }
  if (right < left) throw new Error('Image has no distinguishable ink');
  const inkWidth = right - left + 1, inkHeight = bottom - top + 1;
  const outWidth = Math.ceil(inkWidth / 32) * 32, outHeight = Math.ceil(inkHeight / 32) * 32;
  const out = new Uint8Array(outWidth * outHeight).fill(255);
  for (let y = 0; y < inkHeight; y++) for (let x = 0; x < inkWidth; x++) {
    const value = normalized[(top + y) * width + left + x];
    out[y * outWidth + x] = darkBackground ? 255 - value : value;
  }
  return {width: outWidth, height: outHeight, data: out};
}

function sinc(x) { return x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x); }

function filterWeights(input, output, lanczos) {
  const scale = input / output, widen = Math.max(1, scale);
  const support = (lanczos ? 3 : 1) * widen;
  return Array.from({length: output}, (_, pixel) => {
    const center = (pixel + .5) * scale;
    const start = Math.max(0, Math.floor(center - support + .5));
    const end = Math.min(input, Math.floor(center + support + .5));
    const weights = [];
    let sum = 0;
    for (let i = start; i < end; i++) {
      const distance = Math.abs((i + .5 - center) / widen);
      const value = lanczos ? (distance < 3 ? sinc(distance) * sinc(distance / 3) : 0) : Math.max(0, 1 - distance);
      weights.push(value); sum += value;
    }
    return {start, weights: weights.map(value => value / sum)};
  });
}

// Match Pillow's separable, antialiased resampling; byte rounding happens after each axis.
function resize(image, width, height, lanczos = false) {
  if (width === image.width && height === image.height) return image;
  if (width < 1 || height < 1 || width * height > 32_000_000) throw new Error('Invalid resize dimensions');
  let intermediate = image;
  if (width !== image.width) {
    const filters = filterWeights(image.width, width, lanczos), data = new Uint8Array(width * image.height);
    for (let y = 0; y < image.height; y++) for (let x = 0; x < width; x++) {
      const {start, weights} = filters[x];
      let value = 0;
      for (let k = 0; k < weights.length; k++) value += image.data[y * image.width + start + k] * weights[k];
      data[y * width + x] = Math.max(0, Math.min(255, Math.round(value)));
    }
    intermediate = {width, height: image.height, data};
  }
  if (height === intermediate.height) return intermediate;
  const filters = filterWeights(intermediate.height, height, lanczos), data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const {start, weights} = filters[y];
    let value = 0;
    for (let k = 0; k < weights.length; k++) value += intermediate.data[(start + k) * width + x] * weights[k];
    data[y * width + x] = Math.max(0, Math.min(255, Math.round(value)));
  }
  return {width, height, data};
}

function minmaxSize(image) {
  const ratio = Math.max(image.width / 672, image.height / 192);
  let output = ratio > 1 ? resize(image, Math.max(1, Math.floor(image.width / ratio)), Math.max(1, Math.floor(image.height / ratio))) : image;
  if (output.width >= 32 && output.height >= 32) return output;
  const width = Math.max(32, output.width), height = Math.max(32, output.height);
  const data = new Uint8Array(width * height).fill(255);
  for (let y = 0; y < output.height; y++) data.set(output.data.subarray(y * output.width, (y + 1) * output.width), y * width);
  return {width, height, data};
}

export function prepareRapidFormulaInput(image) {
  return minmaxSize(padInk(grayImage(image)));
}

function tensorPixels(image) {
  return Float32Array.from(image.data, value => Math.fround(Math.fround(value - MEAN) * INV_STD));
}

function argmax(data, start = 0, end = data.length) {
  let best = start;
  for (let index = start + 1; index < end; index++) if (data[index] > data[best]) best = index;
  if (!Number.isFinite(data[best])) throw new Error('Model returned non-finite logits');
  return best - start;
}

export function decodeRapidFormulaTokens(tokens, tokenizer) {
  const vocab = tokenizer?.model?.vocab;
  if (!vocab || tokenizer.decoder !== null) throw new Error('Expected the RapidLaTeXOCR 0.0.9 tokenizer');
  const inverse = new Map(Object.entries(vocab).map(([token, id]) => [id, token]));
  return tokens.filter(id => id > 2).map(id => {
    if (!inverse.has(id)) throw new Error(`Unknown formula token ${id}`);
    return inverse.get(id);
  }).join('').replaceAll(' ', '').replaceAll('Ġ', ' ').trim();
}

export function postProcessRapidFormula(text) {
  let result = text.replace(/\\(?:operatorname|mathrm|text|mathbf)\s?\*? \{.*?\}/g, match => match.replaceAll(' ', ''));
  while (true) {
    const previous = result;
    result = result.replace(/(?!\\ )([\W_^\d])\s+?([\W_^\d])/g, '$1$2')
      .replace(/(?!\\ )([\W_^\d])\s+?([a-zA-Z])/g, '$1$2')
      .replace(/([a-zA-Z])\s+?([\W_^\d])/g, '$1$2');
    if (result === previous) return result;
  }
}

export async function createRapidFormulaRecognizer({ort, loadModel, maxTokens = 192} = {}) {
  if (!ort?.InferenceSession || !ort?.Tensor || typeof loadModel !== 'function') throw new TypeError('Provide local ORT and loadModel(filename)');
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > 512) throw new RangeError('maxTokens must be 1..512');
  const tokenizerAsset = await loadModel('tokenizer.json');
  const tokenizer = typeof tokenizerAsset === 'string' ? JSON.parse(tokenizerAsset) : tokenizerAsset?.model ? tokenizerAsset : JSON.parse(new TextDecoder().decode(tokenizerAsset));
  const sessions = [];
  try {
    for (const name of ['image_resizer', 'encoder', 'decoder']) {
      sessions.push(await ort.InferenceSession.create(await loadModel(`${name}.onnx`), {executionProviders: ['wasm'], graphOptimizationLevel: 'all'}));
    }
  } catch (error) { await Promise.all(sessions.map(session => session.release())); throw error; }
  const [resizer, encoder, decoder] = sessions;
  let busy = false;
  return {
    metadata: Object.fromEntries(['image_resizer', 'encoder', 'decoder'].map((name, i) => [name, {inputs: sessions[i].inputNames, outputs: sessions[i].outputNames}])),
    async recognize(image, {signal} = {}) {
      if (busy) throw new Error('Formula recognizer is already running');
      busy = true;
      const started = performance.now();
      const checkAbort = () => { if (signal?.aborted) throw signal.reason || new Error('Formula recognition aborted'); };
      try {
        checkAbort();
        const input = prepareRapidFormulaInput(image), resizeSteps = [];
        let ratio = 1, width = input.width, height = input.height, pixels;
        for (let iteration = 0; iteration < 10; iteration++) {
          checkAbort();
          height = Math.max(1, Math.floor(height * ratio));
          pixels = padInk(minmaxSize(resize(input, width, height, ratio <= 1)));
          const tensor = new ort.Tensor('float32', tensorPixels(pixels), [1, 1, pixels.height, pixels.width]);
          const output = await resizer.run({[resizer.inputNames[0]]: tensor});
          width = (argmax(output[resizer.outputNames[0]].data) + 1) * 32;
          resizeSteps.push({width: pixels.width, height: pixels.height, predictedWidth: width});
          tensor.dispose?.();
          Object.values(output).forEach(value => value.dispose?.());
          if (width === pixels.width) break;
          ratio = width / pixels.width;
        }
        const inputTensor = new ort.Tensor('float32', tensorPixels(pixels), [1, 1, pixels.height, pixels.width]);
        const encoded = await encoder.run({[encoder.inputNames[0]]: inputTensor});
        inputTensor.dispose?.();
        const context = encoded[encoder.outputNames[0]], tokens = [1];
        try {
          for (let iteration = 0; iteration < maxTokens; iteration++) {
            checkAbort();
            const tokenTensor = new ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length]);
            const mask = new ort.Tensor('bool', new Uint8Array(tokens.length).fill(1), [1, tokens.length]);
            const output = await decoder.run({[decoder.inputNames[0]]: tokenTensor, [decoder.inputNames[1]]: mask, [decoder.inputNames[2]]: context});
            const logits = output[decoder.outputNames[0]], vocabularySize = logits.dims.at(-1);
            const token = argmax(logits.data, logits.data.length - vocabularySize);
            tokens.push(token);
            tokenTensor.dispose?.(); mask.dispose?.();
            Object.values(output).forEach(value => value.dispose?.());
            if (token === 2) break;
          }
        } finally { Object.values(encoded).forEach(value => value.dispose?.()); }
        const generated = tokens.slice(1), terminated = generated.at(-1) === 2;
        return {tex: postProcessRapidFormula(decodeRapidFormulaTokens(generated, tokenizer)), tokens: generated, terminated, requiresReview: true, seconds: (performance.now() - started) / 1000, inputSize: [pixels.width, pixels.height], resizeSteps};
      } finally { busy = false; }
    },
    async dispose() { if (busy) throw new Error('Cannot dispose while recognition is running'); await Promise.all(sessions.map(session => session.release())); },
  };
}

