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

let currentUserDocId = null, currentUserData = null, currentUserRole = "miembro";
let allUsersCache = [], allEventsCache = [], allAvisosLocalesCache = [], allAdsCache = [];
let activeChatRoomId = null, unsubscribeChat = null;
let currentRegistradosEventId = null, currentRegistradosEventTitle = "", currentRegistradosList = [];
let qrScanner = null, qrScannerMode = "evento", activeInternoAvisoId = null, lastScannedInfo = null;
let perfilFotoBase64 = "", postImagenesLista = [], evFlyerBase64 = "", anuncioImgBase64 = "";
let imgsEditState = { logoHeaderMusa: "", logoGrupos: "", fotoPortada: "", fotoQuienes: "", fotoEnfermeria: "", fotoEje1: "", fotoEje2: "", fotoEje3: "" };

const escHtml = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const abrirModal = (id) => document.getElementById(id)?.classList.add("open");
const cerrarModal = (id) => document.getElementById(id)?.classList.remove("open");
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

function leerImagenComprimida(file, maxDim = 800, quality = 0.8, cb) {
  if (!file) return;
  const r = new FileReader();
  r.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      const s = Math.min(maxDim / img.width, maxDim / img.height, 1);
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      cb(c.toDataURL(file.type === "image/png" ? "image/png" : "image/jpeg", quality));
    };
    img.src = ev.target.result;
  };
  r.readAsDataURL(file);
}

// Renovación activa durante todo Febrero (mes 1) y todo Agosto (mes 7)
function obtenerClaveCicloRenovacion() {
  const ahora = new Date(), anio = ahora.getFullYear(), mes = ahora.getMonth();
  if (mes === 1) return `${anio}-FEB-JUN`;
  if (mes === 7) return `${anio}-AGO-DIC`;
  return null;
}

// Menú desplegable
const adminMenuDropdown = document.getElementById("admin-menu-dropdown");
document.getElementById("admin-menu-trigger").addEventListener("click", (e) => { e.stopPropagation(); adminMenuDropdown.classList.toggle("open"); });
document.addEventListener("click", (e) => { if (!adminMenuDropdown.contains(e.target)) adminMenuDropdown.classList.remove("open"); });

function activarPestana(tabName) {
  document.querySelectorAll(".panel-section").forEach((s) => s.classList.remove("is-active"));
  document.getElementById(`tab-${tabName}`)?.classList.add("is-active");
  document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-tab") === tabName));
  adminMenuDropdown.classList.remove("open");
}
document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((btn) => btn.addEventListener("click", () => activarPestana(btn.getAttribute("data-tab"))));

// ================= LOGIN Y OLVIDÉ CONTRASEÑA =================
document.getElementById("open-forgot-btn").addEventListener("click", () => abrirModal("forgot-modal"));
document.getElementById("close-forgot-modal").addEventListener("click", () => cerrarModal("forgot-modal"));
document.getElementById("forgot-modal").addEventListener("click", (e) => { if (e.target.id === "forgot-modal") cerrarModal("forgot-modal"); });

document.getElementById("forgot-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("forgot-status"), btn = document.getElementById("forgot-submit-btn");
  btn.disabled = true; st.textContent = "Enviando solicitud..."; st.className = "status-msg";
  try {
    await addDoc(collection(db, "solicitudes_password"), {
      correo: document.getElementById("forgot-email").value.trim().toLowerCase(),
      motivo: document.getElementById("forgot-motivo").value.trim(),
      estado: "pendiente", solicitadoEn: Date.now()
    });
    st.textContent = "¡Solicitud enviada a liderazgo!"; st.className = "status-msg success"; e.target.reset();
  } catch (err) { st.textContent = "Error al enviar solicitud."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("login-status"), btn = document.getElementById("login-btn");
  btn.disabled = true; st.textContent = "Verificando acceso..."; st.className = "status-msg";
  try { await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value); }
  catch (err) { st.textContent = "Correo o contraseña incorrectos."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

document.getElementById("logout-btn").addEventListener("click", () => { if (unsubscribeChat) unsubscribeChat(); signOut(auth); });

function actualizarTopbarUsuario() {
  const nombreVisible = currentUserData?.apodo || currentUserData?.nombre || auth.currentUser?.email || "Usuario";
  document.getElementById("topbar-user-name").textContent = nombreVisible;
  document.getElementById("topbar-role-badge").textContent = currentUserRole.toUpperCase();
  const av = document.getElementById("topbar-avatar");
  av.innerHTML = perfilFotoBase64 ? `<img src="${escHtml(perfilFotoBase64)}" alt="" />` : escHtml(nombreVisible.charAt(0).toUpperCase());
}

// ================= RENOVACIÓN SEMESTRAL (FEBRERO Y AGOSTO) =================
function verificarRenovacionSemestralLaSalle() {
  const cicloActual = obtenerClaveCicloRenovacion();
  if (!cicloActual || !currentUserDocId || !currentUserData || currentUserRole === "master") return;
  if (currentUserData.ultimoCicloRenovado === cicloActual) return;

  const semActualNum = parseInt(currentUserData.semestre || "1", 10) || 1;
  const semMusaActual = parseInt(currentUserData.semestresEnMusa ?? "1", 10) || 1;
  document.getElementById("renewal-desc").textContent =
    `Inicia el periodo ${cicloActual} en MUSA La Salle Bajío. Si continúas, tu semestre pasará a ${semActualNum + 1}° y sumarás ${semMusaActual + 1} semestres en MUSA.`;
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
    cerrarModal("renewal-modal"); await signOut(auth);
  };
}

// ================= AUTH Y PERMISOS =================
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    document.getElementById("login-view").style.display = "flex";
    document.getElementById("admin-view").style.display = "none";
    return;
  }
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
  document.getElementById("login-view").style.display = "none";
  document.getElementById("admin-view").style.display = "block";
  actualizarTopbarUsuario();

  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  document.getElementById("open-aviso-modal-btn").style.display = esLiderOMaster ? "inline-flex" : "none";
  document.getElementById("tab-btn-imagenes").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("tab-btn-blog").style.display = "flex";
  document.getElementById("open-post-modal-btn").style.display = esLiderOMaster ? "inline-flex" : "none";
  document.getElementById("actividades-leader-actions").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("tab-btn-equipo").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("propuestas-master-view").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("propuestas-member-view").style.display = "block";
  document.getElementById("tab-propuestas-label").textContent = esLiderOMaster ? "Propuestas" : "Proponer Actividad";

  verificarRenovacionSemestralLaSalle();
  cargarLogosHeaderAdmin();
  cargarPerfilTab();
  cargarAvisosSede();
  renderChatSidebar("");
  cargarPropuestas();
  cargarEventosAdmin();
  cargarPostsAdmin();
  if (esLiderOMaster) { renderImagesGrid(); await cargarImagenesSitio(); cargarAnunciosAdmin(); cargarEquipoYBajas(); }
  activarPestana("avisos");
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

// ================= AVISOS Y EVENTOS INTERNOS (CON CUPO Y BAJAS) =================
document.getElementById("open-aviso-modal-btn").addEventListener("click", () => {
  document.getElementById("aviso-form").reset();
  document.getElementById("aviso-id").value = "";
  document.querySelector("#aviso-modal .modal-header h2").textContent = "PUBLICAR AVISO O EVENTO INTERNO";
  document.getElementById("aviso-submit-btn").textContent = "Publicar";
  document.getElementById("aviso-evento-fields").style.display = "none";
  document.getElementById("aviso-status").textContent = "";
  abrirModal("aviso-modal");
});
document.getElementById("close-aviso-modal").addEventListener("click", () => cerrarModal("aviso-modal"));
document.getElementById("aviso-modal").addEventListener("click", (e) => { if (e.target.id === "aviso-modal") cerrarModal("aviso-modal"); });
document.getElementById("aviso-prioridad").addEventListener("change", (e) => {
  document.getElementById("aviso-evento-fields").style.display = e.target.value === "evento_interno" ? "block" : "none";
});

function cargarAvisosSede() {
  const cont = document.getElementById("avisos-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myNombre = currentUserData?.apodo || currentUserData?.nombre || myEmail;
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  let locales = [], nacionales = [];

  function pintarCombinados() {
    const combinados = [
      ...nacionales.map((n) => ({ ...n, _esNacional: true, tipo: n.prioridad || "normal", mensaje: n.texto || "" })),
      ...locales.map((l) => ({ ...l, _esNacional: false }))
    ].filter((av) => !av.archivado || (!av._esNacional && currentUserRole === "master"))
      .sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    if (!combinados.length) { cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">No hay avisos publicados aún.</p>`; return; }

    cont.innerHTML = combinados.map((av) => {
      const enterados = Array.isArray(av.enterados) ? av.enterados : [];
      const yaEnterado = enterados.some((x) => (x.correo || "").toLowerCase() === myEmail);
      const comentarios = Array.isArray(av.comentarios) ? av.comentarios : [];
      const fechaTxt = av.creadoEn ? new Date(av.creadoEn).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";
      const esEventoInterno = !av._esNacional && av.tipo === "evento_interno";
      const participantes = Array.isArray(av.participantes) ? av.participantes : [];
      const yaParticipa = participantes.some((p) => (p.correo || "").toLowerCase() === myEmail);
      const asistieronCount = participantes.filter((p) => p.asistio).length;
      const infoCupo = esEventoInterno ? obtenerEstadoCupo(av.cup
