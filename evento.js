import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getFirestore, doc, getDoc, collection, addDoc, getDocs, query, where
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ORG_CONFIG } from "./config.js";

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const db = getFirestore(app);
const MAIL_API_URL = ORG_CONFIG.mailApiUrl;

const escHtml = (s) =>
  String(s || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const normalizarTexto = (txt) =>
  String(txt || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");

function esFechaPasada(fechaOrden) {
  if (!fechaOrden) return false;
  const hoyStr = new Date().toISOString().slice(0, 10);
  return String(fechaOrden) < hoyStr;
}

let currentEvent = null;
let currentEventId = "";
let currentOcupadosReal = 0;
let registradosCache = [];
let activeDynamicQuestions = [];

const regModal = document.getElementById("reg-modal");
const progSelect = document.getElementById("reg-programa");
const progOtroWrap = document.getElementById("reg-programa-otro-wrap");
const progOtroInput = document.getElementById("reg-programa-otro");

const inpNombre = document.getElementById("reg-nombre");
const inpCorreo = document.getElementById("reg-correo");
const inpMatricula = document.getElementById("reg-matricula");
const dupAlert = document.getElementById("ev-dup-alert");
const regSubmitBtn = document.getElementById("reg-submit-btn");

function verificarDuplicadoEventoEnVivo() {
  const nVal = normalizarTexto(inpNombre.value);
  const cVal = normalizarTexto(inpCorreo.value);
  const mVal = normalizarTexto(inpMatricula.value);

  const dupNombre = nVal.length >= 4 && registradosCache.some((r) => r.nombreNorm && r.nombreNorm === nVal);
  const dupCorreo = cVal.length >= 5 && registradosCache.some((r) => r.correo && r.correo === cVal);
  const dupMat = mVal.length >= 4 && registradosCache.some((r) => r.matricula && r.matricula === mVal);

  inpNombre.classList.toggle("is-dup-error", dupNombre);
  inpCorreo.classList.toggle("is-dup-error", dupCorreo);
  inpMatricula.classList.toggle("is-dup-error", dupMat);

  const esDup = dupNombre || dupCorreo || dupMat;
  dupAlert.classList.toggle("show", esDup);
  regSubmitBtn.disabled = esDup;
  return esDup;
}

inpNombre.addEventListener("input", verificarDuplicadoEventoEnVivo);
inpCorreo.addEventListener("input", verificarDuplicadoEventoEnVivo);
inpMatricula.addEventListener("input", verificarDuplicadoEventoEnVivo);

function renderDynamicForm(containerEl, questions = []) {
  if (!containerEl) return;
  if (!Array.isArray(questions) || !questions.length) {
    containerEl.innerHTML = "";
    return;
  }

  containerEl.innerHTML = questions.map((q) => {
    const reqMark = q.obligatoria ? ' <span style="color:var(--danger);">*</span>' : "";
    const imgHtml = q.imagen ? `<img src="${escHtml(q.imagen)}" alt="" class="dyn-q-img" />` : "";

    let inputHtml = "";
    if (q.tipo === "texto") {
      inputHtml = `<input type="text" data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""} placeholder="Tu respuesta..." />`;
    } else if (q.tipo === "parrafo") {
      inputHtml = `<textarea rows="3" data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""} placeholder="Escribe tu respuesta..."></textarea>`;
    } else if (q.tipo === "desplegable") {
      inputHtml = `<select data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""}><option value="">Selecciona una opción...</option>${(q.opciones || []).map((op) => `<option value="${escHtml(op)}">${escHtml(op)}</option>`).join("")}</select>`;
    } else if (q.tipo === "multiple") {
      inputHtml = `<div class="dyn-options-list">${(q.opciones || []).map((op) => `<label class="dyn-option-label"><input type="radio" name="dyn_${escHtml(q.id)}" data-dyn-input="${escHtml(q.id)}" value="${escHtml(op)}" ${q.obligatoria ? "required" : ""} /> ${escHtml(op)}</label>`).join("")}</div>`;
    } else if (q.tipo === "casillas") {
      inputHtml = `<div class="dyn-options-list">${(q.opciones || []).map((op) => `<label class="dyn-option-label"><input type="checkbox" data-dyn-input="${escHtml(q.id)}" value="${escHtml(op)}" /> ${escHtml(op)}</label>`).join("")}</div>`;
    }

    return `<div class="form-group" data-dyn-wrap="${escHtml(q.id)}" data-req="${q.obligatoria ? "1" : "0"}"><label>${escHtml(q.pregunta)}${reqMark}</label>${imgHtml}${inputHtml}</div>`;
  }).join("");

  const evaluarCondiciones = () => {
    const vals = {};
    questions.forEach((q) => {
      const inputs = [...containerEl.querySelectorAll(`[data-dyn-input="${q.id}"]`)];
      if (q.tipo === "multiple") vals[q.id] = inputs.find((i) => i.checked)?.value || "";
      else if (q.tipo === "casillas") vals[q.id] = inputs.filter((i) => i.checked).map((i) => i.value);
      else vals[q.id] = inputs[0]?.value?.trim() || "";
    });

    questions.forEach((q) => {
      const wrap = containerEl.querySelector(`[data-dyn-wrap="${q.id}"]`);
      if (!wrap) return;
      let visible = true;
      if (q.condicion?.activa && q.condicion.preguntaId) {
        const parentVal = vals[q.condicion.preguntaId];
        const esperado = q.condicion.valorEsperado || "";
        visible = Array.isArray(parentVal)
          ? parentVal.includes(esperado)
          : String(parentVal || "").toLowerCase() === esperado.toLowerCase();
      }
      wrap.style.display = visible ? "block" : "none";
      const isReq = wrap.dataset.req === "1";
      wrap.querySelectorAll("input, select, textarea").forEach((el) => {
        if (q.tipo !== "casillas") el.required = visible && isReq;
      });
    });
  };

  containerEl.oninput = evaluarCondiciones;
  containerEl.onchange = evaluarCondiciones;
  evaluarCondiciones();
}

function collectDynamicFormAnswers(containerEl, questions = []) {
  const result = {};
  if (!containerEl || !Array.isArray(questions)) return result;
  questions.forEach((q) => {
    const wrap = containerEl.querySelector(`[data-dyn-wrap="${q.id}"]`);
    if (!wrap || wrap.style.display === "none") return;
    const inputs = [...containerEl.querySelectorAll(`[data-dyn-input="${q.id}"]`)];
    if (q.tipo === "multiple") result[q.pregunta] = inputs.find((i) => i.checked)?.value || "";
    else if (q.tipo === "casillas") result[q.pregunta] = inputs.filter((i) => i.checked).map((i) => i.value).join(", ");
    else result[q.pregunta] = inputs[0]?.value?.trim() || "";
  });
  return result;
}

async function cargarRegistrosEvento(eventoId) {
  try {
    const q = query(collection(db, "registros_eventos"), where("eventoId", "==", eventoId));
    const snap = await getDocs(q);
    const lista = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      lista.push({
        nombreNorm: normalizarTexto(data.nombre),
        correo: normalizarTexto(data.correo),
        matricula: normalizarTexto(data.matricula)
      });
    });
    registradosCache = lista;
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

  const esPasada = esFechaPasada(currentEvent?.fechaOrden);
  const cupoMax = parseInt(currentEvent?.cupo || currentEvent?.cupoMaximo || "0", 10) || 0;
  const tieneCupo = !esPasada && cupoMax > 0;
  const disponibles = tieneCupo ? Math.max(0, cupoMax - currentOcupadosReal) : null;
  const lleno = tieneCupo && disponibles <= 0;
  const pocos = tieneCupo && !lleno && (disponibles <= 5 || disponibles / cupoMax <= 0.25);

  if (currentEvent && pillsEl) {
    const basePills = [];
    if (esPasada) basePills.push(`<span class="ev-pill" style="background:#fde68a; color:#78350f; border:1.5px solid #ca8a04;">Actividad concluida</span>`);
    if (currentEvent.fecha) basePills.push(`<span class="ev-pill">${escHtml(currentEvent.fecha)}</span>`);
    if (currentEvent.hora) basePills.push(`<span class="ev-pill">${escHtml(currentEvent.hora)}</span>`);
    if (currentEvent.lugar) basePills.push(`<span class="ev-pill">${escHtml(currentEvent.lugar)}</span>`);
    if (currentEvent.otorgaCreditos) {
      const textoCred = currentEvent.tipoCreditos ? `⭐ ${escHtml(currentEvent.tipoCreditos)}` : "⭐ Otorga créditos";
      basePills.push(`<span class="ev-pill" style="background:#fef9c3; color:#854d0e; border:1.5px solid #ca8a04;">${textoCred}</span>`);
    }

    if (tieneCupo) {
      if (lleno) basePills.push(`<span class="ev-pill cupo-full">CUPO LLENO</span>`);
      else if (pocos) basePills.push(`<span class="ev-pill" style="background:#fffaeb; color:#b54708; border:1.5px solid #b54708;">POCOS LUGARES (${disponibles})</span>`);
      else basePills.push(`<span class="ev-pill cupo-ok">CUPO LIMITADO (${disponibles} disp.)</span>`);
    }
    pillsEl.innerHTML = basePills.join("");
  }

  if (esPasada || currentEvent?.habilitarRegistro === false) {
    if (ctaWrap) ctaWrap.style.display = "none";
    return;
  }

  if (ctaWrap) {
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
    
    if (tieneCupo) {
      if (lleno) basePills.push(`<span class="ev-pill cupo-full">CUPO LLENO</span>`);
      else if (pocos) basePills.push(`<span class="ev-pill" style="background:#fffaeb; color:#b54708; border:1.5px solid #b54708;">POCOS LUGARES (${disponibles})</span>`);
      else basePills.push(`<span class="ev-pill cupo-ok">CUPO LIMITADO (${disponibles} disp.)</span>`);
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
  const credWarn = document.getElementById("success-creditos-warning");
  if (credWarn) credWarn.style.display = "none";
  document.getElementById("ev-form-header").style.display = "block";
  document.getElementById("ev-reg-form").style.display = "block";
  document.getElementById("reg-status").textContent = "";
  dupAlert.classList.remove("show");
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
        <h3 class="more-panel-title">${escHtml(tab.titulo)}</h3>
        <div class="program-grid">
          ${tab.items.map((row) => row.tipo === "descanso"
            ? `<div class="program-break">${escHtml(row.texto || "Descanso")}</div>`
            : `<div class="program-row"><div class="program-cell">${escHtml(row.hora || "-")}</div><div class="program-cell">${escHtml(row.actividad || "-")}</div><div class="program-cell">${escHtml(row.imparte || "-")}</div></div>`
          ).join("")}
        </div>`;
    } else {
      tabsContent.innerHTML = `<h3 class="more-panel-title">${escHtml(tab.titulo)}</h3><div class="more-panel-text">${marked.parse(tab.contenido || "")}</div>`;
    }
  }
  tabsBar.innerHTML = tabs.map((t) => `<button type="button" class="more-tab-btn" data-tab="${t.id}">${escHtml(t.label)}</button>`).join("");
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
      cargarRegistrosEvento(currentEventId)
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

    // MODO ENCUESTA HABILITADA: SOLO IMAGEN + BOTÓN INICIAR ENCUESTA
    if (currentEvent.encuestaActiva) {
      if (currentEvent.flyer) {
        document.getElementById("survey-flyer-img").src = currentEvent.flyer;
        document.getElementById("survey-flyer-wrap").style.display = "block";
      }
      document.getElementById("survey-start-btn").href = `encuesta.html?tipo=abierta&id=${encodeURIComponent(currentEventId)}`;
      loading.style.display = "none";
      document.getElementById("ev-survey-mode").style.display = "flex";
      return;
    }

    // MODO NORMAL
    document.getElementById("ev-title").textContent = currentEvent.titulo || "Evento MUSA";

    if (currentEvent.flyer) {
      document.getElementById("ev-flyer-img").src = currentEvent.flyer;
      document.getElementById("ev-flyer-wrap").style.display = "block";
    }

    actualizarEstadoCupoUI();
    document.getElementById("ev-info-body").innerHTML = marked.parse(currentEvent.infoCompleta || currentEvent.descripcionRapida || "");

    const extraContainer = document.getElementById("ev-extra-questions");
    if (Array.isArray(currentEvent.formularioExtra) && currentEvent.formularioExtra.length) {
      activeDynamicQuestions = currentEvent.formularioExtra;
    } else if (Array.isArray(currentEvent.preguntasExtra) && currentEvent.preguntasExtra.length) {
      activeDynamicQuestions = currentEvent.preguntasExtra.map((preg, idx) => ({
        id: `q_legacy_${idx}`,
        tipo: "texto",
        pregunta: preg,
        obligatoria: true,
        imagen: "",
        opciones: [],
        condicion: { activa: false, preguntaId: "", valorEsperado: "" }
      }));
    } else {
      activeDynamicQuestions = [];
    }
    renderDynamicForm(extraContainer, activeDynamicQuestions);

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
  const status = document.getElementById("reg-status");
  regSubmitBtn.disabled = true;
  status.textContent = "Verificando disponibilidad y enviando registro...";
  status.className = "status-msg";

  try {
    const [freshSnap, ocupadosActuales] = await Promise.all([
      getDoc(doc(db, "eventos", currentEventId)),
      cargarRegistrosEvento(currentEventId)
    ]);

    if (!freshSnap.exists() || freshSnap.data().archivado) {
      status.textContent = "Este evento ya no está disponible para registrarse.";
      status.className = "status-msg err";
      document.getElementById("ev-reg-form").style.display = "none";
      return;
    }

    if (verificarDuplicadoEventoEnVivo()) {
      status.textContent = "ESTE USUARIO YA ESTÁ REGISTRADO.";
      status.className = "status-msg err";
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

    const nombre = inpNombre.value.trim();
    const correo = inpCorreo.value.trim();
    const matricula = inpMatricula.value.trim();
    const semestre = document.getElementById("reg-semestre").value;
    const programaFinal = progSelect.value === "__OTRO__" ? progOtroInput.value.trim() : progSelect.value;

    const respuestasExtra = collectDynamicFormAnswers(document.getElementById("ev-extra-questions"), activeDynamicQuestions);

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

    registradosCache.push({
      nombreNorm: normalizarTexto(nombre),
      correo: normalizarTexto(correo),
      matricula: normalizarTexto(matricula)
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
    dupAlert.classList.remove("show");
    renderDynamicForm(document.getElementById("ev-extra-questions"), activeDynamicQuestions);
    status.textContent = "";

    document.getElementById("ev-form-header").style.display = "none";
    document.getElementById("ev-reg-form").style.display = "none";

    if (requiereQR) {
      document.getElementById("success-qr-img").src = qrUrl;
      document.getElementById("success-qr-wrap").style.display = "block";
    }
    const credWarn = document.getElementById("success-creditos-warning");
    if (credWarn) {
      credWarn.style.display = currentEvent?.otorgaCreditos ? "block" : "none";
    }
    document.getElementById("ev-success-box").style.display = "block";
  } catch (err) {
    console.error(err);
    status.textContent = "No se pudo guardar tu registro. Intenta de nuevo.";
    status.className = "status-msg err";
  } finally {
    regSubmitBtn.disabled = false;
  }
});

cargarEvento();
