# FitCraft backend. Build from the fitcraft-app folder:
#   docker build -f backend/Dockerfile -t fitcraft-backend .
FROM node:24-slim AS build
RUN corepack enable
WORKDIR /app
COPY . .
# Install and build only the backend and the shared packages it uses (not the mobile app).
RUN pnpm install --frozen-lockfile --filter "@fitcraft/backend..."
RUN pnpm turbo run build --filter "@fitcraft/backend..."
RUN pnpm deploy --filter @fitcraft/backend --prod --legacy /out

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out .
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "dist/main.js"]
