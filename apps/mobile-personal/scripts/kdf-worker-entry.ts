import { argon2id } from "@noble/hashes/argon2.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";

declare global {
  interface Window {
    __lkDerive?: (
      id: string,
      password: string,
      saltHex: string,
      memory: number,
      iterations: number,
      parallelism: number,
    ) => void;
    ReactNativeWebView?: {
      postMessage: (msg: string) => void;
    };
  }
}

window.__lkDerive = (id, password, saltHex, memory, iterations, parallelism) => {
  try {
    const passwordBytes = new TextEncoder().encode(password);
    const salt = hexToBytes(saltHex);
    const derived = argon2id(passwordBytes, salt, {
      t: iterations,
      m: memory,
      p: parallelism,
      dkLen: 64,
    });
    const enc = derived.slice(0, 32);
    const verify = derived.slice(32);
    const encHex = bytesToHex(enc);
    const verificationHash = bytesToHex(sha256(verify));
    derived.fill(0);
    enc.fill(0);
    verify.fill(0);
    window.ReactNativeWebView?.postMessage(
      JSON.stringify({ id, encHex, verificationHash }),
    );
  } catch (err) {
    window.ReactNativeWebView?.postMessage(
      JSON.stringify({
        id,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
};
