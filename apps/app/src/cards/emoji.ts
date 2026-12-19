// `next/og` downloads every emoji's drawing from jsDelivr while it renders, and
// a failed download fails the whole image (MAR-487). It has no option for that:
// it calls the global `fetch`, so this answers those requests there. The emojis
// Padelaso itself uses come from `twemoji.json`; any other (a group can be named
// with one) is still downloaded, and left blank when that fails.

import type { ReactElement } from "react";
import { ImageResponse } from "next/og";
import twemoji from "./twemoji.json";

const TWEMOJI = /^https:\/\/cdn\.jsdelivr\.net\/gh\/twitter\/twemoji@[^/]+\/assets\/svg\/([\da-f-]+)\.svg$/;
const BLANK = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"/>';
const DOWNLOAD_TIMEOUT_MS = 3_000;

const drawings: Partial<Record<string, string>> = twemoji;
const answering = new WeakSet<typeof fetch>();

async function drawing(url: string, code: string, download: typeof fetch): Promise<Response> {
  const own = drawings[code];
  if (own) return new Response(own);
  try {
    const response = await download(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (response.ok) return new Response(await response.text());
  } catch {
    // Unreachable or too slow: blank, as for an emoji Twemoji lacks.
  }
  return new Response(BLANK);
}

/** Answers Twemoji requests; every other request goes to the `fetch` there was. */
function answerTwemoji() {
  const original = globalThis.fetch;
  // Next.js can replace `fetch` after this ran, so each image checks again.
  if (answering.has(original)) return;
  const answer: typeof fetch = (input, init) => {
    const code = typeof input === "string" ? TWEMOJI.exec(input)?.[1] : undefined;
    return code ? drawing(input as string, code, original) : original(input, init);
  };
  // Next.js keeps its own marks on the `fetch` it patched.
  globalThis.fetch = Object.assign(answer, original);
  answering.add(answer);
}

/** `next/og`'s `ImageResponse`, drawing its emojis without depending on jsDelivr. */
export function drawImage(element: ReactElement, options: ConstructorParameters<typeof ImageResponse>[1]): ImageResponse {
  answerTwemoji();
  return new ImageResponse(element, options);
}
