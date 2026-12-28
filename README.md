# techgünstig.de

U /admin?tab=stock unesi marku, model i memoriju, odaberi boju i ostavi Automatisch. Server generiše dvije SVG ilustracije iz kataloga devices.json. Boje i geometrija su približne, a oštećenja se opisuju zasebno. Za stvarne fotografije ili modele izvan kataloga odaberi Eigene Fotos oder URL. Postojeće fotografije ne mijenjaju se automatski.

Logotipi plaćanja u public/payments se poslužuju lokalno. Izvori su [PayPal](https://www.paypalobjects.com/webstatic/mktg/Logo/pp-logo-200px.png), [Klarna](https://x.klarnacdn.net/payment-method/assets/badges/generic/klarna.svg), [Visa](https://checkoutshopper-live.adyen.com/checkoutshopper/images/logos/visa.svg) i [Mastercard](https://checkoutshopper-live.adyen.com/checkoutshopper/images/logos/mc.svg). U administraciji isključivanje metode uklanja i logo. Uključene online metode bez potvrde pružatelja prikazuju se odvojeno kao nedostupne.

[Instalacija i nadogradnja VPS-a jednom SSH komandom](VPS.md)

Node 24.12+, npm ci, zatim npm start. Napravi lokalni .env sa ADMIN_EMAIL i ADMIN_PASSWORD od najmanje 16 znakova. Za lokalnu verziju otvori http://localhost:3000 i /admin. Origin mora biti identičan BASE_URL. npm test koristi Edge i bazu u memoriji.

## Konfiguracija

- Zadani demo koristi data/demo.sqlite i ilustracije iz Apple Store kataloga. Ne unositi lične podatke niti uplaćivati na primjer IBAN-a. Za prodaju koristi vlastite slike.
- SHOP_MODE=live koristi zasebnu praznu data/shop.sqlite bazu. BASE_URL mora biti HTTPS bez završne kose crte. HOST je podrazumijevano 127.0.0.1. Za lokalni reverzni proxy koji prepisuje X-Forwarded-For postavi TRUST_LOCAL_PROXY=1. Redovno pravi konzistentne SQLite kopije uključujući WAL i provjeri obnovu. Ne zapisuj privatne URL-ove u pristupne logove.
- Admin → Einstellungen za firmu, IBAN, kontakt, dostavu i pravne tekstove. Geräte za uređaje. Jedna inventarna oznaka po telefonu. Ručni računi imaju do šest slobodnih pozicija i ne rezervišu uređaje.
- STRIPE_SECRET_KEY=sk_test_… za demo na javnoj HTTPS testnoj domeni, sk_live_… za produkciju. Aktiviraj metode u Stripe profilu. Checkout prikazuje dostupne metode. POST /hook/stripe mora biti dostupan. Za automatsko postavljanje na HTTPS domeni unesi Secret Key i označi „Webhook bei Stripe automatisch erstellen“. Za ručni postupak dodaj Stripe webhook endpoint s događajima navedenim u /admin/system → Stripe i unesi STRIPE_WEBHOOK_SECRET (whsec_…) te tajni API ključ u tom panelu ili u konfiguraciji okruženja. Za Stripe Checkout ne treba javni ključ. SEPA QR je ručna bankovna uplata. Provjeri svaki način plaćanja, otkazivanje, povrat, autorizacije i iznose s Stripe prije objave. Za zaglavljene transakcije provjeri Stripe dashboard prije bilo kakve ponovne naplate. SEPA se potvrđuje ručno. Ne kombinovati dvije uplate.
- SMTP_URL i MAIL_FROM omogućavaju slanje linka po narudžbi u live režimu. Za ručno izdatu fakturu koristi dugme na računu. Link je povjerljiv i nema rok isteka.
- Prije objave provjeriti računovodstvo (posebno datum isporuke, §25a, storno dokumente, arhivu i e-račune), podatke o uređajima, uslove prodaje, privatnost, rokove čuvanja i sigurnost. Administrativno storniranje oslobađa rezervaciju bez izrade korektivnog dokumenta. Nema automatskog povrata novca ni isteka rezervacije.

## EU dostava

U Einstellungen unesi rokove za Njemačku i ostatak EU te jedinstvenu bruto cijenu EU dostave. Njemačka je besplatna. Demo koristi 9,90 € i 4–8 radnih dana za ostalih 26 članica. Ručni računi zahtijevaju posebnu stavku za dostavu. Shop koristi fiksnih 19 % za naplaćenu dostavu, bez automatskog obračuna po zemlji ili OSS-a. Prije prodaje provjeri porezni tretman robe i dostave, uključujući posebne teritorije.
## Prikaz plaćanja i favoriti

Demo bez ključa prikazuje primjere oznaka. U produkciji Stripe payment_method_configurations daje aktivne online metode. Početna prikazuje pregled profila, detalji uređaja koriste Njemačku, a korpa provjerava iznos s dostavom i odabranu zemlju. Dostupnost rata određuje Klarna. SEPA Instant kupac bira u svojoj banci, a vlasnik provjerava uplatu. Favoriti koriste ključ saved u localStorage preglednika.
## Otkup /verkaufen i /admin/ankauf

Demo ima fiktivni cjenovnik. Live zahtijeva TRADE_BANK_KEY (32 nasumična bajta u hex formatu, čuvati odvojeno od baze i sigurnosno kopirati), postavke trgovine, uslove otkupa, privatnost i stvarne cijene. Ključ štiti IBAN do potvrde isplate. Nakon toga u aktivnom zapisu ostaju samo posljednje četiri cifre. Statusni link je povjerljiv i omogućava odluku o ponudi i unos IBAN-a. Prije produkcije uspostaviti provjeru identiteta i vlasništva, brisanje podataka, provjeru baterije, pravila povrata i zaštitu od zloupotrebe slanja etiketa. Fizički pregled i odobrenje uređaja uvijek radi osoblje. Nakon isplate u inventaru nastaje neobjavljen nacrt. Provjeriti da li je porezni režim §25a primjenjiv prije objave.

### Cijene

Osoblje unosi referentne prodajne cijene po modelu, memoriji i stanju ili povezuje ovlašteni izvor. TRADE_PRICE_URL je HTTPS GET prema vlastitom adapteru koji vraća JSON niz. TRADE_PRICE_TOKEN je opcionalni Bearer token. Cijene u eurocentima idu redom Wie neu, Sehr gut, Gut. Četvrta cijena za Neu & versiegelt (OVP) je opcionalna i mora biti barem jednaka cijeni Wie neu. Ako nedostaje, primjenjuje se osnovica Wie neu. Odbitak za OVP je 25%. Za tvornički zapečaćene uređaje umjesto provjere kapaciteta baterije traži se potvrda o netaknutoj ambalaži i pečatu. Primjer formata sa zamjenskim datumom:

    [{"model":"Apple iPhone 16","storage":"256 GB","source":"Naziv izvora","observedAt":"YYYY-MM-DDT12:00:00Z","prices":[61000,54900,48800]}]

Uvoz pri pokretanju i svakih sat vremena. Bez uspješne sinhronizacije koriste se samo postojeće reference mlađe od 7 dana. Ovo nije direktna veza s reBuyom. Feed mora obezbijediti stvarne referentne vrijednosti. U /admin/ankauf#abschlag postavi odbitak od tržišne cijene za svako stanje (25–30%, korak 0,1). Početni odbici su 25%, 27,5% i 30%, a za OVP 25%. Baterija od 80 do 89% ograničava kategoriju na Sehr gut. Ispod 80%, nepoznat kapacitet, kvar, blokada ili oštećena baterija isključuju automatsku ponudu. Pri prijavi se zamrzava cjenovnik, uključujući osnovicu za naknadnu protivponudu.

### Opcionalni servisi

Bez adaptera osoblje dodaje HTTPS link etikete, izvršava SEPA nalog skeniranjem QR koda u banci i potvrđuje izvod. SMTP šalje promjene statusa. Nema direktne integracije s određenom bankom ili kurirom.

TRADE_LABEL_URL i TRADE_PAYOUT_URL su HTTPS POST endpointi vlastitih adaptera s odgovarajućim TRADE_LABEL_TOKEN i TRADE_PAYOUT_TOKEN (Bearer). Server šalje JSON. Svaki zahtjev sadrži reference i identično zaglavlje Idempotency-Key. Adapter mora trajno deduplicirati na osnovu te vrijednosti i vraćati prethodni rezultat za svaki ponovljeni zahtjev. Ne spajati na endpoint koji ponavlja uplatu. Provjera se ponavlja svake dvije minute za otvorene procese. Demo ne poziva servise etiketa i isplata.

- LABEL prima sender (name, street, city, postalCode, country) i contents=smartphone. Adapter određuje odredište trgovine, uslugu, dostupnost prevoza za datu zemlju i pravila za baterije. Vraća reference, status=ready i labelUrl. Povrat organizuje osoblje.
- PAYOUT prima amountCents, currency=EUR, recipient i iban. Vraća reference, status=settled, transactionId, amountCents i currency tek nakon potvrđenog izvršenja. TRADE_AUTO_PAY=yes omogućava stvarne automatske naloge poslije pregleda i unosa IBAN-a. Ostaviti isključeno do provjere adaptera, identiteta prodavca, limita, postupanja kod odbijanja i testiranja u sandboxu. Neusklađene ili nepotvrđene naloge uskladiti s bankom prije bilo kakve ručne intervencije.
## Modeli i kupovina naljepnica

devices.json sadrži podatke i izvorne URL-ove ilustracija iz Apple Support (https://support.apple.com/de-de/108044) i Samsungovih regionalnih kataloga (https://www.samsung.com/de/smartphones/all-smartphones/). Slike su lokalno u public/devices. Prije komercijalne objave provjeriti prava korištenja i lokalne varijante. Boje na ekranu su približne. U live režimu samo proizvodi sa svježom cijenom ulaze u izbor. Za povezivanje slika i boja koristi identična imena, npr. Apple iPhone 16 i 256 GB. Demo cijene su sintetičke.

Za odvojenu kupovinu etikete preko Stripe i Shipclouda ostaviti TRADE_LABEL_URL prazan. Potrebni su STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, javni HTTPS BASE_URL, SHIPCLOUD_KEY i LABEL_RATES_JSON. Potonji je mapa dopuštenih zemalja i bruto cijena po operateru u centima. Primjer formata, nije cjenovnik operatera:

    LABEL_RATES_JSON={"DE":{"dhl":599,"gls":549,"dpd":579}}

Prije aktiviranja provjeriti dozvolu za prodaju naljepnica za otkup, naknade, ograničenja za baterije, osiguranje, računovodstvo, obaveze informisanja kupca i svaku rutu. U Shipcloudu postaviti default returns address trgovine. Provjeriti da su carriers, returns i parcel odobreni po operateru. GLS zahtijeva vlastiti ugovor. Paket je deklarisan kao 30 × 20 × 10 cm i 1 kg. Nisu uključeni preuzimanje na adresi, automatski povrat novca ni izdavanje zasebne fakture za poštarinu. U slučaju statusa Etikett prüfen ili dugog čekanja prvo uskladiti Stripe i Shipcloud transakcije. Ne ponavljati narudžbu naslijepo. Za plaćenu etiketu nakon provjere moguće je ručno dodati URL u admin panelu. Dokumentacija https://developers.shipcloud.io/reference . U lokalnom demo režimu kupovina se simulira bez poziva kuririma.

## Korisnički računi, slanje poruka i favicon

Nakon prijave osoblja otvori /admin/system. Postavke su odvojene po bazi za demo i live. Osiguraj trajno skladištenje za data/ i zasebno zaštiti i kopiraj data/settings.key. To je ključ za šifrovane postavke i poruke na čekanju. Bez njega prethodne podatke nije moguće otvoriti. Ne dodavati ga u Git.

- SMTP se podešava preko obrasca za server, TLS 465 ili STARTTLS 587/2525, korisničko ime, lozinku i adresu pošiljaoca. Sačuvaj prije slanja testne poruke. Sačuvane postavke imaju prednost nad SMTP_URL i MAIL_FROM. Testna poruka ide stvarnom primaocu čak i u demo režimu. Automatske demo poruke vidi samo osoblje u Versandprotokoll. Za test demo registracije otvori poruku tamo i prati link u željenom pregledniku. Ne koristiti stvarne podatke u demo režimu.
- U produkciji provjeri SPF, DKIM, DMARC, pošiljaoca i prijem kod vanjskog primaoca. Prihvat na SMTP serveru nije potvrda isporuke u inbox. Nakon greške shop ponavlja pokušaj dva puta. Prije ručnog ponavljanja provjeri da li je poruka već isporučena. Zapisi o dostavi se uklanjaju nakon sedam dana.
- E-Mail-Vorlagen nudi pregled, izmjenu i vraćanje zadanog teksta. Potvrda kupovine i uplate sadrži PDF, ručni račun može otići odmah označavanjem opcije ili naknadno s privatne stranice računa.
- Kupci koriste /konto. Prijava osoblja ostaje na /admin. Linkovi za aktivaciju i reset vrijede 30 minuta, sesija kupca sedam dana. Račun prikazuje samo nove narudžbe i otkupe napravljene dok je korisnik prijavljen i koristi istu adresu. Prethodna ili gostujuća kupovina nije automatski povezana po e-mailu.
- Google Cloud OAuth klijent tipa Web application mora imati tačan redirect URI prikazan na /admin/system, npr. http://localhost:3000/konto/google/callback. Za produkciju upisati istu putanju uz produkcijsku HTTPS domenu. Podesiti ekran pristanka, unijeti Client-ID i Client-Secret pa uključiti prijavu. Ne spajamo postojeće račune automatski po adresi. Provjeriti stvarnu prijavu prije javnog puštanja. Dokumentacija https://developers.google.com/identity/openid-connect/openid-connect
- Favicon može biti PNG, JPEG ili WebP do 500 KB. Podrazumijevani znak t ostaje dostupan preko opcije Standard wiederherstellen.

## Povezivanje iz administracije i fotografije

U /admin/system otvori Zahlung & Versandetiketten. Postavke u bazi imaju prednost nad STRIPE_SECRET_KEY, SHIPCLOUD_KEY i LABEL_RATES_JSON. Tipka „Prüfen & speichern“ provjerava Stripe metode ili Shipcloud prijevoznike prije spremanja. Bez novog unosa provjerava postojeći ključ. „Trennen“ isključuje vezu i kad postoji ključ u okruženju. Prvo uskladiti otvorene uplate i etikete. U demo režimu koristi samo testne ključeve. Provjera pristupa šalje GET zahtjev, ne naručuje etiketu. Ne predstavlja potvrdu da je svaka ruta, isplata ili metoda aktivna.

U Preise für Versandetiketten odaberi zemlju pa Anzeigen. Unesi cijene i spremi. Prazno polje isključuje tog prijevoznika za tu zemlju. Cijene su odvojene od troškova dostave kupljenih uređaja. U demo režimu njemačke cijene su primjeri. U live režimu shop prikazuje samo konfigurisane tarife s dostupnim uslugama returns i parcel.

Geräte podržava do šest fotografija po uređaju, lokalno pohranjenih kao WebP u data/products. Prva je naslovna. Upload je odmah javno dostupan putem generisanog linka. Za uključivanje u katalog spremi uređaj. Koristi samo fotografije za objavu bez privatnih podataka i uključi data/products u rezervne kopije.

Izvori logotipa: https://www.dhl.de/.resources/dhl/webresources/assets/img/dhl-official.svg , https://www.dpd.com/wp-content/themes/dpdcms/images/DPD_logo_redgrad_rgb_responsive.svg i https://gls-group.com/FR/fr/actualites/mediatheque/ . GLS uz paket traži provjeru vizuala sa službom za komunikacije. Prije komercijalne objave provjeriti uslove upotrebe brendova.

## Prošireni katalog za otkup

Dodatnih 29 modela i 65 kombinacija uređaja i memorije. Podaci su preuzeti iz kataloga proizvođača za Xiaomi, Redmi, POCO, Pixel, OnePlus i HONOR. Regionalne izvedbe mogu se razlikovati. Slike su ilustrativne, originalni izvori su u devices.json. Demo cijene služe za testiranje.

U /admin/ankauf otvori Preisreferenzen. Odaberi model iz prijedloga i zatim memoriju. Unesi provjerenu tržišnu cijenu za svako od tri stanja, datum i izvor. Standardni katalog je vidljiv i bez cijena. Bez važeće reference prikazuje se neobavezujući iznos iz vlastite ponude za isti model i memoriju ili internog cjenovnika u estimate.js. To su okvirne vrijednosti bez tržišne provjere. Primjenjuju se odbici iz administracije. Osoblje provjerava iznos prije odobrenja putem „Geprüften Richtwert anbieten“ ili unosi svježu referencu. Bez potpunih postavki zahtjev ostaje u statusu Preisanfrage. U administraciji dopuni postavke i cijene, zatim kod upita odaberi Angebot berechnen und bereitstellen. Kupac prihvata ponudu preko privatnog statusnog linka i unosi adresu prije organizacije slanja. Pretraga ispod obrasca filtrira trenutne reference.
