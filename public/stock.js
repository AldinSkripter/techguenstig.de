{
  const catalog = JSON.parse(
    document.querySelector("#stockCatalog").textContent,
  );
  const block = document.querySelector("#autoImages"),
    form = block.closest("form"),
    fields = form.elements;
  const preview = block.querySelector(".stockPreview"),
    summary = block.querySelector("#stockSummary"),
    colors = block.querySelector("#stockColors");
  const clean = (s) => s.toLowerCase().replace(/\s/g, "");
  const equal = (a, b) => clean(a) === clean(b);
  const options = (id, list) =>
    document
      .getElementById("stock-" + id)
      .replaceChildren(...list.map((s) => new Option(s, s)));
  options("brand", [...new Set(catalog.map((d) => d.brand))]);
  function update(event) {
    const brand = fields.brand.value;
    const models = catalog.filter((d) => !brand || equal(d.brand, brand));
    options(
      "name",
      models.map((d) => d.name),
    );
    const model = models.find(
      (d) =>
        equal(d.name, fields.name.value) ||
        (d.brand === "Apple" &&
          /^iPhone SE /.test(d.name) &&
          ["SE", "iPhone SE"].some((prefix) =>
            equal(prefix + d.name.match(/\d/)[0], fields.name.value),
          )) ||
        (d.brand === "Samsung" &&
          equal(d.name, "Galaxy " + fields.name.value)) ||
        equal(d.brand + " " + d.name, fields.name.value),
    );
    if (model) {
      if (!brand) fields.brand.value = model.brand;
      if (!equal(model.name, fields.name.value)) fields.name.value = model.name;
    }
    const sizes = Object.keys(model?.options || {});
    options("storage", sizes);
    let storage = sizes.find(
      (s) =>
        equal(s, fields.storage.value) ||
        equal(s, fields.storage.value + " GB"),
    );
    if (
      model &&
      !storage &&
      !fields.storage.value &&
      event?.target === fields.name &&
      sizes.length === 1
    ) {
      fields.storage.value = storage = sizes[0];
    }
    const palette = model?.options[storage] || {};
    options("color", Object.keys(palette));
    const color = Object.keys(palette).find((s) =>
      equal(s, fields.color.value),
    );
    colors.replaceChildren();
    for (const [name, hex] of Object.entries(palette)) {
      const button = document.createElement("button"),
        dot = document.createElement("i");
      button.type = "button";
      button.textContent = name;
      button.setAttribute("aria-pressed", String(name === color));
      dot.style.backgroundColor = hex;
      button.prepend(dot);
      button.onclick = () => {
        fields.color.value = name;
        update();
        colors.querySelector("[aria-pressed=true]").focus();
      };
      colors.append(button);
    }
    preview.hidden = !model;
    const error = !model
      ? "Marke und Modell aus der Liste wählen."
      : !storage
        ? "Passenden Speicher wählen."
        : !color
          ? "Farbe für die Vorschau auswählen."
          : "";
    fields.color.setCustomValidity(error);
    summary.textContent =
      error || model.brand + " " + model.name + " · " + storage + " · " + color;
    if (model) {
      const available = storage ? palette : model.options[sizes[0]];
      const hex = available[color] || Object.values(available)[0];
      if (!color) summary.textContent = "Modellvorschau · " + error;
      const src = "/illustrations/" + model.slug + "/" + hex.slice(1);
      preview.children[0].src = src + ".svg";
      preview.children[1].src = src + "-back.svg";
    }
  }
  for (const key of ["brand", "name", "storage", "color"])
    fields[key].addEventListener("input", update);

  update();
}
