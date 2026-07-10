import { encodeOpenEXR, encodeRadianceHDR } from "./hdr-codec.js";

const $ = (selector) => document.querySelector(selector);
const elements = {
  fileInput: $("#fileInput"), dropZone: $("#dropZone"), emptyState: $("#emptyState"), sourcePreview: $("#sourcePreview"), hdrPreview: $("#hdrPreview"), previewOverlay: $("#previewOverlay"), previewModeLabel: $("#previewModeLabel"), previewDimensions: $("#previewDimensions"), fileInfo: $("#fileInfo"), stops: $("#stops"), protect: $("#protect"), stopsValue: $("#stopsValue"), protectValue: $("#protectValue"), peakValue: $("#peakValue"), linearValue: $("#linearValue"), bundleExport: $("#bundleExport"), hdrExport: $("#hdrExport"), exrExport: $("#exrExport"), sourceExport: $("#sourceExport"), toast: $("#toast"), displayBadge: $("#displayBadge"), viewButtons: document.querySelectorAll("[data-view]")
};

const state = { file: null, baseUrl: "", width: 0, height: 0, imageData: null, hdrPixels: null, gainMap: null, sourceName: "photo", sourceMime: "image/jpeg", view: "sdr", maxNits: 0, processing: false };
const MAX_PIXELS = 8_000_000;

function toast(message, duration = 3600) {
  clearTimeout(toast.timer);
  elements.toast.textContent = message;
  elements.toast.classList.add("show");
  toast.timer = setTimeout(() => elements.toast.classList.remove("show"), duration);
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes)) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let unit = 0;
  while (bytes >= 1024 && unit < units.length - 1) { bytes /= 1024; unit++; }
  return `${bytes.toFixed(unit ? 1 : 0)} ${units[unit]}`;
}

function baseName(name) { return name.replace(/\.[^/.]+$/, "") || "photo"; }
function fileExt(name) { return (name.match(/\.([^.]+)$/)?.[1] || "bin").toLowerCase(); }
function updateSliderFill(input) { const progress = ((+input.value - +input.min) / (+input.max - +input.min)) * 100; input.style.setProperty("--progress", `${progress}%`); }
function srgbToLinear(value) { return value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4; }
function linearToSrgb(value) { return value <= .0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - .055; }
function smoothstep(edge0, edge1, x) { const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0))); return t * t * (3 - 2 * t); }

function setDisplayCapability() {
  const dynamicRange = window.matchMedia?.("(dynamic-range: high)")?.matches;
  const p3 = CSS.supports?.("color", "color(display-p3 1 1 1)");
  elements.displayBadge.textContent = dynamicRange ? "HDR 显示器 · 已检测" : p3 ? "广色域 SDR 显示器" : "标准 SDR 显示器";
}

async function decodeImage(file) {
  if ("createImageBitmap" in window) {
    try { return await createImageBitmap(file, { colorSpaceConversion: "default", imageOrientation: "from-image" }); } catch { /* fallback below */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally { URL.revokeObjectURL(url); }
}

async function loadFile(file) {
  if (!file?.type.startsWith("image/")) { toast("请选择一张图像文件。"); return; }
  if (file.size > 150 * 1024 * 1024) { toast("文件超过 150 MB；请使用较小的照片以保障浏览器稳定性。"); return; }
  setBusy(true, "正在读取照片…");
  try {
    const image = await decodeImage(file);
    const originalWidth = image.width || image.naturalWidth;
    const originalHeight = image.height || image.naturalHeight;
    const scale = Math.min(1, Math.sqrt(MAX_PIXELS / (originalWidth * originalHeight)));
    const width = Math.max(1, Math.round(originalWidth * scale));
    const height = Math.max(1, Math.round(originalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    ctx.drawImage(image, 0, 0, width, height);
    image.close?.();
    if (state.baseUrl) URL.revokeObjectURL(state.baseUrl);
    state.file = file; state.baseUrl = URL.createObjectURL(file); state.width = width; state.height = height; state.imageData = ctx.getImageData(0, 0, width, height); state.sourceName = baseName(file.name); state.sourceMime = file.type || "application/octet-stream";
    elements.sourcePreview.src = state.baseUrl;
    elements.sourcePreview.hidden = false; elements.hdrPreview.hidden = true; elements.emptyState.hidden = true; elements.previewOverlay.hidden = false;
    elements.previewDimensions.textContent = `${originalWidth} × ${originalHeight}${scale < 1 ? " · HDR 层已缩放至 8 MP" : ""}`;
    elements.fileInfo.classList.remove("is-empty");
    elements.fileInfo.innerHTML = `<span class="file-icon">✦</span><div><strong title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</strong><small>${formatBytes(file.size)} · SDR 基底完整保留</small></div>`;
    elements.stops.disabled = false; elements.protect.disabled = false;
    elements.sourceExport.disabled = false;
    await rebuildHDR();
  } catch (error) {
    console.error(error);
    toast("此浏览器无法读取该图像格式。请转为 JPG、PNG、WebP 或 AVIF 后再试。");
  } finally { setBusy(false); }
}

function escapeHtml(value) { return value.replace(/[&<>'"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", "\"": "&quot;" })[char]); }

async function rebuildHDR() {
  if (!state.imageData || state.processing) return;
  state.processing = true;
  setBusy(true, "正在重建 HDR 高光…");
  await new Promise(requestAnimationFrame);
  try {
    const { data } = state.imageData;
    const pixels = new Float32Array(state.width * state.height * 3);
    const gainMap = new Uint8Array(state.width * state.height);
    const stops = Number(elements.stops.value);
    const protect = Number(elements.protect.value) / 100;
    const threshold = Math.max(.08, protect * protect * .8);
    let peak = 1;
    for (let source = 0, rgb = 0, index = 0; source < data.length; source += 4, rgb += 3, index++) {
      const r = srgbToLinear(data[source] / 255);
      const g = srgbToLinear(data[source + 1] / 255);
      const b = srgbToLinear(data[source + 2] / 255);
      const luminance = .2126 * r + .7152 * g + .0722 * b;
      const highlight = smoothstep(threshold, .98, luminance);
      const gainStops = stops * highlight * highlight;
      const gain = 2 ** gainStops;
      pixels[rgb] = r * gain; pixels[rgb + 1] = g * gain; pixels[rgb + 2] = b * gain;
      gainMap[index] = Math.round((gainStops / stops) * 255);
      peak = Math.max(peak, pixels[rgb], pixels[rgb + 1], pixels[rgb + 2]);
    }
    state.hdrPixels = pixels; state.gainMap = gainMap; state.maxNits = Math.round(203 * peak);
    elements.peakValue.textContent = `${state.maxNits.toLocaleString()} nit`;
    elements.linearValue.textContent = `${peak.toFixed(2)}× SDR 白点`;
    renderHDRPreview();
    for (const button of [elements.bundleExport, elements.hdrExport, elements.exrExport]) button.disabled = false;
  } finally { state.processing = false; setBusy(false); }
}

function renderHDRPreview() {
  if (!state.hdrPixels) return;
  const canvas = elements.hdrPreview;
  canvas.width = state.width; canvas.height = state.height;
  const ctx = canvas.getContext("2d", { colorSpace: "srgb" });
  const output = ctx.createImageData(state.width, state.height);
  const source = output.data;
  const exposure = .82;
  for (let input = 0, index = 0; input < state.hdrPixels.length; input += 3, index += 4) {
    for (let channel = 0; channel < 3; channel++) {
      const linear = state.hdrPixels[input + channel] * exposure;
      const toneMapped = linear / (1 + linear);
      source[index + channel] = Math.round(Math.max(0, Math.min(1, linearToSrgb(toneMapped))) * 255);
    }
    source[index + 3] = 255;
  }
  ctx.putImageData(output, 0, 0);
  if (state.view === "hdr") setView("hdr");
}

function setView(view) {
  state.view = view;
  for (const button of elements.viewButtons) button.classList.toggle("active", button.dataset.view === view);
  const showHDR = view === "hdr" && state.hdrPixels;
  elements.sourcePreview.hidden = !!showHDR;
  elements.hdrPreview.hidden = !showHDR;
  elements.previewModeLabel.textContent = showHDR ? "HDR · SDR 预览模拟" : "SDR · 原始文件";
}

function setBusy(busy, message = "") {
  document.body.classList.toggle("busy", busy);
  if (message) elements.displayBadge.textContent = message;
  if (!busy) setDisplayCapability();
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function writeUint16(array, offset, value) { array[offset] = value & 255; array[offset + 1] = value >>> 8; }
function writeUint32(array, offset, value) { array[offset] = value & 255; array[offset + 1] = value >>> 8; array[offset + 2] = value >>> 16; array[offset + 3] = value >>> 24; }
function concatBytes(chunks) { const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0); const output = new Uint8Array(length); let offset = 0; for (const chunk of chunks) { output.set(chunk, offset); offset += chunk.length; } return output; }
function textBytes(value) { return new TextEncoder().encode(value); }
function createRadianceHDR() { return new Blob([encodeRadianceHDR(state.width, state.height, state.hdrPixels)], { type: "image/vnd.radiance" }); }
function createEXR() { return new Blob([encodeOpenEXR(state.width, state.height, state.hdrPixels)], { type: "image/x-exr" }); }

function canvasBlob(canvas, type) { return new Promise((resolve) => canvas.toBlob(resolve, type)); }
async function gainMapBlob() {
  const canvas = document.createElement("canvas"); canvas.width = state.width; canvas.height = state.height;
  const ctx = canvas.getContext("2d"); const output = ctx.createImageData(state.width, state.height);
  for (let pixel = 0, byte = 0; pixel < state.gainMap.length; pixel++, byte += 4) { const value = state.gainMap[pixel]; output.data[byte] = value; output.data[byte + 1] = value; output.data[byte + 2] = value; output.data[byte + 3] = 255; }
  ctx.putImageData(output, 0, 0);
  return canvasBlob(canvas, "image/png");
}

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) { crc ^= byte; for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return (crc ^ -1) >>> 0;
}
function zipStore(files) {
  const local = []; const central = []; let offset = 0;
  for (const file of files) {
    const name = textBytes(file.name); const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data); const crc = crc32(data);
    const localHeader = new Uint8Array(30 + name.length); writeUint32(localHeader, 0, 0x04034b50); writeUint16(localHeader, 4, 20); writeUint16(localHeader, 6, 0x0800); writeUint16(localHeader, 8, 0); writeUint32(localHeader, 14, crc); writeUint32(localHeader, 18, data.length); writeUint32(localHeader, 22, data.length); writeUint16(localHeader, 26, name.length); localHeader.set(name, 30);
    local.push(localHeader, data);
    const centralHeader = new Uint8Array(46 + name.length); writeUint32(centralHeader, 0, 0x02014b50); writeUint16(centralHeader, 4, 20); writeUint16(centralHeader, 6, 20); writeUint16(centralHeader, 8, 0x0800); writeUint16(centralHeader, 10, 0); writeUint32(centralHeader, 16, crc); writeUint32(centralHeader, 20, data.length); writeUint32(centralHeader, 24, data.length); writeUint16(centralHeader, 28, name.length); writeUint32(centralHeader, 42, offset); centralHeader.set(name, 46);
    central.push(centralHeader); offset += localHeader.length + data.length;
  }
  const centralBytes = concatBytes(central); const end = new Uint8Array(22); writeUint32(end, 0, 0x06054b50); writeUint16(end, 8, files.length); writeUint16(end, 10, files.length); writeUint32(end, 12, centralBytes.length); writeUint32(end, 16, offset);
  return new Blob([...local, centralBytes, end], { type: "application/zip" });
}

async function exportBundle() {
  setBusy(true, "正在打包无损 SDR 基底与 HDR 图层…");
  try {
    const map = await gainMapBlob(); const original = new Uint8Array(await state.file.arrayBuffer()); const mapBytes = new Uint8Array(await map.arrayBuffer());
    const manifest = { schema: "com.lumora.hdr-gain-map/1", createdAt: new Date().toISOString(), source: { filename: state.file.name, mediaType: state.sourceMime, bytesPreserved: true }, gainMap: { filename: "hdr-gainmap.png", encoding: "grayscale-log2-gain", width: state.width, height: state.height, maxBoostStops: Number(elements.stops.value), midtoneProtection: Number(elements.protect.value) / 100, referenceWhiteNits: 203, estimatedPeakNits: state.maxNits }, note: "The source file is the exact SDR fallback. Combine it with hdr-gainmap.png using the manifest parameters for adaptive HDR rendering." };
    const readme = "LUMORA HDR ADAPTIVE PACKAGE\n\n1. sdr-base.* is the untouched source file and the exact SDR fallback.\n2. hdr-gainmap.png stores log2 gain in grayscale (0..255).\n3. manifest.json contains the reconstruction parameters.\n\nThis portable package preserves SDR bytes while storing a separate HDR reconstruction layer.\n";
    const archive = zipStore([{ name: `sdr-base.${fileExt(state.file.name)}`, data: original }, { name: "hdr-gainmap.png", data: mapBytes }, { name: "manifest.json", data: textBytes(JSON.stringify(manifest, null, 2)) }, { name: "README.txt", data: textBytes(readme) }]);
    downloadBlob(archive, `${state.sourceName}-adaptive-hdr.zip`); toast("自适应 HDR 包已导出：其中包含未改动的 SDR 原始文件。");
  } finally { setBusy(false); }
}

async function exportHDR() { setBusy(true, "正在编码 Radiance HDR…"); await new Promise(requestAnimationFrame); try { downloadBlob(createRadianceHDR(), `${state.sourceName}-hdr-${elements.stops.value}ev.hdr`); toast("Radiance HDR 已导出。"); } finally { setBusy(false); } }
async function exportEXR() { if (state.width * state.height > MAX_PIXELS) return; setBusy(true, "正在编码 32-bit Float OpenEXR…"); await new Promise(requestAnimationFrame); try { downloadBlob(createEXR(), `${state.sourceName}-hdr-${elements.stops.value}ev.exr`); toast("OpenEXR 已导出。"); } finally { setBusy(false); } }

elements.fileInput.addEventListener("change", (event) => loadFile(event.target.files[0]));
for (const eventName of ["dragenter", "dragover"]) elements.dropZone.addEventListener(eventName, (event) => { event.preventDefault(); elements.dropZone.classList.add("dragging"); });
for (const eventName of ["dragleave", "drop"]) elements.dropZone.addEventListener(eventName, (event) => { event.preventDefault(); elements.dropZone.classList.remove("dragging"); });
elements.dropZone.addEventListener("drop", (event) => loadFile(event.dataTransfer.files[0]));
for (const input of [elements.stops, elements.protect]) { updateSliderFill(input); input.addEventListener("input", () => { updateSliderFill(input); elements.stopsValue.value = `+${Number(elements.stops.value).toFixed(1)} EV`; elements.protectValue.value = `${elements.protect.value}%`; clearTimeout(input.rebuildTimer); input.rebuildTimer = setTimeout(rebuildHDR, 120); }); }
for (const button of elements.viewButtons) button.addEventListener("click", () => setView(button.dataset.view));
elements.bundleExport.addEventListener("click", exportBundle); elements.hdrExport.addEventListener("click", exportHDR); elements.exrExport.addEventListener("click", exportEXR);
elements.sourceExport.addEventListener("click", () => state.file && downloadBlob(state.file, state.file.name));
setDisplayCapability();
