const assert = require("node:assert/strict");
module.exports = async function testStore(page) {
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
  await page.setInputFiles("#photoFiles", [
    "public/16-teal.png",
    "public/15-black.png",
  ]);
  await page.waitForSelector("#photoPreview img:nth-child(2)");
  await page.click('form[action="/admin/item"] button');
  await page.goto("/p/1");
  assert.equal(await page.locator(".thumbs button").count(), 2);
  await page.locator(".thumbs button").last().click();
  await page.click(".enlarge");
  assert(await page.isVisible("#zoom"));
  const src = await page.getAttribute("#zoom>img", "src");
  assert(new URL(src, process.env.BASE_URL).pathname.startsWith("/photos/"));
  await page.keyboard.press("ArrowLeft");
  assert.notEqual(await page.getAttribute("#zoom>img", "src"), src);
  await page.keyboard.press("Escape");
  await page.goto("/admin/system");
  assert(
    await page
      .locator(".feeGrid img")
      .evaluateAll(
        (imgs) => imgs.length === 3 && imgs.every((i) => i.naturalWidth > 0),
      ),
  );
};
