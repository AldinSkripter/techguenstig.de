const devices = require("./devices.json");
const generic = {
  Schwarz: "#26272a",
  Weiß: "#fafafa",
  Silber: "#ccc",
  Blau: "#436490",
  Grün: "#48906e",
  Sonstige: "#ccb5a5",
};
function options(model, storage) {
  return devices[model]?.options[storage] || generic;
}
function picker(list) {
  const grouped = {};
  for (const row of list) {
    const d = devices[row.model];
    const p = (grouped[row.model] ??= {
      name: row.model,
      image: d?.image,
      codes: d?.codes,
      options: {},
      keys: {},
    });
    p.options[row.storage] = options(row.model, row.storage);
    p.keys[row.storage] = row.sku;
  }
  const first = [
    "Apple iPhone 18 Pro",
    "Samsung Galaxy S26 Ultra",
    "Xiaomi 18 Pro Max",
    "Redmi Note 17 Pro Max 5G",
    "Google Pixel 11 Pro",
    "OnePlus 15",
    "POCO F9 Ultra",
    "HONOR Magic8 Pro",
    "Apple iPhone Duo",
    "Samsung Galaxy Z Fold8",
    "Apple iPhone 17 Pro",
    "Samsung Galaxy S25",
    "Apple iPhone 16",
    "Samsung Galaxy A57 5G",
    "Apple iPhone 15",
    "Samsung Galaxy S24",
    "Apple iPhone 14",
    "Apple iPhone 13",
    ...Object.keys(devices),
  ];
  return Object.values(grouped).sort(
    (a, b) =>
      (first.indexOf(a.name) + 1 || 999) - (first.indexOf(b.name) + 1 || 999),
  );
}
function examples() {
  const data = [];
  for (let [model, d] of Object.entries(devices)) {
    for (let storage of Object.keys(d.options)) {
      const size = parseInt(storage) * (storage.includes("TB") ? 1024 : 1);
      const gen = Number(model.match(/(?:iPhone |Galaxy S)(\d+)/)?.[1] || 0);
      let value = gen
        ? Math.max(145, 540 + ((gen > 20 ? gen - 8 : gen) - 16) * 93)
        : model.includes("Duo")
          ? 1250
          : model.includes("Fold")
            ? 735
            : model.includes("Flip") || model.includes("Air")
              ? 485
              : 185;
      value +=
        Math.round(Math.log2(size / 128) * 70) +
        (model.includes("Pro Max") || model.includes("Ultra")
          ? 240
          : model.includes("Pro")
            ? 145
            : 0);
      // Synthetic demo values only. Live quotes still require a dated price source.
      const demoBase = {
        Xiaomi: 440,
        Redmi: 180,
        POCO: 280,
        HONOR: 465,
        OnePlus: 450,
        Google: 410,
      }[model.split(" ")[0]];
      if (demoBase)
        value =
          demoBase +
          Math.round(Math.log2(size / 128) * 45) +
          (/Ultra|Max|Fold/.test(model) ? 155 : /Pro/.test(model) ? 85 : 0);
      data.push({
        model,
        storage,
        source: "Fiktives Rechenbeispiel",
        observedAt: new Date().toISOString(),
        prices: [value * 100, value * 90, value * 80],
      });
    }
  }
  return data;
}
module.exports = { examples, picker, options };
