const fs = require("node:fs"),
  crypto = require("node:crypto"),
  smtp = require("nodemailer"),
  sharp = require("sharp"),
  multer = require("multer");
const templates = {
  verify: [
    "E-Mail-Adresse bestätigen",
    "Bestätige deine E-Mail-Adresse und wähle anschließend dein Passwort. Der Link gilt 30 Minuten.",
    "Konto einrichten",
  ],
  reset: [
    "Passwort zurücksetzen",
    "Du kannst innerhalb von 30 Minuten ein neues Passwort festlegen. Falls du das nicht angefordert hast, ignoriere diese Nachricht.",
    "Passwort ändern",
  ],
  welcome: [
    "Willkommen bei techgünstig",
    "Dein Kundenkonto ist eingerichtet. Du findest dort deine Bestellungen, Rechnungen und den aktuellen Versandstatus.",
    "Zum Kundenkonto",
  ],
  order: [
    "Bestellung {nummer} eingegangen",
    "Vielen Dank für deine Bestellung. Deine Rechnung findest du als PDF im Anhang. Bitte prüfe den aktuellen Zahlungsstatus vor einer Überweisung.",
    "Bestellung ansehen",
  ],
  invoice: [
    "Deine Rechnung {nummer}",
    "Im Anhang findest du deine Rechnung. Über den privaten Link kannst du den Zahlungsstatus prüfen.",
    "Rechnung öffnen",
  ],
  paid: [
    "Zahlung erhalten · {nummer}",
    "Vielen Dank! Wir haben deine Zahlung erhalten. Die aktualisierte Rechnung findest du im Anhang.",
    "Rechnung öffnen",
  ],
  shipping: [
    "Dein Paket ist unterwegs · {nummer}",
    "Wir haben dein Paket verschickt. Mit der Sendungsnummer kannst du die Lieferung beim Paketdienst verfolgen.",
    "Bestellung ansehen",
  ],
  cancel: [
    "Bestellung storniert · {nummer}",
    "Deine Bestellung wurde storniert. Bitte leiste keine weitere Zahlung. Bei Fragen antworte auf diese Nachricht.",
    "Status ansehen",
  ],
  trade: [
    "Ankauf {nummer} · {status}",
    "Der Status deines Ankaufs hat sich geändert. Auf deiner privaten Seite findest du alle Details und die nächsten Schritte.",
    "Ankauf ansehen",
  ],
  test: [
    "SMTP-Test · techgünstig",
    "Wenn du diese Nachricht liest, ist die Testmail angekommen.",
    "Zum Shop",
  ],
};
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const emailOK = (s) =>
  typeof s === "string" &&
  s.length <= 254 &&
  /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/.test(s);
module.exports = function ({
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
}) {
  const file = "data/settings.key";
  if (!fs.existsSync(file))
    fs.writeFileSync(file, crypto.randomBytes(32), { mode: 0o600, flag: "wx" });
  const key = fs.readFileSync(file);
  function seal(obj) {
    const iv = crypto.randomBytes(12),
      c = crypto.createCipheriv("aes-256-gcm", key, iv);
    return Buffer.concat([
      iv,
      c.update(JSON.stringify(obj)),
      c.final(),
      c.getAuthTag(),
    ]).toString("base64");
  }
  function open(value) {
    const buf = Buffer.from(value, "base64"),
      c = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
    c.setAuthTag(buf.subarray(-16));
    return JSON.parse(
      Buffer.concat([c.update(buf.subarray(12, -16)), c.final()]).toString(),
    );
  }
  db.exec(`CREATE TABLE IF NOT EXISTS integrations(k TEXT PRIMARY KEY,v TEXT);
CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY,kind TEXT,created INTEGER,status TEXT,body TEXT,attempts INTEGER DEFAULT 0,next INTEGER);
CREATE TABLE IF NOT EXISTS mail(token TEXT PRIMARY KEY,status TEXT);`);
  const read = (k) => {
    const r = get("SELECT v FROM integrations WHERE k=?", k);
    return r ? open(r.v) : {};
  };
  const write = (k, v) =>
    run("INSERT OR REPLACE INTO integrations VALUES(?,?)", k, seal(v));
  const google = () => read("google");
  const config = () => read("smtp");
  const active = () => config().enabled ?? !!(env.SMTP_URL && env.MAIL_FROM);
  const ready = () => demo || active();
  const local =
    demo &&
    !(
      env.TEST_DB === ":memory:" &&
      /^smtp:\/\/127\.0\.0\.1:\d+$/.test(env.SMTP_URL)
    );
  function build(kind, data) {
    const tpl = read("templates")[kind] || templates[kind];
    const [subject, body, button] = tpl.map((s) =>
      s.replace(/\{(nummer|status)\}/g, (_, k) => data[k] || ""),
    );
    const shop = settings();
    const info = [
      data.nummer,
      data.status,
      data.amount,
      data.tracking && "Sendungsnummer: " + data.tracking,
    ].filter(Boolean);
    const hello = data.name ? "Hallo " + data.name + "," : "Hallo,";
    const footer = [shop.company, shop.street, shop.city, shop.email]
      .filter(Boolean)
      .join(" · ");
    const lines = data.lines || [];
    const text = [
      subject,
      hello,
      body,
      ...lines,
      ...info,
      button,
      data.url,
      "Bitte gib diesen privaten Link nicht weiter.",
      footer,
    ].join("\n\n");
    const html = `<!doctype html><html lang="de"><body style="margin:0;background:#eef5f3;color:#123831;font:16px/1.6 Arial,sans-serif"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 10px"><table role="presentation" width="100%" style="max-width:580px;background:white;border-radius:20px;overflow:hidden" cellspacing="0"><tr><td style="background:#103937;padding:26px 30px;color:white;font:bold 25px Arial">tech<span style="color:#81edcf">günstig</span></td></tr><tr><td style="padding:30px"><h1 style="font-size:24px;line-height:1.22">${esc(subject)}</h1><p>${esc(hello)}</p><p>${esc(body).replaceAll("\n", "<br>")}</p>${lines.map((l) => '<p style="border-top:1px solid #dfece7;padding:12px 0">' + esc(l) + "</p>").join("")}${info.length ? '<div style="background:#e8f9f2;border-radius:12px;padding:14px"><b>' + info.map(esc).join("<br>") + "</b></div>" : ""}<p style="margin:32px 0"><a style="display:inline-block;background:#006854;color:white;padding:13px 22px;text-decoration:none;border-radius:25px;font-weight:bold" href="${esc(data.url)}">${esc(button)} →</a></p><p style="color:#56716b;font-size:12px">Bitte gib diesen privaten Link nicht weiter.</p><hr style="border:0;border-top:1px solid #dfece7"><p style="color:#56716b;font-size:13px">${esc(footer)}</p></td></tr></table></td></tr></table></body></html>`;
    return { subject, text, html };
  }
  function transport(c) {
    if (!c.host) {
      check(env.SMTP_URL && env.MAIL_FROM, "SMTP-Zugang fehlt");
      return smtp.createTransport(env.SMTP_URL);
    }
    return smtp.createTransport({
      host: c.host,
      port: c.port,
      secure: c.port === 465,
      requireTLS: c.port !== 465,
      auth: { user: c.user, pass: c.pass },
      connectionTimeout: 10000,
      socketTimeout: 20000,
    });
  }
  async function deliver(job, force = false) {
    const c = config();
    check(active() || (demo && !force), "SMTP ist deaktiviert");
    const transportClient =
      local && !force
        ? smtp.createTransport({ jsonTransport: true })
        : transport(c);
    const { message, recipient, attachment } = job;
    const result = await transportClient.sendMail({
      ...message,
      from: c.from || env.MAIL_FROM || "demo@example.org",
      to: { address: recipient, name: "" },
      disableFileAccess: true,
      disableUrlAccess: true,
      attachments: attachment
        ? [
            {
              filename: attachment.name,
              content: Buffer.from(attachment.content, "base64"),
              contentType: "application/pdf",
            },
          ]
        : [],
    });
    if (!local || force)
      check(result.accepted?.length > 0, "Empfänger abgelehnt");
    return local && !force ? "Demo · lokal" : "An Mailserver übergeben";
  }
  async function attempt(id) {
    const r = get("SELECT * FROM deliveries WHERE id=?", id);
    if (
      !r?.body ||
      !run(
        "UPDATE deliveries SET status='Versand läuft',attempts=attempts+1 WHERE id=? AND status IN ('Wartet','Fehler')",
        id,
      ).changes
    )
      return;
    let status, job;
    try {
      job = open(r.body);
      status = await deliver(job);
    } catch {
      status = "Fehler";
    }
    const retry = status === "Fehler" && r.attempts < 2;
    run(
      "UPDATE deliveries SET status=?,next=?,body=? WHERE id=?",
      status,
      retry ? Date.now() + 60000 * (r.attempts + 1) : null,
      status === "Fehler" || local ? r.body : null,
      id,
    );
    if (job?.bill)
      run("INSERT OR REPLACE INTO mail VALUES(?,?)", job.bill, status);
    return status;
  }
  async function send(kind, recipient, data, attachment, bill) {
    check(emailOK(recipient), "E-Mail-Adresse prüfen");
    const job = { message: build(kind, data), recipient, attachment, bill };
    const id = run(
      "INSERT INTO deliveries(kind,created,status,body,next) VALUES(?,?,'Wartet',?,?)",
      kind,
      Date.now(),
      seal(job),
      Date.now(),
    ).lastInsertRowid;
    return attempt(id);
  }
  run(
    "UPDATE deliveries SET status='Unklar',next=NULL WHERE status='Versand läuft'",
  );
  setInterval(() => {
    run("DELETE FROM deliveries WHERE created<?", Date.now() - 7 * 86400000);
    for (const r of all(
      "SELECT id FROM deliveries WHERE next<=? LIMIT 5",
      Date.now(),
    ))
      void attempt(r.id);
  }, 30000).unref();
  let icon = read("icon");
  app.get("/favicon.ico", (req, res) => {
    res.set("Cache-Control", "no-cache");
    if (icon.png) return res.type("png").send(Buffer.from(icon.png, "base64"));
    res
      .type("svg")
      .send(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="18" fill="#00a982"/><path fill="white" d="M30 11h11l-2 12h10l-2 9H37l-2 10q-1 5 5 4l5-1-2 9Q20 59 24 41l2-9h-8l2-9h8z"/></svg>',
      );
  });
  app.use((req, res, next) => {
    res.locals.iconVersion = icon.version || 1;
    next();
  });
  const commerce = require("./connections")({
    app,
    env,
    read,
    write,
    demo,
    check,
    limit,
  });
  function admin() {
    commerce.register();
    const dest = "/admin/system";
    const go = (res, n) => res.redirect(dest + "?note=" + n);
    app.get(dest, (req, res) => {
      const { pass, ...configPublic } = config(),
        { secret, ...googlePublic } = google();
      res.page("system", {
        ...commerce.view(req, res),
        configPublic,
        googlePublic,
        enabled: active(),
        hasSecret: !!secret,
        hasPass: !!pass,
        templates: { ...templates, ...read("templates") },
        note: req.query.note,
        history: all(
          "SELECT id,kind,created,status FROM deliveries ORDER BY id DESC LIMIT 40",
        ),
        local,
      });
    });
    app.post(dest + "/smtp", (req, res) => {
      const b = req.body;
      if (!b.enabled) {
        write("smtp", { ...config(), enabled: false });
        return go(res, 1);
      }
      const host = str(b.host, 253),
        user = str(b.user, 254),
        port = Number(b.port),
        from = str(b.from, 254);
      check(
        /^[a-z0-9.-]+$/i.test(host) &&
          [465, 587, 2525].includes(port) &&
          emailOK(from),
      );
      const old = config();
      const pass = b.password
        ? str(b.password, 512)
        : old.host === host && old.user === user
          ? old.pass
          : null;
      check(pass, "Passwort erforderlich");
      write("smtp", { enabled: true, host, user, from, port, pass });
      go(res, 1);
    });
    app.post(dest + "/test", limit(5), async (req, res) => {
      const recipient = req.body.recipient;
      check(emailOK(recipient));
      try {
        await deliver(
          { message: build("test", { url: base }), recipient },
          true,
        );
        go(res, 2);
      } catch {
        go(res, 3);
      }
    });
    app.post(dest + "/google", (req, res) => {
      const b = req.body,
        old = google();
      if (!b.enabled) {
        write("google", { ...old, enabled: false });
        return go(res, 1);
      }
      const id = str(b.client, 254),
        secret = b.secret
          ? str(b.secret, 512)
          : id === old.id
            ? old.secret
            : null;
      check(
        secret && /^[\w.-]+\.apps\.googleusercontent\.com$/.test(id),
        "Google Client-ID und Secret prüfen",
      );
      write("google", { id, secret, enabled: true });
      go(res, 1);
    });
    app.post(dest + "/template", (req, res) => {
      const b = req.body,
        custom = read("templates");
      check(Object.hasOwn(templates, b.kind));
      if (b.reset) delete custom[b.kind];
      else
        custom[b.kind] = [
          str(b.subject, 140),
          str(b.body.replace(/\r?\n/g, " "), 1500),
          str(b.button, 65),
        ];
      write("templates", custom);
      go(res, 1);
    });
    app.get(dest + "/preview/:kind", (req, res) => {
      check(Object.hasOwn(templates, req.params.kind));
      res.send(
        build(req.params.kind, {
          name: "Alex",
          nummer: "MUSTER-001",
          amount: "449,00 €",
          status: "Beispiel",
          url: base,
        }).html,
      );
    });
    app.get(dest + "/local/:id", (req, res) => {
      const r = get(
        "SELECT * FROM deliveries WHERE id=?",
        Number(req.params.id),
      );
      check(local && r?.body && r.status === "Demo · lokal");
      const job = open(r.body);
      if (req.query.pdf === "1") {
        check(job.attachment);
        return res
          .attachment(job.attachment.name)
          .send(Buffer.from(job.attachment.content, "base64"));
      }
      res.send(job.message.html);
    });
    app.post(dest + "/retry", async (req, res) => {
      const id = Number(req.body.id);
      const r = get("SELECT * FROM deliveries WHERE id=?", id);
      check(
        r?.status === "Fehler" &&
          (!["verify", "reset"].includes(r.kind) ||
            Date.now() - r.created < 1800000),
      );
      await attempt(id);
      go(res, 1);
    });
    const upload = multer({ limits: { fileSize: 512000, files: 1 } }).single(
      "icon",
    );
    app.post(dest + "/icon", (req, res, next) =>
      upload(req, res, async (err) => {
        try {
          check(!err, "Bild bis 500 KB wählen");
          let png;
          if (!req.body.reset) {
            check(req.file, "Bild auswählen");
            const img = sharp(req.file.buffer, { limitInputPixels: 4096000 });
            const meta = await img.metadata();
            check(
              ["png", "jpeg", "webp"].includes(meta.format) &&
                meta.width >= 32 &&
                meta.height >= 32,
            );
            png = (
              await img
                .resize(128, 128, { fit: "contain", background: "#00000000" })
                .png()
                .toBuffer()
            ).toString("base64");
          }
          icon = { version: Date.now(), png };
          write("icon", icon);
          go(res, 1);
        } catch (e) {
          next(e);
        }
      }),
    );
  }
  return { google, send, ready, admin, emailOK, commerce: commerce.current };
};
