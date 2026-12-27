const assert = require("node:assert/strict");
module.exports = async function testTrade(page) {
  const { offer } = require("./trade");
  for (let i = 100; i < 500000; i += 7)
    for (let k = 0; k < 4; k++) {
      const n = offer(i, k);
      assert(n * 100 >= i * 70 && n * 100 <= i * 75);
    }
  const headers = { Origin: process.env.BASE_URL };
  const post = async (path, form, code = 302) => {
    const r = await page.request.post(path, { headers, form, maxRedirects: 0 });
    assert.equal(r.status(), code, path + " " + (await r.text()).slice(0, 100));
    return r.headers().location;
  };
  await post(
    "/admin/ankauf/preis",
    {
      model: "Test",
      storage: "32 GB",
      source: "old",
      price0: "299",
      price1: "199",
      price2: "100",
      observedAt: "2000-01-01",
    },
    400,
  );
  await page.goto("/verkaufen");
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
  if (process.env.PREVIEW)
    await page.screenshot({ path: "data/new-mobile.png" });

  for (const brand of [
    "Xiaomi",
    "Redmi",
    "POCO",
    "Google",
    "OnePlus",
    "HONOR",
  ]) {
    await page.click('[data-make="' + brand + '"]');
    assert((await page.locator("#models button").count()) > 0);
    assert(
      (await page.locator("#models small").allTextContents()).every(
        (name) => name === brand,
      ),
    );
  }
  await page.click("[data-make=Alle]");
  await page.fill("#modelSearch", "xiaomi redmi note 17 pro max");
  await page.locator("#models button").first().click();
  assert.equal(await page.innerText("#chosen"), "Redmi Note 17 Pro Max 5G");
  await page.getByRole("button", { name: "Cloud Blush" }).click();
  const answer = async (name, value) =>
    page
      .locator('#assessment [name="' + name + '"][value="' + value + '"]')
      .check();
  for (const [k, v] of Object.entries({
    grade: "Wie neu",
    battery: "80–89 %",
    unlocked: "yes",
    functional: "yes",
    safe: "yes",
  }))
    await answer(k, v);
  await page.waitForSelector("#seller:visible");
  assert((await page.innerText("#quoteMessage")).includes("Sehr gut"));
  assert.equal(await page.innerText("#completed"), "5 von 5");
  await answer("safe", "no");
  assert(await page.isHidden("#seller"));
  assert(
    (await page.innerText("#conditionNotice")).includes("nicht versenden"),
  );
  await page.click("#backModels");
  assert.equal(await page.locator("#assessment input:checked").count(), 0);
  await page.fill("#modelSearch", "samsng galaxy s26 ultra");
  await page.locator("#models button").first().click();
  assert.equal(await page.innerText("#chosen"), "Samsung Galaxy S26 Ultra");
  await page.click("#backModels");
  await page.fill("#modelSearch", "iphnoe 16");
  await page
    .locator("#models button")
    .filter({ hasText: /iPhone 16$/ })
    .first()
    .click();
  await page.getByRole("button", { name: "256 GB" }).click();
  await page.getByRole("button", { name: "Blaugrün" }).click();
  if (process.env.PREVIEW)
    await page.screenshot({ path: "data/new-options.png" });
  await answer("grade", "Neu & versiegelt");
  assert(await page.isHidden(".capacity"));
  await answer("seal", "yes");
  assert(await page.isHidden("#seller"));
  await answer("intact", "yes");
  await page.waitForSelector("#seller:visible");
  assert.equal(await page.innerText("#completed"), "3 von 3");
  assert((await page.innerText("#quoteMessage")).includes("Neu & versiegelt"));
  assert.equal(await page.locator("#sell [name=amount]").inputValue(), "45750");
  await answer("grade", "Wie neu");
  assert(await page.isHidden("#seller"));
  assert(await page.isVisible(".capacity"));
  const values = {
    sku: "apple iphone 16|256 gb",
    grade: "Wie neu",
    battery: "90–100 %",
    functional: "yes",
    safe: "yes",
    unlocked: "yes",
  };
  for (const [k, v] of Object.entries(values))
    if (k !== "sku")
      await page
        .locator('#assessment [name="' + k + '"][value="' + v + '"]')
        .check();
  await page.waitForSelector("#seller:visible");
  assert((await page.innerText("#estimate")).includes("457,50"));
  const form = {
    ...values,
    amount: "45750",
    stamp: await page.inputValue("[name=stamp]"),
    owner: "yes",
    terms: "yes",
    name: "Max Test",
    email: "max@example.org",
    street: "Weg 1",
    zip: "10115",
    city: "Berlin",
    country: "DE",
    color: "Blaugrün",
  };
  await post("/verkaufen", { ...form, amount: "99999" }, 400);
  await post("/verkaufen", { ...form, safe: "no" }, 400);
  for (const reject of [true, false]) {
    const path = await post("/verkaufen", form),
      admin = "/admin" + path;
    await page.goto(path);
    assert((await page.innerText("main")).includes("Angefragt"));
    await post(admin, {
      version: "0",
      action: "label",
      label: "https://example.org/label",
    });
    await post(path, { version: "1", action: "sent", tracking: "DE12345" });
    await post(admin, { version: "2", action: "received" });
    await post(admin, {
      version: "3",
      action: "inspect",
      grade: "Gut",
      reason: "Abrieb",
    });
    await page.goto(path);
    assert((await page.innerText("main")).includes("341,60"));
    await post(path, { version: "4", action: reject ? "reject" : "accept" });
    await post(path, { version: "4", action: "accept" }, 400);
    if (reject)
      await post(admin, { version: "5", action: "return", tracking: "DE232" });
    else {
      await post(path, { version: "5", action: "bank", iban: "DE00" }, 400);
      await post(path, {
        version: "5",
        action: "bank",
        iban: "DE89370400440532013000",
      });
      await page.goto(admin + "/bank");
      assert((await page.innerText("main")).includes("DE89370400440532013000"));
      await post(admin, { version: "6", action: "paid", receipt: "TEST" });
      await post(admin, { version: "6", action: "paid", receipt: "TEST" }, 400);
    }
  }
  await post("/verkaufen", { ...form, color: "Unbekannt" }, 400);
  const order = await post("/verkaufen", form);
  await page.goto(order);
  assert.equal(await page.locator(".carriers form").count(), 3);
  await post(order + "/label", { version: "0", carrier: "gls", fee: "1" }, 400);
  await post(
    order + "/label",
    { version: "0", carrier: "gls", fee: "549" },
    303,
  );
  await page.goto(order);
  await page.reload();
  assert.equal(global.shipments, 1);
  assert((await page.innerText("main")).includes("Versandbereit"));
  await page.goto("/admin/ankauf");
  await page.locator("summary").first().click();
  await page.fill("input[list=referenceModels]", "Xiaomi 18 Pro");
  assert.equal(await page.locator("#referenceSizes option").count(), 2);
  await page.fill("#refSearch", "Redmi Note 17 Pro Max 5G");
  assert.equal(await page.locator("[data-reference]:visible").count(), 2);
  assert((await page.innerText("main")).includes("Ausgezahlt"));
  await page.goto("/admin?tab=stock");
  assert((await page.innerText("main")).includes("ANK-2"));
  await post("/admin/ankauf/preis", {
    model: "Apple iPhone 16",
    storage: "256 GB",
    source: "OVP test",
    observedAt: new Date().toISOString(),
    price0: "610",
    price1: "549",
    price2: "488",
    price3: "700",
  });
  const boxed = {
    sku: values.sku,
    grade: "Neu & versiegelt",
    seal: "yes",
    intact: "yes",
  };
  await post("/bewerten", { ...boxed, intact: "no" }, 400);
  const quote = await (
    await page.request.post("/bewerten", { headers, form: boxed })
  ).json();
  assert.equal(quote.amount, 52500);
  const rates = { cut0: "25", cut1: "27,5", cut2: "30", cut3: "28,5" };
  await post("/admin/ankauf/rates", { ...rates, cut3: "31" }, 400);
  await page.goto("/admin/ankauf");
  await page.fill("#abschlag [name=cut3]", "28,5");
  assert((await page.innerText("#abschlag output")).includes("357,50"));
  await page.click("#abschlag button");
  await page.waitForSelector("#abschlag [role=status]");
  assert.equal(await page.inputValue("[name=cut3]"), "28,5");
  assert.equal(
    (
      await (
        await page.request.post("/bewerten", { headers, form: boxed })
      ).json()
    ).amount,
    50050,
  );
  await post("/admin/ankauf/rates", { ...rates, cut3: "25" }, 303);
  const { battery, functional, unlocked, safe, ...seller } = form;
  const path = await post("/verkaufen", {
    ...seller,
    ...boxed,
    amount: quote.amount,
    stamp: quote.stamp,
  });
  await post("/admin" + path, {
    version: "0",
    action: "label",
    label: "https://example.org/label",
  });
  await page.goto(path);
  assert(
    (await page.innerText("main")).includes(
      "Originalverpackung geschlossen lassen",
    ),
  );
  assert((await page.innerText("main")).includes("Neu & versiegelt"));
};
module.exports.services = async function () {
  const original = global.fetch;
  const t = {
    token: "internal-only",
    data: { name: "Demo", amount: 12000 },
    state: "Angefragt",
  };
  const env = {
    TEST_DB: ":memory:",
    TRADE_LABEL_URL: "https://example.org/label",
    TRADE_LABEL_TOKEN: "mock",
    TRADE_AUTO_PAY: "yes",
    TRADE_PAYOUT_URL: "https://example.org/pay",
    TRADE_PAYOUT_TOKEN: "mock",
  };
  let paid = 0,
    keys = [],
    calls = 0;
  const api = require("./trade-services")({
    demo: true,
    env,
    load: () => t,
    change: (t, state) => (t.state = state),
    paid: () => {
      paid++;
      t.state = "Ausgezahlt";
    },
    all: () => [],
    check: assert,
    str: (s) => s,
  });
  try {
    global.fetch = async (url, options) => {
      const { reference } = JSON.parse(options.body);
      assert(!options.body.includes(t.token));
      if (url.pathname === "/label")
        return Response.json({
          status: "ready",
          labelUrl: "https://example.org/pdf",
          reference,
        });
      keys.push(options.headers["Idempotency-Key"]);
      return Response.json({
        reference,
        status: "settled",
        currency: "EUR",
        amountCents: ++calls === 1 ? 10 : 12000,
        transactionId: "test",
      });
    };
    await api.processOne(t.token);
    assert.equal(t.state, "Versandbereit");
    t.state = "Auszahlung läuft";
    await api.processOne(t.token, () => "test");
    assert.equal(paid, 0);
    await api.processOne(t.token, () => "test");
    assert.equal(paid, 1);
    assert.equal(keys[0], keys[1]);
  } finally {
    global.fetch = original;
  }
};
