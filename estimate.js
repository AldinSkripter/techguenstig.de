// Indicative internal pricing policy only. These are not observed market prices.
// Base in EUR for the smallest capacity. Never authorize shipping or payout from this alone.
function baseline(model) {
  const n = Number(
    model.match(/(?:iPhone |Galaxy S|Pixel |Fold|Flip)(\d+)/)?.[1],
  );
  if (model.startsWith("Apple")) {
    if (model.includes("SE")) return 100;
    if (model.includes("Duo")) return 850;
    if (model.includes("Air")) return 470;
    const base = { 13: 185, 14: 235, 15: 300, 16: 395, 17: 520, 18: 670 }[n];
    return (
      base +
      (/Pro Max/.test(model)
        ? 230
        : /Pro/.test(model)
          ? 140
          : /Plus/.test(model)
            ? 55
            : /mini|e$/.test(model)
              ? -40
              : 0)
    );
  }
  if (model.includes("Galaxy S")) {
    const base = { 21: 105, 22: 140, 23: 205, 24: 275, 25: 355, 26: 465 }[n];
    return (
      base +
      (/Ultra/.test(model)
        ? 180
        : /\+|Edge/.test(model)
          ? 65
          : /FE/.test(model)
            ? -40
            : 0)
    );
  }
  if (model.includes("TriFold")) return 950;
  if (model.includes("Galaxy Z"))
    return (
      (/Fold/.test(model) ? 220 : 100) +
      (n - 3) * (/Fold/.test(model) ? 115 : 65) -
      (/FE/.test(model) ? 65 : 0)
    );
  if (model.startsWith("Samsung")) {
    const code = Number(model.match(/[AMF](\d+)/)?.[1]);
    if (!code) return model.includes("Pro") ? 175 : 110;
    return (
      Math.max(35, 25 + Math.floor(code / 10) * 23 + ((code % 10) - 4) * 12) +
      (/5G/.test(model) ? 12 : 0)
    );
  }
  if (model.startsWith("Google"))
    return (
      (n === 11 ? 460 : 320) +
      (/Fold/.test(model)
        ? 310
        : /XL/.test(model)
          ? 170
          : /Pro/.test(model)
            ? 105
            : 0)
    );
  if (model.startsWith("Xiaomi"))
    return (
      (/18/.test(model)
        ? 525
        : /17T/.test(model)
          ? 295
          : /17/.test(model)
            ? 430
            : 270) +
      (/Ultra|Max/.test(model) ? 190 : /Pro/.test(model) ? 95 : 0)
    );
  if (model.startsWith("Redmi"))
    return (
      (/17/.test(model) ? 155 : /15/.test(model) ? 120 : 95) +
      (/Max|Pro\+/.test(model) ? 65 : /Pro/.test(model) ? 35 : 0)
    );
  if (model.startsWith("POCO"))
    return (
      (/F9/.test(model) ? 330 : /F8/.test(model) ? 255 : 165) +
      (/Ultra|Max/.test(model) ? 95 : 0)
    );
  if (model.startsWith("HONOR")) return 440;
  if (model.startsWith("OnePlus"))
    return /15R/.test(model) ? 285 : /15/.test(model) ? 455 : 310;
  throw Error("Missing indicative price for " + model);
}
const gb = (s) => parseInt(s) * (s.includes("TB") ? 1024 : 1);
const factors = [1, 0.9, 0.78, 1.12];
module.exports = function estimate(device, products = []) {
  const { model, storage, sku } = device;
  const stock = products.filter(
    (p) =>
      (p.brand + " " + p.name + "|" + p.storage).toLowerCase() === sku &&
      p.price > 0,
  );
  const values = stock
    .map(
      (p) =>
        p.price /
        (factors[
          ["Wie neu", "Sehr gut", "Gut", "Neu & versiegelt"].indexOf(p.grade)
        ] || 1),
    )
    .sort((a, b) => a - b);
  const min = Math.min(
    ...Object.keys(require("./devices.json")[model].options).map(gb),
  );
  const price = values.length
    ? values[Math.floor((values.length - 1) / 2)]
    : 100 * baseline(model) * (1 + 0.115 * Math.log2(gb(storage) / min));
  return {
    ...device,
    estimated: true,
    source: values.length ? "Eigene Shoppreise" : "Interne Modellschätzung",
    prices: factors.map((f) => Math.round(price * f)),
  };
};
