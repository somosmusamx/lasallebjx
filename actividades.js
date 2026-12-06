import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);

function esFechaPasada(fechaOrden) {
  if (!fechaOrden) return false;
  const hoyStr = new Date().toISOString().slice(0, 10);
  return String(fechaOrden) < hoyStr;
}
document.addEventListener("click", (e) => {
  if (!comunidadDropdown.contains(e.target)) comunidadDropdown.classList.remove("open");
});

const diaDelMes = new Date().getDate();
const promoPopup = document.getElementById("monthly-join-popup");
if (diaDelMes >= 1 && diaDelMes <= 5 && !sessionStorage.getItem("musa_promo_cerrado")) {
  promoPopup.classList.add("open");
}
document.getElementById("close-promo-btn").addEventListener("click", () => {
  promoPopup.classList.remove("open");
  sessionStorage.setItem("musa_promo_cerrado", "1");
});
promoPopup.addEventListener("click", (e) => {
  if (e.target === promoPopup) {
    promoPopup.classList.remove("open");
    sessionStorage.setItem("musa_promo_cerrado", "1");
  }
});

let carouselItems = [];
let currentSlide = 0;
let carouselTimer = null;

function obtenerMesTexto(ev) {
  if (ev.mes && ev.mes.trim()) return ev.mes.trim().toUpperCase();
  if (ev.fechaOrden && ev.fechaOrden.includes("-")) {
    const [y, m] = ev.fechaOrden.split("-").map(Number);
    const meses = [
      "ENERO", "FEBRERO", "MARZO", "ABRIL", "MAYO", "JUNIO",
      "JULIO", "AGOSTO", "SEPTIEMBRE", "OCTUBRE", "NOVIEMBRE", "DICIEMBRE"
    ];
    return `${meses[m - 1]} ${y}`;
  }
  return "PRÓXIMAMENTE";
}

function renderCarousel() {
  const band = document.getElementById("carousel-band");
  const content = document.getElementById("carousel-content");
  const dotsWrap = document.getElementById("carousel-dots");
  const prevBtn = document.getElementById("carousel-prev");
  const nextBtn = document.getElementById("carousel-next");

  if (!carouselItems.length) {
    band.classList.remove("has-items");
    return;
  }
  band.classList.add("has-items");
  const item = carouselItems[currentSlide];
  const multiple = carouselItems.length > 1;
  prevBtn.classList.toggle("is-hidden", !multiple);
  nextBtn.classList.toggle("is-hidden", !multiple);

  let btnHtml = "";
  if (item.mostrarBoton && item.botonLink) {
    const external = item.botonLink.startsWith("http");
    btnHtml = `<a href="${item.botonLink}" ${external ? 'target="_blank" rel="noopener"' : ""} class="musa-btn">${item.botonTexto || "Conoce Más"}</a>`;
  }

  content.innerHTML = `
    <div class="carousel-slide">
      <div class="carousel-flyer">${item.imagen ? `<img src="${item.imagen}" alt="${item.titulo || "Destacado"}">` : "Imagen / Flyer"}</div>
      <div class="carousel-body">
        <span class="carousel-badge">${item.etiqueta}</span>
        <h2 class="carousel-title">${item.titulo || ""}</h2>
        <p class="carousel-desc">${item.descripcion || ""}</p>
        ${btnHtml}
      </div>
    </div>
  `;

  dotsWrap.innerHTML = multiple
    ? carouselItems.map((_, idx) => `<button type="button" class="carousel-dot ${idx === currentSlide ? "is-active" : ""}" data-idx="${idx}" aria-label="Ir a diapositiva ${idx + 1}"></button>`).join("")
    : "";
  dotsWrap.querySelectorAll(".carousel-dot").forEach((dot) => {
    dot.addEventListener("click", () => {
      currentSlide = Number(dot.dataset.idx);
      renderCarousel();
      reiniciarAutoplay();
    });
  });
}

function reiniciarAutoplay() {
  if (carouselTimer) clearInterval(carouselTimer);
  if (carouselItems.length > 1) {
    carouselTimer = setInterval(() => {
      currentSlide = (currentSlide + 1) % carouselItems.length;
      renderCarousel();
    }, 7000);
  }
}

document.getElementById("carousel-prev").addEventListener("click", () => {
  if (carouselItems.length < 2) return;
  currentSlide = (currentSlide - 1 + carouselItems.length) % carouselItems.length;
  renderCarousel();
  reiniciarAutoplay();
});
document.getElementById("carousel-next").addEventListener("click", () => {
  if (carouselItems.length < 2) return;
  currentSlide = (currentSlide + 1) % carouselItems.length;
  renderCarousel();
  reiniciarAutoplay();
});

function renderCupoBadge(ev, conteoRealMap) {
  const cupoMax = parseInt(ev.cupo || ev.cupoMaximo || "0", 10) || 0;
  if (cupoMax <= 0) return "";
  const ocupados = conteoRealMap.get(ev.id) ?? 0;
  const disponibles = Math.max(0, cupoMax - ocupados);

  if (disponibles <= 0) {
    return `<div class="cupo-badge is-full">CUPO LLENO</div>`;
  }
  if (disponibles <= 5 || disponibles / cupoMax <= 0.25) {
    return `<div class="cupo-badge is-low">POCOS LUGARES (${disponibles})</div>`;
  }
  return `<div class="cupo-badge">CUPO LIMITADO (${disponibles} disp.)</div>`;
}

async function cargarDatos() {
  const container = document.getElementById("activities-container");
  try {
    const [eventosSnap, sitioSnap, anunciosSnap, registrosSnap] = await Promise.all([
      getDocs(collection(db, "eventos")),
      getDocs(collection(db, "sitio")),
      getDocs(collection(db, "anuncios_carrusel")).catch(() => ({ forEach: () => {} })),
      getDocs(collection(db, "registros_eventos")).catch(() => ({ forEach: () => {} }))
    ]);

    const conteoRealMap = new Map();
    registrosSnap.forEach((docSnap) => {
      const evId = docSnap.data()?.eventoId;
      if (evId) conteoRealMap.set(evId, (conteoRealMap.get(evId) || 0) + 1);
    });

    const eventos = [];
    eventosSnap.forEach((docSnap) => {
      const event = { id: docSnap.id, ...docSnap.data() };
      if (!event.archivado) eventos.push(event);
    });
    eventos.sort((a, b) => (a.fechaOrden || "9999-99-99").localeCompare(b.fechaOrden || "9999-99-99"));

    const anuncios = [];
    let fsImages = {};
    sitioSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (docSnap.id === "imagenes") fsImages = d || {};
      else if ((docSnap.id.startsWith("anuncio_") || d.tipo === "anuncio") && !d.archivado) anuncios.push({ id: docSnap.id, ...d });
    });
    anunciosSnap.forEach((docSnap) => {
      const anuncio = { id: docSnap.id, ...docSnap.data() };
      if (!anuncio.archivado) anuncios.push(anuncio);
    });
    anuncios.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    const proximas = eventos.filter((ev) => !esFechaPasada(ev.fechaOrden));
    const pasadas = eventos
      .filter((ev) => esFechaPasada(ev.fechaOrden))
      .sort((a, b) => (b.fechaOrden || "").localeCompare(a.fechaOrden || ""));

    carouselItems = [
      ...anuncios.map((a) => ({
        etiqueta: "Anuncio",
        titulo: a.titulo,
        descripcion: a.descripcionRapida || a.descripcion || "",
        imagen: a.imagen,
        mostrarBoton: Boolean(a.mostrarBoton && a.botonLink),
        botonTexto: a.botonTexto || "Conoce Más",
        botonLink: a.botonLink || ""
      })),
      ...proximas.filter((ev) => ev.destacar === true).map((ev) => ({
        etiqueta: "Actividad Destacada",
        titulo: ev.titulo,
        descripcion: ev.descripcionRapida,
        imagen: ev.flyer,
        mostrarBoton: true,
        botonTexto: "Conoce Más",
        botonLink: `evento.html?id=${encodeURIComponent(ev.id)}`
      }))
    ];

    currentSlide = 0;
    renderCarousel();
    reiniciarAutoplay();

    if (!eventos.length) {
      container.innerHTML = `<div class="empty-card">Por el momento no hay actividades programadas. Visita <strong>@musa.lasallebjx</strong> en Instagram para mantenerte actualizado.</div>`;
      return;
    }

const renderTarjetaEvento = (ev, esPasada = false) => `
      <article class="event-card">
        <div class="event-flyer">${ev.flyer ? `<img src="${ev.flyer}" alt="${ev.titulo || "Flyer"}">` : "Imagen / Flyer"}</div>
        <div class="event-info">
          <div>
            <h3 class="event-title">${ev.titulo || "Evento MUSA"}</h3>
            <div class="event-meta">
              ${ev.fecha ? `<div><strong>Fecha:</strong> ${ev.fecha}</div>` : ""}
              ${ev.hora ? `<div><strong>Hora:</strong> ${ev.hora}</div>` : ""}
              ${ev.lugar ? `<div><strong>Lugar:</strong> ${ev.lugar}</div>` : ""}
              ${esPasada
                ? `<div class="cupo-badge" style="background:#fde68a; color:#78350f; border:1px solid #ca8a04; margin-top:0.35rem;">Actividad concluida</div>`
                : renderCupoBadge(ev, conteoRealMap)}
              ${ev.otorgaCreditos ? `<div class="cupo-badge" style="background:#fef9c3; color:#854d0e; border:1px solid #ca8a04; margin-top:0.35rem;">⭐ Otorga créditos</div>` : ""}
            </div>
            <p class="event-desc">${ev.descripcionRapida || ""}</p>
          </div>
          <div class="event-actions"><a href="evento.html?id=${encodeURIComponent(ev.id)}" class="musa-btn">Conoce Más</a></div>
        </div>
      </article>
    `;

    let html = "";

    // 1. Próximas actividades agrupadas por mes (orden cronológico)
    if (proximas.length) {
      const grupos = new Map();
      proximas.forEach((ev) => {
        const mes = obtenerMesTexto(ev);
        if (!grupos.has(mes)) grupos.set(mes, []);
        grupos.get(mes).push(ev);
      });
      grupos.forEach((lista, mes) => {
        html += `
          <section class="month-group">
            <h2 class="month-heading">${mes}</h2>
            ${lista.map((ev) => renderTarjetaEvento(ev, false)).join("")}
          </section>`;
      });
    } else {
      html += `<div class="empty-card" style="margin-bottom:2rem;">Por el momento no hay próximas actividades programadas. Visita <strong>@musa.lasallebjx</strong> en Instagram para mantenerte actualizado.</div>`;
    }

    // 2. Actividades pasadas (carrusel solo de flyers 4:5)
    if (pasadas.length) {
      const ocultarFlechas = pasadas.length <= 1 ? "is-hidden" : "";
      html += `
        <section class="month-group" style="margin-top:2.5rem; padding-top:1.75rem; border-top:2px dotted #8a7b94;">
          <h2 class="month-heading" style="color:var(--musa-deep-purple);">ACTIVIDADES PASADAS</h2>
          <div class="past-carousel-shell">
            <button type="button" class="past-carousel-btn ${ocultarFlechas}" id="past-prev-btn" aria-label="Actividad pasada anterior">‹</button>
            <div class="past-carousel-track" id="past-carousel-track">
              ${pasadas.map((ev) => `
                <a href="evento.html?id=${encodeURIComponent(ev.id)}" class="past-flyer-card" title="${(ev.titulo || "Ver actividad").replace(/"/g, "&quot;")}">
                  ${ev.flyer
                    ? `<img src="${ev.flyer}" alt="${(ev.titulo || "Flyer de actividad pasada").replace(/"/g, "&quot;")}" loading="lazy" />`
                    : `<span class="past-flyer-fallback">${ev.titulo || "Actividad MUSA"}</span>`}
                </a>
              `).join("")}
            </div>
            <button type="button" class="past-carousel-btn ${ocultarFlechas}" id="past-next-btn" aria-label="Siguiente actividad pasada">›</button>
          </div>
        </section>`;
    }

    container.innerHTML = html;

    const pastTrack = document.getElementById("past-carousel-track");
    const pastPrev = document.getElementById("past-prev-btn");
    const pastNext = document.getElementById("past-next-btn");
    if (pastTrack && pastPrev && pastNext) {
      const desplazarPasadas = (dir) => {
        const card = pastTrack.querySelector(".past-flyer-card");
        const paso = card ? card.getBoundingClientRect().width + 18 : 240;
        pastTrack.scrollBy({ left: dir * paso, behavior: "smooth" });
      };
      pastPrev.addEventListener("click", () => desplazarPasadas(-1));
      pastNext.addEventListener("click", () => desplazarPasadas(1));
    }
  } catch (err) {
    console.error(err);
    container.innerHTML = `<div class="empty-card">No se pudieron cargar las actividades.</div>`;
  }
}

cargarDatos();
