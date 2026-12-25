# Compila un binario estático: la imagen final no necesita sistema operativo.
FROM rust:1-alpine AS build
RUN apk add --no-cache musl-dev
WORKDIR /build

# Primero solo las dependencias, para que Docker las reutilice si no cambian.
COPY Cargo.toml Cargo.lock ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && cargo build --release --locked

COPY src ./src
RUN touch src/main.rs && cargo build --release --locked

# Corre como root porque Fly.io y Railway montan los volúmenes a nombre de root.
# La imagen no contiene nada más: ni shell ni otros programas.
FROM scratch
COPY --from=build /build/target/release/vispas-server /vispas-server
ENV HOST=0.0.0.0 \
    PORT=3001 \
    DB_PATH=/data/vispas.db \
    ALLOWED_ORIGINS=tauri://localhost,http://tauri.localhost
EXPOSE 3001
ENTRYPOINT ["/vispas-server"]
