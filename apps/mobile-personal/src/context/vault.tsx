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
  decryptItem,
  decryptItems,
  deriveKeys,
  encryptFields,
  exportVaultKey,
  generateSaltHex,
  importVaultKey,
  itemAAD,
  type DecryptedItem,
  type ItemFields,
  type VaultItemType,
} from "@lockkeep/core";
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
  disableBiometrics: () => Promise<void>;
}

const VaultContext = createContext<VaultContextValue | null>(null);

export function VaultProvider({ children }: { children: ReactNode }) {
  const { status, client, refreshMe } = useSession();
  const [vaultKey, setVaultKey] = useState<CryptoKey | null>(null);
  const [items, setItems] = useState<DecryptedItem[]>([]);
  const [loading, setLoading] = useState(false);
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
      const kdf = await client.getKDF();
      const { encryptionKey, verificationHash } = await deriveKeys(
        masterPassword,
        kdf,
        { extractable: enableBiometric },
      );
      const res = await client.verifyVault(verificationHash);
      const decrypted = await decryptItems(res.items, encryptionKey);
      setItems(decrypted);
      setVaultKey(encryptionKey);
      if (enableBiometric && biometricReady) {
        const hex = await exportVaultKey(encryptionKey);
        await saveBiometricVaultKey(hex);
        setBiometricEnabled(true);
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
      const policy = await client.cryptoPolicy();
      const kdf = { ...policy.kdfParams, salt: generateSaltHex() };
      const { encryptionKey, verificationHash } = await deriveKeys(
        masterPassword,
        kdf,
        { extractable: enableBiometric },
      );
      await client.setupVault({ kdfParams: kdf, verificationHash });
      await refreshMe();
      setVaultKey(encryptionKey);
      setItems([]);
      if (enableBiometric && biometricReady) {
        const hex = await exportVaultKey(encryptionKey);
        await saveBiometricVaultKey(hex);
        setBiometricEnabled(true);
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

  const value = useMemo<VaultContextValue>(
    () => ({
      locked: vaultKey === null,
      items,
      loading,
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
      disableBiometrics,
    }),
    [
      vaultKey,
      items,
      loading,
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
      disableBiometrics,
    ],
  );

  return (
    <VaultContext.Provider value={value}>{children}</VaultContext.Provider>
  );
}

export function useVault() {
  const ctx = useContext(VaultContext);
  if (!ctx) throw new Error("useVault must be used inside VaultProvider");
  return ctx;
}
