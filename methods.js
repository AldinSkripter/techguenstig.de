// Cache general profile methods only. Country/amount checks are per checkout.
let profile;
async function methods(key, country, cents) {
  if (!key) return [];
  if (!country && profile?.key === key && profile.until > Date.now())
    return profile.ids;
  const params = new URLSearchParams({ locale: "de_DE" });
  if (country) params.set("billingCountry", country);
  if (cents) {
    params.set("amount[value]", (cents / 100).toFixed(2));
    params.set("amount[currency]", "EUR");
  }
  try {
    const r = await fetch("https://api.mollie.com/v2/methods?" + params, {
      headers: { Authorization: "Bearer " + key },
      signal: AbortSignal.timeout(3000),
    });
    if (!r.ok) return [];
    const ids = (await r.json())._embedded.methods.map((m) => m.id);
    if (!country) profile = { key, ids, until: Date.now() + 300000 };
    return ids;
  } catch {
    return [];
  }
}
module.exports = methods;
