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
  if ! curl -sS --max-time 12 -o /dev/null "https://$domain/" ; then
    if ! plesk bin extension --list | grep -i letsencrypt >/dev/null; then
      plesk bin extension --install letsencrypt
    fi
    plesk bin extension --exec letsencrypt cli.php -d "$domain" -m "admin@$domain"
  fi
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
  for i in {1..15}; do
    if curl --max-time 8 -fsS "https://$domain/admin" | grep 'action="/login"' >/dev/null &&
       curl --max-time 8 -fsS "https://$domain/" | grep 'techgünstig' >/dev/null; then
      return 0
    fi
    sleep 2
  done
  fail "Servis radi lokalno. Provjeri DNS, HTTPS i Plesk hosting za $domain."
}
