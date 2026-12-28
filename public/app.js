const el = (s) => document.querySelector(s);
let saved = new Set();
try {
  saved = new Set(JSON.parse(localStorage.getItem("saved") || "[]"));
} catch {}
const savedOnly = el("#savedOnly");
let onlySaved = new URLSearchParams(location.search).get("saved") === "1";
function refreshSaved() {
  const badge = el(".favorites b");
  if (badge) {
    badge.hidden = !saved.size;
    badge.textContent = saved.size;
  }
  document.querySelectorAll("[data-save]").forEach((button) => {
    const active = saved.has(button.dataset.save);
    button.setAttribute("aria-pressed", String(active));
    if (button.classList.contains("detailSave"))
      button.lastChild.textContent = active ? " Gemerkt" : " Merken";
  });
  if (savedOnly) savedOnly.setAttribute("aria-pressed", String(onlySaved));
}
document.querySelectorAll("[data-save]").forEach(
  (button) =>
    (button.onclick = () => {
      const id = button.dataset.save;
      if (saved.has(id)) saved.delete(id);
      else saved.add(id);
      try {
        localStorage.setItem("saved", JSON.stringify([...saved]));
      } catch {}
      refreshSaved();
      if (savedOnly) el("#sort").onchange();
    }),
);
refreshSaved();
if (savedOnly) {
  savedOnly.onclick = () => {
    onlySaved = !onlySaved;
    const nextUrl = new URL(location.href);
    if (onlySaved) nextUrl.searchParams.set("saved", "1");
    else nextUrl.searchParams.delete("saved");
    history.replaceState(null, "", nextUrl);
    refreshSaved();
    update();
  };
  const boxes = [...document.querySelectorAll(".compareLabel input")];
  const selected = () => boxes.filter((c) => c.checked);
  const compare = el("#compare");
  function updateCompare() {
    const n = selected().length;
    compare.disabled = n < 2;
    compare.textContent = "Vergleichen (" + n + "/3)";
    boxes.forEach((c) => (c.disabled = n >= 3 && !c.checked));
  }
  boxes.forEach((c) => (c.onchange = updateCompare));
  compare.onclick = () => {
    el(".comparegrid").replaceChildren(
      ...selected().map((c) =>
        c.closest(".device").querySelector("template").content.cloneNode(true),
      ),
    );
    el("#comparison").showModal();
  };
  updateCompare();
  let brand = "";
  function update() {
    let cards = [...document.querySelectorAll(".device")],
      count = 0,
      sort = el("#sort").value;
    cards.sort((a, b) =>
      sort === "battery"
        ? b.dataset.battery - a.dataset.battery
        : Number(sort)
          ? (a.dataset.price - b.dataset.price) * sort
          : a.dataset.id - b.dataset.id,
    );
    for (let c of cards) {
      let d = c.dataset;
      c.hidden = !!(
        (onlySaved && !saved.has(d.id)) ||
        (brand && brand !== d.brand) ||
        ["grade", "storage"].some(
          (k) => el("#" + k).value && el("#" + k).value !== d[k],
        ) ||
        !c
          .querySelector(".card")
          .textContent.toLowerCase()
          .includes(el(".search input").value.trim().toLowerCase())
      );
      if (!c.hidden) count++;
      el(".cards").append(c);
    }
    el("#empty").hidden = count > 0;
    el("#results").textContent = count + (count === 1 ? " Gerät" : " Geräte");
  }
  document.querySelectorAll("[data-filter]").forEach(
    (b) =>
      (b.onclick = () => {
        el(".on").classList.remove("on");
        b.classList.add("on");
        brand = b.dataset.filter;
        update();
      }),
  );
  document.querySelectorAll("select").forEach((s) => (s.onchange = update));
  el(".search input").oninput = update;
  update();
}
document
  .querySelectorAll("[data-confirm]")
  .forEach((f) => (f.onsubmit = () => confirm("Verbindlich speichern?")));
if (el("[data-copy]"))
  el("[data-copy]").onclick = async (e) => {
    await navigator.clipboard.writeText(el("[readonly]").value);
    e.target.textContent = "Kopiert";
  };
const country = el("select[name=country]"),
  total = el("output[data-eu]");
if (country && total) {
  function updateShipping() {
    const foreign = country.value !== "DE";
    el("#domestic").hidden = foreign;
    el("#foreign").hidden = !foreign;
    const eta = el("#bagEta");
    if (eta) eta.textContent = foreign ? eta.dataset.eu : eta.dataset.de;
    total.value = foreign ? total.dataset.eu : total.dataset.de;
  }
  country.addEventListener("change", updateShipping);
  window.addEventListener("pageshow", updateShipping);
  updateShipping();
}
if (el("#reveal")) {
  el("#reveal").onclick = () => {
    const field = el(".pass input"),
      show = field.type === "password";
    field.type = show ? "text" : "password";
    el("#reveal").setAttribute("aria-pressed", String(show));
    el("#reveal").setAttribute(
      "aria-label",
      show ? "Passwort ausblenden" : "Passwort anzeigen",
    );
    el("#reveal img").src = show ? "/i/eye-off.svg" : "/i/eye.svg";
  };
}
const menu = el("#menuToggle"),
  links = el("#mobileLinks");
function setMenu(open) {
  links.hidden = !open;
  menu.setAttribute("aria-expanded", String(open));
}
if (menu && links) {
  menu.onclick = () => setMenu(links.hidden);
  links.onclick = () => setMenu(false);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !links.hidden) {
      setMenu(false);
      menu.focus();
    }
  });
}
if (country && el("#cartMethods")) {
  let version = 0;
  async function refreshMethods() {
    const request = ++version,
      section = el("#cartMethods");
    const submit = el(".placeOrder");
    submit.disabled = true;
    section.hidden = true;
    try {
      const response = await fetch(
        "/cart/methods?country=" + encodeURIComponent(country.value),
      );
      if (!response.ok) throw Error();
      const html = await response.text();
      if (request === version) {
        section.outerHTML = html;
        submit.disabled = !el("#cartMethods input:enabled");
      }
    } catch {
      if (request === version) {
        section.textContent =
          "Zahlungsarten nicht verfügbar. Bitte die Seite neu laden.";
        section.hidden = false;
      }
    }
  }
  country.addEventListener("change", refreshMethods);
  window.addEventListener("pageshow", () => {
    if (country.value !== "DE") refreshMethods();
  });
}
const sell = el("#sell");
if (sell) {
  const fields = sell.elements,
    keys = ["sku", "grade", "battery", "functional", "unlocked", "safe"];
  let serial = 0;
  function showQuote(active) {
    el("#seller").hidden = !active;
    el(".estimate a").hidden = !active;
    el("#seller button").disabled = !active;
  }
  async function quote() {
    const id = ++serial;
    showQuote(false);
    el("#estimate").textContent = "—";
    el("#quoteMessage").textContent = "Bitte beantworte alle Fragen zum Gerät.";
    const sealed = fields.grade.value === "Neu & versiegelt";
    for (const [selector, hide] of [
      ["#sealCheck", !sealed],
      ["#usedCheck", sealed],
    ]) {
      const group = el(selector);
      group.hidden = hide;
      for (const field of group.querySelectorAll("input")) {
        field.disabled = hide;
        if (hide) field.checked = false;
      }
    }
    const questions = sealed ? ["sku", "grade", "seal", "intact"] : keys;
    const value = (k) =>
      fields[k].type === "checkbox" && !fields[k].checked
        ? ""
        : fields[k].value;
    const answered = questions.slice(1).filter(value).length;
    el("#answerProgress").max = questions.length - 1;
    el("#answerProgress").value = answered;
    el("#completed").textContent = answered + " von " + (questions.length - 1);
    const warning =
      fields.safe.value === "no"
        ? "Bitte nicht versenden. Bei möglichen Akkuschäden ist kein Ankauf möglich."
        : fields.functional.value === "no" || fields.unlocked.value === "no"
          ? "Bei Defekten oder Sperren ist kein automatischer Ankauf möglich. Bitte nicht einsenden."
          : ["low", "unknown"].includes(fields.battery.value)
            ? "Für ein automatisches Angebot muss die Akkukapazität bekannt sein und mindestens 80 % betragen."
            : "";
    el("#conditionNotice").textContent = warning;
    el("#conditionNotice").hidden = !warning;
    fields.amount.value = fields.stamp.value = "";
    if (warning) {
      el("#quoteMessage").textContent = warning;
      return;
    }
    const body = new URLSearchParams();
    for (const k of questions) {
      if (!value(k)) return;
      body.set(k, fields[k].value);
    }
    try {
      const r = await fetch("/bewerten", { method: "POST", body });
      const q = await r.json();
      if (id !== serial) return;
      if (!r.ok) {
        el("#quoteMessage").textContent = q.error;
        return;
      }
      fields.inquiry.value = q.inquiry ? "yes" : "no";
      for (const k of ["street", "zip", "city", "country"]) {
        fields[k].disabled = !!q.inquiry;
        fields[k].closest("label").hidden = !!q.inquiry;
      }
      el("#shippingHint").hidden = !!q.inquiry;
      el("#seller button").textContent = q.inquiry
        ? "Schätzung prüfen lassen →"
        : "Ankauf anfragen →";
      el("#estimate").textContent = q.price;
      if (q.inquiry) {
        fields.amount.value = q.amount;
        el("#quoteMessage").textContent =
          q.grade +
          " · Unverbindliche Schätzung. Wir bestätigen den Preis vor dem Versand über deinen persönlichen Statuslink.";
        showQuote(true);
        return;
      }
      el("#quoteMessage").textContent =
        "Bewertung: " +
        q.grade +
        (q.fallback ? " · Preisbasis: Wie neu" : "") +
        " · vorbehaltlich der Prüfung vor Ort.";
      fields.amount.value = q.amount;
      fields.stamp.value = q.stamp;
      showQuote(true);
    } catch {
      if (id === serial)
        el("#quoteMessage").textContent =
          "Bewertung nicht verfügbar. Bitte später erneut versuchen.";
    }
  }
  fields.sku.onchange = quote;
  el("#assessment").addEventListener("change", quote);
  window.addEventListener("pageshow", quote);
}

for (const input of document.querySelectorAll("#abschlag input")) {
  const update = () => {
    const rate = Number(input.value.replace(",", "."));
    input.parentElement.querySelector("output").textContent = input.validity
      .valid
      ? "Bei 500 € → " +
        (5 * (100 - rate)).toLocaleString("de-DE", {
          style: "currency",
          currency: "EUR",
        })
      : "Bitte 25 bis 30 % eingeben.";
  };
  input.addEventListener("input", () => {
    document.querySelector("#abschlag [role=status]")?.remove();
    update();
  });
}

for (const button of document.querySelectorAll(".fillRef")) {
  button.addEventListener("click", () => {
    const details = el("#priceRefs"),
      form = details.querySelector('form[action="/admin/ankauf/preis"]');
    details.open = true;
    form.reset();
    form.elements.model.value = button.dataset.model;
    form.elements.model.dispatchEvent(new Event("input"));
    form.elements.storage.value = button.dataset.size;
    form.elements.source.focus();
  });
}
