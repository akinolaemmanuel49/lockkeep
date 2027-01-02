import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";

const BIOMETRIC_KEY_STORE = "lockkeep.mobile.personal.vaultKey";

export async function isBiometricAvailable(): Promise<boolean> {
  try {
    const hasHardware = await LocalAuthentication.hasHardwareAsync();
    if (!hasHardware) return false;
    return await LocalAuthentication.isEnrolledAsync();
  } catch {
    return false;
  }
}

export async function authenticateBiometric(
  promptMessage = "Unlock LockKeep Personal Vault",
): Promise<boolean> {
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage,
      fallbackLabel: "Use master password",
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
    });
    return res.success;
  } catch {
    return false;
  }
}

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
  const ok = await authenticateBiometric("Unlock your vault");
  if (!ok) return null;
  return SecureStore.getItemAsync(BIOMETRIC_KEY_STORE);
}

export async function clearBiometricVaultKey(): Promise<void> {
  await SecureStore.deleteItemAsync(BIOMETRIC_KEY_STORE).catch(() => {});
}
