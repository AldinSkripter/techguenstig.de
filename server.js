const { countries, validZip } = require("./shipping");
const express = require("express"),
  app = express(),
  crypto = require("node:crypto"),
  fs = require("fs"),
  { DatabaseSync } = require("node:sqlite"),
  { rateLimit } = require("express-rate-limit"),
  { isValidIBAN } = require("ibantools"),
  qr = require("qrcode"),
  PDF = require("pdfkit");
const env = process.env,
  port = Number(env.PORT || 3000),
  base = env.BASE_URL || "http://localhost:" + port,
  demo = env.SHOP_MODE !== "live",
  key = env.STRIPE_SECRET_KEY,
  adminEmail = env.ADMIN_EMAIL?.trim().toLowerCase(),
  password = env.ADMIN_PASSWORD,
  random = () => crypto.randomBytes(24).toString("hex");
if (env.TRUST_LOCAL_PROXY === "1") app.set("trust proxy", "loopback");
if (
  !adminEmail ||
  !/^[^\s@]+@[^\s@]+\.\S+$/.test(adminEmail) ||
  adminEmail.length > 254 ||
  !password ||
  password.length > 256 ||
  password.length < 16 ||
  (!demo &&
    (!/^https:\/\/[\w.-]+$/.test(base) ||
      (key && !key.startsWith("sk_live_")))) ||
  (demo && key && !key.startsWith("sk_test_"))
)
  throw Error(
    "Konfiguration prüfen: ADMIN_EMAIL, ADMIN_PASSWORD (16–256), BASE_URL, STRIPE_SECRET_KEY",
  );
fs.mkdirSync("data", { recursive: true });
const db = new DatabaseSync(
  env.TEST_DB || "data/" + (demo ? "demo" : "shop") + ".sqlite",
);
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS items(id INTEGER PRIMARY KEY,body TEXT,held TEXT);
CREATE TABLE IF NOT EXISTS bills(id INTEGER PRIMARY KEY AUTOINCREMENT,token TEXT UNIQUE,body TEXT,state TEXT DEFAULT 'offen',payment TEXT UNIQUE,tracking TEXT);
CREATE TABLE IF NOT EXISTS config(id INTEGER PRIMARY KEY,body TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,expires INTEGER);`);
const run = (q, ...a) => db.prepare(q).run(...a),
  get = (q, ...a) => db.prepare(q).get(...a),
  all = (q, ...a) => db.prepare(q).all(...a),
  parse = (r) => ({ ...r, ...JSON.parse(r.body) }),
  save = JSON.stringify;
// Invalidate older password-only sessions once on upgrade.
if (
  !get(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='admin_login_v2'",
  )
) {
  db.exec(
    "BEGIN; DELETE FROM sessions; CREATE TABLE admin_login_v2(version INTEGER); COMMIT",
  );
}
const defaults = {
  company: "",
  street: "",
  city: "",
  email: "",
  tax: "",
  iban: "",
  impressum: "",
  datenschutz: "",
  widerruf: "",
  agb: "",
  delivery: "2–4 Werktage",
  euDelivery: demo ? "4–8 Werktage" : "",
  euFee: demo ? "9.90" : "",
  ...(demo
    ? {
        company: "Demo Handel GmbH",
        street: "Musterweg 1",
        city: "10115 Berlin",
        email: "demo@example.org",
        tax: "MUSTER",
        iban: "DE89370400440532013000",
        impressum:
          "Techgünstig · Demonstrationsshop\nDemo Handel GmbH · Musterweg 1 · 10115 Berlin\n\nAlle Unternehmensdaten und Angebote sind fiktiv. In dieser Vorschau findet kein Verkauf statt.",
        datenschutz:
          "Diese Vorschau speichert Testbestellungen mit Adresse und E-Mail in der Shopdatenbank. Cookies dienen dem Warenkorb und der Anmeldung. Bitte verwende ausschließlich erfundene Daten.",
        widerruf:
          "Bei einer Testbestellung werden keine Waren versendet. Es ist keine Rücksendung erforderlich.",
        agb: "Die Vorschau dient zum Ausprobieren des Bestellablaufs. Testbestellungen begründen keinen Kaufvertrag. Preise und Lieferzeiten sind Beispiele. Bitte überweise kein Geld.",
      }
    : {}),
};

async function sendInvoice(b, kind = b.manual ? "invoice" : "order") {
  try {
    const pdf = ["order", "invoice", "paid"].includes(kind)
      ? {
          name: num(b) + ".pdf",
          content: (await invoicePDF(b)).toString("base64"),
        }
      : null;
    await mailer.send(
      kind,
      b.customer.email,
      {
        url: url(b),
        nummer: num(b),
        name: b.customer.first,
        status: b.state,
        method: paymentNames[b.method],
        amount: money(b.total),
        tracking: b.tracking,
        lines: b.lines.map((l) => l.title + " · " + money(l.price)),
      },
      pdf,
      b.token,
    );
  } catch {
    run("INSERT OR REPLACE INTO mail VALUES(?,?)", b.token, "Fehler");
  }
}
const settings = () => ({
  ...defaults,
  ...JSON.parse(get("SELECT body FROM config")?.body || "{}"),
});
if (demo && !get("SELECT id FROM items"))
  ["16-teal", "15-pink", "16-ultramarine", "15-black", "15-blue"].forEach(
    (photo, i) =>
      run(
        "INSERT INTO items(body) VALUES(?)",
        save({
          name: "iPhone " + photo.slice(0, 2),
          brand: "Apple",
          color: ["Blaugrün", "Rosé", "Ultramarin", "Schwarz", "Blau"][i],
          storage: i % 2 ? "128 GB" : "256 GB",
          battery: 98 - i,
          grade: ["Wie neu", "Sehr gut", "Wie neu", "Gut", "Sehr gut"][i],
          photo: "/" + photo + ".png",
          price: [619, 449, 599, 399, 469][i] * 100,
          description:
            "Gebrauchtes Gerät mit USB-C-Kabel. Ohne Netzteil. Beispielangebot.",
          sku: "TG-00" + (i + 1),
          tax: "19",
          active: true,
        }),
      ),
  );
const money = (n) =>
    (n / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" }),
  date = () =>
    new Date().toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" }),
  num = (b) => (demo ? "TEST-" : "RE-") + String(b.id).padStart(6, "0"),
  url = (b) => base + "/r/" + b.token,
  bill = (t) => {
    let r = get("SELECT * FROM bills WHERE token=?", t);
    check(r, "Rechnung nicht gefunden");
    return parse(r);
  };
function check(ok, msg = "Eingaben prüfen") {
  if (!ok) throw Object.assign(Error(msg), { user: true });
}
function str(s, n = 100) {
  check(
    typeof s === "string" &&
      s.trim() &&
      s.length <= n &&
      !/[\x00-\x1f]/.test(s),
  );
  return s.trim();
}
function price(s) {
  check(/^\d{1,6}([.,]\d{1,2})?$/.test(s));
  let p = Math.round(Number(s.replace(",", ".")) * 100);
  check(p > 0);
  return p;
}
const tax = (t) => {
  check(["19", "25a"].includes(t));
  return t;
};
function epc(b) {
  return [
    "BCD",
    "002",
    "1",
    "SCT",
    "",
    b.shop.company,
    b.shop.iban,
    "EUR" + (b.total / 100).toFixed(2),
    "",
    "",
    num(b),
  ].join("\n");
}
app.set("view engine", "ejs");
app.use(
  require("helmet")({
    referrerPolicy: { policy: "same-origin" },
    contentSecurityPolicy: {
      directives: {
        "form-action": ["'self'", "https://checkout.stripe.com"],
        "img-src": ["'self'", "https:", "data:"],
        "upgrade-insecure-requests": demo ? null : [],
      },
    },
    strictTransportSecurity: !demo,
  }),
);
const illustrations = require("./illustrations");
illustrations.register(app);
app.use(express.static("public"));
app.use("/photos", express.static("data/products", { index: false }));
app.use("/fonts", express.static("node_modules/@fontsource/manrope/files"));
app.use("/i", express.static("node_modules/lucide-static/icons"));
app.use(
  "/hook/stripe",
  express.raw({ type: "application/json", limit: "1mb" }),
);
app.use(express.urlencoded({ extended: false, limit: "128kb" }));
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    req.method === "POST" &&
    req.path !== "/hook/stripe" &&
    req.headers.origin !== base
  )
    return res.status(403).send("Origin prüfen: " + base);
  let sid = req.headers.cookie?.match(/(?:^|; )sid=([a-f0-9]+)/)?.[1] || "",
    admin = !!get(
      "SELECT token FROM sessions WHERE token=? AND expires>?",
      sid,
      Date.now(),
    );
  let ids = (req.headers.cookie?.match(/(?:^|; )cart=([\d.]+)/)?.[1] || "")
    .split(".")
    .map(Number);
  let items = all("SELECT * FROM items ORDER BY id").map(parse),
    products = items.filter((p) => p.active && !p.held),
    cart = products.filter((p) => ids.includes(p.id));
  Object.assign(res.locals, {
    sid,
    admin,
    items,
    products,
    cart,
    shop: settings(),
    countries,
    money,
    num,
    url,
    demo,
    base,
    paymentNames,
    enabledMethods: mailer.commerce().enabled,
    footerMethods: () => {
      const c = mailer.commerce();
      if (demo && !c.stripe) return c.enabled;
      const verified = paymentMethods.lastVerified(c);
      return c.enabled.filter((k) => k === "sepa" || verified.includes(k));
    },
    online: !!mailer.commerce().stripe && !!mailer.commerce().signingSecret,
    page: "home",
    q: "",
    sum: (a) => a.reduce((s, p) => s + p.price, 0),
  });
  res.page = (page, data = {}) => res.render("index", { page, ...data });
  next();
});
const cookie = {
  httpOnly: true,
  sameSite: "lax",
  secure: base.startsWith("https"),
};
const limit = (max) => rateLimit({ windowMs: 900000, limit: max });
const mailer = require("./notifications")({
  app,
  db,
  run,
  get,
  all,
  check,
  str,
  base,
  demo,
  settings,
  env,
  limit,
});
require("./accounts")({
  app,
  db,
  run,
  get,
  all,
  parse,
  random,
  cookie,
  limit,
  check,
  str,
  base,
  mailer,
});
const paymentNames = {
  paypal: "PayPal",
  klarna: "Klarna",
  creditcard: "Kredit- oder Debitkarte",
  sepa: "SEPA-Überweisung",
};
const showBank = (b) =>
  (!b.method || b.method === "sepa") && b.state === "offen" && !b.payment;
const paymentMethods = require("./methods");
async function available(country, cents) {
  const config = mailer.commerce();
  const ids =
    demo && !config.stripe
      ? ["paypal", "klarna", "creditcard"]
      : await paymentMethods.available(config, country, cents);
  return config.enabled.filter((id) => id === "sepa" || ids.includes(id));
}
async function cartMethods(req, res) {
  const { shop, sum, cart } = res.locals,
    country = req.query.country || "DE";
  check(typeof country === "string" && Object.hasOwn(countries, country));
  return available(
    country,
    sum(cart) + (country === "DE" ? 0 : Math.round(Number(shop.euFee) * 100)),
  );
}
app.get(
  "/cart/methods",
  rateLimit({ windowMs: 60000, limit: 60 }),
  async (req, res) => {
    res.render("checkout", {
      page: "cart",
      methods: await cartMethods(req, res),
    });
  },
);
app.get("/versand", (req, res) => res.page("shipping"));
app.get("/", async (req, res) =>
  res.page("home", {
    methods: await available(),
    q: String(req.query.q || ""),
  }),
);
app.get("/info/:name", (req, res) => {
  check(
    ["impressum", "datenschutz", "widerruf", "agb"].includes(req.params.name),
  );
  res.page("info", { name: req.params.name });
});
app.get("/p/:id", async (req, res) => {
  let p = res.locals.products.find((p) => p.id == req.params.id);
  check(p, "Gerät nicht verfügbar");
  res.page("detail", { p, methods: await available("DE", p.price) });
});
app.post("/cart", (req, res) => {
  let ids = res.locals.cart.map((p) => p.id),
    id = Number(req.body.id);
  check(res.locals.products.some((p) => p.id === id));
  res.cookie(
    "cart",
    [...ids.filter((x) => x !== id), ...(req.body.remove ? [] : [id])].join(
      ".",
    ),
    cookie,
  );
  res.redirect("/cart");
});
app.get("/cart", async (req, res) =>
  res.page("cart", { methods: await cartMethods(req, res) }),
);
app.post("/login", limit(10), (req, res) => {
  const hash = (s) => crypto.createHash("sha256").update(s).digest();
  const email =
    typeof req.body?.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  const submitted =
    typeof req.body?.password === "string" ? req.body.password : "";
  const emailOK = crypto.timingSafeEqual(hash(adminEmail), hash(email));
  const passOK = crypto.timingSafeEqual(hash(password), hash(submitted));
  if (!emailOK || !passOK) {
    res.status(401);
    return res.page("login", { failed: true });
  }
  let sid = random();
  run("DELETE FROM sessions WHERE expires<=?", Date.now());
  run("INSERT INTO sessions VALUES(?,?)", sid, Date.now() + 28800000);
  res.cookie("sid", sid, cookie);
  res.redirect("/admin");
});
app.use("/admin", (req, res, next) =>
  res.locals.admin ? next() : res.page("login"),
);
mailer.admin();
require("./gallery")({ app, check, random });
require("./trade")({
  stripe: paymentMethods,
  app,
  db,
  run,
  get,
  all,
  check,
  str,
  price,
  random,
  base,
  demo,
  mailer,
  limit,
  validZip,
  countries,
  money,
});
app.post("/admin/logout", (req, res) => {
  run("DELETE FROM sessions WHERE token=?", res.locals.sid);
  res.clearCookie("sid");
  res.redirect("/");
});
app.get("/admin", (req, res) =>
  res.page("admin", {
    tab: req.query.tab || "orders",
    imageCatalog: illustrations.catalog,
    mailReady: mailer.ready(),
    edit: res.locals.items.find((i) => i.id == req.query.edit) || {},
    bills: all("SELECT * FROM bills ORDER BY id DESC").map(parse),
  }),
);
app.post("/admin/settings", (req, res) => {
  let s = {};
  for (let k in defaults)
    s[k] = ["impressum", "datenschutz", "widerruf", "agb"].includes(k)
      ? String(req.body[k] || "").trim()
      : str(req.body[k], k === "company" ? 70 : 100);
  check(/^\d{1,3}([.,]\d{1,2})?$/.test(s.euFee), "Versandkosten prüfen");
  s.euFee = s.euFee.replace(",", ".");
  s.iban = s.iban.replace(/ /g, "").toUpperCase();
  check(isValidIBAN(s.iban), "IBAN prüfen");
  check(Object.values(s).every(Boolean));
  run("INSERT OR REPLACE INTO config VALUES(1,?)", save(s));
  res.redirect("/admin?tab=settings");
});
app.post("/admin/item", (req, res) => {
  let b = req.body,
    p = {};
  for (let k of [
    "name",
    "brand",
    "color",
    "storage",
    "grade",
    "sku",
    "description",
  ])
    p[k] = str(b[k], k === "description" ? 800 : 200);
  const validPhoto = (value) =>
    /^https:\/\/|^\/[\w-]+\.png$|^\/photos\/[a-f0-9]{48}\.webp$/.test(value);
  if (b.imageMode === "auto" || (!b.photo && !b.imageMode)) {
    const generated = illustrations.match(p);
    check(
      generated,
      "Bitte Marke, Modell, Speicher und Farbe aus dem Katalog wählen oder eigene Fotos verwenden.",
    );
    Object.assign(p, generated);
  } else {
    p.photo = str(b.photo, 200);
    check(validPhoto(p.photo));
    p.gallery = String(b.gallery || "")
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    check(
      p.gallery.length <= 5 &&
        p.gallery.every((x) => x.length <= 200 && validPhoto(x)),
      "Maximal fünf zusätzliche Bild-URLs",
    );
  }
  p.price = price(b.price);
  p.tax = tax(b.tax);
  p.battery = Number(b.battery);
  check(Number.isInteger(p.battery) && p.battery > 0 && p.battery <= 100);
  p.active = !!b.active;
  check(
    !res.locals.items.some((i) => i.sku === p.sku && i.id != b.id),
    "Inventarnummer bereits vergeben",
  );
  if (b.id)
    check(
      run(
        "UPDATE items SET body=? WHERE id=? AND held IS NULL",
        save(p),
        Number(b.id),
      ).changes,
    );
  else run("INSERT INTO items(body) VALUES(?)", save(p));
  res.redirect("/admin?tab=stock");
});
async function issue(req, res, manual) {
  if (!manual && !res.locals.member)
    return res.status(401).send("Bitte zuerst anmelden.");
  let b = req.body,
    { cart, shop } = res.locals,
    token = random();
  check(Object.values(shop).every(Boolean), "Shop noch nicht eingerichtet");
  let customer = { country: str(b.country, 2) };
  for (let k of ["first", "last", "email", "street", "zip", "city"])
    customer[k] = str(b[k], 60);
  check(
    validZip(customer.country, customer.zip) &&
      /^[^\s@]+@[^\s@]+\.\S+$/.test(customer.email),
  );
  if (!manual) {
    check(
      customer.email.toLowerCase() === res.locals.member.email,
      "Bitte die E-Mail-Adresse des Kundenkontos verwenden.",
    );
    customer.email = res.locals.member.email;
  }
  check(mailer.emailOK(customer.email), "E-Mail-Adresse prüfen");
  let lines = manual
    ? Array.from({ length: 6 }, (_, i) => i)
        .filter((i) => b["line" + i])
        .map((i) => ({
          title: str(b["line" + i], 85),
          price: price(b["price" + i]),
          tax: tax(b["tax" + i]),
        }))
    : cart.map((p) => ({
        title: str(
          [p.brand, p.name, p.storage, p.color, p.grade, p.sku].join(" · "),
          160,
        ),
        price: p.price,
        tax: p.tax,
      }));
  check(
    lines.length && lines.length <= 6,
    "Bitte 1 bis 6 Positionen auswählen",
  );
  check(
    manual || b.snapshot === save(cart.map((p) => [p.id, p.body])),
    "Warenkorb geändert. Bitte erneut prüfen.",
  );
  const foreign = customer.country !== "DE";
  if (!manual) {
    check(
      b.quote === save([shop.delivery, shop.euDelivery, shop.euFee]),
      "Versandbedingungen geändert. Bitte Warenkorb aktualisieren.",
    );
    if (foreign && Number(shop.euFee) > 0)
      lines.push({
        title: "EU-Versand · " + countries[customer.country],
        price: price(shop.euFee),
        tax: "19",
      });
  }
  let total = res.locals.sum(lines);
  check(total <= 99999999);
  let { company, street, city, email, iban, tax: taxId } = shop;
  const method = manual ? null : b.method;
  if (!manual) {
    check(
      typeof method === "string" &&
        (await available(customer.country, total)).includes(method) &&
        mailer.commerce().enabled.includes(method),
      "Zahlungsart nicht verfügbar. Bitte den Warenkorb aktualisieren.",
    );
    check(
      method === "sepa" || res.locals.online,
      "Für Online-Testzahlungen zuerst Stripe verbinden.",
    );
  }
  let invoice = {
    method,
    owner:
      !manual && res.locals.member?.email === customer.email.toLowerCase()
        ? res.locals.member.id
        : null,
    shop: { company, street, city, email, iban, taxId },
    customer,
    lines,
    total,
    manual,
    created: date(),
    delivery: manual
      ? str(b.delivery)
      : foreign
        ? shop.euDelivery
        : shop.delivery,
    online: res.locals.online && (manual ? !!b.online : method !== "sepa"),
  };
  db.exec("BEGIN IMMEDIATE");
  try {
    if (!manual)
      for (let p of cart)
        check(
          run(
            "UPDATE items SET held=? WHERE id=? AND held IS NULL AND body=?",
            token,
            p.id,
            p.body,
          ).changes,
          "Gerät ausverkauft",
        );
    run("INSERT INTO bills(token,body) VALUES(?,?)", token, save(invoice));
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
  if (!manual) {
    res.clearCookie("cart");
  }
  if (mailer.ready() && (!manual || b.sendPDF)) void sendInvoice(bill(token));
  if (!manual && invoice.online) {
    try {
      return await startPayment(bill(token), res);
    } catch {
      return res.redirect(303, "/r/" + token + "?retry=1");
    }
  }
  res.redirect("/r/" + token);
}
app.post("/order", limit(15), (q, r) => issue(q, r, false));
app.post("/admin/issue", (q, r) => issue(q, r, true));
app.post("/admin/mail", async (req, res) => {
  let b = bill(req.body.token);
  check(mailer.ready() && b.state !== "storniert");
  await sendInvoice(b);
  res.redirect("/r/" + b.token);
});
app.post("/admin/status", (req, res) => {
  let b = bill(req.body.token),
    a = req.body.action;
  if (a === "Versand") {
    check(b.state === "bezahlt");
    run(
      "UPDATE bills SET tracking=? WHERE token=?",
      str(req.body.tracking),
      b.token,
    );
  } else {
    check(
      b.state === "offen" && !b.payment && ["bezahlt", "storniert"].includes(a),
    );
    db.exec("BEGIN IMMEDIATE");
    try {
      run("UPDATE bills SET state=? WHERE token=?", a, b.token);
      if (a === "storniert")
        run("UPDATE items SET held=NULL WHERE held=?", b.token);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (mailer.ready() && (a !== "Versand" || b.tracking !== req.body.tracking))
    void sendInvoice(
      bill(b.token),
      a === "Versand" ? "shipping" : a === "bezahlt" ? "paid" : "cancel",
    );
  res.redirect("/admin");
});

const vat = (l) => (l.tax === "19" ? Math.round((l.price * 19) / 119) : 0);
async function sync(b) {
  let p = await paymentMethods.retrieve(mailer.commerce(), b.payment);
  check(
    p.id === b.payment &&
      p.metadata?.invoice === num(b) &&
      p.currency === "eur" &&
      p.amount_total === b.total,
  );
  if (p.failed)
    run(
      "UPDATE bills SET payment=NULL WHERE payment=? AND state='offen'",
      p.id,
    );
  if (p.paid) {
    const state = p.review ? "prüfen" : "bezahlt";
    const updated = run(
      "UPDATE bills SET state=? WHERE payment=? AND state<>?",
      state,
      p.id,
      state,
    );
    if (updated.changes && state === "bezahlt" && mailer.ready())
      void sendInvoice(bill(b.token), "paid");
  }
  return p;
}
app.post("/hook/stripe", async (req, res) => {
  let id;
  try {
    id = await paymentMethods.event(
      mailer.commerce(),
      req.body,
      req.get("stripe-signature"),
      demo,
    );
  } catch (e) {
    return res.sendStatus(
      e.type === "StripeConnectionError" || e.statusCode >= 500 ? 503 : 400,
    );
  }
  if (id) {
    const row = get("SELECT * FROM bills WHERE payment=?", id);
    if (row) await sync(parse(row));
    else await app.locals.reconcileLabel(id);
  }
  res.sendStatus(200);
});
app.post("/pay/:token", limit(30), async (req, res) => {
  const b = bill(req.params.token);
  return startPayment(b, res);
});
async function startPayment(b, res) {
  const c = b.customer;
  const config = mailer.commerce();
  check(
    b.online && config.stripe && b.state === "offen",
    "Online-Zahlung nicht verfügbar.",
  );
  if (!b.payment) {
    const id = "stripe-pending-" + random();
    check(
      run(
        "UPDATE bills SET payment=? WHERE token=? AND state='offen' AND payment IS NULL",
        id,
        b.token,
      ).changes,
    );
    b.payment = id;
  }
  let p;
  if (b.payment.startsWith("stripe-pending-")) {
    const options = await paymentMethods.available(config, c.country, b.total);
    if (!(b.method ? options.includes(b.method) : options.length)) {
      run("UPDATE bills SET payment=NULL WHERE payment=?", b.payment);
      check(false, "Zahlungsart ist bei Stripe nicht verfügbar.");
    }
    try {
      p = await paymentMethods.create(config, {
        items: b.lines,
        methods: b.method ? [b.method] : options,
        email: c.email,
        metadata: { invoice: num(b) },
        redirect: url(b),
        id: b.payment,
      });
    } catch (e) {
      if (
        [400, 401, 403, 422].includes(e.statusCode) &&
        e.code !== "idempotency_key_in_use" &&
        e.type !== "StripeIdempotencyError"
      )
        run("UPDATE bills SET payment=NULL WHERE payment=?", b.payment);
      check(
        false,
        "Stripe Checkout konnte nicht gestartet werden. Bitte erneut versuchen.",
      );
    }
    run(
      "UPDATE bills SET payment=? WHERE token=? AND payment=?",
      p.id,
      b.token,
      b.payment,
    );
  } else {
    check(
      b.payment.startsWith("cs_"),
      "Vorherige Zahlung bitte vom Shop prüfen lassen.",
    );
    p = await sync(b);
  }
  res.redirect(303, p.status === "open" && p.url ? p.url : url(b));
}
app.get("/r/:token", async (req, res) => {
  let b = bill(req.params.token);
  if (
    b.payment?.startsWith("cs_") &&
    b.state === "offen" &&
    mailer.commerce().stripe
  ) {
    try {
      await sync(b);
      b = bill(b.token);
    } catch {}
  }
  res.page("invoice", {
    methods:
      b.online && !b.method && b.state === "offen"
        ? await available(b.customer.country || "DE", b.total)
        : [],
    b,
    mail: mailer.ready()
      ? get("SELECT status FROM mail WHERE token=?", b.token)?.status ||
        "Nicht gesendet"
      : null,
    retry: req.query.retry === "1",
    code: showBank(b)
      ? await qr.toDataURL(epc(b), { errorCorrectionLevel: "M" })
      : null,
  });
});
app.get("/pdf/:token", async (req, res) => {
  const b = bill(req.params.token);
  res.attachment(num(b) + ".pdf").send(await invoicePDF(b));
});
async function invoicePDF(b) {
  let s = b.shop,
    c = b.customer,
    code =
      showBank(b) &&
      (await qr.toBuffer(epc(b), { errorCorrectionLevel: "M", width: 400 }));
  let d = new PDF({ size: "A4", margin: 0 });
  const parts = [];
  const result = new Promise((resolve, reject) => {
    d.on("data", (x) => parts.push(x));
    d.on("error", reject);
    d.on("end", () => resolve(Buffer.concat(parts)));
  });
  function put(t, x, y, size = 10, bold = false, width = 500, align = "left") {
    d.font(
      "node_modules/dejavu-fonts-ttf/ttf/DejaVuSans" +
        (bold ? "-Bold" : "") +
        ".ttf",
    )
      .fontSize(size)
      .fillColor("#112930")
      .text(t, x, y, { width, align });
  }
  put("techguenstig.de", 44, 40, 20, true);
  put(
    demo ? "TEST · NICHT ZAHLEN" : "RECHNUNG",
    300,
    44,
    15,
    true,
    250,
    "right",
  );
  put(
    [
      s.company,
      s.street,
      s.city,
      s.email,
      "Steuernr. / USt-IdNr. " + s.taxId,
    ].join("\n"),
    320,
    88,
    9,
    false,
    230,
  );
  put(
    [
      c.first + " " + c.last,
      c.street,
      c.zip + " " + c.city,
      countries[c.country || "DE"],
    ].join("\n"),
    44,
    88,
    10,
    false,
    250,
  );
  put("Rechnung " + num(b), 44, 204, 17, true);
  put(
    "Datum " +
      b.created +
      "    |    " +
      (b.manual ? "Lieferdatum " : "Lieferzeit ") +
      b.delivery,
    44,
    232,
  );
  put("Position / Menge je 1", 44, 266, 10, true);
  put("Brutto", 450, 266, 10, true, 100, "right");
  let y = 290;
  for (let l of b.lines) {
    put(
      l.title + " (" + (l.tax === "19" ? "19 %" : "§ 25a") + ")",
      44,
      y,
      9,
      false,
      401,
    );
    put(money(l.price), 450, y, 10, false, 100, "right");
    y += 31;
  }
  let v = b.lines.reduce((a, l) => a + vat(l), 0);
  d.moveTo(44, y).lineTo(550, y).stroke();
  if (v)
    put(
      "Netto (19 %): " +
        money(
          b.lines
            .filter((l) => l.tax === "19")
            .reduce((a, l) => a + l.price, 0) - v,
        ) +
        "   zzgl. USt. " +
        money(v),
      44,
      y + 12,
    );
  if (b.lines.some((l) => l.tax === "25a"))
    put("Gebrauchtgegenstände/Sonderregelung (§ 25a UStG)", 44, y + 28);
  put("Gesamt " + money(b.total), 310, y + 50, 15, true, 240, "right");
  put("Status: " + b.state, 44, 620, 12, true);
  if (b.method) put(paymentNames[b.method], 44, 637, 10);
  if (code) {
    put(
      "SEPA-Überweisung · " +
        s.company +
        "\nIBAN " +
        s.iban +
        "\nVerwendungszweck " +
        num(b),
      44,
      650,
      10,
      false,
      320,
    );
    d.image(code, 416, 615, { width: 132 });
  }
  if (b.online && b.state === "offen")
    d.fillColor("#007466")
      .fontSize(12)
      .text("Online bezahlen", 44, 730, { link: url(b), underline: true });
  put(url(b), 44, 780, 9);
  d.end();
  return result;
}
app.use((err, req, res, next) => {
  if (!err.user) console.error(err.name);
  if (!res.headersSent)
    res
      .status(err.user ? 400 : 500)
      .send(err.user ? err.message : "Bitte später erneut versuchen.");
});
module.exports = app.listen(port, env.HOST || "127.0.0.1", () =>
  console.log(base),
);
