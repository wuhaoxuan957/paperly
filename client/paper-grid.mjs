// Find repeated, straight grid rules after paper perspective correction.
// All pixels stay local. Ambiguous paper is left for manual calibration.
const median = numbers => {
  const sorted = [...numbers].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

function linePeaks(projection) {
  const length = projection.length, radius = Math.max(4, Math.min(18, Math.round(length / 100)));
  const prefix = new Float64Array(length + 1), strength = new Float64Array(length);
  for (let i = 0; i < length; i++) prefix[i + 1] = prefix[i] + projection[i];
  for (let i = 2; i < length - 2; i++) {
    const a = Math.max(0, i - radius), b = Math.min(length, i + radius + 1);
    strength[i] = Math.max(0, (prefix[b] - prefix[a]) / (b - a) - projection[i]);
  }
  const sorted = [...strength].sort((a, b) => a - b);
  const threshold = Math.max(2.4, sorted[Math.floor(length * .975)] * .28);
  const peaks = [];
  let start = -1;
  for (let i = 2; i <= length - 2; i++) {
    if (i < length - 2 && strength[i] >= threshold) { if (start < 0) start = i; continue; }
    if (start < 0) continue;
    let weight = 0, sum = 0, maximum = 0;
    for (let p = start; p < i; p++) { weight += strength[p]; sum += p * strength[p]; maximum = Math.max(maximum, strength[p]); }
    // Very broad dark areas are shadows or text bands, not thin printed rules.
    if (i - start <= Math.max(8, length * .012)) peaks.push({ position: sum / weight, weight: maximum });
    start = -1;
  }
  return peaks;
}

function fitAxis(peaks, length) {
  if (peaks.length < 7 || peaks.length > 260) return null;
  const minimumPitch = Math.max(7, length / 110), maximumPitch = length / 5;
  const candidates = new Map();
  for (let i = 0; i < peaks.length - 1; i++) for (let j = i + 1; j < Math.min(peaks.length, i + 4); j++) {
    const gap = peaks[j].position - peaks[i].position;
    for (let divisor = 1; divisor <= 3; divisor++) {
      const pitch = gap / divisor;
      if (pitch < minimumPitch || pitch > maximumPitch) continue;
      const key = Math.round(pitch * 2) / 2;
      candidates.set(key, (candidates.get(key) || 0) + 1 / divisor);
    }
  }
  const pitches = [...candidates].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([pitch]) => pitch);
  let best = null;
  for (const pitch of pitches) for (const anchor of peaks) {
    const tolerance = Math.min(3.5, Math.max(1.4, pitch * .085)), hits = new Map();
    for (const peak of peaks) {
      const index = Math.round((peak.position - anchor.position) / pitch);
      if (Math.abs(peak.position - anchor.position - index * pitch) > tolerance) continue;
      if (!hits.has(index) || hits.get(index).weight < peak.weight) hits.set(index, peak);
    }
    const indices = [...hits.keys()].sort((a, b) => a - b);
    let start = 0;
    for (let end = 0; end < indices.length; end++) {
      if (end && indices[end] - indices[end - 1] > 2) start = end;
      const cells = indices[end] - indices[start], observed = end - start + 1;
      if (cells < 6 || cells > 100 || observed / (cells + 1) < .90) continue;
      const points = indices.slice(start, end + 1).map(index => ({ index, ...hits.get(index) }));
      const meanI = points.reduce((n, p) => n + p.index, 0) / points.length;
      const meanP = points.reduce((n, p) => n + p.position, 0) / points.length;
      const fittedPitch = points.reduce((n, p) => n + (p.index - meanI) * (p.position - meanP), 0) / points.reduce((n, p) => n + (p.index - meanI) ** 2, 0);
      const origin = meanP - meanI * fittedPitch;
      const error = Math.sqrt(points.reduce((n, p) => n + (p.position - origin - p.index * fittedPitch) ** 2, 0) / points.length);
      const regularity = Math.max(0, 1 - error / (fittedPitch * .14));
      const coverage = cells * fittedPitch / length;
      if (regularity < .78 || coverage < .35) continue;
      const score = observed * regularity * Math.min(1, median(points.map(p => p.weight)) / 7);
      if (!best || score > best.score) best = { start: origin + indices[start] * fittedPitch, end: origin + indices[end] * fittedPitch, cells, pitch: fittedPitch, regularity, coverage, completeness: observed / (cells + 1), score };
    }
  }
  return best;
}

export function detectGridPixels({ width, height, data }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 80 || height < 80 || data?.length !== width * height * 4) return null;
  const columns = new Float64Array(width), rows = new Float64Array(height), gray = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const offset = (y * width + x) * 4, alpha = data[offset + 3] / 255;
    const value = Math.min(data[offset], data[offset + 1], data[offset + 2]) * alpha + 255 * (1 - alpha);
    gray[y * width + x] = value;
    columns[x] += value / height; rows[y] += value / width;
  }
  const rowPeaks = linePeaks(rows), columnPeaks = linePeaks(columns);
  let horizontal = fitAxis(rowPeaks, height), vertical = fitAxis(columnPeaks, width);
  if (!horizontal || !vertical) return null;
  // Dotted center guides in 田字格 are not extra writing cells. Inspect line
  // continuity inside the detected grid rather than treating every dark peak
  // as a full rule. Keep the original fit if paper has only dotted rules.
  const continuous = (peaks, across, along, isVertical) => {
    const radius = Math.max(2, Math.min(5, Math.round(across.pitch * .18)));
    return peaks.filter(peak => {
      const p = Math.round(peak.position), threshold = Math.max(3, peak.weight * .25);
      let hits = 0, total = 0;
      for (let q = Math.ceil(along.start) + 2; q < Math.floor(along.end) - 2; q++) {
        const value = (offset, offsetQ = q) => isVertical ? gray[offsetQ * width + Math.max(0, Math.min(width - 1, offset))] : gray[Math.max(0, Math.min(height - 1, offset)) * width + offsetQ];
        const center = Math.min(value(p - 1), value(p), value(p + 1));
        if ((value(p - radius) + value(p + radius)) / 2 - center > threshold) hits++;
        total++;
      }
      return total && hits / total >= .65;
    });
  };
  const solidRows = fitAxis(continuous(rowPeaks, horizontal, vertical, false), height);
  const solidColumns = fitAxis(continuous(columnPeaks, vertical, horizontal, true), width);
  if (solidRows && solidColumns) { horizontal = solidRows; vertical = solidColumns; }
  // Reject ruled paper, spreadsheets, and text tables with elongated cells.
  const aspect = vertical.pitch / horizontal.pitch;
  if (aspect < .68 || aspect > 1.48) return null;
  const region = { x: Math.max(0, vertical.start / width), y: Math.max(0, horizontal.start / height), w: (vertical.end - vertical.start) / width, h: (horizontal.end - horizontal.start) / height };
  region.w = Math.min(region.w, 1 - region.x); region.h = Math.min(region.h, 1 - region.y);
  return { rows: horizontal.cells, cols: vertical.cells, region, confidence: Math.min(horizontal.regularity, vertical.regularity, horizontal.completeness, vertical.completeness), source: 'detected' };
}

export function detectPaperGrid(image, { canvasFactory = (w, h) => { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return canvas; } } = {}) {
  const width = image.naturalWidth || image.width, height = image.naturalHeight || image.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 80 || height < 80) return null;
  const scale = Math.min(1, 1500 / Math.max(width, height));
  const canvas = canvasFactory(Math.round(width * scale), Math.round(height * scale));
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return detectGridPixels(ctx.getImageData(0, 0, canvas.width, canvas.height));
  } finally { canvas.width = 1; canvas.height = 1; }
}

export function gridSettings(grid) {
  if (!grid) return {};
  return { useRegion: true, flow: 'grid', autoFit: true, rows: grid.rows, cols: grid.cols, regionX: grid.region.x, regionY: grid.region.y, regionW: grid.region.w, regionH: grid.region.h };
}
