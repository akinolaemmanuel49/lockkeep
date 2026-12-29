import { useEffect, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  CopyButton,
  Dialog,
  Field,
  Icon,
  Input,
  PasswordInput,
  Tabs,
  useToast,
} from "@lockkeep/ui";
import {
  decryptEncryptedVault,
  errorMessage,
  exportEncryptedVault,
  exportVaultJSON,
  parseImportCSV,
  parseImportJSON,
  type EncryptedVaultExport,
  type MFASetupResult,
} from "@lockkeep/core";
import { api } from "../api";
import { useSession } from "../session";
import { useVault } from "../vault";

type Tab = "profile" | "security" | "portability" | "extension";

export function SettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { account, profile, updateProfile, refreshMe, logout } = useSession();
  const { items, locked, lock, rotateMasterPassword, importItems } = useVault();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("profile");
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  // Account password
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  // Account 2FA
  const [mfaSetup, setMfaSetup] = useState<MFASetupResult | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [mfaPassword, setMfaPassword] = useState("");
  const [mfaDisableCode, setMfaDisableCode] = useState("");
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);

  // Master password rotation
  const [curMaster, setCurMaster] = useState("");
  const [newMaster, setNewMaster] = useState("");
  const [confirmMaster, setConfirmMaster] = useState("");
  const [rotatingMaster, setRotatingMaster] = useState(false);
  const [masterError, setMasterError] = useState<string | null>(null);

  // Portability
  const [exportPass, setExportPass] = useState("");
  const [importPass, setImportPass] = useState("");
  const [portBusy, setPortBusy] = useState(false);
  const [portError, setPortError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDisplayName(profile?.displayName ?? "");
      setPasswordError(null);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setMfaSetup(null);
      setMfaCode("");
      setRecoveryCodes(null);
      setMfaPassword("");
      setMfaDisableCode("");
      setMfaError(null);
      setCurMaster("");
      setNewMaster("");
      setConfirmMaster("");
      setMasterError(null);
      setPortError(null);
    }
  }, [open, profile?.displayName]);

  const saveProfile = async () => {
    setSavingProfile(true);
    try {
      await updateProfile({ displayName: displayName.trim() });
      toast.push({
        title: "Profile updated",
        description: "Your display name is used across both products.",
        variant: "success",
      });
    } catch (err) {
      toast.push({
        title: "Could not update profile",
        description: errorMessage(err),
        variant: "error",
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const changePassword = async () => {
    setPasswordError(null);
    if (newPassword.length < 8) {
      setPasswordError("New password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords do not match.");
      return;
    }
    setSavingPassword(true);
    try {
      await api.changePassword({ currentPassword, newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      toast.push({
        title: "Account password changed",
        description: "Your vault master password is unchanged.",
        variant: "success",
      });
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setSavingPassword(false);
    }
  };

  const startMfaSetup = async () => {
    setMfaError(null);
    setMfaBusy(true);
    try {
      setMfaSetup(await api.setupMfa());
    } catch (err) {
      setMfaError(errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  const confirmMfaEnable = async () => {
    setMfaError(null);
    setMfaBusy(true);
    try {
      const res = await api.enableMfa(mfaCode.trim());
      setRecoveryCodes(res.recoveryCodes);
      setMfaSetup(null);
      setMfaCode("");
      await refreshMe();
      toast.push({
        title: "Two-factor authentication enabled",
        description: "Save your recovery codes in a safe place.",
        variant: "success",
      });
    } catch (err) {
      setMfaError(errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  const disableMfa = async () => {
    setMfaError(null);
    setMfaBusy(true);
    try {
      await api.disableMfa({
        password: mfaPassword,
        code: mfaDisableCode.trim(),
      });
      setMfaPassword("");
      setMfaDisableCode("");
      setRecoveryCodes(null);
      await refreshMe();
      toast.push({ title: "2FA disabled", variant: "success" });
    } catch (err) {
      setMfaError(errorMessage(err));
    } finally {
      setMfaBusy(false);
    }
  };

  const rotateMaster = async () => {
    setMasterError(null);
    if (newMaster.length < 12) {
      setMasterError("New master password must be at least 12 characters.");
      return;
    }
    if (newMaster !== confirmMaster) {
      setMasterError("Master passwords do not match.");
      return;
    }
    setRotatingMaster(true);
    try {
      await rotateMasterPassword(curMaster, newMaster);
      setCurMaster("");
      setNewMaster("");
      setConfirmMaster("");
      toast.push({
        title: "Master password updated",
        description: "All vault items were re-encrypted on your device.",
        variant: "success",
      });
    } catch (err) {
      setMasterError(errorMessage(err));
    } finally {
      setRotatingMaster(false);
    }
  };

  const downloadFile = (filename: string, content: string, mime = "application/json") => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleEncryptedExport = async () => {
    setPortError(null);
    setPortBusy(true);
    try {
      const bundle = await exportEncryptedVault(items, exportPass);
      downloadFile(
        `lockkeep-vault-encrypted-${new Date().toISOString().slice(0, 10)}.json`,
        JSON.stringify(bundle, null, 2),
      );
      setExportPass("");
      toast.push({ title: "Encrypted vault exported", variant: "success" });
    } catch (err) {
      setPortError(errorMessage(err));
    } finally {
      setPortBusy(false);
    }
  };

  const handlePlaintextExport = () => {
    const bundle = exportVaultJSON(items);
    downloadFile(
      `lockkeep-vault-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(bundle, null, 2),
    );
    toast.push({ title: "Vault JSON exported", variant: "success" });
  };

  const handleImportFile = async (file: File) => {
    setPortError(null);
    setPortBusy(true);
    try {
      const text = await file.text();
      let entries;
      if (file.name.toLowerCase().endsWith(".csv")) {
        entries = parseImportCSV(text);
      } else {
        const parsed = JSON.parse(text) as Partial<EncryptedVaultExport>;
        if (parsed.format === "lockkeep-vault-encrypted") {
          if (!importPass) {
            throw new Error("Enter the export passphrase to decrypt this file.");
          }
          entries = await decryptEncryptedVault(
            parsed as EncryptedVaultExport,
            importPass,
          );
        } else {
          entries = parseImportJSON(text);
        }
      }
      const count = await importItems(entries);
      setImportPass("");
      toast.push({
        title: `Imported ${count} item${count === 1 ? "" : "s"}`,
        variant: "success",
      });
    } catch (err) {
      setPortError(errorMessage(err));
    } finally {
      setPortBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title="Settings"
      description="Account, security, vault portability, and browser extension."
      footer={
        <Button variant="ghost" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "profile", label: "Profile" },
          { id: "security", label: "Security" },
          { id: "portability", label: "Import / Export" },
          { id: "extension", label: "Extension" },
        ]}
      />

      {tab === "profile" && (
        <div className="stack">
          <Field label="Display name" hint="Shown on shared organization members.">
            <Input
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
            />
          </Field>
          <Field label="Email" hint="Used to sign in. Changing it is not supported yet.">
            <Input value={account?.email ?? ""} disabled />
          </Field>
          <div>
            <Button
              variant="primary"
              loading={savingProfile}
              disabled={!displayName.trim() || displayName === profile?.displayName}
              onClick={saveProfile}
            >
              Save profile
            </Button>
          </div>
        </div>
      )}

      {tab === "security" && (
        <div className="stack-lg">
          <div className="stack">
            <div className="row">
              <div className="title-md grow">Two-factor authentication (2FA)</div>
              <Badge tone={account?.totpEnabled ? "success" : "neutral"}>
                {account?.totpEnabled ? "Enabled" : "Disabled"}
              </Badge>
            </div>
            {mfaError && (
              <Banner tone="danger" icon="alert">
                {mfaError}
              </Banner>
            )}
            {recoveryCodes && (
              <Banner tone="accent" icon="shieldCheck">
                <div className="stack">
                  <strong>Save these recovery codes now</strong>
                  <div className="small">
                    Each code can be used once if you lose your authenticator app.
                  </div>
                  <div className="mono small" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 4 }}>
                    {recoveryCodes.map((c) => (
                      <span key={c}>{c}</span>
                    ))}
                  </div>
                  <div>
                    <CopyButton value={recoveryCodes.join("\n")} label="Copy all" />
                  </div>
                </div>
              </Banner>
            )}
            {!account?.totpEnabled ? (
              mfaSetup ? (
                <div className="stack">
                  <div className="small muted">
                    Add this secret to your authenticator app, then enter the 6-digit code.
                  </div>
                  <Field label="TOTP Secret">
                    <div className="row">
                      <Input className="mono grow" value={mfaSetup.secret} readOnly />
                      <CopyButton value={mfaSetup.secret} />
                    </div>
                  </Field>
                  <Field label="Provisioning URI">
                    <div className="row">
                      <Input className="mono grow" value={mfaSetup.provisioningUri} readOnly />
                      <CopyButton value={mfaSetup.provisioningUri} />
                    </div>
                  </Field>
                  <Field label="6-digit verification code">
                    <Input
                      className="mono"
                      placeholder="123456"
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                    />
                  </Field>
                  <div className="row">
                    <Button
                      variant="primary"
                      loading={mfaBusy}
                      disabled={!mfaCode.trim()}
                      onClick={confirmMfaEnable}
                    >
                      Verify & enable 2FA
                    </Button>
                    <Button variant="ghost" onClick={() => setMfaSetup(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <div>
                  <Button variant="primary" loading={mfaBusy} onClick={startMfaSetup}>
                    Set up 2FA
                  </Button>
                </div>
              )
            ) : (
              <div className="stack">
                <div className="row wrap">
                  <Field label="Account password">
                    <PasswordInput
                      value={mfaPassword}
                      onChange={(e) => setMfaPassword(e.target.value)}
                    />
                  </Field>
                  <Field label="Current 2FA code">
                    <Input
                      className="mono"
                      placeholder="123456"
                      value={mfaDisableCode}
                      onChange={(e) => setMfaDisableCode(e.target.value)}
                    />
                  </Field>
                </div>
                <div>
                  <Button
                    variant="danger"
                    loading={mfaBusy}
                    disabled={!mfaPassword || !mfaDisableCode.trim()}
                    onClick={disableMfa}
                  >
                    Disable 2FA
                  </Button>
                </div>
              </div>
            )}
          </div>

          <hr className="divider" />

          <div className="stack">
            <div className="title-md">Rotate master password</div>
            {masterError && (
              <Banner tone="danger" icon="alert">
                {masterError}
              </Banner>
            )}
            <div className="small muted">
              Re-encrypts every item in your vault on this device with a new master password.
            </div>
            <Field label="Current master password">
              <PasswordInput
                value={curMaster}
                onChange={(e) => setCurMaster(e.target.value)}
              />
            </Field>
            <div className="row wrap">
              <Field label="New master password">
                <PasswordInput
                  value={newMaster}
                  onChange={(e) => setNewMaster(e.target.value)}
                />
              </Field>
              <Field label="Confirm new master password">
                <PasswordInput
                  value={confirmMaster}
                  onChange={(e) => setConfirmMaster(e.target.value)}
                />
              </Field>
            </div>
            <div>
              <Button
                variant="primary"
                loading={rotatingMaster}
                disabled={locked || !curMaster || !newMaster}
                onClick={rotateMaster}
              >
                Rotate master password
              </Button>
            </div>
          </div>

          <hr className="divider" />

          <div className="stack">
            <div className="title-md">Change account password</div>
            {passwordError && (
              <Banner tone="danger" icon="alert">
                {passwordError}
              </Banner>
            )}
            <Field label="Current password">
              <PasswordInput
                value={currentPassword}
                autoComplete="current-password"
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
            </Field>
            <Field label="New password">
              <PasswordInput
                value={newPassword}
                autoComplete="new-password"
                onChange={(e) => setNewPassword(e.target.value)}
              />
            </Field>
            <Field label="Confirm new password">
              <PasswordInput
                value={confirmPassword}
                autoComplete="new-password"
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </Field>
            <div>
              <Button
                variant="primary"
                loading={savingPassword}
                disabled={!currentPassword || !newPassword}
                onClick={changePassword}
              >
                Change password
              </Button>
            </div>
          </div>

          <hr className="divider" />

          <div className="stack">
            <div className="title-md">Vault session</div>
            <div className="row">
              <Button icon="lock" onClick={lock}>
                Lock vault now
              </Button>
              <Button
                variant="danger"
                icon="logout"
                onClick={() => {
                  logout();
                  onClose();
                }}
              >
                Sign out
              </Button>
            </div>
            <div className="small subtle">
              The vault locks automatically after 15 minutes of inactivity.
            </div>
          </div>
        </div>
      )}

      {tab === "portability" && (
        <div className="stack-lg">
          {locked && (
            <Banner tone="accent" icon="lock">
              Unlock your vault to export or import items.
            </Banner>
          )}
          {portError && (
            <Banner tone="danger" icon="alert">
              {portError}
            </Banner>
          )}
          <div className="stack">
            <div className="title-md">Export vault</div>
            <Field
              label="Encrypted export passphrase"
              hint="At least 8 characters. Recommended for backups."
            >
              <PasswordInput
                value={exportPass}
                onChange={(e) => setExportPass(e.target.value)}
                placeholder="Passphrase for encrypted backup"
              />
            </Field>
            <div className="row wrap">
              <Button
                variant="primary"
                loading={portBusy}
                disabled={locked || exportPass.length < 8}
                onClick={handleEncryptedExport}
              >
                Export encrypted JSON
              </Button>
              <Button
                variant="ghost"
                disabled={locked}
                onClick={handlePlaintextExport}
              >
                Export plaintext JSON
              </Button>
            </div>
          </div>

          <hr className="divider" />

          <div className="stack">
            <div className="title-md">Import items</div>
            <div className="small muted">
              Supports LockKeep encrypted backups, LockKeep JSON, and standard CSV
              exports (Chrome, Bitwarden).
            </div>
            <Field label="Passphrase (only for encrypted LockKeep exports)">
              <PasswordInput
                value={importPass}
                onChange={(e) => setImportPass(e.target.value)}
                placeholder="Optional passphrase"
              />
            </Field>
            <div>
              <input
                type="file"
                accept=".json,.csv"
                disabled={locked || portBusy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleImportFile(file);
                  e.target.value = "";
                }}
              />
            </div>
          </div>
        </div>
      )}

      {tab === "extension" && (
        <div className="stack">
          <Banner tone="accent" icon="globe">
            The LockKeep extension autofills logins and offers to save new
            credentials as you browse.
          </Banner>
          <div className="card">
            <div className="card-body stack">
              <div className="title-md">Load the extension</div>
              <ol className="small muted" style={{ margin: 0, paddingLeft: 18 }}>
                <li>Build the extension workspace with <code className="mono">npm run build:extension</code>.</li>
                <li>Open <code className="mono">chrome://extensions</code> and enable Developer mode.</li>
                <li>Choose “Load unpacked” and select the generated extension output.</li>
                <li>Pin LockKeep and sign in with this same account.</li>
              </ol>
            </div>
          </div>
          <div className="small subtle row">
            <Icon name="info" size={14} />
            The extension shares this account and vault, but derives the key only
            in the popup and keeps it in memory.
          </div>
        </div>
      )}
    </Dialog>
  );
}
