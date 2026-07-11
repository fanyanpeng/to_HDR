import createModule from "./open_ultrahdr.js";

let modulePromise;
const getModule = () => modulePromise ||= createModule({ locateFile: path => path.endsWith(".wasm") ? new URL("./open_ultrahdr.wasm", import.meta.url).href : path });

export async function encodeUltraHdr(sdrBuffer, hdrBuffer, options) {
  const module = await getModule();
  const result = module.encodeUltraHdr(new Uint8Array(sdrBuffer), new Float32Array(hdrBuffer), options);
  return result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength);
}

export async function probeUltraHdr(buffer) {
  const module = await getModule();
  return module.probeUltraHdr(new Uint8Array(buffer));
}
