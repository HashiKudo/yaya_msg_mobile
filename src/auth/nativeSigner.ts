import { NativeModules, Platform } from 'react-native';
import wasmBase64 from './wasmBase64';
import wasmGlueSource from './wasmGlueSource';
import { WASM_SHA256 } from './wasmHash';

interface NativeWasmSignerSpec {
  generatePa: (
    wasmBase64: string,
    glueSource: string,
    expectedSha256: string,
  ) => Promise<string | null>;
}

const NativeWasmSignerMod: NativeWasmSignerSpec | undefined =
  Platform.OS === 'ios' ? (NativeModules as any)?.NativeWasmSigner : undefined;

let nativeSignerReady = false;
let nativeSignerError = '';
let nativeSignerDisabled = false;
let inflight: Promise<string | null> | null = null;

export function isNativeWasmSignerAvailable(): boolean {
  return (
    Platform.OS === 'ios' &&
    !nativeSignerDisabled &&
    typeof NativeWasmSignerMod?.generatePa === 'function'
  );
}

export function isNativeWasmSignerReady(): boolean {
  return nativeSignerReady;
}

export function getNativeWasmSignerError(): string {
  return nativeSignerError;
}

export async function generatePaViaNativeSigner(): Promise<string | null> {
  if (!isNativeWasmSignerAvailable()) return null;
  if (inflight) return inflight;
  const run = (async () => {
    try {
      const pa = await NativeWasmSignerMod!.generatePa(wasmBase64, wasmGlueSource, WASM_SHA256);
      if (pa && typeof pa === 'string') {
        nativeSignerReady = true;
        nativeSignerError = '';
        return pa;
      }
      nativeSignerError = 'NativeWasmSigner 返回空签名';
      return null;
    } catch (e: any) {
      nativeSignerError = e?.message || String(e);
      if (/完整性校验/.test(nativeSignerError)) {
        return null;
      }
      nativeSignerDisabled = true;
      return null;
    }
  })();
  inflight = run;
  run
    .finally(() => {
      if (inflight === run) inflight = null;
    })
    .catch(() => {});
  return run;
}
