FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && chown -R node /app
ENV NODE_ENV=production
USER node
EXPOSE 8787
CMD ["npm", "start"]
