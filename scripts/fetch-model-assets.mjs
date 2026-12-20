#!/usr/bin/env node
/**
 * 下载未纳入仓库的大体积公式模型（PP-FormulaNet_plus-M）。
 *
 * 模型约 591 MB，超过 GitHub 单文件 100 MB 限制，因此没有提交进 Git，
 * 单独放在 GitHub Release 附件中。也可以设置 PAPERLY_MODEL_URL 指向自己的镜像/上游地址。
 *
 * 用法：
 *   node scripts/fetch-model-assets.mjs
 *   PAPERLY_MODEL_URL=https://example.com/model.onnx node scripts/fetch-model-assets.mjs
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = path.join(root, 'client', 'assets', 'formula-ocr-m');
const manifestPath = path.join(directory, 'manifest.json');
const manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
const meta = manifest.files?.['model.onnx'];
if (!meta?.sha256 || !meta?.bytes) throw new Error('client/assets/formula-ocr-m/manifest.json 缺少 model.onnx 的校验信息。');

const target = path.join(directory, 'model.onnx');
const url = process.env.PAPERLY_MODEL_URL || 'https://github.com/wuhaoxuan957/paperly/releases/download/v1.0.0/formula-ocr-m-model.onnx';

async function verify(file) {
  const handle = await fsp.open(file, 'r');
  try {
    const { size } = await handle.stat();
    if (size !== meta.bytes) return false;
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let position = 0;
    while (position < size) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
      if (!bytesRead) break;
      hash.update(buffer.subarray(0, bytesRead));
      position += bytesRead;
    }
    return hash.digest('hex') === meta.sha256;
  } finally {
    await handle.close();
  }
}

try {
  if (await verify(target)) {
    console.log('model.onnx 已存在并通过校验，无需下载。');
    process.exit(0);
  }
} catch {}

console.log(`正在下载 ${meta.bytes.toLocaleString('en-US')} 字节的 model.onnx`);
console.log(`来源：${url}`);
console.log(`模型来源说明：${manifest.source || '见 manifest.json'}`);
const response = await fetch(url, { redirect: 'follow' });
if (!response.ok || !response.body) throw new Error(`下载失败：HTTP ${response.status} ${response.statusText}`);

const temporary = target + '.download';
const hash = crypto.createHash('sha256');
let received = 0;
let lastReport = 0;
try {
  await pipeline(
    Readable.fromWeb(response.body),
    new Transform({
      transform(chunk, _encoding, callback) {
        hash.update(chunk);
        received += chunk.length;
        if (received - lastReport >= 32 * 1024 * 1024) {
          lastReport = received;
          process.stdout.write(`  ${(received / 1024 / 1024).toFixed(0)} MB / ${(meta.bytes / 1024 / 1024).toFixed(0)} MB\n`);
        }
        callback(null, chunk);
      },
    }),
    fs.createWriteStream(temporary),
  );
  const digest = hash.digest('hex');
  if (received !== meta.bytes) throw new Error(`文件大小不一致：期望 ${meta.bytes}，收到 ${received}`);
  if (digest !== meta.sha256) throw new Error(`SHA-256 校验失败：期望 ${meta.sha256}，实际 ${digest}`);
  await fsp.rename(temporary, target);
  console.log(`完成：${target}`);
  console.log(`SHA-256：${digest}`);
} catch (error) {
  await fsp.rm(temporary, { force: true });
  throw error;
}
