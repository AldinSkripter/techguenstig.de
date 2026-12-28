// Exercise a clean live-mode shop without contacting a production endpoint.
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { chromium } = require("playwright");
const indicative = require("./estimate");
for (const [model, device] of Object.entries(require("./devices.json"))) {
  let last = 0;
  for (const storage of Object.keys(device.options).sort(
    (a, b) =>
      parseInt(a) * (a.includes("TB") ? 1024 : 1) -
      parseInt(b) * (b.includes("TB") ? 1024 : 1),
  )) {
    const { prices } = indicative({ model, storage });
    assert(prices.every((p) => Number.isSafeInteger(p) && p > 0));
    assert(
      prices[3] > prices[0] && prices[0] > prices[1] && prices[1] > prices[2],
    );
    assert(prices[0] > last);
    last = prices[0];
  }
}
const origin = "https://shop.invalid";
Object.assign(process.env, {
  PORT: "3351",
  HOST: "127.0.0.1",
  SHOP_MODE: "live",
  BASE_URL: origin,
  TEST_DB: ":memory:",
  ADMIN_EMAIL: "staff@example.org",
  ADMIN_PASSWORD: randomBytes(24).toString("hex"),
  TRADE_BANK_KEY: randomBytes(32).toString("hex"),
  SMTP_URL: "",
  TRADE_PRICE_URL: "",
  TRADE_PAYOUT_URL: "",
  TRADE_LABEL_URL: "",
  STRIPE_SECRET_KEY: "",
  SHIPCLOUD_KEY: "",
  TRADE_AUTO_PAY: "no",
});
const server = require("./server");
(async () => {
  const browser = await chromium.launch({ channel: "msedge" });
  try {
    const baseURL = "http://127.0.0.1:3351";
    const page = await browser.newPage({
      baseURL,
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(5000);
    await page.route("**/*", async (route) => {
      if (
        !route
          .request()
          .url()
          .startsWith(baseURL + "/")
      )
        return route.abort();
      if (route.request().method() === "POST")
        return route.fulfill({
          response: await route.fetch({
            maxRedirects: 0,
            headers: { ...route.request().headers(), origin },
          }),
        });
      return route.continue();
    });
    await page.goto("/");
    const logos = page.locator(".inactivePayments img");
    assert.equal(await logos.count(), 4);
    assert(
      await logos.evaluateAll((images) =>
        images.every((img) => img.naturalWidth > 0),
      ),
    );
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert(
      !(await (await page.request.get("/cart/methods")).text()).includes(
        'value="paypal"',
      ),
    );
    await page.goto("/verkaufen");
    assert.equal(
      JSON.parse(await page.textContent("#catalog")).length,
      Object.keys(require("./devices.json")).length,
    );
    await page.fill("#modelSearch", "iphone 16");
    await page
      .locator("#models button")
      .filter({ hasText: /iPhone 16$/ })
      .first()
      .click();
    await page.getByRole("button", { name: "256 GB" }).click();
    await page.getByRole("button", { name: "Blaugrün" }).click();
    for (const selector of [
      '[name=grade][value="Neu & versiegelt"]',
      "[name=seal]",
      "[name=intact]",
    ])
      await page.check(selector);
    await page.waitForSelector("#seller:visible");
    const estimate = await page.innerText("#estimate");
    assert.match(estimate, /^\d+,\d\d\s€$/);
    assert(
      (await page.innerText("#quoteMessage")).includes(
        "Unverbindliche Schätzung",
      ),
    );
    assert(await page.isDisabled("[name=street]"));
    await page.fill("#seller [name=name]", "Test Person");
    await page.fill("#seller [name=email]", "test@example.org");
    await page.check("[name=terms]");
    await page.check("[name=owner]");
    await page.click("#seller button");
    await page.waitForURL("**/ankauf/*");
    const path = new URL(page.url()).pathname;
    assert((await page.innerText("main")).includes("Preisanfrage"));
    assert((await page.innerText("main")).includes("Richtwert"));
    const headers = { Origin: origin };
    async function post(url, form, status = 302) {
      const res = await page.request.post(url, {
        headers,
        form,
        maxRedirects: 0,
      });
      assert.equal(res.status(), status, url);
      return res;
    }
    const login = await post("/login", {
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    headers.Cookie = login.headers()["set-cookie"].split(";")[0];
    const admin = "/admin" + path;
    await post(
      admin,
      { version: "0", action: "label", label: "https://example.org" },
      400,
    );
    await post("/admin/settings", {
      company: "Test",
      street: "Test 1",
      city: "Berlin",
      email: "staff@example.org",
      tax: "Test",
      iban: "DE89370400440532013000",
      impressum: "Test",
      datenschutz: "Test",
      widerruf: "Test",
      agb: "Test",
      delivery: "2 Tage",
      euDelivery: "4 Tage",
      euFee: "9.90",
    });
    await post(admin, { version: "0", action: "quote" }, 400);
    const used = {
      sku: "apple iphone 16|256 gb",
      grade: "Wie neu",
      battery: "80–89 %",
      functional: "yes",
      unlocked: "yes",
      safe: "yes",
    };
    const q = await (await post("/bewerten", used, 200)).json();
    assert.equal(q.grade, "Sehr gut");
    assert(q.amount > 0 && q.inquiry);
    const form = {
      ...used,
      inquiry: "yes",
      owner: "yes",
      terms: "yes",
      name: "Test Person",
      email: "test@example.org",
      color: "Blaugrün",
    };
    await post("/verkaufen", { ...form, amount: q.amount + 1 }, 400);
    const pending = await post("/verkaufen", { ...form, amount: q.amount });
    const second = pending.headers().location;
    await post("/admin" + second, { action: "approveEstimate", version: "0" });
    assert(
      (await (await page.request.get(second)).text()).includes("Preisangebot"),
    );
    await post("/admin/ankauf/preis", {
      model: "Apple iPhone 16",
      storage: "256 GB",
      source: "Fixture",
      observedAt: new Date().toISOString(),
      price0: "600",
      price1: "550",
      price2: "500",
      price3: "700",
    });
    await post(admin, { version: "0", action: "quote" });
    await page.reload();
    assert((await page.innerText("main")).includes("525,00"));
    await post(path, {
      version: "1",
      action: "confirmPrice",
      terms: "yes",
      country: "DE",
      zip: "10115",
      street: "Test 1",
      city: "Berlin",
    });
    await page.reload();
    assert((await page.innerText("main")).includes("Angefragt"));
    const result = await post(
      "/bewerten",
      {
        sku: "apple iphone 16|256 gb",
        grade: "Wie neu",
        battery: "90–100 %",
        unlocked: "yes",
        functional: "yes",
        safe: "yes",
      },
      200,
    );
    assert.equal((await result.json()).amount, 45000);
    console.log("Live trade OK");
  } finally {
    await browser.close();
  }
})().finally(() => server.close());
