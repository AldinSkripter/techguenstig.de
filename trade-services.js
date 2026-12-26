const crypto = require("node:crypto");
// Merchant-provided HTTPS adapters. No customer data is sent until configured.
module.exports = function services({
  demo,
  env,
  load,
  change,
  paid,
  all,
  check,
  str,
}) {
  const enabled = !demo || env.TEST_DB === ":memory:";
  const labels = enabled && env.TRADE_LABEL_URL && env.TRADE_LABEL_TOKEN;
  const payouts =
    enabled &&
    env.TRADE_PAYOUT_URL &&
    env.TRADE_PAYOUT_TOKEN &&
    env.TRADE_AUTO_PAY === "yes";
  const busy = new Set();
  async function send(kind, t, payload) {
    const route = new URL(env["TRADE_" + kind + "_URL"]);
    check(route.protocol === "https:");
    const id = crypto
      .createHash("sha256")
      .update(kind + t.token)
      .digest("hex");
    const r = await fetch(route, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env["TRADE_" + kind + "_TOKEN"],
        "Content-Type": "application/json",
        "Idempotency-Key": id,
      },
      body: JSON.stringify({ reference: id, ...payload }),
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    check(r.ok);
    const result = await r.json();
    check(result.reference === id);
    return result;
  }
  async function processOne(token, iban) {
    if (busy.has(token)) return;
    busy.add(token);
    try {
      const t = load(token),
        d = t.data;
      if (labels && t.state === "Angefragt") {
        const result = await send("LABEL", t, {
          sender: {
            name: d.name,
            street: d.street,
            city: d.city,
            postalCode: d.zip,
            country: d.country,
          },
          contents: "smartphone",
        });
        check(result.status === "ready");
        const link = new URL(str(result.labelUrl, 1500));
        check(link.protocol === "https:");
        d.label = link.href;
        change(t, "Versandbereit");
      } else if (payouts && t.state === "Auszahlung läuft") {
        const result = await send("PAYOUT", t, {
          amountCents: d.amount,
          currency: "EUR",
          recipient: d.name,
          iban: iban(t.bank),
        });
        if (
          result.status === "settled" &&
          result.amountCents === d.amount &&
          result.currency === "EUR"
        ) {
          d.receipt = str(result.transactionId);
          paid(t);
        }
      }
    } catch {
      console.error(
        "Ankauf: Dienst nicht bestätigt, erneuter Abgleich erforderlich",
      );
    } finally {
      busy.delete(token);
    }
  }
  return {
    auto: !!payouts,
    start(iban) {
      if (!labels && !payouts) return;
      const poll = async () => {
        for (const row of all(
          "SELECT token FROM trades WHERE state IN ('Angefragt','Auszahlung läuft')",
        ))
          await processOne(row.token, iban);
      };
      poll();
      setInterval(poll, 120000).unref();
    },
    processOne,
  };
};
