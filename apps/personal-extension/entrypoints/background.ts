import { matchItemToHost, type DecryptedItem, type LoginFields } from "@lockkeep/core";
import {
  CAPTURE_KEY,
  CAPTURE_TTL_MS,
  SESSION_KEY,
  SESSION_TTL_MS,
  type AutofillCandidate,
  type CapturedLogin,
  type RuntimeMessage,
  type VaultSession,
} from "../lib/messages";

export default defineBackground(() => {
  // Never fall back to disk-backed storage.local for plaintext captures or vault keys.
  let memoryCaptures: CapturedLogin[] = [];
  let memorySession: VaultSession | null = null;

  function pruneExpiredCaptures(list: CapturedLogin[]): CapturedLogin[] {
    const cutoff = Date.now() - CAPTURE_TTL_MS;
    return list.filter((c) => {
      const ts = Date.parse(c.capturedAt);
      return Number.isFinite(ts) && ts >= cutoff;
    });
  }

  async function readCaptures(): Promise<CapturedLogin[]> {
    let list: CapturedLogin[];
    if (browser.storage.session) {
      const raw = await browser.storage.session.get(CAPTURE_KEY);
      const val = raw[CAPTURE_KEY];
      list = Array.isArray(val) ? (val as CapturedLogin[]) : [];
    } else {
      list = memoryCaptures;
    }
    const fresh = pruneExpiredCaptures(list);
    if (fresh.length !== list.length) {
      await writeCaptures(fresh);
    }
    return fresh;
  }

  async function writeCaptures(list: CapturedLogin[]): Promise<void> {
    const fresh = pruneExpiredCaptures(list);
    if (browser.storage.session) {
      await browser.storage.session.set({ [CAPTURE_KEY]: fresh });
    } else {
      memoryCaptures = fresh;
    }
    await updateBadge(fresh.length);
  }

  async function writeSession(session: VaultSession | null): Promise<void> {
    if (browser.storage.session) {
      if (session) {
        await browser.storage.session.set({ [SESSION_KEY]: session });
      } else {
        await browser.storage.session.remove(SESSION_KEY);
      }
      return;
    }
    memorySession = session;
  }

  async function readSession(touch = false): Promise<VaultSession | null> {
    let session: VaultSession | null = null;
    if (browser.storage.session) {
      const raw = await browser.storage.session.get(SESSION_KEY);
      const val = raw[SESSION_KEY] as VaultSession | undefined;
      if (val && typeof val.keyHex === "string" && Array.isArray(val.items)) {
        session = val;
      }
    } else {
      session = memorySession;
    }

    if (!session) return null;
    if (Date.now() > session.expiresAt) {
      await writeSession(null);
      return null;
    }

    if (touch) {
      session = { ...session, expiresAt: Date.now() + SESSION_TTL_MS };
      await writeSession(session);
    }
    return session;
  }

  function itemMatchesUrl(item: DecryptedItem, targetUrl: string): boolean {
    if (item.type !== "login" || item.archived || item.corrupt || !targetUrl) {
      return false;
    }
    if (matchItemToHost(item, targetUrl)) return true;
    const fieldUrl = (item.fields as LoginFields).url;
    if (typeof fieldUrl === "string" && fieldUrl.trim()) {
      return matchItemToHost(
        { type: "login", metadata: { url: fieldUrl } },
        targetUrl,
      );
    }
    return false;
  }

  function isTrustedExtensionSender(
    sender: Parameters<Parameters<typeof browser.runtime.onMessage.addListener>[0]>[1],
  ): boolean {
    return !sender.tab;
  }

  async function updateBadge(count: number): Promise<void> {
    try {
      await browser.action.setBadgeBackgroundColor({ color: "#5b5bd6" });
      await browser.action.setBadgeText({
        text: count > 0 ? String(count) : "",
      });
    } catch {
      // Badge APIs are unavailable on some browsers; capture still works.
    }
  }

  browser.runtime.onInstalled.addListener(() => {
    void readCaptures().then((list) => updateBadge(list.length));
  });

  browser.runtime.onMessage.addListener(
    (message: RuntimeMessage, sender, sendResponse) => {
      if (message?.type === "LK_CAPTURE") {
        void (async () => {
          try {
            const list = await readCaptures();
            const url = sender.url ?? message.url;
            const duplicate = list.find(
              (c) => c.url === url && c.username === message.username,
            );
            if (!duplicate) {
              list.unshift({
                id: crypto.randomUUID(),
                url,
                username: message.username,
                password: message.password,
                capturedAt: new Date().toISOString(),
              });
              await writeCaptures(list.slice(0, 20));
            }
            sendResponse({ ok: true });
          } catch {
            sendResponse({ ok: false });
          }
        })();
        return true;
      }

      if (message?.type === "LK_PENDING") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ captures: [] });
          return false;
        }
        void readCaptures().then((list) => sendResponse({ captures: list }));
        return true;
      }

      if (message?.type === "LK_DISMISS_CAPTURE") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ ok: false });
          return false;
        }
        void (async () => {
          const list = await readCaptures();
          await writeCaptures(list.filter((c) => c.id !== message.id));
          sendResponse({ ok: true });
        })();
        return true;
      }

      if (message?.type === "LK_GET_SESSION") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ session: null });
          return false;
        }
        void readSession(true).then((session) => sendResponse({ session }));
        return true;
      }

      if (message?.type === "LK_SET_SESSION") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ ok: false });
          return false;
        }
        void writeSession(message.session).then(() => sendResponse({ ok: true }));
        return true;
      }

      if (message?.type === "LK_UPDATE_SESSION_ITEMS") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ ok: false });
          return false;
        }
        void (async () => {
          const session = await readSession(false);
          if (session) {
            await writeSession({
              ...session,
              items: message.items,
              expiresAt: Date.now() + SESSION_TTL_MS,
            });
          }
          sendResponse({ ok: true });
        })();
        return true;
      }

      if (message?.type === "LK_CLEAR_SESSION") {
        if (!isTrustedExtensionSender(sender)) {
          sendResponse({ ok: false });
          return false;
        }
        void writeSession(null).then(() => sendResponse({ ok: true }));
        return true;
      }

      if (message?.type === "LK_QUERY_LOGINS") {
        if (sender.frameId !== undefined && sender.frameId !== 0) {
          sendResponse({ unlocked: false, logins: [] as AutofillCandidate[] });
          return false;
        }
        const tabUrl = sender.url ?? sender.tab?.url ?? "";
        void (async () => {
          const session = await readSession(false);
          if (!session) {
            sendResponse({ unlocked: false, logins: [] as AutofillCandidate[] });
            return;
          }
          const logins: AutofillCandidate[] = session.items
            .filter((item) => itemMatchesUrl(item, tabUrl))
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((item) => ({
              id: item.id,
              name: item.name,
              username: (item.fields as LoginFields).username ?? "",
            }));
          sendResponse({ unlocked: true, logins });
        })();
        return true;
      }

      if (message?.type === "LK_GET_CREDENTIAL") {
        if (sender.frameId !== undefined && sender.frameId !== 0) {
          sendResponse({ ok: false });
          return false;
        }
        const tabUrl = sender.url ?? sender.tab?.url ?? "";
        void (async () => {
          const session = await readSession(true);
          if (!session) {
            sendResponse({ ok: false });
            return;
          }
          const item = session.items.find(
            (candidate) =>
              candidate.id === message.id && itemMatchesUrl(candidate, tabUrl),
          );
          if (!item) {
            sendResponse({ ok: false });
            return;
          }
          const fields = item.fields as LoginFields;
          sendResponse({
            ok: true,
            username: fields.username ?? "",
            password: fields.password ?? "",
          });
        })();
        return true;
      }

      return false;
    },
  );
});
