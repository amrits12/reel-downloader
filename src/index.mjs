import { launch } from "@cloudflare/playwright";

const INSTAGRAM_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36";
const DEFAULT_FETCH_HEADERS = {
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://www.instagram.com/",
  "User-Agent": INSTAGRAM_USER_AGENT,
};

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function errorResponse(message, status = 400) {
  return json({ ok: false, error: message }, status);
}

function decodeEscapedValue(value) {
  return String(value || "")
    .replace(/&amp;/gi, "&")
    .replace(/&#x27;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\\u0026/gi, "&")
    .replace(/\\u002F/gi, "/")
    .replace(/\\u003C/gi, "<")
    .replace(/\\u003E/gi, ">")
    .replace(/\\\//g, "/");
}

function extractMetaContent(html, propertyName) {
  const escaped = propertyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(
      `<meta[^>]+property=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${escaped}["'][^>]*>`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+name=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i"
    ),
    new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${escaped}["'][^>]*>`,
      "i"
    ),
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return decodeEscapedValue(match[1]);
    }
  }

  return "";
}

function pickFirstMatch(html, patterns) {
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return decodeEscapedValue(match[1]);
    }
  }

  return "";
}

function isSupportedInstagramPath(pathname) {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    return false;
  }

  const firstSegment = segments[0].toLowerCase();
  return ["reel", "reels", "p", "tv"].includes(firstSegment);
}

function normalizeInstagramUrl(input) {
  if (!input || typeof input !== "string") {
    throw new Error("Paste an Instagram reel or post link.");
  }

  let candidate = input.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(candidate);
  } catch {
    throw new Error("That does not look like a valid URL.");
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isInstagramHost =
    hostname === "instagram.com" || hostname.endsWith(".instagram.com");

  if (!isInstagramHost) {
    throw new Error("Only Instagram links are supported.");
  }

  if (!isSupportedInstagramPath(parsedUrl.pathname)) {
    throw new Error("Use a direct Instagram reel or post URL, not a profile page.");
  }

  const [kindRaw, code] = parsedUrl.pathname.split("/").filter(Boolean);
  const kind = kindRaw.toLowerCase() === "reels" ? "reel" : kindRaw.toLowerCase();

  return {
    code,
    downloadName: buildDownloadName(kind, code),
    kind,
    normalizedUrl: `https://www.instagram.com/${kind}/${code}/`,
  };
}

function buildDownloadName(kind, code) {
  const safeKind = (kind || "reel").replace(/[^a-z0-9_-]/gi, "");
  const safeCode = (code || "clip").replace(/[^a-z0-9_-]/gi, "");
  return `instagram-${safeKind}-${safeCode}.mp4`;
}

function extractFromHtml(html) {
  return {
    description:
      extractMetaContent(html, "og:description") ||
      extractMetaContent(html, "twitter:description"),
    thumbnailUrl:
      extractMetaContent(html, "og:image") ||
      extractMetaContent(html, "twitter:image"),
    title:
      extractMetaContent(html, "og:title") ||
      extractMetaContent(html, "twitter:title"),
    videoUrl:
      extractMetaContent(html, "og:video:secure_url") ||
      extractMetaContent(html, "og:video") ||
      pickFirstMatch(html, [
        /"video_url":"([^"]+)"/i,
        /"contentUrl":"([^"]+)"/i,
        /"video_versions":\s*\[\s*\{[^}]*"url":"([^"]+)"/i,
        /"src":"([^"]+\.mp4[^"]*)"/i,
      ]),
  };
}

async function fetchInstagramHtml(url) {
  const response = await fetch(url, {
    headers: DEFAULT_FETCH_HEADERS,
    redirect: "follow",
  });

  return {
    ok: response.ok,
    status: response.status,
    statusText: response.statusText,
    text: await response.text(),
    url: response.url,
  };
}

async function resolveViaFetch(normalized) {
  const base = {
    code: normalized.code,
    description: "",
    downloadName: normalized.downloadName,
    kind: normalized.kind,
    normalizedUrl: normalized.normalizedUrl,
    thumbnailUrl: "",
    title: `Instagram ${normalized.kind}`,
    videoUrl: "",
  };

  const page = await fetchInstagramHtml(normalized.normalizedUrl);
  if (!page.ok) {
    throw new Error(
      `Instagram returned ${page.status} ${page.statusText}. Try a public reel or post link.`
    );
  }

  const pageResult = extractFromHtml(page.text);
  const embed = await fetchInstagramHtml(`${normalized.normalizedUrl}embed/captioned/`);
  const embedResult = embed.ok ? extractFromHtml(embed.text) : null;

  return {
    ...base,
    description: pageResult.description || embedResult?.description || base.description,
    thumbnailUrl: pageResult.thumbnailUrl || embedResult?.thumbnailUrl || "",
    title: pageResult.title || embedResult?.title || base.title,
    videoUrl: pageResult.videoUrl || embedResult?.videoUrl || "",
  };
}

async function extractWithBrowser(normalized, env, seed = null) {
  const browser = await launch(env.BROWSER);
  const context = await browser.newContext({
    locale: "en-US",
    userAgent: INSTAGRAM_USER_AGENT,
  });
  const page = await context.newPage();
  const seenVideoUrls = new Set();
  const metadata = {
    code: normalized.code,
    description: seed?.description || "",
    downloadName: normalized.downloadName,
    kind: normalized.kind,
    normalizedUrl: normalized.normalizedUrl,
    thumbnailUrl: seed?.thumbnailUrl || "",
    title: seed?.title || `Instagram ${normalized.kind}`,
    videoUrl: seed?.videoUrl || "",
  };

  const rememberVideo = (value) => {
    if (!value) {
      return;
    }

    const decoded = decodeEscapedValue(value);
    if (/^https?:\/\//i.test(decoded)) {
      seenVideoUrls.add(decoded);
      metadata.videoUrl = metadata.videoUrl || decoded;
    }
  };

  page.on("response", (response) => {
    const responseUrl = response.url();
    const contentType = response.headers()["content-type"] || "";

    if (contentType.startsWith("video/") || /\.mp4(\?|$)/i.test(responseUrl)) {
      rememberVideo(responseUrl);
    }
  });

  try {
    for (const candidateUrl of [
      normalized.normalizedUrl,
      `${normalized.normalizedUrl}embed/captioned/`,
    ]) {
      await page.goto(candidateUrl, {
        timeout: 30_000,
        waitUntil: "domcontentloaded",
      });

      await page.waitForTimeout(1500);
      await page.evaluate(() => {
        const video = document.querySelector("video");
        if (video) {
          video.muted = true;
          video.play().catch(() => {});
        }
      });
      await page.waitForTimeout(2000);

      const browserResult = await page.evaluate(() => {
        const readMeta = (selector) =>
          document.querySelector(selector)?.getAttribute("content") || "";
        const video = document.querySelector("video");

        return {
          description:
            readMeta('meta[property="og:description"]') ||
            readMeta('meta[name="twitter:description"]'),
          thumbnailUrl:
            readMeta('meta[property="og:image"]') ||
            readMeta('meta[name="twitter:image"]'),
          title:
            readMeta('meta[property="og:title"]') ||
            readMeta('meta[name="twitter:title"]') ||
            document.title ||
            "",
          videoUrl: video?.currentSrc || video?.src || "",
        };
      });

      metadata.description = browserResult.description || metadata.description;
      metadata.thumbnailUrl = browserResult.thumbnailUrl || metadata.thumbnailUrl;
      metadata.title = browserResult.title || metadata.title;
      rememberVideo(browserResult.videoUrl);

      if (metadata.videoUrl) {
        break;
      }
    }
  } finally {
    await context.close();
    await browser.close();
  }

  return metadata;
}

async function resolveInstagramMedia(inputUrl, env) {
  const normalized = normalizeInstagramUrl(inputUrl);

  let fetchedResult = null;
  let fetchError = null;

  try {
    fetchedResult = await resolveViaFetch(normalized);
    if (fetchedResult.videoUrl) {
      return fetchedResult;
    }
  } catch (error) {
    fetchError = error;
  }

  if (!env.BROWSER) {
    if (fetchedResult?.videoUrl) {
      return fetchedResult;
    }

    if (fetchError instanceof Error) {
      throw fetchError;
    }

    throw new Error("The Browser Rendering binding is missing.");
  }

  const browserResult = await extractWithBrowser(normalized, env, fetchedResult);
  if (browserResult.videoUrl) {
    return browserResult;
  }

  throw new Error(
    "Instagram did not expose a downloadable video to Cloudflare Browser Rendering. The embed preview can still work, but raw downloads may be blocked for this link."
  );
}

function buildObjectKey(media) {
  return `instagram/${media.kind}/${media.code}.mp4`;
}

async function ensureDownloadedObject(inputUrl, env) {
  const media = await resolveInstagramMedia(inputUrl, env);
  const objectKey = buildObjectKey(media);
  const existing = await env.REELS_BUCKET.head(objectKey);

  if (!existing) {
    const videoResponse = await fetch(media.videoUrl, {
      headers: {
        Referer: "https://www.instagram.com/",
        "User-Agent": INSTAGRAM_USER_AGENT,
      },
      redirect: "follow",
    });

    if (!videoResponse.ok || !videoResponse.body) {
      throw new Error("Cloudflare reached Instagram, but the video file could not be fetched.");
    }

    await env.REELS_BUCKET.put(objectKey, videoResponse.body, {
      httpMetadata: {
        cacheControl: "public, max-age=31536000, immutable",
        contentDisposition: `attachment; filename="${media.downloadName}"`,
        contentType: videoResponse.headers.get("content-type") || "video/mp4",
      },
      customMetadata: {
        instagramCode: media.code,
        instagramUrl: media.normalizedUrl,
      },
    });
  }

  return {
    downloadUrl: `/downloads/${encodeURIComponent(objectKey)}`,
    filename: media.downloadName,
    kind: media.kind,
    normalizedUrl: media.normalizedUrl,
    title: media.title,
    videoUrl: media.videoUrl,
  };
}

async function handleDownloadObject(requestUrl, env) {
  const key = decodeURIComponent(requestUrl.pathname.replace(/^\/downloads\//, ""));
  if (!key) {
    return new Response("Missing file key.", { status: 400 });
  }

  const object = await env.REELS_BUCKET.get(key);
  if (!object) {
    return new Response("File not found.", { status: 404 });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);

  return new Response(object.body, {
    headers,
    status: 200,
  });
}

export default {
  async fetch(request, env) {
    const requestUrl = new URL(request.url);

    if (requestUrl.pathname === "/api/reel") {
      try {
        const url = requestUrl.searchParams.get("url") || "";
        const payload = await resolveInstagramMedia(url, env);
        return json({ ok: true, ...payload });
      } catch (error) {
        return errorResponse(
          error instanceof Error ? error.message : "Unable to resolve this Instagram link."
        );
      }
    }

    if (requestUrl.pathname === "/api/download") {
      try {
        const url = requestUrl.searchParams.get("url") || "";
        const payload = await ensureDownloadedObject(url, env);
        return json({ ok: true, ...payload });
      } catch (error) {
        return errorResponse(
          error instanceof Error ? error.message : "Unable to download this Instagram link."
        );
      }
    }

    if (requestUrl.pathname.startsWith("/downloads/")) {
      return handleDownloadObject(requestUrl, env);
    }

    return env.ASSETS.fetch(request);
  },
};
