const el = (s) => document.querySelector(s);
if (el(".cards")) {
  let brand = "";
  function update() {
    let cards = [...document.querySelectorAll(".card")],
      count = 0,
      sort = +el("#sort").value;
    cards.sort((a, b) =>
      sort
        ? (a.dataset.price - b.dataset.price) * sort
        : a.dataset.id - b.dataset.id,
    );
    for (let c of cards) {
      let d = c.dataset;
      c.hidden = !!(
        (brand && brand !== d.brand) ||
        ["grade", "storage"].some(
          (k) => el("#" + k).value && el("#" + k).value !== d[k],
        ) ||
        !c.textContent
          .toLowerCase()
          .includes(el(".search input").value.trim().toLowerCase())
      );
      if (!c.hidden) count++;
      el(".cards").append(c);
    }
    el("#empty").hidden = count > 0;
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
