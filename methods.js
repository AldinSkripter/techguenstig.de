const Stripe = require("stripe");
const names = { paypal: "paypal", klarna: "klarna", creditcard: "card" };
const events = [
  "checkout.session.completed",
  "checkout.session.expired",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "charge.refunded",
  "charge.dispute.created",
];
const api = (module.exports = {
  events,
  async registerWebhook(key, base) {
    if (!base.startsWith("https://")) throw Error("HTTPS required");
    const client = api.client(key),
      url = base + "/hook/stripe";
    for await (const endpoint of client.webhookEndpoints.list({ limit: 100 })) {
      if (endpoint.url === url) return null;
    }
    const created = await client.webhookEndpoints.create(
      { url, enabled_events: events, description: "techgünstig.de · Checkout" },
      {
        idempotencyKey:
          "techguenstig-" +
          require("node:crypto").createHash("sha256").update(url).digest("hex"),
      },
    );
    return created.secret;
  },
  client(key) {
    return new Stripe(key, { timeout: 10000, maxNetworkRetries: 1 });
  },
  async profile(key, refresh = false) {
    if (!key) return [];
    if (!refresh && cache?.key === key && cache.until > Date.now())
      return cache.methods;
    const { data } = await api
      .client(key)
      .paymentMethodConfigurations.list({ limit: 100 });
    const profile = data.find((p) => p.is_default && p.active);
    if (!profile) throw Error("Stripe profile unavailable");
    const methods = Object.keys(names).filter(
      (k) => profile[names[k]]?.available,
    );
    cache = { key, methods, until: Date.now() + 120000 };
    return methods;
  },
  lastVerified(config) {
    if (!config.stripe || !config.signingSecret) return [];
    return cache?.key === config.stripe && cache.until > Date.now()
      ? cache.methods
      : config.lastMethods || [];
  },
  async available(config, country, cents) {
    if (!config.stripe || !config.signingSecret || cents < 50) return [];
    const ids = await api.profile(config.stripe).catch(() => []);
    return ids.filter(
      (id) =>
        config.enabled.includes(id) &&
        (id !== "klarna" ||
          !country ||
          "AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL SI SK"
            .split(" ")
            .includes(country)),
    );
  },
  async create(config, { items, methods, email, metadata, redirect, id }) {
    if (!methods.length || !config.signingSecret)
      throw Error("Stripe unavailable");
    const session = await api.client(config.stripe).checkout.sessions.create(
      {
        mode: "payment",
        locale: "de",
        payment_method_types: methods.map((m) => names[m]),
        customer_email: email,
        billing_address_collection: "required",
        success_url: redirect,
        cancel_url: redirect,
        metadata,
        payment_intent_data: { metadata },
        line_items: items.map((item) => ({
          quantity: 1,
          price_data: {
            currency: "eur",
            unit_amount: item.price,
            product_data: { name: item.title },
          },
        })),
      },
      { idempotencyKey: id },
    );
    if (!session.url || !session.id.startsWith("cs_"))
      throw Error("Missing checkout");
    return session;
  },
  async retrieve(config, id) {
    if (!id.startsWith("cs_")) throw Error("Legacy payment requires review");
    const s = await api.client(config.stripe).checkout.sessions.retrieve(id, {
      expand: ["payment_intent.latest_charge"],
    });
    const intent = s.payment_intent,
      charge = intent?.latest_charge;
    return {
      ...s,
      review: !!(charge?.amount_refunded || charge?.disputed),
      paid:
        s.payment_status === "paid" &&
        intent?.status === "succeeded" &&
        intent.amount_received === s.amount_total &&
        intent.currency === s.currency,
      failed:
        s.status === "expired" ||
        (s.status === "complete" &&
          intent?.status === "requires_payment_method"),
    };
  },
  async event(config, body, signature, demo) {
    const sdk = api.client(config.stripe);
    const event = sdk.webhooks.constructEvent(
      body,
      signature,
      config.signingSecret,
    );
    if (event.livemode !== !demo) throw Error("Invalid mode");
    const obj = event.data.object;
    if (
      [
        "checkout.session.completed",
        "checkout.session.async_payment_succeeded",
        "checkout.session.async_payment_failed",
        "checkout.session.expired",
      ].includes(event.type)
    )
      return obj.id;
    if (
      ["charge.refunded", "charge.dispute.created"].includes(event.type) &&
      obj.payment_intent
    ) {
      const result = await sdk.checkout.sessions.list({
        payment_intent: obj.payment_intent,
        limit: 1,
      });
      return result.data[0]?.id;
    }
  },
});
let cache;
