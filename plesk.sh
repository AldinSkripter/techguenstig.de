# Sourced by deploy.sh on Plesk only.
installed(){
  [[ $(dpkg-query -W -f='${Status}' "$1" 2>/dev/null || true) == 'install ok installed' ]]
}

restore_nginx(){
  if installed sw-nginx && nginx -t; then return; fi
  if [[ $repair != yes ]]; then
    fail "Plesk Nginx nije ispravan. Provjeri nginx -t i dpkg -l '*nginx*'. Za oporavak koristi --repair-plesk."
  fi
  # Only repair the known package collision, never purge virtual hosts.
  local diagnostics plan pkg
  diagnostics=$(nginx -t 2>&1 || true)
  echo "$diagnostics"
  if [[ $diagnostics != *brotli* ]] && ! installed nginx && installed sw-nginx; then
    fail "Nepoznata greška Plesk Nginxa. Konfiguracija je sačuvana."
  fi
  if ! apt-cache policy sw-nginx | grep -Eq 'Candidate: [0-9]'; then
    apt-get update || echo "APT indeksi nisu potpuno osvježeni." >&2
  fi
  if apt-cache policy sw-nginx | grep -Eq 'Candidate: [0-9]'; then
    plan=$(apt-get -s install --reinstall sw-nginx) || fail "APT ne može vratiti sw-nginx."
    while read -r pkg; do
      case "$pkg" in
        nginx|nginx-common|nginx-core|nginx-full|nginx-light|nginx-extras|libnginx-mod-*) ;;
        *) fail "Prekid: APT želi ukloniti $pkg." ;;
      esac
    done < <(awk '$1=="Remv" {print $2}' <<<"$plan")
    apt-get install -y --reinstall -o Dpkg::Options::=--force-confmiss sw-nginx
  elif ! installed sw-nginx; then
    plesk installer --select-release-current --install-component nginx
  else
    fail "Nema dostupnog Plesk paketa sw-nginx u APT-u. Potrebna je obnova Nginx komponente u Plesk Installeru."
  fi
  installed sw-nginx || fail "sw-nginx nije instaliran."
  systemctl daemon-reload
  nginx -t
}

configure_plesk(){
  local conf="/var/www/vhosts/system/$domain/conf" vhost save
  vhost="$conf/vhost_nginx.conf"
  save="/var/backups/techguenstig/plesk-$(basename "$release")"
  install -d -m 700 "$save"
  cp -a /etc/nginx "$save/"
  echo "Kopija Nginx konfiguracije: $save"
  if [[ -L $link && $(readlink "$link") == "$site" ]] && grep -qx '# managed: techguenstig-v1' "$site"; then
    unlink "$link"
  fi
  restore_nginx
  if ! /usr/local/psa/admin/sbin/nginxmng --status | grep -qi enabled; then
    /usr/local/psa/admin/sbin/nginxmng --enable
  fi
  systemctl start nginx
  plesk bin domain --info "$domain" >/dev/null && [[ -d $conf ]] ||
    fail "Dodaj $domain kao web hosting u Plesku i ponovi komandu."
  [[ ! -L $vhost ]] || fail "Provjeri simbolički link $vhost."
  if [[ -e $vhost ]]; then
    cp -a "$vhost" "$save/vhost_nginx.conf"
    if [[ -s $vhost ]] && ! grep -qx '# managed: techguenstig-plesk-v1' "$vhost"; then
      fail "Domena već ima dodatne Nginx direktive. Sačuvane su u $save."
    fi
  fi
  ensure_tls
  configure_nginx_proxy
}

ensure_tls(){
  if ! curl -sS --max-time 12 -o /dev/null "https://$domain/" ; then
    if ! plesk bin extension --list | grep -i letsencrypt >/dev/null; then
      plesk bin extension --install letsencrypt
    fi
    plesk bin extension --exec letsencrypt cli.php -d "$domain" -m "admin@$domain"
  fi
}

configure_nginx_proxy(){
  # Named location keeps POST bodies and avoids duplicating Plesk's location /.
  cat >"$work/plesk.conf" <<NGINX
# managed: techguenstig-plesk-v1
error_page 418 = @techguenstig;
if (\$uri !~ "^/\\.well-known/") { return 418; }
location @techguenstig {
    if (\$scheme = http) { return 301 https://$domain\$request_uri; }
    access_log off;
    client_max_body_size 64m;
    proxy_pass http://127.0.0.1:$port;
    proxy_set_header Host $domain;
    proxy_set_header X-Forwarded-Proto https;
    proxy_set_header X-Forwarded-For \$remote_addr;
}
NGINX
  install -m 644 "$work/plesk.conf" "$vhost"
  if ! plesk sbin httpdmng --reconfigure-domain "$domain" || ! nginx -t || ! systemctl reload nginx; then
    if [[ -e $save/vhost_nginx.conf ]]; then
      cp -a "$save/vhost_nginx.conf" "$vhost"
    else
      unlink "$vhost"
    fi
    plesk sbin httpdmng --reconfigure-domain "$domain" || true
    fail "Plesk nije prihvatio direktive. Vraćena je ranija konfiguracija domene."
  fi
  check_public || fail "Servis radi lokalno. Provjeri DNS, HTTPS i Plesk hosting za $domain."
}

check_public(){
  for i in {1..12}; do
    if curl --max-time 8 -fsS "https://$domain/admin" | grep 'action="/login"' >/dev/null &&
       curl --max-time 8 -fsS "https://$domain/" | grep 'href="/store.css"' >/dev/null; then
      return 0
    fi
    sleep 2
  done
  return 1
}

apply_apache(){
  # Limit the reload to Apache even when Plesk also manages nginx.
  if ! apache2ctl -t -D DUMP_INCLUDES 2>/dev/null | grep -F "$conf/vhost_ssl.conf" >/dev/null ||
     ! apache2ctl -t -D DUMP_INCLUDES 2>/dev/null | grep -F "$conf/vhost.conf" >/dev/null; then
    plesk sbin httpdmng --reconfigure-domain "$domain" -no-restart || return 1
  fi
  apache2ctl configtest && systemctl reload apache2
}

configure_apache(){
  local conf="/var/www/vhosts/system/$domain/conf" f save
  echo "Apache · $domain -> 127.0.0.1:$port"
  systemctl is-active --quiet apache2 || fail "Apache nije pokrenut."
  plesk bin domain --info "$domain" >/dev/null && [[ -d $conf ]] ||
    fail "Nedostaje Plesk web hosting za $domain."
  apache2ctl configtest
  ensure_tls
  save="/var/backups/techguenstig/apache-$(basename "$release")"
  install -d -m 700 "$save"
  for f in vhost.conf vhost_ssl.conf; do
    [[ ! -L $conf/$f ]] || fail "Provjeri simbolički link $conf/$f."
    if [[ -e $conf/$f ]]; then
      cp -a "$conf/$f" "$save/"
      if [[ -s $conf/$f ]] && ! grep -qx '# managed: techguenstig-apache-v1' "$conf/$f"; then
        fail "Postoje dodatne Apache direktive u $conf/$f. Nisu promijenjene."
      fi
    fi
  done
  echo "Kopija Apache direktiva: $save"
  a2enmod proxy proxy_http headers
  cat >"$work/vhost.conf" <<APACHE
# managed: techguenstig-apache-v1
RedirectMatch 301 "^/(?!\\.well-known/)(.*)$" "https://$domain/\$1"
APACHE
  cat >"$work/vhost_ssl.conf" <<APACHE
# managed: techguenstig-apache-v1
ProxyRequests Off
ProxyPreserveHost On
RequestHeader unset X-Forwarded-For
RequestHeader set X-Forwarded-Proto "https"
ProxyPass "/.well-known/" "!"
ProxyPass "/" "http://127.0.0.1:$port/" connectiontimeout=5 timeout=90
ProxyPassReverse "/" "http://127.0.0.1:$port/"
APACHE
  if install -m 644 "$work/vhost.conf" "$work/vhost_ssl.conf" "$conf/" &&
     apply_apache && check_public; then
    echo "HTTPS naslovnica i prijava odgovaraju."
    return 0
  fi
  echo "Provjera nije prošla. Vraćam prethodne direktive." >&2
  for f in vhost.conf vhost_ssl.conf; do
    if [[ -e $save/$f ]]; then
      cp -a "$save/$f" "$conf/$f"
    elif grep -qx '# managed: techguenstig-apache-v1' "$conf/$f"; then
      unlink "$conf/$f"
    fi
  done
  apply_apache || echo "Provjeri Apache konfiguraciju. Kopija: $save" >&2
  fail "Shop je lokalno pokrenut. Plesk nije potvrdio javni HTTPS za $domain."
}
