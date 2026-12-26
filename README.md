# techgünstig.de

Node 24.12+, npm ci, zatim npm start. Napravi lokalni .env sa ADMIN_PASSWORD od najmanje 16 znakova. Za lokalnu verziju otvori http://localhost:3000 i /admin. Origin mora biti identičan BASE_URL. npm test koristi Edge i bazu u memoriji.

## Konfiguracija

- Zadani demo koristi data/demo.sqlite i ilustracije iz Apple Store kataloga. Ne unositi lične podatke niti uplaćivati na primjer IBAN-a. Za prodaju koristi vlastite slike.
- SHOP_MODE=live koristi zasebnu praznu data/shop.sqlite bazu. BASE_URL mora biti HTTPS bez završne kose crte. HOST je podrazumijevano 127.0.0.1. Za lokalni reverzni proxy koji prepisuje X-Forwarded-For postavi TRUST_LOCAL_PROXY=1. Redovno pravi konzistentne SQLite kopije uključujući WAL i provjeri obnovu. Ne zapisuj privatne URL-ove u pristupne logove.
- Admin → Einstellungen za firmu, IBAN, kontakt, dostavu i pravne tekstove. Geräte za uređaje. Jedna inventarna oznaka po telefonu. Ručni računi imaju do šest slobodnih pozicija i ne rezervišu uređaje.
- MOLLIE_KEY=test_… za demo na javnoj HTTPS testnoj domeni, live_… za produkciju. Aktiviraj metode u Mollie profilu. Checkout prikazuje dostupne metode. POST /hook mora biti dostupan. Provjeri svaki način plaćanja, otkazivanje, povrat, autorizacije i iznose s Mollie prije objave. Za zaglavljene transakcije provjeri Mollie dashboard prije bilo kakve ponovne naplate. SEPA se potvrđuje ručno. Ne kombinovati dvije uplate.
- SMTP_URL i MAIL_FROM omogućavaju slanje linka po narudžbi u live režimu. Za ručno izdatu fakturu koristi dugme na računu. Link je povjerljiv i nema rok isteka.
- Prije objave provjeriti računovodstvo (posebno datum isporuke, §25a, storno dokumente, arhivu i e-račune), podatke o uređajima, uslove prodaje, privatnost, rokove čuvanja i sigurnost. Administrativno storniranje oslobađa rezervaciju bez izrade korektivnog dokumenta. Nema automatskog povrata novca ni isteka rezervacije.

