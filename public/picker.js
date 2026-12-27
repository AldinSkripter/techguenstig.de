const sellForm = document.querySelector("#sell");
if (sellForm) {
  const $ = (s) => document.querySelector(s),
    field = (k) => sellForm.elements[k];
  const products = JSON.parse($("#catalog").textContent);
  let brand = "Alle",
    limit = 12;
  const normalize = (v) =>
    v
      .toLowerCase()
      .replaceAll("+", "plus")
      .replace(/[^a-z0-9]/g, "");
  function distance(a, b) {
    let row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let next = [i];
      for (let j = 1; j <= b.length; j++)
        next.push(
          Math.min(
            next[j - 1] + 1,
            row[j] + 1,
            row[j - 1] + Number(a[i - 1] !== b[j - 1]),
          ),
        );
      row = next;
    }
    return row[b.length];
  }
  function score(p, q) {
    if (!q) return 0;
    let names = [
      p.name,
      p.name.replace(/^(Apple |Samsung Galaxy )/, ""),
      p.name.replace("Samsung ", ""),
      p.name.replace(/^\S+ /, ""),
      ...(p.name.startsWith("Redmi ")
        ? ["Xiaomi " + p.name, p.name.replace(/ 5G$/, "")]
        : []),
      ...(p.codes || []),
    ].map(normalize);
    return Math.min(
      ...names.map((n) =>
        n === q
          ? 0
          : n.startsWith(q)
            ? 1
            : n.includes(q)
              ? 2
              : 3 + distance(q, n.slice(0, q.length + 1)),
      ),
    );
  }
  function button(label, fn) {
    let el = document.createElement("button");
    el.type = "button";
    el.textContent = label;
    el.onclick = fn;
    return el;
  }
  function show() {
    const q = normalize($("#modelSearch").value).slice(0, 40);
    const options = products
      .filter((p) => brand === "Alle" || p.name.startsWith(brand + " "))
      .map((p) => ({ p, s: score(p, q) }))
      .filter(
        (r) =>
          r.s <= 2 ||
          (q.length >= 3 &&
            r.s <= 3 + Math.max(1, Math.floor(q.length * 0.32))),
      )
      .sort((a, b) => a.s - b.s);
    $("#models").replaceChildren();
    for (let { p } of options.slice(0, limit)) {
      const el = button("", () => choose(p));
      const img = document.createElement("img");
      img.src = p.image || "/i/smartphone.svg";
      img.alt = "";
      img.loading = "lazy";
      const label = document.createElement("b");
      label.textContent = p.name.replace(/^(Apple |Samsung )/, "");
      const note = document.createElement("small");
      note.textContent = p.name.split(" ")[0];
      el.append(img, note, label);
      $("#models").append(el);
    }
    $("#matches").textContent = options.length
      ? options.length + (options.length === 1 ? " Modell" : " Modelle")
      : "Kein Treffer. Bitte kürzer suchen.";
    $("#moreModels").hidden = options.length <= limit;
  }
  function reset() {
    field("color").value = "";
    $("#nextCheck").hidden = true;
    for (const answer of document.querySelectorAll("#assessment input"))
      answer.checked = false;
    for (const name of ["terms", "owner"]) field(name).checked = false;
    field("sku").value = "";
    $(".tradegrid").hidden = true;
    field("sku").dispatchEvent(new Event("change"));
  }
  function single(parent, chosen) {
    for (let el of parent.children)
      el.setAttribute("aria-pressed", String(el === chosen));
  }
  function choose(p) {
    reset();
    $(".chooser").hidden = true;
    $(".configuration").hidden = false;
    $("#chosen").textContent = p.name;
    $(".render img").src = p.image || "/i/smartphone.svg";
    $("#sizes").replaceChildren();
    const sizes = Object.keys(p.options).sort(
      (a, b) =>
        parseInt(a) * (a.includes("TB") ? 1024 : 1) -
        parseInt(b) * (b.includes("TB") ? 1024 : 1),
    );
    for (let size of sizes) {
      const b = button(size, () => {
        reset();
        single($("#sizes"), b);
        $("#colors").replaceChildren();
        $("#selection").textContent = "Bitte wähle deine Farbe.";
        for (let [name, hex] of Object.entries(p.options[size])) {
          const c = button(name, () => {
            single($("#colors"), c);
            field("sku").value = p.keys[size];
            field("color").value = name;
            $("#selection").textContent = size + " · " + name;
            $("#nextCheck").hidden = false;
            $("#quoteName").textContent = p.name;
            $("#quoteSpec").textContent = size + " · " + name;
            $("#quoteImg").src = $(".render img").src;
            $(".tradegrid").hidden = false;
            field("sku").dispatchEvent(new Event("change"));
          });
          const swatch = document.createElement("i");
          swatch.style.backgroundColor = hex;
          c.prepend(swatch);
          $("#colors").append(c);
        }
      });
      $("#sizes").append(b);
    }
    $("#sizes button").click();
    $(".configuration").scrollIntoView({ block: "start" });
  }
  $("#backModels").onclick = () => {
    reset();
    $(".configuration").hidden = true;
    $(".chooser").hidden = false;
    $("#modelSearch").focus();
  };
  $("#modelSearch").oninput = () => {
    limit = 12;
    show();
  };
  $("#modelSearch").onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      $("#models button")?.click();
    }
  };
  $("#moreModels").onclick = () => {
    limit += 12;
    show();
  };
  document.querySelectorAll("[data-make]").forEach(
    (b) =>
      (b.onclick = () => {
        brand = b.dataset.make;
        $("#modelSearch").value = "";
        limit = 12;
        document
          .querySelectorAll("[data-make]")
          .forEach((el) => el.setAttribute("aria-pressed", String(el === b)));
        show();
      }),
  );
  const destination = field("country");
  let seq = 0;
  async function hint() {
    const request = ++seq;
    try {
      const r = await fetch("/verkaufen/versand/" + destination.value);
      const data = await r.json();
      if (seq === request)
        $("#shippingHint").textContent = data.length
          ? "Etikett nach der Anfrage separat erhältlich: " + data.join(" · ")
          : "Versand nach Abstimmung mit dem Shop.";
    } catch {
      if (seq === request)
        $("#shippingHint").textContent =
          "Versandoptionen nach der Anfrage prüfen.";
    }
  }
  destination.onchange = hint;
  hint();
  show();
}
