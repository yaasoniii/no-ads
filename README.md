# No Ads

Paste a link (or hit **Share → No Ads** in TikTok / Instagram), and the video lands in your
gallery. No ads, no feed, no autoplay, nothing between you and the clip.

It works with any site [yt-dlp](https://github.com/yt-dlp/yt-dlp) supports (1,000+), with
TikTok and Instagram as the main targets.

```
 phone (No Ads app)                      your server (this repo's /server)
 ┌──────────────────┐   1. link          ┌──────────────────────────────┐
 │ paste / Share →  │ ─────────────────▶ │ yt-dlp + ffmpeg fetch the    │
 │                  │   2. progress      │ video from TikTok/Instagram  │
 │                  │ ◀───────────────── │                              │
 │ save to gallery  │   3. the file      │ deletes it once you have it  │
 └──────────────────┘ ◀───────────────── └──────────────────────────────┘
```

**Why a server?** Phones can't run yt-dlp, and TikTok/Instagram change their internals every
few weeks. A small server you run yourself is the only reliable way to keep downloads working.
Nothing goes through anyone else's infrastructure.

## Contents

- [Quick start](#quick-start)
- [Server configuration](#server-configuration)
- [Instagram posts that need a login](#instagram-posts-that-need-a-login)
- [Using it away from home](#using-it-away-from-home)
- [Things worth knowing](#things-worth-knowing)
- [Development](#development)

## Quick start

You need two things: the **server** running somewhere your phone can reach, and the **app** on
your phone.

### 1. Run the server

**Docker (recommended; needs Docker Compose 2.24+):**

```bash
git clone https://github.com/yaasoniii/no-ads.git
cd no-ads
docker compose up -d --build
```

**Without Docker** (needs Python 3.11+, tested on 3.13, and [ffmpeg](https://ffmpeg.org/download.html)):

```bash
cd server
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
uvicorn noads_server.main:create_app --factory --host 0.0.0.0 --port 8000
```

Check it's up: `curl http://localhost:8000/health` should print `{"status":"ok", ...}`.

Find the machine's address on your Wi-Fi (e.g. `192.168.1.20`). You'll type
`192.168.1.20:8000` into the app.

> Running it on the same home network as your phone is the easiest setup, and also the one
> most likely to work with Instagram/TikTok (see [IP blocking](#things-worth-knowing)).

### 2. Get the app

The app is built with [Expo](https://expo.dev). The share-sheet integration needs a real
install (it doesn't work in Expo Go), so build it with EAS:

```bash
cd app
npm install
npx eas-cli@latest login
npx eas-cli@latest init
npx eas-cli@latest build --platform android --profile preview
```

EAS gives you a link to an **APK**: open it on your phone and install it (Android will ask to
allow installs from your browser). iOS builds need a paid Apple developer account; run
`eas build --platform ios --profile preview` and follow its prompts.

Just want to look around first? `npm run web` runs the UI in a browser. Downloads can't be saved
there (browsers can't write to your gallery), but you can test the server connection.

### 3. Connect them

Open the app → **Settings** → enter the server address → **Test connection**. You should see
`Connected · yt-dlp <version>`. Then paste a link and tap **Download**, or share a video
straight to No Ads from TikTok/Instagram.

## Server configuration

All optional. Set them in `server/.env` (copy `server/.env.example`) when using Docker.

| Variable | Default | What it does |
| --- | --- | --- |
| `NOADS_API_KEY` | *(none)* | If set, every request must send it (`X-API-Key`). **Set this if the server is reachable from outside your own network.** Generate one with `openssl rand -hex 24`, then paste it into the app's Settings. |
| `NOADS_MAX_FILESIZE_MB` | `500` | Refuse videos bigger than this. |
| `NOADS_MAX_CONCURRENT` | `2` | Downloads running at once. |
| `NOADS_JOB_TTL_MINUTES` | `30` | Finished files are deleted after this long (the app deletes its own as soon as it has them). |
| `NOADS_AUTO_UPDATE` | `0` | `1` = install the newest yt-dlp every time the container starts. See below. |
| `NOADS_COOKIES_FILE` | *(none)* | Path to a cookies file for logged-in-only posts. |

### Keep yt-dlp up to date

TikTok and Instagram break downloaders constantly, usually with a fix released within days. When
downloads suddenly start failing, update yt-dlp first:

```bash
docker compose build --no-cache && docker compose up -d   # Docker
pip install -U yt-dlp                                      # without Docker
```

Or set `NOADS_AUTO_UPDATE=1` and just restart the container now and then. The current version is
shown in the app after **Test connection**.

## Instagram posts that need a login

Public Reels usually work as-is. Some posts (private accounts you follow, age-restricted, or when
Instagram gets suspicious of your IP) need a logged-in session:

1. In a desktop browser where you're logged into Instagram, export your cookies in **Netscape
   format** (a browser extension such as "Get cookies.txt LOCALLY" does this).
2. Save it as `cookies.txt` next to `docker-compose.yml`, uncomment the `volumes:` lines there,
   and set `NOADS_COOKIES_FILE=/run/secrets/cookies.txt` in `server/.env`.
3. `docker compose up -d`.

**Treat that file like a password**: it is your login. It's in `.gitignore`; never commit or
share it. Using a throwaway account is safer than your main one.

## Using it away from home

On mobile data, your phone can't reach `192.168.1.20`. Two good options:

- **[Tailscale](https://tailscale.com)** (easiest). Install it on the server and the phone, then
  use the server's Tailscale address in the app. Nothing is exposed to the internet.
- **HTTPS reverse proxy** (e.g. Caddy or Cloudflare Tunnel) in front of port 8000. If you do
  this, **set `NOADS_API_KEY`**, otherwise anyone who finds the address can use your server.

The app warns you if you point it at a plain `http://` address that isn't on your own network,
because your API key would travel unencrypted.

## Things worth knowing

- **IP blocking.** TikTok and Instagram often block cloud/datacenter IPs (AWS, DigitalOcean, …).
  A cheap VPS may work for a day and then fail with "the site is blocking this server". A machine
  at home (even a Raspberry Pi) uses a normal residential IP and is far more reliable.
- **Carousels and profiles.** A link to a photo/video carousel downloads its **first** item. A
  profile or playlist link downloads its first video. It never queues dozens of downloads.
- **Audio.** *Audio (MP3)* converts the video's sound track. Phones don't store audio in the photo
  gallery, so it opens the share sheet: pick **Save to Files** (iOS) or any app you like.
- **Privacy.** Links and videos go only between your phone and *your* server, and the server
  deletes them after use. There is no account, analytics, or tracking in this repo.
- **Be a good citizen.** Download things you have the right to keep, such as your own posts,
  or content you have permission for. Respect creators and each platform's terms.

### Security notes for the server

- The server refuses links that point at private or internal addresses (e.g. `127.0.0.1`,
  `192.168.x.x`, cloud metadata `169.254.169.254`) so it can't be used to probe your network.
  This checks the link you submit; it can't see where a site later redirects. For strong
  isolation, run it in Docker (as provided) or on a network with no access to sensitive hosts.
- It runs as a non-root user in the container. Files live in a temp folder and expire.
- It has **no rate limiting**. That's why an API key matters if it's reachable from outside.

## Development

```
app/       Expo (React Native + TypeScript) mobile app, Expo Router
server/    FastAPI + yt-dlp download server (Python)
```

**Server**

```bash
cd server
pip install -r requirements-dev.txt
python -m pytest -q          # needs ffmpeg for the end-to-end tests
```

The tests include real yt-dlp + ffmpeg runs against a local video: format selection, progress,
mp3 extraction, size limits, the HTTP flow, and the private-network blocking.

**App**

```bash
cd app
npm install
npm run typecheck
npm run lint
npm test
npm run web                  # UI preview in a browser
```

**API** (what the app talks to; all but `/health` need `X-API-Key` when a key is set):

| Method | Path | |
| --- | --- | --- |
| `GET` | `/health` | Server status, yt-dlp version, whether a key is required |
| `POST` | `/api/jobs` | `{"url": "...", "mode": "video" \| "audio"}` → job, `202` |
| `GET` | `/api/jobs/{id}` | Status, progress (0–1), title, thumbnail, error |
| `GET` | `/api/jobs/{id}/file` | The finished file (supports Range) |
| `DELETE` | `/api/jobs/{id}` | Delete the job and its file |

### Project status

Server and app logic are covered by automated tests, and the whole flow was exercised against a
real server from a browser build of the app. **Not yet verified:** downloads from live TikTok /
Instagram (they weren't reachable from the environment this was built in), the Docker image (it
was written but not built there; `docker-compose.yml` is syntax-checked), and the on-device parts:
saving to the gallery, the share sheet, and the iOS share extension. If something misbehaves on
your phone, please open an issue with the server's message.
