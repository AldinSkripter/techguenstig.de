const devices = require("./catalog");
const crypto = require("node:crypto"),
  { isValidIBAN } = require("ibantools"),
  qr = require("qrcode");
const sealedGrade = "Neu & versiegelt";
const grades = ["Wie neu", "Sehr gut", "Gut", sealedGrade],
  cuts = [25, 27.5, 30, 25],
  day = 86400000;
function marketPrice(ref, index) {
  return ref.prices[index] ?? ref.prices[0];
}
function offer(cents, index, rates = cuts) {
  return Math.max(
    Math.ceil(cents * 0.7),
    Math.min(
      Math.floor(cents * 0.75),
      Math.round((cents * (100 - rates[index])) / 100),
    ),
  );
}
module.exports = function trade({
  stripe,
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
}) {
  const env = process.env,
    feed = env.TRADE_PRICE_URL;
  const fs = require("node:fs");
  let secret = env.TRADE_BANK_KEY;
  if (!secret && demo) {
    if (env.TEST_DB === ":memory:")
      secret = crypto.randomBytes(32).toString("hex");
    else {
      if (!fs.existsSync("data/demo-key"))
        fs.writeFileSync(
          "data/demo-key",
          crypto.randomBytes(32).toString("hex"),
          { flag: "wx", mode: 0o600 },
        );
      secret = fs.readFileSync("data/demo-key", "utf8");
    }
  }
  const ready = /^[a-f0-9]{64}$/i.test(secret);
  db.exec(`CREATE TABLE IF NOT EXISTS quotes(sku TEXT PRIMARY KEY,model TEXT,storage TEXT,prices TEXT,source TEXT,stamp INTEGER);
CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY,token TEXT UNIQUE,body TEXT,state TEXT,version INTEGER DEFAULT 0,bank TEXT,mail TEXT);`);
  db.exec(
    "CREATE TABLE IF NOT EXISTS trade_rates(id INTEGER PRIMARY KEY CHECK(id=1), rates TEXT NOT NULL)",
  );
  function currentRates() {
    const row = get("SELECT rates FROM trade_rates WHERE id=1");
    return row ? JSON.parse(row.rates) : cuts;
  }
  function validate(row) {
    const model = str(row.model, 65),
      storage = str(row.storage, 18),
      source = str(row.source, 180),
      stamp = Date.parse(row.observedAt);
    check(
      Number.isFinite(stamp) &&
        stamp <= Date.now() &&
        stamp > Date.now() - 7 * day,
      "Referenz muss jünger als 7 Tage sein",
    );
    check(
      Array.isArray(row.prices) &&
        [3, 4].includes(row.prices.length) &&
        row.prices.every(
          (p, i) =>
            Number.isInteger(p) &&
            p >= 100 &&
            p <= 9999999 &&
            (i === 3 ? p >= row.prices[0] : !i || p <= row.prices[i - 1]),
        ),
      "Preise nach Zustand prüfen",
    );
    return [
      model.toLowerCase() + "|" + storage.toLowerCase(),
      model,
      storage,
      JSON.stringify(row.prices),
      source,
      stamp,
    ];
  }
  function put(row) {
    run(
      "INSERT INTO quotes VALUES(?,?,?,?,?,?) ON CONFLICT(sku) DO UPDATE SET prices=excluded.prices,source=excluded.source,stamp=excluded.stamp WHERE excluded.stamp>=quotes.stamp",
      ...row,
    );
  }
  if (
    demo &&
    !feed &&
    !get("SELECT sku FROM quotes WHERE stamp>?", Date.now() - 7 * day)
  ) {
    for (let [model, gb, value] of [
      ["Apple iPhone 16", 256, 610],
      ["Apple iPhone 16", 128, 540],
      ["Apple iPhone 15", 128, 460],
      ["Apple iPhone 15 Pro", 256, 625],
      ["Apple iPhone 14", 128, 365],
      ["Samsung Galaxy S24", 256, 420],
      ["Google Pixel 9", 128, 410],
    ]) {
      put(
        validate({
          model,
          storage: gb + " GB",
          source: "Fiktives Rechenbeispiel",
          observedAt: new Date().toISOString(),
          prices: [value * 100, value * 90, value * 80],
        }),
      );
    }
  }
  if (demo && !feed) {
    const known = new Set(
      all("SELECT sku FROM quotes WHERE stamp>?", Date.now() - 7 * day).map(
        (r) => r.sku,
      ),
    );
    for (const example of devices.examples()) {
      const row = validate(example);
      if (!known.has(row[0])) put(row);
    }
  }
  async function refresh() {
    const endpoint = new URL(feed);
    check(endpoint.protocol === "https:");
    const r = await fetch(endpoint, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: env.TRADE_PRICE_TOKEN
        ? { Authorization: "Bearer " + env.TRADE_PRICE_TOKEN }
        : {},
    });
    check(r.ok);
    const data = await r.json();
    check(Array.isArray(data) && data.length > 0 && data.length <= 10000);
    const rows = data.map(validate);
    db.exec("BEGIN IMMEDIATE");
    try {
      rows.forEach(put);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  if (feed) {
    const sync = () =>
      refresh().catch(() =>
        console.error("Ankauf: Preisimport fehlgeschlagen"),
      );
    sync();
    setInterval(sync, 3600000).unref();
  }
  const unpack = (r) => ({ ...r, prices: JSON.parse(r.prices) });
  const catalog = () =>
    all(
      "SELECT * FROM quotes WHERE stamp>? ORDER BY model,storage",
      Date.now() - 7 * day,
    ).map(unpack);
  const variants = new Map();
  for (const [model, device] of Object.entries(require("./devices.json"))) {
    for (const storage of Object.keys(device.options)) {
      const sku = (model + "|" + storage).toLowerCase();
      variants.set(sku, { model, storage, sku });
    }
  }
  function pickerList() {
    const rows = new Map(variants);
    for (const item of catalog()) rows.set(item.sku, item);
    return devices.picker([...rows.values()]);
  }
  const configured = (res) =>
    ready && (demo || Object.values(res.locals.shop).every(Boolean));
  function address(b, d) {
    for (const key of ["street", "zip", "city", "country"])
      d[key] = str(b[key], 65);
    check(validZip(d.country, d.zip), "Adresse prüfen");
  }
  function calculate(b = {}, products) {
    const row = get(
      "SELECT * FROM quotes WHERE sku=? AND stamp>?",
      str(b.sku, 100),
      Date.now() - 7 * day,
    );
    const device = row ? unpack(row) : variants.get(b.sku);
    check(device, "Modell oder Speicher nicht verfügbar.");
    const ref = {
      ...(row ? device : require("./estimate")(device, products)),
      rates: currentRates(),
    };
    if (b.grade === sealedGrade) {
      check(
        b.seal === "yes" &&
          b.intact === "yes" &&
          !b.battery &&
          !b.functional &&
          !b.safe &&
          !b.unlocked,
        "Bitte Originalversiegelung und unbeschädigte Verpackung bestätigen. Bei Schäden nicht einsenden.",
      );
      return {
        ref,
        grade: sealedGrade,
        assessed: sealedGrade,
        battery: null,
        sealConfirmed: true,
        amount: offer(marketPrice(ref, 3), 3, ref.rates),
      };
    }
    check(
      grades.includes(b.grade) &&
        ["90–100 %", "80–89 %"].includes(b.battery) &&
        b.functional === "yes" &&
        b.unlocked === "yes" &&
        b.safe === "yes",
      "Dieses Gerät ist für den automatischen Ankauf nicht geeignet. Bitte nicht einsenden.",
    );
    const index = Math.max(
      grades.indexOf(b.grade),
      b.battery === "80–89 %" ? 1 : 0,
    );
    return {
      ref,
      grade: b.grade,
      battery: b.battery,
      assessed: grades[index],
      amount: offer(ref.prices[index], index, ref.rates),
    };
  }
  const load = (token) => {
    const r = get("SELECT * FROM trades WHERE token=?", str(token, 48));
    check(r, "Vorgang nicht gefunden");
    return { ...r, data: JSON.parse(r.body) };
  };
  const link = (t) => base + "/ankauf/" + t.token;
  async function notify(t) {
    if (!mailer.ready()) return;
    let status = "Versand fehlgeschlagen";
    try {
      status = await mailer.send("trade", t.data.email, {
        name: t.data.name,
        nummer: "A-" + t.id,
        status: t.state,
        amount:
          t.data.amount === null
            ? t.data.estimate
              ? "Richtwert · " + money(t.data.estimate)
              : undefined
            : money(t.data.amount),
        url: link(t),
      });
    } catch {}
    run(
      "UPDATE trades SET mail=? WHERE token=? AND version=?",
      status,
      t.token,
      t.version,
    );
  }
  function change(t, state, bank = t.bank) {
    t.data.history.push([state, new Date().toISOString()]);
    check(
      run(
        "UPDATE trades SET state=?,body=?,bank=?,version=version+1,mail=NULL WHERE token=? AND version=?",
        state,
        JSON.stringify(t.data),
        bank,
        t.token,
        t.version,
      ).changes,
      "Status bereits geändert",
    );
    void notify(load(t.token));
  }
  function encrypt(iban) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv("aes-256-gcm", Buffer.from(secret, "hex"), iv);
    return Buffer.concat([
      iv,
      c.update(iban, "utf8"),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64");
  }
  function decrypt(value) {
    const buf = Buffer.from(value, "base64"),
      c = crypto.createDecipheriv(
        "aes-256-gcm",
        Buffer.from(secret, "hex"),
        buf.subarray(0, 12),
      );
    c.setAuthTag(buf.subarray(-16));
    return Buffer.concat([
      c.update(buf.subarray(12, -16)),
      c.final(),
    ]).toString();
  }
  function paid(t) {
    const d = t.data;
    db.exec("BEGIN IMMEDIATE");
    try {
      run(
        "INSERT INTO items(body) VALUES(?)",
        JSON.stringify({
          name: d.ref.model.split(" ").slice(1).join(" ") || d.ref.model,
          brand: d.ref.model.split(" ")[0],
          storage: d.ref.storage,
          grade: d.finalGrade,
          color: d.color,
          sku: "ANK-" + t.id,
          photo: "",
          description: "",
          price: marketPrice(d.ref, grades.indexOf(d.finalGrade)),
          battery: null,
          tax: "25a",
          active: false,
        }),
      );
      change(t, "Ausgezahlt", null);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const services = require("./trade-services")({
    demo,
    env,
    load,
    change,
    paid,
    all,
    check,
    str,
  });
  services.start(decrypt);
  const view = (res, extra = {}) =>
    res.page("trade", { grades, ready, link, ...extra });
  app.get("/verkaufen", (req, res) =>
    view(res, { mode: "sell", list: pickerList() }),
  );
  app.post("/bewerten", limit(150), (req, res) => {
    try {
      const q = calculate(req.body, res.locals.products);
      const inquiry = q.ref.estimated || !configured(res);
      if (inquiry)
        return res.json({
          inquiry: true,
          grade: q.assessed,
          price: money(q.amount),
          amount: q.amount,
        });
      res.json({
        amount: q.amount,
        grade: q.assessed,
        fallback: q.grade === sealedGrade && !q.ref.prices[3],
        price: money(q.amount),
        stamp: q.ref.stamp,
      });
    } catch (e) {
      if (!e.user) throw e;
      res.status(400).json({ error: e.message });
    }
  });
  app.post("/verkaufen", limit(12), (req, res) => {
    const b = req.body,
      q = calculate(b, res.locals.products);
    const inquiry = b.inquiry === "yes";
    check(
      b.owner === "yes" &&
        b.terms === "yes" &&
        (inquiry
          ? (q.ref.estimated || !configured(res)) &&
            Number(b.amount) === q.amount &&
            !b.stamp
          : configured(res) &&
            !q.ref.estimated &&
            Number(b.amount) === q.amount &&
            Number(b.stamp) === q.ref.stamp),
      "Bitte Angebot und Angaben erneut prüfen",
    );
    const state = inquiry ? "Preisanfrage" : "Angefragt";
    const d = { ...q, history: [[state, new Date().toISOString()]] };
    if (inquiry) {
      d.estimate = q.amount;
      d.amount = null;
    } else address(b, d);
    for (const k of ["name", "email", "color"]) d[k] = str(b[k], 65);
    check(mailer.emailOK(d.email), "Adresse prüfen");
    check(
      Object.hasOwn(devices.options(q.ref.model, q.ref.storage), d.color),
      "Farbe prüfen",
    );
    d.owner =
      res.locals.member?.email === d.email.toLowerCase()
        ? res.locals.member.id
        : null;
    const token = random();
    run(
      "INSERT INTO trades(token,body,state) VALUES(?,?,?)",
      token,
      JSON.stringify(d),
      state,
    );
    void notify(load(token));
    if (!inquiry) void services.processOne(token, decrypt);
    res.redirect("/ankauf/" + token);
  });
  const labels = require("./labels")({
    commerce: mailer.commerce,
    app,
    env,
    base,
    demo,
    check,
    load,
    change,
    get,
    limit,
    stripe,
  });
  app.get("/ankauf/:token", async (req, res) => {
    let t = load(req.params.token);
    if (t.state === "Etikettzahlung offen") {
      try {
        await labels.reconcile(t);
      } catch {}
      t = load(t.token);
    }
    view(res, {
      mode: "status",
      t,
      options:
        t.state === "Angefragt" ? await labels.choices(t.data.country) : [],
    });
  });
  app.post("/ankauf/:token", (req, res) => {
    const t = load(req.params.token),
      b = req.body,
      a = b.action;
    check(t.version === Number(b.version));
    if (a === "cancel" && ["Preisanfrage", "Preisangebot"].includes(t.state))
      change(t, "Storniert");
    else if (a === "confirmPrice" && t.state === "Preisangebot") {
      check(
        configured(res) && b.terms === "yes",
        "Ankaufsbedingungen und Shopdaten prüfen.",
      );
      address(b, t.data);
      change(t, "Angefragt");
      void services.processOne(t.token, decrypt);
    } else if (a === "cancel" && t.state === "Etikett-Demo") {
      delete t.data.shipping;
      change(t, "Angefragt");
    } else if (a === "cancel" && t.state === "Angefragt")
      change(t, "Storniert");
    else if (a === "sent" && t.state === "Versandbereit") {
      t.data.tracking = str(b.tracking);
      change(t, "Unterwegs");
    } else if (a === "accept" && t.state === "Gegenangebot")
      change(t, "Bestätigt");
    else if (a === "reject" && t.state === "Gegenangebot")
      change(t, "Rücksendung");
    else if (a === "bank" && t.state === "Bestätigt") {
      const iban = str(b.iban).replace(/ /g, "").toUpperCase();
      check(ready && isValidIBAN(iban), "IBAN prüfen");
      t.data.last = iban.slice(-4);
      change(
        t,
        services.auto ? "Auszahlung läuft" : "Auszahlung offen",
        encrypt(iban),
      );
      void services.processOne(t.token, decrypt);
    } else check(false);
    res.redirect("/ankauf/" + t.token);
  });
  app.get("/admin/ankauf", (req, res) =>
    view(res, {
      mode: "manage",
      missing: [
        ...(!ready ? ["TRADE_BANK_KEY"] : []),
        ...Object.keys(res.locals.shop).filter((k) => !res.locals.shop[k]),
      ],
      totalVariants: variants.size,
      rates: currentRates(),
      savedRates: req.query.saved === "rates",
      variants: Object.entries(require("./devices.json")).map(([name, d]) => [
        name,
        Object.keys(d.options),
      ]),
      list: catalog(),
      feed: !!feed,
      trades: all("SELECT token FROM trades ORDER BY id DESC").map((r) =>
        load(r.token),
      ),
    }),
  );
  app.post("/admin/ankauf/rates", (req, res) => {
    const rates = grades.map((_, i) => {
      const raw = req.body["cut" + i];
      check(
        typeof raw === "string" && /^[0-9]{2}([.,][0-9])?$/.test(raw),
        "Bitte den Abschlag mit maximal einer Nachkommastelle eingeben.",
      );
      const rate = Number(raw.replace(",", "."));
      check(
        rate >= 25 && rate <= 30,
        "Der Abschlag muss zwischen 25 und 30 % liegen.",
      );
      return rate;
    });
    run(
      "INSERT OR REPLACE INTO trade_rates(id,rates) VALUES(1,?)",
      JSON.stringify(rates),
    );
    res.redirect(303, "/admin/ankauf?saved=rates#abschlag");
  });
  app.post("/admin/ankauf/preis", (req, res) => {
    const b = req.body;
    const today = new Date().toLocaleDateString("sv-SE", {
      timeZone: "Europe/Berlin",
    });
    const observedAt =
      b.observedAt === today ? new Date().toISOString() : b.observedAt;
    const row = validate({
      ...b,
      observedAt,
      prices: grades
        .slice(0, b.price3?.trim() ? 4 : 3)
        .map((_, i) => price(b["price" + i])),
    });
    check(
      !get("SELECT sku FROM quotes WHERE sku=? AND stamp>?", row[0], row[5]),
      "Eine neuere Preisreferenz liegt bereits vor.",
    );
    put(row);
    res.redirect("/admin/ankauf");
  });
  app.post("/admin/ankauf/import", async (req, res) => {
    check(feed);
    await refresh();
    res.redirect("/admin/ankauf");
  });
  app.get("/admin/ankauf/:token/bank", async (req, res) => {
    const t = load(req.params.token);
    check(t.state === "Auszahlung offen" && ready);
    const iban = decrypt(t.bank);
    const code = await qr.toDataURL(
      [
        "BCD",
        "002",
        "1",
        "SCT",
        "",
        t.data.name,
        iban,
        "EUR" + (t.data.amount / 100).toFixed(2),
        "",
        "",
        "Ankauf A-" + t.id,
      ].join("\n"),
      { errorCorrectionLevel: "M" },
    );
    view(res, { mode: "bank", t, iban, code });
  });
  app.post("/admin/ankauf/:token", (req, res) => {
    const b = req.body,
      t = load(req.params.token),
      d = t.data,
      a = b.action;
    check(Number(b.version) === t.version);
    if (a === "approveEstimate" && t.state === "Preisanfrage") {
      check(
        configured(res) && d.estimate > 0 && d.ref.prices?.length >= 3,
        "Shopdaten und Schätzung prüfen.",
      );
      d.amount = d.estimate;
      change(t, "Preisangebot");
    } else if (a === "quote" && t.state === "Preisanfrage") {
      check(configured(res), "Bitte zuerst die Shopdaten vervollständigen.");
      const row = get(
        "SELECT * FROM quotes WHERE sku=? AND stamp>?",
        d.ref.sku,
        Date.now() - 7 * day,
      );
      check(row, "Bitte zuerst die Preisreferenz speichern.");
      d.ref = { ...unpack(row), rates: currentRates() };
      const index = grades.indexOf(d.assessed);
      d.amount = offer(marketPrice(d.ref, index), index, d.ref.rates);
      change(t, "Preisangebot");
    } else if (
      a === "cancel" &&
      ["Preisanfrage", "Preisangebot"].includes(t.state)
    )
      change(t, "Storniert");
    else if (
      a === "label" &&
      ["Angefragt", "Etikett prüfen"].includes(t.state)
    ) {
      d.label = str(b.label, 1500);
      check(/^https:\/\//.test(d.label));
      change(t, "Versandbereit");
    } else if (
      a === "cancel" &&
      ["Angefragt", "Versandbereit"].includes(t.state)
    )
      change(t, "Storniert");
    else if (
      a === "received" &&
      ["Unterwegs", "Versandbereit"].includes(t.state)
    )
      change(t, "In Prüfung");
    else if (a === "reject" && t.state === "In Prüfung") {
      d.reason = str(b.reason, 300);
      change(t, "Rücksendung");
    } else if (a === "inspect" && t.state === "In Prüfung") {
      const i = grades.indexOf(b.grade);
      check(i >= 0);
      d.finalGrade = b.grade;
      if (b.grade !== d.assessed) {
        d.reason = str(b.reason, 300);
        d.original = d.amount;
        d.amount = offer(marketPrice(d.ref, i), i, d.ref.rates);
        change(t, "Gegenangebot");
      } else change(t, "Bestätigt");
    } else if (a === "return" && t.state === "Rücksendung") {
      d.returnId = str(b.tracking);
      change(t, "Zurückgesendet");
    } else if (a === "paid" && t.state === "Auszahlung offen") {
      d.receipt = str(b.receipt);
      paid(t);
    } else check(false);
    res.redirect("/admin/ankauf");
  });
};
module.exports.offer = offer;
