FROM python:3.13-slim

# ffmpeg merges separate video/audio streams and converts audio-only downloads to mp3.
RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY noads_server ./noads_server
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Run unprivileged. /data holds in-flight downloads and is wiped as jobs expire.
RUN useradd --system --uid 10001 --create-home noads \
    && mkdir /data && chown noads /data
USER noads
ENV NOADS_DOWNLOAD_DIR=/data \
    PATH="/home/noads/.local/bin:${PATH}" \
    PYTHONUNBUFFERED=1

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status == 200 else 1)"

ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["uvicorn", "noads_server.main:create_app", "--factory", "--host", "0.0.0.0", "--port", "8000"]
