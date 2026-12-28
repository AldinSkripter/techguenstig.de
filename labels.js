const crypto = require("node:crypto");
const carriers = ["dhl", "gls", "dpd"];
module.exports = function labels({
  commerce,
  app,
  env,
  base,
  demo,
  check,
  load,
  change,
  get,
  limit,
  stripe,
}) {
  const simulate = demo && env.TEST_DB !== ":memory:";
  const enabled = () =>
    !env.TRADE_LABEL_URL &&
    (simulate ||
      (commerce().stripe &&
        commerce().signingSecret &&
        commerce().shipcloud &&
        commerce().enabled.some((m) => m !== "sepa")));
  const path = (t) => "/ankauf/" + t.token;
  async function api(endpoint, body) {
    const r = await fetch("https://api.shipcloud.io/v1/" + endpoint, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization:
          "Basic " + Buffer.from(commerce().shipcloud + ":").toString("base64"),
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    check(r.ok, "Paketdienst nicht erreichbar");
    return r.json();
  }
  async function choices(country) {
    const { rates } = commerce();
    if (!enabled() || !Object.hasOwn(rates, country)) return [];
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
    const config = commerce();
    const methods = await stripe.available(config, t.data.country, l.fee);
    check(methods.length, "Keine Online-Zahlung für das Etikett verfügbar.");
    const p = await stripe.create(config, {
      items: [
        {
          title: "Versandetikett A-" + t.id + " " + l.carrier.toUpperCase(),
          price: l.fee,
        },
      ],
      methods,
      email: t.data.email,
      metadata: { label: l.ref },
      redirect: base + path(t),
      id: l.ref,
    });
    const current = load(t.token);
    if (
      current.state !== "Etikett reserviert" ||
      current.data.shipping?.ref !== l.ref
    )
      return path(t);
    Object.assign(current.data.shipping, {
      payment: p.id,
      href: p.url,
    });
    change(current, "Etikettzahlung offen");
    return p.url;
  }
  async function reconcile(t) {
    if (t.state !== "Etikettzahlung offen") return;
    const l = t.data.shipping,
      p = await stripe.retrieve(commerce(), l.payment);
    check(
      p.id === l.payment &&
        p.metadata?.label === l.ref &&
        p.currency === "eur" &&
        p.amount_total === l.fee,
    );
    if (p.failed) {
      delete t.data.shipping;
      change(t, "Angefragt");
      return;
    }
    if (!p.paid || p.review) return;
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
    check(enabled() && t.version === Number(req.body.version));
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
  app.locals.reconcileLabel = async (id) => {
    const row = get(
      "SELECT token FROM trades WHERE json_extract(body,'$.shipping.payment')=?",
      id,
    );
    if (row) await reconcile(load(row.token));
  };
  return { choices, reconcile };
};
