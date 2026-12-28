// Stock only. Model families, capacities and finishes: https://support.apple.com/de-de/108044
const finishes = {
  schwarz: ["Schwarz", "#25262a"],
  weiss: ["Weiß", "#f7f5ef"],
  rot: ["(PRODUCT) RED", "#ca2338"],
  silber: ["Silber", "#dedfdf"],
  grau: ["Space Grau", "#56575a"],
  gold: ["Gold", "#ebd3b6"],
  rose: ["Roségold", "#ecc2b8"],
  jet: ["Diamantschwarz", "#141416"],
  gelb: ["Gelb", "#ffe580"],
  lila: ["Violett", "#c6bedd"],
  mint: ["Grün", "#abddce"],
  navy: ["Blau", "#264a68"],
  blau: ["Blau", "#4994bf"],
  koralle: ["Koralle", "#fd7462"],
  gruen: ["Grün", "#8ddd79"],
  pink: ["Pink", "#f6798a"],
  graphit: ["Graphit", "#505154"],
  pazifik: ["Pazifikblau", "#425c69"],
  nacht: ["Nachtgrün", "#495651"],
};
const result = [];
function add(names, sizes, colors) {
  const palette = Object.fromEntries(
    colors.split(" ").map((key) => finishes[key]),
  );
  for (const suffix of names.split("|")) {
    const name = "iPhone " + suffix;
    result.push({
      name,
      brand: "Apple",
      slug:
        "apple-iphone-" +
        suffix
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/-$/, ""),
      options: Object.fromEntries(sizes.map((n) => [n + " GB", palette])),
    });
  }
}
const standard = [64, 128, 256],
  premium = [64, 256, 512],
  early = [16, 32, 64, 128];
add("12 Pro Max|12 Pro", [128, 256, 512], "silber graphit gold pazifik");
add("12|12 mini", standard, "schwarz weiss rot mint navy lila");
add("SE (2. Generation)", standard, "weiss schwarz rot");
add("11 Pro Max|11 Pro", premium, "silber grau gold nacht");
add("11", standard, "lila mint gelb schwarz weiss rot");
add("XS Max|XS", premium, "silber grau gold");
add("XR", standard, "schwarz weiss blau gelb koralle rot");
add("X", [64, 256], "silber grau");
add("8 Plus|8", standard, "gold silber grau rot");
add("7 Plus|7", [32, 128, 256], "schwarz jet gold rose silber rot");
add("SE (1. Generation)|6s Plus|6s", early, "grau silber gold rose");
add("6 Plus", [16, 64, 128], "grau silber gold");
add("6", early, "grau silber gold");
add("5s", [16, 32, 64], "grau silber gold");
add("5c", [8, 16, 32], "weiss blau pink gruen gelb");
add("5", [16, 32, 64], "schwarz weiss");
add("4s", [8, 16, 32, 64], "schwarz weiss");
add("4", [8, 16, 32], "schwarz weiss");
add("3GS|3G", [8, 16], "schwarz weiss");
for (const d of result) {
  if (d.name === "iPhone 3G" || d.name === "iPhone 3GS")
    d.options["8 GB"] = { Schwarz: "#25262a" };
  if (d.name.startsWith("iPhone 7"))
    d.options["32 GB"] = Object.fromEntries(
      Object.entries(d.options["32 GB"]).filter(([c]) => c !== "(PRODUCT) RED"),
    );
}
add("(1. Generation)", [4, 8, 16], "silber");
module.exports = result;
