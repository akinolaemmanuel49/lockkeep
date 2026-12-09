import { CAPTURE_KEY, type CapturedLogin, type RuntimeMessage } from "../lib/messages";

export default defineBackground(() => {
  const storage = browser.storage.session ?? browser.storage.local;

  async function readCaptures(): Promise<CapturedLogin[]> {
    const raw = await storage.get(CAPTURE_KEY);
    const list = raw[CAPTURE_KEY];
    return Array.isArray(list) ? (list as CapturedLogin[]) : [];
  }

  async function writeCaptures(list: CapturedLogin[]): Promise<void> {
    await storage.set({ [CAPTURE_KEY]: list });
    await updateBadge(list.length);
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
    (message: RuntimeMessage, _sender, sendResponse) => {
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

      return false;
    },
  );
});
