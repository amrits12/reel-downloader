const form = document.getElementById("reelForm");
const urlInput = document.getElementById("urlInput");
const submitButton = document.getElementById("submitButton");
const clearButton = document.getElementById("clearButton");
const statusMessage = document.getElementById("statusMessage");
const errorMessage = document.getElementById("errorMessage");
const emptyState = document.getElementById("emptyState");
const resultCard = document.getElementById("resultCard");
const resultKind = document.getElementById("resultKind");
const resultTitle = document.getElementById("resultTitle");
const resultDescription = document.getElementById("resultDescription");
const embedFrame = document.getElementById("embedFrame");
const resultEmbed = document.getElementById("resultEmbed");
const videoFrame = document.getElementById("videoFrame");
const resultVideo = document.getElementById("resultVideo");
const openPostLink = document.getElementById("openPostLink");
const openEmbedLink = document.getElementById("openEmbedLink");
const downloadButton = document.getElementById("downloadButton");
const savedDownloadLink = document.getElementById("savedDownloadLink");
const openVideoLink = document.getElementById("openVideoLink");
const downloadVideoLink = document.getElementById("downloadVideoLink");
let activeInstagramUrl = "";
let activeMeta = null;

function setStatus(message) {
  statusMessage.textContent = message;
}

function clearError() {
  errorMessage.hidden = true;
  errorMessage.textContent = "";
}

function showError(message) {
  errorMessage.hidden = false;
  errorMessage.textContent = message;
}

function resetResult() {
  resultVideo.pause();
  resultVideo.removeAttribute("src");
  resultVideo.removeAttribute("poster");
  resultVideo.load();
  resultEmbed.removeAttribute("src");

  resultTitle.textContent = "";
  resultDescription.textContent = "";
  resultKind.textContent = "";
  openPostLink.href = "#";
  openEmbedLink.href = "#";
  savedDownloadLink.href = "#";
  openVideoLink.href = "#";
  downloadVideoLink.href = "#";
  savedDownloadLink.hidden = true;
  downloadVideoLink.removeAttribute("download");
  openVideoLink.hidden = true;
  downloadVideoLink.hidden = true;
  downloadButton.hidden = true;
  downloadButton.disabled = false;
  downloadButton.textContent = "Download reel";
  embedFrame.hidden = true;
  videoFrame.hidden = true;
  activeInstagramUrl = "";
  activeMeta = null;

  resultCard.hidden = true;
  emptyState.hidden = false;
}

function normalizeInstagramUrlClient(input) {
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

  const segments = parsedUrl.pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    throw new Error("Use a direct Instagram reel or post URL, not a profile page.");
  }

  const kindRaw = segments[0].toLowerCase();
  if (!["reel", "reels", "p", "tv"].includes(kindRaw)) {
    throw new Error("Use a direct Instagram reel or post URL, not a profile page.");
  }

  const kind = kindRaw === "reels" ? "reel" : kindRaw;
  const code = segments[1];
  const normalizedUrl = `https://www.instagram.com/${kind}/${code}/`;

  return {
    kind,
    code,
    normalizedUrl,
    embedUrl: `${normalizedUrl}embed/captioned/`,
  };
}

function renderEmbedPreview(meta) {
  emptyState.hidden = true;
  resultCard.hidden = false;
  embedFrame.hidden = false;
  videoFrame.hidden = true;
  downloadButton.hidden = false;
  downloadButton.disabled = false;
  downloadButton.textContent = "Download reel";
  savedDownloadLink.hidden = true;
  openVideoLink.hidden = true;
  downloadVideoLink.hidden = true;

  resultKind.textContent = meta.kind === "p" ? "Instagram post embed" : "Instagram reel embed";
  resultTitle.textContent = "Instagram preview ready";
  resultDescription.textContent = "This embed comes from the link you pasted. If a direct video file is available, it will appear below automatically.";
  resultEmbed.src = meta.embedUrl;
  openPostLink.href = meta.normalizedUrl;
  openEmbedLink.href = meta.embedUrl;
}

function renderDirectResult(payload, meta) {
  renderEmbedPreview(meta);
  videoFrame.hidden = false;
  openVideoLink.hidden = false;
  downloadVideoLink.hidden = false;

  resultKind.textContent = payload.kind === "p" ? "Instagram post video" : "Instagram reel video";
  resultTitle.textContent = payload.title || "Instagram reel";
  resultDescription.textContent = payload.description || "Video resolved successfully.";
  resultVideo.src = payload.videoUrl;
  if (payload.thumbnailUrl) {
    resultVideo.poster = payload.thumbnailUrl;
  }
  resultVideo.load();

  openPostLink.href = payload.normalizedUrl;
  openEmbedLink.href = meta.embedUrl;
  openVideoLink.href = payload.videoUrl;
  downloadVideoLink.href = payload.videoUrl;
  downloadVideoLink.setAttribute("download", payload.downloadName || "instagram-reel.mp4");
}

async function fetchReel(url) {
  const response = await fetch(`/api/reel?url=${encodeURIComponent(url)}`);
  const payload = await response.json();

  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || "Unable to resolve this Instagram link.");
  }

  return payload;
}

async function requestDownload(url) {
  const response = await fetch(`/api/download?url=${encodeURIComponent(url)}`);
  const payload = await response.json();

  if (!response.ok || !payload.ok) {
    throw new Error(payload.error || "Unable to download this Instagram link.");
  }

  return payload;
}

function triggerBrowserDownload(fileUrl, filename) {
  const anchor = document.createElement("a");
  anchor.href = fileUrl;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
}

async function handleSubmit(event) {
  event.preventDefault();
  clearError();

  const url = urlInput.value.trim();
  if (!url) {
    showError("Paste an Instagram reel or post URL first.");
    resetResult();
    return;
  }

  let meta;
  try {
    meta = normalizeInstagramUrlClient(url);
  } catch (error) {
    showError(error instanceof Error ? error.message : "Invalid Instagram URL.");
    resetResult();
    return;
  }

  submitButton.disabled = true;
  setStatus("Loading Instagram preview...");
  activeInstagramUrl = url;
  activeMeta = meta;

  try {
    renderEmbedPreview(meta);
    const payload = await fetchReel(url);
    renderDirectResult(payload, meta);
    setStatus("Reel loaded. You can use the Instagram embed or the direct video player.");

    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set("url", url);
    window.history.replaceState({}, "", nextUrl);
  } catch (error) {
    renderEmbedPreview(meta);
    setStatus("Instagram preview loaded. Direct video extraction was not available for this link.");
  } finally {
    submitButton.disabled = false;
  }
}

async function handleDownloadClick() {
  clearError();

  if (!activeInstagramUrl || !activeMeta) {
    showError("Paste a reel URL first.");
    return;
  }

  downloadButton.disabled = true;
  downloadButton.textContent = "Downloading...";
  setStatus("Downloading the reel to the local downloads folder...");

  try {
    const payload = await requestDownload(activeInstagramUrl);
    savedDownloadLink.href = payload.downloadUrl;
    savedDownloadLink.download = payload.filename;
    savedDownloadLink.hidden = false;
    triggerBrowserDownload(payload.downloadUrl, payload.filename);
    setStatus(`Reel downloaded. Saved as ${payload.filename}.`);
  } catch (error) {
    showError(
      error instanceof Error ? error.message : "Unable to download this reel."
    );
    setStatus("Instagram preview is loaded, but the download step failed.");
  } finally {
    downloadButton.disabled = false;
    downloadButton.textContent = "Download reel";
  }
}

function handleClear() {
  form.reset();
  clearError();
  setStatus("");
  resetResult();

  const nextUrl = new URL(window.location.href);
  nextUrl.searchParams.delete("url");
  window.history.replaceState({}, "", nextUrl);
  urlInput.focus();
}

form.addEventListener("submit", handleSubmit);
clearButton.addEventListener("click", handleClear);
downloadButton.addEventListener("click", handleDownloadClick);

const initialUrl = new URL(window.location.href).searchParams.get("url");
if (initialUrl) {
  urlInput.value = initialUrl;
  form.requestSubmit();
}
