# Deploying on a VPS (Docker + Cloudflare Tunnel)

One container serves everything on port **4029**: the web client, the `/health` check and the game WebSocket. The client connects back to whatever host it was loaded from, so no URL needs configuring.

## 1. Run the container

```bash
git clone <your repo> dog-culture && cd dog-culture
docker compose up -d --build
curl localhost:4029/health        # {"ok":true,"protocol":1}
docker compose logs -f dog-culture
```

The compose file publishes `127.0.0.1:4029:4029`, so only the VPS itself (and cloudflared) can reach it. To test directly from outside before the tunnel is set up, temporarily change it to `"4029:4029"`.

Without compose:

```bash
docker build -t dog-culture .
docker run -d --name dog-culture --restart unless-stopped -p 127.0.0.1:4029:4029 dog-culture
```

## 2. Cloudflare Tunnel

Point the public hostname at the container. WebSockets work through tunnels with no extra setting.

Dashboard (Zero Trust → Networks → Tunnels → your tunnel → Public Hostname):
- Hostname: `dog.yourdomain.com`
- Service: `HTTP` → `localhost:4029`

Or `config.yml`:

```yaml
ingress:
  - hostname: dog.yourdomain.com
    service: http://localhost:4029
  - service: http_status:404
```

If cloudflared itself runs as a container, put it on the same Docker network and use `http://dog-culture:4029` as the service.

## 3. Operating notes

- **Update:** `git pull && docker compose up -d --build`. Connected players are disconnected during the restart (state is in memory until the database work lands).
- **Health:** the image has a built-in healthcheck on `/health`. `docker ps` shows `healthy`.
- **Scaling:** one container is one process. Region rooms live in memory, so don't run multiple replicas behind the tunnel until Redis presence and sticky routing exist (BE-10).
- **Security:** the server is the only authority on movement and state. Chat is not implemented. Guest names are sanitized. Put Cloudflare WAF or rate limiting on the hostname if the URL becomes public.
