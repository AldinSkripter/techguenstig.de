const names = new Intl.DisplayNames(["de"], { type: "region" });
const countries = Object.fromEntries(
  "DE AT BE BG HR CY CZ DK EE FI FR GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE"
    .split(" ")
    .map((code) => [code, names.of(code)])
    .sort((a, b) => a[1].localeCompare(b[1], "de")),
);
function validZip(code, value) {
  if (!Object.hasOwn(countries, code)) return false;
  const zip = value.toUpperCase().replace(/ /g, "");
  if (code === "NL") return /^\d{4}[A-Z]{2}$/.test(zip);
  if (code === "IE") return /^[A-Z0-9]{7}$/.test(zip);
  if (code === "MT") return /^[A-Z]{3}\d{4}$/.test(zip);
  if (code === "PT") return /^\d{4}-?\d{3}$/.test(zip);
  if (code === "PL") return /^\d{2}-?\d{3}$/.test(zip);
  if (code === "RO") return /^\d{6}$/.test(zip);
  if ("AT BE BG CY DK HU LU LV SI".split(" ").includes(code))
    return /^\d{4}$/.test(zip);
  return /^\d{5}$/.test(zip);
}
module.exports = { countries, validZip };
