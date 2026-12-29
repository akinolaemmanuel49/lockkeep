import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: ".",
  manifest: {
    name: "LockKeep — Personal Vault",
    short_name: "LockKeep",
    description:
      "Zero-knowledge password manager and secrets vault. Autofill logins, generate strong passwords, manage API keys, cards, notes, SSH keys, and 2FA codes.",
    version: "0.2.0",
    homepage_url: "https://lockkeep-personal.vercel.app",
    minimum_chrome_version: "114",
    icons: {
      16: "icon/16.png",
      32: "icon/32.png",
      48: "icon/48.png",
      96: "icon/96.png",
      128: "icon/128.png",
    },
    permissions: ["storage", "tabs", "activeTab", "scripting"],
    host_permissions: [
      "http://localhost/*",
      "http://127.0.0.1/*",
      "https://*/*",
      "https://lockkeep-personal-api.onrender.com/*",
    ],
    action: {
      default_title: "LockKeep — Personal Vault",
      default_icon: {
        16: "icon/16.png",
        32: "icon/32.png",
        48: "icon/48.png",
        128: "icon/128.png",
      },
    },
  },
});
