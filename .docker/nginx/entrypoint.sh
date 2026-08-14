#!/bin/sh
set -eu

# The active preset owns its server config: install-preset materializes
# .presets/<name>/.stack/nginx.conf into apps/.stack/nginx.conf, which is
# mounted here read-only. A checkout with no preset installed has no such file
# and gets the placeholder page instead.
preset="${APP_PRESET:-none}"
stack_conf=/workspace/apps/.stack/nginx.conf

write_placeholder_config() {
  cat > /etc/nginx/conf.d/default.conf <<'NGINX'
server {
    listen 80;
    server_name _;
    root /workspace/apps;
    index index.html;

    location = /health {
        add_header Content-Type text/plain;
        return 204;
    }

    location / {
        try_files $uri $uri/ =404;
    }
}
NGINX
}

if [ -f "$stack_conf" ]; then
  cp "$stack_conf" /etc/nginx/conf.d/default.conf
elif [ "$preset" = none ] || [ -z "$preset" ]; then
  write_placeholder_config
else
  echo "gateway: APP_PRESET='${preset}' but apps/.stack/nginx.conf is missing." >&2
  echo "gateway: re-run 'devctl make skeleton.preset use=${preset}'." >&2
  exit 1
fi

exec "$@"
