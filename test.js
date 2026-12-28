const assert = require("node:assert/strict");
Object.assign(process.env, {
  PORT: "3350",
  BASE_URL: "http://localhost:3350",
  SHOP_MODE: "demo",
  TEST_DB: ":memory:",
  ADMIN_EMAIL: "admin@example.org",
  ADMIN_PASSWORD: "test-only-password",
  STRIPE_SECRET_KEY: "sk_test_mock",
  STRIPE_WEBHOOK_SECRET: "whsec_mocksecret",
  SHIPCLOUD_KEY: "mock",
  LABEL_RATES_JSON: '{"DE":{"dhl":599,"gls":549,"dpd":579}}',
  TRADE_LABEL_URL: "",
  TRADE_PRICE_URL: "",
});
let payload;
global.fetch = async (url, options) => {
  if (url.endsWith("/v1/carriers"))
    return Response.json(
      ["dhl", "gls", "dpd"].map((name) => ({
        name,
        services: ["returns"],
        package_types: ["parcel"],
      })),
    );
  if (url.endsWith("/v1/shipments")) {
    const body = JSON.parse(options.body);
    assert.equal(body.carrier, "gls");
    assert.equal(body.from.street_no, "1");
    assert.equal(body.service, "returns");
    global.shipments = (global.shipments || 0) + 1;
    return Response.json({
      label_url: "https://example.org/label.pdf",
      id: "s1",
      carrier_tracking_no: "123",
    });
  }
  throw Error("Unexpected request");
};
const payments = require("./methods");
const webhooks = payments.client(process.env.STRIPE_SECRET_KEY).webhooks;
const sessions = new Map();
payments.client = () => ({
  webhooks,
  webhookEndpoints: {
    list: async function* () {},
    create: async (params) => {
      assert.equal(params.url, "https://shop.invalid/hook/stripe");
      assert(params.enabled_events.includes("checkout.session.completed"));
      return { secret: "whsec_generated_test" };
    },
  },
  paymentMethodConfigurations: {
    list: async () => ({
      data: [
        {
          is_default: true,
          active: true,
          card: { available: true },
          paypal: { available: true },
          klarna: { available: true },
        },
      ],
    }),
  },
  checkout: {
    sessions: {
      create: async (data) => {
        payload = data;
        const id = "cs_test_" + sessions.size;
        const amount_total = data.line_items.reduce(
          (sum, l) => sum + l.price_data.unit_amount,
          0,
        );
        sessions.set(id, {
          ...data,
          id,
          currency: "eur",
          amount_total,
          status: "complete",
          payment_status: "paid",
          payment_intent: {
            status: "succeeded",
            amount_received: amount_total,
            currency: "eur",
          },
        });
        return { id, status: "open", url: "https://checkout.stripe.com/test" };
      },
      retrieve: async (id) => sessions.get(id),
    },
  },
});
const accounts = require("./account-test");
let server;
const { chromium } = require("playwright");
(async () => {
  await accounts.start();
  server = require("./server");
  let browser = await chromium.launch({ channel: "msedge" });
  try {
    const page = await browser.newPage({
      baseURL: process.env.BASE_URL,
      viewport: { width: 1360, height: 890 },
    });
    page.setDefaultTimeout(4000);
    page.on("pageerror", console.error);
    const headers = { Origin: process.env.BASE_URL };
    assert.equal(
      (await page.request.post("/order", { headers, form: {} })).status(),
      401,
    );
    await page.request.post("/cart", { headers, form: { id: "1" } });
    await page.goto("/cart");
    assert(await page.isVisible(".checkoutGate"));
    for (const width of [375, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      for (const path of ["/cart", "/konto", "/konto/verify"]) {
        await page.goto(path);
        assert(
          await page.evaluate(() => document.body.scrollWidth <= innerWidth),
        );
        const photo = page.locator(
          path === "/cart"
            ? ".bagPhoto img"
            : width < 740
              ? ".miniReturn img"
              : ".heroDevice",
        );
        assert(await photo.isVisible());
        assert(await photo.evaluate((img) => img.naturalWidth > 0));
      }
    }
    await page.goto("/cart");
    assert.equal(await page.locator('form[action="/order"]').count(), 0);
    await page.request.post("/cart", {
      headers,
      form: { id: "1", remove: "1" },
    });
    assert.equal(
      await payments.registerWebhook("sk_test_mock", "https://shop.invalid"),
      "whsec_generated_test",
    );
    await accounts.register(page);
    if (process.env.PREVIEW) await page.screenshot({ path: "data/shop.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    if (process.env.PREVIEW) await page.screenshot({ path: "data/mobile.png" });
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.equal(
      await page.getAttribute(".credit", "href"),
      "https://jdaxis.de",
    );
    await page.goto("/versand");
    assert.equal(await page.locator(".destinations div").count(), 27);
    await page.goto("/");
    await page.locator(".saveDevice").first().click();
    await page.reload();
    await page.click("#savedOnly");
    assert.equal(await page.locator(".device:visible").count(), 1);
    await page.click("#savedOnly");
    await page.locator(".compareLabel input").nth(0).check();
    await page.locator(".compareLabel input").nth(1).check();
    await page.click("#compare");
    assert.equal(await page.locator(".comparegrid a").count(), 2);
    await page.keyboard.press("Escape");
    await page.selectOption("#sort", "battery");
    if (process.env.PREVIEW) {
      await page.locator(".payments").scrollIntoViewIfNeeded();
      await page.evaluate(() =>
        document
          .querySelector(".payments")
          .scrollIntoView({ behavior: "instant" }),
      );
      await page.screenshot({ path: "data/shop-mobile.png" });
    }
    await page.locator(".card").first().click();
    await page.click("article button");
    const fill = async (o) => {
      for (let [k, v] of Object.entries(o))
        await page.fill("[name=" + k + "]", v);
    };
    const customer = {
      first: "Lisa",
      last: "Test",
      email: "a@example.org",
      street: "Test 1",
      zip: "12345",
      city: "Berlin",
    };
    assert.equal(await page.locator("select[name=country] option").count(), 27);
    assert((await page.innerText("output")).includes("619,00"));
    assert.equal(await page.locator(".klarna").count(), 1);
    await page.selectOption("[name=country]", "NL");
    await page.waitForSelector(".klarna");
    await page.waitForSelector(".paypal");
    assert((await page.innerText("output")).includes("628,90"));
    const { email, ...address } = customer;
    await page.check("[value=sepa]");
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    await fill({ ...address, zip: "1012 AB", city: "Amsterdam" });
    const form = await page
      .locator('form[action="/order"]')
      .evaluate((f) => Object.fromEntries(new FormData(f)));
    assert.equal(
      (
        await page.request.post("/order", {
          headers,
          form: { ...form, method: "invalid" },
        })
      ).status(),
      400,
    );
    assert.equal(
      (
        await page.request.post("/order", {
          headers,
          form: { ...form, email: "other@example.org" },
        })
      ).status(),
      400,
    );
    await page.check("[type=checkbox]");
    await page.click('form[action="/order"] button');
    await page.waitForURL("**/r/*", { timeout: 3000 });
    const order = page.url();
    await accounts.checkOrder(page);
    assert((await page.innerText("main")).includes("Niederlande"));
    const { data, width, height } = require("pngjs").PNG.sync.read(
      Buffer.from(
        (
          await page.locator('main img[alt="SEPA QR-Code"]').getAttribute("src")
        ).split(",")[1],
        "base64",
      ),
    );
    assert(require("jsqr")(data, width, height).data.includes("EUR628.90"));
    assert(
      (await (await page.request.get(order.replace("/r/", "/pdf/"))).body())
        .toString()
        .startsWith("%PDF"),
    );
    assert.equal((await page.request.get("/p/1")).status(), 400);
    assert((await page.innerText(".credit")).includes("JDAxis"));
    await page.click(".admin-entry");
    assert.equal(await page.locator("header,footer").count(), 0);
    await page.click("#reveal");
    assert.equal(await page.getAttribute("[name=password]", "type"), "text");
    await page.click("#reveal");
    await fill({
      email: "wrong@example.org",
      password: process.env.ADMIN_PASSWORD,
    });
    await page.click("main button[type=submit]");
    await page.waitForSelector("[role=alert]");
    await fill({ email: process.env.ADMIN_EMAIL, password: "wrong" });
    await page.click("main button[type=submit]");
    await page.waitForSelector("[role=alert]");
    await fill({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
    });
    await page.click("main button[type=submit]");
    await page.waitForSelector('form[action="/admin/logout"]');
    await accounts.system(page);
    const configure = (form) =>
      page.request.post("/admin/system/payments", {
        headers,
        form,
        maxRedirects: 0,
      });
    assert.equal((await configure({ sepa: "on" })).status(), 302);
    assert(
      !(await (await page.request.get("/cart/methods")).text()).includes(
        'value="paypal"',
      ),
    );
    assert.equal(
      (
        await configure({
          sepa: "on",
          paypal: "on",
          klarna: "on",
          creditcard: "on",
        })
      ).status(),
      302,
    );
    await page.goto("/admin?tab=stock");
    await page.waitForSelector("[name=sku]", { timeout: 3000 });
    await page.goto("/admin?tab=settings");
    await page.waitForSelector("[name=iban]", { timeout: 3000 });
    await page.goto("/admin?tab=issue");
    await fill({
      ...customer,
      delivery: "2026-12-10",
      line0: "Display",
      price0: "99,50",
    });
    await page.selectOption("[name=country]", "HR");
    await fill({ city: "Zagreb", zip: "10000" });
    page.on("dialog", (d) => d.accept());
    await page.click("main form.panel button");
    await page.waitForURL("**/r/*", { timeout: 3000 });
    assert((await page.innerText("main")).includes("99,50"));
    const pay = await page.request.post(page.url().replace("/r/", "/pay/"), {
      headers: { Origin: process.env.BASE_URL },
      maxRedirects: 0,
    });
    assert.equal(pay.status(), 303);
    assert(payload.payment_method_types.includes("klarna"));
    assert(payload.payment_method_types.includes("card"));
    assert.equal(sessions.get("cs_test_0").amount_total, 9950);
    const eventBody = JSON.stringify({
      type: "checkout.session.completed",
      livemode: false,
      data: { object: { id: "cs_test_0" } },
    });
    const hook = (signature) =>
      page.request.post("/hook/stripe", {
        data: eventBody,
        headers: {
          "Content-Type": "application/json",
          "stripe-signature": signature,
        },
      });
    assert.equal((await hook("bad")).status(), 400);
    const sig = webhooks.generateTestHeaderString({
      payload: eventBody,
      secret: process.env.STRIPE_WEBHOOK_SECRET,
    });
    assert.equal((await hook(sig)).status(), 200);
    assert.equal((await hook(sig)).status(), 200);
    await page.reload();
    assert((await page.innerText("main")).includes("bezahlt"));
    await page.goto("/admin");
    await page.locator("summary").last().click();
    await page.locator("[value=storniert]").last().click();
    assert.equal((await page.request.get("/p/1")).status(), 200);
    await require("./trade-test")(page);
    await require("./trade-test").services();
    await require("./store-test")(page);
    await page.request.post("/cart", { headers, form: { id: "1" } });
    await page.goto("/cart");
    const checkout = await page
      .locator('form[action="/order"]')
      .evaluate((f) => Object.fromEntries(new FormData(f)));
    const onlineOrder = await page.request.post("/order", {
      headers,
      form: { ...checkout, ...customer, method: "paypal" },
      maxRedirects: 0,
    });
    assert.equal(onlineOrder.status(), 303);
    assert.equal(
      onlineOrder.headers().location,
      "https://checkout.stripe.com/test",
    );
    assert.deepEqual(payload.payment_method_types, ["paypal"]);
    Object.assign(sessions.get("cs_test_2"), {
      status: "expired",
      payment_status: "unpaid",
    });
    await page.goto(payload.success_url);
    assert.equal(await page.locator('img[alt="SEPA QR-Code"]').count(), 0);
    assert(await page.isVisible('form[action^="/pay/"]'));
    const onlinePDF = await (
      await page.request.get(payload.success_url.replace("/r/", "/pdf/"))
    ).body();
    assert(onlinePDF.toString().startsWith("%PDF"));
    assert(!onlinePDF.includes("/Subtype /Image"));
    await accounts.finalChecks(page);
    console.log("OK");
  } finally {
    await browser.close();
  }
})().finally(() => {
  server?.close();
  accounts.close();
});
