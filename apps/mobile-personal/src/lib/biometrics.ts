import * as SecureStore from "expo-secure-store";
import {
  authenticateBiometric,
  isBiometricAvailable,
} from "@lockkeep/mobile-ui";

export { authenticateBiometric, isBiometricAvailable };

const BIOMETRIC_KEY_STORE = "lockkeep.mobile.personal.vaultKey";

export async function saveBiometricVaultKey(hexKey: string): Promise<void> {
  await SecureStore.setItemAsync(BIOMETRIC_KEY_STORE, hexKey, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
}

export async function hasBiometricVaultKey(): Promise<boolean> {
  try {
    const val = await SecureStore.getItemAsync(BIOMETRIC_KEY_STORE);
    return Boolean(val);
  } catch {
    return false;
  }
}

export async function loadBiometricVaultKey(): Promise<string | null> {
  const ok = await authenticateBiometric(
    "Unlock your vault",
    "Use master password",
  );
  if (!ok) return null;
  return SecureStore.getItemAsync(BIOMETRIC_KEY_STORE);
}

export async function clearBiometricVaultKey(): Promise<void> {
  await SecureStore.deleteItemAsync(BIOMETRIC_KEY_STORE).catch(() => {});
}
