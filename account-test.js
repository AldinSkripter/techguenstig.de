const assert = require("node:assert/strict");
const { SMTPServer } = require("smtp-server"),
  { simpleParser } = require("mailparser");
const inbox = [];
const server = new SMTPServer({
  authOptional: true,
  disabledCommands: ["STARTTLS", "AUTH"],
  onData(stream, session, done) {
    simpleParser(stream).then((m) => {
      inbox.push(m);
      done();
    }, done);
  },
});
const start = () =>
  new Promise((resolve) =>
    server.listen(0, "127.0.0.1", () => {
      process.env.SMTP_URL = "smtp://127.0.0.1:" + server.server.address().port;
      process.env.MAIL_FROM = "shop@example.org";
      resolve();
    }),
  );
async function find(subject, to) {
  for (let i = 0; i < 100; i++) {
    const m = inbox.find(
      (m) => m.subject.includes(subject) && m.to.value[0].address === to,
    );
    if (m) return m;
    await new Promise((r) => setTimeout(r, 60));
  }
  throw Error(
    "Missing " + subject + " " + inbox.map((m) => m.subject).join(","),
  );
}
const pass = "secure-test-demo-000";
const address = "a@example.org";
async function register(page, email = address) {
  await page.goto("/konto/verify");
  await page.fill("main [name=email]", email);
  await page.click("main button[type=submit]");
  const m = await find("bestätigen", email);
  const link = m.text.match(
    /http:\/\/localhost:3350\/konto\/passwort\/[0-9a-f]+/,
  )[0];
  await page.goto(link);
  await page.fill("[name=password]", pass);
  await page.fill("[name=confirm]", pass);
  await page.click("main button[type=submit]");
  await page.waitForSelector('form[action="/konto/logout"]');
  assert(
    (await (await page.request.get(link)).text()).includes("Link abgelaufen"),
  );
  await page.goto("/");
}
async function checkOrder(page) {
  const m = await find("eingegangen", address);
  assert(m.html.includes("628,90"));
  assert(
    m.attachments.some(
      (a) => a.cid === "logo@techguenstig.de" && a.contentType === "image/png",
    ),
  );
  assert(m.html.includes("SEPA-Überweisung"));
  assert(
    m.attachments
      .find((a) => a.contentType === "application/pdf")
      .content.toString()
      .startsWith("%PDF"),
  );
  const body = await (await page.request.get("/konto")).text();
  assert(body.includes("628,90"));
  const guest = await page
    .context()
    .browser()
    .newPage({ baseURL: process.env.BASE_URL });
  try {
    await register(guest, "other@example.org");
    assert(
      !(await (await guest.request.get("/konto")).text()).includes("628,90"),
    );
    assert(
      !(await (await guest.request.get("/admin/system")).text()).includes(
        "Versandprotokoll",
      ),
    );
  } finally {
    await guest.close();
  }
}
async function system(page) {
  await page.goto("/admin/system");
  await page.waitForSelector("#templates");
  const request = page.request,
    opts = { headers: { Origin: process.env.BASE_URL } };
  const post = (path, form) => request.post(path, { ...opts, form });
  const google = "/admin/system/google";
  await post(google, {
    enabled: "on",
    client: "testing.apps.googleusercontent.com",
    secret: "private-demo-secret",
  });
  const redirect = await request.get("/konto/google", { maxRedirects: 0 });
  assert.equal(redirect.status(), 302);
  assert(redirect.headers().location.includes("code_challenge="));
  assert.equal(
    (await request.get("/konto/google/callback?state=bad&code=x")).status(),
    400,
  );
  assert(
    !(await (await request.get("/admin/system")).text()).includes(
      "private-demo-secret",
    ),
  );
  await post(google, {});
  assert.equal((await request.get("/konto/google")).status(), 400);
  const preview = async () => {
    const html = await (await request.get("/")).text();
    const url = html.match(/property="og:image" content="([^"]+)"/)[1];
    assert(url.startsWith(process.env.BASE_URL + "/share.jpg?v="));
    const guest = await require('playwright').request.newContext();
    const response = await guest.get(url);
    assert.equal(response.headers()["content-type"], "image/jpeg");
    const bytes = await response.body();
    await guest.dispose();
    const meta = await require("sharp")(bytes).metadata();
    assert.deepEqual([meta.width, meta.height], [1200, 630]);
    return bytes;
  };
  const original = await preview();
  const img = await require("sharp")("public/15-black.png")
    .resize(64, 64)
    .png()
    .toBuffer();
  const savePhoto = (buffer) => request.post("/admin/system/social", {
    ...opts, multipart: { socialPhoto: { name: "test.png", mimeType: "image/png", buffer } },
  });
  assert((await savePhoto(img)).ok());
  const custom = await preview();
  assert(!custom.equals(original));
  assert.equal((await savePhoto(Buffer.from("invalid"))).status(), 400);
  assert(custom.equals(await preview()));
  await request.post("/admin/system/social", { ...opts, multipart: { reset: "1" } });
  assert(original.equals(await preview()));
  assert(
    (
      await request.post("/admin/system/icon", {
        ...opts,
        multipart: {
          icon: { name: "demo.png", mimeType: "image/png", buffer: img },
        },
      })
    ).ok(),
  );
  assert.equal(
    (await request.get("/favicon.ico")).headers()["content-type"],
    "image/png",
  );
  await request.post("/admin/system/icon", {
    ...opts,
    multipart: { reset: "1" },
  });
  assert(
    (await request.get("/favicon.ico"))
      .headers()
      ["content-type"].includes("svg"),
  );
  await post("/admin/system/template", {
    kind: "test",
    subject: "SMTP Probe",
    body: "Test <xyz>",
    button: "Ansehen",
  });
  await post("/admin/system/test", { recipient: "test@example.org" });
  assert(
    (await find("SMTP Probe", "test@example.org")).html.includes("&lt;xyz&gt;"),
  );
  await post("/konto/reset", { email: address });
  const reset = await find("zurücksetzen", address);
  await page.goto(
    reset.text.match(/http:\/\/localhost:3350\/konto\/passwort\/[0-9a-f]+/)[0],
  );
  await page.fill("[name=password]", pass + "2");
  await page.fill("[name=confirm]", pass + "2");
  await page.click("main button[type=submit]");
  await page.click('form[action="/konto/logout"] button');
  await page.goto("/konto");
  await page.fill("main [name=email]", address);
  await page.fill("main [name=password]", pass + "2");
  await page.click("main button[type=submit]");
  await page.waitForSelector('form[action="/konto/logout"]');
}
async function finalChecks(page) {
  await find("Zahlung erhalten", address);
  await find("storniert", address);
  await find("Ankauf A-", "max@example.org");
  const request = page.request;
  const post = (path, form) =>
    request.post(path, { headers: { Origin: process.env.BASE_URL }, form });
  await post("/admin/system/smtp", {
    enabled: "on",
    host: "smtp.example.org",
    port: "587",
    user: "user",
    password: "fake-password-123",
    from: "shop@example.org",
  });
  const html = await (await request.get("/admin/system")).text();
  assert(
    html.includes("smtp.example.org") && !html.includes("fake-password-123"),
  );
  await post("/admin/system/smtp", {});
  await post("/admin/system/smtp", {
    enabled: "on",
    host: "smtp.example.org",
    port: "587",
    user: "user",
    from: "shop@example.org",
  });
  await post("/admin/system/smtp", {});
}
module.exports = {
  finalChecks,
  start,
  close: () => server.close(),
  register,
  checkOrder,
  system,
};
