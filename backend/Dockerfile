# SmartNotes backend: API + background worker + live sockets, in one container.
FROM node:24-slim

# FFmpeg converts audio/video; yt-dlp fetches YouTube captions/audio
# (the standalone Linux build, so no Python is needed; it uses this image's Node
# as its JavaScript runtime, see services/youtube.service.js)
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux -o /usr/local/bin/yt-dlp \
  && chmod a+rx /usr/local/bin/yt-dlp \
  && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src

ENV NODE_ENV=production
EXPOSE 5000
# Settings come from the hosting platform's environment variables, not a .env file
CMD ["node", "src/server.js"]
