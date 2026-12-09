import type { RuntimeMessage } from "../lib/messages";

function visiblePasswordFields(): HTMLInputElement[] {
  return Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type="password"]'),
  ).filter((input) => {
    if (input.disabled || input.readOnly) return false;
    const style = window.getComputedStyle(input);
    return (
      style.display !== "none" &&
      style.visibility !== "hidden" &&
      input.offsetParent !== null
    );
  });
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
  );
  const before = candidates.filter(
    (input) =>
      input !== password &&
      !input.disabled &&
      !input.readOnly &&
      input.offsetParent !== null &&
      input.compareDocumentPosition(password) &
        Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return before[before.length - 1] ?? candidates[0] ?? null;
}

function fillCredentials(username: string, password: string): boolean {
  const fields = visiblePasswordFields();
  const target = fields[0];
  if (!target) return false;
  const userInput = findUsernameInput(target);
  if (userInput && username) setNativeValue(userInput, username);
  setNativeValue(target, password);
  target.focus();
  return true;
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

export default defineContentScript({
  matches: ["http://*/*", "https://*/*"],
  runAt: "document_idle",
  main() {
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
