# Instalacija na VPS

Za namjenski Ubuntu 24.04 ili Debian 12/13 sa systemd-om, x86_64 ili ARM64. Potrebni su Git i root ili sudo. Pokreni u SSH terminalu iz svog korisničkog direktorija. Ako si root bez sudo, izostavi sudo.

Prvo usmjeri A zapis za techguenstig.de na javnu IPv4 adresu VPS-a. Ako postoji AAAA zapis, mora voditi na isti VPS s ispravnim IPv6. Omogući dolazni TCP 80 i 443 u firewallu i zadrži SSH pristup. Lokalni port 3178 mora biti slobodan. Instalacija koristi samo techguenstig.de, bez www. Za server s Pleskom, drugim proxyjem ili već konfigurisanom domenom prvo uskladi postojeću konfiguraciju.

## Plesk · oporavak nakon pokušaja instalacije sistemskog Nginxa

Ako je prethodni pokušaj prekinut zbog greške Brotli, u root SSH terminalu upotrijebi postojeći klon. Prije zahvata napravi snapshot VPS-a jer je Pleskov Nginx zajednički za sve domene.

    cd /root/techguenstig-shop && git pull --ff-only origin main && bash deploy.sh --repair-plesk

Skripta prepoznaje Plesk, pokreće shop na lokalnom portu, pri prvom prelasku mijenja administratorsku lozinku i odjavljuje osoblje. U ovom režimu ne instalira sistemski nginx ili certbot. Uklanja samo vlastiti ranije kreirani simbolički link, kopira konfiguraciju u /var/backups/techguenstig i pokušava obnoviti sw-nginx preko APT-a ili Plesk Installera. Ako je potrebna obnova zajedničkog proxyja, može se kratko prekinuti rad drugih domena. Skripta ne briše tuđe konfiguracije. Za naredne nadogradnje izostavi --repair-plesk.

Domena mora imati web hosting u Plesku i ispravan javni DNS. Koristi se postojeći HTTPS ili Pleskova ekstenzija Let's Encrypt. Skripta postavlja vhost_nginx.conf samo za techguenstig.de. Tuđe dodatne direktive zahtijevaju ručno usklađivanje. Uspjeh se prijavljuje nakon provjere javne naslovnice i prijave. Ako popravka ne uspije, lokalni servis ostaje pokrenut. Dijagnostika bez ispisa lozinke:

    nginx -t
    dpkg -l '*nginx*'
    systemctl is-active techguenstig
    curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:3178/admin

## Prva instalacija

    git clone --branch main --single-branch https://github.com/AldinSkripter/techguenstig.de.git techguenstig-shop && sudo bash techguenstig-shop/deploy.sh

Certbot pri prvom izdavanju može tražiti potvrdu uslova Let's Encrypt. Kontakt za certifikat je admin@techguenstig.de. Skripta instalira Node 24, produkcijske zavisnosti, Nginx i Certbot, zasebnog sistemskog korisnika i systemd servis. Nginx prosljeđuje zahtjeve na 127.0.0.1:3178. Certbot timer obnavlja certifikat. Ako DNS još nije spreman, ispravi DNS pa iz istog direktorija pokreni komandu za nadogradnju.

## Prijava i postavke

Otvori https://techguenstig.de/admin i pristupne podatke pročitaj u privatnom SSH terminalu.

    sudo grep '^ADMIN_' /etc/techguenstig/shop.env

Prva instalacija generiše novu lozinku i TRADE_BANK_KEY. Sačuvaj ih u upravitelju lozinki. Datoteku možeš urediti sa sudoedit /etc/techguenstig/shop.env pa pokrenuti sudo systemctl restart techguenstig. Ne mijenjaj TRADE_BANK_KEY ili data/settings.key bez migracije šifrovanih podataka.

Pokreće se javna live verzija s praznom bazom. Lokalni demo podaci ostaju na računaru. Prije prodaje popuni podatke firme, pravne tekstove, IBAN i dostavu, dodaj artikle, cijene otkupa, postavi SMTP, Google, Mollie i dostavne servise. Provjeri e-mail registraciju, račune i povratne pozive. Automatske isplate ostaju isključene.

## Nadogradnja iz istog direktorija

    git -C techguenstig-shop pull --ff-only origin main && sudo bash techguenstig-shop/deploy.sh

Objavljuje se commit HEAD. Prije prekida rada priprema se nova verzija. Tokom kopiranja baze i slika servis se kratko zaustavlja. Baza, slike i settings.key su u /var/lib/techguenstig. Konfiguracija je u /etc/techguenstig/shop.env. Kopije pri nadogradnji nalaze se u /var/backups/techguenstig. Sadrže tajne i lične podatke. Čuvaj ih šifrovano i izvan VPS-a. Zakaži redovne kopije zasebno. Stare verzije i kopije skripta ne briše, pa prati slobodni prostor.

Ako provjera nove verzije zakaže, skripta pokušava vratiti prethodni kod. Bazu ne vraća automatski. Za ručnu obnovu zaustavi servis, sačuvaj trenutno stanje, provjeri sadržaj arhive, obnovi cijeli direktorij podataka i pripadajući shop.env iz iste kopije bez miješanja SQLite WAL datoteka, zatim pokreni odgovarajuću verziju koda.

    sudo systemctl status techguenstig nginx certbot.timer
    sudo journalctl -u techguenstig -n 60 --no-pager
    sudo nginx -t
    sudo certbot renew --dry-run
## Plesk s Apacheom na portu 443

Ako domena prikazuje Pleskovu zadanu stranicu preko Apachea, u postojećem root SSH terminalu pokreni

    cd /root/techguenstig-shop && git pull --ff-only origin main && bash deploy.sh --plesk-apache

Ova opcija preskače Nginx i koristi Pleskove datoteke vhost.conf i vhost_ssl.conf za techguenstig.de. Omogućava Apache module proxy, proxy_http i headers, zatim ponovno učitava Apache. Postojeće tuđe direktive neće prepisati. Ako provjera naslovnice i /admin ne uspije, pokušava vratiti prethodne direktive. Skripta ne briše index.html i ne objavljuje Node port. Pri prvom prelasku na Plesk mijenja administratorsku lozinku. Provjeri postavke Pleskovih pristupnih logova zbog privatnih linkova za račune.
