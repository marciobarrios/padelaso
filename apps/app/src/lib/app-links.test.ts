import { describe, expect, it } from "vitest";
import { ANDROID_CERT_FINGERPRINTS, APPLE_TEAM_ID, appleAppSiteAssociation, assetLinks, wellKnownResponse } from "./app-links";

const fingerprint = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, "0").toUpperCase()).join(":");

describe("app link files", () => {
  it("claims only the shared link paths for the production iOS app", () => {
    expect(appleAppSiteAssociation("ABCDE12345")).toEqual({
      applinks: {
        details: [
          {
            appIDs: ["ABCDE12345.com.padelaso.mobile"],
            components: [
              { "/": "/temporada", comment: "A shared season" },
              { "/": "/compartido/*", comment: "A link shared with an image card" },
              { "/": "/join/*", comment: "A group invite" },
              { "/": "/partido/*", comment: "A scheduled match" },
            ],
          },
        ],
      },
    });
  });

  it("serves the production team's file", () => {
    expect(appleAppSiteAssociation()?.applinks.details[0].appIDs).toEqual([`${APPLE_TEAM_ID}.com.padelaso.mobile`]);
  });

  it("serves the production Android signing certificates", () => {
    expect(ANDROID_CERT_FINGERPRINTS.length).toBeGreaterThan(0);
    expect(assetLinks()?.[0].target.sha256_cert_fingerprints).toEqual(ANDROID_CERT_FINGERPRINTS);
  });

  it("lists the Android signing certificates for the production package", () => {
    expect(assetLinks([fingerprint])).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: "com.padelaso.mobile", sha256_cert_fingerprints: [fingerprint] },
      },
    ]);
  });

  it("serves nothing until every value is valid", async () => {
    expect(appleAppSiteAssociation("")).toBeNull();
    expect(appleAppSiteAssociation("abcde12345")).toBeNull();
    expect(assetLinks([])).toBeNull();
    expect(assetLinks([fingerprint, "AB:CD"])).toBeNull();
    expect(wellKnownResponse(null).status).toBe(404);
    const response = wellKnownResponse({ ok: true });
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ ok: true });
  });
});
