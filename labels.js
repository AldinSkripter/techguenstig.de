const crypto = require("node:crypto");
const carriers = ["dhl", "gls", "dpd"];
module.exports = function labels({
  app,
  env,
  base,
  demo,
  check,
  load,
  change,
  get,
  limit,
  mollie,
}) {
  const simulate = demo && env.TEST_DB !== ":memory:";
  const enabled =
    !env.TRADE_LABEL_URL &&
    (simulate ||
      ((!demo || env.TEST_DB === ":memory:") &&
        env.SHIPCLOUD_KEY &&
        env.MOLLIE_KEY));
  const rates = simulate
    ? { DE: { dhl: 599, gls: 549, dpd: 579 } }
    : JSON.parse(env.LABEL_RATES_JSON || "{}");
  const path = (t) => "/ankauf/" + t.token;
  async function api(endpoint, body) {
    const r = await fetch("https://api.shipcloud.io/v1/" + endpoint, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(env.SHIPCLOUD_KEY + ":").toString("base64"),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    check(r.ok, "Paketdienst nicht erreichbar");
    return r.json();
  }
  async function choices(country) {
    if (!enabled || !Object.hasOwn(rates, country)) return [];
    let available = carriers;
    if (!simulate) {
      try {
        available = (await api("carriers"))
          .filter(
            (c) =>
              c.services.includes("returns") &&
              c.package_types.includes("parcel"),
          )
          .map((c) => c.name);
      } catch {
        return [];
      }
    }
    return carriers
      .filter(
        (c) =>
          available.includes(c) &&
          Number.isSafeInteger(rates[country][c]) &&
          rates[country][c] > 0 &&
          rates[country][c] < 100000,
      )
      .map((carrier) => ({ carrier, fee: rates[country][carrier] }));
  }
  function sender(d) {
    const match = d.street.match(/^(.+?)\s+(\d+\s?[a-zA-Z]?(?:[-/]\d+)?)$/);
    const names = d.name.split(/\s+/);
    check(
      match && names.length > 1,
      "Für den Paketdienst sind Vorname, Nachname und eine separate Hausnummer nötig. Bitte kontaktiere den Shop.",
    );
    return {
      first_name: names.shift(),
      last_name: names.join(" "),
      street: match[1],
      street_no: match[2],
      zip_code: d.zip,
      city: d.city,
      country: d.country,
    };
  }
  async function checkout(t) {
    const l = t.data.shipping;
    if (l.href) return l.href;
    const p = await mollie(
      "",
      {
        description: "Versandetikett A-" + t.id + " " + l.carrier.toUpperCase(),
        amount: { value: (l.fee / 100).toFixed(2), currency: "EUR" },
        metadata: { label: l.ref },
        redirectUrl: base + path(t),
        webhookUrl: base + "/hook/label/" + l.ref,
      },
      l.ref,
    );
    const current = load(t.token);
    if (
      current.state !== "Etikett reserviert" ||
      current.data.shipping?.ref !== l.ref
    )
      return path(t);
    Object.assign(current.data.shipping, {
      payment: p.id,
      href: p._links.checkout.href,
    });
    change(current, "Etikettzahlung offen");
    return p._links.checkout.href;
  }
  async function reconcile(t) {
    if (t.state !== "Etikettzahlung offen") return;
    const l = t.data.shipping,
      p = await mollie("/" + l.payment);
    check(
      p.id === l.payment &&
        p.metadata?.label === l.ref &&
        p.amount.currency === "EUR" &&
        p.amount.value === (l.fee / 100).toFixed(2),
    );
    if (["failed", "canceled", "expired"].includes(p.status)) {
      delete t.data.shipping;
      change(t, "Angefragt");
      return;
    }
    if (
      p.status !== "paid" ||
      Number(p.amountRefunded?.value || 0) ||
      Number(p.amountChargedBack?.value || 0)
    )
      return;
    // Persist the claim before a chargeable POST. Never replay an ambiguous carrier request.
    change(t, "Etikett in Bearbeitung");
    const current = load(t.token);
    try {
      const shipment = await api("shipments", {
        carrier: l.carrier,
        service: "returns",
        from: sender(t.data),
        package: {
          type: "parcel",
          weight: 1,
          length: 30,
          width: 20,
          height: 10,
        },
        reference_number: "ANK-" + t.id,
        create_shipping_label: true,
      });
      check(/^https:\/\//.test(shipment.label_url));
      current.data.label = shipment.label_url;
      current.data.shipping.shipment = shipment.id;
      current.data.tracking = shipment.carrier_tracking_no || "";
      change(current, "Versandbereit");
    } catch {
      change(load(t.token), "Etikett prüfen");
    }
  }
  app.get("/verkaufen/versand/:country", limit(100), async (req, res) => {
    const list = await choices(req.params.country);
    res.json(
      list.map(
        (o) =>
          o.carrier.toUpperCase() +
          " " +
          (o.fee / 100).toLocaleString("de-DE", {
            currency: "EUR",
            style: "currency",
          }),
      ),
    );
  });
  app.post("/ankauf/:token/label", limit(30), async (req, res) => {
    let t = load(req.params.token);
    check(enabled && t.version === Number(req.body.version));
    if (t.state === "Angefragt") {
      const option = (await choices(t.data.country)).find(
        (o) => o.carrier === req.body.carrier && Number(req.body.fee) === o.fee,
      );
      check(option, "Preis oder Verfügbarkeit geändert. Bitte neu laden.");
      sender(t.data);
      t.data.shipping = { ...option, ref: crypto.randomUUID() };
      change(t, simulate ? "Etikett-Demo" : "Etikett reserviert");
      t = load(t.token);
    }
    if (t.state === "Etikett-Demo") return res.redirect(path(t));
    check(["Etikett reserviert", "Etikettzahlung offen"].includes(t.state));
    res.redirect(303, await checkout(t));
  });
  app.post("/hook/label/:ref", async (req, res) => {
    const row = get(
      "SELECT token FROM trades WHERE json_extract(body,'$.shipping.ref')=?",
      req.params.ref,
    );
    if (row) {
      const t = load(row.token);
      if (t.data.shipping.payment === req.body.id) await reconcile(t);
    }
    res.send("OK");
  });
  return { choices, reconcile };
};
