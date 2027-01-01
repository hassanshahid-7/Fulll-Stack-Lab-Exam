# Restores a backup into a separate database and replays one show from it.
param([string]$Show = "premiere")
docker compose exec -T postgres pg_dump -U parallax -Fc parallax -f /tmp/parallax.dump
docker compose exec -T postgres dropdb -U parallax --if-exists restored
docker compose exec -T postgres createdb -U parallax restored
docker compose exec -T postgres pg_restore -U parallax -d restored /tmp/parallax.dump
docker compose run --rm -e "SHOW=$Show" migrate sh -c 'DATABASE_URL="${DATABASE_URL%/parallax}/restored" node dist/apps/api/src/replay.js "$SHOW"'
