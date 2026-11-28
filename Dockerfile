FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node src ./src
COPY --chown=node:node db ./db
COPY --chown=node:node public ./public
COPY --chown=node:node scripts ./scripts
COPY --chown=node:node test ./test
USER node
ENV HOST=0.0.0.0 PORT=4173 NODE_ENV=production
EXPOSE 4173
CMD ["node", "src/server.js"]
