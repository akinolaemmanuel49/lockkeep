import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Dialog,
  Field,
  Icon,
  Input,
  PasswordInput,
  Tabs,
  useToast,
} from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { api } from "../api";
import { useSession } from "../session";
import { useVault } from "../vault";

type Tab = "profile" | "security" | "extension";

export function SettingsDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { account, profile, updateProfile, logout } = useSession();
  const { lock } = useVault();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>("profile");
  const [displayName, setDisplayName] = useState(profile?.displayName ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDisplayName(profile?.displayName ?? "");
      setPasswordError(null);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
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
      await api.changePassword({
        currentPassword,
        newPassword,
      });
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

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Settings"
      description="Account, security and browser extension."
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
