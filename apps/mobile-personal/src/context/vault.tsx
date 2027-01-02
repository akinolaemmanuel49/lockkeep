import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  decryptEncryptedVault,
  decryptItem,
  decryptItems,
  encryptFields,
  exportEncryptedVault,
  exportVaultKey,
  generateSaltHex,
  importVaultKey,
  itemAAD,
  parseImportCSV,
  parseImportJSON,
  type DecryptedItem,
  type ItemFields,
  type PortableItem,
  type VaultItemType,
} from "@lockkeep/core";
import { deriveKeysFast, KdfWorkerHost } from "../lib/kdf-worker";
import { useSession } from "./session";
import {
  clearBiometricVaultKey,
  hasBiometricVaultKey,
  isBiometricAvailable,
  loadBiometricVaultKey,
  saveBiometricVaultKey,
} from "../lib/biometrics";

interface VaultContextValue {
  locked: boolean;
  items: DecryptedItem[];
  loading: boolean;
  busyStage: string | null;
  biometricReady: boolean;
  biometricEnabled: boolean;
  unlockWithPassword: (
    masterPassword: string,
    enableBiometric?: boolean,
  ) => Promise<void>;
  unlockWithBiometrics: () => Promise<boolean>;
  setupNewVault: (
    masterPassword: string,
    enableBiometric?: boolean,
  ) => Promise<void>;
  lock: () => void;
  reload: () => Promise<void>;
  createItem: (
    type: VaultItemType,
    name: string,
    fields: ItemFields,
  ) => Promise<void>;
  updateItem: (
    item: DecryptedItem,
    name: string,
    fields: ItemFields,
  ) => Promise<void>;
  toggleFavorite: (item: DecryptedItem) => Promise<void>;
  toggleArchive: (item: DecryptedItem) => Promise<void>;
  deleteItem: (id: string) => Promise<void>;
  rotateMasterPassword: (
    currentMaster: string,
    nextMaster: string,
  ) => Promise<void>;
  resetVault: (newMasterPassword: string) => Promise<void>;
  exportBackup: (passphrase: string) => Promise<string>;
  importBackup: (
    rawText: string,
    format: "encrypted" | "json" | "csv",
    passphrase?: string,
  ) => Promise<number>;
  disableBiometrics: () => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { status, client, refreshMe } = useSession();
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [items, setItems] = useState<DecryptedItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyStage, setBusyStage] = useState<string | null>(null);
  const [biometricReady, setBiometricReady] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  useEffect(() => {
    void (async () => {
      const [avail, hasKey] = await Promise.all([
        isBiometricAvailable(),
        hasBiometricVaultKey(),
      ]);
      setBiometricReady(avail);
      setBiometricEnabled(avail && hasKey);
    })();
  }, [status]);

  useEffect(() => {
    if (status !== "authed") {
      setVaultKey(null);
      setItems([]);
    }
  }, [status]);

  const loadWithKey = useCallback(
    async (key: CryptoKey) => {
      setLoading(true);
      try {
        const list = await client.listItems();
        const decrypted = await decryptItems(list, key);
        setItems(decrypted);
      } finally {
        setLoading(false);
      }
    },
    [client],
  );

  const reload = useCallback(async () => {
    if (!vaultKey) return;
    await loadWithKey(vaultKey);
  }, [vaultKey, loadWithKey]);

  const unlockWithPassword = useCallback(
    async (masterPassword: string, enableBiometric = false) => {
      try {
        setBusyStage("Fetching KDF parameters…");
        const kdf = await client.getKDF();
        setBusyStage("Deriving master key…");
        const { encryptionKey, verificationHash } = await deriveKeysFast(
          masterPassword,
          kdf,
          { extractable: enableBiometric },
        );
        setBusyStage("Verifying vault…");
        const res = await client.verifyVault(verificationHash);
        setBusyStage("Decrypting items…");
        const decrypted = await decryptItems(res.items, encryptionKey);
        setItems(decrypted);
        setVaultKey(encryptionKey);
        if (enableBiometric && biometricReady) {
          const hex = await exportVaultKey(encryptionKey);
          await saveBiometricVaultKey(hex);
          setBiometricEnabled(true);
        }
      } finally {
        setBusyStage(null);
      }
    },
    [client, biometricReady],
  );

  const unlockWithBiometrics = useCallback(async (): Promise<boolean> => {
    const hex = await loadBiometricVaultKey();
    if (!hex) return false;
    const key = await importVaultKey(hex, false);
    await loadWithKey(key);
    setVaultKey(key);
    return true;
  }, [loadWithKey]);

  const setupNewVault = useCallback(
    async (masterPassword: string, enableBiometric = false) => {
      try {
        setBusyStage("Fetching crypto policy…");
        const policy = await client.cryptoPolicy();
        const kdf = { ...policy.kdfParams, salt: generateSaltHex() };
        setBusyStage("Deriving master key…");
        const { encryptionKey, verificationHash } = await deriveKeysFast(
          masterPassword,
          kdf,
          { extractable: enableBiometric },
        );
        setBusyStage("Creating vault…");
        await client.setupVault({ kdfParams: kdf, verificationHash });
        await refreshMe();
        setVaultKey(encryptionKey);
        setItems([]);
        if (enableBiometric && biometricReady) {
          const hex = await exportVaultKey(encryptionKey);
          await saveBiometricVaultKey(hex);
          setBiometricEnabled(true);
        }
      } finally {
        setBusyStage(null);
      }
    },
    [client, refreshMe, biometricReady],
  );

  const lock = useCallback(() => {
    setVaultKey(null);
    setItems([]);
  }, []);

  const disableBiometrics = useCallback(async () => {
    await clearBiometricVaultKey();
    setBiometricEnabled(false);
  }, []);

  const createItem = useCallback(
    async (type: VaultItemType, name: string, fields: ItemFields) => {
      if (!vaultKey) throw new Error("Vault is locked");
      const secret = await encryptFields(fields, vaultKey);
      const created = await client.createItem({
        type,
        name,
        secret,
      });
      const decrypted = await decryptItem(created, vaultKey);
      setItems((prev) => [decrypted, ...prev]);
    },
    [vaultKey, client],
  );

  const updateItem = useCallback(
    async (item: DecryptedItem, name: string, fields: ItemFields) => {
      if (!vaultKey) throw new Error("Vault is locked");
      const secret = await encryptFields(fields, vaultKey, itemAAD(item.id));
      const updated = await client.updateItem(item.id, {
        type: item.type,
        name,
        secret,
        favorite: item.favorite,
        archived: item.archived,
      });
      const decrypted = await decryptItem(updated, vaultKey);
      setItems((prev) => prev.map((it) => (it.id === item.id ? decrypted : it)));
    },
    [vaultKey, client],
  );

  const toggleFavorite = useCallback(
    async (item: DecryptedItem) => {
      if (!vaultKey || item.corrupt) return;
      const secret = await encryptFields(
        item.fields,
        vaultKey,
        itemAAD(item.id),
      );
      const updated = await client.updateItem(item.id, {
        type: item.type,
        name: item.name,
        secret,
        favorite: !item.favorite,
        archived: item.archived,
      });
      const decrypted = await decryptItem(updated, vaultKey);
      setItems((prev) => prev.map((it) => (it.id === item.id ? decrypted : it)));
    },
    [vaultKey, client],
  );

  const toggleArchive = useCallback(
    async (item: DecryptedItem) => {
      if (!vaultKey || item.corrupt) return;
      const secret = await encryptFields(
        item.fields,
        vaultKey,
        itemAAD(item.id),
      );
      const updated = await client.updateItem(item.id, {
        type: item.type,
        name: item.name,
        secret,
        favorite: item.favorite,
        archived: !item.archived,
      });
      const decrypted = await decryptItem(updated, vaultKey);
      setItems((prev) => prev.map((it) => (it.id === item.id ? decrypted : it)));
    },
    [vaultKey, client],
  );

  const deleteItem = useCallback(
    async (id: string) => {
      await client.deleteItem(id);
      setItems((prev) => prev.filter((it) => it.id !== id));
    },
    [client],
  );

  const rotateMasterPassword = useCallback(
    async (currentMaster: string, nextMaster: string) => {
      if (!vaultKey) throw new Error("Vault is locked");
      if (nextMaster.length < 10) {
        throw new Error("New master password must be at least 10 characters.");
      }
      setBusyStage("Verifying current master password…");
      try {
        const currentKdf = await client.getKDF();
        const cur = await deriveKeysFast(currentMaster, currentKdf);
        const policy = await client.cryptoPolicy();
        const nextKdf = { ...policy.kdfParams, salt: generateSaltHex() };
        setBusyStage("Deriving new master key…");
        const next = await deriveKeysFast(nextMaster, nextKdf, {
          extractable: biometricEnabled,
        });
        setBusyStage("Re-encrypting vault items…");
        const reencrypted = await Promise.all(
          items
            .filter((it) => !it.corrupt)
            .map(async (it) => ({
              id: it.id,
              secret: await encryptFields(
                it.fields,
                next.encryptionKey,
                itemAAD(it.id),
              ),
            })),
        );
        setBusyStage("Saving rotated vault…");
        await client.rotateVault({
          currentVerificationHash: cur.verificationHash,
          newVerificationHash: next.verificationHash,
          kdfParams: nextKdf,
          items: reencrypted,
        });
        setVaultKey(next.encryptionKey);
        if (biometricEnabled && biometricReady) {
          const hex = await exportVaultKey(next.encryptionKey);
          await saveBiometricVaultKey(hex);
        }
        await loadWithKey(next.encryptionKey);
      } finally {
        setBusyStage(null);
      }
    },
    [vaultKey, client, biometricEnabled, biometricReady, loadWithKey, items],
  );

  const resetVault = useCallback(
    async (newMasterPassword: string) => {
      if (newMasterPassword.length < 10) {
        throw new Error("Master password must be at least 10 characters.");
      }
      setBusyStage("Resetting vault…");
      try {
        const policy = await client.cryptoPolicy();
        const kdf = { ...policy.kdfParams, salt: generateSaltHex() };
        const { encryptionKey, verificationHash } = await deriveKeysFast(
          newMasterPassword,
          kdf,
          { extractable: biometricEnabled },
        );
        await client.setupVault({
          verificationHash,
          kdfParams: kdf,
          reset: true,
        });
        await clearBiometricVaultKey();
        setBiometricEnabled(false);
        await refreshMe();
        setVaultKey(encryptionKey);
        setItems([]);
      } finally {
        setBusyStage(null);
      }
    },
    [client, biometricEnabled, refreshMe],
  );

  const exportBackup = useCallback(
    async (passphrase: string): Promise<string> => {
      const bundle = await exportEncryptedVault(items, passphrase);
      return JSON.stringify(bundle, null, 2);
    },
    [items],
  );

  const importBackup = useCallback(
    async (
      rawText: string,
      format: "encrypted" | "json" | "csv",
      passphrase?: string,
    ): Promise<number> => {
      if (!vaultKey) throw new Error("Vault is locked");
      let portable: PortableItem[] = [];
      if (format === "encrypted") {
        if (!passphrase) throw new Error("Backup passphrase is required.");
        portable = await decryptEncryptedVault(JSON.parse(rawText), passphrase);
      } else if (format === "json") {
        portable = parseImportJSON(rawText);
      } else {
        portable = parseImportCSV(rawText);
      }
      let count = 0;
      for (const entry of portable) {
        const secret = await encryptFields(entry.fields, vaultKey);
        const created = await client.createItem({
          type: entry.type,
          name: entry.name,
          secret,
          favorite: entry.favorite,
        });
        const dec = await decryptItem(created, vaultKey);
        setItems((prev) => [dec, ...prev]);
        count++;
      }
      return count;
    },
    [vaultKey, client],
  );

  const value = useMemo<VaultContextValue>(
    () => ({
      locked: vaultKey === null,
      items,
      loading,
      busyStage,
      biometricReady,
      biometricEnabled,
      unlockWithPassword,
      unlockWithBiometrics,
      setupNewVault,
      lock,
      reload,
      createItem,
      updateItem,
      toggleFavorite,
      toggleArchive,
      deleteItem,
      rotateMasterPassword,
      resetVault,
      exportBackup,
      importBackup,
      disableBiometrics,
    }),
    [
      vaultKey,
      items,
      loading,
      busyStage,
      biometricReady,
      biometricEnabled,
      unlockWithPassword,
      unlockWithBiometrics,
      setupNewVault,
      lock,
      reload,
      createItem,
      updateItem,
      toggleFavorite,
      toggleArchive,
      deleteItem,
      rotateMasterPassword,
      resetVault,
      exportBackup,
      importBackup,
      disableBiometrics,
    ],
  );

  return (
    <VaultContext.Provider value={value}>
      <KdfWorkerHost />
      {children}
    </VaultContext.Provider>
  );
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used inside VaultProvider");
  return ctx;
}
