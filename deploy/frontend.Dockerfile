FROM node:26-alpine AS build
WORKDIR /src
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY frontend/ ./
RUN npm run build

FROM nginxinc/nginx-unprivileged:stable-alpine
COPY --chmod=644 deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 8080
# Passa pelo nginx, pela API e pelo banco, como quem usa o sistema.
HEALTHCHECK --interval=15s --timeout=8s --start-period=20s CMD \
  ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/health"]
