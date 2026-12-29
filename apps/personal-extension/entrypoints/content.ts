import type {
  AutofillCandidate,
  DockSide,
  RuntimeMessage,
} from "../lib/messages";

function isVisibleInput(input: HTMLInputElement): boolean {
  if (input.disabled || input.readOnly) return false;
  const style = window.getComputedStyle(input);
  if (style.display === "none" || style.visibility === "hidden") return false;
  if (input.offsetParent === null && style.position !== "fixed") return false;
  const rect = input.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function visiblePasswordFields(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="password"]'),
  ).filter(isVisibleInput);
}

function setNativeValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )?.set;
  if (setter) setter.call(input, value);
  else input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

function findUsernameInput(password: HTMLInputElement): HTMLInputElement | null {
  const form = password.form;
  const scope: ParentNode = form ?? document;
  const candidates = Array.from(
    scope.querySelectorAll<HTMLInputElement>(
      'input[autocomplete="username"], input[type="email"], input[type="text"], input:not([type])',
    ),
  ).filter((input) => input !== password && isVisibleInput(input));
  const before = candidates.filter(
    (input) =>
      input.compareDocumentPosition(password) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return before[before.length - 1] ?? candidates[0] ?? null;
}

function findStandaloneUsernameInput(
  anchorInput?: HTMLInputElement | null,
): HTMLInputElement | null {
  if (
    anchorInput &&
    anchorInput.type !== "password" &&
    isVisibleInput(anchorInput)
  ) {
    return anchorInput;
  }
  const candidates = Array.from(
    document.querySelectorAll<HTMLInputElement>(
      'input[autocomplete="username"], input[type="email"], input[name*="user" i], input[name*="email" i]',
    ),
  ).filter(isVisibleInput);
  return candidates[0] ?? null;
}

function fillCredentials(
  username: string,
  password: string,
  anchorInput?: HTMLInputElement | null,
): boolean {
  const fields = visiblePasswordFields();
  const firstField = fields[0];
  if (firstField) {
    const target =
      anchorInput &&
      anchorInput.type === "password" &&
      isVisibleInput(anchorInput)
        ? anchorInput
        : firstField;
    const userInput =
      anchorInput &&
      anchorInput !== target &&
      anchorInput.type !== "password" &&
      isVisibleInput(anchorInput)
        ? anchorInput
        : findUsernameInput(target);
    if (userInput && username) setNativeValue(userInput, username);
    setNativeValue(target, password);
    target.focus();
    return true;
  }

  const userInput = findStandaloneUsernameInput(anchorInput);
  if (userInput && username) {
    setNativeValue(userInput, username);
    userInput.focus();
    return true;
  }
  return false;
}

function captureSubmission(): void {
  const fields = visiblePasswordFields();
  const passwordInput = fields.find((input) => input.value.length > 0);
  if (!passwordInput) return;
  const userInput = findUsernameInput(passwordInput);
  const username = userInput?.value?.trim() ?? "";
  if (!username && !passwordInput.value) return;
  void browser.runtime.sendMessage({
    type: "LK_CAPTURE",
    username,
    password: passwordInput.value,
    url: location.href,
  } satisfies RuntimeMessage);
}

function isLoginInput(el: Element | null): el is HTMLInputElement {
  if (!(el instanceof HTMLInputElement)) return false;
  if (!isVisibleInput(el)) return false;
  if (el.type === "password") return true;
  const ignoredTypes = new Set([
    "hidden",
    "submit",
    "button",
    "reset",
    "checkbox",
    "radio",
    "file",
    "image",
    "range",
    "color",
    "search",
  ]);
  if (ignoredTypes.has(el.type)) return false;

  const passwords = visiblePasswordFields();
  if (passwords.some((pw) => findUsernameInput(pw) === el)) {
    return true;
  }

  return (
    el.form !== null &&
    (el.autocomplete === "username" ||
      el.getAttribute("autocomplete") === "username" ||
      el.type === "email")
  );
}

function hasVisiblePasswordInForm(input: HTMLInputElement): boolean {
  const passwords = visiblePasswordFields();
  if (passwords.length === 0) return false;
  if (!input.form) return true;
  return passwords.some((pw) => pw.form === input.form);
}

const DROPDOWN_CSS = `
  :host {
    all: initial;
  }
  .lk-menu {
    position: fixed;
    box-sizing: border-box;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #ffffff;
    color: #0f172a;
    border: 1px solid #e2e8f0;
    border-radius: 10px;
    box-shadow: 0 12px 32px rgba(15, 23, 42, 0.14), 0 2px 6px rgba(15, 23, 42, 0.06);
    padding: 4px;
    pointer-events: auto;
    overflow: hidden;
    max-height: 260px;
    overflow-y: auto;
    z-index: 2147483647;
  }
  .lk-menu[data-corners="sharp"],
  .lk-menu[data-corners="sharp"] .lk-item,
  .lk-menu[data-corners="sharp"] .lk-dot {
    border-radius: 0px;
  }
  .lk-header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px 4px;
    font-size: 11px;
    font-weight: 600;
    color: #64748b;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    user-select: none;
  }
  .lk-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: #5b5bd6;
    flex-shrink: 0;
  }
  .lk-item {
    display: flex;
    flex-direction: column;
    gap: 1px;
    width: 100%;
    padding: 7px 9px;
    border: 0;
    border-radius: 7px;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
    box-sizing: border-box;
  }
  .lk-item:hover,
  .lk-item[data-active="true"] {
    background: #eef2ff;
  }
  .lk-name {
    font-size: 13px;
    font-weight: 600;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lk-user {
    font-size: 12px;
    color: #64748b;
    line-height: 1.25;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lk-notice {
    padding: 8px 10px;
    font-size: 12px;
    color: #475569;
    line-height: 1.35;
    user-select: none;
  }
  @media (prefers-color-scheme: dark) {
    .lk-menu {
      background: #0f172a;
      color: #f8fafc;
      border-color: #334155;
      box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
    }
    .lk-menu[data-corners="sharp"],
  .lk-menu[data-corners="sharp"] .lk-item,
  .lk-menu[data-corners="sharp"] .lk-dot {
    border-radius: 0px;
  }
  .lk-header {
      color: #94a3b8;
    }
    .lk-item:hover,
    .lk-item[data-active="true"] {
      background: #1e293b;
    }
    .lk-user {
      color: #94a3b8;
    }
    .lk-notice {
      color: #cbd5e1;
    }
  }
`;

function createAutofillController() {
  let host: HTMLDivElement | null = null;
  let shadow: ShadowRoot | null = null;
  let menu: HTMLDivElement | null = null;
  let activeInput: HTMLInputElement | null = null;
  let candidates: AutofillCandidate[] = [];
  let selectedIndex = 0;
  let lockedNotice = false;
  let requestSeq = 0;
  let cornerStyle: "rounded" | "sharp" = "rounded";

  try {
    void browser.storage?.local
      ?.get("lockkeep.corners")
      .then((res) => {
        if (res && res["lockkeep.corners"] === "sharp") {
          cornerStyle = "sharp";
          if (menu) menu.dataset.corners = "sharp";
        }
      })
      .catch(() => undefined);
    browser.storage?.onChanged?.addListener((changes, areaName) => {
      if (areaName !== "local" || !changes["lockkeep.corners"]) return;
      cornerStyle =
        changes["lockkeep.corners"].newValue === "sharp" ? "sharp" : "rounded";
      if (menu) menu.dataset.corners = cornerStyle;
    });
  } catch {
    // Ignore storage listener errors in restricted contexts.
  }

  function ensureUI(): HTMLDivElement {
    if (menu && host && host.isConnected) return menu;
    host = document.createElement("div");
    host.setAttribute("data-lockkeep-autofill", "");
    host.style.cssText =
      "position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;pointer-events:none;";
    shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = DROPDOWN_CSS;
    menu = document.createElement("div");
    menu.className = "lk-menu";
    menu.dataset.corners = cornerStyle;
    menu.setAttribute("role", "listbox");
    menu.hidden = true;
    menu.addEventListener("mousedown", (e) => {
      // Keep focus in the target input until selection completes.
      e.preventDefault();
    });

    shadow.append(style, menu);
    (document.documentElement || document.body).appendChild(host);
    return menu;
  }

  function hide(): void {
    activeInput = null;
    candidates = [];
    selectedIndex = 0;
    lockedNotice = false;
    if (menu) {
      menu.hidden = true;
      menu.replaceChildren();
    }
  }

  function positionMenu(): void {
    if (!menu || menu.hidden || !activeInput) return;
    if (!activeInput.isConnected || !isVisibleInput(activeInput)) {
      hide();
      return;
    }
    const rect = activeInput.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      hide();
      return;
    }
    const width = Math.min(Math.max(rect.width, 260), Math.min(360, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    menu.style.width = `${width}px`;
    menu.style.left = `${left}px`;

    const menuHeight = menu.offsetHeight || 120;
    const fitsBelow = rect.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const fitsAbove = rect.top - 4 - menuHeight >= 8;
    const top =
      fitsBelow || !fitsAbove
        ? Math.min(rect.bottom + 4, window.innerHeight - menuHeight - 8)
        : rect.top - 4 - menuHeight;
    menu.style.top = `${Math.max(8, top)}px`;
  }

  async function selectCandidate(candidate: AutofillCandidate): Promise<void> {
    const targetInput = activeInput;
    hide();
    if (!targetInput) return;
    try {
      const res = (await browser.runtime.sendMessage({
        type: "LK_GET_CREDENTIAL",
        id: candidate.id,
      } satisfies RuntimeMessage)) as {
        ok?: boolean;
        username?: string;
        password?: string;
      };
      if (res?.ok) {
        fillCredentials(res.username ?? "", res.password ?? "", targetInput);
      }
    } catch {
      // Extension context may have been invalidated after reload.
    }
  }

  function render(): void {
    const el = ensureUI();
    el.replaceChildren();

    const header = document.createElement("div");
    header.className = "lk-header";
    const dot = document.createElement("span");
    dot.className = "lk-dot";
    const label = document.createElement("span");
    label.textContent = "LockKeep";
    header.append(dot, label);
    el.appendChild(header);

    if (lockedNotice) {
      const notice = document.createElement("div");
      notice.className = "lk-notice";
      notice.textContent =
        "LockKeep is locked — open the extension to unlock";
      el.appendChild(notice);
      el.hidden = false;
      positionMenu();
      return;
    }

    if (candidates.length === 0) {
      hide();
      return;
    }

    candidates.forEach((candidate, index) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "lk-item";
      btn.setAttribute("role", "option");
      btn.dataset.active = index === selectedIndex ? "true" : "false";

      const name = document.createElement("div");
      name.className = "lk-name";
      name.textContent = candidate.name;

      const user = document.createElement("div");
      user.className = "lk-user";
      user.textContent = candidate.username || "No username";

      btn.append(name, user);
      btn.addEventListener("mouseenter", () => {
        selectedIndex = index;
        updateActiveHighlight();
      });
      btn.addEventListener("mousedown", (e) => {
        if (!e.isTrusted) return;
        e.preventDefault();
        e.stopPropagation();
        void selectCandidate(candidate);
      });
      el.appendChild(btn);
    });

    el.hidden = false;
    positionMenu();
  }

  function updateActiveHighlight(): void {
    if (!menu) return;
    const buttons = menu.querySelectorAll<HTMLButtonElement>(".lk-item");
    buttons.forEach((btn, idx) => {
      btn.dataset.active = idx === selectedIndex ? "true" : "false";
    });
  }

  async function queryForInput(target: HTMLInputElement): Promise<void> {
    const seq = ++requestSeq;
    activeInput = target;
    try {
      const res = (await browser.runtime.sendMessage({
        type: "LK_QUERY_LOGINS",
      } satisfies RuntimeMessage)) as {
        unlocked?: boolean;
        logins?: AutofillCandidate[];
      };
      if (seq !== requestSeq || activeInput !== target) return;
      if (res?.unlocked && Array.isArray(res.logins) && res.logins.length > 0) {
        candidates = res.logins;
        selectedIndex = 0;
        lockedNotice = false;
        render();
        return;
      }
      if (
        res &&
        !res.unlocked &&
        (target.type === "password" || hasVisiblePasswordInForm(target))
      ) {
        candidates = [];
        selectedIndex = 0;
        lockedNotice = true;
        render();
        return;
      }
      hide();
    } catch {
      if (seq === requestSeq) hide();
    }
  }

  function handleTrigger(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (host && target === host) return;
    if (!isLoginInput(target)) {
      if (event.type === "focusin") hide();
      return;
    }
    void queryForInput(target);
  }

  document.addEventListener("focusin", handleTrigger, true);
  document.addEventListener("click", handleTrigger, true);

  document.addEventListener(
    "mousedown",
    (e) => {
      if (!menu || menu.hidden) return;
      const target = e.target;
      if (target === host || target === activeInput) return;
      hide();
    },
    true,
  );

  document.addEventListener(
    "focusout",
    (e) => {
      if (!activeInput || e.target !== activeInput) return;
      const related = e.relatedTarget;
      if (related && (related === host || menu?.contains(related as Node))) {
        return;
      }
      hide();
    },
    true,
  );

  document.addEventListener(
    "keydown",
    (e) => {
      if (!menu || menu.hidden) return;
      if (e.key === "Escape") {
        e.preventDefault();
        hide();
        return;
      }
      if (lockedNotice || candidates.length === 0) return;

      if (e.key === "ArrowDown") {
        e.preventDefault();
        selectedIndex = (selectedIndex + 1) % candidates.length;
        updateActiveHighlight();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        selectedIndex =
          (selectedIndex - 1 + candidates.length) % candidates.length;
        updateActiveHighlight();
      } else if (e.key === "Enter") {
        const chosen = candidates[selectedIndex];
        if (chosen) {
          e.preventDefault();
          void selectCandidate(chosen);
        }
      }
    },
    true,
  );

  window.addEventListener("scroll", positionMenu, true);
  window.addEventListener("resize", positionMenu);
}

const SIDEBAR_CSS = `
  :host {
    all: initial;
  }
  .lk-sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    width: min(390px, 100vw);
    max-width: 100vw;
    height: 100vh;
    height: 100dvh;
    z-index: 2147483647;
    background: #ffffff;
    pointer-events: auto;
    display: flex;
    flex-direction: column;
  }
  .lk-sidebar[data-side="right"] {
    right: 0;
    left: auto;
    border-left: 1px solid #e2e8f0;
    box-shadow: -8px 0 30px rgba(15, 23, 42, 0.22);
  }
  .lk-sidebar[data-side="left"] {
    left: 0;
    right: auto;
    border-right: 1px solid #e2e8f0;
    box-shadow: 8px 0 30px rgba(15, 23, 42, 0.22);
  }
  .lk-sidebar-frame {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    flex: 1;
  }
  @media (prefers-color-scheme: dark) {
    .lk-sidebar {
      background: #0c0c11;
    }
    .lk-sidebar[data-side="right"] {
      border-left-color: #262631;
      box-shadow: -8px 0 34px rgba(0, 0, 0, 0.55);
    }
    .lk-sidebar[data-side="left"] {
      border-right-color: #262631;
      box-shadow: 8px 0 34px rgba(0, 0, 0, 0.55);
    }
  }
`;

function createSidebarController() {
  let host: HTMLDivElement | null = null;
  let panel: HTMLDivElement | null = null;
  let frame: HTMLIFrameElement | null = null;

  function open(dockSide: DockSide): void {
    if (host && host.isConnected && panel) {
      panel.dataset.side = dockSide;
      return;
    }
    host = document.createElement("div");
    host.setAttribute("data-lockkeep-sidebar", "");
    host.style.cssText =
      "position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = SIDEBAR_CSS;

    panel = document.createElement("div");
    panel.className = "lk-sidebar";
    panel.dataset.side = dockSide;

    frame = document.createElement("iframe");
    frame.className = "lk-sidebar-frame";
    frame.src = browser.runtime.getURL(
      `/popup.html?surface=docked&side=${dockSide}`,
    );
    frame.title = "LockKeep Personal Vault";

    panel.appendChild(frame);
    shadow.append(style, panel);
    (document.documentElement || document.body).appendChild(host);
  }

  function close(): void {
    if (host) {
      host.remove();
    }
    host = null;
    panel = null;
    frame = null;
  }

  function toggle(dockSide: DockSide): void {
    if (host && host.isConnected) {
      close();
    } else {
      open(dockSide);
    }
  }

  return { open, close, toggle };
}

export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  runAt: "document_idle",
  main() {
    createAutofillController();
    const sidebar = createSidebarController();

    browser.runtime.onMessage.addListener(
      (message: RuntimeMessage, _sender, sendResponse) => {
        if (message?.type === "LK_PING") {
          sendResponse({ ok: true });
          return false;
        }
        if (message?.type === "LK_FILL") {
          sendResponse({ ok: fillCredentials(message.username, message.password) });
          return false;
        }
        if (message?.type === "LK_OPEN_SIDEBAR") {
          sidebar.open(message.dockSide);
          sendResponse({ ok: true });
          return false;
        }
        if (message?.type === "LK_TOGGLE_SIDEBAR") {
          sidebar.toggle(message.dockSide);
          sendResponse({ ok: true });
          return false;
        }
        if (message?.type === "LK_CLOSE_SIDEBAR") {
          sidebar.close();
          sendResponse({ ok: true });
          return false;
        }
        return false;
      },
    );

    document.addEventListener(
      "submit",
      () => {
        try {
          captureSubmission();
        } catch {
          // Never block a real form submission.
        }
      },
      true,
    );
  },
});
