const crypto = require("node:crypto"),
  scrypt = require("node:util").promisify(crypto.scrypt);
const { OAuth2Client } = require("google-auth-library");
const hash = (v) => crypto.createHash("sha256").update(v).digest("hex");
module.exports = function accounts({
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
}) {
  db.exec(`CREATE TABLE IF NOT EXISTS customers(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,google TEXT UNIQUE,password TEXT);
CREATE TABLE IF NOT EXISTS customer_sessions(id TEXT PRIMARY KEY,customer INTEGER,expires INTEGER);
CREATE TABLE IF NOT EXISTS tickets(id TEXT PRIMARY KEY,email TEXT,kind TEXT,expires INTEGER);
CREATE TABLE IF NOT EXISTS google_state(id TEXT PRIMARY KEY,verifier TEXT,expires INTEGER);`);
  const home = "/konto",
    redirect = base + home + "/google/callback",
    age = 7 * 86400000;
  function login(res, id) {
    const token = random();
    run(
      "INSERT INTO customer_sessions VALUES(?,?,?)",
      hash(token),
      id,
      Date.now() + age,
    );
    res.cookie("customer", token, { ...cookie, maxAge: age });
  }
  function account(res, data = {}) {
    res.page("account", {
      googleEnabled: !!mailer.google().enabled,
      mode: "login",
      ...data,
    });
  }
  app.use((req, res, next) => {
    const sid =
      req.headers.cookie?.match(/(?:^|; )customer=([a-f0-9]+)/)?.[1] || "";
    res.locals.customerSession = hash(sid);
    res.locals.member = get(
      "SELECT c.id,c.email FROM customers c JOIN customer_sessions s ON c.id=s.customer WHERE s.id=? AND s.expires>?",
      hash(sid),
      Date.now(),
    );
    next();
  });
  app.get(home, (req, res) => {
    const user = res.locals.member;
    if (!user) return account(res);
    const orders = all(
      "SELECT * FROM bills WHERE json_extract(body,'$.owner')=? ORDER BY id DESC",
      user.id,
    ).map(parse);
    const trades = all(
      "SELECT * FROM trades WHERE json_extract(body,'$.owner')=? ORDER BY id DESC",
      user.id,
    ).map((r) => ({ ...r, data: JSON.parse(r.body) }));
    account(res, { mode: "overview", orders, trades });
  });
  app.post(home + "/logout", (req, res) => {
    run("DELETE FROM customer_sessions WHERE id=?", res.locals.customerSession);
    res.clearCookie("customer");
    res.redirect("/");
  });
  function email(b) {
    const value = str(b.email, 254).toLowerCase();
    check(mailer.emailOK(value), "E-Mail-Adresse prüfen");
    return value;
  }
  const derive = (pass, salt) =>
    scrypt(pass, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 67108864 });
  app.post(home + "/login", limit(12), async (req, res) => {
    const u = get("SELECT * FROM customers WHERE email=?", email(req.body));
    const [salt, saved] = (
      u?.password || random() + ":" + "0".repeat(128)
    ).split(":");
    const pass = await derive(str(req.body.password, 256), salt);
    if (
      !u?.password ||
      !crypto.timingSafeEqual(Buffer.from(saved, "hex"), pass)
    )
      return account(res.status(401), { failed: true });
    login(res, u.id);
    res.redirect(res.locals.cart?.length ? "/cart" : home);
  });
  const sendLimit = limit(8);
  for (const kind of ["verify", "reset"]) {
    app.get(home + "/" + kind, (req, res) => account(res, { mode: kind }));
    app.post(home + "/" + kind, sendLimit, (req, res) => {
      check(mailer.ready(), "E-Mail-Versand noch nicht eingerichtet");
      const address = email(req.body);
      const u = get("SELECT id FROM customers WHERE email=?", address);
      if ((kind === "verify" && !u) || (kind === "reset" && u)) {
        const token = random();
        run("DELETE FROM tickets WHERE expires<?", Date.now());
        run(
          "INSERT INTO tickets VALUES(?,?,?,?)",
          hash(token),
          address,
          kind,
          Date.now() + 1800000,
        );
        void mailer
          .send(kind, address, { url: base + home + "/passwort/" + token })
          .catch(() => {});
      }
      account(res, { mode: "sent" });
    });
  }
  app.get(home + "/passwort/:token", (req, res) => {
    const row = get(
      "SELECT kind FROM tickets WHERE id=? AND expires>?",
      hash(req.params.token),
      Date.now(),
    );
    account(res, { mode: row ? "password" : "expired" });
  });
  app.post(home + "/passwort/:token", limit(10), async (req, res) => {
    const id = hash(req.params.token),
      p = str(req.body.password, 256);
    check(
      p.length >= 12 && p === req.body.confirm,
      "Mindestens 12 Zeichen und identische Passwörter erforderlich",
    );
    const salt = random(),
      stored = salt + ":" + (await derive(p, salt)).toString("hex");
    const ticket = get(
      "DELETE FROM tickets WHERE id=? AND expires>? RETURNING *",
      id,
      Date.now(),
    );
    check(ticket, "Link ungültig oder abgelaufen");
    if (ticket.kind === "verify")
      check(
        run(
          "INSERT OR IGNORE INTO customers(email,password) VALUES(?,?)",
          ticket.email,
          stored,
        ).changes,
      );
    else
      run(
        "UPDATE customers SET password=? WHERE email=?",
        stored,
        ticket.email,
      );
    const user = get("SELECT id FROM customers WHERE email=?", ticket.email);
    run("DELETE FROM tickets WHERE email=?", ticket.email);
    run("DELETE FROM customer_sessions WHERE customer=?", user.id);
    login(res, user.id);
    if (ticket.kind === "verify")
      void mailer
        .send("welcome", ticket.email, { url: base + home })
        .catch(() => {});
    res.redirect(res.locals.cart?.length ? "/cart" : home);
  });
  function client() {
    const g = mailer.google();
    check(g.enabled, "Google-Anmeldung deaktiviert");
    return new OAuth2Client(g.id, g.secret, redirect);
  }
  app.get(home + "/google", limit(20), async (req, res) => {
    const auth = client(),
      state = random(),
      { codeVerifier, codeChallenge } = await auth.generateCodeVerifierAsync();
    run("DELETE FROM google_state WHERE expires<?", Date.now());
    run(
      "INSERT INTO google_state VALUES(?,?,?)",
      hash(state),
      codeVerifier,
      Date.now() + 600000,
    );
    res.cookie("googleState", state, { ...cookie, maxAge: 600000 });
    res.redirect(
      auth.generateAuthUrl({
        scope: ["openid", "email"],
        state,
        code_challenge: codeChallenge,
        code_challenge_method: "S256",
        prompt: "select_account",
      }),
    );
  });
  app.get(home + "/google/callback", limit(20), async (req, res) => {
    const auth = client(),
      state = req.headers.cookie?.match(/(?:^|; )googleState=([a-f0-9]+)/)?.[1];
    check(
      state && state === req.query.state && typeof req.query.code === "string",
      "Google-Anmeldung erneut starten",
    );
    res.clearCookie("googleState");
    const row = get(
      "DELETE FROM google_state WHERE id=? AND expires>? RETURNING *",
      hash(state),
      Date.now(),
    );
    check(row);
    let payload;
    try {
      const { tokens } = await auth.getToken({
        code: req.query.code,
        codeVerifier: row.verifier,
      });
      payload = (
        await auth.verifyIdToken({
          idToken: tokens.id_token,
          audience: mailer.google().id,
        })
      ).getPayload();
    } catch {
      return account(res.status(401), { googleError: true });
    }
    check(
      payload?.email_verified === true &&
        payload.sub &&
        mailer.google().enabled,
    );
    const address = email(payload);
    let user = get("SELECT * FROM customers WHERE google=?", payload.sub);
    if (!user) {
      if (get("SELECT id FROM customers WHERE email=?", address))
        return account(res.status(409), { conflict: true });
      const id = run(
        "INSERT INTO customers(email,google) VALUES(?,?)",
        address,
        payload.sub,
      ).lastInsertRowid;
      user = { id };
      if (mailer.ready())
        void mailer
          .send("welcome", address, { url: base + home })
          .catch(() => {});
    } else
      check(
        address === user.email,
        "Google-Adresse geändert. Bitte kontaktiere den Shop.",
      );
    login(res, user.id);
    res.redirect(res.locals.cart?.length ? "/cart" : home);
  });
};
