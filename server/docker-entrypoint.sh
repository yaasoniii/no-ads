#!/bin/sh
set -e

if [ "${NOADS_AUTO_UPDATE:-0}" = "1" ]; then
  echo "[no-ads] updating yt-dlp..."
  pip install --user --quiet --disable-pip-version-check -U yt-dlp \
    || echo "[no-ads] yt-dlp update failed; continuing with the installed version"
fi

exec "$@"
