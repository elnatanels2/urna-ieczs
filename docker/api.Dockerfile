FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build
ENV KEY_DIR=/app/data/keys
EXPOSE 3000
CMD ["node", "dist/main.js"]
