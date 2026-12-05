import { createClient, processLock } from "@supabase/supabase-js";
import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";
import { appSchemes } from "../config/public-settings";
import { settings } from "../config/settings";
import { createSessionStorage } from "./storage";
import { installAuthCrypto } from "./crypto";

installAuthCrypto(globalThis, {
  getRandomValues: (array) => {
    Crypto.getRandomValues(
      new Uint8Array(array.buffer, array.byteOffset, array.byteLength),
    );
    return array;
  },
  randomUUID: Crypto.randomUUID,
  digest: (_algorithm, data) =>
    Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, data),
});

export const secureStoreOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  // No biometric prompt on refresh. OS device protection guards the keychain.
  requireAuthentication: false,
};
export const sessionStorage = createSessionStorage({
  getItem: (key) => SecureStore.getItemAsync(key, secureStoreOptions),
  setItem: (key, value) => SecureStore.setItemAsync(key, value, secureStoreOptions),
  removeItem: (key) => SecureStore.deleteItemAsync(key, secureStoreOptions),
});
export const scheme =
  appSchemes[
    settings.status === "invalid" ? "development" : settings.environment
  ];
export const storageKey =
  settings.status === "configured"
    ? `padelaso.${settings.environment}.${new URL(settings.url).host.replaceAll(":", "_")}.auth`
    : "padelaso.unconfigured.auth";
export const supabase =
  settings.status === "configured"
    ? createClient(settings.url, settings.publishableKey, {
        auth: {
          storage: sessionStorage,
          storageKey,
          flowType: "pkce",
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: false,
          lock: processLock,
        },
      })
    : null;
