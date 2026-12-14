import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getFirestore, doc, getDoc } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig } from "./config.js";

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);

const DEFAULT_FOOTER = {
  titulo: "MUSA",
  descripcion: "Grupo Estudiantil de la Universidad La Salle Bajío para Promoción y Educación en Salud a través de la Arteterapia.",
  direccion: "Universidad La Salle Bajío · Campus Campestre",
  instagramTexto: "@musa.lasallebjx",
  instagramUrl: "https://www.instagram.com/musa.lasallebjx/",
  correo: "lasallebjx@somosmusa.com.mx",
  copyright: "© 2026 Red MUSA - Grupos Estudiantiles - La Salle Bajío - WebDesign:"
};

const escHtml = (s) =>
  String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

function buildHeaderHtml() {
  return `
    <header class="musa-uni-header" id="musa-uni-header">
      <div class="musa-uni-header-inner">
        <a href="index.html" class="musa-uni-logos" aria-label="Inicio MUSA La Salle Bajío">
          <img id="uni-logo-musa" alt="MUSA" style="display:none;" />
          <img id="uni-logo-grupos" alt="Grupos Estudiantiles La Salle Bajío" style="display:none;" />
          <span id="uni-brand-fallback" class="musa-uni-brand-fallback">MUSA · La Salle Bajío</span>
        </a>
        <nav class="musa-uni-nav" aria-label="Navegación principal">
          <a href="actividades.html" class="musa-nav-pill pill-lilac">Actividades</a>
          <a href="blog.html" class="musa-nav-pill pill-blue">Blog</a>
          <div class="musa-menu-dropdown" id="musa-menu-dropdown">
            <button type="button" class="musa-nav-pill pill-purple" id="musa-menu-trigger" aria-expanded="false">Menú ▾</button>
            <div class="musa-menu-panel" id="musa-menu-panel">
              <a href="nosotros.html" class="musa-menu-link">Nosotros</a>
              <a href="[https://portal.somosmusa.com.mx/](https://portal.somosmusa.com.mx/)" class="musa-menu-link">PORTAL MUSA</a>
              <a href="registro.html" class="musa-menu-link is-highlight">QUIERO UNIRME</a>
            </div>
          </div>
        </nav>
      </div>
    </header>
  `;
}

function buildFooterHtml(f) {
  return `
    <footer class="musa-uni-footer" id="musa-uni-footer">
      <div class="musa-uni-footer-main">
        <div class="musa-footer-col musa-footer-info">
          <h3 class="musa-footer-title">${escHtml(f.titulo)}</h3>
          <p class="musa-footer-desc">${escHtml(f.descripcion)}</p>
          <ul class="musa-footer-contact-list">
            <li>
              <span class="musa-footer-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>
              </span>
              <span>${escHtml(f.direccion)}</span>
            </li>
            <li>
              <span class="musa-footer-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M7.8 2h8.4C19.4 2 22 4.6 22 7.8v8.4a5.8 5.8 0 0 1-5.8 5.8H7.8C4.6 22 2 19.4 2 16.2V7.8A5.8 5.8 0 0 1 7.8 2zm-.2 2A3.6 3.6 0 0 0 4 7.6v8.8C4 18.39 5.61 20 7.6 20h8.8a3.6 3.6 0 0 0 3.6-3.6V7.6C20 5.61 18.39 4 16.4 4H7.6zm9.65 1.5a1.25 1.25 0 1 1 0 2.5 1.25 1.25 0 0 1 0-2.5zM12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10zm0 2a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"/></svg>
              </span>
              <a href="${escHtml(f.instagramUrl)}" target="_blank" rel="noopener">${escHtml(f.instagramTexto)}</a>
            </li>
            <li>
              <span class="musa-footer-ico" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5v2z"/></svg>
              </span>
              <a href="mailto:${escHtml(f.correo)}">${escHtml(f.correo)}</a>
            </li>
          </ul>
        </div>
        <div class="musa-footer-col musa-footer-links">
          <h3 class="musa-footer-title">ENLACES DE INTERÉS</h3>
          <ul>
            <li><a href="nosotros.html">› Sobre Nosotros</a></li>
            <li><a href="nosotros.html?Mision-Vision">› Misión y Visión</a></li>
            <li><a href="nosotros.html?responsabilidad">› Responsabilidad Social</a></li>
            <li><a href="aviso-privacidad.html">› Aviso de Privacidad</a></li>
            <li><a href="blog.html">› Blog</a></li>
            <a href="[https://portal.somosmusa.com.mx/](https://portal.somosmusa.com.mx/)">› Plataforma MUSA</a>
          </ul>
        </div>
      </div>
      <div class="musa-uni-footer-bottom">
        <span>${escHtml(f.copyright)}</span>
        <a href="https://picneas.app" target="_blank" rel="noopener" class="musa-picneas-link">{PICNEAS}</a>
      </div>
    </footer>
  `;
}

function initHeaderInteractions() {
  const header = document.getElementById("musa-uni-header");
  const dropdown = document.getElementById("musa-menu-dropdown");
  const trigger = document.getElementById("musa-menu-trigger");

  if (trigger && dropdown) {
    trigger.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = dropdown.classList.toggle("open");
      trigger.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      if (!dropdown.contains(e.target)) {
        dropdown.classList.remove("open");
        trigger.setAttribute("aria-expanded", "false");
      }
    });
  }

  // Ocultar header al bajar (scroll down), mostrar al subir (scroll up)
  let lastY = window.scrollY;
  window.addEventListener("scroll", () => {
    if (!header) return;
    const currentY = window.scrollY;
    if (currentY > lastY && currentY > 80) {
      header.classList.add("is-hidden");
      dropdown?.classList.remove("open");
    } else {
      header.classList.remove("is-hidden");
    }
    lastY = Math.max(0, currentY);
  }, { passive: true });
}

export async function mountMusaLayout() {
  const headerSlot = document.getElementById("musa-header-slot");
  const footerSlot = document.getElementById("musa-footer-slot");

  if (headerSlot) {
    headerSlot.innerHTML = buildHeaderHtml();
    initHeaderInteractions();
  }

  let footerData = { ...DEFAULT_FOOTER };

  try {
    const [imgSnap, contentSnap] = await Promise.all([
      getDoc(doc(db, "sitio", "imagenes")),
      getDoc(doc(db, "sitio", "contenido"))
    ]);

    if (imgSnap.exists()) {
      const imgs = imgSnap.data() || {};
      const logoMusa = imgs.logoHeaderMusa || imgs.logo || "";
      const logoGrupos = imgs.logoGrupos || "";
      let hasAny = false;
      const elM = document.getElementById("uni-logo-musa");
      const elG = document.getElementById("uni-logo-grupos");
      const elFb = document.getElementById("uni-brand-fallback");
      if (logoMusa && elM) { elM.src = logoMusa; elM.style.display = "block"; hasAny = true; }
      if (logoGrupos && elG) { elG.src = logoGrupos; elG.style.display = "block"; hasAny = true; }
      if (hasAny && elFb) elFb.style.display = "none";
    }

    if (contentSnap.exists()) {
      const c = contentSnap.data() || {};
      if (c.footer) footerData = { ...footerData, ...c.footer };
    }
  } catch (e) {
    console.warn("Usando valores por defecto en layout MUSA:", e);
  }

  if (footerSlot) {
    footerSlot.innerHTML = buildFooterHtml(footerData);
  }
}

// Auto-montaje si la página contiene los contenedores
if (document.getElementById("musa-header-slot") || document.getElementById("musa-footer-slot")) {
  mountMusaLayout();
}
