for (const button of document.querySelectorAll(".peek")) {
  button.onclick = () => {
    const input = button.previousElementSibling,
      show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute(
      "aria-label",
      show ? "Passwort ausblenden" : "Passwort anzeigen",
    );
    button.querySelector("img").src = show ? "/i/eye-off.svg" : "/i/eye.svg";
  };
}
for (const b of document.querySelectorAll("[data-disconnect]"))
  b.onclick = () =>
    confirm(
      "Verbindung trennen? Offene Zahlungen oder Etiketten können davon betroffen sein.",
    );
const galleryZoom = document.querySelector("#zoom");
if (galleryZoom) {
  const main = document.querySelector("#productImage"),
    full = galleryZoom.querySelector("img");
  document.querySelector(".enlarge").onclick = () => galleryZoom.showModal();
  galleryZoom.onclick = (e) => {
    if (e.target === galleryZoom) galleryZoom.close();
  };
  const photos = [...document.querySelectorAll(".thumbs button")];
  for (const b of photos)
    b.onclick = () => {
      for (const c of photos) c.setAttribute("aria-pressed", String(c === b));
      main.src = full.src = b.querySelector("img").src;
    };
  galleryZoom.onkeydown = (e) => {
    if (!photos.length || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
    const i = photos.findIndex(
      (b) => b.getAttribute("aria-pressed") === "true",
    );
    photos[
      (i + (e.key === "ArrowRight" ? 1 : -1) + photos.length) % photos.length
    ].click();
  };
}
const files = document.querySelector("#photoFiles");
if (files) {
  const form = files.form,
    info = document.querySelector("#photoStatus"),
    preview = document.querySelector("#photoPreview");
  function show() {
    preview.replaceChildren();
    for (const path of [
      form.elements.photo.value,
      ...form.elements.gallery.value.split("\n"),
    ].filter(Boolean)) {
      const img = document.createElement("img");
      img.src = path;
      img.alt = "Produktfoto";
      preview.append(img);
    }
  }
  show();
  files.onchange = async () => {
    if (!files.files.length) return;
    if (
      files.files.length > 6 ||
      [...files.files].some((x) => x.size > 5242880)
    ) {
      info.textContent = "Bitte maximal sechs Bilder mit je 5 MB wählen.";
      return;
    }
    const body = new FormData();
    for (const f of files.files) body.append("photos", f);
    files.disabled = form.querySelector("[type=submit]").disabled = true;
    info.textContent = "Bilder werden verarbeitet …";
    try {
      const r = await fetch("/admin/photos", { method: "POST", body });
      if (!r.ok) throw Error();
      const [photo, ...rest] = await r.json();
      form.elements.photo.value = photo;
      form.elements.gallery.value = rest.join("\n");
      show();
      info.textContent =
        "Fotos bereit. Gerät speichern, um die Änderungen zu übernehmen.";
    } catch {
      info.textContent =
        "Upload fehlgeschlagen. Prüfe Bildformat, Größe und Anmeldung.";
    } finally {
      files.disabled = form.querySelector("[type=submit]").disabled = false;
    }
  };
}

const orderFind = document.querySelector("#orderFind");
if (orderFind) {
  const state = document.querySelector("#orderState");
  function searchOrders() {
    let count = 0;
    for (const order of document.querySelectorAll("[data-order]")) {
      order.hidden =
        !!(state.value && order.dataset.order !== state.value) ||
        !order.textContent
          .toLowerCase()
          .includes(orderFind.value.toLowerCase().trim());
      if (!order.hidden) count++;
    }
    document.querySelector("#noOrders").hidden = count > 0;
  }
  orderFind.oninput = state.onchange = searchOrders;
  searchOrders();
}

const referenceSearch = document.querySelector("#refSearch");
if (referenceSearch) {
  const referenceForm = document.querySelector(
    'form[action="/admin/ankauf/preis"]',
  );
  const model = referenceForm.elements.model,
    size = referenceForm.elements.storage;
  model.oninput = () => {
    size.value = "";
    const choice = [...model.list.options].find((x) => x.value === model.value);
    size.list.replaceChildren(
      ...(choice?.dataset.sizes.split(",") || []).map((s) => new Option(s, s)),
    );
  };
  referenceSearch.oninput = () => {
    const term = referenceSearch.value.trim().toLowerCase();
    for (const item of document.querySelectorAll("[data-reference]"))
      item.hidden = !item.textContent.toLowerCase().includes(term);
  };
}
