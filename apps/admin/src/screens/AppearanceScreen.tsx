import { useEffect, useState } from "react";
import {
  Banner,
  Button,
  Card,
  CardHeader,
  Field,
  Select,
  useTheme,
  useToast,
} from "@lockkeep/ui";
import { ApiError, errorMessage } from "@lockkeep/core";
import { clients } from "../api";

export function AppearanceScreen() {
  const theme = useTheme();
  const toast = useToast();
  const [corners, setCorners] = useState<"rounded" | "sharp">(theme.corners);
  const [defaultTheme, setDefaultTheme] = useState<"system" | "light" | "dark">(theme.mode);
  const [density, setDensity] = useState<"comfortable" | "compact">(theme.density);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void clients.personal
      .getAdminUISettings()
      .then((s) => {
        setCorners(s.corners);
        setDefaultTheme(s.defaultTheme);
        setDensity(s.density);
      })
      .catch(() => undefined);
  }, []);

  const savePlatformDefaults = async () => {
    setSaving(true);
    setError(null);
    try {
      const saved = await clients.personal.updateAdminUISettings({
        corners,
        defaultTheme,
        density,
      });
      theme.setCorners(saved.corners);
      theme.setMode(saved.defaultTheme);
      theme.setDensity(saved.density);
      toast.push({
        title: "Platform UI defaults saved",
        description: "New sessions without a personal override will use these defaults.",
        variant: "success",
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) {
        setError("Only accounts in ADMIN_EMAILS can update platform-wide UI defaults.");
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack-lg" style={{ maxWidth: 760 }}>
      <div className="page-header">
        <div>
          <div className="title-xl">UI appearance</div>
          <div className="sub">
            Customize your local preference or set platform-wide defaults for all
            LockKeep apps.
          </div>
        </div>
      </div>

      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}

      <Card>
        <CardHeader
          title="My browser preference"
          description="Applies immediately in your browser without affecting other users."
        />
        <div className="card-body row wrap" style={{ gap: 12 }}>
          <Field label="Corner style">
            <Select
              value={theme.corners}
              onChange={(e) =>
                theme.setCorners(e.target.value as "rounded" | "sharp")
              }
            >
              <option value="rounded">Rounded</option>
              <option value="sharp">Sharp (no rounded edges)</option>
            </Select>
          </Field>
          <Field label="Theme">
            <Select
              value={theme.mode}
              onChange={(e) =>
                theme.setMode(e.target.value as "system" | "light" | "dark")
              }
            >
              <option value="system">System</option>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </Select>
          </Field>
          <Field label="Density">
            <Select
              value={theme.density}
              onChange={(e) =>
                theme.setDensity(e.target.value as "comfortable" | "compact")
              }
            >
              <option value="comfortable">Comfortable</option>
              <option value="compact">Compact</option>
            </Select>
          </Field>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Platform-wide defaults"
          description="Stored on personal-api and applied to Personal, Organizations, and Admin for users without a local override."
        />
        <div className="card-body stack">
          <div className="row wrap" style={{ gap: 12 }}>
            <Field label="Default corners">
              <Select
                value={corners}
                onChange={(e) =>
                  setCorners(e.target.value as "rounded" | "sharp")
                }
              >
                <option value="rounded">Rounded</option>
                <option value="sharp">Sharp (no rounded edges)</option>
              </Select>
            </Field>
            <Field label="Default theme">
              <Select
                value={defaultTheme}
                onChange={(e) =>
                  setDefaultTheme(e.target.value as "system" | "light" | "dark")
                }
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </Select>
            </Field>
            <Field label="Default density">
              <Select
                value={density}
                onChange={(e) =>
                  setDensity(e.target.value as "comfortable" | "compact")
                }
              >
                <option value="comfortable">Comfortable</option>
                <option value="compact">Compact</option>
              </Select>
            </Field>
          </div>
          <div>
            <Button
              variant="primary"
              loading={saving}
              onClick={() => void savePlatformDefaults()}
            >
              Save platform defaults
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}
