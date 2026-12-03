FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production GAME_HOST=0.0.0.0
COPY package.json server.mjs ./
COPY public ./public
RUN apk add --no-cache su-exec
# Railway mounts volumes as root. Hand the budget volume to `node`, then drop root.
CMD ["sh", "-c", "if [ -n \"$GAME_AI_BUDGET_FILE\" ]; then d=$(dirname \"$GAME_AI_BUDGET_FILE\"); mkdir -p \"$d\" && chown node:node \"$d\"; fi; exec su-exec node node server.mjs"]
