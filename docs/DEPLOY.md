# Deploying behind Traefik

For a host that already runs Docker and Traefik v3 with the Docker provider. The
image is built on the host from the sources, so no registry is involved.

## Install

1. Point a DNS record at the host, e.g. `scores.example.com`.

2. On your own machine, copy the sources over:

   ```bash
   git archive --format=tar main | ssh <host> 'cat > topten.tar'
   ```

3. On the host, as root:

   ```bash
   mkdir -p /root/topten && tar -xf /home/<user>/topten.tar -C /root/topten
   install -d -o 1000 -g 1000 -m 700 /srv/topten-backups
   cd /root/topten
   umask 077
   cat > .env <<EOF
   TOPTEN_SECRET=$(openssl rand -hex 32)
   TOPTEN_HOST=scores.example.com
   TOPTEN_ORIGINS=https://game.example.com
   TOPTEN_BACKUP_DIR=/srv/topten-backups
   EOF
   docker compose up -d --build
   docker compose ps
   ```

   `ps` should say `healthy` within half a minute. Traefik only routes to the
   container from then on.

`.env` may also set `TRAEFIK_NETWORK` (default `traefik_traefik`) and
`TRAEFIK_CERTRESOLVER` (default `default`).

## Check

```bash
curl -s https://scores.example.com/health            # {"ok":true}
curl -s https://scores.example.com/v1/boards/test    # an empty board
```

From a checkout, run the contract tests against it. They wait whenever the rate
limit answers 429, so they take a minute or so:

```bash
TOPTEN_URL=https://scores.example.com TOPTEN_TEST_ORIGIN=https://game.example.com pnpm run test
```

## Update

Repeat step 2, then on the host:

```bash
tar -xf /home/<user>/topten.tar -C /root/topten
cd /root/topten && docker compose up -d --build
```

`.env`, the scores and the backups are not in the archive and stay as they are.
The database is brought up to date at start.

## Rate limits

Traefik allows each address 30 posts a minute (20 at once) and 120 reads a minute
(40 at once); a run costs two posts. An IPv6 /64 counts as one address.

Check that Traefik sees real client addresses. If its own log shows Docker's
gateway (such as `172.18.0.1`) for everyone, all players share one limit. That
happens for IPv6 clients when Traefik's Docker network has no IPv6.

This router writes no access log, so addresses aren't kept.

## Backups

The service writes `topten-<date>.sqlite` into the backup folder once a day, and
keeps 14. The folder belongs to user 1000, which is the first login user on
Debian, so that user can fetch the files without root:

```bash
rsync -a <host>:/srv/topten-backups/ ~/Backups/topten/
```

A backup on the same host is only half a backup, so run that regularly.

To restore one, on the host:

```bash
cd /root/topten
docker compose stop topten
docker compose run --rm --no-deps topten node src/admin.ts restore /backups/topten-<date>.sqlite
docker compose up -d
```

## Admin

```bash
cd /root/topten
docker compose exec topten node src/admin.ts list starwake
docker compose exec topten node src/admin.ts delete-run <run id>
docker compose exec topten node src/admin.ts delete-player <player id>
```

A deleted player remains in older backups until those are dropped after 14 days.
