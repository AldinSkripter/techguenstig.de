#!/usr/bin/env bash
# Run from a trusted checkout. See VPS.md.
set -Eeuo pipefail
export PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
fail(){ echo "Greška: $*" >&2; exit 1; }
[[ $EUID == 0 ]] || fail "Pokreni preko sudo bash deploy.sh"
[[ -d /run/systemd/system && -f /etc/debian_version ]] || fail "Potreban Debian/Ubuntu sa systemd."
cd "$(dirname "$0")"
repo=$PWD
panel=no
repair=no
apache=no
if command -v plesk >/dev/null || [[ -d /usr/local/psa ]]; then
  command -v plesk >/dev/null || fail "Nedostaje Plesk CLI."
  panel=yes
  source "$repo/plesk.sh"
  echo "Otkriven Plesk · domenom i SSL-om upravlja panel."
fi
if [[ $# != 0 ]]; then
  [[ $# == 1 && $panel == yes ]] || fail "Potrebna je Plesk instalacija."
  case "$1" in
    --plesk-apache) apache=yes; echo "Odabran Apache · bez instalacije ili pokretanja Nginxa" ;;
    --repair-plesk) repair=yes ;;
    *) fail "Nepoznata opcija: $1" ;;
  esac
fi
export LC_ALL=C DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l
domain=techguenstig.de
port=3178
root=/opt/techguenstig
data=/var/lib/techguenstig
cfg=/etc/techguenstig
site=/etc/nginx/sites-available/techguenstig.de
link=/etc/nginx/sites-enabled/techguenstig.de
unit=/etc/systemd/system/techguenstig.service
exec 9>/run/techguenstig-deploy.lock
flock -n 9 || fail "Druga instalacija je u toku."
gitrepo(){ git -c safe.directory="$repo" "$@"; }
revision=$(gitrepo rev-parse --short=12 HEAD)
case "$(uname -m)" in
  x86_64) arch=x64 ;;
  aarch64) arch=arm64 ;;
  *) fail "Podržani su x86_64 i arm64." ;;
esac
for f in "$site" "$unit"; do
  if [[ -e $f ]]; then grep -qx '# managed: techguenstig-v1' "$f" || fail "Postoji tuđa konfiguracija $f"; fi
done
if [[ -L $link || -e $link ]]; then [[ $(readlink "$link") == "$site" ]] || fail "Zauzet $link"; fi
if ! command -v ss >/dev/null; then apt-get update; apt-get install -y iproute2; fi
if [[ ! -e $unit ]]; then
  ! ss -Hltn "sport = :$port" | grep -q . || fail "Port $port je zauzet."
  if [[ $panel == no ]] && ! systemctl is-active --quiet nginx && ss -Hltn '( sport = :80 or sport = :443 )' | grep -q .; then
    fail "Postoji drugi web server. Ne mijenjam konfiguraciju."
  fi
fi
if [[ $panel == yes ]]; then
  for tool in curl openssl xz; do
    command -v "$tool" >/dev/null || { apt-get update; apt-get install -y --no-install-recommends curl ca-certificates openssl xz-utils; break; }
  done
else
apt-get update
apt-get install -y --no-install-recommends ca-certificates curl nginx certbot openssl xz-utils iproute2
if grep -El '^[[:space:]]*server_name[[:space:]].*techguenstig\.de([ ;]|$)' /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf 2>/dev/null | grep -vxF "$link"; then
  fail "Domena već ima Nginx konfiguraciju."
fi
systemctl enable --now nginx
fi
if ! id techguenstig >/dev/null 2>&1; then
  useradd --system --user-group --home-dir "$data" --shell /usr/sbin/nologin techguenstig
fi
[[ $(getent passwd techguenstig | cut -d: -f6) == "$data" ]] || fail "Zauzeto korisničko ime."
install -d -m 755 "$root" "$root/releases" "$root/runtimes"
install -d -m 700 "$cfg" /var/backups/techguenstig
install -d -m 700 -o techguenstig -g techguenstig "$data"
if [[ ! -f $cfg/shop.env ]]; then
  [[ ! -e $data/shop.sqlite && ! -e $data/settings.key ]] || fail "Vrati postojeći shop.env iz kopije."
  (umask 077
   cat >"$cfg/initial" <<ENV
SHOP_MODE=live
NODE_ENV=production
BASE_URL=https://$domain
HOST=127.0.0.1
PORT=$port
TRUST_LOCAL_PROXY=1
ADMIN_EMAIL=admin@$domain
ADMIN_PASSWORD=$(openssl rand -hex 24)
TRADE_BANK_KEY=$(openssl rand -hex 32)
TRADE_AUTO_PAY=no
ENV
   mv "$cfg/initial" "$cfg/shop.env")
fi
[[ ! -e $data/shop.sqlite || -s $data/settings.key ]] || fail "Nedostaje settings.key. Vrati ga iz kopije."
work=$(mktemp -d)
release="$root/releases/$(date -u +%Y%m%dT%H%M%SZ)-$revision"
old=$(readlink "$root/current" || true)
switched=no
cleanup(){
  local status=$?
  if [[ $status != 0 && $switched == yes ]]; then
    systemctl stop techguenstig || true
    if [[ -d $old && $old != "$release" ]]; then
      ln -sfnT "$old" "$root/current"
      systemctl start techguenstig || true
      echo "Vraćena prethodna verzija koda." >&2
    fi
  fi
  rm -rf -- "$work"
}
trap cleanup EXIT
echo "Node.js 24 · $revision"
dist=https://nodejs.org/dist/latest-v24.x
download(){ curl --proto '=https' --retry 3 -fsSL "$1" -o "$2"; }
download "$dist/SHASUMS256.txt" "$work/sums"
grep -E "  node-v24\.[0-9]+\.[0-9]+-linux-$arch\.tar\.xz$" "$work/sums" >"$work/check"
archive=$(awk '{print $2}' "$work/check")
runtime="$root/runtimes/$(basename "$archive" .tar.xz)"
if [[ ! -x $runtime/bin/node ]]; then
  download "$dist/$archive" "$work/$archive"
  (cd "$work"; sha256sum -c check)
  mkdir "$work/runtime"
  tar -xJf "$work/$archive" --strip-components=1 --no-same-owner -C "$work/runtime"
  mv "$work/runtime" "$runtime"
fi
mkdir "$release"
gitrepo archive HEAD | tar -xf - -C "$release"
ln -s "$runtime" "$release/runtime"
chown techguenstig:techguenstig "$release"
(cd "$release"
  runuser -u techguenstig -- env PATH="$runtime/bin:$PATH" HOME="$release" npm ci --omit=dev --no-audit --no-fund
  runuser -u techguenstig -- "$runtime/bin/node" -e 'require("sharp");require("node:sqlite");require("express")'
)
chown -R root:root "$release"
ln -s "$data" "$release/data"
cat >"$unit" <<UNIT
# managed: techguenstig-v1
[Unit]
Description=Techguenstig shop
After=network.target
[Service]
User=techguenstig
Group=techguenstig
EnvironmentFile=$cfg/shop.env
WorkingDirectory=$root/current
ExecStart=$root/current/runtime/bin/node server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
PrivateTmp=yes
ProtectHome=yes
ProtectSystem=strict
ReadWritePaths=$data
UMask=0077
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable techguenstig
if [[ $panel == no ]]; then
webroot=/var/www/techguenstig-acme
mkdir -p "$webroot"
write_http(){
  cat <<NGINX
# managed: techguenstig-v1
server {
  listen 80;
  listen [::]:80;
  server_name $domain;
  access_log off;
  location ^~ /.well-known/acme-challenge/ { root $webroot; }
  location / { return 301 https://$domain\$request_uri; }
}
NGINX
}
if [[ ! -e $link ]]; then
  write_http >"$site"
  ln -s "$site" "$link"
  nginx -t
  systemctl reload nginx
fi
install -d /etc/letsencrypt/renewal-hooks/deploy
printf '#!/bin/sh\nnginx -t && systemctl reload nginx\n' >/etc/letsencrypt/renewal-hooks/deploy/techguenstig
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/techguenstig
certbot certonly --webroot -w "$webroot" -m "admin@$domain" --keep-until-expiring -d "$domain"
systemctl enable --now certbot.timer
write_http >"$work/site"
cat >>"$work/site" <<NGINX
server {
  listen 443 ssl;
  listen [::]:443 ssl;
  server_name $domain;
  ssl_certificate /etc/letsencrypt/live/$domain/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/$domain/privkey.pem;
  ssl_protocols TLSv1.2 TLSv1.3;
  access_log off;
  error_log /dev/null;
  client_max_body_size 64m;
  location / {
    proxy_pass http://127.0.0.1:$port;
    proxy_set_header Host $domain;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For \$remote_addr;
  }
}
NGINX
cp "$site" "$work/previous"
cp "$work/site" "$site"
if ! nginx -t; then cp "$work/previous" "$site"; exit 1; fi
fi
if [[ -f $data/shop.sqlite ]]; then
  switched=yes
  systemctl stop techguenstig
  backup=/var/backups/techguenstig/$(basename "$release").tar.gz
  (umask 077; tar -C / -czf "$backup" etc/techguenstig/shop.env var/lib/techguenstig)
  echo "Kopija: $backup"
fi
if [[ $panel == yes && ! -e $cfg/plesk-v1 ]]; then
  # Invalidate staff sessions before exposing the new deployment.
  if [[ -f $data/shop.sqlite ]]; then
    runuser -u techguenstig -- "$runtime/bin/node" -e 'const db=new (require("node:sqlite").DatabaseSync)(process.argv[1]); db.exec("DELETE FROM sessions"); db.close()' "$data/shop.sqlite"
  fi
  (umask 077
    grep -v '^ADMIN_PASSWORD=' "$cfg/shop.env" >"$cfg/rotated"
    printf 'ADMIN_PASSWORD=%s\n' "$(openssl rand -hex 24)" >>"$cfg/rotated"
    mv "$cfg/rotated" "$cfg/shop.env"
    touch "$cfg/plesk-v1")
  echo "Nova administratorska lozinka sačuvana je u $cfg/shop.env."
fi
switched=yes
ln -sfnT "$release" "$root/current"
systemctl restart techguenstig
for i in {1..30}; do
  if curl -fs --max-time 3 "http://127.0.0.1:$port/admin" >/dev/null; then break; fi
  sleep 1
done
curl -fsS --max-time 10 "http://127.0.0.1:$port/admin" >/dev/null
if [[ $panel == yes ]]; then
  switched=no
  echo "Shop radi na 127.0.0.1:$port. Provjeravam Plesk."
  if [[ $apache == yes ]] || ss -Hltnp 'sport = :443' | grep -F '"apache2"' >/dev/null; then
    configure_apache
  else
    configure_plesk
  fi
else
systemctl reload nginx
sleep 1
curl --retry 4 --retry-connrefused --resolve "$domain:443:127.0.0.1" -fsS --max-time 15 "https://$domain/admin" | grep 'action="/login"' >/dev/null
fi
switched=no
echo "OK $revision · https://$domain/admin"
echo "Pristup: sudo grep '^ADMIN_' $cfg/shop.env"
