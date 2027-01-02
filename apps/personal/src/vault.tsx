import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  decryptItem,
  decryptItems,
  deriveKeys,
  encryptFields,
  errorMessage,
  generateSaltHex,
  itemAAD,
  type DecryptedItem,
  type ItemFields,
  type PortableItem,
  type VaultItem,
  type VaultItemType,
} from "@lockkeep/core";
import { api } from "./api";
import { metadataFor } from "./itemFields";
import { useSession } from "./session";

const IDLE_LOCK_MS = 15 * 60 * 1000;

interface CreateInput {
  type: VaultItemType;
  name: string;
  fields: ItemFields;
  favorite?: boolean;
  archived?: boolean;
}

interface UpdateInput extends CreateInput {
  id: string;
}

interface VaultApi {
  locked: boolean;
  busy: boolean;
  busyLabel: string;
  items: DecryptedItem[];
  unlock: (password: string) => Promise<void>;
  setup: (password: string) => Promise<void>;
  rotateMasterPassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<void>;
  importItems: (entries: PortableItem[]) => Promise<number>;
  lock: () => void;
  create: (input: CreateInput) => Promise<DecryptedItem>;
  update: (input: UpdateInput) => Promise<void>;
  remove: (id: string) => Promise<void>;
  toggleFavorite: (id: string) => Promise<void>;
  toggleArchive: (id: string) => Promise<void>;
}

const VaultContext = createContext<VaultApi | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { status, refreshMe } = useSession();
  const [key, setKey] = useState<CryptoKey | null>(null);
  const [items, setItems] = useState<DecryptedItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [busyLabel, setBusyLabel] = useState("Working…");
  const keyRef = useRef<CryptoKey | null>(null);

  const setEncryptionKey = useCallback((next: CryptoKey | null) => {
    keyRef.current = next;
    setKey(next);
    if (!next) setItems([]);
  }, []);

  const lock = useCallback(() => {
    setEncryptionKey(null);
  }, [setEncryptionKey]);

  // Idle auto-lock. Any pointer/key activity resets the timer while unlocked.
  useEffect(() => {
    if (!key) return;
    let timer = window.setTimeout(() => setEncryptionKey(null), IDLE_LOCK_MS);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setEncryptionKey(null), IDLE_LOCK_MS);
    };
    window.addEventListener("pointerdown", reset);
    window.addEventListener("keydown", reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerdown", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [key, setEncryptionKey]);

  const unlock = useCallback(
    async (password: string) => {
      setBusy(true);
      setBusyLabel("Deriving vault key…");
      try {
        const kdf = await api.getKDF();
        const derived = await deriveKeys(password, kdf);
        setBusyLabel("Verifying…");
        const res = await api.verifyVault(derived.verificationHash);
        setBusyLabel("Decrypting items…");
        const decrypted = await decryptItems(res.items, derived.encryptionKey);
        setEncryptionKey(derived.encryptionKey);
        setItems(decrypted);
      } finally {
        setBusy(false);
      }
    },
    [setEncryptionKey],
  );

  const setup = useCallback(
    async (password: string) => {
      setBusy(true);
      setBusyLabel("Creating your vault…");
      try {
        const policy = await api.cryptoPolicy();
        const kdf = { ...policy.kdfParams, salt: generateSaltHex() };
        const derived = await deriveKeys(password, kdf);
        await api.setupVault({
          verificationHash: derived.verificationHash,
          kdfParams: kdf,
        });
        setEncryptionKey(derived.encryptionKey);
        setItems([]);
        await refreshMe();
      } finally {
        setBusy(false);
      }
    },
    [refreshMe, setEncryptionKey],
  );

  const requireKey = useCallback((): CryptoKey => {
    const current = keyRef.current;
    if (!current) throw new Error("Vault is locked");
    return current;
  }, []);

  const create = useCallback(
    async (input: CreateInput) => {
      const current = requireKey();
      const secret = await encryptFields(input.fields, current);
      const created: VaultItem = await api.createItem({
        type: input.type,
        name: input.name.trim(),
        metadata: metadataFor(input.type, input.fields),
        secret,
        favorite: input.favorite,
        archived: input.archived,
      });
      const decrypted = await decryptItem(created, current);
      setItems((prev) => [decrypted, ...prev]);
      return decrypted;
    },
    [requireKey],
  );

  const persist = useCallback(
    async (item: DecryptedItem, fields: ItemFields, current: CryptoKey) => {
      const secret = await encryptFields(fields, current, itemAAD(item.id));
      const updated = await api.updateItem(item.id, {
        type: item.type,
        name: item.name.trim(),
        metadata: metadataFor(item.type, fields),
        secret,
        favorite: item.favorite,
        archived: item.archived,
      });
      const decrypted = await decryptItem(updated, current);
      setItems((prev) =>
        prev.map((it) => (it.id === item.id ? decrypted : it)),
      );
      return decrypted;
    },
    [],
  );

  const update = useCallback(
    async (input: UpdateInput) => {
      const current = requireKey();
      const existing = items.find((it) => it.id === input.id);
      if (!existing) throw new Error("Item not found");
      const next: DecryptedItem = {
        ...existing,
        type: input.type,
        name: input.name,
        favorite: input.favorite ?? existing.favorite,
        archived: input.archived ?? existing.archived,
      };
      await persist(next, input.fields, current);
    },
    [items, persist, requireKey],
  );

  const remove = useCallback(
    async (id: string) => {
      await api.deleteItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
    },
    [],
  );

  const toggleFavorite = useCallback(
    async (id: string) => {
      const current = requireKey();
      const existing = items.find((it) => it.id === id);
      if (!existing || existing.corrupt) return;
      await persist(
        { ...existing, favorite: !existing.favorite },
        existing.fields,
        current,
      );
    },
    [items, persist, requireKey],
  );

  const toggleArchive = useCallback(
    async (id: string) => {
      const current = requireKey();
      const existing = items.find((it) => it.id === id);
      if (!existing || existing.corrupt) return;
      await persist(
        { ...existing, archived: !existing.archived },
        existing.fields,
        current,
      );
    },
    [items, persist, requireKey],
  );

  const rotateMasterPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (newPassword.length < 12) {
        throw new Error("New master password must be at least 12 characters.");
      }
      setBusy(true);
      setBusyLabel("Re-encrypting vault…");
      try {
        const currentKDF = await api.getKDF();
        const oldDerived = await deriveKeys(currentPassword, currentKDF);
        const verified = await api.verifyVault(oldDerived.verificationHash);
        const decryptedAll = await decryptItems(
          verified.items,
          oldDerived.encryptionKey,
        );
        if (decryptedAll.some((i) => i.corrupt)) {
          throw new Error(
            "One or more items failed to decrypt with the current master password.",
          );
        }

        const policy = await api.cryptoPolicy();
        const newKDF = { ...policy.kdfParams, salt: generateSaltHex() };
        const newDerived = await deriveKeys(newPassword, newKDF);

        const rotatedPayload = await Promise.all(
          decryptedAll.map(async (item) => ({
            id: item.id,
            secret: await encryptFields(
              item.fields,
              newDerived.encryptionKey,
              itemAAD(item.id),
            ),
          })),
        );

        await api.rotateVault({
          currentVerificationHash: oldDerived.verificationHash,
          newVerificationHash: newDerived.verificationHash,
          kdfParams: newKDF,
          items: rotatedPayload,
        });

        setEncryptionKey(newDerived.encryptionKey);
        setItems(decryptedAll);
        await refreshMe();
      } finally {
        setBusy(false);
      }
    },
    [refreshMe, setEncryptionKey],
  );

  const importItems = useCallback(
    async (entries: PortableItem[]) => {
      const current = requireKey();
      let imported = 0;
      for (const entry of entries) {
        if (!entry.name.trim()) continue;
        const secret = await encryptFields(entry.fields, current);
        const created = await api.createItem({
          type: entry.type,
          name: entry.name.trim(),
          metadata: entry.metadata ?? metadataFor(entry.type, entry.fields),
          secret,
          favorite: entry.favorite,
          archived: entry.archived,
        });
        const decrypted = await decryptItem(created, current);
        setItems((prev) => [decrypted, ...prev]);
        imported++;
      }
      return imported;
    },
    [requireKey],
  );

  // Lock the vault if the session disappears.
  useEffect(() => {
    if (status !== "authed") lock();
  }, [status, lock]);

  const value = useMemo<VaultApi>(
    () => ({
      locked: key === null,
      busy,
      busyLabel,
      items,
      unlock,
      setup,
      rotateMasterPassword,
      importItems,
      lock,
      create,
      update,
      remove,
      toggleFavorite,
      toggleArchive,
    }),
    [
      key,
      busy,
      busyLabel,
      items,
      unlock,
      setup,
      rotateMasterPassword,
      importItems,
      lock,
      create,
      update,
      remove,
      toggleFavorite,
      toggleArchive,
    ],
  );

  return (
    <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
  );
}

export function useVault(): VaultApi {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used inside VaultProvider");
  return ctx;
}

export { errorMessage };
