import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
  collection, getDocs, addDoc, query, where, writeBatch, orderBy, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ORG_CONFIG } from "./config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const secondaryApp = initializeApp(firebaseConfig, "SecondaryAuthApp");
const secondaryAuth = getAuth(secondaryApp);

const MASTER_EMAIL = (ORG_CONFIG?.masterEmail || "lasallebjx@somosmusa.com.mx").toLowerCase();
const CREDENTIALS_API_URL = ORG_CONFIG?.credentialsApiUrl || "https://api.somosmusa.com.mx/enviar_credenciales.php";
const WA_GROUP_LINK = ORG_CONFIG?.whatsappGroupUrl || "https://chat.whatsapp.com/BfCqKdq1b1C5liTS6GgRO0";
const MUSA_BOT_API_URL = "https://script.google.com/macros/s/AKfycbyGmiSfl-Zutz8ytQ_6kCvgzaIBPGd7xBisn44uZS0vB3B0JujpZ0-1cbibG8RrJEW9HA/exec";
const BOT_CHAT_ROOM_ID = "bot_musa_ia";
let botChatHistory = [];
let activePropForBotId = null;
let publishingPropId = null;

let currentUserDocId = null, currentUserData = null, currentUserRole = "miembro";
let allUsersCache = [], allEventsCache = [], allAvisosLocalesCache = [], allAdsCache = [], allPostsInicioCache = [];
let activeChatsCache = [], allSurveyResponsesCache = [];
let activeChatRoomId = null, activeChatOtherEmail = "", unsubscribeChat = null;
let currentRegistradosEventId = null, currentRegistradosEventTitle = "", currentRegistradosList = [];
let manualRegEventCache = [];
let qrScanner = null, qrScannerMode = "evento", activeInternoAvisoId = null, lastScannedInfo = null;
let perfilFotoBase64 = "", composerImgBase64 = "", avisoImgBase64 = "", postImagenesLista = [], evFlyerBase64 = "", anuncioImgBase64 = "";
let imgsEditState = { logoHeaderMusa: "", logoGrupos: "", logoPortada: "", fotoPortada: "", fotoQuienes: "", fotoEnfermeria: "", fotoEje1: "", fotoEje2: "", fotoEje3: "" };
let metricsChartInstance = null;

const replyStateByAviso = {};
let notifState = { propuestas: [], chats: [], nuevos: [], pwd: [] };
let unsubNotifChats = null, unsubNotifNuevos = null, unsubNotifPwd = null;
let activeAnswerAvisoId = null, activeAnswerQuestions = [];

const escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const normalizarTexto = (txt) => String(txt || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");
const abrirModal = (id) => document.getElementById(id)?.classList.add("open");
const cerrarModal = (id) => document.getElementById(id)?.classList.remove("open");

const esAdminOLider = () => currentUserRole === "master" || currentUserRole === "lider";
const esSoloLectura = () => currentUserRole === "maestro";

function obtenerClaseRol(rolRaw) {
  const r = String(rolRaw || "miembro").toLowerCase();
  if (r === "master" || r === "admin") return "role-master";
  if (r === "lider") return "role-lider";
  if (r === "maestro") return "role-maestro";
  return "role-miembro";
}

function obtenerEtiquetaRol(rolRaw) {
  const r = String(rolRaw || "miembro").toLowerCase();
  if (r === "master" || r === "admin") return "Admin";
  if (r === "lider") return "Líder";
  if (r === "maestro") return "Maestro";
  return "Miembro";
}

function formatearHoraFecha(ts) {
  if (!ts) return "";
  const d = new Date(ts);
  const hora = d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" });
  const fecha = d.toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" });
  return `${hora} · ${fecha}`;
}

function obtenerFotoPorCorreo(correo) {
  if (!correo) return "";
  const u = allUsersCache.find((x) => (x.correo || "").toLowerCase() === correo.toLowerCase());
  return u?.foto || "";
}

function obtenerRolPorCorreo(correo) {
  if (!correo) return "miembro";
  if (correo.toLowerCase() === MASTER_EMAIL) return "master";
  const u = allUsersCache.find((x) => (x.correo || "").toLowerCase() === correo.toLowerCase());
  return (u?.rol || "miembro").toLowerCase();
}

async function ejecutarModeracion(mensaje, accion) {
  try { await accion(); }
  catch (err) { console.error(mensaje, err); alert(mensaje); }
}

function obtenerEstadoCupo(cupoRaw, ocupados) {
  const cupo = parseInt(cupoRaw || "0", 10) || 0;
  if (cupo <= 0) return { limitado: false, lleno: false, etiqueta: "", clase: "", disponibles: null };
  const disponibles = Math.max(0, cupo - ocupados);
  if (disponibles <= 0) return { limitado: true, lleno: true, etiqueta: "CUPO LLENO", clase: "full", disponibles: 0 };
  if (disponibles <= 5 || disponibles / cupo <= 0.25) {
    return { limitado: true, lleno: false, etiqueta: `POCOS LUGARES (${disponibles})`, clase: "low", disponibles };
  }
  return { limitado: true, lleno: false, etiqueta: `CUPO LIMITADO (${disponibles} disp.)`, clase: "ok", disponibles };
}

function generarPassword(len = 10) {
  const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  let p = "";
  for (let i = 0; i < len; i++) p += c.charAt(Math.floor(Math.random() * c.length));
  return p;
}

function leerImagenComprimida(file, maxDim = 850, quality = 0.85, cb, maxKB = 150) {
  if (!file) return;
  const r = new FileReader();
  r.onload = (ev) => {
    const img = new Image();
    img.onload = async () => {
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d");
      let s = Math.min(maxDim / img.width, maxDim / img.height, 1);
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      ctx.drawImage(img, 0, 0, c.width, c.height);

      const getBytes = (dataUrl) => {
        const base64 = dataUrl.split(",")[1] || "";
        return Math.ceil((base64.length * 3) / 4);
      };

      let mime = "image/webp";
      let q = Math.min(Math.max(quality, 0.5), 0.9);
      let out = c.toDataURL(mime, q);
      if (!out.startsWith("data:image/webp")) {
        mime = "image/jpeg";
        out = c.toDataURL(mime, q);
      }

      const maxBytes = maxKB * 1024;
      while (getBytes(out) > maxBytes && q > 0.45) {
        q = Number((q - 0.07).toFixed(2));
        out = c.toDataURL(mime, q);
      }

      if (getBytes(out) > maxBytes) {
        c.width = Math.round(c.width * 0.82);
        c.height = Math.round(c.height * 0.82);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        out = c.toDataURL(mime, 0.72);
      }

      // Enviar la imagen comprimida a Webuzo y devolver su enlace rápido
      try {
        const res = await fetch("https://api.somosmusa.com.mx/subir_imagen.php", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            token: "MuzzaImgUpl.08.24.25",
            imagen: out
          })
        });
        const data = await res.json();
        if (data.ok && data.url) {
          cb(data.url);
          return;
        }
      } catch (err) {
        console.warn("No se pudo subir a Webuzo, usando respaldo local:", err);
      }

      // Respaldo automático: si falla la red, guarda en Base64 para no perder la foto
      cb(out);
    };
    img.src = ev.target.result;
  };
  r.readAsDataURL(file);
}

function obtenerClaveCicloRenovacion() {
  const ahora = new Date(), anio = ahora.getFullYear(), mes = ahora.getMonth();
  if (mes === 1) return `${anio}-FEB-JUN`;
  if (mes === 7) return `${anio}-AGO-DIC`;
  return null;
}

async function sincronizarVerificacionMiembro(docId, data) {
  if (!docId || !data) return;
  try {
    await setDoc(doc(db, "verificacion_miembros", docId), {
      nombreNorm: normalizarTexto(data.nombre),
      matricula: normalizarTexto(data.matricula),
      correo: normalizarTexto(data.correo)
    }, { merge: true });
  } catch (e) {}
}

// ================= MOTOR DE FORMULARIOS ESTILO GOOGLE FORMS =================
class MusaFormBuilder {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    this.questions = [];
    if (this.container) this.render();
  }

  setQuestions(lista = []) {
    this.questions = Array.isArray(lista)
      ? lista.map((q, i) => ({
          id: q.id || `q_${Date.now()}_${i}`,
          tipo: q.tipo || "texto",
          pregunta: q.pregunta || "",
          obligatoria: Boolean(q.obligatoria),
          imagen: q.imagen || "",
          opciones: Array.isArray(q.opciones) ? [...q.opciones] : ["Opción 1", "Opción 2"],
          condicion: {
            activa: Boolean(q.condicion?.activa),
            preguntaId: q.condicion?.preguntaId || "",
            valorEsperado: q.condicion?.valorEsperado || ""
          }
        }))
      : [];
    this.render();
  }

  getQuestions() {
    return this.questions
      .filter((q) => q.pregunta.trim() !== "")
      .map((q) => ({
        id: q.id,
        tipo: q.tipo,
        pregunta: q.pregunta.trim(),
        obligatoria: Boolean(q.obligatoria),
        imagen: q.imagen || "",
        opciones: ["multiple", "casillas", "desplegable"].includes(q.tipo)
          ? q.opciones.map((o) => o.trim()).filter(Boolean)
          : [],
        condicion: q.condicion.activa && q.condicion.preguntaId
          ? { activa: true, preguntaId: q.condicion.preguntaId, valorEsperado: q.condicion.valorEsperado.trim() }
          : { activa: false, preguntaId: "", valorEsperado: "" }
      }));
  }

  addQuestion() {
    this.questions.push({
      id: `q_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      tipo: "texto",
      pregunta: "",
      obligatoria: false,
      imagen: "",
      opciones: ["Opción 1", "Opción 2"],
      condicion: { activa: false, preguntaId: "", valorEsperado: "" }
    });
    this.render();
  }

  removeQuestion(idx) { this.questions.splice(idx, 1); this.render(); }
  moveQuestion(idx, dir) {
    const target = idx + dir;
    if (target < 0 || target >= this.questions.length) return;
    [this.questions[idx], this.questions[target]] = [this.questions[target], this.questions[idx]];
    this.render();
  }

  render() {
    if (!this.container) return;
    const headerHtml = `
      <div class="sub-builder-head">
        <span class="sub-builder-title">Formulario personalizado (estilo Forms)</span>
        <button type="button" class="btn outline small" data-fb-action="add">+ Agregar pregunta</button>
      </div>`;

    if (!this.questions.length) {
      this.container.innerHTML = `${headerHtml}<p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:0;">Sin preguntas agregadas.</p>`;
      this.bindEvents();
      return;
    }

    const cardsHtml = this.questions.map((q, idx) => {
      const usaOpciones = ["multiple", "casillas", "desplegable"].includes(q.tipo);
      const prevQuestions = this.questions.slice(0, idx);
      const parentQ = prevQuestions.find((p) => p.id === q.condicion.preguntaId);
      const parentUsaOpciones = parentQ && ["multiple", "casillas", "desplegable"].includes(parentQ.tipo);

      return `
        <div class="builder-item" data-q-idx="${idx}">
          <div class="builder-item-top">
            <span>Pregunta #${idx + 1}</span>
            <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
              <button type="button" class="btn outline small" data-fb-action="up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="btn outline small" data-fb-action="down" data-idx="${idx}" ${idx === this.questions.length - 1 ? "disabled" : ""}>↓</button>
              <button type="button" class="btn danger small" data-fb-action="remove" data-idx="${idx}">Quitar</button>
            </div>
          </div>
          <div class="form-row">
            <div class="form-group">
              <label>Texto de la pregunta</label>
              <input type="text" data-fb-field="pregunta" data-idx="${idx}" value="${escHtml(q.pregunta)}" placeholder="Ej. ¿Asistirás con acompañante?" />
            </div>
            <div class="form-group">
              <label>Tipo de respuesta</label>
              <select data-fb-field="tipo" data-idx="${idx}">
                <option value="texto" ${q.tipo === "texto" ? "selected" : ""}>Respuesta corta</option>
                <option value="parrafo" ${q.tipo === "parrafo" ? "selected" : ""}>Párrafo</option>
                <option value="multiple" ${q.tipo === "multiple" ? "selected" : ""}>Opción múltiple</option>
                <option value="casillas" ${q.tipo === "casillas" ? "selected" : ""}>Casillas</option>
                <option value="desplegable" ${q.tipo === "desplegable" ? "selected" : ""}>Desplegable</option>
              </select>
            </div>
          </div>
          ${usaOpciones ? `<div class="form-group"><label>Opciones (una por línea)</label><textarea rows="3" data-fb-field="opciones" data-idx="${idx}">${escHtml(q.opciones.join("\n"))}</textarea></div>` : ""}
          <div class="form-group">
            <label>Imagen de apoyo (opcional)</label>
            ${q.imagen ? `<div style="margin-bottom:0.45rem;"><img src="${escHtml(q.imagen)}" alt="" style="max-height:110px; border-radius:10px; border:1px solid var(--musa-lilac);" /></div>` : ""}
            <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
              <label class="btn outline small" style="cursor:pointer; margin:0;">Subir imagen<input type="file" accept="image/*" style="display:none;" data-fb-file="${idx}" /></label>
              <input type="url" data-fb-field="imagenUrl" data-idx="${idx}" value="${q.imagen.startsWith("data:") ? "" : escHtml(q.imagen)}" placeholder="O pega un enlace (https://...)" style="flex:1; min-width:160px;" />
              ${q.imagen ? `<button type="button" class="btn danger small" data-fb-action="clear-img" data-idx="${idx}">Quitar</button>` : ""}
            </div>
          </div>
          <div class="check-row" style="margin-bottom:0.65rem; padding:0.6rem 0.85rem;">
            <label class="check-label"><input type="checkbox" data-fb-field="obligatoria" data-idx="${idx}" ${q.obligatoria ? "checked" : ""} /> Pregunta obligatoria</label>
            ${idx > 0 ? `<label class="check-label"><input type="checkbox" data-fb-field="condActiva" data-idx="${idx}" ${q.condicion.activa ? "checked" : ""} /> Mostrar solo según respuesta anterior</label>` : ""}
          </div>
          ${idx > 0 && q.condicion.activa ? `
            <div class="form-row" style="background:var(--musa-lilac-soft); padding:0.75rem; border-radius:12px;">
              <div class="form-group" style="margin-bottom:0;">
                <label>Si en la pregunta:</label>
                <select data-fb-field="condPreguntaId" data-idx="${idx}">
                  <option value="">Selecciona una pregunta anterior...</option>
                  ${prevQuestions.map((pq, pIdx) => `<option value="${escHtml(pq.id)}" ${q.condicion.preguntaId === pq.id ? "selected" : ""}>#${pIdx + 1}: ${escHtml(pq.pregunta || "Sin título")}</option>`).join("")}
                </select>
              </div>
              <div class="form-group" style="margin-bottom:0;">
                <label>Responden exactamente:</label>
                ${parentUsaOpciones
                  ? `<select data-fb-field="condValor" data-idx="${idx}"><option value="">Selecciona...</option>${parentQ.opciones.map((op) => `<option value="${escHtml(op)}" ${q.condicion.valorEsperado === op ? "selected" : ""}>${escHtml(op)}</option>`).join("")}</select>`
                  : `<input type="text" data-fb-field="condValor" data-idx="${idx}" value="${escHtml(q.condicion.valorEsperado)}" placeholder="Ej. Sí" />`}
              </div>
            </div>` : ""}
        </div>`;
    }).join("");

    this.container.innerHTML = headerHtml + cardsHtml;
    this.bindEvents();
  }

  bindEvents() {
    this.container.querySelector('[data-fb-action="add"]')?.addEventListener("click", () => this.addQuestion());
    this.container.querySelectorAll('[data-fb-action="remove"]').forEach((b) => b.addEventListener("click", () => this.removeQuestion(Number(b.dataset.idx))));
    this.container.querySelectorAll('[data-fb-action="up"]').forEach((b) => b.addEventListener("click", () => this.moveQuestion(Number(b.dataset.idx), -1)));
    this.container.querySelectorAll('[data-fb-action="down"]').forEach((b) => b.addEventListener("click", () => this.moveQuestion(Number(b.dataset.idx), 1)));
    this.container.querySelectorAll('[data-fb-action="clear-img"]').forEach((b) => b.addEventListener("click", () => { this.questions[Number(b.dataset.idx)].imagen = ""; this.render(); }));
    this.container.querySelectorAll("[data-fb-file]").forEach((inp) => {
      inp.addEventListener("change", (e) => {
        const idx = Number(inp.dataset.fbFile);
        leerImagenComprimida(e.target.files[0], 720, 0.78, (dataUrl) => { this.questions[idx].imagen = dataUrl; this.render(); });
      });
    });
    this.container.querySelectorAll("[data-fb-field]").forEach((el) => {
      const idx = Number(el.dataset.idx), field = el.dataset.fbField;
      const evt = el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "input";
      el.addEventListener(evt, () => {
        const q = this.questions[idx]; if (!q) return;
        if (field === "pregunta") q.pregunta = el.value;
        else if (field === "tipo") { q.tipo = el.value; this.render(); }
        else if (field === "opciones") q.opciones = el.value.split("\n");
        else if (field === "imagenUrl") q.imagen = el.value.trim();
        else if (field === "obligatoria") q.obligatoria = el.checked;
        else if (field === "condActiva") { q.condicion.activa = el.checked; this.render(); }
        else if (field === "condPreguntaId") { q.condicion.preguntaId = el.value; q.condicion.valorEsperado = ""; this.render(); }
        else if (field === "condValor") q.condicion.valorEsperado = el.value;
      });
    });
  }
}

function renderDynamicForm(containerEl, questions = []) {
  if (!containerEl) return;
  if (!Array.isArray(questions) || !questions.length) { containerEl.innerHTML = ""; return; }

  containerEl.innerHTML = questions.map((q) => {
    const reqMark = q.obligatoria ? ' <span style="color:var(--danger);">*</span>' : "";
    const imgHtml = q.imagen ? `<div style="margin:0.45rem 0 0.65rem;"><img src="${escHtml(q.imagen)}" alt="" style="max-width:100%; max-height:220px; border-radius:12px; border:1px solid var(--musa-lilac); display:block;" /></div>` : "";
    let inputHtml = "";
    if (q.tipo === "texto") inputHtml = `<input type="text" data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""} placeholder="Tu respuesta..." />`;
    else if (q.tipo === "parrafo") inputHtml = `<textarea rows="3" data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""} placeholder="Escribe tu respuesta..."></textarea>`;
    else if (q.tipo === "desplegable") inputHtml = `<select data-dyn-input="${escHtml(q.id)}" ${q.obligatoria ? "required" : ""}><option value="">Selecciona...</option>${(q.opciones || []).map((op) => `<option value="${escHtml(op)}">${escHtml(op)}</option>`).join("")}</select>`;
    else if (q.tipo === "multiple") inputHtml = `<div style="display:flex; flex-direction:column; gap:0.4rem;">${(q.opciones || []).map((op) => `<label class="check-label" style="font-weight:600;"><input type="radio" name="dyn_${escHtml(q.id)}" data-dyn-input="${escHtml(q.id)}" value="${escHtml(op)}" ${q.obligatoria ? "required" : ""} /> ${escHtml(op)}</label>`).join("")}</div>`;
    else if (q.tipo === "casillas") inputHtml = `<div style="display:flex; flex-direction:column; gap:0.4rem;">${(q.opciones || []).map((op) => `<label class="check-label" style="font-weight:600;"><input type="checkbox" data-dyn-input="${escHtml(q.id)}" value="${escHtml(op)}" /> ${escHtml(op)}</label>`).join("")}</div>`;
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
        const parentVal = vals[q.condicion.preguntaId], esperado = q.condicion.valorEsperado || "";
        visible = Array.isArray(parentVal) ? parentVal.includes(esperado) : String(parentVal || "").toLowerCase() === esperado.toLowerCase();
      }
      wrap.style.display = visible ? "block" : "none";
      const isReq = wrap.dataset.req === "1";
      wrap.querySelectorAll("input, select, textarea").forEach((el) => { if (q.tipo !== "casillas") el.required = visible && isReq; });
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

const avisoFormBuilder = new MusaFormBuilder("aviso-form-builder");
const evFormBuilder = new MusaFormBuilder("ev-form-builder");

function enviarNotificacionPush({ destino = "todos", correo = "", titulo, mensaje, url = "https://lasallebjx.somosmusa.com.mx/admin.html" }) {
  fetch("https://api.somosmusa.com.mx/enviar_push.php", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ destino, correo, titulo, mensaje, url })
  }).catch(() => {});
}

// ================= NAVEGACIÓN: DRAWER IZQUIERDO + BARRA INFERIOR DINÁMICA =================
const sideDrawer = document.getElementById("side-drawer");
const drawerBackdrop = document.getElementById("drawer-backdrop");
const bottomNav = document.getElementById("bottom-nav");

function abrirDrawer() { sideDrawer?.classList.add("open"); drawerBackdrop?.classList.add("open"); }
function cerrarDrawer() { sideDrawer?.classList.remove("open"); drawerBackdrop?.classList.remove("open"); }

document.getElementById("hamburger-btn")?.addEventListener("click", abrirDrawer);
document.getElementById("close-drawer-btn")?.addEventListener("click", cerrarDrawer);
drawerBackdrop?.addEventListener("click", cerrarDrawer);

let lastScrollY = window.scrollY;
window.addEventListener("scroll", () => {
  if (!bottomNav) return;
  const currentY = window.scrollY;
  if (currentY > lastScrollY && currentY > 70) {
    bottomNav.classList.add("is-hidden");
  } else {
    bottomNav.classList.remove("is-hidden");
  }
  lastScrollY = Math.max(0, currentY);
}, { passive: true });

const tabsCargadas = {};

function activarPestana(tabName) {
  document.querySelectorAll(".panel-section").forEach((s) => s.classList.remove("is-active"));
  document.getElementById(`tab-${tabName}`)?.classList.add("is-active");
  document.querySelectorAll(".menu-nav-btn[data-tab], .bottom-nav-btn[data-tab]").forEach((b) => {
    b.classList.toggle("is-active", b.getAttribute("data-tab") === tabName);
  });
  cerrarDrawer();
  window.scrollTo({ top: 0, behavior: "smooth" });

  const puedeEditar = esAdminOLider();
  const puedeVerMetricas = puedeEditar || currentUserRole === "maestro";
  const puedeVerEquipo = puedeEditar || currentUserRole === "maestro";

  if ((tabName === "actividades" || tabName === "pase-lista") && !tabsCargadas.eventos) {
    tabsCargadas.eventos = true;
    cargarEventosAdmin();
    if (puedeEditar) cargarAnunciosAdmin();
  }
  if (tabName === "blog" && !tabsCargadas.blog) {
    tabsCargadas.blog = true;
    cargarPostsAdmin();
  }
  if (tabName === "equipo" && puedeVerEquipo && !tabsCargadas.equipo) {
    tabsCargadas.equipo = true;
    cargarEquipoYBajas();
  }
  if (tabName === "propuestas" && puedeEditar && !tabsCargadas.colab) {
    tabsCargadas.colab = true;
    cargarColaboracionesAdmin();
  }
  if (tabName === "imagenes" && puedeEditar && !tabsCargadas.imagenes) {
    tabsCargadas.imagenes = true;
    renderImagesGrid();
    cargarImagenesSitio();
    if (currentUserRole === "master") cargarContenidoSitioMaster();
  }
  if (tabName === "metricas" && puedeVerMetricas) {
    if (!tabsCargadas.metricas) {
      tabsCargadas.metricas = true;
      if (!tabsCargadas.eventos) { tabsCargadas.eventos = true; cargarEventosAdmin(); }
      iniciarListenerMetricas();
    } else {
      renderMetricasVista();
    }
  }
}

document.querySelectorAll(".menu-nav-btn[data-tab], .bottom-nav-btn[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => activarPestana(btn.getAttribute("data-tab")));
});
document.getElementById("topbar-role-btn")?.addEventListener("click", () => activarPestana("perfil"));
document.getElementById("topbar-avatar-btn")?.addEventListener("click", () => activarPestana("perfil"));

// ================= NOTIFICACIONES =================
function getSeenMap() {
  try { return JSON.parse(localStorage.getItem("musa_notifs_seen") || "{}"); }
  catch { return {}; }
}
function markNotifSeen(key, ts = Date.now()) {
  const map = getSeenMap(); map[key] = ts;
  localStorage.setItem("musa_notifs_seen", JSON.stringify(map));
  renderNotificaciones();
}

document.getElementById("notif-trigger-btn")?.addEventListener("click", () => { renderNotificaciones(); abrirModal("notif-modal"); });
document.getElementById("close-notif-modal")?.addEventListener("click", () => cerrarModal("notif-modal"));
document.getElementById("notif-modal")?.addEventListener("click", (e) => { if (e.target.id === "notif-modal") cerrarModal("notif-modal"); });

function renderNotificaciones() {
  const btn = document.getElementById("notif-trigger-btn");
  const badge = document.getElementById("notif-badge-count");
  const listEl = document.getElementById("notif-modal-list");
  const hamDot = document.getElementById("hamburger-dot");
  if (!btn || !badge || !listEl) return;

  const seen = getSeenMap(), items = [];
  notifState.propuestas.forEach((p) => { if ((p.ts || 0) > (seen[`prop_${p.id}`] || 0)) items.push(p); });
  notifState.chats.forEach((c) => { if ((c.ts || 0) > (seen[`chat_${c.roomId}`] || 0)) items.push(c); });
  notifState.nuevos.forEach((n) => items.push(n));
  notifState.pwd.forEach((p) => items.push(p));
  items.sort((a, b) => (b.ts || 0) - (a.ts || 0));

  badge.textContent = items.length;
  btn.classList.toggle("has-notifs", items.length > 0);
  if (hamDot) {
    hamDot.textContent = items.length;
    hamDot.style.display = items.length > 0 ? "inline-flex" : "none";
  }

  if (!items.length) {
    listEl.innerHTML = `<p style="text-align:center; color:var(--text-muted); padding:1rem 0;">No tienes notificaciones pendientes.</p>`;
    return;
  }

  listEl.innerHTML = items.map((n, idx) => {
    const inicial = (n.autor || "M").trim().charAt(0).toUpperCase(), foto = obtenerFotoPorCorreo(n.correo);
    return `
      <div class="notif-card" onclick="abrirNotificacion(${idx})">
        <div class="notif-card-badge">${escHtml(n.badge)}</div>
        <div class="notif-card-title">${escHtml(n.titulo)}</div>
        ${n.cta
          ? `<button type="button" class="notif-card-cta">${escHtml(n.cta)}</button>`
          : `<div class="notif-card-meta"><span class="aviso-avatar sm">${foto ? `<img src="${escHtml(foto)}" alt="" />` : escHtml(inicial)}</span><span>${escHtml(n.autor || "MUSA")} · ${escHtml(formatearHoraFecha(n.ts))}</span></div>`}
      </div>`;
  }).join("");
  window.__currentNotifsList = items;
}

window.abrirNotificacion = (idx) => {
  const n = (window.__currentNotifsList || [])[idx]; if (!n) return;
  cerrarModal("notif-modal");
  if (n.seenKey) markNotifSeen(n.seenKey, Date.now());
  if (n.action === "propuestas") activarPestana("propuestas");
  else if (n.action === "chat") { activarPestana("chat"); if (n.roomId) window.abrirChatDirecto(n.roomId, n.autor || "Integrante", n.correo || ""); }
  else if (n.action === "equipo") activarPestana("equipo");
};

function iniciarListenersNotificaciones() {
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const puedeGestionar = esAdminOLider();

  if (unsubNotifChats) unsubNotifChats();
  unsubNotifChats = onSnapshot(query(collection(db, "chats"), where("participants", "array-contains", myEmail)), (snap) => {
    const list = [];
    activeChatsCache = [];
    snap.forEach((d) => {
      const data = d.data();
      activeChatsCache.push({ id: d.id, ...data });
      if ((data.lastSenderEmail || "").toLowerCase() !== myEmail && data.lastAt) {
        list.push({
          badge: "MENSAJE",
          titulo: `${data.lastSender || "Un integrante"} te mandó un mensaje`,
          autor: data.lastSender || "Integrante",
          correo: data.lastSenderEmail || "",
          ts: data.lastAt,
          roomId: d.id,
          seenKey: `chat_${d.id}`,
          action: "chat"
        });
      }
    });
    activeChatsCache.sort((a, b) => (b.lastAt || 0) - (a.lastAt || 0));
    renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());
    notifState.chats = list;
    renderNotificaciones();
  });

  if (unsubNotifNuevos) unsubNotifNuevos();
  if (unsubNotifPwd) unsubNotifPwd();
  if (puedeGestionar) {
    unsubNotifNuevos = onSnapshot(collection(db, "nuevos_miembros"), (snap) => {
      notifState.nuevos = snap.empty ? [] : [{ badge: "EQUIPO MUSA", titulo: `Tienes ${snap.size} solicitud(es) de nuevo ingreso`, cta: "Revisar en Equipo MUSA", ts: Date.now(), action: "equipo" }];
      renderNotificaciones();
    });
    unsubNotifPwd = onSnapshot(collection(db, "solicitudes_password"), (snap) => {
      let pend = 0; snap.forEach((d) => { if (d.data().estado !== "resuelta") pend++; });
      notifState.pwd = pend > 0 ? [{ badge: "SEGURIDAD", titulo: `Tienes ${pend} solicitud(es) de cambio de contraseña`, cta: "Ir a Equipo MUSA", ts: Date.now(), action: "equipo" }] : [];
      renderNotificaciones();
    });
  } else { notifState.nuevos = []; notifState.pwd = []; renderNotificaciones(); }
}

// ================= LOGIN Y OLVIDÉ CONTRASEÑA =================
document.getElementById("open-forgot-btn")?.addEventListener("click", () => abrirModal("forgot-modal"));
document.getElementById("close-forgot-modal")?.addEventListener("click", () => cerrarModal("forgot-modal"));
document.getElementById("forgot-modal")?.addEventListener("click", (e) => { if (e.target.id === "forgot-modal") cerrarModal("forgot-modal"); });

document.getElementById("forgot-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("forgot-status"), btn = document.getElementById("forgot-submit-btn");
  btn.disabled = true; st.textContent = "Enviando solicitud..."; st.className = "status-msg";
  try {
    await addDoc(collection(db, "solicitudes_password"), { correo: document.getElementById("forgot-email").value.trim().toLowerCase(), motivo: document.getElementById("forgot-motivo").value.trim(), estado: "pendiente", solicitadoEn: Date.now() });
    st.textContent = "¡Solicitud enviada a liderazgo!"; st.className = "status-msg success"; e.target.reset();
  } catch (err) { st.textContent = "Error al enviar solicitud."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

document.getElementById("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("login-status"), btn = document.getElementById("login-btn");
  btn.disabled = true; st.textContent = "Verificando acceso..."; st.className = "status-msg";
  try { await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value); }
  catch (err) { st.textContent = `Error (${err.code || "desconocido"}): verifica tus datos.`; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

document.getElementById("logout-btn")?.addEventListener("click", () => {
  if (unsubscribeChat) unsubscribeChat();
  if (unsubNotifChats) unsubNotifChats();
  if (unsubNotifNuevos) unsubNotifNuevos();
  if (unsubNotifPwd) unsubNotifPwd();
  window.OneSignalDeferred?.push(async function(OneSignal) {
    await OneSignal.User.removeTag("es_liderazgo");
    await OneSignal.logout();
  });
  signOut(auth);
});

function actualizarTopbarUsuario() {
  const nombreVisible = currentUserData?.apodo || currentUserData?.nombre || auth.currentUser?.email || "Usuario";
  const inicial = nombreVisible.charAt(0).toUpperCase();
  const avatarHtml = perfilFotoBase64 ? `<img src="${escHtml(perfilFotoBase64)}" alt="" />` : escHtml(inicial);
  const roleClass = obtenerClaseRol(currentUserRole);
  const roleLabel = obtenerEtiquetaRol(currentUserRole);

  const topAvatar = document.getElementById("topbar-avatar-btn");
  if (topAvatar) topAvatar.innerHTML = avatarHtml;

  const compAvatar = document.getElementById("composer-avatar");
  if (compAvatar) compAvatar.innerHTML = avatarHtml;

  const topRole = document.getElementById("topbar-role-btn");
  if (topRole) {
    topRole.textContent = roleLabel;
    topRole.className = `role-pill-btn ${roleClass}`;
  }

  const drawerName = document.getElementById("drawer-user-name");
  if (drawerName) drawerName.textContent = nombreVisible;

  const drawerRole = document.getElementById("drawer-role-badge");
  if (drawerRole) {
    drawerRole.textContent = roleLabel;
    drawerRole.className = `role-pill-btn ${roleClass}`;
  }
}

// ================= RENOVACIÓN SEMESTRAL =================
function verificarRenovacionSemestralLaSalle() {
  const cicloActual = obtenerClaveCicloRenovacion();
  if (!cicloActual || !currentUserDocId || !currentUserData || currentUserRole === "master" || currentUserRole === "maestro") return;
  if (currentUserData.ultimoCicloRenovado === cicloActual) return;

  const semActualNum = parseInt(currentUserData.semestre || "1", 10) || 1;
  const semMusaActual = parseInt(currentUserData.semestresEnMusa ?? "1", 10) || 1;
  document.getElementById("renewal-desc").textContent = `Inicia el periodo ${cicloActual} en MUSA La Salle Bajío. Si continúas, tu semestre pasará a ${semActualNum + 1}° y sumarás ${semMusaActual + 1} semestres en MUSA.`;
  document.getElementById("renewal-status").textContent = "";
  abrirModal("renewal-modal");

  document.getElementById("renewal-yes-btn").onclick = async () => {
    const nuevoSem = String(semActualNum + 1), nuevoSemMusa = semMusaActual + 1;
    await updateDoc(doc(db, "usuarios", currentUserDocId), { semestre: nuevoSem, semestresEnMusa: nuevoSemMusa, ultimoCicloRenovado: cicloActual });
    currentUserData.semestre = nuevoSem; currentUserData.semestresEnMusa = nuevoSemMusa; currentUserData.ultimoCicloRenovado = cicloActual;
    cargarPerfilTab(); cerrarModal("renewal-modal");
  };
  document.getElementById("renewal-no-btn").onclick = async () => {
    if (!confirm("¿Confirmas que deseas darte de baja de MUSA La Salle Bajío?")) return;
    await addDoc(collection(db, "bajas_musa"), { ...currentUserData, motivoBaja: `No renovó en periodo ${cicloActual}`, bajaEn: Date.now() });
    await deleteDoc(doc(db, "usuarios", currentUserDocId));
    await deleteDoc(doc(db, "verificacion_miembros", currentUserDocId)).catch(() => {});
    cerrarModal("renewal-modal"); await signOut(auth);
  };
}

// ================= AUTH Y PERMISOS (INCLUYENDO RANGO MAESTRO) =================
onAuthStateChanged(auth, async (user) => {
  const loader = document.getElementById("auth-loader");
  if (loader) loader.style.display = "none";

  if (!user) {
    document.getElementById("login-view").style.display = "flex";
    document.getElementById("admin-view").style.display = "none";
    return;
  }

  document.getElementById("login-view").style.display = "none";
  document.getElementById("admin-view").style.display = "block";

  const email = (user.email || "").toLowerCase();
  const usersSnap = await getDocs(collection(db, "usuarios"));
  allUsersCache = []; currentUserDocId = null; currentUserData = null;

  usersSnap.forEach((docSnap) => {
    const d = docSnap.data(), row = { id: docSnap.id, ...d };
    allUsersCache.push(row);
    if ((d.correo || "").toLowerCase() === email) { currentUserDocId = docSnap.id; currentUserData = row; }
  });

  if (email === MASTER_EMAIL) {
    currentUserRole = "master";
    if (!currentUserData) currentUserData = { nombre: "Administración MUSA", apodo: "MUSA - Admin", correo: email, rol: "master", semestresEnMusa: 2 };
  } else {
    currentUserRole = (currentUserData?.rol || "miembro").toLowerCase();
  }

  perfilFotoBase64 = currentUserData?.foto || "";
  actualizarTopbarUsuario();

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function(OneSignal) {
    const vincularUsuarioOneSignal = async () => {
      try {
        if (OneSignal.User.externalId !== email) {
          await OneSignal.login(email);
        }
        await OneSignal.User.addTags({
          correo: email,
          rol: currentUserRole,
          es_liderazgo: (currentUserRole === "master" || currentUserRole === "lider") ? "si" : "no"
        });
      } catch (e) {}
    };
    await vincularUsuarioOneSignal();
    OneSignal.User.PushSubscription.addEventListener("change", (ev) => {
      if (ev.current?.optedIn) vincularUsuarioOneSignal();
    });
  });

  const puedeEditar = esAdminOLider();
  const puedeVerMetricas = puedeEditar || currentUserRole === "maestro";
  const puedeVerEquipo = puedeEditar || currentUserRole === "maestro";

  document.getElementById("composer-leader-bar").style.display = puedeEditar ? "flex" : "none";
  document.getElementById("tab-btn-metricas").style.display = puedeVerMetricas ? "flex" : "none";
  document.getElementById("metricas-leader-actions").style.display = puedeEditar ? "flex" : "none";
  document.getElementById("tab-btn-imagenes").style.display = puedeEditar ? "flex" : "none";
  document.getElementById("open-post-modal-btn").style.display = puedeEditar ? "inline-flex" : "none";
  document.getElementById("actividades-leader-actions").style.display = puedeEditar ? "flex" : "none";
  document.getElementById("tab-btn-equipo").style.display = puedeVerEquipo ? "flex" : "none";
  document.getElementById("team-leader-actions").style.display = puedeEditar ? "flex" : "none";

  document.getElementById("propuestas-master-view").style.display = puedeVerMetricas ? "block" : "none";
  document.getElementById("propuestas-member-view").style.display = currentUserRole === "maestro" ? "none" : "block";
  document.getElementById("tab-propuestas-label").textContent = puedeVerMetricas ? "Propuestas" : "Proponer Actividad";

  if (puedeEditar) {
    allUsersCache.forEach((u) => sincronizarVerificacionMiembro(u.id, u));
  }

 activarPestana("avisos");

  verificarRenovacionSemestralLaSalle();
  cargarLogosHeaderAdmin();
  cargarPerfilTab();
  cargarInicioCombinado();
  cargarPropuestas();
  iniciarListenersNotificaciones();

  if (currentUserRole === "master") {
    document.querySelectorAll(".master-only-block").forEach((el) => { el.style.display = "block"; });
  }
});

async function cargarLogosHeaderAdmin() {
  try {
    const snap = await getDoc(doc(db, "sitio", "imagenes"));
    if (!snap.exists()) return;
    const d = snap.data() || {}, mSrc = d.logoHeaderMusa || d.logo || "", gSrc = d.logoGrupos || "";
    let any = false;
    if (mSrc) { const el = document.getElementById("admin-header-logo-musa"); el.src = mSrc; el.style.display = "block"; any = true; }
    if (gSrc) { const el = document.getElementById("admin-header-logo-grupos"); el.src = gSrc; el.style.display = "block"; any = true; }
    if (any) document.getElementById("admin-brand-fallback").style.display = "none";
  } catch (e) {}
}

// ================= INICIO: COMPOSER ("COMPARTE ALGO...") =================
const composerImgFile = document.getElementById("composer-img-file");
const composerImgPreview = document.getElementById("composer-img-preview");
const composerImgPreviewSrc = document.getElementById("composer-img-preview-src");

composerImgFile?.addEventListener("change", (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  leerImagenComprimida(file, 900, 0.8, (dataUrl) => {
    composerImgBase64 = dataUrl;
    composerImgPreviewSrc.src = dataUrl;
    composerImgPreview.style.display = "block";
  });
  e.target.value = "";
});

document.getElementById("composer-img-remove")?.addEventListener("click", () => {
  composerImgBase64 = "";
  composerImgPreviewSrc.src = "";
  composerImgPreview.style.display = "none";
});

document.getElementById("composer-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const textEl = document.getElementById("composer-text");
  const st = document.getElementById("composer-status");
  const btn = document.getElementById("composer-submit-btn");
  const texto = textEl.value.trim();

  if (!texto && !composerImgBase64) {
    st.textContent = "Escribe un mensaje o adjunta una imagen para publicar.";
    st.className = "status-msg error";
    return;
  }

  btn.disabled = true;
  st.textContent = "Publicando...";
  st.className = "status-msg";

  try {
    await addDoc(collection(db, "posts_inicio"), {
      texto,
      imagen: composerImgBase64 || "",
      autor: currentUserData?.apodo || currentUserData?.nombre || "Integrante MUSA",
      autorCorreo: (auth.currentUser?.email || "").toLowerCase(),
      autorRol: currentUserRole,
      likes: [],
      comentarios: [],
      creadoEn: Date.now()
    });
    textEl.value = "";
    composerImgBase64 = "";
    composerImgPreviewSrc.src = "";
    composerImgPreview.style.display = "none";
    st.textContent = "";
  } catch (err) {
    st.textContent = "No se pudo publicar tu post.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

// ================= INICIO: MODAL DE AVISOS Y ACTIVIDADES INTERNAS (CON IMAGEN) =================
function renderAvisoImgPreview() {
  const src = avisoImgBase64 || document.getElementById("aviso-img-url")?.value.trim() || "";
  const box = document.getElementById("aviso-img-preview");
  if (box) box.innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin imagen";
}

document.getElementById("aviso-img-file")?.addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files?.[0], 900, 0.8, (d) => { avisoImgBase64 = d; renderAvisoImgPreview(); });
  e.target.value = "";
});
document.getElementById("aviso-img-url")?.addEventListener("input", renderAvisoImgPreview);
document.getElementById("aviso-img-clear")?.addEventListener("click", () => {
  avisoImgBase64 = "";
  const urlInp = document.getElementById("aviso-img-url");
  if (urlInp) urlInp.value = "";
  renderAvisoImgPreview();
});

document.getElementById("open-aviso-modal-btn")?.addEventListener("click", () => {
  document.getElementById("aviso-form").reset();
  document.getElementById("aviso-id").value = "";
  avisoImgBase64 = "";
  renderAvisoImgPreview();
  document.querySelector("#aviso-modal .modal-header h2").textContent = "PUBLICAR AVISO O ACTIVIDAD";
  document.getElementById("aviso-submit-btn").textContent = "Publicar";
  document.getElementById("aviso-evento-fields").style.display = "none";
  document.getElementById("aviso-status").textContent = "";
  avisoFormBuilder.setQuestions([]);
  abrirModal("aviso-modal");
});
document.getElementById("close-aviso-modal")?.addEventListener("click", () => cerrarModal("aviso-modal"));
document.getElementById("aviso-modal")?.addEventListener("click", (e) => { if (e.target.id === "aviso-modal") cerrarModal("aviso-modal"); });
document.getElementById("aviso-prioridad")?.addEventListener("change", (e) => {
  document.getElementById("aviso-evento-fields").style.display = e.target.value === "evento_interno" ? "block" : "none";
});

document.getElementById("close-aviso-answer-modal")?.addEventListener("click", () => cerrarModal("aviso-answer-modal"));
document.getElementById("aviso-answer-modal")?.addEventListener("click", (e) => { if (e.target.id === "aviso-answer-modal") cerrarModal("aviso-answer-modal"); });

window.abrirFormularioAviso = (avisoId) => {
  const av = allAvisosLocalesCache.find((x) => x.id === avisoId);
  if (!av || !Array.isArray(av.formularioExtra) || !av.formularioExtra.length) return;
  activeAnswerAvisoId = avisoId;
  activeAnswerQuestions = av.formularioExtra;
  document.getElementById("aviso-answer-title").textContent = `FORMULARIO · ${av.titulo}`;
  document.getElementById("aviso-answer-status").textContent = "";
  renderDynamicForm(document.getElementById("aviso-answer-fields"), activeAnswerQuestions);
  abrirModal("aviso-answer-modal");
};

document.getElementById("aviso-answer-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeAnswerAvisoId) return;
  const st = document.getElementById("aviso-answer-status"), btn = document.getElementById("aviso-answer-submit-btn");
  btn.disabled = true; st.textContent = "Guardando respuestas..."; st.className = "status-msg";
  try {
    const respuestas = collectDynamicFormAnswers(document.getElementById("aviso-answer-fields"), activeAnswerQuestions);
    const ref = doc(db, "avisos", activeAnswerAvisoId), snap = await getDoc(ref);
    if (!snap.exists()) return;
    let arr = Array.isArray(snap.data().respuestasFormulario) ? [...snap.data().respuestasFormulario] : [];
    const myEmail = (auth.currentUser?.email || "").toLowerCase();
    arr = arr.filter((r) => (r.correo || "").toLowerCase() !== myEmail);
    arr.push({
      correo: myEmail,
      nombre: currentUserData?.nombre || currentUserData?.apodo || myEmail,
      respuestas,
      enviadoEn: Date.now()
    });
    await updateDoc(ref, { respuestasFormulario: arr });
    cerrarModal("aviso-answer-modal");
  } catch (err) {
    st.textContent = "Error al guardar respuestas."; st.className = "status-msg error";
  } finally { btn.disabled = false; }
});

window.verRespuestasFormularioAviso = (avisoId) => {
  const av = allAvisosLocalesCache.find((x) => x.id === avisoId);
  if (!av) return;
  const resps = Array.isArray(av.respuestasFormulario) ? av.respuestasFormulario : [];
  const preguntas = (av.formularioExtra || []).map((q) => q.pregunta);
  document.getElementById("reg-modal-title").textContent = `Respuestas · ${av.titulo}`;
  document.getElementById("reg-modal-body").innerHTML = !resps.length
    ? `<p style="color:var(--text-muted);">Aún nadie ha respondido este formulario.</p>`
    : `<div class="table-wrap"><table class="musa-table">
        <thead><tr><th>Nombre</th>${preguntas.map((p) => `<th>${escHtml(p)}</th>`).join("")}</tr></thead>
        <tbody>${resps.map((r) => `<tr>
          <td><strong>${escHtml(r.nombre)}</strong><div style="font-size:0.72rem; color:var(--text-muted);">${escHtml(r.correo)}</div></td>
          ${preguntas.map((p) => `<td>${escHtml(r.respuestas?.[p] || "-")}</td>`).join("")}
        </tr>`).join("")}</tbody>
      </table></div>`;
  abrirModal("registrations-modal");
};

// ================= INICIO: FEED COMBINADO (POSTS + AVISOS + NACIONALES) =================
function cargarInicioCombinado() {
  const cont = document.getElementById("avisos-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myNombre = currentUserData?.apodo || currentUserData?.nombre || myEmail;
  const puedeGestionar = esAdminOLider();

  let locales = [], nacionales = [], postsSociales = [];

  function pintarFeed() {
    const items = [
      ...nacionales.map((n) => ({ ...n, _kind: "aviso", _esNacional: true, tipo: n.prioridad || "normal", mensaje: n.texto || "" })),
      ...locales.map((l) => ({ ...l, _kind: "aviso", _esNacional: false })),
      ...postsSociales.map((p) => ({ ...p, _kind: "post_social" }))
    ]
      .filter((item) => !item.archivado || (currentUserRole === "master" && !item._esNacional))
      .sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    if (!items.length) {
      cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem; text-align:center; padding:1.5rem 0;">Aún no hay publicaciones ni avisos.</p>`;
      return;
    }

    cont.innerHTML = items.map((item) => {
      if (item._kind === "post_social") {
        const likes = Array.isArray(item.likes) ? item.likes : [];
        const yaLike = likes.includes(myEmail);
        const comentarios = Array.isArray(item.comentarios) ? item.comentarios : [];
        const autorRol = item.autorRol || obtenerRolPorCorreo(item.autorCorreo);
        const roleClass = obtenerClaseRol(autorRol);
        const roleLabel = obtenerEtiquetaRol(autorRol);
        const autorFoto = obtenerFotoPorCorreo(item.autorCorreo);
        const esMio = (item.autorCorreo || "").toLowerCase() === myEmail;
        const puedeBorrar = esMio || puedeGestionar;

        return `
          <article class="social-post-card">
            <span class="social-role-badge ${roleClass}">${escHtml(roleLabel)}</span>
            <div class="social-post-head">
              <div class="aviso-author-row">
                <span class="aviso-avatar">${autorFoto ? `<img src="${escHtml(autorFoto)}" alt="" />` : escHtml((item.autor || "M").trim().charAt(0).toUpperCase())}</span>
                <div class="aviso-author-meta">${escHtml(item.autor || "Integrante")} · ${escHtml(formatearHoraFecha(item.creadoEn))}</div>
              </div>
              ${puedeBorrar ? `<button type="button" class="comment-mini-btn del" onclick="borrarPostSocial('${item.id}')">Eliminar</button>` : ""}
            </div>
            ${item.texto ? `<div class="social-post-body">${escHtml(item.texto)}</div>` : ""}
            ${item.imagen ? `<img src="${escHtml(item.imagen)}" alt="Imagen de publicación" class="social-post-img" loading="lazy" decoding="async" />` : ""}
            <div class="social-post-footer">
              <span style="font-size:0.78rem; color:var(--text-muted); font-weight:600;">${comentarios.length} comentario(s)</span>
              <button type="button" class="star-like-btn ${yaLike ? "is-liked" : ""}" onclick="toggleLikePostSocial('${item.id}', ${yaLike})" aria-label="Me gusta">
                <span class="star-ico">★</span>
                <span>${likes.length}</span>
              </button>
            </div>
            <div>
              ${comentarios.map((c, idx) => {
                const cFoto = obtenerFotoPorCorreo(c.correo);
                const cEsMio = (c.correo || "").toLowerCase() === myEmail;
                return `
                  <div class="aviso-comment-item">
                    <div class="aviso-comment-top">
                      <div class="aviso-comment-head">
                        <span class="aviso-avatar sm">${cFoto ? `<img src="${escHtml(cFoto)}" alt="" />` : escHtml((c.autor || "M").trim().charAt(0).toUpperCase())}</span>
                        <span class="aviso-comment-meta">${escHtml(c.autor)} · ${escHtml(formatearHoraFecha(c.creadoEn))}</span>
                      </div>
                      ${(cEsMio || puedeGestionar) ? `<button type="button" class="comment-mini-btn del" onclick="borrarComentarioPostSocial('${item.id}', ${idx})">Borrar</button>` : ""}
                    </div>
                    <div class="aviso-comment-text">${escHtml(c.texto)}</div>
                  </div>`;
              }).join("")}
              <form class="aviso-comment-form" onsubmit="comentarPostSocial(event, '${item.id}')">
                <input type="text" required placeholder="Comenta..." />
                <button type="submit" class="btn small">Enviar</button>
              </form>
            </div>
          </article>`;
      }

      const av = item;
      const enterados = Array.isArray(av.enterados) ? av.enterados : [];
      const yaEnterado = enterados.some((x) => (x.correo || "").toLowerCase() === myEmail);
      const comentarios = Array.isArray(av.comentarios) ? av.comentarios : [];
      const fechaTxt = formatearHoraFecha(av.creadoEn);
      const esEventoInterno = !av._esNacional && av.tipo === "evento_interno";
      const esEventoAbierto = !av._esNacional && av.tipo === "evento_abierto";
      const participantes = Array.isArray(av.participantes) ? av.participantes : [];
      const yaParticipa = participantes.some((p) => (p.correo || "").toLowerCase() === myEmail);
      const asistieronCount = participantes.filter((p) => p.asistio).length;
      const infoCupo = (esEventoInterno || esEventoAbierto) ? obtenerEstadoCupo(av.cupo, participantes.length) : { limitado: false, lleno: false };

      if (av.esAvisoEncuestaInterna && Array.isArray(av.correosPermitidos)) {
        const permitido = puedeGestionar || currentUserRole === "maestro" || av.correosPermitidos.includes(myEmail);
        if (!permitido) return "";
      }

      const tieneForm = !av._esNacional && Array.isArray(av.formularioExtra) && av.formularioExtra.length > 0;
      const respsForm = Array.isArray(av.respuestasFormulario) ? av.respuestasFormulario : [];
      const yaRespondioForm = respsForm.some((r) => (r.correo || "").toLowerCase() === myEmail);

      const cardClass = av.tipo === "importante" ? "is-importante" : (esEventoInterno ? "is-evento-interno" : "");
      const cardInlineStyle = esEventoAbierto ? `style="background:#fef9c3; border-color:#ca8a04;"` : "";
      const badgeClass = av._esNacional ? "nacional" : (av.tipo === "importante" ? "importante" : (esEventoInterno ? "interno" : ""));
      const badgeInlineStyle = esEventoAbierto ? `style="background:#ca8a04; color:#ffffff; border-color:#854d0e;"` : "";
      const badgeText = av._esNacional ? "RED NACIONAL" : (esEventoAbierto ? "EVENTO" : (esEventoInterno ? "ACTIVIDAD" : (av.tipo === "importante" ? "IMPORTANTE" : "AVISO")));
      const autorNombre = av.autor || (av._esNacional ? "Dirección Nacional MUSA" : "Liderazgo MUSA");
      const autorFoto = obtenerFotoPorCorreo(av.autorCorreo);

      const accionesModeracion = (!av._esNacional && puedeGestionar) ? `
        <div class="moderation-actions">
          ${av.archivado ? `<span class="pill-tag warn">ARCHIVADO</span><button type="button" class="btn outline small" onclick="restaurarAviso('${av.id}')">Restaurar</button>` : `<button type="button" class="btn outline small" onclick="editarAviso('${av.id}')">Editar</button>${currentUserRole === "master" ? `<button type="button" class="btn outline small" onclick="archivarAviso('${av.id}')">Archivar</button>` : ""}`}
          ${currentUserRole === "master" ? `<button type="button" class="btn danger small" onclick="eliminarAvisoPermanentemente('${av.id}')">Borrar</button>` : `<button type="button" class="btn danger small" onclick="eliminarAviso('${av.id}')">Eliminar</button>`}
        </div>` : "";

      const botonPrincipalHtml = !av._esNacional && !esSoloLectura()
        ? (esEventoAbierto
            ? `<button type="button" class="aviso-action-pill ${yaParticipa ? "is-checked" : ""}" ${yaParticipa || infoCupo.lleno ? "disabled" : ""} onclick="registrarMiembroEnEventoAbierto('${av.id}', '${escHtml(av.eventoId || "")}')">
                 ${yaParticipa ? "✓ REGISTRADO" : (infoCupo.lleno ? "CUPO LLENO" : "REGISTRARME")}
               </button>`
            : esEventoInterno
              ? `<button type="button" class="aviso-action-pill ${yaParticipa ? "is-checked" : ""}" ${infoCupo.lleno && !yaParticipa ? "disabled" : ""} onclick="confirmarParticipacionInterna('${av.id}', ${yaParticipa})">
                   ${yaParticipa ? "✓ REGISTRADO" : (infoCupo.lleno ? "CUPO LLENO" : "REGISTRO")}
                 </button>`
              : `<button type="button" class="aviso-action-pill ${yaEnterado ? "is-checked" : ""}" onclick="toggleEnterado('${av.id}', ${yaEnterado})">
                   ${yaEnterado ? "✓ Enterado" : "Enterado"} (${enterados.length})
                 </button>`)
        : "";

      return `
        <div class="aviso-card ${cardClass}" ${cardInlineStyle}>
          <span class="aviso-floating-badge ${badgeClass}" ${badgeInlineStyle}>${badgeText}</span>

          <div class="aviso-head">
            <div>
              <h3 class="aviso-title">${escHtml(av.titulo)} ${infoCupo.limitado ? `<span class="cupo-tag ${infoCupo.clase}">${infoCupo.etiqueta}</span>` : ""}</h3>
              ${(esEventoInterno || esEventoAbierto) && (av.fechaEvento || av.lugarEvento) ? `<div class="post-meta" style="margin-top:0.25rem;">📅 ${escHtml(av.fechaEvento || "")} · 📍 ${escHtml(av.lugarEvento || "")} ${av.otorgaCreditos ? `· ⭐ ${escHtml(av.tipoCreditos || "Otorga créditos")}` : ""}</div>` : ""}
            </div>
            ${accionesModeracion}
          </div>

          <div class="aviso-inner-box">
            ${av.imagen ? `<img src="${escHtml(av.imagen)}" alt="Imagen del aviso" class="aviso-img" loading="lazy" decoding="async" />` : ""}
            <div class="aviso-body">${escHtml(av.mensaje)}</div>
            ${av.encuestaLink ? `<div style="margin-bottom:0.9rem;"><a href="${escHtml(av.encuestaLink)}" target="_blank" rel="noopener" class="btn small">INICIAR ENCUESTA DE SATISFACCIÓN</a></div>` : ""}
            <div class="aviso-inner-footer">
              <div class="aviso-author-row">
                <span class="aviso-avatar">${autorFoto ? `<img src="${escHtml(autorFoto)}" alt="" />` : escHtml(autorNombre.trim().charAt(0).toUpperCase())}</span>
                <div class="aviso-author-meta">${escHtml(autorNombre)}${fechaTxt ? ` - ${escHtml(fechaTxt)}` : ""}</div>
              </div>
              <div style="display:flex; gap:0.45rem; flex-wrap:wrap; align-items:center;">
                ${tieneForm && !esSoloLectura() ? `<button type="button" class="btn ${yaRespondioForm ? "success" : "outline"} small" onclick="abrirFormularioAviso('${av.id}')">${yaRespondioForm ? "✓ Formulario respondido" : "Responder formulario"}</button>` : ""}
                ${botonPrincipalHtml}
              </div>
            </div>

            ${!av._esNacional ? `
              <div class="aviso-sub-bar">
                ${esEventoInterno
                  ? `<span class="enterados-names">Confirmados: ${participantes.length}${av.cupo > 0 ? ` / ${av.cupo}` : ""} · Asistieron: ${asistieronCount}</span>`
                  : `<span class="enterados-names">${enterados.length ? "Enterados: " + enterados.map((x) => escHtml(x.nombre)).join(", ") : "Nadie ha marcado enterado aún"}</span>`}
                ${puedeGestionar && tieneForm ? `<button type="button" class="btn outline small" onclick="verRespuestasFormularioAviso('${av.id}')">Ver respuestas (${respsForm.length})</button>` : ""}
              </div>` : ""}
          </div>

          ${!av._esNacional ? `
            <div class="aviso-comments">
              <div class="aviso-comments-title">Comentarios</div>
              ${comentarios.map((c, idx) => {
                if (c.archivado && currentUserRole !== "master") return "";
                const esMio = (c.correo || "").toLowerCase() === myEmail, cFoto = obtenerFotoPorCorreo(c.correo), cFecha = formatearHoraFecha(c.creadoEn);
                const respuestas = Array.isArray(c.respuestas) ? c.respuestas : [];
                return `
                  <div class="aviso-comment-item">
                    <div class="aviso-comment-top">
                      <div class="aviso-comment-head">
                        <span class="aviso-avatar sm">${cFoto ? `<img src="${escHtml(cFoto)}" alt="" />` : escHtml((c.autor || "M").trim().charAt(0).toUpperCase())}</span>
                        <span class="aviso-comment-meta">${escHtml(c.autor)}${cFecha ? ` - ${escHtml(cFecha)}` : ""}</span>
                      </div>
                      <div class="aviso-comment-actions">
                        <button type="button" class="comment-mini-btn" onclick="prepararRespuestaComentario('${av.id}', ${idx}, '${escHtml(c.autor)}')">Responder</button>
                        ${(esMio || puedeGestionar) ? `<button type="button" class="comment-mini-btn edit" onclick="editarComentarioAviso('${av.id}', ${idx})">Editar</button>` : ""}
                        ${currentUserRole === "master"
                          ? `${c.archivado ? `<button type="button" class="comment-mini-btn" onclick="cambiarArchivoComentarioAviso('${av.id}', ${idx}, false)">Restaurar</button>` : `<button type="button" class="comment-mini-btn" onclick="cambiarArchivoComentarioAviso('${av.id}', ${idx}, true)">Archivar</button>`}<button type="button" class="comment-mini-btn del" onclick="borrarComentarioAviso('${av.id}', ${idx}, true)">Borrar</button>`
                          : ((esMio || puedeGestionar) ? `<button type="button" class="comment-mini-btn del" onclick="borrarComentarioAviso('${av.id}', ${idx})">Borrar</button>` : "")}
                      </div>
                    </div>
                    <div class="aviso-comment-text">${escHtml(c.texto)}</div>
                    ${respuestas.length ? `
                      <div class="aviso-replies-wrap">
                        ${respuestas.map((r) => {
                          const rFoto = obtenerFotoPorCorreo(r.correo), rFecha = formatearHoraFecha(r.creadoEn);
                          return `<div class="aviso-reply-item"><div class="aviso-comment-head"><span class="aviso-avatar sm">${rFoto ? `<img src="${escHtml(rFoto)}" alt="" />` : escHtml((r.autor || "M").trim().charAt(0).toUpperCase())}</span><span class="aviso-comment-meta">${escHtml(r.autor)}${rFecha ? ` - ${escHtml(rFecha)}` : ""}</span></div><div class="aviso-comment-text">${escHtml(r.texto)}</div></div>`;
                        }).join("")}
                      </div>` : ""}
                  </div>`;
              }).join("")}

              <div class="replying-banner" id="reply-banner-${av.id}">
                <span id="reply-banner-text-${av.id}"></span>
                <button type="button" class="comment-mini-btn del" onclick="cancelarRespuestaComentario('${av.id}')">Cancelar</button>
              </div>
              <form class="aviso-comment-form" onsubmit="comentarAviso(event, '${av.id}')">
                <input type="text" id="comment-input-${av.id}" required placeholder="Responder o comentar en este aviso..." />
                <button type="submit" class="btn small">Enviar</button>
              </form>
            </div>` : ""}
        </div>`;
    }).join("");
  }

  onSnapshot(collection(db, "avisos"), (snap) => {
    locales = []; snap.forEach((d) => locales.push({ id: d.id, ...d.data() }));
    allAvisosLocalesCache = locales;
    pintarFeed();
    renderPaseListaInternas();
  });
  onSnapshot(collection(db, "posts_inicio"), (snap) => {
    postsSociales = []; snap.forEach((d) => postsSociales.push({ id: d.id, ...d.data() }));
    allPostsInicioCache = postsSociales;
    pintarFeed();
  });
  onSnapshot(collection(db, "nacional_avisos"), (snap) => {
    nacionales = [];
    snap.forEach((d) => {
      const data = d.data(), aud = data.audiencia || "ambos";
      if (aud === "ambos" || (aud === "lideres" && puedeGestionar) || (aud === "miembros" && !puedeGestionar)) nacionales.push({ id: d.id, ...data });
    });
    pintarFeed();
  });

  window.__myNombreAviso = myNombre;
  window.__myEmailAviso = myEmail;
}

window.toggleLikePostSocial = async (postId, yaLike) => {
  const ref = doc(db, "posts_inicio", postId), snap = await getDoc(ref);
  if (!snap.exists()) return;
  let likes = Array.isArray(snap.data().likes) ? [...snap.data().likes] : [];
  likes = yaLike ? likes.filter((e) => e !== window.__myEmailAviso) : [...new Set([...likes, window.__myEmailAviso])];
  await updateDoc(ref, { likes });
};

window.comentarPostSocial = async (e, postId) => {
  e.preventDefault();
  const inp = e.target.querySelector("input"), texto = inp.value.trim(); if (!texto) return;
  const ref = doc(db, "posts_inicio", postId), snap = await getDoc(ref); if (!snap.exists()) return;
  const comentarios = Array.isArray(snap.data().comentarios) ? [...snap.data().comentarios] : [];
  comentarios.push({ autor: window.__myNombreAviso, correo: window.__myEmailAviso, texto, creadoEn: Date.now() });
  await updateDoc(ref, { comentarios });
  inp.value = "";
};

window.borrarComentarioPostSocial = async (postId, idx) => {
  if (!confirm("¿Borrar este comentario?")) return;
  const ref = doc(db, "posts_inicio", postId), snap = await getDoc(ref); if (!snap.exists()) return;
  const comentarios = [...(snap.data().comentarios || [])];
  comentarios.splice(idx, 1);
  await updateDoc(ref, { comentarios });
};

window.borrarPostSocial = async (postId) => {
  if (!confirm("¿Eliminar esta publicación?")) return;
  await deleteDoc(doc(db, "posts_inicio", postId));
};

window.prepararRespuestaComentario = (avisoId, commentIdx, autor) => {
  replyStateByAviso[avisoId] = { idx: commentIdx, autor };
  const banner = document.getElementById(`reply-banner-${avisoId}`), txt = document.getElementById(`reply-banner-text-${avisoId}`), inp = document.getElementById(`comment-input-${avisoId}`);
  if (banner && txt) { txt.textContent = `Respondiendo a ${autor}`; banner.classList.add("is-visible"); }
  if (inp) { inp.placeholder = `Escribe tu respuesta para ${autor}...`; inp.focus(); }
};

window.cancelarRespuestaComentario = (avisoId) => {
  delete replyStateByAviso[avisoId];
  const banner = document.getElementById(`reply-banner-${avisoId}`), inp = document.getElementById(`comment-input-${avisoId}`);
  if (banner) banner.classList.remove("is-visible");
  if (inp) inp.placeholder = "Responder o comentar en este aviso...";
};

document.getElementById("aviso-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider()) return;
  const st = document.getElementById("aviso-status"), btn = document.getElementById("aviso-submit-btn"), tipo = document.getElementById("aviso-prioridad").value;
  btn.disabled = true; st.textContent = "Publicando..."; st.className = "status-msg";
  const imagenFinal = avisoImgBase64 || document.getElementById("aviso-img-url")?.value.trim() || "";
  const payload = {
    titulo: document.getElementById("aviso-titulo").value.trim(), tipo,
    fechaEvento: tipo === "evento_interno" ? document.getElementById("aviso-ev-fecha").value.trim() : "",
    lugarEvento: tipo === "evento_interno" ? document.getElementById("aviso-ev-lugar").value.trim() : "",
    cupo: tipo === "evento_interno" ? Math.max(0, parseInt(document.getElementById("aviso-ev-cupo")?.value, 10) || 0) : 0,
    mensaje: document.getElementById("aviso-contenido").value.trim(),
    imagen: imagenFinal,
    formularioExtra: avisoFormBuilder.getQuestions()
  };
  try {
    const editId = document.getElementById("aviso-id").value;
    if (editId) {
      await updateDoc(doc(db, "avisos", editId), payload);
    } else {
      await addDoc(collection(db, "avisos"), {
        ...payload,
        autor: currentUserData?.apodo || currentUserData?.nombre || "Líder MUSA",
        autorCorreo: (auth.currentUser?.email || "").toLowerCase(),
        enterados: [], participantes: [], comentarios: [], respuestasFormulario: [], creadoEn: Date.now()
      });
      if (tipo === "importante") enviarNotificacionPush({ destino: "todos", titulo: "⚠️ Aviso importante · MUSA", mensaje: payload.titulo });
      else if (tipo === "evento_interno") enviarNotificacionPush({ destino: "todos", titulo: "📅 Nueva actividad interna · MUSA", mensaje: payload.titulo });
    }
    e.target.reset(); avisoImgBase64 = ""; avisoFormBuilder.setQuestions([]); cerrarModal("aviso-modal");
  } catch (err) { st.textContent = "Error al publicar."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

window.registrarMiembroEnEventoAbierto = async (avisoId, eventoId) => {
  if (esSoloLectura() || !eventoId) return;
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myNombre = currentUserData?.nombre || currentUserData?.apodo || myEmail;
  try {
    const qExist = query(collection(db, "registros_eventos"), where("eventoId", "==", eventoId));
    const snapExist = await getDocs(qExist);
    let yaExiste = false;
    snapExist.forEach((d) => {
      if ((d.data().correo || "").toLowerCase() === myEmail) yaExiste = true;
    });

    const avRef = doc(db, "avisos", avisoId);
    const avSnap = await getDoc(avRef);
    const avData = avSnap.exists() ? avSnap.data() : {};

    if (!yaExiste) {
      await addDoc(collection(db, "registros_eventos"), {
        eventoId,
        eventoTitulo: avData.titulo || "",
        nombre: myNombre,
        correo: myEmail,
        matricula: currentUserData?.matricula || "-",
        programa: currentUserData?.programa || currentUserData?.carrera || "-",
        semestre: currentUserData?.semestre || "-",
        asistio: false,
        registradoEn: Date.now()
      });
    }

    if (avSnap.exists()) {
      const parts = Array.isArray(avData.participantes) ? [...avData.participantes] : [];
      if (!parts.some((p) => (p.correo || "").toLowerCase() === myEmail)) {
        parts.push({ correo: myEmail, nombre: myNombre, matricula: currentUserData?.matricula || "-", asistio: false, confirmadoEn: Date.now() });
        await updateDoc(avRef, { participantes: parts });
      }
    }
    alert("¡Listo! Quedaste registrado(a) en el evento con tus datos de MUSA.");
    cargarEventosAdmin();
  } catch (err) {
    console.error(err);
    alert("No se pudo completar tu registro. Intenta de nuevo.");
  }
};

window.confirmarParticipacionInterna = async (avisoId, yaParticipa) => {
  if (esSoloLectura()) return;
  const ref = doc(db, "avisos", avisoId), snap = await getDoc(ref); if (!snap.exists()) return;
  const data = snap.data(), cupo = parseInt(data.cupo || "0", 10) || 0;
  let arr = Array.isArray(data.participantes) ? [...data.participantes] : [];
  if (yaParticipa) arr = arr.filter((p) => (p.correo || "").toLowerCase() !== window.__myEmailAviso);
  else {
    if (cupo > 0 && arr.length >= cupo) { alert("El cupo para esta actividad interna está lleno."); return; }
    arr.push({ correo: window.__myEmailAviso, nombre: currentUserData?.nombre || currentUserData?.apodo || window.__myEmailAviso, matricula: currentUserData?.matricula || "-", asistio: false, confirmadoEn: Date.now() });
  }
  await updateDoc(ref, { participantes: arr });
};

window.verParticipantesInternos = async (avisoId, titulo) => {
  if (!esAdminOLider()) return;
  const snap = await getDoc(doc(db, "avisos", avisoId)); if (!snap.exists()) return;
  const parts = Array.isArray(snap.data().participantes) ? snap.data().participantes : [];
  document.getElementById("reg-modal-title").textContent = `Confirmados · ${titulo}`;
  document.getElementById("reg-modal-body").innerHTML = !parts.length
    ? `<p style="color:var(--text-muted);">Aún no hay integrantes confirmados.</p>`
    : `<div style="margin-bottom:0.85rem;"><button type="button" class="btn outline small" onclick="descargarCsvInternos('${avisoId}', '${escHtml(titulo)}')">Descargar Excel (.csv)</button></div>
       <div class="table-wrap"><table class="musa-table"><thead><tr><th>Nombre</th><th>Matrícula</th><th>Asistió</th><th>Acción</th></tr></thead><tbody>${parts.map((p) => `<tr><td><strong>${escHtml(p.nombre)}</strong></td><td>${escHtml(p.matricula || "-")}</td><td>${p.asistio ? "✓ Sí" : "Pendiente"}</td><td><button type="button" class="btn danger small" onclick="quitarParticipanteInterno('${avisoId}', '${escHtml(p.correo)}', '${escHtml(titulo)}')">Dar de baja</button></td></tr>`).join("")}</tbody></table></div>`;
  abrirModal("registrations-modal");
};

window.descargarCsvInternos = async (avisoId, titulo) => {
  if (!esAdminOLider()) return;
  const snap = await getDoc(doc(db, "avisos", avisoId)); if (!snap.exists()) return;
  const parts = Array.isArray(snap.data().participantes) ? snap.data().participantes : [];
  if (!parts.length) return;
  const rows = [["Nombre", "Correo", "Matricula", "Asistio"], ...parts.map((p) => [p.nombre, p.correo, p.matricula, p.asistio ? "SI" : "NO"])];
  const csv = rows.map((row) => row.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
  a.download = `asistencia-interna-${titulo.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`; a.click();
};

window.quitarParticipanteInterno = async (avisoId, correo, titulo) => {
  if (!esAdminOLider() || !confirm("¿Dar de baja a este integrante y liberar su lugar?")) return;
  const ref = doc(db, "avisos", avisoId), snap = await getDoc(ref); if (!snap.exists()) return;
  await updateDoc(ref, { participantes: (snap.data().participantes || []).filter((p) => (p.correo || "").toLowerCase() !== correo.toLowerCase()) });
  window.verParticipantesInternos(avisoId, titulo);
};

window.editarAviso = async (id) => {
  if (!esAdminOLider()) return;
  const snap = await getDoc(doc(db, "avisos", id));
  if (!snap.exists()) { alert("El aviso ya no existe."); return; }
  const aviso = snap.data();
  document.getElementById("aviso-form").reset();
  document.getElementById("aviso-id").value = id;
  document.getElementById("aviso-titulo").value = aviso.titulo || "";
  document.getElementById("aviso-prioridad").value = aviso.tipo || "normal";
  document.getElementById("aviso-evento-fields").style.display = aviso.tipo === "evento_interno" ? "block" : "none";
  document.getElementById("aviso-ev-fecha").value = aviso.fechaEvento || "";
  document.getElementById("aviso-ev-lugar").value = aviso.lugarEvento || "";
  document.getElementById("aviso-ev-cupo").value = aviso.cupo || 0;
  document.getElementById("aviso-contenido").value = aviso.mensaje || "";
  avisoImgBase64 = (aviso.imagen || "").startsWith("data:") ? aviso.imagen : "";
  document.getElementById("aviso-img-url").value = avisoImgBase64 ? "" : (aviso.imagen || "");
  renderAvisoImgPreview();
  avisoFormBuilder.setQuestions(aviso.formularioExtra || []);
  document.querySelector("#aviso-modal .modal-header h2").textContent = "EDITAR AVISO O ACTIVIDAD";
  document.getElementById("aviso-submit-btn").textContent = "Guardar cambios";
  abrirModal("aviso-modal");
};
window.archivarAviso = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar este aviso?")) return; await ejecutarModeracion("No se pudo archivar.", () => updateDoc(doc(db, "avisos", id), { archivado: true, archivadoEn: Date.now(), archivadoPor: auth.currentUser.email })); };
window.restaurarAviso = async (id) => { if (currentUserRole !== "master") return; await ejecutarModeracion("No se pudo restaurar.", () => updateDoc(doc(db, "avisos", id), { archivado: false, archivadoEn: null, archivadoPor: null })); };
window.eliminarAvisoPermanentemente = async (id) => { if (currentUserRole !== "master" || !confirm("¿Borrar PERMANENTEMENTE este aviso?")) return; await ejecutarModeracion("No se pudo borrar.", () => deleteDoc(doc(db, "avisos", id))); };
window.eliminarAviso = async (id) => { if (!esAdminOLider()) return; if (confirm("¿Eliminar este aviso permanentemente?")) await ejecutarModeracion("No se pudo eliminar.", () => deleteDoc(doc(db, "avisos", id))); };

window.toggleEnterado = async (id, ya) => {
  if (esSoloLectura()) return;
  const ref = doc(db, "avisos", id), snap = await getDoc(ref); if (!snap.exists()) return;
  let arr = Array.isArray(snap.data().enterados) ? snap.data().enterados : [];
  arr = ya ? arr.filter((x) => (x.correo || "").toLowerCase() !== window.__myEmailAviso) : [...arr, { correo: window.__myEmailAviso, nombre: window.__myNombreAviso }];
  await updateDoc(ref, { enterados: arr });
};

window.comentarAviso = async (e, id) => {
  e.preventDefault();
  const inp = e.target.querySelector("input"), texto = inp.value.trim(); if (!texto) return;
  const ref = doc(db, "avisos", id), snap = await getDoc(ref); if (!snap.exists()) return;
  const comentarios = Array.isArray(snap.data().comentarios) ? [...snap.data().comentarios] : [];
  const replyTarget = replyStateByAviso[id];
  if (replyTarget && comentarios[replyTarget.idx]) {
    const prevResp = Array.isArray(comentarios[replyTarget.idx].respuestas) ? [...comentarios[replyTarget.idx].respuestas] : [];
    prevResp.push({ autor: window.__myNombreAviso, correo: window.__myEmailAviso, texto, creadoEn: Date.now() });
    comentarios[replyTarget.idx] = { ...comentarios[replyTarget.idx], respuestas: prevResp };
    window.cancelarRespuestaComentario(id);
  } else {
    comentarios.push({ autor: window.__myNombreAviso, correo: window.__myEmailAviso, texto, respuestas: [], creadoEn: Date.now() });
  }
  await updateDoc(ref, { comentarios }); inp.value = "";
};

window.editarComentarioAviso = async (id, idx) => {
  const ref = doc(db, "avisos", id), snap = await getDoc(ref); if (!snap.exists()) return;
  const comentarios = [...(snap.data().comentarios || [])]; if (!comentarios[idx]) return;
  const esMio = (comentarios[idx].correo || "").toLowerCase() === window.__myEmailAviso;
  if (!esMio && !esAdminOLider()) return;
  const nuevo = prompt("Editar comentario:", comentarios[idx].texto);
  if (nuevo === null || !nuevo.trim()) return;
  comentarios[idx] = { ...comentarios[idx], texto: nuevo.trim() }; await updateDoc(ref, { comentarios });
};
window.cambiarArchivoComentarioAviso = async (id, idx, archivado) => {
  if (currentUserRole !== "master") return;
  await ejecutarModeracion("No se pudo actualizar.", async () => {
    const ref = doc(db, "avisos", id), snap = await getDoc(ref); if (!snap.exists()) return;
    const comentarios = [...(snap.data().comentarios || [])]; if (!comentarios[idx]) return;
    comentarios[idx] = { ...comentarios[idx], archivado }; await updateDoc(ref, { comentarios });
  });
};
window.borrarComentarioAviso = async (id, idx, permanente = false) => {
  const ref = doc(db, "avisos", id), snap = await getDoc(ref); if (!snap.exists()) return;
  const comentarios = [...(snap.data().comentarios || [])]; if (!comentarios[idx]) return;
  const esMio = (comentarios[idx].correo || "").toLowerCase() === window.__myEmailAviso;
  if (permanente && currentUserRole !== "master") return;
  if (!permanente && !esMio && !esAdminOLider()) return;
  if (!confirm("¿Borrar este comentario?")) return;
  await ejecutarModeracion("No se pudo borrar.", async () => { comentarios.splice(idx, 1); await updateDoc(ref, { comentarios }); });
};

// ================= CHAT INTERNO (ASISTENTE IA + CONVERSACIONES + BUSCADOR) =================
document.getElementById("chat-search-input")?.addEventListener("input", (e) => renderChatSidebar(e.target.value.trim().toLowerCase()));

function renderChatSidebar(filtro = "") {
  const box = document.getElementById("chat-contacts-list");
  if (!box) return;
  const myEmail = (auth.currentUser?.email || "").toLowerCase();

  if (filtro) {
    const lista = allUsersCache.filter((u) => {
      const mail = (u.correo || "").toLowerCase();
      if (!mail || mail === myEmail) return false;
      return [u.nombre, u.apodo, u.carrera, u.programa, u.rol].some((v) => (v || "").toLowerCase().includes(filtro));
    });
    if (!lista.length) { box.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); padding:0.5rem;">Sin coincidencias.</p>`; return; }
    box.innerHTML = lista.map((u) => {
      const otherMail = (u.correo || "").toLowerCase();
      const dmId = "dm_" + [myEmail, otherMail].sort().join("__").replace(/[^a-z0-9_]/gi, "_");
      const label = u.apodo || u.nombre || u.correo;
      return `<button type="button" class="chat-contact-btn ${activeChatRoomId === dmId ? "is-active" : ""}" onclick="abrirChatDirecto('${dmId}', '${escHtml(label)}', '${escHtml(otherMail)}')">
        <span class="user-avatar-sm">${u.foto ? `<img src="${escHtml(u.foto)}" alt="" />` : escHtml(label.charAt(0).toUpperCase())}</span>
        <div><div class="chat-contact-name">${escHtml(label)}</div><div class="chat-contact-role">${escHtml(obtenerEtiquetaRol(u.rol))}</div></div></button>`;
    }).join("");
    return;
  }

  const botBtnHtml = `
    <button type="button" class="chat-contact-btn ${activeChatRoomId === BOT_CHAT_ROOM_ID ? "is-active" : ""}" onclick="abrirChatDirecto('${BOT_CHAT_ROOM_ID}', 'Asistente MUSA (IA)', '')">
      <span class="user-avatar-sm" style="background:linear-gradient(135deg,#4a145c,#7d93c8);">✨</span>
      <div style="min-width:0;"><div class="chat-contact-name">Asistente MUSA (IA)</div><div class="chat-contact-role">Ideas, créditos y dudas</div></div>
    </button>`;

  if (!activeChatsCache.length) {
    box.innerHTML = botBtnHtml + `<p style="font-size:0.84rem; color:var(--text-muted); padding:0.6rem;">Usa el buscador de arriba para chatear con otros integrantes.</p>`;
    return;
  }

  box.innerHTML = botBtnHtml + activeChatsCache.map((chat) => {
    const participants = Array.isArray(chat.participants) ? chat.participants : [];
    const otherMail = (participants.find((p) => p.toLowerCase() !== myEmail) || "").toLowerCase();
    const otherUser = allUsersCache.find((u) => (u.correo || "").toLowerCase() === otherMail);
    const label = otherUser?.apodo || otherUser?.nombre || otherMail || "Conversación";
    const foto = otherUser?.foto || "";
    const preview = chat.lastMsg ? String(chat.lastMsg).slice(0, 32) : "Sin mensajes";

    return `<button type="button" class="chat-contact-btn ${activeChatRoomId === chat.id ? "is-active" : ""}" onclick="abrirChatDirecto('${chat.id}', '${escHtml(label)}', '${escHtml(otherMail)}')">
      <span class="user-avatar-sm">${foto ? `<img src="${escHtml(foto)}" alt="" />` : escHtml(label.charAt(0).toUpperCase())}</span>
      <div style="min-width:0;"><div class="chat-contact-name">${escHtml(label)}</div><div class="chat-contact-role" style="white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escHtml(preview)}</div></div></button>`;
  }).join("");
}

function renderBotChatMessages() {
  const msgBox = document.getElementById("chat-messages-box");
  if (!msgBox) return;
  const welcomeHtml = `<div class="chat-bubble"><div class="chat-bubble-meta">Asistente MUSA (IA)</div><div>¡Hola! Soy el Asistente de MUSA La Salle Bajío. Puedo ayudarte a aterrizar ideas en formato de arteterapia, resolver dudas sobre créditos de permanencia, requisitos para ser líder o cómo usar el portal. ¿En qué te ayudo hoy?</div></div>`;
  const histHtml = botChatHistory.map((m) => `
    <div class="chat-bubble ${m.role === "user" ? "mine" : ""}">
      <div class="chat-bubble-meta">${m.role === "user" ? "Tú" : "Asistente MUSA (IA)"}</div>
      <div>${escHtml(m.text)}</div>
    </div>`).join("");
  msgBox.innerHTML = welcomeHtml + histHtml;
  msgBox.scrollTop = msgBox.scrollHeight;
}

window.abrirChatDirecto = (roomId, nombre, otherEmail = "") => {
  activeChatRoomId = roomId; activeChatOtherEmail = (otherEmail || "").toLowerCase();
  document.getElementById("chat-active-header").textContent = roomId === BOT_CHAT_ROOM_ID ? "✨ Asistente MUSA (IA)" : `Chat con ${nombre}`;
  document.getElementById("chat-send-form").style.display = "flex";
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());
  if (unsubscribeChat) { unsubscribeChat(); unsubscribeChat = null; }

  if (roomId === BOT_CHAT_ROOM_ID) {
    renderBotChatMessages();
    return;
  }

  markNotifSeen(`chat_${roomId}`, Date.now());
  const msgBox = document.getElementById("chat-messages-box");
  msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Cargando conversación...</p>`;
  unsubscribeChat = onSnapshot(query(collection(db, "chats", roomId, "messages"), orderBy("creadoEn", "asc")), (snap) => {
    const myEmail = (auth.currentUser?.email || "").toLowerCase();
    if (snap.empty) { msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Aún no hay mensajes. ¡Saluda!</p>`; return; }
    msgBox.innerHTML = snap.docs.map((d) => {
      const m = d.data();
      return `<div class="chat-bubble ${(m.correo || "").toLowerCase() === myEmail ? "mine" : ""}"><div class="chat-bubble-meta">${escHtml(m.autor || "")}</div><div>${escHtml(m.texto)}</div></div>`;
    }).join("");
    msgBox.scrollTop = msgBox.scrollHeight;
  });
};

document.getElementById("chat-send-form")?.addEventListener("submit", async (e) => {
  e.preventDefault(); if (!activeChatRoomId) return;
  const inp = document.getElementById("chat-message-input"), texto = inp.value.trim(); if (!texto) return;
  inp.value = "";

  if (activeChatRoomId === BOT_CHAT_ROOM_ID) {
    botChatHistory.push({ role: "user", text: texto });
    botChatHistory.push({ role: "bot", text: "Pensando..." });
    renderBotChatMessages();
    try {
      const res = await fetch(MUSA_BOT_API_URL, {
        method: "POST",
        body: JSON.stringify({ mode: "chat", message: texto, history: botChatHistory.slice(0, -1).slice(-6) })
      });
      const data = await res.json();
      botChatHistory[botChatHistory.length - 1] = {
        role: "bot",
        text: data.ok ? data.reply : (data.error || "No pude responder en este momento.")
      };
    } catch (err) {
      botChatHistory[botChatHistory.length - 1] = { role: "bot", text: "Hubo un error de conexión con el asistente. Intenta de nuevo." };
    }
    renderBotChatMessages();
    return;
  }

  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myName = currentUserData?.apodo || currentUserData?.nombre || myEmail || "Integrante";
  const now = Date.now();
  await addDoc(collection(db, "chats", activeChatRoomId, "messages"), { autor: myName, correo: myEmail, texto, creadoEn: now });
  const participants = activeChatOtherEmail ? [myEmail, activeChatOtherEmail] : [myEmail];
  await setDoc(doc(db, "chats", activeChatRoomId), { participants, lastSender: myName, lastSenderEmail: myEmail, lastMsg: texto, lastAt: now }, { merge: true });
  if (activeChatOtherEmail) enviarNotificacionPush({ destino: "usuario", correo: activeChatOtherEmail, titulo: `💬 Mensaje de ${myName}`, mensaje: texto.slice(0, 110) });
});

// ================= ACTIVIDADES Y PASE DE LISTA (SEPARADOS) =================
function agregarPanelEv(titulo = "", contenido = "") {
  document.getElementById("ev-paneles-empty").style.display = "none";
  const div = document.createElement("div"); div.className = "builder-item";
  div.innerHTML = `<div class="builder-item-top"><span>Pestaña</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div>
    <div class="form-group"><input type="text" class="ev-p-tit" value="${escHtml(titulo)}" placeholder="Título" /></div>
    <div class="form-group" style="margin-bottom:0;"><textarea class="ev-p-cont" rows="2" placeholder="Contenido (Markdown)">${escHtml(contenido)}</textarea></div>`;
  document.getElementById("ev-paneles-list").appendChild(div);
}
function agregarProgEv(tipo = "actividad", item = {}) {
  document.getElementById("ev-programa-empty").style.display = "none";
  const div = document.createElement("div"); div.className = "builder-item"; div.dataset.tipo = tipo;
  div.innerHTML = tipo === "descanso"
    ? `<div class="builder-item-top"><span>Descanso</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div><input type="text" class="ev-pr-txt" value="${escHtml(item.texto || "Receso")}" />`
    : `<div class="builder-item-top"><span>Actividad</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div><div class="form-row-3" style="margin-bottom:0;"><input type="text" class="ev-pr-hora" value="${escHtml(item.hora || "")}" placeholder="Hora" /><input type="text" class="ev-pr-act" value="${escHtml(item.actividad || "")}" placeholder="Actividad" /><input type="text" class="ev-pr-imp" value="${escHtml(item.imparte || "")}" placeholder="Imparte" /></div>`;
  document.getElementById("ev-programa-list").appendChild(div);
}
document.getElementById("add-panel-btn")?.addEventListener("click", () => agregarPanelEv());
document.getElementById("add-prog-act-btn")?.addEventListener("click", () => agregarProgEv("actividad"));
document.getElementById("add-prog-break-btn")?.addEventListener("click", () => agregarProgEv("descanso"));

function renderEvFlyerPreview() {
  const src = evFlyerBase64 || document.getElementById("ev-flyer-url").value.trim();
  document.getElementById("ev-flyer-preview").innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin flyer seleccionado";
}
document.getElementById("ev-flyer-file")?.addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 900, 0.8, (d) => { evFlyerBase64 = d; renderEvFlyerPreview(); }));
document.getElementById("ev-flyer-url")?.addEventListener("input", renderEvFlyerPreview);
document.getElementById("ev-flyer-clear")?.addEventListener("click", () => { evFlyerBase64 = ""; document.getElementById("ev-flyer-url").value = ""; renderEvFlyerPreview(); });
document.getElementById("ev-otorga-creditos")?.addEventListener("change", (e) => {
  const wrap = document.getElementById("ev-creditos-wrap");
  if (wrap) wrap.style.display = e.target.checked ? "block" : "none";
});

function limpiarFormEvento() {
  document.getElementById("ev-form").reset(); document.getElementById("ev-id").value = "";
  publishingPropId = null;
  if (document.getElementById("ev-cupo")) document.getElementById("ev-cupo").value = 0;
  if (document.getElementById("ev-otorga-creditos")) document.getElementById("ev-otorga-creditos").checked = false;
  if (document.getElementById("ev-tipo-creditos")) document.getElementById("ev-tipo-creditos").value = "";
  if (document.getElementById("ev-creditos-wrap")) document.getElementById("ev-creditos-wrap").style.display = "none";
  evFlyerBase64 = ""; renderEvFlyerPreview();
  document.getElementById("ev-paneles-list").innerHTML = ""; document.getElementById("ev-programa-list").innerHTML = "";
  document.getElementById("ev-paneles-empty").style.display = "block"; document.getElementById("ev-programa-empty").style.display = "block";
  evFormBuilder.setQuestions([]);
  document.getElementById("ev-form-heading").textContent = "NUEVA ACTIVIDAD / EVENTO";
  document.getElementById("ev-submit-btn").textContent = "Publicar actividad";
  document.getElementById("ev-status").textContent = "";
}
document.getElementById("open-ev-modal-btn")?.addEventListener("click", () => { limpiarFormEvento(); abrirModal("evento-modal"); });
document.getElementById("close-ev-modal")?.addEventListener("click", () => cerrarModal("evento-modal"));
document.getElementById("ev-cancel-btn")?.addEventListener("click", () => cerrarModal("evento-modal"));
document.getElementById("evento-modal")?.addEventListener("click", (e) => { if (e.target.id === "evento-modal") cerrarModal("evento-modal"); });

document.getElementById("ev-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider()) return;
  const st = document.getElementById("ev-status"), btn = document.getElementById("ev-submit-btn");
  btn.disabled = true; st.textContent = "Guardando actividad..."; st.className = "status-msg";
  const panelesInfo = [...document.querySelectorAll("#ev-paneles-list .builder-item")].map((b) => ({ titulo: b.querySelector(".ev-p-tit").value.trim(), contenido: b.querySelector(".ev-p-cont").value.trim() })).filter((p) => p.titulo || p.contenido);
  const programaEvento = [...document.querySelectorAll("#ev-programa-list .builder-item")].map((b) => b.dataset.tipo === "descanso" ? { tipo: "descanso", texto: b.querySelector(".ev-pr-txt").value.trim() } : { tipo: "actividad", hora: b.querySelector(".ev-pr-hora").value.trim(), actividad: b.querySelector(".ev-pr-act").value.trim(), imparte: b.querySelector(".ev-pr-imp").value.trim() }).filter((r) => r.texto || r.actividad);
  const formularioExtra = evFormBuilder.getQuestions();

  const payload = {
    destacar: document.getElementById("ev-destacar").checked, requiereQR: document.getElementById("ev-requiere-qr").checked,
    otorgaCreditos: Boolean(document.getElementById("ev-otorga-creditos")?.checked),
    tipoCreditos: document.getElementById("ev-otorga-creditos")?.checked ? (document.getElementById("ev-tipo-creditos")?.value.trim() || "") : "",
    titulo: document.getElementById("ev-titulo").value.trim(), fechaOrden: document.getElementById("ev-fecha-orden").value,
    fecha: document.getElementById("ev-fecha").value.trim(), hora: document.getElementById("ev-hora").value.trim(),
    lugar: document.getElementById("ev-lugar").value.trim(), colorFondo: document.getElementById("ev-color-fondo").value,
    colorAcento: document.getElementById("ev-color-acento").value, habilitarRegistro: document.getElementById("ev-registro").value === "true",
    cupo: Math.max(0, parseInt(document.getElementById("ev-cupo")?.value, 10) || 0),
    flyer: evFlyerBase64 || document.getElementById("ev-flyer-url").value.trim(),
    descripcionRapida: document.getElementById("ev-desc-rapida").value.trim(), infoCompleta: document.getElementById("ev-info-completa").value.trim(),
    panelesInfo, programaEvento, formularioExtra, preguntasExtra: formularioExtra.map((q) => q.pregunta)
  };
  try {
    const editId = document.getElementById("ev-id").value;
    if (editId) {
      await updateDoc(doc(db, "eventos", editId), payload);
    } else {
      const evRef = await addDoc(collection(db, "eventos"), { ...payload, creadoEn: Date.now() });
      enviarNotificacionPush({ destino: "todos", titulo: "🎉 Nueva actividad MUSA", mensaje: `${payload.titulo}${payload.fecha ? ` · ${payload.fecha}` : ""}` });
      const hoyStr = new Date().toISOString().slice(0, 10);
      if (!payload.fechaOrden || payload.fechaOrden >= hoyStr) await addDoc(collection(db, "avisos"), {
        titulo: payload.titulo,
        tipo: "evento_abierto",
        eventoId: evRef.id,
        fechaEvento: `${payload.fecha || ""} · ${payload.hora || ""}`.trim(),
        lugarEvento: payload.lugar || "",
        cupo: payload.cupo || 0,
        otorgaCreditos: payload.otorgaCreditos || false,
        tipoCreditos: payload.tipoCreditos || "",
        mensaje: payload.descripcionRapida || payload.infoCompleta || "",
        imagen: payload.flyer || "",
        autor: currentUserData?.apodo || currentUserData?.nombre || "Liderazgo MUSA",
        autorCorreo: (auth.currentUser?.email || "").toLowerCase(),
        enterados: [],
        participantes: [],
        comentarios: [],
        respuestasFormulario: [],
        creadoEn: Date.now()
      });
    }
    if (!editId && publishingPropId) {
      await updateDoc(doc(db, "propuestas", publishingPropId), { estado: "publicada", actualizadoEn: Date.now() }).catch(() => {});
      const propPub = (window.__propuestasCache || []).find((x) => x.id === publishingPropId);
      if (propPub?.proponenteCorreo) enviarNotificacionPush({ destino: "usuario", correo: propPub.proponenteCorreo, titulo: "🚀 ¡Tu actividad ya fue publicada!", mensaje: `"${propPub.nombreActividad}" ya aparece en cartelera.` });
      publishingPropId = null;
    }
    cerrarModal("evento-modal"); cargarEventosAdmin();
  } catch (err) { console.error(err); st.textContent = "Error: " + (err.message || "No se pudo guardar."); st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

async function cargarEventosAdmin() {
  const contAct = document.getElementById("events-admin-list");
  const contPase = document.getElementById("pase-lista-abiertas-list");
  const [evSnap, regSnap] = await Promise.all([
    getDocs(collection(db, "eventos")),
    getDocs(collection(db, "registros_eventos"))
  ]);

  const conteoPorEvento = {};
  regSnap.forEach((d) => {
    const evId = d.data().eventoId;
    if (evId) conteoPorEvento[evId] = (conteoPorEvento[evId] || 0) + 1;
  });

  allEventsCache = [];
  evSnap.forEach((d) => allEventsCache.push({ id: d.id, ...d.data(), _ocupados: conteoPorEvento[d.id] || 0 }));
  allEventsCache.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));

  const eventosVisibles = currentUserRole === "master" ? allEventsCache : allEventsCache.filter((ev) => !ev.archivado);
  const puedeGestionar = esAdminOLider();
  const hoyStr = new Date().toISOString().slice(0, 10);

  const proximas = eventosVisibles
    .filter((ev) => !ev.fechaOrden || ev.fechaOrden >= hoyStr)
    .sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));

  const concluidas = eventosVisibles
    .filter((ev) => ev.fechaOrden && ev.fechaOrden < hoyStr)
    .sort((a, b) => (b.fechaOrden || "").localeCompare(a.fechaOrden || ""));

  const renderEvAdminCard = (ev, esPasada) => {
    const cupoInfo = obtenerEstadoCupo(ev.cupo, ev._ocupados);
    return `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${escHtml(ev.fecha || "")} · ${escHtml(ev.hora || "")} · ${escHtml(ev.lugar || "")} · Inscritos: ${ev._ocupados}${ev.cupo > 0 ? ` / ${ev.cupo}` : ""}</div>
          <h3>${escHtml(ev.titulo)}
            ${!esPasada && cupoInfo.limitado ? `<span class="cupo-tag ${cupoInfo.clase}">${cupoInfo.etiqueta}</span>` : ""}
            ${ev.archivado ? `<span class="pill-tag warn">ARCHIVADO</span>` : ""}
            ${ev.destacar ? `<span class="pill-tag">DESTACADO</span>` : ""}
            ${esPasada ? `<span class="pill-tag warn">CONCLUIDA</span>` : ""}
            ${ev.encuestaActiva ? `<span class="pill-tag qr">ENCUESTA ACTIVA</span>` : ""}
          </h3>
          <p style="font-size:0.86rem; color:var(--text-muted);">${escHtml(ev.descripcionRapida || "")}</p>
        </div>
        <div class="post-item-actions">
          <a href="evento.html?id=${encodeURIComponent(ev.id)}" target="_blank" rel="noopener" class="btn outline small">Ver página</a>
          ${!esPasada && !esSoloLectura() ? `<button type="button" class="btn small" ${cupoInfo.lleno ? "disabled" : ""} onclick="abrirRegistroManualEvento('${ev.id}', '${escHtml(ev.titulo)}')">+ Registrar participante</button>` : ""}
          ${puedeGestionar ? `<button type="button" class="btn outline small" onclick="editarEventoAdmin('${ev.id}')">Editar</button>` : ""}
          ${currentUserRole === "master" ? (ev.archivado ? `<button type="button" class="btn outline small" onclick="restaurarEventoAdmin('${ev.id}')">Restaurar</button>` : `<button type="button" class="btn outline small" onclick="archivarEventoAdmin('${ev.id}')">Archivar</button>`) : ""}
          ${currentUserRole === "master" ? `<button type="button" class="btn danger small" onclick="borrarEventoPermanentemente('${ev.id}')">Borrar</button>` : currentUserRole === "lider" ? `<button type="button" class="btn danger small" onclick="eliminarEventoAdmin('${ev.id}')">Eliminar</button>` : ""}
        </div>
      </div>`;
  };

  if (!eventosVisibles.length) {
    contAct.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">No hay actividades registradas.</p>`;
  } else {
    let htmlAct = "";
    if (proximas.length) {
      htmlAct += `<h4 style="color:var(--musa-deep-purple); margin:0.4rem 0 0.75rem; font-size:0.95rem; text-transform:uppercase;">Próximas actividades (${proximas.length})</h4>` +
        proximas.map((ev) => renderEvAdminCard(ev, false)).join("");
    }
    if (concluidas.length) {
      htmlAct += `<h4 style="color:var(--text-muted); margin:1.35rem 0 0.75rem; padding-top:1rem; border-top:1.5px dashed var(--musa-lilac); font-size:0.95rem; text-transform:uppercase;">Actividades concluidas (${concluidas.length})</h4>` +
        concluidas.map((ev) => renderEvAdminCard(ev, true)).join("");
    }
    contAct.innerHTML = htmlAct;
  }

  if (contPase) {
    let htmlPase = proximas.length ? proximas.map((ev) => `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${escHtml(ev.fecha || "")} · ${escHtml(ev.lugar || "")} · Registrados: ${ev._ocupados}</div>
          <h3>${escHtml(ev.titulo)} ${ev.requiereQR ? `<span class="pill-tag qr">QR</span>` : ""}</h3>
        </div>
        <div class="post-item-actions">
          ${puedeGestionar
            ? `<button type="button" class="btn small" onclick="abrirInscritosEvento('${ev.id}', '${escHtml(ev.titulo)}')">Ver lista / Pasar lista / Excel</button>`
            : (!esSoloLectura()
                ? `<button type="button" class="btn small" onclick="abrirPaseListaMiembro('${ev.id}', '${escHtml(ev.titulo)}', ${Boolean(ev.requiereQR)})">${ev.requiereQR ? "Pasar asistencia (QR)" : "Pasar lista manual"}</button>`
                : `<span style="font-size:0.78rem; color:var(--text-muted); font-weight:700;">Solo lectura</span>`)}
        </div>
      </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay actividades próximas disponibles para pase de lista.</p>`;

    if (puedeGestionar && concluidas.length) {
      htmlPase += `
        <details style="margin-top:1.25rem; border:1.5px dashed var(--musa-lilac); border-radius:16px; padding:0.8rem 1rem; background:var(--musa-cream);">
          <summary style="cursor:pointer; font-weight:800; font-size:0.88rem; color:var(--musa-deep-purple); user-select:none;">
            Historial de actividades concluidas (${concluidas.length}) · Ver lista / Excel
          </summary>
          <div style="margin-top:0.85rem;">
            ${concluidas.map((ev) => `
              <div class="post-item" style="background:#ffffff;">
                <div class="post-item-info">
                  <div class="post-meta">${escHtml(ev.fecha || "")} · ${escHtml(ev.lugar || "")} · Registrados: ${ev._ocupados}</div>
                  <h3>${escHtml(ev.titulo)} <span class="pill-tag warn">CONCLUIDA</span></h3>
                </div>
                <div class="post-item-actions">
                  <button type="button" class="btn outline small" onclick="abrirInscritosEvento('${ev.id}', '${escHtml(ev.titulo)}')">Ver lista / Excel</button>
                </div>
              </div>`).join("")}
          </div>
        </details>`;
    }

    contPase.innerHTML = htmlPase;
  }
}

function renderPaseListaInternas() {
  const cont = document.getElementById("pase-lista-internas-list");
  if (!cont) return;
  const internas = allAvisosLocalesCache.filter((a) => a.tipo === "evento_interno" && (!a.archivado || currentUserRole === "master"));
  const puedeGestionar = esAdminOLider();

  cont.innerHTML = internas.length ? internas.map((av) => {
    const parts = Array.isArray(av.participantes) ? av.participantes : [];
    const asist = parts.filter((p) => p.asistio).length;
    return `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${escHtml(av.fechaEvento || "")} · ${escHtml(av.lugarEvento || "")} · Confirmados: ${parts.length} · Asistieron: ${asist}</div>
          <h3>${escHtml(av.titulo)}</h3>
        </div>
        <div class="post-item-actions">
          ${puedeGestionar ? `<button type="button" class="btn outline small" onclick="verParticipantesInternos('${av.id}', '${escHtml(av.titulo)}')">Ver lista / Excel</button>` : ""}
          ${!esSoloLectura() ? `<button type="button" class="btn small" onclick="abrirEscanerInterno('${av.id}', '${escHtml(av.titulo)}')">Escanear Credencial (QR)</button>` : ""}
        </div>
      </div>`;
  }).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay actividades internas registradas.</p>`;
}

// ================= REGISTRO MANUAL DE PARTICIPANTE A EVENTO (CON DETECCIÓN DE DUPLICADOS) =================
const mrNombre = document.getElementById("manual-reg-nombre");
const mrCorreo = document.getElementById("manual-reg-correo");
const mrMat = document.getElementById("manual-reg-matricula");
const mrDupAlert = document.getElementById("manual-reg-dup-alert");
const mrSubmitBtn = document.getElementById("manual-reg-submit-btn");

function verificarDuplicadoManualEvento() {
  const nVal = normalizarTexto(mrNombre.value);
  const cVal = normalizarTexto(mrCorreo.value);
  const mVal = normalizarTexto(mrMat.value);
  const dup =
    (nVal.length >= 4 && manualRegEventCache.some((r) => r.nombreNorm === nVal)) ||
    (cVal.length >= 5 && manualRegEventCache.some((r) => r.correo === cVal)) ||
    (mVal.length >= 4 && manualRegEventCache.some((r) => r.matricula === mVal));
  mrDupAlert.classList.toggle("show", dup);
  mrSubmitBtn.disabled = dup;
  return dup;
}
mrNombre?.addEventListener("input", verificarDuplicadoManualEvento);
mrCorreo?.addEventListener("input", verificarDuplicadoManualEvento);
mrMat?.addEventListener("input", verificarDuplicadoManualEvento);

window.abrirRegistroManualEvento = async (eventId, titulo) => {
  document.getElementById("manual-reg-form").reset();
  document.getElementById("manual-reg-event-id").value = eventId;
  document.getElementById("manual-reg-title").textContent = `REGISTRO MANUAL · ${titulo}`;
  document.getElementById("manual-reg-status").textContent = "";
  mrDupAlert.classList.remove("show");
  mrSubmitBtn.disabled = false;

  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", eventId)));
  manualRegEventCache = [];
  snap.forEach((d) => {
    const r = d.data();
    manualRegEventCache.push({
      nombreNorm: normalizarTexto(r.nombre),
      correo: normalizarTexto(r.correo),
      matricula: normalizarTexto(r.matricula)
    });
  });
  abrirModal("manual-reg-modal");
};

document.getElementById("close-manual-reg-modal")?.addEventListener("click", () => cerrarModal("manual-reg-modal"));
document.getElementById("manual-reg-modal")?.addEventListener("click", (e) => { if (e.target.id === "manual-reg-modal") cerrarModal("manual-reg-modal"); });

document.getElementById("manual-reg-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (verificarDuplicadoManualEvento()) return;
  const st = document.getElementById("manual-reg-status");
  const eventId = document.getElementById("manual-reg-event-id").value;
  const ev = allEventsCache.find((x) => x.id === eventId);
  mrSubmitBtn.disabled = true;
  st.textContent = "Registrando..."; st.className = "status-msg";

  try {
    await addDoc(collection(db, "registros_eventos"), {
      eventoId: eventId,
      eventoTitulo: ev?.titulo || "",
      nombre: mrNombre.value.trim(),
      correo: mrCorreo.value.trim().toLowerCase(),
      matricula: mrMat.value.trim(),
      semestre: document.getElementById("manual-reg-semestre").value.trim(),
      programa: document.getElementById("manual-reg-programa").value.trim(),
      asistio: false,
      registradoManualmentePor: auth.currentUser?.email || "",
      registradoEn: Date.now()
    });
    cerrarModal("manual-reg-modal");
    cargarEventosAdmin();
  } catch (err) {
    st.textContent = "Error al guardar registro."; st.className = "status-msg error";
  } finally {
    mrSubmitBtn.disabled = false;
  }
});

// ================= INSCRITOS, EXCEL Y ESCÁNER QR =================
document.getElementById("close-reg-modal")?.addEventListener("click", () => cerrarModal("registrations-modal"));
document.getElementById("registrations-modal")?.addEventListener("click", (e) => { if (e.target.id === "registrations-modal") cerrarModal("registrations-modal"); });

window.abrirPaseListaMiembro = async (eventId, titulo, requiereQR = false) => {
  currentRegistradosEventId = eventId;
  currentRegistradosEventTitle = titulo;
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", eventId)));
  currentRegistradosList = [];
  snap.forEach((d) => currentRegistradosList.push({ id: d.id, ...d.data() }));
  if (requiereQR) {
    window.abrirEscanerQR();
  } else {
    document.getElementById("reg-modal-title").textContent = titulo;
    abrirModal("registrations-modal");
    renderInscritosModalBody();
  }
};

window.abrirInscritosEvento = async (eventId, titulo) => {
  if (!esAdminOLider()) return;
  currentRegistradosEventId = eventId; currentRegistradosEventTitle = titulo;
  document.getElementById("reg-modal-title").textContent = titulo;
  document.getElementById("reg-modal-body").innerHTML = "Cargando inscritos...";
  abrirModal("registrations-modal");
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", eventId)));
  currentRegistradosList = []; snap.forEach((d) => currentRegistradosList.push({ id: d.id, ...d.data() }));
  renderInscritosModalBody();
};

function renderInscritosModalBody() {
  const ev = allEventsCache.find((x) => x.id === currentRegistradosEventId);
  const infoCupo = obtenerEstadoCupo(ev?.cupo, currentRegistradosList.length);
  const soloQR = Boolean(ev?.requiereQR);
  const puedeGestionar = esAdminOLider();

  document.getElementById("reg-modal-body").innerHTML = `
    <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; margin-bottom:1rem;">
      <button type="button" class="btn small" onclick="abrirEscanerQR()">${soloQR ? "Escanear QR (Asistencia / Staff)" : "Escanear QR (Registrar Staff)"}</button>
      ${puedeGestionar ? `<button type="button" class="btn outline small" onclick="descargarCsvInscritos()">Exportar Excel (.csv)</button>` : ""}
      ${infoCupo.limitado ? `<span class="cupo-tag ${infoCupo.clase}">${infoCupo.etiqueta}</span>` : ""}
    </div>
    ${soloQR ? `<p style="font-size:0.82rem; color:var(--musa-deep-purple); font-weight:700; margin-bottom:0.75rem;">Este evento requiere QR: la asistencia se registra únicamente escaneando el código.</p>` : ""}
    ${!currentRegistradosList.length ? `<p style="color:var(--text-muted);">Sin inscritos registrados.</p>` : `
      <div class="table-wrap"><table class="musa-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Carrera / Sem.</th><th>Correo</th><th>Asistencia</th>${puedeGestionar ? "<th>Acción</th>" : ""}</tr></thead>
        <tbody>${currentRegistradosList.map((r) => `<tr>
          <td><strong>${escHtml(r.nombre)}</strong> ${r.esStaff ? `<span class="pill-tag" style="background:#ca8a04;">STAFF</span>` : ""}</td>
          <td>${escHtml(r.matricula || "-")}</td>
          <td>${escHtml(r.programa || "-")} (${escHtml(r.semestre || "-")}°)</td>
          <td>${escHtml(r.correo || "-")}</td>
          <td>${soloQR
            ? (r.asistio ? `<strong style="color:var(--success);">✓ Asistió</strong>` : `<span style="color:var(--text-muted);">Pendiente</span>`)
            : `<input type="checkbox" class="att-checkbox" ${r.asistio ? "checked" : ""} onchange="marcarAsistenciaManual('${r.id}', this.checked)" />`}</td>
          ${puedeGestionar ? `<td><button type="button" class="btn danger small" onclick="darBajaInscritoEvento('${r.id}')">Dar de baja</button></td>` : ""}
        </tr>`).join("")}</tbody>
      </table></div>`}`;
}

window.marcarAsistenciaManual = async (regId, estado) => {
  await updateDoc(doc(db, "registros_eventos", regId), { asistio: estado });
  const item = currentRegistradosList.find((r) => r.id === regId); if (item) item.asistio = estado;
};

window.darBajaInscritoEvento = async (regId) => {
  if (!esAdminOLider() || !confirm("¿Dar de baja a esta persona del evento?")) return;
  await deleteDoc(doc(db, "registros_eventos", regId));
  currentRegistradosList = currentRegistradosList.filter((r) => r.id !== regId);
  renderInscritosModalBody();
  cargarEventosAdmin();
};

window.descargarCsvInscritos = () => {
  if (!esAdminOLider() || !currentRegistradosList.length) return;
  const rows = [["Nombre", "Correo", "Matricula", "Programa", "Semestre", "Asistio"], ...currentRegistradosList.map((r) => [r.nombre, r.correo, r.matricula, r.programa, r.semestre, r.asistio ? "SI" : "NO"])];
  const csv = rows.map((row) => row.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" }));
  a.download = `inscritos-${currentRegistradosEventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`; a.click();
};

function iniciarCamaraQR() {
  document.getElementById("scan-result-card").style.display = "none";
  qrScanner = new Html5Qrcode("qr-reader");
  qrScanner.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (decodedText) => {
    const resCard = document.getElementById("scan-result-card");
    if (qrScannerMode === "interno") {
      const clean = decodedText.trim(), emailEsc = clean.startsWith("MUSA_CRED:") ? clean.replace("MUSA_CRED:", "").toLowerCase() : clean.toLowerCase();
      const ref = doc(db, "avisos", activeInternoAvisoId), snap = await getDoc(ref); if (!snap.exists()) return;
      const parts = Array.isArray(snap.data().participantes) ? [...snap.data().participantes] : [];
      const idx = parts.findIndex((p) => (p.correo || "").toLowerCase() === emailEsc);
      if (idx === -1) {
        resCard.className = "scan-result-card is-error"; resCard.style.display = "block";
        document.getElementById("scan-result-title").textContent = "No confirmó participación";
        document.getElementById("scan-result-info").innerHTML = `<div>${escHtml(emailEsc)} no está en la lista de confirmados.</div>`;
        document.getElementById("scan-undo-btn").style.display = "none"; return;
      }
      parts[idx] = { ...parts[idx], asistio: true, horaAsistencia: new Date().toLocaleTimeString("es-MX") };
      await updateDoc(ref, { participantes: parts });
      resCard.className = "scan-result-card"; resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "✓ Asistencia registrada (Credencial)";
      document.getElementById("scan-result-info").innerHTML = `<div><strong>Nombre:</strong> ${escHtml(parts[idx].nombre)}</div><div><strong>Matrícula:</strong> ${escHtml(parts[idx].matricula || "-")}</div>`;
      document.getElementById("scan-undo-btn").style.display = "none"; return;
    }

    const cleanText = decodedText.trim();
    if (cleanText.startsWith("MUSA_CRED:")) {
      const staffEmail = cleanText.replace("MUSA_CRED:", "").toLowerCase();
      const userObj = allUsersCache.find((u) => (u.correo || "").toLowerCase() === staffEmail);
      const staffNombre = userObj?.nombre || userObj?.apodo || staffEmail;
      const staffMat = userObj?.matricula || "-";
      const staffProg = userObj?.programa || userObj?.carrera || "-";
      const staffSem = userObj?.semestre || "-";

      const existing = currentRegistradosList.find((r) => (r.correo || "").toLowerCase() === staffEmail);
      if (existing) {
        await updateDoc(doc(db, "registros_eventos", existing.id), { asistio: true, esStaff: true });
        existing.asistio = true;
        existing.esStaff = true;
        lastScannedInfo = existing.id;
      } else {
        const newStaffDoc = {
          eventoId: currentRegistradosEventId,
          eventoTitulo: currentRegistradosEventTitle,
          nombre: staffNombre,
          correo: staffEmail,
          matricula: staffMat,
          programa: staffProg,
          semestre: staffSem,
          asistio: true,
          esStaff: true,
          registradoEn: Date.now()
        };
        const refNew = await addDoc(collection(db, "registros_eventos"), newStaffDoc);
        currentRegistradosList.push({ id: refNew.id, ...newStaffDoc });
        lastScannedInfo = refNew.id;
      }

      resCard.className = "scan-result-card";
      resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "✓ Asistencia registrada como STAFF";
      document.getElementById("scan-result-info").innerHTML = `<div><strong>Nombre:</strong> ${escHtml(staffNombre)}</div><div><strong>Matrícula:</strong> ${escHtml(staffMat)}</div>`;
      document.getElementById("scan-undo-btn").style.display = "inline-flex";
      renderInscritosModalBody();
      return;
    }

    const parts = decodedText.split("|");
    if (parts[0] === "MUSA" && parts[1] === currentRegistradosEventId && parts[2]) {
      await updateDoc(doc(db, "registros_eventos", parts[2]), { asistio: true });
      const reg = currentRegistradosList.find((r) => r.id === parts[2]); if (reg) reg.asistio = true;
      lastScannedInfo = parts[2];
      resCard.className = "scan-result-card"; resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "✓ Asistencia registrada";
      document.getElementById("scan-result-info").innerHTML = `<div><strong>Nombre:</strong> ${escHtml(reg?.nombre || parts[2])}</div><div><strong>Matrícula:</strong> ${escHtml(reg?.matricula || "-")}</div>`;
      document.getElementById("scan-undo-btn").style.display = "inline-flex";
      if (esAdminOLider()) renderInscritosModalBody();
    } else {
      resCard.className = "scan-result-card is-error"; resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "QR no válido";
      document.getElementById("scan-result-info").innerHTML = `<div>El código no corresponde a este evento.</div>`;
    }
  }).catch(() => {});
}

window.abrirEscanerQR = () => { qrScannerMode = "evento"; document.getElementById("scanner-modal-title").textContent = "ESCANEAR QR DE ASISTENCIA"; abrirModal("scanner-modal"); iniciarCamaraQR(); };
window.abrirEscanerInterno = (avisoId, titulo) => { qrScannerMode = "interno"; activeInternoAvisoId = avisoId; document.getElementById("scanner-modal-title").textContent = `ASISTENCIA INTERNA · ${titulo}`; abrirModal("scanner-modal"); iniciarCamaraQR(); };
document.getElementById("scan-undo-btn")?.addEventListener("click", async () => { if (!lastScannedInfo) return; await updateDoc(doc(db, "registros_eventos", lastScannedInfo), { asistio: false }); const reg = currentRegistradosList.find((r) => r.id === lastScannedInfo); if (reg) reg.asistio = false; document.getElementById("scan-result-card").style.display = "none"; if (esAdminOLider()) renderInscritosModalBody(); });
document.getElementById("scan-next-btn")?.addEventListener("click", () => { document.getElementById("scan-result-card").style.display = "none"; });
document.getElementById("close-scanner-modal")?.addEventListener("click", async () => { if (qrScanner) { try { await qrScanner.stop(); } catch (e) {} qrScanner = null; } cerrarModal("scanner-modal"); });

// Edición / borrado de eventos y anuncios carrusel
window.editarEventoAdmin = (id) => {
  if (!esAdminOLider()) return;
  const ev = allEventsCache.find((x) => x.id === id); if (!ev) return;
  document.getElementById("ev-id").value = ev.id;
  document.getElementById("ev-destacar").checked = Boolean(ev.destacar);
  document.getElementById("ev-requiere-qr").checked = Boolean(ev.requiereQR);
  const daCred = Boolean(ev.otorgaCreditos);
  if (document.getElementById("ev-otorga-creditos")) document.getElementById("ev-otorga-creditos").checked = daCred;
  if (document.getElementById("ev-tipo-creditos")) document.getElementById("ev-tipo-creditos").value = ev.tipoCreditos || "";
  if (document.getElementById("ev-creditos-wrap")) document.getElementById("ev-creditos-wrap").style.display = daCred ? "block" : "none";
  document.getElementById("ev-titulo").value = ev.titulo || "";
  document.getElementById("ev-fecha-orden").value = ev.fechaOrden || "";
  document.getElementById("ev-fecha").value = ev.fecha || "";
  document.getElementById("ev-hora").value = ev.hora || "";
  document.getElementById("ev-lugar").value = ev.lugar || "";
  document.getElementById("ev-color-fondo").value = ev.colorFondo || "#fcfbf5";
  document.getElementById("ev-color-acento").value = ev.colorAcento || "#4a145c";
  document.getElementById("ev-registro").value = ev.habilitarRegistro === false ? "false" : "true";
  if (document.getElementById("ev-cupo")) document.getElementById("ev-cupo").value = ev.cupo ?? 0;
  evFlyerBase64 = (ev.flyer || "").startsWith("data:") ? ev.flyer : "";
  document.getElementById("ev-flyer-url").value = evFlyerBase64 ? "" : (ev.flyer || "");
  renderEvFlyerPreview();
  document.getElementById("ev-desc-rapida").value = ev.descripcionRapida || "";
  document.getElementById("ev-info-completa").value = ev.infoCompleta || "";
  document.getElementById("ev-paneles-list").innerHTML = ""; (ev.panelesInfo || []).forEach((p) => agregarPanelEv(p.titulo, p.contenido));
  document.getElementById("ev-programa-list").innerHTML = ""; (ev.programaEvento || []).forEach((r) => agregarProgEv(r.tipo || "actividad", r));
  if (Array.isArray(ev.formularioExtra) && ev.formularioExtra.length) evFormBuilder.setQuestions(ev.formularioExtra);
  else if (Array.isArray(ev.preguntasExtra) && ev.preguntasExtra.length) evFormBuilder.setQuestions(ev.preguntasExtra.map((txt, i) => ({ id: `q_legacy_${i}`, tipo: "texto", pregunta: txt, obligatoria: false })));
  else evFormBuilder.setQuestions([]);
  document.getElementById("ev-form-heading").textContent = "EDITAR ACTIVIDAD / EVENTO";
  document.getElementById("ev-submit-btn").textContent = "Guardar cambios";
  abrirModal("evento-modal");
};
window.archivarEventoAdmin = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar este evento?")) return; await ejecutarModeracion("No se pudo archivar.", async () => { await updateDoc(doc(db, "eventos", id), { archivado: true }); await cargarEventosAdmin(); }); };
window.restaurarEventoAdmin = async (id) => { if (currentUserRole !== "master") return; await ejecutarModeracion("No se pudo restaurar.", async () => { await updateDoc(doc(db, "eventos", id), { archivado: false }); await cargarEventosAdmin(); }); };
async function eliminarRegistrosDeEvento(eventId) {
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", eventId)));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((r) => batch.delete(r.ref));
    await batch.commit();
  }
}
window.eliminarEventoAdmin = async (id) => { if (!esAdminOLider() || !confirm("¿Eliminar permanentemente este evento y sus inscripciones?")) return; await ejecutarModeracion("Error al eliminar.", async () => { await eliminarRegistrosDeEvento(id); await deleteDoc(doc(db, "eventos", id)); await cargarEventosAdmin(); }); };
window.borrarEventoPermanentemente = async (id) => { if (currentUserRole !== "master" || !confirm("¿Borrar PERMANENTEMENTE el evento y sus registros?")) return; await ejecutarModeracion("Error al eliminar.", async () => { await eliminarRegistrosDeEvento(id); await deleteDoc(doc(db, "eventos", id)); await cargarEventosAdmin(); }); };

document.getElementById("open-anuncio-modal-btn")?.addEventListener("click", () => {
  document.getElementById("anuncio-form").reset(); document.getElementById("anuncio-id").value = "";
  document.getElementById("anuncio-form-heading").textContent = "ANUNCIO DEL CARRUSEL";
  document.getElementById("anuncio-submit-btn").textContent = "Publicar anuncio";
  anuncioImgBase64 = ""; renderAnuncioImgPreview(); document.getElementById("anuncio-btn-fields").style.display = "none";
  abrirModal("anuncio-modal");
});
document.getElementById("close-anuncio-modal")?.addEventListener("click", () => cerrarModal("anuncio-modal"));
document.getElementById("anuncio-cancel-btn")?.addEventListener("click", () => cerrarModal("anuncio-modal"));
document.getElementById("anuncio-modal")?.addEventListener("click", (e) => { if (e.target.id === "anuncio-modal") cerrarModal("anuncio-modal"); });
document.getElementById("anuncio-mostrar-btn")?.addEventListener("change", (e) => { document.getElementById("anuncio-btn-fields").style.display = e.target.checked ? "grid" : "none"; });
function renderAnuncioImgPreview() { const src = anuncioImgBase64 || document.getElementById("anuncio-img-url").value.trim(); document.getElementById("anuncio-img-preview").innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin imagen"; }
document.getElementById("anuncio-img-file")?.addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 800, 0.8, (d) => { anuncioImgBase64 = d; renderAnuncioImgPreview(); }));
document.getElementById("anuncio-img-url")?.addEventListener("input", renderAnuncioImgPreview);
document.getElementById("anuncio-img-clear")?.addEventListener("click", () => { anuncioImgBase64 = ""; document.getElementById("anuncio-img-url").value = ""; renderAnuncioImgPreview(); });

document.getElementById("anuncio-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider()) return;
  const payload = {
    titulo: document.getElementById("anuncio-titulo").value.trim(), descripcionRapida: document.getElementById("anuncio-desc").value.trim(),
    imagen: anuncioImgBase64 || document.getElementById("anuncio-img-url").value.trim(),
    mostrarBoton: document.getElementById("anuncio-mostrar-btn").checked,
    botonTexto: document.getElementById("anuncio-btn-texto").value.trim(), botonLink: document.getElementById("anuncio-btn-link").value.trim()
  };
  const editId = document.getElementById("anuncio-id").value;
  if (editId) await updateDoc(doc(db, "anuncios_carrusel", editId), payload);
  else await addDoc(collection(db, "anuncios_carrusel"), { ...payload, creadoEn: Date.now() });
  cerrarModal("anuncio-modal"); cargarAnunciosAdmin();
});

async function cargarAnunciosAdmin() {
  const cont = document.getElementById("anuncios-admin-list"), snap = await getDocs(collection(db, "anuncios_carrusel"));
  allAdsCache = []; snap.forEach((d) => allAdsCache.push({ id: d.id, ...d.data() }));
  const esMaster = currentUserRole === "master", anunciosVisibles = esMaster ? allAdsCache : allAdsCache.filter((a) => !a.archivado);
  cont.innerHTML = anunciosVisibles.length ? `<h4 style="color:var(--musa-deep-purple); margin-bottom:0.65rem;">Anuncios en el carrusel</h4>` + anunciosVisibles.map((a) => `
    <div class="post-item"><div class="post-item-info"><h3>${escHtml(a.titulo)} ${a.archivado ? `<span class="pill-tag warn">ARCHIVADO</span>` : ""}</h3><p style="font-size:0.86rem; color:var(--text-muted);">${escHtml(a.descripcionRapida || "")}</p></div>
    <div class="post-item-actions"><button type="button" class="btn outline small" onclick="editarAnuncio('${a.id}')">Editar</button>
    ${esMaster ? (a.archivado ? `<button type="button" class="btn outline small" onclick="restaurarAnuncio('${a.id}')">Restaurar</button>` : `<button type="button" class="btn outline small" onclick="archivarAnuncio('${a.id}')">Archivar</button>`) : ""}
    <button type="button" class="btn danger small" onclick="borrarAnuncio('${a.id}')">${esMaster ? "Borrar" : "Eliminar"}</button></div></div>`).join("") : "";
}
window.editarAnuncio = (id) => {
  const a = allAdsCache.find((x) => x.id === id); if (!a || !esAdminOLider()) return;
  document.getElementById("anuncio-id").value = id;
  document.getElementById("anuncio-titulo").value = a.titulo || "";
  document.getElementById("anuncio-desc").value = a.descripcionRapida || "";
  anuncioImgBase64 = (a.imagen || "").startsWith("data:") ? a.imagen : "";
  document.getElementById("anuncio-img-url").value = anuncioImgBase64 ? "" : (a.imagen || "");
  document.getElementById("anuncio-mostrar-btn").checked = Boolean(a.mostrarBoton);
  document.getElementById("anuncio-btn-texto").value = a.botonTexto || "Conoce Más";
  document.getElementById("anuncio-btn-link").value = a.botonLink || "";
  document.getElementById("anuncio-btn-fields").style.display = a.mostrarBoton ? "grid" : "none";
  document.getElementById("anuncio-form-heading").textContent = "EDITAR ANUNCIO";
  document.getElementById("anuncio-submit-btn").textContent = "Guardar cambios";
  renderAnuncioImgPreview(); abrirModal("anuncio-modal");
};
window.archivarAnuncio = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar este anuncio?")) return; await updateDoc(doc(db, "anuncios_carrusel", id), { archivado: true }); cargarAnunciosAdmin(); };
window.restaurarAnuncio = async (id) => { if (currentUserRole !== "master") return; await updateDoc(doc(db, "anuncios_carrusel", id), { archivado: false }); cargarAnunciosAdmin(); };
window.borrarAnuncio = async (id) => { if (!esAdminOLider() || !confirm("¿Eliminar este anuncio?")) return; await deleteDoc(doc(db, "anuncios_carrusel", id)); cargarAnunciosAdmin(); };

// ================= MÉTRICAS Y ENCUESTAS DE SATISFACCIÓN =================
const LABELS_PREGUNTAS_CORTAS = {
  "Intervención creativa": ["Alivio estrés", "Expresión libre", "Espacio seguro", "Organización", "Recomendación"],
  "Brigada de arteterapia": ["Impacto social", "Conexión arte", "Logística", "Formación", "Recomendación"],
  "Promoción a la salud": ["Autocuidado", "Claridad", "Enfoque creativo", "Aplicación", "Recomendación"],
  "GLOBAL": ["Pregunta 1", "Pregunta 2", "Pregunta 3", "Pregunta 4", "Recomendación"]
};

function iniciarListenerMetricas() {
  onSnapshot(collection(db, "encuestas_respuestas"), (snap) => {
    allSurveyResponsesCache = [];
    snap.forEach((d) => allSurveyResponsesCache.push({ id: d.id, ...d.data() }));
    allSurveyResponsesCache.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
    renderMetricasVista();
  });
}

document.getElementById("metrics-filter-select")?.addEventListener("change", renderMetricasVista);

document.getElementById("open-enable-survey-btn")?.addEventListener("click", () => {
  if (!esAdminOLider()) return;
  const sel = document.getElementById("survey-activity-select");
  const opciones = [];

  allEventsCache.filter((ev) => !ev.archivado).forEach((ev) => {
    opciones.push(`<option value="abierta::${escHtml(ev.id)}">[Abierta] ${escHtml(ev.titulo)}</option>`);
  });
  allAvisosLocalesCache.filter((av) => av.tipo === "evento_interno" && !av.archivado).forEach((av) => {
    opciones.push(`<option value="interna::${escHtml(av.id)}">[Interna] ${escHtml(av.titulo)}</option>`);
  });

  sel.innerHTML = opciones.length
    ? `<option value="" disabled selected>Selecciona una actividad...</option>${opciones.join("")}`
    : `<option value="" disabled selected>No hay actividades disponibles</option>`;
  document.getElementById("enable-survey-status").textContent = "";
  abrirModal("enable-survey-modal");
});

document.getElementById("close-enable-survey-modal")?.addEventListener("click", () => cerrarModal("enable-survey-modal"));
document.getElementById("enable-survey-modal")?.addEventListener("click", (e) => { if (e.target.id === "enable-survey-modal") cerrarModal("enable-survey-modal"); });

document.getElementById("enable-survey-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider()) return;
  const val = document.getElementById("survey-activity-select").value;
  const eje = document.getElementById("survey-eje-select").value;
  const st = document.getElementById("enable-survey-status");
  const btn = document.getElementById("enable-survey-submit-btn");
  if (!val) return;

  const [tipo, actId] = val.split("::");
  btn.disabled = true;
  st.textContent = "Habilitando encuesta...";
  st.className = "status-msg";

  try {
    if (tipo === "abierta") {
      await updateDoc(doc(db, "eventos", actId), {
        encuestaActiva: true,
        ejeEncuesta: eje
      });
      await cargarEventosAdmin();
    } else {
      const avRef = doc(db, "avisos", actId);
      const avSnap = await getDoc(avRef);
      if (avSnap.exists()) {
        const avData = avSnap.data();
        const correosPermitidos = (Array.isArray(avData.participantes) ? avData.participantes : [])
          .map((p) => (p.correo || "").toLowerCase())
          .filter(Boolean);

        await updateDoc(avRef, { encuestaActiva: true, ejeEncuesta: eje });

        await addDoc(collection(db, "avisos"), {
          titulo: `ENCUESTA DE SATISFACCIÓN · ${avData.titulo || "Actividad interna"}`,
          tipo: "importante",
          mensaje: `Tu opinión es muy importante para MUSA. Por favor responde esta breve encuesta anónima de 5 preguntas sobre "${avData.titulo || "esta actividad"}".`,
          autor: "Sistema de Métricas MUSA",
          autorCorreo: (auth.currentUser?.email || "").toLowerCase(),
          esAvisoEncuestaInterna: true,
          actividadOrigenId: actId,
          correosPermitidos,
          encuestaLink: `encuesta.html?tipo=interna&id=${encodeURIComponent(actId)}`,
          enterados: [],
          participantes: [],
          comentarios: [],
          respuestasFormulario: [],
          creadoEn: Date.now()
        });
      }
    }
    cerrarModal("enable-survey-modal");
    renderMetricasVista();
  } catch (err) {
    console.error(err);
    st.textContent = "Error al habilitar la encuesta.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

window.deshabilitarEncuesta = async (tipo, actId) => {
  if (!esAdminOLider() || !confirm("¿Deshabilitar esta encuesta? La página volverá a su estado normal.")) return;
  const col = tipo === "interna" ? "avisos" : "eventos";
  await updateDoc(doc(db, col, actId), { encuestaActiva: false });
  if (tipo === "abierta") await cargarEventosAdmin();
  renderMetricasVista();
};

window.eliminarRegistroEncuesta = async (docId) => {
  if (!esAdminOLider() || !confirm("¿Eliminar este registro de encuesta de las métricas?")) return;
  await deleteDoc(doc(db, "encuestas_respuestas", docId));
};

function renderMetricasVista() {
  const filterSel = document.getElementById("metrics-filter-select");
  if (!filterSel) return;

  const prevVal = filterSel.value || "ALL";
  const actividadesMap = new Map();
  allSurveyResponsesCache.forEach((r) => {
    if (r.actividadId) actividadesMap.set(r.actividadId, r.tituloActividad || "Actividad sin título");
  });

  filterSel.innerHTML = `<option value="ALL">Todas las actividades (Global)</option>` +
    [...actividadesMap.entries()].map(([id, tit]) => `<option value="${escHtml(id)}">${escHtml(tit)}</option>`).join("");
  if ([...actividadesMap.keys()].includes(prevVal)) filterSel.value = prevVal;
  else filterSel.value = "ALL";

  const selectedId = filterSel.value;
  const filtradas = selectedId === "ALL"
    ? allSurveyResponsesCache
    : allSurveyResponsesCache.filter((r) => r.actividadId === selectedId);

  const total = filtradas.length;
  const promGlobal = total
    ? (filtradas.reduce((acc, r) => acc + Number(r.promedio || 0), 0) / total).toFixed(2)
    : "0.0";
  const altas = filtradas.filter((r) => Number(r.promedio || 0) >= 4).length;
  const pctAltas = total ? Math.round((altas / total) * 100) : 0;

  document.getElementById("kpi-total-resp").textContent = total;
  document.getElementById("kpi-prom-global").textContent = promGlobal;
  document.getElementById("kpi-recom").textContent = `${pctAltas}%`;

  const sumas = [0, 0, 0, 0, 0];
  filtradas.forEach((r) => {
    const arr = Array.isArray(r.respuestas) ? r.respuestas : [];
    for (let i = 0; i < 5; i++) sumas[i] += Number(arr[i] || 0);
  });
  const promediosPreg = sumas.map((s) => (total ? Number((s / total).toFixed(2)) : 0));

  const ejeDetectado = selectedId !== "ALL" && filtradas[0]?.eje ? filtradas[0].eje : "GLOBAL";
  const labels = LABELS_PREGUNTAS_CORTAS[ejeDetectado] || LABELS_PREGUNTAS_CORTAS.GLOBAL;

  const canvas = document.getElementById("metrics-chart");
  if (canvas && typeof Chart !== "undefined") {
    if (metricsChartInstance) metricsChartInstance.destroy();
    metricsChartInstance = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "Promedio (1 a 5 estrellas)",
          data: promediosPreg,
          backgroundColor: ["#4a145c", "#732d88", "#a8c7ee", "#b5e3c2", "#c59cd9"],
          borderRadius: 10
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: { y: { beginAtZero: true, max: 5, ticks: { stepSize: 1 } } },
        plugins: { legend: { display: false } }
      }
    });
  }

  const actListEl = document.getElementById("metrics-active-surveys-list");
  if (actListEl) {
    const activas = [
      ...allEventsCache.filter((ev) => ev.encuestaActiva).map((ev) => ({ tipo: "abierta", id: ev.id, titulo: ev.titulo, eje: ev.ejeEncuesta || "Intervención creativa" })),
      ...allAvisosLocalesCache.filter((av) => av.tipo === "evento_interno" && av.encuestaActiva).map((av) => ({ tipo: "interna", id: av.id, titulo: av.titulo, eje: av.ejeEncuesta || "Intervención creativa" }))
    ];
    actListEl.innerHTML = activas.length ? activas.map((a) => `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${a.tipo === "abierta" ? "Actividad abierta" : "Actividad interna"} · Eje: ${escHtml(a.eje)}</div>
          <h3>${escHtml(a.titulo)} <span class="pill-tag qr">ACTIVA</span></h3>
        </div>
        <div class="post-item-actions">
          <a href="encuesta.html?tipo=${a.tipo}&id=${encodeURIComponent(a.id)}" target="_blank" rel="noopener" class="btn outline small">Abrir encuesta</a>
          ${esAdminOLider() ? `<button type="button" class="btn danger small" onclick="deshabilitarEncuesta('${a.tipo}', '${a.id}')">Deshabilitar</button>` : ""}
        </div>
      </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.86rem;">No hay encuestas habilitadas en este momento.</p>`;
  }

  const respListEl = document.getElementById("metrics-responses-list");
  if (respListEl) {
    const puedeBorrar = esAdminOLider();
    respListEl.innerHTML = filtradas.length ? `
      <div class="table-wrap"><table class="musa-table">
        <thead><tr><th>Actividad</th><th>Eje</th><th>Calificaciones (P1–P5)</th><th>Promedio</th><th>Fecha</th>${puedeBorrar ? "<th>Acción</th>" : ""}</tr></thead>
        <tbody>${filtradas.map((r) => `<tr>
          <td><strong>${escHtml(r.tituloActividad || "-")}</strong></td>
          <td>${escHtml(r.eje || "-")}</td>
          <td>${escHtml((r.respuestas || []).join(" · "))}</td>
          <td><strong>${escHtml(r.promedio || 0)} ★</strong></td>
          <td>${escHtml(formatearHoraFecha(r.creadoEn))}</td>
          ${puedeBorrar ? `<td><button type="button" class="btn danger small" onclick="eliminarRegistroEncuesta('${r.id}')">Eliminar</button></td>` : ""}
        </tr>`).join("")}</tbody>
      </table></div>` : `<p style="color:var(--text-muted); font-size:0.86rem;">Aún no hay respuestas registradas para esta selección.</p>`;
  }
}

// ================= PROPUESTAS =================
const PASOS_PROP = ["Recibida", "Revisión MUSA", "Jefatura Grupos", "Aprobada", "Publicada"];
function renderStepperProp(estado, motivoRechazo) {
  if (estado === "rechazada") return `<div class="prop-rejected-wrap"><div class="prop-rejected-circle">✕</div><div class="prop-rejected-title">Propuesta no aprobada</div><div class="prop-rejected-box"><div class="prop-rejected-motivo">${escHtml(motivoRechazo || "Sin motivo especificado.")}</div></div></div>`;
  const idx = { recibida: 0, revision_lideres: 1, jefatura: 2, aprobada: 3, publicada: 4 }[estado] ?? 0;
  return `<div class="prop-stepper">${PASOS_PROP.map((lbl, i) => `<div class="prop-step ${i <= idx ? "is-done" : ""}"><div class="prop-circle">${i <= idx ? "✓" : i + 1}</div><div class="prop-step-label">${lbl}</div></div>`).join("")}</div>`;
}

function cargarPropuestas() {
  const puedeGestionar = esAdminOLider();
  const puedeVerTodas = puedeGestionar || currentUserRole === "maestro";
  const myEmail = (auth.currentUser?.email || "").toLowerCase();

  onSnapshot(collection(db, "propuestas"), (snap) => {
    const lista = []; snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.actualizadoEn || b.creadoEn || 0) - (a.actualizadoEn || a.creadoEn || 0));
    window.__propuestasCache = lista;

    const propNotifs = [];
    lista.forEach((p) => {
      const esMia = (p.proponenteCorreo || "").toLowerCase() === myEmail;
      if (esMia && p.estado && p.estado !== "recibida") {
        propNotifs.push({ id: p.id, badge: "PROPUESTAS", titulo: `Actualización en tu propuesta "${p.nombreActividad || ""}"`, cta: "Ir a mis propuestas", ts: p.actualizadoEn || p.creadoEn || Date.now(), seenKey: `prop_${p.id}`, action: "propuestas" });
      } else if (puedeGestionar && !esMia && (p.estado || "recibida") === "recibida") {
        propNotifs.push({ id: p.id, badge: "PROPUESTAS", titulo: `Nueva propuesta recibida: "${p.nombreActividad || ""}"`, cta: "Revisar propuestas", ts: p.creadoEn || Date.now(), seenKey: `prop_${p.id}`, action: "propuestas" });
      }
    });
    notifState.propuestas = propNotifs; renderNotificaciones();

    if (puedeVerTodas) {
      document.getElementById("master-propuestas-list").innerHTML = lista.length ? lista.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header"><div><h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3><div class="post-meta">Por ${escHtml(p.proponenteNombre)} (${escHtml(p.proponenteCorreo)}) · ${escHtml(p.tipoActividad || "")} · Lugar: ${escHtml(p.lugarTentativo || "-")}</div></div>
          <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button></div>
          ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
          ${puedeGestionar ? `
            <div class="form-group" style="margin-top:0.75rem; margin-bottom:0.65rem;"><label for="obs-${p.id}">Observaciones</label><input type="text" id="obs-${p.id}" value="${escHtml(p.observacionesResponsables || "")}" placeholder="Escribe observaciones o acuerdos..." /></div>
            <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
              ${(!p.estado || p.estado === "recibida") ? `<button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'revision_lideres')">Confirmar de recibido</button>` : ""}
              ${p.estado === "revision_lideres" ? `<button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'jefatura')">Aprobar por MUSA</button>` : ""}
              ${p.estado === "jefatura" ? `<button type="button" class="btn success small" onclick="cambiarEstadoPropuesta('${p.id}', 'aprobada')">Aprobada por Jefatura</button>` : ""}
              ${(p.estado !== "aprobada" && p.estado !== "publicada" && p.estado !== "rechazada") ? `<button type="button" class="btn danger small" onclick="rechazarPropuesta('${p.id}')">No aprobar</button>` : ""}
              <button type="button" class="btn outline small" onclick="abrirBotCreditos('${p.id}')">✨ Formato Créditos (IA)</button>
              <button type="button" class="btn danger small" onclick="eliminarPropuesta('${p.id}')">Eliminar</button>
            </div>` : ""}
          ${p.estado === "publicada" ? `
            <div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0; background:#ecfdf3; border-color:var(--success); color:var(--success); font-weight:700;">
              🎉 Publicada — Pronto la podrás ver en Próximas Actividades.
            </div>` : ""}
          ${puedeGestionar && p.estado === "aprobada" ? `
            <div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0; background:#ffffff;">
              <strong>Publicación en cartelera</strong>
              ${p.flyerEstado === "subido"
                ? `<div style="margin-bottom:0.5rem;">✓ El proponente subió su flyer (IG 3:4).</div>${p.flyerPropuesta ? `<img src="${escHtml(p.flyerPropuesta)}" alt="Flyer" style="max-height:140px; border-radius:10px; border:1px solid var(--musa-lilac); margin-bottom:0.55rem; display:block;" />` : ""}`
                : p.flyerEstado === "ayuda_liderazgo"
                  ? `<div style="margin-bottom:0.5rem;">🎨 El proponente solicitó apoyo a liderazgo para diseñar el flyer (3:4).</div>`
                  : `<div style="color:var(--text-muted);">⏳ Esperando a que el proponente suba su flyer (IG 3:4) o solicite apoyo.</div>`}
              ${(p.flyerEstado === "subido" || p.flyerEstado === "ayuda_liderazgo")
                ? `<button type="button" class="btn success small" onclick="publicarDesdePropuesta('${p.id}')">🚀 Publicar actividad</button>`
                : ""}
            </div>` : ""}
        </div>`).join("") : `<p style="color:var(--text-muted);">No hay propuestas enviadas.</p>`;
    }

    if (!esSoloLectura()) {
      const mias = lista.filter((p) => (p.proponenteCorreo || "").toLowerCase() === myEmail);
      document.getElementById("my-propuestas-list").innerHTML = mias.length ? mias.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header"><div><h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3><div class="post-meta">${escHtml(p.fechasTentativas || "")} · ${escHtml(p.lugarTentativo || "")}</div></div>
          <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button></div>
          ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
          ${p.observacionesResponsables ? `<div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0;"><strong>Observaciones (no editable)</strong>${escHtml(p.observacionesResponsables)}</div>` : ""}
          ${p.estado === "aprobada" ? `
            <div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0; background:#ffffff;">
              <strong>¡Propuesta aprobada! Paso final: Flyer (Instagram 3:4)</strong>
              ${p.flyerEstado === "subido"
                ? `<div style="color:var(--success); font-weight:700; margin-bottom:0.4rem;">✓ Flyer enviado correctamente. Liderazgo ya puede publicar tu actividad.</div>
                   ${p.flyerPropuesta ? `<img src="${escHtml(p.flyerPropuesta)}" alt="Tu flyer" style="max-height:130px; border-radius:10px; border:1px solid var(--musa-lilac); margin-bottom:0.45rem; display:block;" />` : ""}
                   <label class="btn outline small" style="cursor:pointer;">Cambiar flyer (3:4)<input type="file" accept="image/*" style="display:none;" onchange="subirFlyerPropuesta(event, '${p.id}')" /></label>`
                : p.flyerEstado === "ayuda_liderazgo"
                  ? `<div style="color:var(--musa-deep-purple); font-weight:700;">✓ Solicitaste apoyo a liderazgo para el diseño del flyer. Pronto se pondrán en contacto contigo.</div>`
                  : `<p style="margin-bottom:0.6rem;">Para publicar tu evento, sube tu flyer en formato vertical para Instagram (proporción <strong>3:4</strong>) o solicita ayuda al equipo de liderazgo:</p>
                     <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
                       <label class="btn small" style="cursor:pointer; margin:0;">Subir mi flyer (3:4)<input type="file" accept="image/*" style="display:none;" onchange="subirFlyerPropuesta(event, '${p.id}')" /></label>
                       <button type="button" class="btn outline small" onclick="pedirFlyerLiderazgo('${p.id}')">Pedir ayuda a liderazgo</button>
                     </div>`}
            </div>` : ""}
          ${p.estado === "publicada" ? `
            <div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0; background:#ecfdf3; border-color:var(--success); color:var(--success); font-weight:700;">
              🎉 Publicada — Pronto la podrás ver en Próximas Actividades.
            </div>` : ""}
        </div>`).join("") : `<p style="color:var(--text-muted);">Aún no has enviado propuestas.</p>`;
    }
  });
}

window.verDetallePropuesta = (id) => {
  const p = (window.__propuestasCache || []).find((x) => x.id === id); if (!p) return;
  document.getElementById("prop-modal-title").textContent = p.nombreActividad || "Detalle de Propuesta";
  document.getElementById("prop-modal-body").innerHTML = `
    <div class="prop-detail-block"><strong>Datos del proponente</strong>${escHtml(p.proponenteNombre)} · ${escHtml(p.proponenteCorreo)} · Tel: ${escHtml(p.telefono || "-")}</div>
    <div class="prop-detail-block"><strong>Datos generales</strong>Tipo: ${escHtml(p.tipoActividad || "-")} · Pilar: ${escHtml(p.pilarMusa || "-")}<br>Fechas: ${escHtml(p.fechasTentativas || "-")} · Lugar: ${escHtml(p.lugarTentativo || "-")}<br>Créditos: ${escHtml((p.creditos || []).join(", ") || "No aplica")}</div>
    <div class="prop-detail-block"><strong>Objetivo general</strong>${escHtml(p.objetivoGeneral || "-")}</div>
    <div class="prop-detail-block"><strong>Justificación y población</strong>${escHtml(p.justificacion || "-")}<br><br>Población: ${escHtml(p.poblacionObjetivo || "-")} · Asistentes: ${escHtml(p.asistentesEsperados || "-")}</div>
    <div class="prop-detail-block"><strong>Descripción y cronograma</strong>${escHtml(p.descripcionDetallada || "-")}<hr style="margin:0.55rem 0;">${escHtml(p.cronograma || "-")}</div>
    <div class="prop-detail-block"><strong>Recursos y presupuesto</strong>Humanos: ${escHtml(p.recursosHumanos || "-")}<br>Materiales: ${escHtml(p.recursosMateriales || "-")}<br>Presupuesto: ${escHtml(p.presupuesto || "No aplica")}</div>
    <div class="prop-detail-block"><strong>Indicadores y anexos</strong>Indicadores: ${escHtml(p.indicadores || "-")}<br>Anexos: ${escHtml(p.anexos || "Ninguno")}</div>
    <div class="prop-detail-block"><strong>Observaciones</strong>${escHtml(p.observacionesResponsables || "Sin observaciones registradas.")}</div>`;
  abrirModal("prop-detail-modal");
};
document.getElementById("close-prop-modal")?.addEventListener("click", () => cerrarModal("prop-detail-modal"));
document.getElementById("close-bot-creditos-modal")?.addEventListener("click", () => cerrarModal("bot-creditos-modal"));
document.getElementById("bot-creditos-modal")?.addEventListener("click", (e) => { if (e.target.id === "bot-creditos-modal") cerrarModal("bot-creditos-modal"); });

window.abrirBotCreditos = (propId) => {
  const p = (window.__propuestasCache || []).find((x) => x.id === propId);
  if (!p) return;
  activePropForBotId = propId;
  document.getElementById("bot-creditos-prop-name").textContent = `Propuesta: ${p.nombreActividad || ""}`;
  const sel = document.getElementById("bot-creditos-tipo");
  if (Array.isArray(p.creditos) && p.creditos.length && sel) sel.value = p.creditos[0];
  document.getElementById("bot-creditos-resultado").value = "";
  document.getElementById("bot-creditos-status").textContent = "";
  abrirModal("bot-creditos-modal");
};

document.getElementById("bot-creditos-generar-btn")?.addEventListener("click", async () => {
  const p = (window.__propuestasCache || []).find((x) => x.id === activePropForBotId);
  if (!p) return;
  const btn = document.getElementById("bot-creditos-generar-btn");
  const st = document.getElementById("bot-creditos-status");
  const out = document.getElementById("bot-creditos-resultado");
  const tipoCredito = document.getElementById("bot-creditos-tipo").value;

  btn.disabled = true;
  st.textContent = "Redactando formato oficial con Gemini...";
  st.className = "status-msg";
  out.value = "";

  try {
    const res = await fetch(MUSA_BOT_API_URL, {
      method: "POST",
      body: JSON.stringify({ mode: "creditos", tipoCredito, propuesta: p })
    });
    const data = await res.json();
    if (data.ok) {
      out.value = data.reply;
      st.textContent = "¡Formato generado! Revísalo y cópialo a tu documento.";
      st.className = "status-msg success";
    } else {
      st.textContent = data.error || "No se pudo generar el formato.";
      st.className = "status-msg error";
    }
  } catch (err) {
    st.textContent = "Error de conexión con el asistente.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("bot-creditos-copiar-btn")?.addEventListener("click", async () => {
  const txt = document.getElementById("bot-creditos-resultado").value;
  if (!txt) return;
  await navigator.clipboard.writeText(txt).catch(() => {});
  const st = document.getElementById("bot-creditos-status");
  st.textContent = "✓ Texto copiado al portapapeles.";
  st.className = "status-msg success";
});

window.cambiarEstadoPropuesta = async (id, estado) => {
  if (!esAdminOLider()) return;
  await updateDoc(doc(db, "propuestas", id), { estado, observacionesResponsables: document.getElementById(`obs-${id}`)?.value.trim() || "", actualizadoEn: Date.now() });
  const propObj = (window.__propuestasCache || []).find((x) => x.id === id);
  const textosEstado = { revision_lideres: "fue confirmada de recibido", jefatura: "fue aprobada por MUSA y pasó a Jefatura", aprobada: "fue aprobada por Jefatura. ¡Ya puedes subir tu flyer!" };
  if (propObj?.proponenteCorreo && textosEstado[estado]) enviarNotificacionPush({ destino: "usuario", correo: propObj.proponenteCorreo, titulo: "📋 Actualización en tu propuesta", mensaje: `"${propObj.nombreActividad}" ${textosEstado[estado]}` });
};

window.eliminarPropuesta = async (id) => {
  if (!esAdminOLider() || !confirm("¿Eliminar esta propuesta permanentemente?")) return;
  try {
    await deleteDoc(doc(db, "propuestas", id));
  } catch (err) {
    console.error("Error al eliminar propuesta:", err);
    alert("No se pudo eliminar la propuesta. Verifica los permisos de 'propuestas' en Firestore.");
  }
};

window.rechazarPropuesta = async (id) => {
  if (!esAdminOLider()) return;
  const motivo = prompt("Motivo por el que no se aprueba:"); if (motivo === null) return;
  const motivoLimpio = motivo.trim() || "Sin motivo especificado.";
  const obs = document.getElementById(`obs-${id}`)?.value.trim() || "";
  const now = Date.now();
  await updateDoc(doc(db, "propuestas", id), {
    estado: "rechazada",
    motivoRechazo: motivoLimpio,
    observacionesResponsables: obs || motivoLimpio,
    actualizadoEn: now
  });

  const p = (window.__propuestasCache || []).find((x) => x.id === id);
  const otherMail = (p?.proponenteCorreo || "").toLowerCase();
  if (otherMail) {
    try {
      const dmId = "dm_" + [MASTER_EMAIL, otherMail].sort().join("__").replace(/[^a-z0-9_]/gi, "_");
      const textoMsg = `Hola, te informamos que tu propuesta "${p.nombreActividad || "Sin título"}" no fue aprobada.\n\nMotivo: ${motivoLimpio}`;
      const participants = otherMail === MASTER_EMAIL ? [MASTER_EMAIL] : [MASTER_EMAIL, otherMail];
      await addDoc(collection(db, "chats", dmId, "messages"), {
        autor: "MUSA - Admin",
        correo: MASTER_EMAIL,
        texto: textoMsg,
        creadoEn: now
      });
      enviarNotificacionPush({ destino: "usuario", correo: otherMail, titulo: "📋 Actualización en tu propuesta", mensaje: `"${p.nombreActividad}" no fue aprobada. Revisa los detalles en el portal.` });
      await setDoc(doc(db, "chats", dmId), {
        participants,
        lastSender: "MUSA - Admin",
        lastSenderEmail: MASTER_EMAIL,
        lastMsg: textoMsg,
        lastAt: now
      }, { merge: true });
    } catch (err) {
      console.warn("No se pudo enviar el aviso de rechazo por chat:", err);
    }
  }
};

window.subirFlyerPropuesta = (e, propId) => {
  const file = e.target.files?.[0];
  if (!file) return;
  leerImagenComprimida(file, 900, 0.82, async (dataUrl) => {
    try {
      await updateDoc(doc(db, "propuestas", propId), {
        flyerEstado: "subido",
        flyerPropuesta: dataUrl,
        actualizadoEn: Date.now()
      });
    } catch (err) {
      alert("No se pudo guardar el flyer. Intenta de nuevo.");
    }
  });
  e.target.value = "";
};

window.pedirFlyerLiderazgo = async (propId) => {
  if (!confirm("¿Confirmas que deseas solicitar apoyo al equipo de liderazgo para diseñar el flyer (3:4)?")) return;
  try {
    await updateDoc(doc(db, "propuestas", propId), {
      flyerEstado: "ayuda_liderazgo",
      actualizadoEn: Date.now()
    });
  } catch (err) {
    alert("No se pudo enviar tu solicitud. Intenta de nuevo.");
  }
};

window.publicarDesdePropuesta = (propId) => {
  if (!esAdminOLider()) return;
  const p = (window.__propuestasCache || []).find((x) => x.id === propId);
  if (!p) return;

  limpiarFormEvento();
  publishingPropId = propId;
  document.getElementById("ev-titulo").value = p.nombreActividad || "";
  document.getElementById("ev-fecha").value = p.fechasTentativas || "";
  document.getElementById("ev-lugar").value = p.lugarTentativo || "";
  document.getElementById("ev-desc-rapida").value = p.objetivoGeneral || "";
  document.getElementById("ev-info-completa").value = [
    p.descripcionDetallada || "",
    p.justificacion ? `\n\n**Justificación:**\n${p.justificacion}` : ""
  ].join("").trim();

  if (p.flyerPropuesta) {
    evFlyerBase64 = p.flyerPropuesta;
    renderEvFlyerPreview();
  }

  if (Array.isArray(p.creditos) && p.creditos.length) {
    const chk = document.getElementById("ev-otorga-creditos");
    const inp = document.getElementById("ev-tipo-creditos");
    const wrap = document.getElementById("ev-creditos-wrap");
    if (chk) chk.checked = true;
    if (inp) inp.value = p.creditos.join(", ");
    if (wrap) wrap.style.display = "block";
  }

  abrirModal("evento-modal");
};

document.getElementById("prop-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (esSoloLectura()) return;
  const st = document.getElementById("prop-status"), btn = document.getElementById("prop-submit-btn");
  btn.disabled = true; st.textContent = "Enviando propuesta..."; st.className = "status-msg";
  try {
    await addDoc(collection(db, "propuestas"), {
      proponenteNombre: currentUserData?.nombre || currentUserData?.apodo || "", proponenteCorreo: (auth.currentUser?.email || "").toLowerCase(),
      telefono: document.getElementById("prop-telefono").value.trim(), nombreActividad: document.getElementById("prop-nombre").value.trim(),
      tipoActividad: document.getElementById("prop-tipo").value, creditos: [...document.querySelectorAll(".prop-credito-chk:checked")].map((c) => c.value),
      fechasTentativas: document.getElementById("prop-fechas").value.trim(), lugarTentativo: document.getElementById("prop-lugar").value.trim(),
      pilarMusa: document.getElementById("prop-pilar").value, objetivoGeneral: document.getElementById("prop-objetivo").value.trim(),
      justificacion: document.getElementById("prop-justificacion").value.trim(), poblacionObjetivo: document.getElementById("prop-poblacion").value.trim(),
      asistentesEsperados: document.getElementById("prop-asistentes").value.trim(), descripcionDetallada: document.getElementById("prop-descripcion").value.trim(),
      cronograma: document.getElementById("prop-cronograma").value.trim(), recursosHumanos: document.getElementById("prop-rec-humanos").value.trim(),
      recursosMateriales: document.getElementById("prop-rec-materiales").value.trim(), presupuesto: document.getElementById("prop-presupuesto").value.trim(),
      indicadores: document.getElementById("prop-indicadores").value.trim(), anexos: document.getElementById("prop-anexos").value.trim(),
      observacionesResponsables: "", estado: "recibida", creadoEn: Date.now(), actualizadoEn: Date.now()
    });
    enviarNotificacionPush({ destino: "liderazgo", titulo: "📝 Nueva propuesta recibida", mensaje: `${currentUserData?.apodo || currentUserData?.nombre || "Un integrante"} envió "${document.getElementById("prop-nombre").value.trim()}"` });
    e.target.reset();
    document.getElementById("prop-proponente-nombre").value = currentUserData?.nombre || "";
    document.getElementById("prop-proponente-correo").value = auth.currentUser?.email || "";
    st.textContent = "¡Propuesta enviada!"; st.className = "status-msg success";
  } catch (err) { st.textContent = "Error al enviar propuesta."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

// ================= IMÁGENES DEL SITIO =================
const SITIO_IMG_SLOTS = [
  { key: "logoHeaderMusa", label: "Logo MUSA (Header · 600×200)", isLogo: true },
  { key: "logoGrupos", label: "Logo Grupos Estudiantiles (Header · 600×200)", isLogo: true },
  { key: "logoPortada", label: "Logo Principal Portada (Cuadrado manos · 600×600)", isLogo: true },
  { key: "fotoPortada", label: "Foto respaldo Carrusel Portada (1600×900)", isLogo: false },
  { key: "fotoQuienes", label: "Foto ¿Quiénes somos? (600×600)", isLogo: false },
  { key: "fotoEnfermeria", label: "Foto Liderazgo desde el cuidado (600×600)", isLogo: false },
  { key: "fotoEje1", label: "Foto Eje 1 · Intervenciones Creativas", isLogo: false },
  { key: "fotoEje2", label: "Foto Eje 2 · Educación para la Salud", isLogo: false },
  { key: "fotoEje3", label: "Foto Eje 3 · Brigadas de Arteterapia", isLogo: false }
];

function renderImagesGrid() {
  SITIO_IMG_SLOTS.forEach((s) => {
    const host = document.getElementById(`slot-${s.key}`);
    if (!host) return;
    const val = imgsEditState[s.key] || "";
    host.innerHTML = `<div class="img-slot"><div class="img-slot-title">${escHtml(s.label)}</div>
      <div class="img-preview-box ${s.isLogo ? "is-logo" : ""}">${val ? `<img src="${escHtml(val)}" alt="" />` : "Sin imagen"}</div>
      <div class="img-slot-actions"><label class="btn outline small" style="cursor:pointer;">Subir archivo<input type="file" accept="image/*" style="display:none;" onchange="onSlotImgFileChange(event, '${s.key}')" /></label>
      <button type="button" class="btn danger small" onclick="limpiarSlotImg('${s.key}')">Quitar</button></div>
      <input type="url" value="${val.startsWith("data:") ? "" : escHtml(val)}" placeholder="O URL directa (https://...)" oninput="onSlotImgUrlChange(event, '${s.key}')" /></div>`;
  });
}
window.onSlotImgFileChange = (e, k) => leerImagenComprimida(e.target.files[0], k.startsWith("logo") ? 650 : 1000, 0.85, (d) => { imgsEditState[k] = d; renderImagesGrid(); });
window.onSlotImgUrlChange = (e, k) => { imgsEditState[k] = e.target.value.trim(); };
window.limpiarSlotImg = (k) => { imgsEditState[k] = ""; renderImagesGrid(); };

async function cargarImagenesSitio() {
  try {
    const snap = await getDoc(doc(db, "sitio", "imagenes"));
    if (snap.exists()) {
      const d = snap.data() || {};
      SITIO_IMG_SLOTS.forEach((s) => {
        if (s.key === "logoHeaderMusa") imgsEditState[s.key] = d.logoHeaderMusa || d.logo || "";
        else imgsEditState[s.key] = d[s.key] || "";
      });
    }
    renderImagesGrid();
  } catch (e) {}
}

async function persistirImagenesSitio() {
  await setDoc(doc(db, "sitio", "imagenes"), { ...imgsEditState, logo: imgsEditState.logoHeaderMusa || "" }, { merge: true });
  cargarLogosHeaderAdmin();
}

// ================= BLOG =================
function renderPostGallery() {
  const gal = document.getElementById("post-img-gallery"), empty = document.getElementById("post-img-empty");
  if (!postImagenesLista.length) { gal.innerHTML = ""; empty.style.display = "block"; return; }
  empty.style.display = "none";
  gal.innerHTML = postImagenesLista.map((src, i) => `<div class="post-thumb"><img src="${escHtml(src)}" alt="" /><button type="button" class="post-thumb-remove" onclick="quitarImgPost(${i})">✕</button></div>`).join("");
}
window.quitarImgPost = (i) => { postImagenesLista.splice(i, 1); renderPostGallery(); };
document.getElementById("post-img-file")?.addEventListener("change", (e) => { [...(e.target.files || [])].forEach((f) => leerImagenComprimida(f, 900, 0.8, (d) => { postImagenesLista.push(d); renderPostGallery(); })); e.target.value = ""; });
document.getElementById("post-img-add-url")?.addEventListener("click", () => { const i = document.getElementById("post-img-url"), u = i.value.trim(); if (!u) return; postImagenesLista.push(u); i.value = ""; renderPostGallery(); });
document.getElementById("post-img-clear")?.addEventListener("click", () => { postImagenesLista = []; renderPostGallery(); });

function limpiarFormPost() {
  document.getElementById("post-form").reset(); document.getElementById("post-id").value = "";
  if (document.getElementById("post-destacado")) document.getElementById("post-destacado").checked = false;
  postImagenesLista = []; renderPostGallery();
  document.getElementById("post-form-heading").textContent = "NUEVA PUBLICACIÓN";
  document.getElementById("post-submit-btn").textContent = "Publicar entrada";
  document.getElementById("post-status").textContent = "";
}
document.getElementById("open-post-modal-btn")?.addEventListener("click", () => { limpiarFormPost(); abrirModal("post-modal"); });
document.getElementById("close-post-modal")?.addEventListener("click", () => cerrarModal("post-modal"));
document.getElementById("post-cancel-btn")?.addEventListener("click", () => cerrarModal("post-modal"));
document.getElementById("post-modal")?.addEventListener("click", (e) => { if (e.target.id === "post-modal") cerrarModal("post-modal"); });

document.getElementById("post-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider()) return;
  const st = document.getElementById("post-status"), btn = document.getElementById("post-submit-btn");
  btn.disabled = true; st.textContent = "Guardando publicación..."; st.className = "status-msg";
  const payload = {
    tipo: "post", destacado: Boolean(document.getElementById("post-destacado")?.checked),
    titulo: document.getElementById("post-titulo").value.trim(),
    fechaOrden: document.getElementById("post-fecha-orden").value, fecha: document.getElementById("post-fecha").value.trim(),
    tags: document.getElementById("post-tags").value.split(",").map((t) => t.trim()).filter(Boolean),
    imagenes: [...postImagenesLista], imagen: postImagenesLista[0] || "",
    resumen: document.getElementById("post-resumen").value.trim(), contenido: document.getElementById("post-contenido").value.trim(), creadoEn: Date.now()
  };
  try {
    const editId = document.getElementById("post-id").value;
    await setDoc(doc(db, "sitio", editId || `post_${Date.now()}`), payload, { merge: true });
    cerrarModal("post-modal"); cargarPostsAdmin();
  } catch (err) { st.textContent = "Error al guardar publicación."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

async function cargarPostsAdmin() {
  const cont = document.getElementById("posts-admin-list"), snap = await getDocs(collection(db, "sitio"));
  const posts = [];
  snap.forEach((d) => { const data = d.data(); if (d.id.startsWith("post_") || data.tipo === "post") posts.push({ id: d.id, ...data }); });
  const visibles = (currentUserRole === "master" ? posts : posts.filter((p) => !p.archivado))
    .sort((a, b) => (b.fechaOrden || "").localeCompare(a.fechaOrden || "") || (b.creadoEn || 0) - (a.creadoEn || 0));
  window.__postsAdminCache = visibles;

  const esMaster = currentUserRole === "master", puedeEditar = esAdminOLider();
  cont.innerHTML = visibles.length ? visibles.map((p) => `
    <div class="post-item">
      <div class="post-item-info">
        <div class="post-meta">${escHtml(p.fecha || p.fechaOrden || "")}</div>
        <h3>${escHtml(p.titulo)} ${p.archivado ? `<span class="pill-tag warn">ARCHIVADO</span>` : ""}</h3>
        <p style="font-size:0.86rem; color:var(--text-muted);">${escHtml(p.resumen || "")}</p>
      </div>
      <div class="post-item-actions">
        <a href="post.html?id=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" class="btn outline small">Ver</a>
        ${puedeEditar ? `<button type="button" class="btn outline small" onclick="editarPostAdmin('${p.id}')">Editar</button>` : ""}
        ${esMaster ? (p.archivado ? `<button type="button" class="btn outline small" onclick="restaurarPostAdmin('${p.id}')">Restaurar</button>` : `<button type="button" class="btn outline small" onclick="archivarPostAdmin('${p.id}')">Archivar</button>`) : ""}
        ${esMaster ? `<button type="button" class="btn danger small" onclick="eliminarPostAdmin('${p.id}')">Borrar</button>` : ""}
      </div>
    </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay publicaciones en el blog.</p>`;
}

window.editarPostAdmin = (id) => {
  if (!esAdminOLider()) return;
  const p = (window.__postsAdminCache || []).find((x) => x.id === id); if (!p) return;
  document.getElementById("post-id").value = p.id;
  if (document.getElementById("post-destacado")) document.getElementById("post-destacado").checked = Boolean(p.destacado);
  document.getElementById("post-titulo").value = p.titulo || "";
  document.getElementById("post-fecha-orden").value = p.fechaOrden || "";
  document.getElementById("post-fecha").value = p.fecha || "";
  document.getElementById("post-tags").value = (p.tags || []).join(", ");
  postImagenesLista = Array.isArray(p.imagenes) ? [...p.imagenes] : (p.imagen ? [p.imagen] : []);
  renderPostGallery();
  document.getElementById("post-resumen").value = p.resumen || "";
  document.getElementById("post-contenido").value = p.contenido || "";
  document.getElementById("post-form-heading").textContent = "EDITAR PUBLICACIÓN";
  document.getElementById("post-submit-btn").textContent = "Guardar cambios";
  abrirModal("post-modal");
};
window.eliminarPostAdmin = async (id) => { if (currentUserRole !== "master" || !confirm("¿Borrar PERMANENTEMENTE esta publicación?")) return; await deleteDoc(doc(db, "sitio", id)); cargarPostsAdmin(); };
window.archivarPostAdmin = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar esta publicación?")) return; await updateDoc(doc(db, "sitio", id), { archivado: true }); cargarPostsAdmin(); };
window.restaurarPostAdmin = async (id) => { if (currentUserRole !== "master") return; await updateDoc(doc(db, "sitio", id), { archivado: false }); cargarPostsAdmin(); };

// ================= EQUIPO MUSA (CON DETECCIÓN DE DUPLICADOS Y RANGO MAESTRO) =================
const teamNombreInp = document.getElementById("team-nombre");
const teamMatInp = document.getElementById("team-matricula");
const teamCorreoInp = document.getElementById("team-correo");
const teamDupAlert = document.getElementById("team-dup-alert");
const teamSubmitBtn = document.getElementById("team-submit-btn");

function verificarDuplicadoEquipoEnVivo() {
  const nVal = normalizarTexto(teamNombreInp?.value);
  const mVal = normalizarTexto(teamMatInp?.value);
  const cVal = normalizarTexto(teamCorreoInp?.value);

  const dupNombre = nVal.length >= 4 && allUsersCache.some((u) => normalizarTexto(u.nombre) === nVal);
  const dupMat = mVal.length >= 4 && allUsersCache.some((u) => normalizarTexto(u.matricula) === mVal);
  const dupCorreo = cVal.length >= 5 && allUsersCache.some((u) => normalizarTexto(u.correo) === cVal);

  teamNombreInp?.classList.toggle("is-dup-error", dupNombre);
  teamMatInp?.classList.toggle("is-dup-error", dupMat);
  teamCorreoInp?.classList.toggle("is-dup-error", dupCorreo);

  const esDup = dupNombre || dupMat || dupCorreo;
  teamDupAlert?.classList.toggle("show", esDup);
  if (teamSubmitBtn) teamSubmitBtn.disabled = esDup;
  return esDup;
}

teamNombreInp?.addEventListener("input", verificarDuplicadoEquipoEnVivo);
teamMatInp?.addEventListener("input", verificarDuplicadoEquipoEnVivo);
teamCorreoInp?.addEventListener("input", verificarDuplicadoEquipoEnVivo);

document.getElementById("open-team-modal-btn")?.addEventListener("click", () => {
  document.getElementById("team-form").reset();
  document.getElementById("team-programa-otro-wrap").style.display = "none";
  document.getElementById("team-status").textContent = "";
  teamDupAlert?.classList.remove("show");
  if (teamSubmitBtn) teamSubmitBtn.disabled = false;
  abrirModal("team-modal");
});
document.getElementById("close-team-modal")?.addEventListener("click", () => cerrarModal("team-modal"));
document.getElementById("team-modal")?.addEventListener("click", (e) => { if (e.target.id === "team-modal") cerrarModal("team-modal"); });

const teamProgSel = document.getElementById("team-programa");
teamProgSel?.addEventListener("change", () => { const esOtro = teamProgSel.value === "__OTRA__"; document.getElementById("team-programa-otro-wrap").style.display = esOtro ? "block" : "none"; document.getElementById("team-programa-otro").required = esOtro; });

document.getElementById("close-edit-member-modal")?.addEventListener("click", () => cerrarModal("edit-member-modal"));
document.getElementById("cancel-edit-member-btn")?.addEventListener("click", () => cerrarModal("edit-member-modal"));
document.getElementById("edit-member-modal")?.addEventListener("click", (e) => { if (e.target.id === "edit-member-modal") cerrarModal("edit-member-modal"); });

async function cargarEquipoYBajas() {
  const esMaster = currentUserRole === "master";
  const puedeGestionar = esAdminOLider();

  if (puedeGestionar) {
    const pwdSnap = await getDocs(collection(db, "solicitudes_password")), pwdList = [];
    pwdSnap.forEach((d) => { if (d.data().estado !== "resuelta") pwdList.push({ id: d.id, ...d.data() }); });
    document.getElementById("pwd-requests-card").style.display = pwdList.length ? "block" : "none";
    document.getElementById("pwd-requests-list").innerHTML = pwdList.map((p) => `<div class="post-item is-alert"><div class="post-item-info"><h3>${escHtml(p.correo)}</h3><p style="font-size:0.86rem;">${escHtml(p.motivo || "Cambio de contraseña")}</p></div><div class="post-item-actions"><button type="button" class="btn small" onclick="resolverPwdReq('${p.id}')">Marcar resuelta</button></div></div>`).join("");
    window.resolverPwdReq = async (id) => { await updateDoc(doc(db, "solicitudes_password", id), { estado: "resuelta" }); cargarEquipoYBajas(); };
  }

  const nuevosSnap = await getDocs(collection(db, "nuevos_miembros")), nuevosList = [];
  nuevosSnap.forEach((d) => nuevosList.push({ id: d.id, ...d.data() }));
  window.__nuevosCache = nuevosList;
  const badge = document.getElementById("nuevos-badge-count");
  badge.textContent = nuevosList.length; badge.style.display = nuevosList.length ? "inline-block" : "none";
  document.getElementById("nuevos-miembros-list").innerHTML = nuevosList.length ? nuevosList.map((n) => `
    <div class="post-item"><div class="post-item-info"><h3>${escHtml(n.nombre)} ${n.apodo ? `(${escHtml(n.apodo)})` : ""}</h3><div class="post-meta">${escHtml(n.correo)} · Mat: ${escHtml(n.matricula || "-")} · ${escHtml(n.programa || n.carrera || "")} (${escHtml(n.semestre || "")}° sem) · WA: ${escHtml(n.whatsapp || "-")}</div></div>
    ${puedeGestionar ? `<div class="post-item-actions"><button type="button" class="btn success small" onclick="aprobarNuevoMiembro('${n.id}')">Enviar Credenciales</button><button type="button" class="btn danger small" onclick="rechazarNuevoMiembro('${n.id}')">Rechazar</button></div>` : ""}</div>`).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay solicitudes nuevas pendientes.</p>`;

  const uSnap = await getDocs(collection(db, "usuarios"));
  allUsersCache = []; uSnap.forEach((d) => allUsersCache.push({ id: d.id, ...d.data() }));
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());

  document.getElementById("team-admin-list").innerHTML = allUsersCache.length ? `
    <div class="table-wrap"><table class="musa-table">
      <thead>
        <tr>
          <th>Nombre</th><th>Matrícula</th><th>Carrera / Área</th><th>Sem.</th><th>Sem. en MUSA</th><th>Rol</th><th>Correo</th>
          ${esMaster ? "<th>Contraseña inicial</th>" : ""}
          ${puedeGestionar ? "<th>Acción</th>" : ""}
        </tr>
      </thead>
      <tbody>${allUsersCache.map((u) => `<tr>
        <td><strong>${escHtml(u.nombre || u.apodo || "")}</strong></td>
        <td>${escHtml(u.matricula || "-")}</td>
        <td>${escHtml(u.programa || u.carrera || "-")}</td>
        <td>${escHtml(u.semestre || "-")}</td>
        <td><strong>${escHtml(u.semestresEnMusa ?? 1)}</strong></td>
        <td><span class="pill-tag ${obtenerClaseRol(u.rol)}">${escHtml(obtenerEtiquetaRol(u.rol))}</span></td>
        <td>${escHtml(u.correo)}</td>
        ${esMaster ? `<td>${u.passwordTemporal
          ? `<div style="display:flex; align-items:center; gap:0.4rem;">
               <span id="pwd-blur-${u.id}" style="filter:blur(5px); user-select:none; font-family:monospace; font-weight:700;">${escHtml(u.passwordTemporal)}</span>
               <button type="button" class="btn outline small" style="padding:0.2rem 0.55rem; min-height:28px; font-size:0.72rem;" onclick="toggleVerPassword('${u.id}', this)">Ver</button>
             </div>`
          : `<span style="color:var(--text-muted); font-size:0.78rem;">No disponible</span>`}</td>` : ""}
        ${puedeGestionar ? `<td style="display:flex; gap:0.35rem; flex-wrap:wrap;">
          ${esMaster ? `<button type="button" class="btn outline small" onclick="editarMiembroMaster('${u.id}')">Editar</button>` : ""}
          <button type="button" class="btn danger small" onclick="darBajaUsuario('${u.id}')">Baja</button>
        </td>` : ""}
      </tr>`).join("")}</tbody>
    </table></div>` : `<p style="color:var(--text-muted);">Sin miembros registrados.</p>`;

  const bSnap = await getDocs(collection(db, "bajas_musa")), bajas = [];
  bSnap.forEach((d) => bajas.push({ ...d.data(), id: d.id }));
  document.getElementById("bajas-admin-list").innerHTML = bajas.length ? bajas.map((b) => `
    <div class="post-item">
      <div class="post-item-info"><h3>${escHtml(b.nombre || b.correo)}</h3><div class="post-meta">${escHtml(b.correo)} · ${escHtml(b.motivoBaja || "Baja")}</div></div>
      ${puedeGestionar ? `<div class="post-item-actions"><button type="button" class="btn danger small" onclick="eliminarBajaHistorial('${b.id}')">Eliminar</button></div>` : ""}
    </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.88rem;">Sin historial de bajas.</p>`;
}

window.toggleVerPassword = (id, btn) => {
  if (currentUserRole !== "master") return;
  const el = document.getElementById(`pwd-blur-${id}`);
  if (!el) return;
  const oculta = el.style.filter !== "none";
  el.style.filter = oculta ? "none" : "blur(5px)";
  el.style.userSelect = oculta ? "text" : "none";
  btn.textContent = oculta ? "Ocultar" : "Ver";
};

window.eliminarBajaHistorial = async (id) => {
  if (!esAdminOLider() || !confirm("¿Eliminar este registro del historial de bajas permanentemente?")) return;
  try {
    await deleteDoc(doc(db, "bajas_musa", id));
    cargarEquipoYBajas();
  } catch (err) {
    console.error("Error al eliminar baja:", err);
    alert("No se pudo eliminar: " + (err.message || "Verifica los permisos de bajas_musa en Firestore."));
  }
};

window.editarMiembroMaster = (userId) => {
  if (currentUserRole !== "master") return;
  const u = allUsersCache.find((x) => x.id === userId); if (!u) return;
  document.getElementById("em-doc-id").value = u.id;
  document.getElementById("em-nombre").value = u.nombre || "";
  document.getElementById("em-apodo").value = u.apodo || "";
  document.getElementById("em-correo").value = u.correo || "";
  document.getElementById("em-matricula").value = u.matricula || "";
  document.getElementById("em-semestre").value = u.semestre || "";
  document.getElementById("em-sem-musa").value = u.semestresEnMusa ?? 1;
  document.getElementById("em-carrera").value = u.programa || u.carrera || "";
  const rolNorm = (u.rol || "miembro").toLowerCase();
  document.getElementById("em-rol").value = ["lider", "maestro"].includes(rolNorm) ? rolNorm : "miembro";
  document.getElementById("em-status").textContent = "";
  abrirModal("edit-member-modal");
};

document.getElementById("edit-member-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (currentUserRole !== "master") return;
  const id = document.getElementById("em-doc-id").value;
  const updates = {
    nombre: document.getElementById("em-nombre").value.trim(), apodo: document.getElementById("em-apodo").value.trim(),
    correo: document.getElementById("em-correo").value.trim().toLowerCase(), matricula: document.getElementById("em-matricula").value.trim(),
    semestre: document.getElementById("em-semestre").value.trim(), semestresEnMusa: Math.max(0, parseInt(document.getElementById("em-sem-musa").value, 10) || 0),
    programa: document.getElementById("em-carrera").value.trim(), carrera: document.getElementById("em-carrera").value.trim(), rol: document.getElementById("em-rol").value
  };
  await updateDoc(doc(db, "usuarios", id), updates);
  await sincronizarVerificacionMiembro(id, updates);
  if (id === currentUserDocId) { currentUserData = { ...currentUserData, ...updates }; cargarPerfilTab(); actualizarTopbarUsuario(); }
  cerrarModal("edit-member-modal"); cargarEquipoYBajas();
});

window.aprobarNuevoMiembro = async (id) => {
  if (!esAdminOLider()) return;
  const n = (window.__nuevosCache || []).find((x) => x.id === id); if (!n) return;
  const pass = generarPassword(10);
  try { await createUserWithEmailAndPassword(secondaryAuth, n.correo.toLowerCase(), pass); await signOut(secondaryAuth); } catch (e) {}
  const newUserData = {
    nombre: n.nombre, apodo: n.apodo || "", correo: n.correo.toLowerCase(), matricula: n.matricula || "",
    programa: n.programa || n.carrera || "", carrera: n.programa || n.carrera || "", semestre: n.semestre || "",
    semestresEnMusa: 1, whatsapp: n.whatsapp || n.telefono || "", rol: "miembro", foto: "",
    passwordTemporal: pass, creadoEn: Date.now()
  };
  const addedRef = await addDoc(collection(db, "usuarios"), newUserData);
  await sincronizarVerificacionMiembro(addedRef.id, newUserData);
  await fetch(CREDENTIALS_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre: n.nombre, correo: n.correo.toLowerCase(), rol: "miembro", password: pass, whatsappGroupUrl: WA_GROUP_LINK, panelUrl: `${window.location.origin}/admin.html` }) }).catch(() => {});
  await deleteDoc(doc(db, "nuevos_miembros", id)); cargarEquipoYBajas();
};
window.rechazarNuevoMiembro = async (id) => { if (esAdminOLider() && confirm("¿Rechazar y eliminar esta solicitud?")) { await deleteDoc(doc(db, "nuevos_miembros", id)); cargarEquipoYBajas(); } };
window.darBajaUsuario = async (id) => {
  if (!esAdminOLider()) return;
  const u = allUsersCache.find((x) => x.id === id);
  if (!u || !confirm(`¿Dar de baja a ${u.nombre || u.correo}?`)) return;
  await addDoc(collection(db, "bajas_musa"), { ...u, motivoBaja: "Baja administrativa", bajaEn: Date.now() });
  await deleteDoc(doc(db, "usuarios", id));
  await deleteDoc(doc(db, "verificacion_miembros", id)).catch(() => {});
  cargarEquipoYBajas();
};

document.getElementById("team-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!esAdminOLider() || verificarDuplicadoEquipoEnVivo()) return;
  const st = document.getElementById("team-status");
  teamSubmitBtn.disabled = true;
  const nombre = teamNombreInp.value.trim(), apodo = document.getElementById("team-apodo").value.trim();
  const matricula = teamMatInp.value.trim(), semestre = document.getElementById("team-semestre").value;
  const rol = document.getElementById("team-rol").value, programa = teamProgSel.value === "__OTRA__" ? document.getElementById("team-programa-otro").value.trim() : teamProgSel.value;
  const whatsapp = document.getElementById("team-whatsapp").value.trim(), correo = teamCorreoInp.value.trim().toLowerCase(), pass = generarPassword(10);
  try {
    try { await createUserWithEmailAndPassword(secondaryAuth, correo, pass); await signOut(secondaryAuth); }
    catch (authErr) { if (authErr.code !== "auth/email-already-in-use") throw authErr; }
    const newUserData = {
      nombre, apodo, matricula, semestre, semestresEnMusa: 1, programa, carrera: programa,
      whatsapp, correo, rol, foto: "", passwordTemporal: pass, creadoEn: Date.now()
    };
    const addedRef = await addDoc(collection(db, "usuarios"), newUserData);
    await sincronizarVerificacionMiembro(addedRef.id, newUserData);
    await fetch(CREDENTIALS_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre, correo, rol, password: pass, whatsappGroupUrl: WA_GROUP_LINK, panelUrl: `${window.location.origin}/admin.html` }) }).catch(() => {});
    cerrarModal("team-modal"); cargarEquipoYBajas();
  } catch (err) { st.textContent = "Error: " + err.message; st.className = "status-msg error"; }
  finally { teamSubmitBtn.disabled = false; }
});

document.getElementById("download-team-csv-btn")?.addEventListener("click", () => {
  if (!esAdminOLider() || !allUsersCache.length) return;
  const rows = [
    ["Grupo Estudiantil", "Nombre del Estudiante", "Matrícula", "Carrera", "Semestre", "Correo personal", "Tiempo en el Grupo"],
    ...allUsersCache.map((u) => {
      const sems = u.semestresEnMusa ?? 1;
      const tiempoTxt = `${sems} ${Number(sems) === 1 ? "semestre" : "semestres"}`;
      return ["MUSA", u.nombre || "", u.matricula || "", u.programa || u.carrera || "", u.semestre || "", u.correo || "", tiempoTxt];
    })
  ];
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" })); a.download = "padron-musa-lasallebjx.csv"; a.click();
});

// ================= MI PERFIL, CREDENCIAL LOCAL Y CONTRASEÑA =================
function renderProfileAvatar() {
  const lbl = currentUserData?.apodo || currentUserData?.nombre || "M";
  const imgHtml = perfilFotoBase64 ? `<img src="${escHtml(perfilFotoBase64)}" alt="" />` : escHtml(lbl.charAt(0).toUpperCase());
  document.getElementById("profile-avatar-preview").innerHTML = imgHtml;
  document.getElementById("sede-cred-foto").innerHTML = imgHtml;
  document.getElementById("sede-cred-nombre").textContent = lbl;
  document.getElementById("sede-cred-rol").textContent = `${obtenerEtiquetaRol(currentUserRole).toUpperCase()} · MUSA LA SALLE BAJÍO`;
  document.getElementById("sede-cred-mat").textContent = `MATRÍCULA UNI: ${currentUserData?.matricula || "-"}`;
  document.getElementById("sede-cred-carrera").textContent = [currentUserData?.programa || currentUserData?.carrera || "Área / Carrera", currentUserData?.semestre ? `Semestre ${currentUserData.semestre}` : "", `${currentUserData?.semestresEnMusa ?? 1} sem. en MUSA`].filter(Boolean).join(" · ");
  const email = (auth.currentUser?.email || "").toLowerCase(), qrEl = document.getElementById("sede-cred-qr");
  if (email && qrEl) { qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(`MUSA_CRED:${email}`)}`; qrEl.style.display = "block"; }
}

function cargarPerfilTab() {
  const email = auth.currentUser?.email || "";
  document.getElementById("profile-nombre-ro").value = currentUserData?.nombre || "";
  document.getElementById("profile-rol-ro").value = obtenerEtiquetaRol(currentUserRole);
  document.getElementById("profile-correo-ro").value = email;
  document.getElementById("profile-matricula-ro").value = currentUserData?.matricula || "-";
  document.getElementById("profile-apodo").value = currentUserData?.apodo || "";
  const propNom = document.getElementById("prop-proponente-nombre");
  const propCor = document.getElementById("prop-proponente-correo");
  if (propNom) propNom.value = currentUserData?.nombre || currentUserData?.apodo || "";
  if (propCor) propCor.value = email;
  renderProfileAvatar();
}

document.getElementById("profile-photo-file")?.addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 320, 0.78, (d) => { perfilFotoBase64 = d; renderProfileAvatar(); }));
document.getElementById("profile-photo-clear")?.addEventListener("click", () => { perfilFotoBase64 = ""; renderProfileAvatar(); });
document.getElementById("profile-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const apodo = document.getElementById("profile-apodo").value.trim();
  if (currentUserDocId) { await updateDoc(doc(db, "usuarios", currentUserDocId), { apodo, foto: perfilFotoBase64 }); if (currentUserData) { currentUserData.apodo = apodo; currentUserData.foto = perfilFotoBase64; } }
  actualizarTopbarUsuario(); renderProfileAvatar(); renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());
  const st = document.getElementById("profile-status"); st.textContent = "¡Perfil guardado!"; st.className = "status-msg success";
});

document.getElementById("change-pwd-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("change-pwd-status"), p1 = document.getElementById("new-pwd-1").value, p2 = document.getElementById("new-pwd-2").value;
  if (p1 !== p2) { st.textContent = "Las contraseñas no coinciden."; st.className = "status-msg error"; return; }
  try {
    await updatePassword(auth.currentUser, p1);
    if (currentUserDocId) await updateDoc(doc(db, "usuarios", currentUserDocId), { passwordTemporal: "" }).catch(() => {});
    e.target.reset(); st.textContent = "¡Contraseña actualizada!"; st.className = "status-msg success";
  }
  catch (err) { st.textContent = err.code === "auth/requires-recent-login" ? "Vuelve a iniciar sesión para cambiar tu contraseña." : "No se pudo actualizar la contraseña."; st.className = "status-msg error"; }
});

document.getElementById("print-cred-btn")?.addEventListener("click", () => {
  const nombre = document.getElementById("sede-cred-nombre")?.textContent || "Integrante MUSA";
  const rol = document.getElementById("sede-cred-rol")?.textContent || "";
  const mat = document.getElementById("sede-cred-mat")?.textContent || "";
  const carrera = document.getElementById("sede-cred-carrera")?.textContent || "";
  const fotoHtml = document.getElementById("sede-cred-foto")?.innerHTML || "M";
  const qrSrc = document.getElementById("sede-cred-qr")?.src || "";

  const win = window.open("", "_blank", "width=420,height=640");
  if (!win) { alert("Permite las ventanas emergentes para imprimir o guardar tu credencial."); return; }

  win.document.write(`
    <!DOCTYPE html><html lang="es"><head><meta charset="UTF-8" /><title>Credencial MUSA - ${escHtml(nombre)}</title>
    <link href="https://fonts.googleapis.com/css2?family=Anton&family=Inter:wght@600;700;800&display=swap" rel="stylesheet">
    <style>
      @page { size: 54mm 85.6mm; margin: 0; }
      * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body { width: 54mm; height: 85.6mm; font-family: 'Inter', sans-serif; background: #ffffff; display: flex; }
      .cred { width: 54mm; height: 85.6mm; border: 0.6mm solid #4a145c; border-radius: 3mm; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; text-align: center; }
      .top { background: linear-gradient(135deg, #4a145c, #732d88); color: #ffffff; padding: 3.5mm 2mm 9mm; }
      .top h1 { font-family: 'Anton', sans-serif; font-size: 11pt; letter-spacing: 0.03em; }
      .foto { width: 19mm; height: 19mm; border-radius: 50%; border: 0.9mm solid #ffffff; margin: -9.5mm auto 1.5mm; background: #efe5f5; color: #4a145c; display: flex; align-items: center; justify-content: center; font-size: 14pt; font-weight: 800; overflow: hidden; }
      .foto img { width: 100%; height: 100%; object-fit: cover; }
      .body { padding: 0 3mm; flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; }
      .name { font-size: 9pt; font-weight: 800; color: #4a145c; line-height: 1.15; }
      .role { font-size: 6pt; font-weight: 700; color: #4b3f54; text-transform: uppercase; margin: 1mm 0 2mm; }
      .mat { background: #efe5f5; border: 0.35mm dashed #c59cd9; border-radius: 1.8mm; padding: 1mm 2mm; font-family: monospace; font-size: 7pt; font-weight: 800; color: #4a145c; width: 100%; }
      .car { font-size: 5.8pt; color: #4b3f54; margin-top: 1.5mm; line-height: 1.2; }
      .qr { width: 21mm; height: 21mm; margin-top: 2mm; border: 0.3mm solid #efe5f5; padding: 0.6mm; border-radius: 1.5mm; }
      .foot { background: #4a145c; color: #efe5f5; font-size: 5pt; font-weight: 700; padding: 1.8mm 1.5mm; text-transform: uppercase; }
    </style></head><body>
      <div class="cred">
        <div class="top"><h1>MUSA LA SALLE BAJÍO</h1></div>
        <div class="foto">${fotoHtml}</div>
        <div class="body">
          <div class="name">${escHtml(nombre)}</div><div class="role">${escHtml(rol)}</div>
          <div class="mat">${escHtml(mat)}</div><div class="car">${escHtml(carrera)}</div>
          ${qrSrc ? `<img class="qr" src="${escHtml(qrSrc)}" alt="QR" />` : ""}
        </div>
        <div class="foot">El arte nuestro lenguaje, la salud nuestro mensaje</div>
      </div>
      <script>window.onload = () => { setTimeout(() => { window.print(); }, 450); };<\/script>
    </body></html>`);
  win.document.close();
});

// ================= EDITOR TOTAL DEL SITIO (MASTER) Y BUZÓN ¡COLABOREMOS! =================
let heroSlidesState = [];

function renderHeroSlidesBuilder() {
  const listEl = document.getElementById("hero-slides-list");
  if (!listEl) return;
  if (!heroSlidesState.length) {
    listEl.innerHTML = `<p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:0;">Sin diapositivas personalizadas (se usarán los posts destacados del blog o la foto de portada).</p>`;
    return;
  }
  listEl.innerHTML = heroSlidesState.map((s, idx) => `
    <div class="builder-item">
      <div class="builder-item-top">
        <span>Diapositiva #${idx + 1}</span>
        <div style="display:flex; gap:0.35rem;">
          <button type="button" class="btn outline small" onclick="moverHeroSlide(${idx}, -1)" ${idx === 0 ? "disabled" : ""}>↑</button>
          <button type="button" class="btn outline small" onclick="moverHeroSlide(${idx}, 1)" ${idx === heroSlidesState.length - 1 ? "disabled" : ""}>↓</button>
          <button type="button" class="btn danger small" onclick="quitarHeroSlide(${idx})">Quitar</button>
        </div>
      </div>
      ${s.imagen ? `<div style="margin-bottom:0.5rem;"><img src="${escHtml(s.imagen)}" alt="" style="max-height:110px; border-radius:10px; border:1px solid var(--musa-lilac);" /></div>` : ""}
      <div class="img-slot-actions" style="margin-bottom:0.5rem;">
        <label class="btn outline small" style="cursor:pointer;">Subir imagen<input type="file" accept="image/*" style="display:none;" onchange="subirImgHeroSlide(event, ${idx})" /></label>
        <input type="url" value="${(s.imagen || "").startsWith("data:") ? "" : escHtml(s.imagen || "")}" placeholder="O URL de imagen (https://...)" oninput="actualizarHeroSlide(${idx}, 'imagen', this.value)" style="flex:1; min-width:160px;" />
      </div>
      <div class="form-row" style="margin-bottom:0;">
        <div class="form-group" style="margin-bottom:0;"><label>Título opcional</label><input type="text" value="${escHtml(s.titulo || "")}" oninput="actualizarHeroSlide(${idx}, 'titulo', this.value)" placeholder="Ej. Gran Jornada MUSA" /></div>
        <div class="form-group" style="margin-bottom:0;"><label>Enlace opcional</label><input type="url" value="${escHtml(s.link || "")}" oninput="actualizarHeroSlide(${idx}, 'link', this.value)" placeholder="https://..." /></div>
      </div>
    </div>`).join("");
}

document.getElementById("add-hero-slide-btn")?.addEventListener("click", () => {
  heroSlidesState.push({ imagen: "", titulo: "", link: "" });
  renderHeroSlidesBuilder();
});
window.moverHeroSlide = (idx, dir) => {
  const target = idx + dir;
  if (target < 0 || target >= heroSlidesState.length) return;
  [heroSlidesState[idx], heroSlidesState[target]] = [heroSlidesState[target], heroSlidesState[idx]];
  renderHeroSlidesBuilder();
};
window.quitarHeroSlide = (idx) => { heroSlidesState.splice(idx, 1); renderHeroSlidesBuilder(); };
window.actualizarHeroSlide = (idx, field, val) => { if (heroSlidesState[idx]) heroSlidesState[idx][field] = val.trim(); };
window.subirImgHeroSlide = (e, idx) => {
  leerImagenComprimida(e.target.files?.[0], 1100, 0.85, (d) => {
    if (heroSlidesState[idx]) { heroSlidesState[idx].imagen = d; renderHeroSlidesBuilder(); }
  });
  e.target.value = "";
};

async function cargarContenidoSitioMaster() {
  if (currentUserRole !== "master") return;
  try {
    const [contSnap, nosSnap] = await Promise.all([
      getDoc(doc(db, "sitio", "contenido")),
      getDoc(doc(db, "sitio", "nosotros"))
    ]);
    if (contSnap.exists()) {
      const c = contSnap.data() || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
      setVal("sc-hero-sub", c.heroSubtitulo);
      setVal("sc-hero-campus", c.heroCampus);
      setVal("sc-lema", c.lemaFranja);
      setVal("sc-quienes-tit", c.quienesTitulo);
      setVal("sc-quienes-txt", c.quienesTexto);
      setVal("sc-lider-tit", c.liderazgoTitulo);
      setVal("sc-lider-txt", c.liderazgoTexto);
      setVal("sc-ejes-intro", c.ejesIntro);
      setVal("sc-privacidad", c.avisoPrivacidad);
      if (c.footer) {
        setVal("sc-ft-titulo", c.footer.titulo);
        setVal("sc-ft-desc", c.footer.descripcion);
        setVal("sc-ft-dir", c.footer.direccion);
        setVal("sc-ft-ig-txt", c.footer.instagramTexto);
        setVal("sc-ft-ig-url", c.footer.instagramUrl);
        setVal("sc-ft-mail", c.footer.correo);
      }
      heroSlidesState = Array.isArray(c.heroSlides) ? c.heroSlides.map((x) => ({ ...x })) : [];
    }
    renderHeroSlidesBuilder();

    if (nosSnap.exists()) {
      const n = nosSnap.data() || {};
      const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
      setVal("sn-historia", n.historiaTexto);
      setVal("sn-enfermeria", n.enfermeriaTexto);
      setVal("sn-mision", n.misionTexto);
      setVal("sn-vision", n.visionTexto);
      setVal("sn-responsabilidad", n.responsabilidadTexto);
      setVal("sn-alianzas", n.alianzasTexto);
      lideresSiteState = Array.isArray(n.lideres) ? n.lideres.slice(0, 5).map((x) => ({ ...x, _open: false })) : [];
      sublideresSiteState = Array.isArray(n.sublideres) ? n.sublideres.slice(0, 3).map((x) => ({ ...x, _open: false })) : [];
    }
    renderLideresBuilders();
  } catch (err) { console.warn("Error cargando contenido editable:", err); }
}

document.getElementById("save-global-site-btn")?.addEventListener("click", async () => {
  if (!esAdminOLider()) return;
  const st = document.getElementById("global-site-status");
  st.textContent = "Guardando sección Global..."; st.className = "status-msg";
  const getVal = (id) => document.getElementById(id)?.value.trim() || "";
  try {
    await persistirImagenesSitio();
    if (currentUserRole === "master") {
      const footer = {};
      if (getVal("sc-ft-titulo")) footer.titulo = getVal("sc-ft-titulo");
      if (getVal("sc-ft-desc")) footer.descripcion = getVal("sc-ft-desc");
      if (getVal("sc-ft-dir")) footer.direccion = getVal("sc-ft-dir");
      if (getVal("sc-ft-ig-txt")) footer.instagramTexto = getVal("sc-ft-ig-txt");
      if (getVal("sc-ft-ig-url")) footer.instagramUrl = getVal("sc-ft-ig-url");
      if (getVal("sc-ft-mail")) footer.correo = getVal("sc-ft-mail");
      await setDoc(doc(db, "sitio", "contenido"), {
        avisoPrivacidad: getVal("sc-privacidad"),
        ...(Object.keys(footer).length ? { footer } : {})
      }, { merge: true });
    }
    st.textContent = "¡Sección Global guardada correctamente!"; st.className = "status-msg success";
  } catch (err) { st.textContent = "Error al guardar Global."; st.className = "status-msg error"; }
});

document.getElementById("save-inicio-site-btn")?.addEventListener("click", async () => {
  if (!esAdminOLider()) return;
  const st = document.getElementById("inicio-site-status");
  st.textContent = "Guardando Página de Inicio..."; st.className = "status-msg";
  const getVal = (id) => document.getElementById(id)?.value.trim() || "";
  try {
    await persistirImagenesSitio();
    if (currentUserRole === "master") {
      await setDoc(doc(db, "sitio", "contenido"), {
        heroSubtitulo: getVal("sc-hero-sub"),
        heroCampus: getVal("sc-hero-campus"),
        lemaFranja: getVal("sc-lema"),
        quienesTitulo: getVal("sc-quienes-tit"),
        quienesTexto: getVal("sc-quienes-txt"),
        liderazgoTitulo: getVal("sc-lider-tit"),
        liderazgoTexto: getVal("sc-lider-txt"),
        ejesIntro: getVal("sc-ejes-intro"),
        heroSlides: heroSlidesState.filter((s) => s.imagen)
      }, { merge: true });
    }
    st.textContent = "¡Página de Inicio actualizada correctamente!"; st.className = "status-msg success";
  } catch (err) { st.textContent = "Error al guardar Página de Inicio."; st.className = "status-msg error"; }
});

document.getElementById("site-nosotros-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (currentUserRole !== "master") return;
  const st = document.getElementById("site-nosotros-status");
  st.textContent = "Guardando sección Nosotros..."; st.className = "status-msg";
  const getVal = (id) => document.getElementById(id)?.value.trim() || "";
  try {
    await setDoc(doc(db, "sitio", "nosotros"), {
      historiaTexto: getVal("sn-historia"),
      enfermeriaTexto: getVal("sn-enfermeria"),
      misionTexto: getVal("sn-mision"),
      visionTexto: getVal("sn-vision"),
      responsabilidadTexto: getVal("sn-responsabilidad"),
      alianzasTexto: getVal("sn-alianzas")
    }, { merge: true });
    st.textContent = "¡Sección Nosotros actualizada!"; st.className = "status-msg success";
  } catch (err) { st.textContent = "Error al guardar Nosotros."; st.className = "status-msg error"; }
});

async function cargarColaboracionesAdmin() {
  const cont = document.getElementById("colab-admin-list");
  const badge = document.getElementById("colab-badge-count");
  if (!cont || !esAdminOLider()) return;
  try {
    const snap = await getDocs(collection(db, "colaboraciones"));
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
    if (badge) { badge.textContent = lista.length; badge.style.display = lista.length ? "inline-block" : "none"; }
    cont.innerHTML = lista.length ? lista.map((c) => `
      <div class="post-item">
        <div class="post-item-info">
          <h3>${escHtml(c.nombre)} · <span style="color:var(--musa-blue);">${escHtml(c.institucion)}</span></h3>
          <div class="post-meta">${escHtml(c.correo)} · Tel: ${escHtml(c.telefono || "-")} · ${escHtml(formatearHoraFecha(c.creadoEn))}</div>
          <p style="font-size:0.88rem; color:var(--text-dark); white-space:pre-wrap;">${escHtml(c.mensaje || "")}</p>
        </div>
        <div class="post-item-actions">
          <button type="button" class="btn danger small" onclick="eliminarColaboracion('${c.id}')">Eliminar</button>
        </div>
      </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.88rem;">Aún no hay solicitudes de colaboración.</p>`;
  } catch (err) { cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.88rem;">No se pudieron cargar las colaboraciones.</p>`; }
}

window.eliminarColaboracion = async (id) => {
  if (!esAdminOLider() || !confirm("¿Eliminar esta solicitud de colaboración?")) return;
  await deleteDoc(doc(db, "colaboraciones", id));
  cargarColaboracionesAdmin();
};

// ================= EDITOR DE LÍDERES (MÁX 5) Y SUB-LÍDERES (MÁX 3) COLAPSABLE =================
let lideresSiteState = [];
let sublideresSiteState = [];

function renderLideresBuilders() {
  const renderGrupo = (lista, tipo, containerId, countId, addBtnId, max) => {
    const cont = document.getElementById(containerId);
    const countEl = document.getElementById(countId);
    const addBtn = document.getElementById(addBtnId);
    if (countEl) countEl.textContent = lista.length;
    if (addBtn) addBtn.disabled = lista.length >= max;
    if (!cont) return;

    if (!lista.length) {
      cont.innerHTML = `<p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:0;">Sin registros agregados.</p>`;
      return;
    }

    cont.innerHTML = lista.map((p, idx) => {
      const inicial = (p.nombre || (tipo === "lider" ? "L" : "S")).trim().charAt(0).toUpperCase();
      const tituloResumen = p.nombre ? `#${idx + 1} · ${p.nombre}` : `#${idx + 1} · Sin nombre aún`;
      const subResumen = [p.puesto, p.carrera].filter(Boolean).join(" · ") || "Haz clic para editar ficha";
      return `
        <details class="leader-accordion" ${p._open ? "open" : ""} ontoggle="toggleAccordionLiderazgo('${tipo}', ${idx}, this.open)">
          <summary>
            <div class="leader-acc-left">
              <span class="leader-acc-thumb">${p.foto ? `<img src="${escHtml(p.foto)}" alt="" />` : escHtml(inicial)}</span>
              <div class="leader-acc-info">
                <div class="leader-acc-name">${escHtml(tituloResumen)}</div>
                <div class="leader-acc-role">${escHtml(subResumen)}</div>
              </div>
            </div>
            <div class="leader-acc-actions">
              <button type="button" class="btn outline small" style="padding:0.25rem 0.55rem; min-height:30px;" title="Subir posición" onclick="event.preventDefault(); event.stopPropagation(); moverPersonaLiderazgo('${tipo}', ${idx}, -1)" ${idx === 0 ? "disabled" : ""}>↑</button>
              <button type="button" class="btn outline small" style="padding:0.25rem 0.55rem; min-height:30px;" title="Bajar posición" onclick="event.preventDefault(); event.stopPropagation(); moverPersonaLiderazgo('${tipo}', ${idx}, 1)" ${idx === lista.length - 1 ? "disabled" : ""}>↓</button>
              <button type="button" class="btn danger small" style="padding:0.25rem 0.6rem; min-height:30px;" onclick="event.preventDefault(); event.stopPropagation(); quitarPersonaLiderazgo('${tipo}', ${idx})">Quitar</button>
            </div>
          </summary>
          <div class="leader-acc-body">
            ${p.foto ? `<div style="margin-bottom:0.55rem;"><img src="${escHtml(p.foto)}" alt="" style="width:72px; height:72px; border-radius:50%; object-fit:cover; border:2px solid var(--musa-deep-purple);" /></div>` : ""}
            <div class="img-slot-actions" style="margin-bottom:0.65rem;">
              <label class="btn outline small" style="cursor:pointer;">Subir foto<input type="file" accept="image/*" style="display:none;" onchange="subirFotoLiderazgo(event, '${tipo}', ${idx})" /></label>
              ${p.foto ? `<button type="button" class="btn danger small" onclick="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'foto', '', true)">Quitar foto</button>` : ""}
            </div>
            <div class="form-row">
              <div class="form-group"><label>Nombre completo</label><input type="text" value="${escHtml(p.nombre || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'nombre', this.value)" placeholder="Ej. Alex Daniel Castillo" /></div>
              <div class="form-group"><label>Puesto</label><input type="text" value="${escHtml(p.puesto || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'puesto', this.value)" placeholder="Ej. Relaciones Públicas" /></div>
            </div>
            <div class="form-group"><label>Carrera</label><input type="text" value="${escHtml(p.carrera || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'carrera', this.value)" placeholder="Ej. Enfermería" /></div>
            <div class="form-row-3" style="margin-bottom:0;">
              <div class="form-group" style="margin-bottom:0;"><label>Instagram (URL)</label><input type="url" value="${escHtml(p.instagram || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'instagram', this.value)" placeholder="https://instagram.com/..." /></div>
              <div class="form-group" style="margin-bottom:0;"><label>Correo</label><input type="email" value="${escHtml(p.correo || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'correo', this.value)" placeholder="correo@ejemplo.com" /></div>
              <div class="form-group" style="margin-bottom:0;"><label>LinkedIn / Otra red (URL)</label><input type="url" value="${escHtml(p.otraRed || "")}" oninput="actualizarPersonaLiderazgo('${tipo}', ${idx}, 'otraRed', this.value)" placeholder="https://..." /></div>
            </div>
          </div>
        </details>`;
    }).join("");
  };

  renderGrupo(lideresSiteState, "lider", "lideres-builder-list", "count-lideres-lbl", "add-lider-btn", 5);
  renderGrupo(sublideresSiteState, "sublider", "sublideres-builder-list", "count-sublideres-lbl", "add-sublider-btn", 3);
}

window.toggleAccordionLiderazgo = (tipo, idx, isOpen) => {
  const arr = tipo === "lider" ? lideresSiteState : sublideresSiteState;
  if (arr[idx]) arr[idx]._open = isOpen;
};

window.moverPersonaLiderazgo = (tipo, idx, dir) => {
  const arr = tipo === "lider" ? lideresSiteState : sublideresSiteState;
  const target = idx + dir;
  if (target < 0 || target >= arr.length) return;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  renderLideresBuilders();
};

document.getElementById("add-lider-btn")?.addEventListener("click", () => {
  if (lideresSiteState.length >= 5) return;
  lideresSiteState.push({ nombre: "", puesto: "", carrera: "Enfermería", foto: "", instagram: "", correo: "", otraRed: "", _open: true });
  renderLideresBuilders();
});

document.getElementById("add-sublider-btn")?.addEventListener("click", () => {
  if (sublideresSiteState.length >= 3) return;
  sublideresSiteState.push({ nombre: "", puesto: "", carrera: "Enfermería", foto: "", instagram: "", correo: "", otraRed: "", _open: true });
  renderLideresBuilders();
});

window.quitarPersonaLiderazgo = (tipo, idx) => {
  if (tipo === "lider") lideresSiteState.splice(idx, 1);
  else sublideresSiteState.splice(idx, 1);
  renderLideresBuilders();
};

window.actualizarPersonaLiderazgo = (tipo, idx, field, val, rerender = false) => {
  const arr = tipo === "lider" ? lideresSiteState : sublideresSiteState;
  if (arr[idx]) arr[idx][field] = val.trim();
  if (rerender) renderLideresBuilders();
};

window.subirFotoLiderazgo = (e, tipo, idx) => {
  leerImagenComprimida(e.target.files?.[0], 500, 0.85, (d) => {
    const arr = tipo === "lider" ? lideresSiteState : sublideresSiteState;
    if (arr[idx]) { arr[idx].foto = d; renderLideresBuilders(); }
  });
  e.target.value = "";
};

document.getElementById("save-lideres-btn")?.addEventListener("click", async () => {
  if (currentUserRole !== "master") return;
  const st = document.getElementById("lideres-status");
  st.textContent = "Guardando equipo de liderazgo..."; st.className = "status-msg";
  const limpiar = (arr) => arr.filter((p) => p.nombre).map(({ _open, ...rest }) => rest);
  try {
    await setDoc(doc(db, "sitio", "nosotros"), {
      lideres: limpiar(lideresSiteState).slice(0, 5),
      sublideres: limpiar(sublideresSiteState).slice(0, 3)
    }, { merge: true });
    st.textContent = "¡Líderes y sub-líderes guardados correctamente!"; st.className = "status-msg success";
  } catch (err) {
    st.textContent = "Error al guardar líderes."; st.className = "status-msg error";
  }
});
