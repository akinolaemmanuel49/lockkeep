import { useEffect, useMemo, useState } from "react";
import {
  Badge,
  Banner,
  Button,
  Dialog,
  Field,
  Icon,
  IconButton,
  Input,
  Select,
  Textarea,
} from "@lockkeep/ui";
import {
  errorMessage,
  type DecryptedItem,
  type ItemFields,
  type VaultItemType,
} from "@lockkeep/core";
import { useVault } from "../vault";
import {
  ITEM_TYPES,
  emptyFields,
  generatePassword,
  passwordStrength,
  typeLabel,
} from "../itemFields";

function SecretInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="row">
      <Input
        className="grow"
        type={visible ? "text" : "password"}
        value={value}
        placeholder={placeholder}
        autoComplete="new-password"
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
      <IconButton
        icon={visible ? "eyeOff" : "eye"}
        label={visible ? "Hide" : "Show"}
        onClick={() => setVisible((v) => !v)}
        type="button"
      />
    </div>
  );
}

export function ItemEditorDialog({
  open,
  editing,
  defaultType = "login",
  onClose,
}: {
  open: boolean;
  editing: DecryptedItem | null;
  defaultType?: VaultItemType;
  onClose: () => void;
}) {
  const vault = useVault();
  const [type, setType] = useState<VaultItemType>(defaultType);
  const [name, setName] = useState("");
  const [fields, setFields] = useState<ItemFields>(emptyFields(defaultType));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setType(editing.type);
      setName(editing.name);
      setFields(editing.fields);
    } else {
      setType(defaultType);
      setName("");
      setFields(emptyFields(defaultType));
    }
  }, [open, editing, defaultType]);

  const set = (patch: Record<string, unknown>) => {
    setFields((prev) => ({ ...prev, ...patch }) as ItemFields);
  };

  const login = fields as {
    username?: string;
    password?: string;
    url?: string;
    totp?: string;
    notes?: string;
  };
  const strength = useMemo(
    () => passwordStrength(login.password ?? ""),
    [login.password],
  );

  const changeType = (next: VaultItemType) => {
    setType(next);
    setFields(emptyFields(next));
  };

  const save = async () => {
    setError(null);
    if (!name.trim()) {
      setError("Give this item a name.");
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await vault.update({ id: editing.id, type, name, fields });
      } else {
        await vault.create({ type, name, fields });
      }
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      wide
      title={editing ? `Edit ${editing.name}` : "New vault item"}
      description={
        editing
          ? "Changes are encrypted on this device before they are saved."
          : "Everything you type is encrypted before it leaves this device."
      }
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={save}>
            {editing ? "Save changes" : "Add item"}
          </Button>
        </>
      }
    >
      {error && (
        <Banner tone="danger" icon="alert">
          {error}
        </Banner>
      )}

      {editing?.corrupt && (
        <Banner tone="danger" icon="alert">
          This item could not be decrypted with your current master key. Saving
          will overwrite its encrypted payload.
        </Banner>
      )}

      <div className="row wrap">
        <Field label="Item type">
          <Select
            value={type}
            disabled={!!editing}
            onChange={(e) => changeType(e.target.value as VaultItemType)}
          >
            {ITEM_TYPES.map((t) => (
              <option key={t.type} value={t.type}>
                {t.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Name" htmlFor="item-name">
          <Input
            id="item-name"
            autoFocus
            className="grow"
            placeholder={
              type === "login"
                ? "e.g. GitHub"
                : type === "payment_card"
                  ? "e.g. Visa •• 4242"
                  : "A name you will recognise"
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
      </div>

      <hr className="divider" />

      {type === "login" && (
        <>
          <Field label="Website" htmlFor="login-url">
            <Input
              id="login-url"
              placeholder="github.com"
              value={login.url ?? ""}
              onChange={(e) => set({ url: e.target.value })}
            />
          </Field>
          <div className="row wrap">
            <Field label="Username or email">
              <Input
                value={login.username ?? ""}
                autoComplete="off"
                onChange={(e) => set({ username: e.target.value })}
              />
            </Field>
            <Field
              label="Password"
              hint={
                login.password ? (
                  <span className="row-tight">
                    <Badge tone={strength.tone}>{strength.label}</Badge>
                  </span>
                ) : undefined
              }
            >
              <div className="row">
                <div className="grow">
                  <SecretInput
                    value={login.password ?? ""}
                    onChange={(value) => set({ password: value })}
                  />
                </div>
                <Button
                  type="button"
                  size="sm"
                  icon="refresh"
                  onClick={() => set({ password: generatePassword(22) })}
                >
                  Generate
                </Button>
              </div>
            </Field>
          </div>
          <Field
            label="One-time password secret (TOTP)"
            hint="Optional. Paste the base32 secret from your provider."
          >
            <Input
              className="mono"
              value={login.totp ?? ""}
              spellCheck={false}
              onChange={(e) => set({ totp: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={login.notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "payment_card" && (
        <>
          {(fields as { cardholder?: string }).cardholder !== undefined && (
            <Field label="Cardholder">
              <Input
                value={(fields as { cardholder: string }).cardholder}
                onChange={(e) => set({ cardholder: e.target.value })}
              />
            </Field>
          )}
          <Field label="Card number">
            <Input
              className="mono"
              inputMode="numeric"
              placeholder="4242 4242 4242 4242"
              value={(fields as { number: string }).number}
              onChange={(e) => set({ number: e.target.value })}
            />
          </Field>
          <div className="row wrap">
            <Field label="Expiry">
              <Input
                placeholder="MM/YY"
                value={(fields as { expiry: string }).expiry}
                onChange={(e) => set({ expiry: e.target.value })}
              />
            </Field>
            <Field label="CVC">
              <Input
                className="mono"
                inputMode="numeric"
                value={(fields as { cvc: string }).cvc}
                onChange={(e) => set({ cvc: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Notes">
            <Textarea
              value={(fields as { notes?: string }).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "secure_note" && (
        <Field label="Note">
          <Textarea
            style={{ minHeight: 220 }}
            placeholder="Anything you want kept private…"
            value={(fields as { body: string }).body}
            onChange={(e) => set({ body: e.target.value })}
          />
        </Field>
      )}

      {type === "identity" && (
        <>
          <div className="row wrap">
            <Field label="First name">
              <Input
                value={(fields as { firstName: string }).firstName}
                onChange={(e) => set({ firstName: e.target.value })}
              />
            </Field>
            <Field label="Last name">
              <Input
                value={(fields as { lastName: string }).lastName}
                onChange={(e) => set({ lastName: e.target.value })}
              />
            </Field>
          </div>
          <div className="row wrap">
            <Field label="Email">
              <Input
                type="email"
                value={(fields as { email?: string }).email ?? ""}
                onChange={(e) => set({ email: e.target.value })}
              />
            </Field>
            <Field label="Phone">
              <Input
                value={(fields as { phone?: string }).phone ?? ""}
                onChange={(e) => set({ phone: e.target.value })}
              />
            </Field>
          </div>
          <Field label="Address">
            <Textarea
              style={{ minHeight: 70 }}
              value={(fields as { address?: string }).address ?? ""}
              onChange={(e) => set({ address: e.target.value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={(fields as { notes?: string }).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "api_key" && (
        <>
          <Field label="Service">
            <Input
              value={(fields as { service?: string }).service ?? ""}
              onChange={(e) => set({ service: e.target.value })}
            />
          </Field>
          <Field label="API key">
            <SecretInput
              value={(fields as { key: string }).key}
              onChange={(value) => set({ key: value })}
            />
          </Field>
          <Field label="Notes">
            <Textarea
              value={(fields as { notes?: string }).notes ?? ""}
              onChange={(e) => set({ notes: e.target.value })}
            />
          </Field>
        </>
      )}

      {type === "ssh_key" && (
        <>
          <Field label="Private key">
            <Textarea
              className="mono"
              style={{ minHeight: 150 }}
              placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
              value={(fields as { privateKey: string }).privateKey}
              onChange={(e) => set({ privateKey: e.target.value })}
            />
          </Field>
          <Field label="Public key">
            <Textarea
              className="mono"
              style={{ minHeight: 70 }}
              placeholder="ssh-ed25519 AAAA…"
              value={(fields as { publicKey?: string }).publicKey ?? ""}
              onChange={(e) => set({ publicKey: e.target.value })}
            />
          </Field>
          <Field label="Passphrase">
            <SecretInput
              value={(fields as { passphrase?: string }).passphrase ?? ""}
              onChange={(value) => set({ passphrase: value })}
            />
          </Field>
        </>
      )}

      <div className="small subtle row">
        <Icon name="lock" size={13} />
        {editing ? (
          <span>
            Editing a <strong>{typeLabel(type)}</strong> · encrypted with your
            master key
          </span>
        ) : (
          <span>Encrypted with AES-256-GCM before upload</span>
        )}
      </div>
    </Dialog>
  );
}
