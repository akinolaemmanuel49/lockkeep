import { defineConfig } from "wxt";

export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  srcDir: ".",
  manifest: {
    name: "LockKeep — Personal vault",
    description:
      "Autofill passwords and save new logins from your zero-knowledge LockKeep vault.",
    version: "0.1.0",
    permissions: ["storage", "tabs", "activeTab", "scripting"],
    host_permissions: ["http://localhost:8000/*", "https://*/*", "http://*/*", "https://lockkeep-personal-api.onrender.com/*"],
    web_accessible_resources: [
      {
        resources: ["popup.html", "chunks/*", "assets/*"],
        matches: ["http://*/*", "https://*/*"],
      },
    ],
    action: {
      default_title: "LockKeep",
    },
  },
});
