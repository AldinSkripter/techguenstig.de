const assert = require("node:assert/strict");
module.exports = async function testStore(page) {
  const illustrations = require("./illustrations");
  for (const item of illustrations.catalog) {
    for (const [storage, colors] of Object.entries(item.options)) {
      for (const [color, hex] of Object.entries(colors)) {
        const result = illustrations.match({ ...item, storage, color });
        assert.equal(
          result.photo,
          "/illustrations/" + item.slug + "/" + hex.slice(1) + ".svg",
        );
        assert.equal(result.gallery.length, 1);
      }
    }
  }
  const headers = { Origin: process.env.BASE_URL };
  const post = (path, form) =>
    page.request.post("/admin/system/" + path, {
      headers,
      form,
      maxRedirects: 0,
    });
  for (const [provider, credential] of [
    ["stripe", "sk_test_sample"],
    ["shipcloud", "fake_test"],
  ]) {
    const r = await post("api", {
      provider,
      credential,
      ...(provider === "stripe" ? { webhook: "whsec_samplecredential" } : {}),
    });
    assert.equal(r.status(), 302);
    assert(
      !(await (await page.request.get("/admin/system")).text()).includes(
        "whsec_samplecredential",
      ),
    );
    assert(r.headers().location.includes("result=ok"));
    assert(
      !(await (await page.request.get("/admin/system")).text()).includes(
        credential,
      ),
    );
  }
  assert.equal(
    (
      await post("api", { provider: "stripe", credential: "sk_live_invalid" })
    ).status(),
    400,
  );
  assert.equal(
    (
      await post("rates", { country: "AT", dhl: "7,45", gls: "", dpd: "" })
    ).status(),
    302,
  );
  const prices = await (await page.request.get("/verkaufen/versand/AT")).json();
  assert.equal(prices.length, 1);
  assert(prices[0].includes("7,45"));
  await page.goto("/admin?tab=stock&edit=1");
  assert.equal(
    await page
      .locator("#photoFiles,[name=photo],[name=gallery],[name=imageMode]")
      .count(),
    0,
  );
  await page.waitForSelector(".stockPreview img");
  await page.click('form[action="/admin/item"] button[type=submit]');
  await page.goto("/p/1");
  assert.equal(await page.locator(".thumbs button").count(), 2);
  await page.locator(".thumbs button").last().click();
  await page.click(".enlarge");
  assert(await page.isVisible("#zoom"));
  const src = await page.getAttribute("#zoom>img", "src");
  assert(
    new URL(src, process.env.BASE_URL).pathname.startsWith("/illustrations/"),
  );
  await page.keyboard.press("ArrowLeft");
  assert.notEqual(await page.getAttribute("#zoom>img", "src"), src);
  await page.keyboard.press("Escape");
  await page.goto("/admin?tab=stock");
  const stock = page.locator('form[action="/admin/item"]');
  await stock.locator("[name=brand]").fill("Apple");
  for (const [name, size, color] of [
    ["iPhone 11 Pro", "512 GB", "Nachtgrün"],
    ["iPhone 12 mini", "64 GB", "Violett"],
    ["SE 1", "16 GB", "Roségold"],
    ["iPhone SE 2", "128 GB", "Schwarz"],
    ["SE 3", "256 GB", "Mitternacht"],
  ]) {
    await stock.locator("[name=name]").fill(name);
    await stock.locator("[name=storage]").fill(size);
    await page.getByRole("button", { name: color, exact: true }).click();
    const src = await page
      .locator(".stockPreview img")
      .first()
      .getAttribute("src");
    const response = await page.request.get(src);
    assert.equal(response.status(), 200);
    assert.equal(
      (await response.text()).includes('cy="366"'),
      name.includes("SE"),
    );
  }
  for (const [name, value] of Object.entries({
    brand: "Apple",
    name: "iPhone 15",
    storage: "128 GB",
    sku: "IMAGETEST",
    grade: "Sehr gut",
    battery: "93",
    price: "349",
    description: "Leichte Kratzer",
  })) {
    await stock.locator("[name=" + name + "]").fill(value);
  }
  await page.getByRole("button", { name: "Rosé", exact: true }).click();
  const picture = page.locator(".stockPreview img").first();
  await page.waitForFunction(
    () => document.querySelector(".stockPreview img").naturalWidth > 0,
  );
  assert((await picture.getAttribute("src")).endsWith("/f3bdc8.svg"));
  await page.getByRole("button", { name: "Schwarz", exact: true }).click();
  assert((await picture.getAttribute("src")).endsWith("/272932.svg"));
  await stock.locator("[name=active]").check();
  await stock.locator("button[type=submit]").click();
  await page.waitForSelector("article:has-text('IMAGETEST')");
  const edit = await page
    .locator("article:has-text('IMAGETEST') a")
    .getAttribute("href");
  await page.goto("/p/" + edit.split("edit=")[1]);
  assert(
    (await page.getAttribute("#productImage", "src")).endsWith("/272932.svg"),
  );
  assert.equal(await page.locator(".thumbs button").count(), 2);
  assert(await page.isVisible(".illustrationNote"));
  assert.equal(
    (
      await page.request.get("/illustrations/apple-iphone-15/123456.svg")
    ).status(),
    404,
  );
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 800 });
    if (width < 980) await page.click("#menuToggle");
    await page.click('header a[href="/smartphones"]:visible');
    await page.waitForURL("**/smartphones");
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    assert(await page.isVisible(".catalogTitle"));
    assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (width < 980) await page.click("#menuToggle");
    await page.getByRole("navigation").locator('a[href="/"]').first().waitFor();
    await page
      .locator("header")
      .getByText("Startseite", { exact: true })
      .filter({ visible: true })
      .click();
    await page.waitForURL(process.env.BASE_URL + "/");
    assert.equal(await page.evaluate(() => window.scrollY), 0);
  }
  await page.goto("/admin/system");
  assert(
    await page
      .locator(".feeGrid img")
      .evaluateAll(
        (imgs) => imgs.length === 3 && imgs.every((i) => i.naturalWidth > 0),
      ),
  );
};
