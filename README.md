# Instagram Reel Site on Cloudflare

This version is structured for a full Cloudflare deployment:

- Static frontend from `public/`
- Worker API from `src/index.mjs`
- Browser Rendering binding for extraction
- R2 bucket for saved downloads

## What you need in Cloudflare

1. Enable Browser Rendering for your account.
2. Create an R2 bucket named `instagram-reel-downloads`, or change the bucket name in [wrangler.jsonc](/C:/Users/TRUECLOUD/Documents/instagram-reel-site/wrangler.jsonc).

## Local setup

```powershell
npm install
npx wrangler login
npx wrangler r2 bucket create instagram-reel-downloads
npm run cf:dev
```

Use `wrangler dev --remote` because Browser Rendering and R2 bindings are remote resources.

## Deploy

```powershell
npm run cf:deploy
```

## GitHub + Cloudflare Workers Builds

1. Push this repository to GitHub.
2. In Cloudflare, go to `Workers & Pages`.
3. Select `Create application`.
4. Select `Import a repository`.
5. Choose the GitHub repo.
6. Keep the Worker name aligned with the `name` field in [wrangler.jsonc](/C:/Users/TRUECLOUD/Documents/instagram-reel-site/wrangler.jsonc).
7. Root directory: leave blank if this folder is the repo root. If this project lives inside a larger repo, set the path to this folder.
8. Build command: leave blank unless you add your own build step later.
9. Deploy command: `npx wrangler deploy`

## Important caveat

Cloudflare Browser Rendering requests are still identified as bot traffic. Public Instagram links can work, but Instagram may still block raw video extraction for some reels even though the app is fully hosted on Cloudflare.
