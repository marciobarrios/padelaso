/**
 * Universal Links (iOS) and App Links (Android) for the production app.
 * The shared season link, /temporada?grupo=…&temporada=… (seasonSharePath),
 * links shared with image cards, /compartido/… (shareLinkPath), group invites,
 * /join/CODE (invitePath), and scheduled matches, /partido/CODE/MATCH
 * (scheduledMatchPath), open in the app when it's installed; without it they open on the web. Keep in sync with the
 * production entry in apps/mobile/app.config.ts.
 */
const APP_ID = "com.padelaso.mobile";
/** The Apple developer team that signs the app. */
export const APPLE_TEAM_ID: string = "76F87CFF9H";
/**
 * SHA-256 fingerprints of the certificates that sign the Android app: the EAS
 * production keystore. Add Google Play's app signing key once the app is on Play.
 */
export const ANDROID_CERT_FINGERPRINTS: readonly string[] = [
  "52:70:D4:16:F3:B0:D4:63:3C:3A:C0:D1:E1:86:19:01:53:A1:AA:BB:0E:5A:FD:F9:4B:A6:EA:A8:D3:71:45:EA",
];

export function appleAppSiteAssociation(teamId = APPLE_TEAM_ID) {
  if (!/^[A-Z0-9]{10}$/.test(teamId)) return null;
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${APP_ID}`],
          components: [
            { "/": "/temporada", comment: "A shared season" },
            { "/": "/compartido/*", comment: "A link shared with an image card" },
            { "/": "/join/*", comment: "A group invite" },
            { "/": "/partido/*", comment: "A scheduled match" },
          ],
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
