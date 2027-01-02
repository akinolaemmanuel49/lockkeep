import { useEffect, useRef, type ComponentType, type RefObject } from "react";
import { Platform, View } from "react-native";
import WebView, {
  type WebViewMessageEvent,
  type WebViewProps,
} from "react-native-webview";

const NativeWebView = WebView as unknown as ComponentType<
  WebViewProps & { ref?: RefObject<WebView | null> }
>;
import {
  deriveKeys,
  importVaultKey,
  type DerivedKeys,
  type KDFParams,
} from "@lockkeep/core";
import { KDF_WORKER_HTML } from "./kdf-worker-html";

interface PendingJob {
  resolve: (res: { encHex: string; verificationHash: string }) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let activeBridge: {
  inject: (js: string) => void;
  ready: () => boolean;
} | null = null;
const pendingJobs = new Map<string, PendingJob>();
let nextJobId = 1;

export function KdfWorkerHost() {
  const ref = useRef<WebView | null>(null);
  const readyRef = useRef(false);

  useEffect(() => {
    if (Platform.OS === "web") return;
    activeBridge = {
      inject: (js: string) => ref.current?.injectJavaScript(js),
      ready: () => readyRef.current,
    };
    return () => {
      activeBridge = null;
      readyRef.current = false;
      for (const job of pendingJobs.values()) {
        clearTimeout(job.timer);
        job.reject(new Error("KDF worker unmounted"));
      }
      pendingJobs.clear();
    };
  }, []);

  if (Platform.OS === "web") return null;

  const onMessage = (event: WebViewMessageEvent) => {
    try {
      const msg = JSON.parse(event.nativeEvent.data) as {
        id: string;
        encHex?: string;
        verificationHash?: string;
        error?: string;
      };
      const job = pendingJobs.get(msg.id);
      if (!job) return;
      pendingJobs.delete(msg.id);
      clearTimeout(job.timer);
      if (msg.error || !msg.encHex || !msg.verificationHash) {
        job.reject(new Error(msg.error || "KDF worker failed"));
      } else {
        job.resolve({
          encHex: msg.encHex,
          verificationHash: msg.verificationHash,
        });
      }
    } catch {
      // Ignore malformed messages.
    }
  };

  return (
    <View
      pointerEvents="none"
      style={{ width: 0, height: 0, opacity: 0, position: "absolute" }}
    >
      <NativeWebView
        ref={ref}
        originWhitelist={["*"]}
        source={{ html: KDF_WORKER_HTML }}
        javaScriptEnabled
        onLoadEnd={() => {
          readyRef.current = true;
        }}
        onMessage={onMessage}
      />
    </View>
  );
}

/**
 * Derive vault keys in the hidden WebView JIT engine on native (~20-40x faster
 * than Hermes for 64 MiB Argon2id), falling back to @lockkeep/core on web.
 */
export async function deriveKeysFast(
  password: string,
  params: KDFParams,
  opts?: { extractable?: boolean },
): Promise<DerivedKeys> {
  if (Platform.OS === "web" || !activeBridge || !activeBridge.ready()) {
    return deriveKeys(password, params, opts);
  }

  const id = String(nextJobId++);
  const result = await new Promise<{
    encHex: string;
    verificationHash: string;
  }>((resolve, reject) => {
    const timer = setTimeout(() => {
      pendingJobs.delete(id);
      reject(new Error("Key derivation timed out"));
    }, 30000);
    pendingJobs.set(id, { resolve, reject, timer });

    const js = `window.__lkDerive(${JSON.stringify(id)}, ${JSON.stringify(password)}, ${JSON.stringify(params.salt)}, ${Number(params.memory)}, ${Number(params.iterations)}, ${Number(params.parallelism)}); true;`;
    activeBridge?.inject(js);
  });

  const encryptionKey = await importVaultKey(
    result.encHex,
    opts?.extractable ?? false,
  );
  return { encryptionKey, verificationHash: result.verificationHash };
}
