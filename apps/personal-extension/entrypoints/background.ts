import { hostOf, matchItemToHost, type DecryptedItem, type LoginFields } from "@lockkeep/core";
import {
  CAPTURE_KEY,
  SESSION_KEY,
  SESSION_TTL_MS,
  type AutofillCandidate,
  type CapturedLogin,
  type RuntimeMessage,
  type VaultSession,
} from "../lib/messages";

export default defineBackground(() => {
  const captureStorage = browser.storage.session ?? browser.storage.local;
  let memorySession: VaultSession | null = null;

  async function readCaptures(): Promise<CapturedLogin[]> {
    const raw = await captureStorage.get(CAPTURE_KEY);
    const list = raw[CAPTURE_KEY];
    return Array.isArray(list) ? (list as CapturedLogin[]) : [];
  }

  async function writeCaptures(list: CapturedLogin[]): Promise<void> {
    await captureStorage.set({ [CAPTURE_KEY]: list });
    await updateBadge(list.length);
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

  function hostsMatch(a: string, b: string): boolean {
    if (!a || !b) return false;
    return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
  }

  function itemMatchesHost(item: DecryptedItem, host: string): boolean {
    if (item.type !== "login" || item.archived) return false;
    if (matchItemToHost(item, host)) return true;
    const fieldUrl = (item.fields as LoginFields).url;
    return hostsMatch(host, hostOf(typeof fieldUrl === "string" ? fieldUrl : ""));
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
            const url = message.url;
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
        void readCaptures().then((list) => sendResponse({ captures: list }));
        return true;
      }

      if (message?.type === "LK_DISMISS_CAPTURE") {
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
        const host = hostOf(sender.tab?.url);
        void (async () => {
          const session = await readSession(false);
          if (!session) {
            sendResponse({ unlocked: false, logins: [] as AutofillCandidate[] });
            return;
          }
          const logins: AutofillCandidate[] = session.items
            .filter((item) => itemMatchesHost(item, host))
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
        const host = hostOf(sender.tab?.url);
        void (async () => {
          const session = await readSession(true);
          if (!session) {
            sendResponse({ ok: false });
            return;
          }
          const item = session.items.find(
            (candidate) =>
              candidate.id === message.id && itemMatchesHost(candidate, host),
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
