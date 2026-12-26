# techgünstig.de

Node 24.12+, npm ci, zatim npm start. Napravi lokalni .env sa ADMIN_EMAIL i ADMIN_PASSWORD od najmanje 16 znakova. Za lokalnu verziju otvori http://localhost:3000 i /admin. Origin mora biti identičan BASE_URL. npm test koristi Edge i bazu u memoriji.

## Konfiguracija

- Zadani demo koristi data/demo.sqlite i ilustracije iz Apple Store kataloga. Ne unositi lične podatke niti uplaćivati na primjer IBAN-a. Za prodaju koristi vlastite slike.
- SHOP_MODE=live koristi zasebnu praznu data/shop.sqlite bazu. BASE_URL mora biti HTTPS bez završne kose crte. HOST je podrazumijevano 127.0.0.1. Za lokalni reverzni proxy koji prepisuje X-Forwarded-For postavi TRUST_LOCAL_PROXY=1. Redovno pravi konzistentne SQLite kopije uključujući WAL i provjeri obnovu. Ne zapisuj privatne URL-ove u pristupne logove.
- Admin → Einstellungen za firmu, IBAN, kontakt, dostavu i pravne tekstove. Geräte za uređaje. Jedna inventarna oznaka po telefonu. Ručni računi imaju do šest slobodnih pozicija i ne rezervišu uređaje.
- MOLLIE_KEY=test_… za demo na javnoj HTTPS testnoj domeni, live_… za produkciju. Aktiviraj metode u Mollie profilu. Checkout prikazuje dostupne metode. POST /hook mora biti dostupan. Provjeri svaki način plaćanja, otkazivanje, povrat, autorizacije i iznose s Mollie prije objave. Za zaglavljene transakcije provjeri Mollie dashboard prije bilo kakve ponovne naplate. SEPA se potvrđuje ručno. Ne kombinovati dvije uplate.
- SMTP_URL i MAIL_FROM omogućavaju slanje linka po narudžbi u live režimu. Za ručno izdatu fakturu koristi dugme na računu. Link je povjerljiv i nema rok isteka.
- Prije objave provjeriti računovodstvo (posebno datum isporuke, §25a, storno dokumente, arhivu i e-račune), podatke o uređajima, uslove prodaje, privatnost, rokove čuvanja i sigurnost. Administrativno storniranje oslobađa rezervaciju bez izrade korektivnog dokumenta. Nema automatskog povrata novca ni isteka rezervacije.

## EU dostava

U Einstellungen unesi rokove za Njemačku i ostatak EU te jedinstvenu bruto cijenu EU dostave. Njemačka je besplatna. Demo koristi 9,90 € i 4–8 radnih dana za ostalih 26 članica. Ručni računi zahtijevaju posebnu stavku za dostavu. Shop koristi fiksnih 19 % za naplaćenu dostavu, bez automatskog obračuna po zemlji ili OSS-a. Prije prodaje provjeri porezni tretman robe i dostave, uključujući posebne teritorije.
## Prikaz plaćanja i favoriti

Demo bez ključa prikazuje primjere oznaka. U produkciji Mollie /v2/methods daje aktivne online metode. Početna prikazuje pregled profila, detalji uređaja koriste Njemačku, a korpa provjerava iznos s dostavom i odabranu zemlju. Dostupnost rata određuje Klarna. SEPA Instant kupac bira u svojoj banci, a vlasnik provjerava uplatu. Favoriti koriste ključ saved u localStorage preglednika.
