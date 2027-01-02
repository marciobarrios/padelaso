/**
 * Apple's numeric App Store ID for the iOS app. Unset until the app is
 * published; both websites then omit the Smart App Banner and the download link.
 */
export function appleAppStoreId(
  raw: string | undefined = process.env.NEXT_PUBLIC_APPLE_APP_ID,
): string | null {
  const id = raw?.trim() ?? "";
  return /^[1-9][0-9]{5,15}$/.test(id) ? id : null;
}

export function appleAppStoreUrl(id: string): string {
  return `https://apps.apple.com/app/id${id}`;
}

/** Next.js `itunes` metadata, or nothing when the App Store ID is missing. */
export function appleItunesMetadata(): { appId: string } | undefined {
  const appId = appleAppStoreId();
  return appId ? { appId } : undefined;
}
