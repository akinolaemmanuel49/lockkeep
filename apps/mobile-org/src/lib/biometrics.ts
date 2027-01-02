import * as SecureStore from "expo-secure-store";
import {
  authenticateBiometric,
  isBiometricAvailable,
} from "@lockkeep/mobile-ui";

export { authenticateBiometric, isBiometricAvailable };

const BIOMETRIC_LOCK_PREF = "lockkeep.mobile.org.biometricLock";

export async function getBiometricLockEnabled(): Promise<boolean> {
  try {
    return (await SecureStore.getItemAsync(BIOMETRIC_LOCK_PREF)) === "1";
  } catch {
    return false;
  }
}

export async function setBiometricLockEnabled(enabled: boolean): Promise<void> {
  if (enabled) {
    await SecureStore.setItemAsync(BIOMETRIC_LOCK_PREF, "1");
  } else {
    await SecureStore.deleteItemAsync(BIOMETRIC_LOCK_PREF).catch(() => {});
  }
}
