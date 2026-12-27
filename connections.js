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
    mollie: env.MOLLIE_KEY,
    shipcloud: env.SHIPCLOUD_KEY,
    rates,
    ...read("commerce"),
  });
  function register() {
    app.post("/admin/system/payments", limit(30), (req, res) => {
      const enabled = ["paypal", "klarna", "creditcard", "sepa"].filter(
        (k) => req.body[k] === "on",
      );
      check(
        enabled.includes("sepa") || (enabled.length && current().mollie),
        "Mindestens eine nutzbare Zahlungsart auswählen.",
      );
      write("commerce", { ...read("commerce"), enabled });
      res.redirect("/admin/system?note=1#connections");
    });
    app.post("/admin/system/api", limit(30), async (req, res) => {
      const b = req.body,
        provider = b.provider;
      check(["mollie", "shipcloud"].includes(provider));
      const old = read("commerce");
      if (b.action === "remove") {
        write("commerce", { ...old, [provider]: "" });
        return res.redirect("/admin/system?note=1#connections");
      }
      const code = String(b.credential || "").trim() || current()[provider];
      const isMollie = provider === "mollie";
      check(
        code &&
          /^[\w.-]{5,256}$/.test(code) &&
          (!isMollie || code.startsWith(demo ? "test_" : "live_")),
        "API-Schlüssel und Shop-Modus prüfen",
      );
      let status = "error";
      try {
        const target = isMollie
          ? "https://api.mollie.com/v2/methods"
          : "https://api.shipcloud.io/v1/carriers";
        const r = await fetch(target, {
          headers: {
            Authorization: isMollie
              ? "Bearer " + code
              : "Basic " + Buffer.from(code + ":").toString("base64"),
          },
          redirect: "error",
          signal: AbortSignal.timeout(9000),
        });
        if (r.ok) {
          const data = await r.json();
          const entries = isMollie
            ? data._embedded.methods.map((x) => x.id)
            : data
                .filter(
                  (x) =>
                    operators.includes(x.name) &&
                    x.services.includes("returns") &&
                    x.package_types.includes("parcel"),
                )
                .map((x) => x.name);
          const updated = read("commerce");
          if (b.credential?.trim()) updated[provider] = code;
          write("commerce", updated);
          write("report-" + provider, { at: Date.now(), entries });
          status = "ok";
        }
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
      checkoutEnabled: c.enabled,
      reports: {
        mollie: read("report-mollie"),
        shipcloud: read("report-shipcloud"),
      },
      connected: { mollie: !!c.mollie, shipcloud: !!c.shipcloud },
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
