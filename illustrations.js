const devices = require("./devices.json");
const catalog = Object.entries(devices).map(([model, d]) => {
  const [brand, ...rest] = model.split(" ");
  return {
    brand,
    name: rest.join(" "),
    options: d.options,
    slug: d.image.split("/").pop().split(".")[0],
  };
});
catalog.splice(
  catalog.findIndex((item) => item.brand !== "Apple"),
  0,
  ...require("./iphone-stock"),
);
const index = new Map(catalog.map((d) => [d.slug, d]));
const normalize = (s) => s.toLowerCase().replace(/\s/g, "");
function match(product) {
  const item = catalog.find(
    (d) =>
      normalize(d.brand) === normalize(product.brand) &&
      normalize(d.name) === normalize(product.name),
  );
  if (!item) return;
  const storage = Object.keys(item.options).find(
    (v) =>
      normalize(v) === normalize(product.storage) ||
      normalize(v) === normalize(product.storage + " GB"),
  );
  if (!storage) return;
  const color = Object.keys(item.options[storage]).find(
    (v) => normalize(v) === normalize(product.color),
  );
  if (!color) return;
  const hex = item.options[storage][color].slice(1);
  const src = "/illustrations/" + item.slug + "/" + hex;
  return {
    brand: item.brand,
    name: item.name,
    color,
    storage,
    photo: src + ".svg",
    gallery: [src + "-back.svg"],
    illustrated: true,
  };
}
function cameras({ brand, name }, color) {
  const lens = (
    x,
    y,
    r = 17,
  ) => `<g transform="translate(${x} ${y}) scale(${r / 18})">
 <circle r="19" fill="#12171d" stroke="url(#rim)" stroke-width="2.5"/><circle r="15.7" fill="#080a0e" stroke="#42474f"/>
 <circle r="10" fill="url(#glass)" stroke="#181a20"/><circle r="5" fill="#070e18"/>
 <ellipse cx="-3" cy="-4" rx="3.7" ry="1.7" fill="#819fe4" opacity=".57"/><circle cx="4" cy="3" r="1.8" fill="#6688bc" opacity=".66"/></g>`;
  const flash = (x, y) =>
    `<circle cx="${x}" cy="${y}" r="6" fill="#fff5da" stroke="#777" stroke-opacity=".4"/>`;
  const island = (width, height, r = 21) =>
    `<rect x="10" y="11" width="${width}" height="${height}" rx="${r}" fill="${color}" stroke="url(#rim)" stroke-width="2"/><rect x="11" y="12" width="${width - 2}" height="${height - 2}" rx="${r}" fill="url(#light)"/>`;
  if (brand === "Apple") {
    if (/^iPhone (?:[78] Plus)$/.test(name))
      return (
        island(74, 34, 17) + lens(28, 28, 12) + lens(65, 28, 12) + flash(99, 28)
      );
    if (/^iPhone (?:[3-8]|SE|\()/.test(name))
      return (
        lens(25, 25, 11) + (/iPhone (?:3|\()/.test(name) ? "" : flash(52, 25))
      );
    if (name === "iPhone XR") return lens(30, 31, 15) + flash(30, 60);
    if (name.startsWith("iPhone X"))
      return (
        island(38, 87, 19) + lens(29, 30, 13) + lens(29, 78, 13) + flash(29, 54)
      );
    if (/^iPhone 1[12]( mini)?$/.test(name))
      return (
        island(79, 81) + lens(32, 32, 15) + lens(32, 70, 15) + flash(68, 51)
      );
    if (/SE|Air|\de$/.test(name)) return lens(34, 35) + flash(68, 35);
    if (name.includes("Pro"))
      return (
        island(/1[78]/.test(name) ? 172 : 96, 96) +
        lens(36, 37, 19) +
        lens(36, 81, 19) +
        lens(81, 59, 19) +
        flash(/1[78]/.test(name) ? 160 : 81, 25) +
        (name.includes("11 Pro")
          ? ""
          : '<circle cx="81" cy="93" r="7" fill="#1a1e22"/>')
      );
    if (/1[67]/.test(name))
      return island(47, 89, 23) + lens(33, 35) + lens(33, 76) + flash(75, 55);
    return island(84, 84) + lens(33, 34) + lens(71, 72) + flash(72, 32);
  }
  if (brand === "Google")
    return (
      '<rect x="8" y="28" width="176" height="51" rx="25" fill="#b3b7be" stroke="url(#rim)" stroke-width="3"/><rect x="14" y="33" width="125" height="41" rx="21" fill="#17181a"/>' +
      lens(36, 53, 15) +
      lens(76, 53, 15) +
      (name.includes("Pro") ? lens(116, 53, 15) : "") +
      flash(158, 53)
    );
  if (brand === "Samsung") {
    if (name.includes("Flip"))
      return (
        '<rect x="4" y="4" width="184" height="153" rx="16" fill="#161922"/><path d="M1 193H191" stroke="#555" stroke-width="4"/>' +
        lens(30, 132) +
        lens(72, 132) +
        flash(105, 132)
      );
    return (
      lens(30, 33) +
      lens(30, 75) +
      lens(30, 117) +
      flash(68, 55) +
      (name.includes("Ultra") ? lens(68, 27, 11) + lens(68, 85, 11) : "")
    );
  }
  if (/HONOR|OnePlus/.test(brand) || name.includes("Ultra"))
    return (
      '<circle cx="96" cy="80" r="68" fill="#1d2027" stroke="url(#rim)" stroke-width="4"/>' +
      lens(70, 55, 21) +
      lens(121, 55, 21) +
      lens(70, 105, 21) +
      flash(121, 105)
    );
  return (
    island(94, 94) +
    lens(35, 36, 19) +
    lens(35, 80, 19) +
    lens(80, 36, 16) +
    flash(80, 78)
  );
}
function render(model, hex, back) {
  const color = "#" + hex,
    radius = /Ultra|Fold/.test(model.name) ? 14 : 32;
  const frame = `<rect width="192" height="390" rx="${radius}" fill="${color}" stroke="url(#rim)" stroke-width="4"/><rect x="2" y="2" width="188" height="386" rx="${radius - 2}" fill="url(#light)" stroke="#ffffff70"/>`;
  const home =
    model.brand === "Apple" && /^iPhone (?:[3-8]|SE|\()/.test(model.name);
  const bezel = home
    ? '<rect x="70" y="21" width="52" height="5" rx="2.5" fill="#444"/><circle cx="96" cy="366" r="16" stroke="#aaa" stroke-width="2" fill="#1a1b1c"/>'
    : "";
  const selfie = home
    ? ""
    : model.brand !== "Apple"
      ? '<circle cx="96" cy="19" r="5"/>'
      : /X|11|12|13|14$|14 Plus|16e/.test(model.name)
        ? '<rect x="55" y="5" width="82" height="19" rx="10"/>'
        : '<rect x="68" y="13" width="56" height="15" rx="8"/>';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="450" height="450" viewBox="0 0 450 450">
 <defs>
 <linearGradient id="rim" x2="0" y2="1"><stop stop-color="#fafafa"/><stop offset=".07" stop-color="#6c7178"/><stop offset=".13" stop-color="#dadce0"/><stop offset=".51" stop-color="#959899"/><stop offset=".94" stop-color="#454950"/><stop offset="1" stop-color="#bbb"/></linearGradient>
 <linearGradient id="light" x2=".95" y2=".5"><stop stop-color="#fff" stop-opacity=".36"/><stop offset=".38" stop-color="#fff" stop-opacity=".05"/><stop offset="1" stop-opacity=".13"/></linearGradient>
 <radialGradient id="glass"><stop stop-color="#495986"/><stop offset=".64" stop-color="#101525"/><stop offset="1" stop-color="#303749"/></radialGradient>
 <linearGradient id="screen" x2=".42" y2="1"><stop stop-color="${color}"/><stop offset=".43" stop-color="#101823"/><stop offset=".73" stop-color="${color}"/><stop offset="1" stop-color="#172233"/></linearGradient>
 <linearGradient id="wave" x2=".6" y2="1"><stop stop-color="#fff"/><stop offset=".28" stop-color="${color}"/><stop offset=".74" stop-color="#151724"/><stop offset="1" stop-color="${color}"/></linearGradient>
 <clipPath id="display"><rect x="7" y="${home ? 45 : 7}" width="178" height="${home ? 300 : 376}" rx="${home ? 1 : radius - 5}"/></clipPath>
 </defs>
 <g transform="translate(${back ? 129 : 48} 30)">${frame}${cameras(model, color)}</g>
 ${
   back
     ? ""
     : `<g transform="translate(207 30)">
 ${frame}<rect x="1" y="1" width="190" height="388" rx="${radius}" fill="#101012" stroke="#000"/>
 <g clip-path="url(#display)"><rect width="192" height="390" fill="url(#screen)"/>
 <ellipse cx="70" cy="256" rx="218" ry="104" transform="rotate(-49 70 256)" fill="url(#wave)" stroke="#ffffff70"/>
 <ellipse cx="120" cy="130" rx="213" ry="77" transform="rotate(-49 120 130)" fill="url(#wave)" stroke="#ffffff90"/>
 <rect width="192" height="390" fill="url(#light)"/>${selfie}</g>${bezel}</g>`
 }
 </svg>`;
}
function register(app) {
  app.get("/illustrations/:slug/:file", (req, res) => {
    const model = index.get(req.params.slug);
    const parts = /^([a-f0-9]{6})(-back)?\.svg$/i.exec(req.params.file);
    if (
      !model ||
      !parts ||
      !Object.values(model.options).some((o) =>
        Object.values(o).includes("#" + parts[1]),
      )
    )
      return res.sendStatus(404);
    res
      .type("svg")
      .set("Cache-Control", "public,max-age=86400")
      .send(render(model, parts[1], parts[2]));
  });
}
module.exports = { match, register, catalog };
