import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, getDoc, collection, addDoc, getDocs, query, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ORG_CONFIG } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const MAIL_API_URL = ORG_CONFIG.mailApiUrl;

const comunidadDropdown = document.getElementById("comunidad-dropdown");
document.getElementById("comunidad-trigger").addEventListener("click", (e) => {
  e.stopPropagation();
  comunidadDropdown.classList.toggle("open");
});
document.addEventListener("click", (e) => {
  if (!comunidadDropdown.contains(e.target)) comunidadDropdown.classList.remove("open");
});

getDoc(doc(db, "sitio", "imagenes")).then((snap) => {
  if (!snap.exists()) return;
  const fsImages = snap.data() || {};
  const logoMusa = fsImages.logoHeaderMusa || fsImages.logo || "";
  const logoGrupos = fsImages.logoGrupos || "";
  let hasAnyLogo = false;
  if (logoMusa) {
    const imgM = document.getElementById("header-logo-musa");
    imgM.src = logoMusa;
    imgM.style.display = "block";
    hasAnyLogo = true;
  }
  if (logoGrupos) {
    const imgG = document.getElementById("header-logo-grupos");
    imgG.src = logoGrupos;
    imgG.style.display = "block";
    hasAnyLogo = true;
  }
  if (hasAnyLogo) document.getElementById("header-brand-fallback").style.display = "none";
}).catch(() => {});

let currentEvent = null;
let currentEventId = "";
let currentOcupadosReal = 0;

const regModal = document.getElementById("reg-modal");
const progSelect = document.getElementById("reg-programa");
const progOtroWrap = document.getElementById("reg-programa-otro-wrap");
const progOtroInput = document.getElementById("reg-programa-otro");

async function obtenerConteoRealInscritos(eventoId) {
  try {
    const q = query(collection(db, "registros_eventos"), where("eventoId", "==", eventoId));
    const snap = await getDocs(q);
    return snap.size;
  } catch (err) {
    console.warn("Error leyendo registros del evento:", err);
    return Number(currentEvent?.inscritosCount || 0);
  }
}

function actualizarEstadoCupoUI() {
  const pillsEl = document.getElementById("ev-pills");
  const ctaWrap = document.getElementById("ev-cta-wrap");
  const openBtn = document.getElementById("open-reg-modal-btn");
  const fullNote = document.getElementById("ev-full-note");

  const cupoMax = parseInt(currentEvent?.cupo || currentEvent?.cupoMaximo || "0", 10) || 0;
  const tieneCupo = cupoMax > 0;
  const disponibles = tieneCupo ? Math.max(0, cupoMax - currentOcupadosReal) : null;
  const lleno = tieneCupo && disponibles <= 0;
  const pocos = tieneCupo && !lleno && (disponibles <= 5 || disponibles / cupoMax <= 0.25);

  if (currentEvent && pillsEl) {
    const basePills = [];
    if (currentEvent.fecha) basePills.push(`<span class="ev-pill">${currentEvent.fecha}</span>`);
    if (currentEvent.hora) basePills.push(`<span class="ev-pill">${currentEvent.hora}</span>`);
    if (currentEvent.lugar) basePills.push(`<span class="ev-pill">${currentEvent.lugar}</span>`);

    if (tieneCupo) {
      if (lleno) {
        basePills.push(`<span class="ev-pill cupo-full">CUPO LLENO</span>`);
      } else if (pocos) {
        basePills.push(`<span class="ev-pill" style="background:#fffaeb; color:#b54708; border:1.5px solid #b54708;">POCOS LUGARES (${disponibles})</span>`);
      } else {
        basePills.push(`<span class="ev-pill cupo-ok">CUPO LIMITADO (${disponibles} disp.)</span>`);
      }
    }
    pillsEl.innerHTML = basePills.join("");
  }

  if (currentEvent?.habilitarRegistro !== false && ctaWrap) {
    ctaWrap.style.display = "flex";
    if (lleno) {
      openBtn.disabled = true;
      openBtn.textContent = "CUPO LLENO";
      if (fullNote) fullNote.style.display = "inline";
    } else {
      openBtn.disabled = false;
      openBtn.textContent = "REGISTRARME";
      if (fullNote) fullNote.style.display = "none";
    }
  }
}

function abrirModalRegistro() {
  const cupoMax = parseInt(currentEvent?.cupo || currentEvent?.cupoMaximo || "0", 10) || 0;
  if (cupoMax > 0 && currentOcupadosReal >= cupoMax) {
    actualizarEstadoCupoUI();
    return;
  }
  document.getElementById("ev-success-box").style.display = "none";
  document.getElementById("success-qr-wrap").style.display = "none";
  document.getElementById("ev-form-header").style.display = "block";
  document.getElementById("ev-reg-form").style.display = "block";
  document.getElementById("reg-status").textContent = "";
  regModal.classList.add("open");
}

function cerrarModalRegistro() {
  regModal.classList.remove("open");
}

document.getElementById("open-reg-modal-btn").addEventListener("click", abrirModalRegistro);
document.getElementById("close-reg-modal-btn").addEventListener("click", cerrarModalRegistro);
document.getElementById("ev-back-btn").addEventListener("click", cerrarModalRegistro);
regModal.addEventListener("click", (e) => {
  if (e.target === regModal) cerrarModalRegistro();
});

progSelect.addEventListener("change", () => {
  const esOtro = progSelect.value === "__OTRO__";
  progOtroWrap.style.display = esOtro ? "block" : "none";
  progOtroInput.required = esOtro;
  if (!esOtro) progOtroInput.value = "";
});

function renderMasInformacion(ev) {
  const card = document.getElementById("ev-more-info-card");
  const tabsBar = document.getElementById("more-tabs-bar");
  const tabsContent = document.getElementById("more-tabs-content");

  const paneles = Array.isArray(ev.panelesInfo) ? ev.panelesInfo.filter((p) => p && (p.titulo || p.contenido)) : [];
  const programa = Array.isArray(ev.programaEvento) ? ev.programaEvento.filter((item) => item && (item.actividad || item.texto)) : [];

  const tabs = [];
  paneles.forEach((p, idx) => tabs.push({
    id: `panel_${idx}`,
    label: p.titulo || `Información ${idx + 1}`,
    tipo: "texto",
    titulo: p.titulo || "",
    contenido: p.contenido || ""
  }));
  if (programa.length) {
    tabs.push({ id: "programa", label: "Programa", tipo: "programa", titulo: "Programa del Evento", items: programa });
  }
  if (!tabs.length) {
    card.style.display = "none";
    return;
  }

  card.style.display = "block";
  function activarTab(tabId) {
    tabsBar.querySelectorAll(".more-tab-btn").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tabId));
    const tab = tabs.find((t) => t.id === tabId) || tabs[0];
    if (tab.tipo === "programa") {
      tabsContent.innerHTML = `
        <h3 class="more-panel-title">${tab.titulo}</h3>
        <div class="program-grid">
          ${tab.items.map((row) => row.tipo === "descanso"
            ? `<div class="program-break">${row.texto || "Descanso"}</div>`
            : `<div class="program-row"><div class="program-cell">${row.hora || "-"}</div><div class="program-cell">${row.actividad || "-"}</div><div class="program-cell">${row.imparte || "-"}</div></div>`
          ).join("")}
        </div>
      `;
    } else {
      tabsContent.innerHTML = `<h3 class="more-panel-title">${tab.titulo}</h3><div class="more-panel-text">${marked.parse(tab.contenido || "")}</div>`;
    }
  }
  tabsBar.innerHTML = tabs.map((t) => `<button type="button" class="more-tab-btn" data-tab="${t.id}">${t.label}</button>`).join("");
  tabsBar.querySelectorAll(".more-tab-btn").forEach((btn) => btn.addEventListener("click", () => activarTab(btn.dataset.tab)));
  activarTab(tabs[0].id);
}

async function cargarEvento() {
  currentEventId = new URLSearchParams(window.location.search).get("id") || "";
  const loading = document.getElementById("ev-loading");
  if (!currentEventId) {
    loading.textContent = "No se especificó ningún evento.";
    return;
  }

  try {
    const [snap, ocupados] = await Promise.all([
      getDoc(doc(db, "eventos", currentEventId)),
      obtenerConteoRealInscritos(currentEventId)
    ]);

    if (!snap.exists()) {
      loading.textContent = "No se encontró el evento solicitado.";
      return;
    }
    currentEvent = snap.data();
    if (currentEvent.archivado) {
      loading.textContent = "Este evento ya no está disponible.";
      return;
    }
    currentOcupadosReal = ocupados;

    document.documentElement.style.setProperty("--ev-bg", currentEvent.colorFondo || "#fcfbf5");
    document.documentElement.style.setProperty("--ev-accent", currentEvent.colorAcento || "#4a145c");
    document.title = `${currentEvent.titulo || "Evento"} | MUSA La Salle Bajío`;
    document.getElementById("ev-title").textContent = currentEvent.titulo || "Evento MUSA";

    if (currentEvent.flyer) {
      document.getElementById("ev-flyer-img").src = currentEvent.flyer;
      document.getElementById("ev-flyer-wrap").style.display = "block";
    }

    actualizarEstadoCupoUI();
    document.getElementById("ev-info-body").innerHTML = marked.parse(currentEvent.infoCompleta || currentEvent.descripcionRapida || "");

    const extraContainer = document.getElementById("ev-extra-questions");
    const preguntas = Array.isArray(currentEvent.preguntasExtra) ? currentEvent.preguntasExtra : [];
    if (preguntas.length) {
      extraContainer.innerHTML = preguntas.map((preg, idx) => `
        <div class="form-group">
          <label for="extra-q-${idx}">${preg}</label>
          <input type="text" id="extra-q-${idx}" class="extra-q-input" data-question="${preg.replace(/"/g, '&quot;')}" required placeholder="Tu respuesta..." />
        </div>
      `).join("");
    }

    renderMasInformacion(currentEvent);
    loading.style.display = "none";
    document.getElementById("ev-content").style.display = "flex";
  } catch (err) {
    console.error(err);
    loading.textContent = "Error al cargar el evento.";
  }
}

document.getElementById("ev-reg-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("reg-submit-btn");
  const status = document.getElementById("reg-status");
  btn.disabled = true;
  status.textContent = "Verificando disponibilidad y enviando registro...";
  status.className = "status-msg";

  try {
    const [freshSnap, ocupadosActuales] = await Promise.all([
      getDoc(doc(db, "eventos", currentEventId)),
      obtenerConteoRealInscritos(currentEventId)
    ]);

    if (!freshSnap.exists() || freshSnap.data().archivado) {
      status.textContent = "Este evento ya no está disponible para registrarse.";
      status.className = "status-msg err";
      document.getElementById("ev-reg-form").style.display = "none";
      return;
    }
    currentEvent = { ...currentEvent, ...freshSnap.data() };
    currentOcupadosReal = ocupadosActuales;

    const cupoMax = parseInt(currentEvent?.cupo || currentEvent?.cupoMaximo || "0", 10) || 0;
    if (cupoMax > 0 && currentOcupadosReal >= cupoMax) {
      actualizarEstadoCupoUI();
      cerrarModalRegistro();
      return;
    }

    const nombre = document.getElementById("reg-nombre").value.trim();
    const correo = document.getElementById("reg-correo").value.trim();
    const matricula = document.getElementById("reg-matricula").value.trim();
    const semestre = document.getElementById("reg-semestre").value;
    const programaFinal = progSelect.value === "__OTRO__" ? progOtroInput.value.trim() : progSelect.value;

    const respuestasExtra = {};
    document.querySelectorAll(".extra-q-input").forEach((inp) => {
      respuestasExtra[inp.dataset.question] = inp.value.trim();
    });

    const docRef = await addDoc(collection(db, "registros_eventos"), {
      eventoId: currentEventId,
      eventoTitulo: currentEvent?.titulo || "",
      nombre,
      correo,
      matricula,
      programa: programaFinal,
      semestre,
      respuestasExtra,
      asistio: false,
      registradoEn: Date.now()
    });

    currentOcupadosReal += 1;
    actualizarEstadoCupoUI();

    const requiereQR = Boolean(currentEvent?.requiereQR);
    const qrData = `MUSA|${currentEventId}|${docRef.id}`;
    const qrUrl = requiereQR ? `https://api.qrserver.com/v1/create-qr-code/?size=280x280&data=${encodeURIComponent(qrData)}` : "";

    fetch(MAIL_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre,
        correo,
        eventoTitulo: currentEvent?.titulo || "",
        fecha: currentEvent?.fecha || "",
        hora: currentEvent?.hora || "",
        lugar: currentEvent?.lugar || "",
        requiereQR,
        registroId: docRef.id,
        qrData,
        qrUrl
      })
    }).catch((mailErr) => console.warn("Error enviando correo:", mailErr));

    document.getElementById("ev-reg-form").reset();
    progOtroWrap.style.display = "none";
    progOtroInput.required = false;
    status.textContent = "";

    document.getElementById("ev-form-header").style.display = "none";
    document.getElementById("ev-reg-form").style.display = "none";

    if (requiereQR) {
      document.getElementById("success-qr-img").src = qrUrl;
      document.getElementById("success-qr-wrap").style.display = "block";
    }
    document.getElementById("ev-success-box").style.display = "block";
  } catch (err) {
    console.error(err);
    status.textContent = "No se pudo guardar tu registro. Intenta de nuevo.";
    status.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

cargarEvento();
