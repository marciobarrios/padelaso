/**
 * Universal Links (iOS) and App Links (Android) for the production app.
 * The shared season link, /stats?grupo=…&temporada=…, opens in the app when
 * it's installed and stays a web page otherwise. Keep in sync with the
 * production entry in apps/mobile/app.config.ts.
 */
const APP_ID = "com.padelaso.mobile";
/** The Apple developer team that signs the app. */
export const APPLE_TEAM_ID: string = "76F87CFF9H";
/** SHA-256 fingerprints of the certificates that sign the Android app. */
export const ANDROID_CERT_FINGERPRINTS: readonly string[] = [];

export function appleAppSiteAssociation(teamId = APPLE_TEAM_ID) {
  if (!/^[A-Z0-9]{10}$/.test(teamId)) return null;
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${APP_ID}`],
          components: [{ "/": "/stats", "?": { grupo: "?*", temporada: "?*" }, comment: "A shared season" }],
        },
      ],
    },
  };
}

export function assetLinks(fingerprints = ANDROID_CERT_FINGERPRINTS) {
  const valid = fingerprints.filter((value) => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value));
  if (valid.length === 0 || valid.length !== fingerprints.length) return null;
  return [
    {
      relation: ["delegate_permission/common.handle_all_urls"],
      target: { namespace: "android_app", package_name: APP_ID, sha256_cert_fingerprints: valid },
    },
  ];
}

/** The file as JSON, or 404 while it isn't configured. */
export function wellKnownResponse(body: unknown): Response {
  if (body === null) return new Response(null, { status: 404 });
  return Response.json(body, { headers: { "Cache-Control": "public, max-age=3600" } });
}
