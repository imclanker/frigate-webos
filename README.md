# frigate-webos

A webOS TV app (LG Smart TV) for [Frigate](https://frigate.video) NVR: watch live
cameras, browse detection events and play back recordings, all from the TV
remote. No root required — install it through the
[Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel).

## Features

- **Login persistence** — sign in once with your Frigate username/password (the
  session token is refreshed automatically) or with a long-lived API key. The
  session is stored in `localStorage` on the TV and restored on every launch.
- **Live view** — MJPEG grid of all cameras (1×1 or 2×2 layout), tap a tile for
  full-screen. Streams are fetched with the auth token, so API-key logins work
  too; a latest-snapshot fallback keeps tiles alive if the MJPEG feed stalls.
- **Events (history)** — filter by camera and label, thumbnails from event
  snapshots, and playback of the event clip (`/api/events/<id>/clip.mp4`) with
  play/pause, seek bar and prev/next navigation.
- **Recordings** — per-camera day/hour browser backed by
  `/api/<camera>/recordings/summary`, played as HLS VOD
  (`/api/vod/...`) through a small MSE-based player that authenticates every
  request, with an in-hour seek bar.
- **Remote-first UI** — spatial focus navigation for the magic remote arrow
  keys, OK to activate, Back to go back.

## Supported Frigate versions

Built against the current Frigate HTTP API (`/api/...`): `/api/login` +
`/api/refresh` token auth (Frigate 0.14+), `/api/events`, `/api/vod` HLS,
`/api/<camera>/recordings/summary` and `/api/<camera>/mjpeg`. On webOS 5.0+
(Chromium 68+, ES2017) and newer.

## Running from source

Serve this directory over HTTP and open `index.html`, e.g.:

```sh
python3 -m http.server 8080
# then browse to http://<host>:8080/ on the TV (or package it, see below)
```

## Packaging

```sh
python3 packaging/make_icons.py          # regenerate assets/icon80.png, icon130.png
sh packaging/build-ipk.sh               # builds dist/com.github.imclanker.frigate_<ver>_all.ipk
python3 packaging/make_manifest.py dist/*.ipk > dist/com.github.imclanker.frigate.manifest.json
```

Attach the `.ipk` and the `.manifest.json` to a GitHub release; the
[webosbrew/apps-repo](https://github.com/webosbrew/apps-repo) entry points at
`releases/latest/download/com.github.imclanker.frigate.manifest.json`. A
[GitHub Actions workflow](.github/workflows/release.yml) does all of this
automatically on every published release.

## Install on the TV

1. Root the TV and install the Homebrew Channel (see
   [webosbrew docs](https://github.com/webosbrew/docs)).
2. The app appears in the Homebrew Channel app list (submitted to
   [webosbrew/apps-repo](https://github.com/webosbrew/apps-repo)); install and
   launch it, or install the `.ipk` from the latest release manually.
3. Open the app, enter your Frigate server URL and credentials (or an API key),
   and you are in.

## Privacy

The app only talks to the Frigate server you configure. Credentials stay in the
TV's local storage.
