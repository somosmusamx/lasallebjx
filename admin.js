import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, updatePassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
  addDoc, collection, getDocs, query, where, onSnapshot, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ORG_CONFIG } from "./config.js";

const MASTER_EMAIL = ORG_CONFIG.masterEmail;
const CREDENTIALS_API_URL = ORG_CONFIG.credentialsApiUrl;

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const secondaryApp = initializeApp(firebaseConfig, "SecondaryApp");
const secondaryAuth = getAuth(secondaryApp);

const IMAGE_SLOTS = [
  { key: "logoHeaderMusa", label: "Logo MUSA para Headers (todas las páginas)", isLogo: true },
  { key: "logoGrupos", label: "Logo Grupos Estudiantiles La Salle Bajío (Headers)", isLogo: true },
  { key: "logo", label: "Logotipo MUSA de Portada (PNG transparente)", isLogo: true },
  { key: "fotoPortada", label: "Fotografía principal de portada", isLogo: false },
  { key: "fotoQuienes", label: "Foto sección ¿Quiénes somos?", isLogo: false },
  { key: "fotoEnfermeria", label: "Foto sección Liderazgo desde el Cuidado", isLogo: false },
  { key: "fotoEje1", label: "Foto Eje 1: Intervenciones Creativas", isLogo: false },
  { key: "fotoEje2", label: "Foto Eje 2: Educación para la Salud", isLogo: false },
  { key: "fotoEje3", label: "Foto Eje 3: Brigadas de Arteterapia", isLogo: false }
];

const PROP_STEPS = [
  { key: "recibida", label: "Propuesta recibida" },
  { key: "aceptada_musa", label: "Propuesta aceptada por MUSA" },
  { key: "enviada_jefatura", label: "Propuesta enviada a Jefatura" },
  { key: "aceptada_jefatura", label: "Propuesta aceptada en Jefatura" },
  { key: "publicada", label: "Propuesta publicada" }
];

let currentUserRole = "miembro", currentUserProfile = null, currentProfilePhoto = "";
let avisosCache = [], unsubAvisos = null, unsubPropuestas = null, unsubChat = null, unsubChatMeta = null;
let activeChatPartner = null, allUsersDirectory = [], unreadByPartner = {}, totalUnreadChat = 0;
let chatMetaInitialized = false, lastNotifiedMap = {};
let currentImages = {}, currentPostImages = [], postsCache = [];
let currentEventFlyer = "", eventsCache = [], anunciosCache = [], currentAnuncioImg = "";
let teamCache = [], nuevosMiembrosCache = [], bajasCache = [], pwdRequestsCache = [], propuestasCache = [];
let activeModalEvent = null, activeModalRows = [], html5QrCode = null, scannerPaused = false;
let qrVerifyScanner = null;
let chapterCredConfig = {
  titulo: "MUSA LA SALLE BAJÍO",
  etiqueta: "Grupo Estudiantil",
  tema: "lila",
  lema: "Fraternidad a través del arte"
};
const statusTimers = {};

function setStatus(id, text, type = "") {
  const el = document.getElementById(id);
  if (!el) return;
  if (statusTimers[id]) { clearTimeout(statusTimers[id]); delete statusTimers[id]; }
  el.textContent = text;
  el.className = "status-msg" + (type ? " " + type : "");
  if (text && type === "success") {
    statusTimers[id] = setTimeout(() => {
      el.textContent = "";
      el.className = "status-msg";
      delete statusTimers[id];
    }, 15000);
  }
}

const escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const safeEmailKey = (email) => String(email || "").toLowerCase().replace(/[^a-z0-9]/g, "_");
const generarContrasenaAzar = (len = 10) => {
  const c = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  let p = ""; for (let i = 0; i < len; i++) p += c.charAt(Math.floor(Math.random() * c.length)); return p;
};
const formatearFechaES = (iso) => {
  if (!iso || !iso.includes("-")) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} de ${["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"][m - 1]} de ${y}`;
};

function generarMatriculaMUSA(rol, fechaNac) {
  if (!fechaNac || !fechaNac.includes("-")) return "";
  const [yyyy, mm, dd] = fechaNac.split("-");
  const yy = yyyy.slice(-2);
  const r = (rol || "").toLowerCase();
  let codRol = "05";
  if (r === "master" || r === "lider" || r === "sublider") codRol = "04";
  return `MUSA${codRol}${yy}${dd}${mm}`;
}

function calcularSemestresEnGrupo(creadoEn) {
  if (!creadoEn) return "1 semestre";
  const inicio = new Date(creadoEn), hoy = new Date();
  const idxInicio = inicio.getFullYear() * 2 + (inicio.getMonth() >= 6 ? 1 : 0);
  const idxHoy = hoy.getFullYear() * 2 + (hoy.getMonth() >= 6 ? 1 : 0);
  const total = Math.max(1, idxHoy - idxInicio + 1);
  return total === 1 ? "1 semestre" : `${total} semestres`;
}

function descargarCSV(nombreArchivo, headers, filas) {
  const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const contenido = [headers.map(esc).join(","), ...filas.map((f) => f.map(esc).join(","))].join("\n");
  const blob = new Blob(["\uFEFF" + contenido], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = nombreArchivo; a.click();
  URL.revokeObjectURL(url);
}

function compressImage(file, maxWidth, isLogo = false, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("Error al leer archivo."));
    r.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error("Imagen no válida."));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWidth) { height = Math.round((height * maxWidth) / width); width = maxWidth; }
        const canvas = document.createElement("canvas");
        canvas.width = width; canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(isLogo ? canvas.toDataURL("image/png") : canvas.toDataURL("image/jpeg", quality));
      };
      img.src = e.target.result;
    };
    r.readAsDataURL(file);
  });
}

// ================= MENÚ Y NAVEGACIÓN =================
const adminMenuDropdown = document.getElementById("admin-menu-dropdown");
document.getElementById("admin-menu-trigger").addEventListener("click", (e) => {
  e.stopPropagation(); adminMenuDropdown.classList.toggle("open");
});
document.addEventListener("click", (e) => {
  if (!adminMenuDropdown.contains(e.target)) adminMenuDropdown.classList.remove("open");
});

function actualizarBadgeMenuTotal() {
  const canManage = currentUserRole === "master" || currentUserRole === "lider";
  const pCount = canManage ? propuestasCache.filter((p) => p.estado === "recibida").length : 0;
  const eCount = currentUserRole === "master" ? (pwdRequestsCache.length + nuevosMiembrosCache.length) : 0;
  const total = pCount + eCount + totalUnreadChat;

  const el = document.getElementById("menu-total-notif");
  el.textContent = total; el.style.display = total > 0 ? "inline-block" : "none";

  const eqDot = document.getElementById("equipo-notif-dot");
  eqDot.textContent = eCount; eqDot.style.display = eCount > 0 ? "inline-block" : "none";

  const chatDot = document.getElementById("chat-notif-dot");
  if (chatDot) { chatDot.textContent = totalUnreadChat; chatDot.style.display = totalUnreadChat > 0 ? "inline-block" : "none"; }
}

function activarTab(tabName) {
  document.querySelectorAll("button.menu-nav-btn[data-tab]").forEach((b) => b.classList.toggle("is-active", b.dataset.tab === tabName));
  document.querySelectorAll(".panel-section").forEach((s) => s.classList.toggle("is-active", s.id === `tab-${tabName}`));
  adminMenuDropdown.classList.remove("open");
}
document.querySelectorAll("button.menu-nav-btn[data-tab]").forEach((btn) => btn.addEventListener("click", () => activarTab(btn.dataset.tab)));

async function cargarLogosHeaderAdmin() {
  try {
    const snap = await getDoc(doc(db, "sitio", "imagenes"));
    if (!snap.exists()) return;
    const d = snap.data() || {}, logoM = d.logoHeaderMusa || d.logo || "", logoG = d.logoGrupos || "";
    let any = false;
    if (logoM) { const im = document.getElementById("admin-header-logo-musa"); im.src = logoM; im.style.display = "block"; any = true; }
    if (logoG) { const ig = document.getElementById("admin-header-logo-grupos"); ig.src = logoG; ig.style.display = "block"; any = true; }
    if (any) document.getElementById("admin-brand-fallback").style.display = "none";
  } catch (e) {}
}

// ================= LOGIN Y RENOVACIÓN =================
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("login-btn"); btn.disabled = true; setStatus("login-status", "Verificando...");
  try {
    await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim().toLowerCase(), document.getElementById("login-password").value);
    document.getElementById("login-form").reset(); setStatus("login-status", "");
  } catch (err) { setStatus("login-status", "Correo o contraseña incorrectos.", "error"); }
  finally { btn.disabled = false; }
});
document.getElementById("open-forgot-btn").addEventListener("click", () => {
  document.getElementById("forgot-form").reset(); setStatus("forgot-status", "");
  document.getElementById("forgot-modal").classList.add("open");
});
document.getElementById("close-forgot-modal").addEventListener("click", () => document.getElementById("forgot-modal").classList.remove("open"));
document.getElementById("forgot-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = document.getElementById("forgot-submit-btn"); btn.disabled = true;
  try {
    await addDoc(collection(db, "solicitudes_password"), {
      correo: document.getElementById("forgot-email").value.trim().toLowerCase(),
      motivo: document.getElementById("forgot-motivo").value.trim() || "Cambio de contraseña",
      estado: "pendiente", solicitadoEn: Date.now()
    });
    document.getElementById("forgot-form").reset(); setStatus("forgot-status", "Solicitud enviada.", "success");
  } catch (err) { setStatus("forgot-status", "Error al enviar.", "error"); }
  finally { btn.disabled = false; }
});
document.getElementById("logout-btn").addEventListener("click", () => signOut(auth));

function verificarRenovacionSemestral() {
  if (currentUserRole === "master" || !currentUserProfile) return;
  const hoy = new Date(), mes = hoy.getMonth() + 1;
  if (mes !== 2 && mes !== 8) return;
  const periodo = `${hoy.getFullYear()}-${String(mes).padStart(2, "0")}`;
  if (currentUserProfile.ultimaRenovacion === periodo) return;
  document.getElementById("renewal-modal").classList.add("open");
}
document.getElementById("renewal-yes-btn").addEventListener("click", async () => {
  const btn = document.getElementById("renewal-yes-btn"); btn.disabled = true;
  const hoy = new Date(), periodo = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, "0")}`;
  const emailLower = (auth.currentUser?.email || "").toLowerCase();
  const semActual = parseInt(currentUserProfile.semestre, 10);
  const nuevoSem = !isNaN(semActual) ? String(semActual + 1) : (currentUserProfile.semestre || "");
  try {
    await updateDoc(doc(db, "usuarios", emailLower), { semestre: nuevoSem, ultimaRenovacion: periodo, actualizadoEn: Date.now() });
    currentUserProfile.semestre = nuevoSem; currentUserProfile.ultimaRenovacion = periodo;
    document.getElementById("renewal-modal").classList.remove("open");
  } catch (err) { setStatus("renewal-status", "Error al actualizar.", "error"); }
  finally { btn.disabled = false; }
});
document.getElementById("renewal-no-btn").addEventListener("click", async () => {
  if (!confirm("¿Confirmas que deseas darte de baja de MUSA?")) return;
  const emailLower = (auth.currentUser?.email || "").toLowerCase();
  try {
    await addDoc(collection(db, "bajas_musa"), { ...currentUserProfile, correo: emailLower, fechaBaja: Date.now(), motivo: "Baja voluntaria en renovación semestral" });
    await deleteDoc(doc(db, "usuarios", emailLower));
    document.getElementById("renewal-modal").classList.remove("open");
    alert("Tu baja ha sido registrada. ¡Gracias por haber formado parte de MUSA!");
    await signOut(auth);
  } catch (err) { setStatus("renewal-status", "Error al procesar la baja.", "error"); }
});

function actualizarTopbarPerfil() {
  const display = currentUserProfile?.apodo || currentUserProfile?.nombre || auth.currentUser?.email || "MUSA";
  document.getElementById("topbar-user-name").textContent = display;
  const av = document.getElementById("topbar-avatar");
  av.innerHTML = currentUserProfile?.foto ? `<img src="${currentUserProfile.foto}" alt="Avatar">` : display.charAt(0).toUpperCase();
  document.getElementById("topbar-role-badge").textContent = { master: "Cuenta Maestra", lider: "Líder MUSA", miembro: "Miembro MUSA" }[currentUserRole] || "Miembro";
}

function aplicarPermisosUI() {
  const isMaster = currentUserRole === "master", isLider = currentUserRole === "lider", canManageProps = isMaster || isLider;
  document.getElementById("tab-btn-avisos").style.display = "flex";
  document.getElementById("tab-btn-chat").style.display = "flex";
  document.getElementById("avisos-create-card").style.display = isMaster ? "block" : "none";
  document.getElementById("tab-btn-imagenes").style.display = isMaster ? "flex" : "none";
  document.getElementById("tab-btn-blog").style.display = canManageProps ? "flex" : "none";
  document.getElementById("tab-btn-actividades").style.display = "flex";
  document.getElementById("tab-btn-propuestas").style.display = "flex";
  document.getElementById("tab-propuestas-label").textContent = canManageProps ? "Propuestas" : "Proponer Evento";
  document.getElementById("tab-btn-equipo").style.display = isMaster ? "flex" : "none";
  document.getElementById("tab-btn-perfil").style.display = "flex";
  document.getElementById("tab-btn-correo").style.display = isMaster ? "flex" : "none";
  document.getElementById("ev-create-card").style.display = isMaster ? "block" : "none";
  document.getElementById("anuncios-card").style.display = isMaster ? "block" : "none";
  document.getElementById("propuestas-master-view").style.display = canManageProps ? "block" : "none";
  document.getElementById("propuestas-member-view").style.display = isMaster ? "none" : "block";
  const credCfgCard = document.getElementById("config-cred-sede-card");
  if (credCfgCard) credCfgCard.style.display = isMaster ? "block" : "none";
  if (!isMaster) {
    document.getElementById("prop-proponente-nombre").value = currentUserProfile?.nombre || "";
    document.getElementById("prop-proponente-correo").value = currentUserProfile?.correo || auth.currentUser?.email || "";
  }
  const searchInput = document.getElementById("chat-search-input");
  if (searchInput) {
    searchInput.placeholder = canManageProps ? "Buscar integrante..." : "Buscar otros miembros de MUSA...";
  }
  actualizarEstadoBotonNotificaciones();
  activarTab("avisos");
}

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    if (unsubAvisos) { unsubAvisos(); unsubAvisos = null; }
    if (unsubPropuestas) { unsubPropuestas(); unsubPropuestas =
