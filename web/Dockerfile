FROM node:24.11.1-bookworm-slim@sha256:48abc13a19400ca3985071e287bd405a1d99306770eb81d61202fb6b65cf0b57 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --engine-strict --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
RUN VITE_CAREERSYNC_MODE=production npm run build

FROM httpd:2.4.72-trixie@sha256:9cf7522cf82993ba13c53f0a81ff3b4fff5ae2a7e50daaa95421fbf13f8ec82f AS production
COPY production/httpd.conf /usr/local/apache2/conf/httpd.conf
COPY --from=build /app/dist /usr/local/apache2/htdocs
USER 65532:65532
EXPOSE 8443
CMD ["httpd", "-DFOREGROUND"]
