const operators = ["dhl", "gls", "dpd"];
module.exports = function connections({
  app,
  env,
  read,
  write,
  demo,
  check,
  limit,
}) {
  const rates =
    demo && env.TEST_DB !== ":memory:"
      ? { DE: { dhl: 599, gls: 549, dpd: 579 } }
      : JSON.parse(env.LABEL_RATES_JSON || "{}");
  const current = () => ({
    enabled: ["paypal", "klarna", "creditcard", "sepa"],
    stripe: env.STRIPE_SECRET_KEY,
    signingSecret: env.STRIPE_WEBHOOK_SECRET,
    shipcloud: env.SHIPCLOUD_KEY,
    rates,
    ...read("commerce"),
    lastMethods:read("report-stripe").entries,
  });
  function register() {
    app.post("/admin/system/payments", limit(30), async (req, res) => {
      const enabled = ["paypal", "klarna", "creditcard", "sepa"].filter(
        (k) => req.body[k] === "on",
      );
      const options = enabled.includes("sepa")
        ? []
        : await require("./methods").available({ ...current(), enabled });
      check(
        enabled.includes("sepa") || options.length,
        "Mindestens eine nutzbare Zahlungsart auswählen.",
      );
      write("commerce", { ...read("commerce"), enabled });
      res.redirect("/admin/system?note=1#connections");
    });
    app.post("/admin/system/api", limit(30), async (req, res) => {
      const b = req.body,
        provider = b.provider;
      check(["stripe", "shipcloud"].includes(provider));
      const old = read("commerce");
      if (b.action === "remove") {
        write("commerce", {
          ...old,
          [provider]: "",
          ...(provider === "stripe"
            ? { signingSecret: "", enabled: ["sepa"] }
            : {}),
        });
        return res.redirect("/admin/system?note=1#connections");
      }
      const code = String(b.credential || "").trim() || current()[provider];
      const isStripe = provider === "stripe";
      check(
        code &&
          /^[\w.-]{5,256}$/.test(code) &&
          (!isStripe || code.startsWith(demo ? "sk_test_" : "sk_live_")),
        "API-Schlüssel und Shop-Modus prüfen",
      );
      let status = "error";
      try {
        let signingSecret =
          String(b.webhook || "").trim() ||
          (code === current().stripe ? current().signingSecret : "");
        let entries;
        if (isStripe) {
          const payments = require("./methods");
          entries = await payments.profile(code, true);
          if (b.autoWebhook === "on" && !signingSecret) {
            signingSecret = await payments.registerWebhook(
              code,
              res.locals.base,
            );
            if (!signingSecret)
              return res.redirect("/admin/system?result=existing#connections");
          }
          if (!/^whsec_[a-zA-Z0-9_]{8,256}$/.test(signingSecret || ""))
            throw Error("Webhook secret required");
        } else {
          const r = await fetch("https://api.shipcloud.io/v1/carriers", {
            headers: {
              Authorization:
                "Basic " + Buffer.from(code + ":").toString("base64"),
            },
            redirect: "error",
            signal: AbortSignal.timeout(9000),
          });
          if (!r.ok) throw Error("Shipcloud unavailable");
          entries = (await r.json())
            .filter(
              (x) =>
                operators.includes(x.name) &&
                x.services.includes("returns") &&
                x.package_types.includes("parcel"),
            )
            .map((x) => x.name);
        }
        const updated = read("commerce");
        if (isStripe) updated.signingSecret = signingSecret;
        if (b.credential?.trim()) updated[provider] = code;
        write("commerce", updated);
        write("report-" + provider, { at: Date.now(), entries });
        status = "ok";
      } catch {}
      res.redirect(
        "/admin/system?api=" + provider + "&result=" + status + "#connections",
      );
    });
    app.post("/admin/system/rates", (req, res) => {
      const { country } = req.body;
      check(
        typeof country === "string" &&
          Object.hasOwn(res.locals.countries, country),
      );
      const updated = { ...current().rates },
        fees = {};
      for (const k of operators) {
        const value = req.body[k];
        if (!value) continue;
        check(/^\d{1,3}([.,]\d{1,2})?$/.test(value), "Ungültiger Preis");
        const fee = Math.round(Number(value.replace(",", ".")) * 100);
        check(fee > 0 && fee < 100000, "Ungültiger Preis");
        fees[k] = fee;
      }
      if (Object.keys(fees).length) updated[country] = fees;
      else delete updated[country];
      write("commerce", { ...read("commerce"), rates: updated });
      res.redirect("/admin/system?note=1&country=" + country + "#rates");
    });
  }
  function view(req, res) {
    const c = current(),
      code = req.query.country;
    return {
      stripeSetup: !c.stripe ? "Stripe Secret Key fehlt." : !c.signingSecret ? "Das Webhook-Signaturgeheimnis fehlt." : "",
      stripeEvents: require("./methods").events,
      checkoutEnabled: c.enabled,
      reports: {
        stripe: read("report-stripe"),
        shipcloud: read("report-shipcloud"),
      },
      connected: {
        stripe: !!c.stripe && !!c.signingSecret,
        shipcloud: !!c.shipcloud,
      },
      operators,
      rates: c.rates,
      rateCountry:
        typeof code === "string" && Object.hasOwn(res.locals.countries, code)
          ? code
          : "DE",
      apiResult: req.query.result,
      customLabels: !!env.TRADE_LABEL_URL,
    };
  }
  return { current, register, view };
};
