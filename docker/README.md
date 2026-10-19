# ShortsCraft Docker Configurations

Direktori ini berisi konfigurasi orkestrasi container Docker untuk ShortsCraft.

## Struktur File
- `docker-compose.yml`: Orkestrasi utama stack lengkap (MinIO, Backend, Frontend, Remotion Renderer).
- `docker-compose.cloud.yml`: Override konfigurasi cloud mode (PostgreSQL database & billing).
- `docker-compose.e2e.local.yml`: Override port host lokal untuk pengujian E2E agar tidak konflik port.
- `docker-compose.backend-dev.yml`: Konfigurasi lightweight development khusus backend, frontend, dan renderer.
- `.dockerignore`: Filter file yang diabaikan saat build image Docker.

## Cara Menjalankan

### 1. Dari Root Directory (`ShortsCraft/`)
```bash
# Menjalankan seluruh stack (MinIO, Backend, Frontend, Renderer)
docker compose -f docker/docker-compose.yml up -d

# Melihat status container
docker compose -f docker/docker-compose.yml ps

# Menghentikan seluruh container
docker compose -f docker/docker-compose.yml down
```

### 2. Dari Direktori `docker/`
```bash
cd docker
docker compose up -d
docker compose down
```

### 3. Cloud Mode dengan PostgreSQL
```bash
docker compose -f docker/docker-compose.yml -f docker/docker-compose.cloud.yml up -d --build
```
