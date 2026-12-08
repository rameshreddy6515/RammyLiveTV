FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY src ./src
ENV NODE_ENV=production \
    LIVE_TV_TVEXPLORER_URL=https://raw.githubusercontent.com/rameshreddy6515/RammyLiveTV/main/data/channels.alive.json
USER node
EXPOSE 7000
CMD ["node", "src/index.js"]
