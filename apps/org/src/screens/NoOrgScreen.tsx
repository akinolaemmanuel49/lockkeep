import { useState } from "react";
import {
  Banner,
  Button,
  Card,
  Field,
  Icon,
  Input,
  ThemeToggle,
  useToast,
} from "@lockkeep/ui";
import { errorMessage } from "@lockkeep/core";
import { useOrgs } from "../orgs";
import { useSession } from "../session";

export function NoOrgScreen() {
  const { profile, account, logout } = useSession();
  const { createOrg, loading } = useOrgs();
  const toast = useToast();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      setError("Give your organization a name.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createOrg({
        name: name.trim(),
        slug: slug.trim() || undefined,
      });
      toast.push({
        title: "Organization created",
        description: `Welcome to ${created.organization.name}.`,
        variant: "success",
      });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 720, margin: "0 auto" }}>
      <div className="row" style={{ paddingTop: 8, marginBottom: 28 }}>
        <span className="brand-mark">
          <Icon name="building" size={16} />
        </span>
        <div className="grow">
          <div className="brand-name">LockKeep</div>
          <div className="brand-sub">For organizations</div>
        </div>
        <ThemeToggle />
        <Button variant="ghost" icon="logout" onClick={logout}>
          Sign out
        </Button>
      </div>

      {loading ? (
        <Card>
          <div className="card-body center" style={{ padding: 40 }}>
            <span className="small muted">Loading your organizations…</span>
          </div>
        </Card>
      ) : (
        <div className="stack-lg">
          <div>
            <div className="title-xl">You are not in an organization yet</div>
            <div className="sub" style={{ maxWidth: 560 }}>
              Welcome, {profile?.displayName}. Create a shared vault for your team
              to manage credentials, API keys and configuration with real roles
              and an audit trail.
            </div>
          </div>

          <Card>
            <div className="card-header">
              <div className="grow">
                <div className="title-md">Create an organization</div>
                <div className="small muted">
                  You will be the owner of {account?.email ?? "this account"}.
                </div>
              </div>
            </div>
            <div className="card-body stack">
              {error && (
                <Banner tone="danger" icon="alert">
                  {error}
                </Banner>
              )}
              <Field label="Organization name">
                <Input
                  autoFocus
                  placeholder="Acme Inc"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Field>
              <Field label="Slug" hint="Optional. Used in API paths; derived from the name if blank.">
                <Input
                  className="mono"
                  placeholder="acme"
                  value={slug}
                  onChange={(e) =>
                    setSlug(
                      e.target.value.toLowerCase().replace(/[^a-z0-9-]+/g, "-"),
                    )
                  }
                />
              </Field>
              <div>
                <Button
                  variant="primary"
                  size="lg"
                  icon="plus"
                  loading={saving}
                  onClick={submit}
                >
                  Create organization
                </Button>
              </div>
            </div>
          </Card>

          <div className="panel small muted row">
            <Icon name="users" size={14} />
            Need to join an existing one? Ask an owner or admin to add{" "}
            <strong>{account?.email}</strong> as a member.
          </div>
        </div>
      )}
    </div>
  );
}
