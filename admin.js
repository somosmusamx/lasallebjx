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
    if (unsubPropuestas) { unsubPropuestas(); unsubPropuestas = null; }
    if (unsubChat) { unsubChat(); unsubChat = null; }
    if (unsubChatMeta) { unsubChatMeta(); unsubChatMeta = null; }
    cerrarVerificadorQR();
    activeChatPartner = null; unreadByPartner = {}; totalUnreadChat = 0; chatMetaInitialized = false;
    document.getElementById("admin-view").style.display = "none";
    document.getElementById("login-view").style.display = "flex";
    return;
  }
  const emailLower = (user.email || "").toLowerCase();
  let profileData = null;
  try { const snap = await getDoc(doc(db, "usuarios", emailLower)); if (snap.exists()) profileData = snap.data(); } catch (e) {}

  if (emailLower === MASTER_EMAIL) {
    currentUserRole = "master";
    currentUserProfile = profileData || { nombre: "Administración MUSA", correo: emailLower, rol: "master", apodo: "MUSA Master", foto: "" };
  } else if (!profileData) {
    await signOut(auth); setStatus("login-status", "Tu cuenta no se encuentra activa en MUSA.", "error"); return;
  } else {
    currentUserRole = profileData.rol === "lider" ? "lider" : "miembro";
    currentUserProfile = profileData;
  }

  document.getElementById("login-view").style.display = "none";
  document.getElementById("admin-view").style.display = "block";
  cargarLogosHeaderAdmin();
  await cargarConfigCredencialCapitulo();
  actualizarTopbarPerfil();
  cargarFormularioPerfil();
  aplicarPermisosUI();
  verificarRenovacionSemestral();

  loadAvisosFromFirestore();
  loadPropuestasFromFirestore();
  await loadChatDirectory();
  iniciarEscuchaNotificacionesChat();

  const tareas = [loadEventsFromFirestore()];
  if (currentUserRole === "master" || currentUserRole === "lider") tareas.push(loadPostsFromFirestore());
  if (currentUserRole === "master") {
    tareas.push(loadImagesFromFirestore(), loadAnunciosFromFirestore(), loadNuevosMiembrosFromFirestore(), loadTeamFromFirestore(), loadBajasFromFirestore(), loadPwdRequestsFromFirestore());
  }
  await Promise.all(tareas);
  actualizarBadgeMenuTotal();
});

// ================= NOTIFICACIONES DEL TELÉFONO / NAVEGADOR =================
const notifBtn = document.getElementById("enable-chat-notif-btn");

function actualizarEstadoBotonNotificaciones() {
  if (!notifBtn) return;
  if (!("Notification" in window)) { notifBtn.style.display = "none"; return; }
  if (Notification.permission === "granted") { notifBtn.textContent = "Notificaciones activadas ✓"; notifBtn.disabled = true; }
  else if (Notification.permission === "denied") { notifBtn.textContent = "Notificaciones bloqueadas en navegador"; notifBtn.disabled = true; }
  else { notifBtn.textContent = "Activar notificaciones en teléfono"; notifBtn.disabled = false; }
}

if (notifBtn) {
  notifBtn.addEventListener("click", async () => {
    if (!("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      actualizarEstadoBotonNotificaciones();
      if (perm === "granted") mostrarNotificacionTelefono("MUSA La Salle Bajío", "Las notificaciones de mensajes están activas.");
    } catch (e) {}
  });
}

function mostrarNotificacionTelefono(titulo, cuerpo) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready.then((reg) => reg.showNotification(titulo, { body: cuerpo, tag: "musa-chat-msg" }))
      .catch(() => new Notification(titulo, { body: cuerpo }));
  } else {
    new Notification(titulo, { body: cuerpo });
  }
}

// ================= CHAT INTERNO (FILTRADO, BUSCADOR Y NOTIFICACIONES) =================
const getChatId = (a, b) => [a.toLowerCase(), b.toLowerCase()].sort().join("__");

async function enviarMensajeChat(destinatarioCorreo, texto, esSistema = false) {
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const target = (destinatarioCorreo || "").toLowerCase();
  if (!myEmail || !target || !texto.trim()) return;
  const myName = currentUserProfile?.apodo || currentUserProfile?.nombre || myEmail;
  const chatId = getChatId(myEmail, target);
  const ahora = Date.now();
  try {
    await addDoc(collection(db, "chats", chatId, "messages"), {
      deCorreo: myEmail, deNombre: myName, paraCorreo: target, texto: texto.trim(), esSistema, creadoEn: ahora
    });
    await setDoc(doc(db, "chats", chatId), {
      participantes: [myEmail, target], ultimoMensaje: texto.trim(), ultimoDe: myEmail,
      ultimoDeNombre: myName, ultimoEn: ahora, unread: { [safeEmailKey(target)]: increment(1) }
    }, { merge: true });
  } catch (err) { console.error("Error chat:", err); }
}

function iniciarEscuchaNotificacionesChat() {
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myKey = safeEmailKey(myEmail);
  if (unsubChatMeta) unsubChatMeta();

  const q = query(collection(db, "chats"), where("participantes", "array-contains", myEmail));
  unsubChatMeta = onSnapshot(q, (snap) => {
    unreadByPartner = {};
    totalUnreadChat = 0;

    snap.forEach((docSnap) => {
      const d = docSnap.data();
      const otros = (d.participantes || []).filter((p) => p.toLowerCase() !== myEmail);
      const partnerEmail = otros[0] ? otros[0].toLowerCase() : "";
      if (!partnerEmail) return;

      const count = Number(d.unread?.[myKey] || 0);
      const estaAbierto = activeChatPartner && activeChatPartner.correo === partnerEmail && document.getElementById("tab-chat").classList.contains("is-active");

      if (count > 0 && estaAbierto && !document.hidden) {
        setDoc(doc(db, "chats", docSnap.id), { unread: { [myKey]: 0 } }, { merge: true }).catch(() => {});
      } else if (count > 0) {
        unreadByPartner[partnerEmail] = count;
        totalUnreadChat += count;

        if (chatMetaInitialized && d.ultimoDe !== myEmail && d.ultimoEn && lastNotifiedMap[docSnap.id] !== d.ultimoEn) {
          lastNotifiedMap[docSnap.id] = d.ultimoEn;
          mostrarNotificacionTelefono("Nuevo mensaje en MUSA", `${d.ultimoDeNombre || "Integrante MUSA"}: ${d.ultimoMensaje || "Te envió un mensaje"}`);
        }
      }
      if (!chatMetaInitialized && d.ultimoEn) lastNotifiedMap[docSnap.id] = d.ultimoEn;
    });

    chatMetaInitialized = true;
    actualizarBadgeMenuTotal();
    renderChatContacts();
  });
}

function renderChatContacts() {
  const listEl = document.getElementById("chat-contacts-list");
  const searchVal = (document.getElementById("chat-search-input")?.value || "").trim().toLowerCase();
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";

  let filtrados = allUsersDirectory.filter((u) => {
    if (searchVal) return u.nombre.toLowerCase().includes(searchVal) || u.correo.toLowerCase().includes(searchVal);
    if (esLiderOMaster) return true;
    return u.rolKey === "master" || u.rolKey === "lider" || (unreadByPartner[u.correo] || 0) > 0;
  });

  filtrados.sort((a, b) => {
    const ua = unreadByPartner[a.correo] || 0, ub = unreadByPartner[b.correo] || 0;
    if (ua !== ub) return ub - ua;
    const rank = { master: 0, lider: 1, miembro: 2 };
    if (rank[a.rolKey] !== rank[b.rolKey]) return rank[a.rolKey] - rank[b.rolKey];
    return a.nombre.localeCompare(b.nombre);
  });

  if (!filtrados.length) {
    listEl.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); padding:0.5rem;">${searchVal ? "No se encontraron integrantes con ese nombre." : "Sin contactos disponibles."}</p>`;
    return;
  }

  listEl.innerHTML = filtrados.map((u) => {
    const unread = unreadByPartner[u.correo] || 0;
    const activeCls = activeChatPartner && activeChatPartner.correo === u.correo ? "is-active" : "";
    return `
      <button type="button" class="chat-contact-btn ${activeCls}" data-correo="${escHtml(u.correo)}">
        <div class="chat-contact-main">
          <span class="user-avatar-sm">${u.foto ? `<img src="${u.foto}" alt="">` : escHtml(u.nombre.charAt(0).toUpperCase())}</span>
          <div><div class="chat-contact-name">${escHtml(u.nombre)}</div><div class="chat-contact-role">${escHtml(u.rol)}</div></div>
        </div>
        ${unread > 0 ? `<span class="chat-unread-badge">${unread}</span>` : ""}
      </button>
    `;
  }).join("");

  listEl.querySelectorAll(".chat-contact-btn").forEach((btn) => btn.addEventListener("click", () => {
    const p = allUsersDirectory.find((x) => x.correo === btn.dataset.correo);
    if (p) abrirConversacionChat(p);
  }));
}

const chatSearchInput = document.getElementById("chat-search-input");
if (chatSearchInput) chatSearchInput.addEventListener("input", renderChatContacts);

async function loadChatDirectory() {
  const listEl = document.getElementById("chat-contacts-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  try {
    const snap = await getDocs(collection(db, "usuarios"));
    allUsersDirectory = [];
    let hasMaster = false;
    snap.forEach((d) => {
      const data = d.data(), correo = (data.correo || d.id).toLowerCase();
      if (correo === MASTER_EMAIL) hasMaster = true;
      if (correo !== myEmail) {
        const rolKey = correo === MASTER_EMAIL ? "master" : (data.rol === "lider" ? "lider" : "miembro");
        allUsersDirectory.push({
          correo, nombre: data.apodo || data.nombre || correo, rolKey,
          rol: rolKey === "master" ? "Administración MUSA" : (rolKey === "lider" ? "Líder MUSA" : "Miembro MUSA"),
          foto: data.foto || ""
        });
      }
    });
    if (!hasMaster && myEmail !== MASTER_EMAIL) {
      allUsersDirectory.unshift({ correo: MASTER_EMAIL, nombre: "Administración MUSA", rolKey: "master", rol: "Cuenta Maestra", foto: "" });
    }
    renderChatContacts();
  } catch (e) { listEl.innerHTML = `<p style="font-size:0.84rem; color:var(--danger); padding:0.5rem;">Error al cargar directorio.</p>`; }
}

function abrirConversacionChat(partner) {
  activeChatPartner = partner;
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const chatId = getChatId(myEmail, partner.correo);

  setDoc(doc(db, "chats", chatId), { unread: { [safeEmailKey(myEmail)]: 0 } }, { merge: true }).catch(() => {});
  renderChatContacts();

  document.getElementById("chat-active-header").textContent = `${partner.nombre} · ${partner.rol}`;
  document.getElementById("chat-send-form").style.display = "flex";
  const box = document.getElementById("chat-messages-box");
  if (unsubChat) unsubChat();

  unsubChat = onSnapshot(collection(db, "chats", chatId, "messages"), (snap) => {
    const msgs = []; snap.forEach((d) => msgs.push({ id: d.id, ...d.data() }));
    msgs.sort((a, b) => (a.creadoEn || 0) - (b.creadoEn || 0));
    if (!msgs.length) {
      box.innerHTML = `<p style="color:var(--text-muted); font-size:0.86rem; margin:auto; text-align:center;">Inicia la conversación con ${escHtml(partner.nombre)}.</p>`; return;
    }
    box.innerHTML = msgs.map((m) => {
      const cls = m.esSistema ? "system" : ((m.deCorreo || "").toLowerCase() === myEmail ? "mine" : "");
      const hora = m.creadoEn ? new Date(m.creadoEn).toLocaleString("es-MX", { dateStyle: "short", timeStyle: "short" }) : "";
      return `<div class="chat-bubble ${cls}"><div class="chat-bubble-meta">${escHtml(m.deNombre || m.deCorreo)} · ${hora}</div><div>${escHtml(m.texto)}</div></div>`;
    }).join("");
    box.scrollTop = box.scrollHeight;
  });
}

document.getElementById("chat-send-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (!activeChatPartner) return;
  const inp = document.getElementById("chat-message-input"), txt = inp.value.trim();
  if (!txt) return; inp.value = "";
  await enviarMensajeChat(activeChatPartner.correo, txt, false);
});

// ================= AVISOS, EVENTOS INTERNOS Y COMENTARIOS =================
const avisoEsEventoChk = document.getElementById("aviso-es-evento");
const avisoEventoFields = document.getElementById("aviso-evento-fields");
if (avisoEsEventoChk) {
  avisoEsEventoChk.addEventListener("change", () => {
    avisoEventoFields.style.display = avisoEsEventoChk.checked ? "block" : "none";
  });
}

document.getElementById("aviso-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (currentUserRole !== "master") return;
  const btn = document.getElementById("aviso-submit-btn"); btn.disabled = true;
  const esEventoInterno = Boolean(avisoEsEventoChk?.checked);
  const cupoRaw = parseInt(document.getElementById("aviso-ev-cupo")?.value || "0", 10);
  try {
    await addDoc(collection(db, "avisos"), {
      titulo: document.getElementById("aviso-titulo").value.trim(),
      prioridad: document.getElementById("aviso-prioridad").value,
      contenido: document.getElementById("aviso-contenido").value.trim(),
      esEventoInterno,
      eventoFecha: esEventoInterno ? document.getElementById("aviso-ev-fecha").value.trim() : "",
      eventoHora: esEventoInterno ? document.getElementById("aviso-ev-hora").value.trim() : "",
      eventoLugar: esEventoInterno ? document.getElementById("aviso-ev-lugar").value.trim() : "",
      cupoMaximo: esEventoInterno && !isNaN(cupoRaw) && cupoRaw > 0 ? cupoRaw : 0,
      inscritosCount: 0,
      inscritosCorreos: [],
      creadoPor: auth.currentUser?.email || MASTER_EMAIL,
      creadoEn: Date.now(), enterados: [], comentarios: []
    });
    document.getElementById("aviso-form").reset();
    if (avisoEventoFields) avisoEventoFields.style.display = "none";
    setStatus("aviso-status", esEventoInterno ? "Evento interno publicado." : "Aviso publicado.", "success");
  } catch (err) { setStatus("aviso-status", "Error al publicar.", "error"); }
  finally { btn.disabled = false; }
});

async function registrarEnEventoInterno(av) {
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const inscritos = Array.isArray(av.inscritosCorreos) ? av.inscritosCorreos : [];
  if (inscritos.includes(myEmail)) return alert("Ya estás registrado en este evento interno.");
  const cupoMax = Number(av.cupoMaximo || 0);
  const actual = Number(av.inscritosCount || inscritos.length || 0);
  if (cupoMax > 0 && actual >= cupoMax) return alert("El cupo de este evento interno ya está lleno.");

  try {
    await addDoc(collection(db, "registros_eventos"), {
      eventoId: `aviso_${av.id}`,
      eventoTitulo: av.titulo || "Evento Interno MUSA",
      esEventoInterno: true,
      nombre: currentUserProfile?.nombre || myEmail,
      correo: myEmail,
      matricula: currentUserProfile?.matricula || "",
      programa: currentUserProfile?.programa || "",
      semestre: currentUserProfile?.semestre || "",
      asistio: false,
      registradoEn: Date.now()
    });
    await updateDoc(doc(db, "avisos", av.id), {
      inscritosCount: increment(1),
      inscritosCorreos: [...inscritos, myEmail]
    });
    alert("¡Registro confirmado! Ya quedaste anotado en la lista del evento interno.");
  } catch (err) { alert("No se pudo completar tu registro."); }
}

async function verInscritosEventoInterno(av) {
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", `aviso_${av.id}`)));
  const rows = []; snap.forEach((d) => rows.push({ _id: d.id, ...d.data() }));
  document.getElementById("reg-modal-title").textContent = `INSCRITOS: ${av.titulo || "EVENTO INTERNO"}`;
  const body = document.getElementById("reg-modal-body");
  body.innerHTML = rows.length ? `
    <div class="table-wrap"><table class="musa-table"><thead><tr><th>Nombre</th><th>Matrícula</th><th>Programa</th><th>Semestre</th><th>Acción</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><strong>${escHtml(r.nombre)}</strong><br><small>${escHtml(r.correo)}</small></td><td>${escHtml(r.matricula || "-")}</td><td>${escHtml(r.programa || "-")}</td><td>${escHtml(r.semestre || "-")}</td><td><button type="button" class="btn danger small del-int-reg-btn" data-reg="${r._id}" data-correo="${escHtml(r.correo)}">Quitar</button></td></tr>`).join("")}
    </tbody></table></div>
  ` : `<p style="color:var(--text-muted);">Aún no hay miembros registrados en este evento interno.</p>`;

  body.querySelectorAll(".del-int-reg-btn").forEach((btn) => btn.addEventListener("click", async () => {
    if (!confirm("¿Eliminar a este miembro de la lista y liberar su lugar?")) return;
    await deleteDoc(doc(db, "registros_eventos", btn.dataset.reg));
    const correosAct = (av.inscritosCorreos || []).filter((c) => c.toLowerCase() !== (btn.dataset.correo || "").toLowerCase());
    await updateDoc(doc(db, "avisos", av.id), { inscritosCount: Math.max(0, Number(av.inscritosCount || 1) - 1), inscritosCorreos: correosAct });
    verInscritosEventoInterno({ ...av, inscritosCount: Math.max(0, Number(av.inscritosCount || 1) - 1), inscritosCorreos: correosAct });
  }));
  document.getElementById("registrations-modal").classList.add("open");
}

function loadAvisosFromFirestore() {
  const container = document.getElementById("avisos-list");
  const isMaster = currentUserRole === "master", myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myName = currentUserProfile?.apodo || currentUserProfile?.nombre || myEmail;
  if (unsubAvisos) unsubAvisos();
  unsubAvisos = onSnapshot(collection(db, "avisos"), (snap) => {
    avisosCache = []; snap.forEach((d) => avisosCache.push({ id: d.id, ...d.data() }));
    avisosCache.sort((a, b) => (b.prioridad === "importante" ? 1 : 0) - (a.prioridad === "importante" ? 1 : 0) || (b.creadoEn || 0) - (a.creadoEn || 0));
    if (!avisosCache.length) { container.innerHTML = `<p style="color:var(--text-muted);">No hay avisos publicados.</p>`; return; }
    container.innerHTML = avisosCache.map((av) => {
      const isImp = av.prioridad === "importante", isEvInt = Boolean(av.esEventoInterno);
      const enterados = Array.isArray(av.enterados) ? av.enterados : [], comentarios = Array.isArray(av.comentarios) ? av.comentarios : [];
      const yaEnt = enterados.some((e) => (e.correo || "").toLowerCase() === myEmail);

      let eventoHtml = "";
      if (isEvInt) {
        const inscritosList = Array.isArray(av.inscritosCorreos) ? av.inscritosCorreos : [];
        const yaInscrito = inscritosList.some((c) => c.toLowerCase() === myEmail);
        const cupoMax = Number(av.cupoMaximo || 0);
        const ocupados = Number(av.inscritosCount || inscritosList.length || 0);
        const disponibles = cupoMax > 0 ? Math.max(0, cupoMax - ocupados) : null;
        const lleno = cupoMax > 0 && disponibles <= 0;
        const cupoBadge = cupoMax > 0
          ? `<span class="cupo-pill ${lleno ? "full" : ""}">${lleno ? "CUPO LLENO" : `${disponibles} lugares disponibles`}</span>`
          : `<span class="cupo-pill">Cupo abierto</span>`;

        eventoHtml = `
          <div class="aviso-event-box">
            <div class="aviso-event-meta">
              ${av.eventoFecha ? `<span><strong>Fecha:</strong> ${escHtml(av.eventoFecha)}</span>` : ""}
              ${av.eventoHora ? `<span><strong>Hora:</strong> ${escHtml(av.eventoHora)}</span>` : ""}
              ${av.eventoLugar ? `<span><strong>Lugar:</strong> ${escHtml(av.eventoLugar)}</span>` : ""}
              ${cupoBadge}
            </div>
            <div class="aviso-event-actions">
              ${yaInscrito
                ? `<span style="font-size:0.84rem; font-weight:700; color:var(--success);">✓ Ya estás registrado</span>`
                : `<button type="button" class="btn success small reg-aviso-ev-btn" data-id="${av.id}" ${lleno ? "disabled" : ""}>${lleno ? "Cupo lleno" : "Registrarme"}</button>`}
              ${isMaster ? `<button type="button" class="btn outline small ver-aviso-ev-btn" data-id="${av.id}">Ver inscritos (${ocupados})</button>` : ""}
            </div>
          </div>
        `;
      }

      return `
        <article class="aviso-card ${isImp ? "is-importante" : ""} ${isEvInt ? "is-evento-interno" : ""}">
          <div class="aviso-head">
            <div>
              ${isEvInt ? `<span class="aviso-badge evento-interno">EVENTO INTERNO</span>` : ""}
              <span class="aviso-badge ${isImp ? "importante" : ""}">${isImp ? "IMPORTANTE" : "AVISO"}</span>
              <span style="font-size:0.78rem; color:var(--text-muted);">${av.creadoEn ? new Date(av.creadoEn).toLocaleString("es-MX") : ""}</span>
              <h3 class="aviso-title">${escHtml(av.titulo)}</h3>
            </div>
            ${isMaster ? `<button type="button" class="btn danger small del-aviso-btn" data-id="${av.id}">Eliminar</button>` : ""}
          </div>
          <div class="aviso-body">${escHtml(av.contenido)}</div>
          ${eventoHtml}
          <div class="aviso-footer">
            <button type="button" class="enterado-btn ${yaEnt ? "is-checked" : ""}" data-id="${av.id}">${yaEnt ? "✓ Enterado" : "Marcar Enterado"} (${enterados.length})</button>
            <div class="enterados-names">${enterados.length ? `<strong>Enterados:</strong> ${escHtml(enterados.map((e) => e.nombre || e.correo).join(", "))}` : "Sin confirmaciones aún."}</div>
          </div>
          <div class="aviso-comments">
            ${comentarios.map((c, idx) => {
              const esMio = (c.correo || "").toLowerCase() === myEmail;
              const puedeEditar = !isMaster && esMio;
              return `
                <div class="aviso-comment-item">
                  <div class="aviso-comment-content">
                    <div class="aviso-comment-meta">${escHtml(c.nombre)} ${c.editado ? `<span style="font-weight:500; opacity:0.7;">(editado)</span>` : ""}</div>
                    <div>${escHtml(c.texto)}</div>
                  </div>
                  <div class="aviso-comment-actions">
                    ${puedeEditar ? `<button type="button" class="comment-mini-btn edit edit-comment-btn" data-av="${av.id}" data-idx="${idx}">Editar</button>` : ""}
                    ${isMaster ? `<button type="button" class="comment-mini-btn del del-comment-btn" data-av="${av.id}" data-idx="${idx}">Eliminar</button>` : ""}
                  </div>
                </div>
              `;
            }).join("")}
            <form class="aviso-comment-form" data-id="${av.id}">
              <input type="text" class="aviso-comment-input" required maxlength="300" placeholder="Escribe un comentario..." />
              <button type="submit" class="btn outline small">Enviar</button>
            </form>
          </div>
        </article>
      `;
    }).join("");

    container.querySelectorAll(".reg-aviso-ev-btn").forEach((btn) => btn.addEventListener("click", () => {
      const av = avisosCache.find((x) => x.id === btn.dataset.id);
      if (av) registrarEnEventoInterno(av);
    }));
    if (isMaster) {
      container.querySelectorAll(".ver-aviso-ev-btn").forEach((btn) => btn.addEventListener("click", () => {
        const av = avisosCache.find((x) => x.id === btn.dataset.id);
        if (av) verInscritosEventoInterno(av);
      }));
    }

    container.querySelectorAll(".enterado-btn").forEach((btn) => btn.addEventListener("click", async () => {
      const av = avisosCache.find((x) => x.id === btn.dataset.id); if (!av) return;
      const list = Array.isArray(av.enterados) ? [...av.enterados] : [];
      const idx = list.findIndex((e) => (e.correo || "").toLowerCase() === myEmail);
      if (idx >= 0) list.splice(idx, 1); else list.push({ correo: myEmail, nombre: myName, fecha: Date.now() });
      await updateDoc(doc(db, "avisos", av.id), { enterados: list });
    }));
    container.querySelectorAll(".aviso-comment-form").forEach((form) => form.addEventListener("submit", async (e) => {
      e.preventDefault(); const av = avisosCache.find((x) => x.id === form.dataset.id);
      const inp = form.querySelector(".aviso-comment-input"), texto = inp.value.trim();
      if (!av || !texto) return;
      const comments = Array.isArray(av.comentarios) ? [...av.comentarios] : [];
      comments.push({ correo: myEmail, nombre: myName, texto, fecha: Date.now() });
      await updateDoc(doc(db, "avisos", av.id), { comentarios: comments });
    }));
    container.querySelectorAll(".edit-comment-btn").forEach((btn) => btn.addEventListener("click", async () => {
      const av = avisosCache.find((x) => x.id === btn.dataset.av), idx = Number(btn.dataset.idx);
      if (!av || !av.comentarios?.[idx]) return;
      const nuevo = prompt("Edita tu comentario:", av.comentarios[idx].texto);
      if (nuevo === null || !nuevo.trim()) return;
      const comments = [...av.comentarios];
      comments[idx] = { ...comments[idx], texto: nuevo.trim(), editado: true };
      await updateDoc(doc(db, "avisos", av.id), { comentarios: comments });
    }));
    if (isMaster) {
      container.querySelectorAll(".del-comment-btn").forEach((btn) => btn.addEventListener("click", async () => {
        if (!confirm("¿Eliminar este comentario?")) return;
        const av = avisosCache.find((x) => x.id === btn.dataset.av), idx = Number(btn.dataset.idx);
        if (!av || !av.comentarios?.[idx]) return;
        const comments = [...av.comentarios]; comments.splice(idx, 1);
        await updateDoc(doc(db, "avisos", av.id), { comentarios: comments });
      }));
      container.querySelectorAll(".del-aviso-btn").forEach((btn) => btn.addEventListener("click", async () => {
        if (confirm("¿Eliminar aviso?")) await deleteDoc(doc(db, "avisos", btn.dataset.id));
      }));
    }
  });
}

// ================= PROPUESTAS =================
function renderPropUpdateBanner(p) {
  if (!p.ultimoCambioTexto) return "";
  const f = p.ultimoCambioFecha ? new Date(p.ultimoCambioFecha).toLocaleString("es-MX") : "";
  return `<div class="prop-update-banner"><strong>Última actualización:</strong> ${escHtml(p.ultimoCambioTexto)} ${f ? `<span style="color:var(--text-muted);">(${f})</span>` : ""}</div>`;
}

function renderPropFlyerBox(p) {
  if (p.estado !== "aceptada_jefatura" && p.estado !== "publicada") return "";
  const editable = p.estado === "aceptada_jefatura";
  return `
    <div class="prop-flyer-box">
      <h4>${editable ? "¡Actividad aceptada en Jefatura! Sube el flyer del evento" : "Flyer asignado a la propuesta"}</h4>
      <p style="font-size:0.82rem; color:var(--text-muted); margin-bottom:0.5rem;">${editable ? "El proponente, los líderes o la administración pueden subir el flyer aquí antes de publicar el evento." : "Flyer utilizado para la publicación del evento."}</p>
      ${p.flyer ? `<img src="${p.flyer}" alt="Flyer" class="prop-flyer-preview">` : `<p style="font-size:0.8rem; color:var(--text-muted); margin-bottom:0.5rem;">Sin flyer cargado aún.</p>`}
      ${editable ? `<div style="display:flex; gap:0.5rem; flex-wrap:wrap;"><label class="btn outline small" style="cursor:pointer;">Subir flyer<input type="file" accept="image/*" class="prop-flyer-file-inp" data-id="${p.id}" style="display:none;" /></label><button type="button" class="btn outline small prop-flyer-url-btn" data-id="${p.id}">Pegar enlace</button></div>` : ""}
    </div>
  `;
}

function bindPropFlyerHandlers(container) {
  container.querySelectorAll(".prop-flyer-file-inp").forEach((inp) => inp.addEventListener("change", async (e) => {
    if (!e.target.files[0]) return;
    try {
      const comp = await compressImage(e.target.files[0], 850, false, 0.72);
      await updateDoc(doc(db, "propuestas", inp.dataset.id), { flyer: comp, actualizadoEn: Date.now() });
    } catch (err) { alert(err.message); }
  }));
  container.querySelectorAll(".prop-flyer-url-btn").forEach((btn) => btn.addEventListener("click", async () => {
    const url = prompt("Pega el enlace directo (https://...) del flyer:");
    if (url && url.trim()) await updateDoc(doc(db, "propuestas", btn.dataset.id), { flyer: url.trim(), actualizadoEn: Date.now() });
  }));
}

function renderStepperHTML(prop) {
  if (prop.estado === "rechazada") {
    const isOwner = (prop.proponenteCorreo || "").toLowerCase() === (auth.currentUser?.email || "").toLowerCase();
    return `<div class="prop-rejected-wrap"><div class="prop-rejected-circle">✕</div><div class="prop-rejected-title">Propuesta rechazada</div><div class="prop-rejected-box"><div class="prop-rejected-motivo">${escHtml(prop.motivoRechazo || "")}</div>${isOwner ? `<button type="button" class="btn edit-prop-btn" data-id="${prop.id}">EDITAR</button>` : ""}</div></div>`;
  }
  const cur = Math.max(0, PROP_STEPS.findIndex((s) => s.key === prop.estado));
  return `<div class="prop-stepper">${PROP_STEPS.map((s, i) => `<div class="prop-step ${i <= cur ? "is-done" : ""}"><div class="prop-circle">${i <= cur ? "✓" : ""}</div><div class="prop-step-label">${s.label}</div></div>`).join("")}</div>`;
}

function obtenerBotonesAccionGestion(p) {
  const b = [], isMaster = currentUserRole === "master";
  if (p.estado === "recibida") b.push(`<button type="button" class="btn success small master-step-btn" data-id="${p.id}" data-next="aceptada_musa">✓ Aceptar MUSA</button>`);
  else if (p.estado === "aceptada_musa") b.push(`<button type="button" class="btn success small master-step-btn" data-id="${p.id}" data-next="enviada_jefatura">→ A Jefatura</button>`);
  else if (p.estado === "enviada_jefatura") b.push(`<button type="button" class="btn success small master-step-btn" data-id="${p.id}" data-next="aceptada_jefatura">✓ Aceptada Jefatura</button>`);
  else if (p.estado === "aceptada_jefatura") {
    b.push(isMaster ? `<button type="button" class="btn small publish-to-event-btn" data-id="${p.id}">★ Publicar y llenar evento</button>` : `<button type="button" class="btn small master-step-btn" data-id="${p.id}" data-next="publicada">★ Publicada</button>`);
  }
  if (p.estado !== "publicada" && p.estado !== "rechazada") b.push(`<button type="button" class="btn danger-solid small master-reject-btn" data-id="${p.id}">✕ Rechazar</button>`);
  return b.join("");
}

function autollenarEventoDesdePropuesta(p) {
  document.getElementById("ev-form").reset();
  document.getElementById("ev-id").value = "";
  document.getElementById("ev-titulo").value = p.nombreDescriptivo || "";
  document.getElementById("ev-fecha").value = p.fechasPropuestas || "";
  document.getElementById("ev-lugar").value = p.lugarRequerido || "";
  document.getElementById("ev-hora").value = "";
  document.getElementById("ev-desc-rapida").value = p.objetivoGeneral || "";
  document.getElementById("ev-info-completa").value = p.descripcionDetallada || "";
  currentEventFlyer = p.flyer || "";
  document.getElementById("ev-flyer-preview").innerHTML = currentEventFlyer ? `<img src="${currentEventFlyer}">` : "Sin flyer seleccionado";
  document.getElementById("ev-flyer-url").value = currentEventFlyer.startsWith("http") ? currentEventFlyer : "";
  document.getElementById("prop-detail-modal").classList.remove("open");
  activarTab("actividades");
  document.getElementById("ev-create-card").open = true;
  setStatus("ev-status", "Datos precargados desde la propuesta. Ajusta la fecha de orden, la hora y publica.", "success");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function actualizarEstadoPropuesta(id, est, mot = "") {
  const prop = propuestasCache.find((x) => x.id === id);
  const actor = currentUserProfile?.apodo || currentUserProfile?.nombre || auth.currentUser?.email || "Coordinación MUSA";
  const labels = { recibida: "RECIBIDA", aceptada_musa: "ACEPTADA POR MUSA", enviada_jefatura: "ENVIADA A JEFATURA", aceptada_jefatura: "ACEPTADA EN JEFATURA", publicada: "PUBLICADA", rechazada: "RECHAZADA" };
  const textoCambio = est === "rechazada" ? `${actor} marcó como RECHAZADA — Motivo: ${mot}` : `${actor} marcó como ${labels[est] || est}`;
  await updateDoc(doc(db, "propuestas", id), {
    estado: est, motivoRechazo: mot, ultimoCambioPor: actor, ultimoCambioTexto: textoCambio, ultimoCambioFecha: Date.now(), actualizadoEn: Date.now()
  });
  if (prop?.proponenteCorreo) {
    let msg = `🔔 TU PROPUESTA TIENE UNA ACTUALIZACIÓN\nPropuesta: ${prop.nombreDescriptivo}\n${textoCambio}`;
    if (est === "aceptada_jefatura") msg += `\n\n📌 Ya puedes subir el flyer en la pestaña de Propuestas (o coordinarte con un líder).`;
    await enviarMensajeChat(prop.proponenteCorreo, msg, true);
  }
}

function abrirModalDetallePropuesta(p) {
  document.getElementById("prop-modal-title").textContent = p.nombreDescriptivo || "PROPUESTA";
  const body = document.getElementById("prop-modal-body");
  body.innerHTML = `
    <div style="margin-bottom:1rem;">${renderStepperHTML(p)}${renderPropUpdateBanner(p)}${renderPropFlyerBox(p)}</div>
    <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:1rem; padding:0.85rem; background:var(--musa-lilac-soft); border-radius:12px;">
      ${obtenerBotonesAccionGestion(p)}
      ${currentUserRole === "master" ? `<button type="button" class="btn danger small" id="modal-del-prop-btn">Eliminar</button>` : ""}
    </div>
    <div class="prop-detail-grid">
      <div class="prop-detail-block"><strong>Proponente</strong>${escHtml(p.proponenteNombre)} (${escHtml(p.proponenteCorreo)})</div>
      <div class="prop-detail-block"><strong>Teléfono</strong>${escHtml(p.telefono || "-")}</div>
      <div class="prop-detail-block"><strong>Tipo / Pilar</strong>${escHtml(p.tipoActividad)} · ${escHtml(p.pilar)}</div>
      <div class="prop-detail-block"><strong>Fechas / Lugar</strong>${escHtml(p.fechasPropuestas)} · ${escHtml(p.lugarRequerido)}</div>
    </div>
    <div class="prop-detail-block"><strong>Objetivo general</strong>${escHtml(p.objetivoGeneral)}</div>
    <div class="prop-detail-block"><strong>Justificación</strong>${escHtml(p.justificacion)}</div>
    <div class="prop-detail-block"><strong>Descripción detallada</strong><div style="white-space:pre-wrap;">${escHtml(p.descripcionDetallada)}</div></div>
    <div class="prop-detail-block"><strong>Recursos / Presupuesto</strong>Humanos: ${escHtml(p.recursosHumanos)} | Materiales: ${escHtml(p.recursosMateriales)} | Presupuesto: ${escHtml(p.presupuesto || "No aplica")}</div>
  `;
  bindPropFlyerHandlers(body);
  body.querySelectorAll(".master-step-btn").forEach((b) => b.addEventListener("click", () => actualizarEstadoPropuesta(b.dataset.id, b.dataset.next)));
  body.querySelectorAll(".publish-to-event-btn").forEach((b) => b.addEventListener("click", async () => { await actualizarEstadoPropuesta(b.dataset.id, "publicada"); autollenarEventoDesdePropuesta(p); }));
  body.querySelectorAll(".master-reject-btn").forEach((b) => b.addEventListener("click", () => { const m = prompt("Motivo del rechazo:"); if (m && m.trim()) actualizarEstadoPropuesta(b.dataset.id, "rechazada", m.trim()); }));
  const delB = document.getElementById("modal-del-prop-btn");
  if (delB) delB.addEventListener("click", async () => { if (confirm("¿Eliminar propuesta?")) { await deleteDoc(doc(db, "propuestas", p.id)); document.getElementById("prop-detail-modal").classList.remove("open"); } });
  document.getElementById("prop-detail-modal").classList.add("open");
}
document.getElementById("close-prop-modal").addEventListener("click", () => document.getElementById("prop-detail-modal").classList.remove("open"));

function cargarPropuestaParaEditar(p) {
  document.getElementById("prop-edit-id").value = p.id;
  document.getElementById("prop-telefono").value = p.telefono || "";
  document.getElementById("prop-nombre").value = p.nombreDescriptivo || "";
  document.getElementById("prop-tipo").value = p.tipoActividad || "";
  document.querySelectorAll(".prop-credito-chk").forEach((c) => { c.checked = Array.isArray(p.creditos) && p.creditos.includes(c.value); });
  document.getElementById("prop-fechas").value = p.fechasPropuestas || "";
  document.getElementById("prop-lugar").value = p.lugarRequerido || "";
  document.getElementById("prop-pilar").value = p.pilar || "";
  document.getElementById("prop-objetivo").value = p.objetivoGeneral || "";
  document.getElementById("prop-justificacion").value = p.justificacion || "";
  document.getElementById("prop-poblacion").value = p.poblacionObjetivo || "";
  document.getElementById("prop-asistentes").value = p.asistentesEsperados || "";
  document.getElementById("prop-descripcion").value = p.descripcionDetallada || "";
  document.getElementById("prop-cronograma").value = p.cronograma || "";
  document.getElementById("prop-rec-humanos").value = p.recursosHumanos || "";
  document.getElementById("prop-rec-materiales").value = p.recursosMateriales || "";
  document.getElementById("prop-presupuesto").value = p.presupuesto || "";
  document.getElementById("prop-indicadores").value = p.indicadores || "";
  document.getElementById("prop-anexos").value = p.anexos || "";
  document.getElementById("prop-form-details").open = true;
  document.getElementById("prop-form-heading").textContent = "EDITAR Y REENVIAR PROPUESTA";
  document.getElementById("prop-submit-btn").textContent = "Guardar y reenviar";
  document.getElementById("prop-cancel-edit-btn").style.display = "inline-flex";
  document.getElementById("prop-form-details").scrollIntoView({ behavior: "smooth" });
}
document.getElementById("prop-cancel-edit-btn").addEventListener("click", () => {
  document.getElementById("prop-form").reset(); document.getElementById("prop-edit-id").value = "";
  document.getElementById("prop-form-heading").textContent = "PROPONER UN EVENTO / ACTIVIDAD";
  document.getElementById("prop-submit-btn").textContent = "Enviar propuesta";
  document.getElementById("prop-cancel-edit-btn").style.display = "none";
});

document.getElementById("prop-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (currentUserRole === "master") return;
  const editId = document.getElementById("prop-edit-id").value, emailLower = (auth.currentUser?.email || "").toLowerCase();
  const data = {
    proponenteNombre: currentUserProfile?.nombre || emailLower, proponenteCorreo: emailLower,
    telefono: document.getElementById("prop-telefono").value.trim(), nombreDescriptivo: document.getElementById("prop-nombre").value.trim(),
    tipoActividad: document.getElementById("prop-tipo").value, creditos: Array.from(document.querySelectorAll(".prop-credito-chk:checked")).map((c) => c.value),
    fechasPropuestas: document.getElementById("prop-fechas").value.trim(), lugarRequerido: document.getElementById("prop-lugar").value.trim(),
    pilar: document.getElementById("prop-pilar").value, objetivoGeneral: document.getElementById("prop-objetivo").value.trim(),
    justificacion: document.getElementById("prop-justificacion").value.trim(), poblacionObjetivo: document.getElementById("prop-poblacion").value.trim(),
    asistentesEsperados: document.getElementById("prop-asistentes").value.trim(), descripcionDetallada: document.getElementById("prop-descripcion").value.trim(),
    cronograma: document.getElementById("prop-cronograma").value.trim(), recursosHumanos: document.getElementById("prop-rec-humanos").value.trim(),
    recursosMateriales: document.getElementById("prop-rec-materiales").value.trim(), presupuesto: document.getElementById("prop-presupuesto").value.trim() || "No aplica",
    indicadores: document.getElementById("prop-indicadores").value.trim(), anexos: document.getElementById("prop-anexos").value.trim(),
    estado: "recibida", motivoRechazo: "", actualizadoEn: Date.now()
  };
  if (editId) await updateDoc(doc(db, "propuestas", editId), data);
  else { data.creadoEn = Date.now(); data.flyer = ""; await addDoc(collection(db, "propuestas"), data); }
  document.getElementById("prop-cancel-edit-btn").click();
  setStatus("prop-status", "Propuesta enviada.", "success");
});

function loadPropuestasFromFirestore() {
  const canManage = currentUserRole === "master" || currentUserRole === "lider";
  const emailLower = (auth.currentUser?.email || "").toLowerCase(), dot = document.getElementById("prop-notif-dot");
  if (unsubPropuestas) unsubPropuestas();
  const ref = canManage ? collection(db, "propuestas") : query(collection(db, "propuestas"), where("proponenteCorreo", "==", emailLower));
  unsubPropuestas = onSnapshot(ref, (snap) => {
    propuestasCache = []; snap.forEach((d) => propuestasCache.push({ id: d.id, ...d.data() }));
    propuestasCache.sort((a, b) => (b.actualizadoEn || 0) - (a.actualizadoEn || 0));

    if (canManage) {
      const pend = propuestasCache.filter((p) => p.estado === "recibida").length;
      dot.textContent = pend; dot.style.display = pend ? "inline-block" : "none"; actualizarBadgeMenuTotal();
      const c = document.getElementById("master-propuestas-list");
      c.innerHTML = propuestasCache.length ? propuestasCache.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header">
            <div><div class="post-meta">${escHtml(p.proponenteNombre)} · ${escHtml(p.pilar)}</div><h3>${escHtml(p.nombreDescriptivo)}</h3></div>
            <div class="post-item-actions"><button type="button" class="btn outline small view-prop-btn" data-id="${p.id}">Ver completa</button>${obtenerBotonesAccionGestion(p)}</div>
          </div>
          ${renderStepperHTML(p)}${renderPropUpdateBanner(p)}${renderPropFlyerBox(p)}
        </div>
      `).join("") : `<p style="color:var(--text-muted);">Sin propuestas.</p>`;
      bindPropFlyerHandlers(c);
      c.querySelectorAll(".view-prop-btn").forEach((b) => b.addEventListener("click", () => { const p = propuestasCache.find((x) => x.id === b.dataset.id); if (p) abrirModalDetallePropuesta(p); }));
      c.querySelectorAll(".master-step-btn").forEach((b) => b.addEventListener("click", () => actualizarEstadoPropuesta(b.dataset.id, b.dataset.next)));
      c.querySelectorAll(".publish-to-event-btn").forEach((b) => b.addEventListener("click", async () => { const p = propuestasCache.find((x) => x.id === b.dataset.id); await actualizarEstadoPropuesta(b.dataset.id, "publicada"); if (p) autollenarEventoDesdePropuesta(p); }));
      c.querySelectorAll(".master-reject-btn").forEach((b) => b.addEventListener("click", () => { const m = prompt("Motivo del rechazo:"); if (m && m.trim()) actualizarEstadoPropuesta(b.dataset.id, "rechazada", m.trim()); }));
    }
    if (currentUserRole !== "master") {
      const mine = propuestasCache.filter((p) => (p.proponenteCorreo || "").toLowerCase() === emailLower);
      const c = document.getElementById("my-propuestas-list");
      c.innerHTML = mine.length ? mine.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header"><div><div class="post-meta">${escHtml(p.tipoActividad)} · ${escHtml(p.pilar)}</div><h3>${escHtml(p.nombreDescriptivo)}</h3></div></div>
          ${renderStepperHTML(p)}${renderPropUpdateBanner(p)}${renderPropFlyerBox(p)}
        </div>
      `).join("") : `<p style="color:var(--text-muted);">Aún no has enviado propuestas.</p>`;
      bindPropFlyerHandlers(c);
      c.querySelectorAll(".edit-prop-btn").forEach((b) => b.addEventListener("click", () => { const p = mine.find((x) => x.id === b.dataset.id); if (p) cargarPropuestaParaEditar(p); }));
    }
  });
}

// ================= EQUIPO MUSA, EXCEL PADRÓN, VERIFICADOR QR Y BAJAS =================
document.getElementById("download-team-csv-btn").addEventListener("click", () => {
  if (!teamCache.length) return alert("No hay miembros registrados para descargar.");
  const headers = ["NOMBRE", "Matrícula", "Carrera (programa académico)", "Semestre", "Correo", "Tiempo en el grupo"];
  const filas = teamCache.map((u) => [
    u.nombre || "", u.matricula || "", u.programa || "", u.semestre || "", u.correo || "", calcularSemestresEnGrupo(u.creadoEn)
  ]);
  descargarCSV("padron_miembros_musa.csv", headers, filas);
});

const openQrVerifyBtn = document.getElementById("open-qr-verify-btn");
const closeQrVerifyBtn = document.getElementById("close-qr-verify-modal");

function cerrarVerificadorQR() {
  const modal = document.getElementById("qr-verify-modal");
  if (modal) modal.classList.remove("open");
  if (qrVerifyScanner) {
    try { qrVerifyScanner.clear(); } catch (e) {}
    qrVerifyScanner = null;
  }
}

if (closeQrVerifyBtn) closeQrVerifyBtn.addEventListener("click", cerrarVerificadorQR);

if (openQrVerifyBtn) {
  openQrVerifyBtn.addEventListener("click", () => {
    document.getElementById("qr-verify-modal").classList.add("open");
    const resBox = document.getElementById("qr-verify-result");
    resBox.className = "verify-result-box";
    resBox.innerHTML = "";

    if (qrVerifyScanner) { try { qrVerifyScanner.clear(); } catch (e) {} }
    qrVerifyScanner = new Html5QrcodeScanner("qr-verify-reader", { fps: 10, qrbox: 220 }, false);
    qrVerifyScanner.render(async (decodedText) => {
      const clean = decodedText.trim();
      const emailBuscado = clean.startsWith("MUSA_VERIFY:") ? clean.replace("MUSA_VERIFY:", "").toLowerCase() : clean.toLowerCase();

      resBox.className = "verify-result-box valid";
      resBox.innerHTML = `<p style="font-weight:700;">Verificando en base de datos oficial...</p>`;

      try {
        let p = null;
        const snapNac = await getDoc(doc(db, "nacional_perfiles", emailBuscado));
        if (snapNac.exists()) p = snapNac.data();
        else {
          const snapUsr = await getDoc(doc(db, "usuarios", emailBuscado));
          if (snapUsr.exists()) p = snapUsr.data();
        }

        if (p) {
          resBox.className = "verify-result-box valid";
          resBox.innerHTML = `
            <span class="pill-tag qr" style="margin-bottom:0.6rem;">✓ CREDENCIAL OFICIAL VERIFICADA</span>
            ${p.foto ? `<img src="${p.foto}" style="width:84px; height:84px; border-radius:50%; object-fit:cover; display:block; margin:0.4rem auto; border:3px solid var(--success);" alt="Foto">` : ""}
            <h3 style="color:var(--musa-deep-purple); font-size:1.15rem;">${escHtml(p.nombre || "")}</h3>
            <p style="font-size:0.86rem; font-weight:700; color:var(--musa-blue);">${escHtml((p.rol || "MIEMBRO").toUpperCase())} · ${escHtml(p.sede || chapterCredConfig.titulo)}</p>
            <p style="font-family:monospace; font-size:1rem; font-weight:800; margin-top:0.35rem; color:var(--text-dark);">${escHtml(p.matriculaMusa || p.matricula || "")}</p>
            <p style="font-size:0.78rem; color:var(--text-muted);">${escHtml(p.correo || emailBuscado)}</p>
          `;
        } else {
          resBox.className = "verify-result-box invalid";
          resBox.innerHTML = `<h3 style="color:var(--danger);">CREDENCIAL NO ENCONTRADA</h3><p style="font-size:0.86rem;">Este código QR no corresponde a un miembro activo registrado en MUSA.</p>`;
        }
      } catch (err) {
        resBox.className = "verify-result-box invalid";
        resBox.innerHTML = `<p style="color:var(--danger); font-weight:700;">Error al consultar la base de datos.</p>`;
      }
    }, () => {});
  });
}

async function loadNuevosMiembrosFromFirestore() {
  const container = document.getElementById("nuevos-miembros-list"), badge = document.getElementById("nuevos-badge-count");
  try {
    const snap = await getDocs(collection(db, "nuevos_miembros"));
    nuevosMiembrosCache = []; snap.forEach((d) => nuevosMiembrosCache.push({ id: d.id, ...d.data() }));
    nuevosMiembrosCache.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
    badge.textContent = nuevosMiembrosCache.length; badge.style.display = nuevosMiembrosCache.length ? "inline-block" : "none";
    actualizarBadgeMenuTotal();
    if (!nuevosMiembrosCache.length) { container.innerHTML = `<p style="color:var(--text-muted);">No hay nuevos miembros pendientes.</p>`; return; }
    container.innerHTML = nuevosMiembrosCache.map((nm) => `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${escHtml(nm.correo)} · WhatsApp: ${escHtml(nm.whatsapp || "-")} · Matrícula: ${escHtml(nm.matricula || "-")}</div>
          <h3>${escHtml(nm.nombre)} ${nm.apodo ? `<small style="font-weight:500; color:var(--text-muted);">(${escHtml(nm.apodo)})</small>` : ""} <span class="pill-tag ${nm.rol === "lider" ? "" : "member"}">${nm.rol === "lider" ? "LÍDER" : "MIEMBRO"}</span></h3>
          <p style="font-size:0.85rem; color:var(--text-muted);">${escHtml(nm.programa || "")} · Semestre ${escHtml(nm.semestre || "-")}</p>
        </div>
        <div class="post-item-actions">
          <button type="button" class="btn success small approve-new-member-btn" data-id="${nm.id}">Enviar Credenciales</button>
          <button type="button" class="btn outline small toggle-new-role-btn" data-id="${nm.id}">A ${nm.rol === "lider" ? "Miembro" : "Líder"}</button>
          <button type="button" class="btn danger small del-new-member-btn" data-id="${nm.id}">Descartar</button>
        </div>
      </div>
    `).join("");
    container.querySelectorAll(".toggle-new-role-btn").forEach((b) => b.addEventListener("click", async () => {
      const nm = nuevosMiembrosCache.find((x) => x.id === b.dataset.id); if (!nm) return;
      await updateDoc(doc(db, "nuevos_miembros", nm.id), { rol: nm.rol === "lider" ? "miembro" : "lider" }); await loadNuevosMiembrosFromFirestore();
    }));
    container.querySelectorAll(".approve-new-member-btn").forEach((b) => b.addEventListener("click", async () => {
      const nm = nuevosMiembrosCache.find((x) => x.id === b.dataset.id); if (!nm || !confirm(`¿Crear cuenta y enviar credenciales a ${nm.nombre}?`)) return;
      b.disabled = true; b.textContent = "Procesando...";
      const correo = (nm.correo || "").trim().toLowerCase(), passwordTemp = generarContrasenaAzar(10);
      try {
        try { await createUserWithEmailAndPassword(secondaryAuth, correo, passwordTemp); await signOut(secondaryAuth); }
        catch (ae) { if (ae.code !== "auth/email-already-in-use") throw ae; }
        const resp = await fetch(CREDENTIALS_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre: nm.nombre, correo, rol: nm.rol === "lider" ? "Líder MUSA" : "Miembro MUSA", password: passwordTemp, panelUrl: window.location.href, whatsappGroupLink: "" }) });
        const json = await resp.json(); if (!json.ok) throw new Error(json.error || "Error al enviar correo");
        await setDoc(doc(db, "usuarios", correo), { nombre: nm.nombre || "", apodo: nm.apodo || "", matricula: nm.matricula || "", programa: nm.programa || "", semestre: nm.semestre || "", whatsapp: nm.whatsapp || "", correo, rol: nm.rol === "lider" ? "lider" : "miembro", foto: "", passwordTemporal: passwordTemp, passwordActual: passwordTemp, passwordEsSistema: true, credencialesEnviadas: true, credencialesEnviadasEn: Date.now(), creadoEn: Date.now() });
        await deleteDoc(doc(db, "nuevos_miembros", nm.id));
        await Promise.all([loadNuevosMiembrosFromFirestore(), loadTeamFromFirestore(), loadChatDirectory()]);
        alert(`Credenciales enviadas a ${nm.nombre}.`);
      } catch (err) { alert(`Error: ${err.message}`); b.disabled = false; b.textContent = "Enviar Credenciales"; }
    }));
    container.querySelectorAll(".del-new-member-btn").forEach((b) => b.addEventListener("click", async () => { if (confirm("¿Descartar solicitud?")) { await deleteDoc(doc(db, "nuevos_miembros", b.dataset.id)); await loadNuevosMiembrosFromFirestore(); } }));
  } catch (e) {}
}

function abrirModalPerfilMiembro(u) {
  const esSistema = u.passwordEsSistema !== false, pwdValor = u.passwordActual || u.passwordTemporal || "No disponible";
  document.getElementById("member-profile-body").innerHTML = `
    <div class="prop-detail-grid">
      <div class="prop-detail-block"><strong>Nombre completo</strong>${escHtml(u.nombre || "-")}</div>
      <div class="prop-detail-block"><strong>Apodo</strong>${escHtml(u.apodo || "-")}</div>
      <div class="prop-detail-block"><strong>Correo</strong>${escHtml(u.correo || "-")}</div>
      <div class="prop-detail-block"><strong>Rol</strong>${u.rol === "lider" ? "Líder MUSA" : "Miembro MUSA"}</div>
      <div class="prop-detail-block"><strong>Matrícula Universitaria / MUSA</strong>${escHtml(u.matricula || "-")} ${u.matriculaMusa ? ` / ${escHtml(u.matriculaMusa)}` : ""}</div>
      <div class="prop-detail-block"><strong>Semestre / Tiempo en MUSA</strong>${escHtml(u.semestre || "-")} · ${calcularSemestresEnGrupo(u.creadoEn)}</div>
      <div class="prop-detail-block"><strong>Programa académico</strong>${escHtml(u.programa || "-")}</div>
      <div class="prop-detail-block"><strong>WhatsApp</strong>${escHtml(u.whatsapp || "-")}</div>
    </div>
    <div class="prop-detail-block" style="background:#fff; border-color:var(--musa-deep-purple);">
      <strong>Contraseña (${esSistema ? "Sistema" : "Personalizada"})</strong>
      <div style="display:flex; align-items:center; justify-content:space-between; gap:0.75rem; margin-top:0.35rem;">
        <code id="member-pwd-display" style="font-size:1rem; font-weight:700; color:var(--musa-deep-purple);">${esSistema ? escHtml(pwdValor) : "••••••••••"}</code>
        ${!esSistema ? `<button type="button" class="btn outline small" id="toggle-member-pwd-btn">Ver</button>` : ""}
      </div>
    </div>
  `;
  if (!esSistema) {
    let vis = false;
    document.getElementById("toggle-member-pwd-btn").addEventListener("click", (e) => { vis = !vis; document.getElementById("member-pwd-display").textContent = vis ? pwdValor : "••••••••••"; e.target.textContent = vis ? "Ocultar" : "Ver"; });
  }
  document.getElementById("member-profile-modal").classList.add("open");
}
document.getElementById("close-member-profile-modal").addEventListener("click", () => document.getElementById("member-profile-modal").classList.remove("open"));

document.getElementById("team-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (currentUserRole !== "master") return;
  const btn = document.getElementById("team-submit-btn"); btn.disabled = true;
  const nombre = document.getElementById("team-nombre").value.trim();
  const apodo = document.getElementById("team-apodo").value.trim();
  const correo = document.getElementById("team-correo").value.trim().toLowerCase();
  const matricula = document.getElementById("team-matricula").value.trim();
  const programa = document.getElementById("team-programa").value.trim();
  const semestre = document.getElementById("team-semestre").value;
  const whatsapp = document.getElementById("team-whatsapp").value.trim();
  const rol = document.getElementById("team-rol").value;
  const whatsappGroupLink = document.getElementById("team-wa-group-link").value.trim();
  const passwordTemp = generarContrasenaAzar(10);

  try {
    await createUserWithEmailAndPassword(secondaryAuth, correo, passwordTemp); await signOut(secondaryAuth);
    await setDoc(doc(db, "usuarios", correo), {
      nombre, apodo, correo, matricula, programa, semestre, whatsapp, rol,
      whatsappGroupLink, foto: "", passwordTemporal: passwordTemp, passwordActual: passwordTemp,
      passwordEsSistema: true, credencialesEnviadas: false, creadoEn: Date.now()
    });
    document.getElementById("team-form").reset();
    await Promise.all([loadTeamFromFirestore(), loadChatDirectory()]);
    setStatus("team-status", "Miembro registrado correctamente.", "success");
  } catch (err) { setStatus("team-status", err.message, "error"); }
  finally { btn.disabled = false; }
});

async function enviarCorreoCredenciales(u) {
  const pwd = u.passwordActual || u.passwordTemporal; if (!pwd || !confirm(`¿Enviar credenciales a ${u.correo}?`)) return;
  const waLink = u.whatsappGroupLink || document.getElementById("team-wa-group-link")?.value.trim() || "";
  try {
    const r = await fetch(CREDENTIALS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre: u.nombre, correo: u.correo, rol: u.rol === "lider" ? "Líder MUSA" : "Miembro MUSA",
        password: pwd, panelUrl: window.location.href, whatsappGroupLink: waLink
      })
    });
    const j = await r.json(); if (!j.ok) throw new Error(j.error);
    await updateDoc(doc(db, "usuarios", u.correo), { credencialesEnviadas: true, credencialesEnviadasEn: Date.now() });
    await loadTeamFromFirestore(); alert("Credenciales enviadas.");
  } catch (e) { alert("Error al enviar correo."); }
}

async function enviarCambioContrasena(correo, solId = null) {
  if (!confirm(`¿Enviar enlace de cambio de contraseña a ${correo}?`)) return;
  try {
    await sendPasswordResetEmail(auth, correo);
    if (solId) { await updateDoc(doc(db, "solicitudes_password", solId), { estado: "atendida", atendidaEn: Date.now() }); await loadPwdRequestsFromFirestore(); }
    alert("Enlace enviado.");
  } catch (e) { alert(e.message); }
}

async function loadTeamFromFirestore() {
  const container = document.getElementById("team-admin-list");
  try {
    const snap = await getDocs(collection(db, "usuarios"));
    teamCache = []; snap.forEach((d) => { const data = d.data(); if ((data.correo || d.id).toLowerCase() !== MASTER_EMAIL) teamCache.push({ id: d.id, ...data }); });
    teamCache.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
    if (!teamCache.length) { container.innerHTML = `<p style="color:var(--text-muted);">Sin miembros registrados.</p>`; return; }
    container.innerHTML = teamCache.map((u) => `
      <div class="post-item">
        <div class="post-item-info">
          <div class="post-meta">${escHtml(u.correo)}${u.semestre ? ` · Semestre ${escHtml(u.semestre)}` : ""} · ${calcularSemestresEnGrupo(u.creadoEn)}${u.credencialesEnviadas ? " · Enviadas ✓" : " · Pendiente"}</div>
          <h3>${escHtml(u.nombre || "Sin nombre")} ${u.apodo ? `<small style="font-weight:500; color:var(--text-muted);">(${escHtml(u.apodo)})</small>` : ""} <span class="pill-tag ${u.rol === "miembro" ? "member" : ""}">${u.rol === "lider" ? "LÍDER" : "MIEMBRO"}</span></h3>
        </div>
        <div class="post-item-actions">
          <button type="button" class="btn small view-profile-btn" data-id="${u.id}">Ver perfil</button>
          <button type="button" class="btn success small send-cred-btn" data-id="${u.id}">Enviar Credenciales</button>
          <button type="button" class="btn warning small send-reset-btn" data-correo="${escHtml(u.correo)}">Cambio Contraseña</button>
          <button type="button" class="btn outline small toggle-role-btn" data-id="${u.id}">A ${u.rol === "lider" ? "Miembro" : "Líder"}</button>
          <button type="button" class="btn danger small del-user-btn" data-id="${u.id}">Dar de baja</button>
        </div>
      </div>
    `).join("");
    container.querySelectorAll(".view-profile-btn").forEach((b) => b.addEventListener("click", () => { const u = teamCache.find((x) => x.id === b.dataset.id); if (u) abrirModalPerfilMiembro(u); }));
    container.querySelectorAll(".send-cred-btn").forEach((b) => b.addEventListener("click", () => { const u = teamCache.find((x) => x.id === b.dataset.id); if (u) enviarCorreoCredenciales(u); }));
    container.querySelectorAll(".send-reset-btn").forEach((b) => b.addEventListener("click", () => enviarCambioContrasena(b.dataset.correo)));
    container.querySelectorAll(".toggle-role-btn").forEach((b) => b.addEventListener("click", async () => { const u = teamCache.find((x) => x.id === b.dataset.id); if (u) { await updateDoc(doc(db, "usuarios", u.id), { rol: u.rol === "lider" ? "miembro" : "lider" }); await Promise.all([loadTeamFromFirestore(), loadChatDirectory()]); } }));
    container.querySelectorAll(".del-user-btn").forEach((b) => b.addEventListener("click", async () => { const u = teamCache.find((x) => x.id === b.dataset.id); if (u && confirm(`¿Mover a ${u.nombre} al historial de bajas?`)) { await addDoc(collection(db, "bajas_musa"), { ...u, fechaBaja: Date.now(), motivo: "Baja administrativa" }); await deleteDoc(doc(db, "usuarios", u.id)); await Promise.all([loadTeamFromFirestore(), loadBajasFromFirestore(), loadChatDirectory()]); } }));
  } catch (e) {}
}

async function loadBajasFromFirestore() {
  const container = document.getElementById("bajas-admin-list");
  try {
    const snap = await getDocs(collection(db, "bajas_musa"));
    bajasCache = []; snap.forEach((d) => bajasCache.push({ id: d.id, ...d.data() }));
    bajasCache.sort((a, b) => (b.fechaBaja || 0) - (a.fechaBaja || 0));
    container.innerHTML = bajasCache.length ? bajasCache.map((b) => `<div class="post-item"><div class="post-item-info"><div class="post-meta">${escHtml(b.correo)} · Baja: ${b.fechaBaja ? new Date(b.fechaBaja).toLocaleDateString("es-MX") : "-"}</div><h3>${escHtml(b.nombre || "Sin nombre")}</h3><p style="font-size:0.84rem; color:var(--text-muted);">${escHtml(b.programa || "")} · Semestre ${escHtml(b.semestre || "-")} · ${escHtml(b.motivo || "")}</p></div></div>`).join("") : `<p style="color:var(--text-muted);">Sin bajas registradas.</p>`;
  } catch (e) {}
}

async function loadPwdRequestsFromFirestore() {
  const card = document.getElementById("pwd-requests-card"), list = document.getElementById("pwd-requests-list");
  try {
    const snap = await getDocs(query(collection(db, "solicitudes_password"), where("estado", "==", "pendiente")));
    pwdRequestsCache = []; snap.forEach((d) => pwdRequestsCache.push({ id: d.id, ...d.data() }));
    actualizarBadgeMenuTotal();
    if (!pwdRequestsCache.length) { card.style.display = "none"; return; }
    card.style.display = "block";
    list.innerHTML = pwdRequestsCache.map((r) => `<div class="post-item is-alert"><div class="post-item-info"><h3>${escHtml(r.correo)}</h3><p style="font-size:0.86rem;">${escHtml(r.motivo || "")}</p></div><div class="post-item-actions"><button type="button" class="btn warning small approve-pwd-btn" data-id="${r.id}" data-correo="${escHtml(r.correo)}">Enviar Cambio</button><button type="button" class="btn danger small dismiss-pwd-btn" data-id="${r.id}">Descartar</button></div></div>`).join("");
    list.querySelectorAll(".approve-pwd-btn").forEach((b) => b.addEventListener("click", () => enviarCambioContrasena(b.dataset.correo, b.dataset.id)));
    list.querySelectorAll(".dismiss-pwd-btn").forEach((b) => b.addEventListener("click", async () => { await updateDoc(doc(db, "solicitudes_password", b.dataset.id), { estado: "descartada" }); await loadPwdRequestsFromFirestore(); }));
  } catch (e) {}
}

// ================= PERFIL, CREDENCIAL DEL CAPÍTULO Y CONFIGURACIÓN =================
async function cargarConfigCredencialCapitulo() {
  try {
    const snap = await getDoc(doc(db, "sitio", "credencial_config"));
    if (snap.exists()) {
      chapterCredConfig = { ...chapterCredConfig, ...snap.data() };
    }
  } catch (e) {}

  const t = document.getElementById("ccs-titulo");
  const e = document.getElementById("ccs-etiqueta");
  const tm = document.getElementById("ccs-tema");
  const l = document.getElementById("ccs-lema");
  if (t) t.value = chapterCredConfig.titulo || "MUSA LA SALLE BAJÍO";
  if (e) e.value = chapterCredConfig.etiqueta || "Grupo Estudiantil";
  if (tm) tm.value = chapterCredConfig.tema || "lila";
  if (l) l.value = chapterCredConfig.lema || "Fraternidad a través del arte";
}

const configCredForm = document.getElementById("config-cred-sede-form");
if (configCredForm) {
  configCredForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (currentUserRole !== "master") return;
    chapterCredConfig = {
      titulo: document.getElementById("ccs-titulo").value.trim() || "MUSA LA SALLE BAJÍO",
      etiqueta: document.getElementById("ccs-etiqueta").value,
      tema: document.getElementById("ccs-tema").value,
      lema: document.getElementById("ccs-lema").value.trim() || "Fraternidad a través del arte"
    };
    try {
      await setDoc(doc(db, "sitio", "credencial_config"), { ...chapterCredConfig, actualizadoEn: Date.now() }, { merge: true });
      renderCredencialCapitulo();
      setStatus("ccs-status", "Estilo de credencial actualizado para todo el capítulo.", "success");
    } catch (err) {
      setStatus("ccs-status", "Error al guardar configuración.", "error");
    }
  });
}

function renderCredencialCapitulo() {
  const cardEl = document.getElementById("credencial-imprimible");
  if (!cardEl || !currentUserProfile) return;

  cardEl.classList.toggle("is-blue", chapterCredConfig.tema === "azul");
  document.getElementById("cred-header-title").textContent = (chapterCredConfig.titulo || "MUSA LA SALLE BAJÍO").toUpperCase();
  document.getElementById("cred-sede").textContent = chapterCredConfig.etiqueta || "Grupo Estudiantil";
  document.getElementById("cred-lema").textContent = (chapterCredConfig.lema || "Fraternidad a través del arte").toUpperCase();

  const nombre = currentUserProfile.nombre || currentUserProfile.apodo || "Integrante MUSA";
  const rolTxt = currentUserRole === "master" ? "CUENTA MAESTRA" : (currentUserRole === "lider" ? "LÍDER MUSA" : "MIEMBRO MUSA");
  const fechaNac = document.getElementById("profile-nacimiento")?.value || currentUserProfile.fechaNacimiento || "";
  const matricula = generarMatriculaMUSA(currentUserRole, fechaNac) || currentUserProfile.matriculaMusa || "COMPLETA TU FECHA";
  const emailLower = (currentUserProfile.correo || auth.currentUser?.email || "").toLowerCase();

  document.getElementById("cred-nombre").textContent = nombre;
  document.getElementById("cred-rol").textContent = rolTxt;
  document.getElementById("cred-matricula").textContent = matricula;

  const fotoBox = document.getElementById("cred-foto");
  fotoBox.innerHTML = currentProfilePhoto ? `<img src="${currentProfilePhoto}" alt="Foto">` : nombre.charAt(0).toUpperCase();

  const qrImg = document.getElementById("cred-qr");
  if (matricula.startsWith("MUSA") && emailLower) {
    qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(`MUSA_VERIFY:${emailLower}`)}`;
    qrImg.style.display = "block";
  } else {
    qrImg.style.display = "none";
  }
}

function updateProfilePhotoPreview(src) {
  currentProfilePhoto = src || "";
  const box = document.getElementById("profile-avatar-preview");
  box.innerHTML = currentProfilePhoto ? `<img src="${currentProfilePhoto}" alt="Foto">` : (currentUserProfile?.apodo || currentUserProfile?.nombre || "M").charAt(0).toUpperCase();
  renderCredencialCapitulo();
}

function cargarFormularioPerfil() {
  document.getElementById("profile-apodo").value = currentUserProfile?.apodo || "";
  const nacInp = document.getElementById("profile-nacimiento");
  if (nacInp) nacInp.value = currentUserProfile?.fechaNacimiento || "";
  document.getElementById("profile-nombre-ro").value = currentUserProfile?.nombre || "";
  document.getElementById("profile-correo-ro").value = currentUserProfile?.correo || auth.currentUser?.email || "";
  document.getElementById("profile-rol-ro").value = currentUserRole === "master" ? "Cuenta Maestra" : (currentUserRole === "lider" ? "Líder MUSA" : "Miembro MUSA");
  updateProfilePhotoPreview(currentUserProfile?.foto || "");
}

const nacInputEl = document.getElementById("profile-nacimiento");
if (nacInputEl) nacInputEl.addEventListener("change", renderCredencialCapitulo);

document.getElementById("profile-photo-file").addEventListener("change", async (e) => { if (e.target.files[0]) updateProfilePhotoPreview(await compressImage(e.target.files[0], 360, false, 0.72)); });
document.getElementById("profile-photo-clear").addEventListener("click", () => updateProfilePhotoPreview(""));

document.getElementById("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const emailLower = (auth.currentUser?.email || "").toLowerCase();
  const apodo = document.getElementById("profile-apodo").value.trim();
  const fechaNacimiento = document.getElementById("profile-nacimiento")?.value || "";
  const matriculaMusa = generarMatriculaMUSA(currentUserRole, fechaNacimiento);

  await setDoc(doc(db, "usuarios", emailLower), {
    apodo, foto: currentProfilePhoto, fechaNacimiento, matriculaMusa, actualizadoEn: Date.now()
  }, { merge: true });

  // Sincronizar también en nacional_perfiles para el Verificador QR Nacional y del Capítulo
  await setDoc(doc(db, "nacional_perfiles", emailLower), {
    correo: emailLower,
    nombre: currentUserProfile?.nombre || apodo || emailLower,
    sede: chapterCredConfig.titulo || "MUSA La Salle Bajío",
    rol: currentUserRole,
    fechaNacimiento,
    matricula: matriculaMusa,
    foto: currentProfilePhoto,
    actualizadoEn: Date.now()
  }, { merge: true }).catch(() => {});

  currentUserProfile = { ...currentUserProfile, apodo, foto: currentProfilePhoto, fechaNacimiento, matriculaMusa };
  actualizarTopbarPerfil();
  renderCredencialCapitulo();
  setStatus("profile-status", matriculaMusa ? `Perfil guardado. Matrícula: ${matriculaMusa}` : "Perfil guardado.", "success");
});

document.getElementById("change-pwd-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const p1 = document.getElementById("new-pwd-1").value, p2 = document.getElementById("new-pwd-2").value;
  if (p1 !== p2) return setStatus("change-pwd-status", "Las contraseñas no coinciden.", "error");
  const btn = document.getElementById("change-pwd-btn"); btn.disabled = true;
  try {
    await updatePassword(auth.currentUser, p1);
    if (currentUserRole !== "master") await updateDoc(doc(db, "usuarios", (auth.currentUser?.email || "").toLowerCase()), { passwordActual: p1, passwordEsSistema: false, actualizadoEn: Date.now() });
    document.getElementById("change-pwd-form").reset(); setStatus("change-pwd-status", "Contraseña actualizada.", "success");
  } catch (err) { setStatus("change-pwd-status", err.code === "auth/requires-recent-login" ? "Cierra sesión y vuelve a entrar para cambiar tu contraseña." : err.message, "error"); }
  finally { btn.disabled = false; }
});

// ================= IMÁGENES, BLOG, EVENTOS Y ANUNCIOS =================
async function loadImagesFromFirestore() {
  currentImages = {};
  try { const snap = await getDoc(doc(db, "sitio", "imagenes")); if (snap.exists()) currentImages = snap.data() || {}; } catch (e) {}
  const grid = document.getElementById("images-grid");
  grid.innerHTML = IMAGE_SLOTS.map((s) => {
    const val = currentImages[s.key] || "";
    return `<div class="img-slot"><div class="img-slot-title">${s.label}</div><div class="img-preview-box ${s.isLogo ? "is-logo" : ""}" id="preview-${s.key}">${val ? `<img src="${val}" alt="${s.label}">` : "Sin imagen"}</div><div class="img-slot-actions"><label class="btn outline small" style="cursor:pointer;">Subir<input type="file" accept="image/*" data-slot="${s.key}" data-logo="${s.isLogo}" class="slot-file-input" style="display:none;" /></label><button type="button" class="btn danger small slot-clear-btn" data-slot="${s.key}">Quitar</button></div><input type="url" class="slot-url-input" data-slot="${s.key}" placeholder="O pega URL (https://...)" value="${val.startsWith("http") ? val : ""}" style="width:100%; padding:0.5rem; border:1px solid var(--musa-lilac); border-radius:8px; font-size:0.82rem;" /></div>`;
  }).join("");
  grid.querySelectorAll(".slot-file-input").forEach((inp) => inp.addEventListener("change", async (e) => {
    if (!e.target.files[0]) return;
    const c = await compressImage(e.target.files[0], inp.dataset.logo === "true" ? 420 : 820, inp.dataset.logo === "true");
    currentImages[inp.dataset.slot] = c; document.getElementById(`preview-${inp.dataset.slot}`).innerHTML = `<img src="${c}">`;
  }));
  grid.querySelectorAll(".slot-url-input").forEach((inp) => inp.addEventListener("input", () => { currentImages[inp.dataset.slot] = inp.value.trim(); document.getElementById(`preview-${inp.dataset.slot}`).innerHTML = inp.value.trim() ? `<img src="${inp.value.trim()}">` : "Sin imagen"; }));
  grid.querySelectorAll(".slot-clear-btn").forEach((b) => b.addEventListener("click", () => { currentImages[b.dataset.slot] = ""; document.getElementById(`preview-${b.dataset.slot}`).innerHTML = "Sin imagen"; }));
}
document.getElementById("save-images-btn").addEventListener("click", async () => {
  if (currentUserRole !== "master") return;
  await setDoc(doc(db, "sitio", "imagenes"), { ...currentImages, actualizadoEn: Date.now() });
  cargarLogosHeaderAdmin(); setStatus("images-status", "Imágenes y logos guardados.", "success");
});

document.getElementById("post-fecha-orden").addEventListener("change", (e) => { const t = formatearFechaES(e.target.value); if (t) document.getElementById("post-fecha").value = t; });
function renderPostImagesGallery() {
  const g = document.getElementById("post-img-gallery"), em = document.getElementById("post-img-empty");
  em.style.display = currentPostImages.length ? "none" : "block";
  g.innerHTML = currentPostImages.map((s, i) => `<div class="post-thumb"><img src="${s}" /><button type="button" class="post-thumb-remove" data-idx="${i}">✕</button></div>`).join("");
  g.querySelectorAll(".post-thumb-remove").forEach((b) => b.addEventListener("click", () => { currentPostImages.splice(Number(b.dataset.idx), 1); renderPostImagesGallery(); }));
}
document.getElementById("post-img-file").addEventListener("change", async (e) => { for (const f of Array.from(e.target.files || [])) currentPostImages.push(await compressImage(f, 720, false, 0.62)); renderPostImagesGallery(); e.target.value = ""; });
document.getElementById("post-img-add-url").addEventListener("click", () => { const u = document.getElementById("post-img-url"); if (u.value.trim()) { currentPostImages.push(u.value.trim()); u.value = ""; renderPostImagesGallery(); } });
document.getElementById("post-img-clear").addEventListener("click", () => { currentPostImages = []; renderPostImagesGallery(); });
document.getElementById("post-form").addEventListener("submit", async (e) => {
  e.preventDefault(); const existingId = document.getElementById("post-id").value;
  const docId = existingId || `post_${Date.now()}`, fechaOrden = document.getElementById("post-fecha-orden").value;
  await setDoc(doc(db, "sitio", docId), { tipo: "post", titulo: document.getElementById("post-titulo").value.trim(), fechaOrden, fecha: document.getElementById("post-fecha").value.trim() || formatearFechaES(fechaOrden), tags: document.getElementById("post-tags").value.split(",").map((t) => t.trim()).filter(Boolean), imagenes: currentPostImages, imagen: currentPostImages[0] || "", resumen: document.getElementById("post-resumen").value.trim(), contenido: document.getElementById("post-contenido").value.trim(), creadoEn: Date.now() });
  document.getElementById("post-form").reset(); document.getElementById("post-id").value = ""; currentPostImages = []; renderPostImagesGallery(); await loadPostsFromFirestore(); setStatus("post-status", "Guardado.", "success");
});
async function loadPostsFromFirestore() {
  const c = document.getElementById("posts-admin-list"), isMaster = currentUserRole === "master";
  const snap = await getDocs(collection(db, "sitio"));
  postsCache = []; snap.forEach((d) => { const data = d.data(); if (d.id.startsWith("post_") || data.tipo === "post") postsCache.push({ id: d.id, ...data }); });
  postsCache.sort((a, b) => (b.fechaOrden || "").localeCompare(a.fechaOrden || ""));
  c.innerHTML = postsCache.length ? postsCache.map((p) => `<div class="post-item"><div class="post-item-info"><div class="post-meta">${escHtml(p.fecha)}</div><h3>${escHtml(p.titulo)}</h3></div><div class="post-item-actions"><a href="post?id=${encodeURIComponent(p.id)}" target="_blank" class="btn outline small">Ver ↗</a>${isMaster ? `<button type="button" class="btn danger small del-post-btn" data-id="${p.id}">Eliminar</button>` : ""}</div></div>`).join("") : `<p style="color:var(--text-muted);">Sin publicaciones.</p>`;
  if (isMaster) c.querySelectorAll(".del-post-btn").forEach((b) => b.addEventListener("click", async () => { if (confirm("¿Eliminar?")) { await deleteDoc(doc(db, "sitio", b.dataset.id)); await loadPostsFromFirestore(); } }));
}

const panelesListEl = document.getElementById("ev-paneles-list"), programaListEl = document.getElementById("ev-programa-list");
document.getElementById("add-panel-btn").addEventListener("click", () => { const d = document.createElement("div"); d.className = "builder-item panel-builder-row"; d.innerHTML = `<div class="builder-item-top"><span>Panel</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div><input type="text" class="panel-titulo-inp" placeholder="Título" style="margin-bottom:0.5rem;" /><textarea class="panel-contenido-inp" rows="2" placeholder="Contenido"></textarea>`; panelesListEl.appendChild(d); });
document.getElementById("add-prog-act-btn").addEventListener("click", () => { const d = document.createElement("div"); d.className = "builder-item prog-builder-row"; d.dataset.tipo = "actividad"; d.innerHTML = `<div class="builder-item-top"><span>Actividad</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div><div class="form-row-3"><input type="text" class="prog-hora-inp" placeholder="Hora" /><input type="text" class="prog-act-inp" placeholder="Actividad" /><input type="text" class="prog-imp-inp" placeholder="Imparte" /></div>`; programaListEl.appendChild(d); });
document.getElementById("add-prog-break-btn").addEventListener("click", () => { const d = document.createElement("div"); d.className = "builder-item prog-builder-row"; d.dataset.tipo = "descanso"; d.innerHTML = `<div class="builder-item-top"><span>Descanso</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div><input type="text" class="prog-break-inp" value="Descanso" />`; programaListEl.appendChild(d); });

document.getElementById("ev-fecha-orden").addEventListener("change", (e) => { const t = formatearFechaES(e.target.value); if (t) document.getElementById("ev-fecha").value = t; });
document.getElementById("ev-flyer-file").addEventListener("change", async (e) => { if (e.target.files[0]) { currentEventFlyer = await compressImage(e.target.files[0], 850, false, 0.72); document.getElementById("ev-flyer-preview").innerHTML = `<img src="${currentEventFlyer}">`; } });
document.getElementById("ev-flyer-url").addEventListener("input", (e) => { currentEventFlyer = e.target.value.trim(); document.getElementById("ev-flyer-preview").innerHTML = currentEventFlyer ? `<img src="${currentEventFlyer}">` : "Sin flyer"; });
document.getElementById("ev-flyer-clear").addEventListener("click", () => { currentEventFlyer = ""; document.getElementById("ev-flyer-preview").innerHTML = "Sin flyer"; });

document.getElementById("ev-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (currentUserRole !== "master") return;
  const docId = document.getElementById("ev-id").value || `ev_${Date.now()}`, fechaOrden = document.getElementById("ev-fecha-orden").value;
  const cupoRaw = parseInt(document.getElementById("ev-cupo-max")?.value || "0", 10);
  const existingEv = eventsCache.find((x) => x.id === docId);
  const panelesInfo = Array.from(panelesListEl.querySelectorAll(".panel-builder-row")).map((r) => ({ titulo: r.querySelector(".panel-titulo-inp").value.trim(), contenido: r.querySelector(".panel-contenido-inp").value.trim() })).filter((x) => x.titulo || x.contenido);
  const programaEvento = Array.from(programaListEl.querySelectorAll(".prog-builder-row")).map((r) => r.dataset.tipo === "descanso" ? { tipo: "descanso", texto: r.querySelector(".prog-break-inp").value.trim() } : { tipo: "actividad", hora: r.querySelector(".prog-hora-inp").value.trim(), actividad: r.querySelector(".prog-act-inp").value.trim(), imparte: r.querySelector(".prog-imp-inp").value.trim() });
  await setDoc(doc(db, "eventos", docId), {
    titulo: document.getElementById("ev-titulo").value.trim(), fechaOrden, fecha: document.getElementById("ev-fecha").value.trim() || formatearFechaES(fechaOrden),
    hora: document.getElementById("ev-hora").value.trim(), lugar: document.getElementById("ev-lugar").value.trim(),
    colorFondo: document.getElementById("ev-color-fondo").value, colorAcento: document.getElementById("ev-color-acento").value,
    habilitarRegistro: document.getElementById("ev-registro").value === "true", destacar: document.getElementById("ev-destacar").checked,
    requiereQR: document.getElementById("ev-requiere-qr").checked,
    cupoMaximo: !isNaN(cupoRaw) && cupoRaw > 0 ? cupoRaw : 0,
    inscritosCount: existingEv?.inscritosCount || 0,
    flyer: currentEventFlyer,
    descripcionRapida: document.getElementById("ev-desc-rapida").value.trim(), infoCompleta: document.getElementById("ev-info-completa").value.trim(),
    panelesInfo, programaEvento, preguntasExtra: (document.getElementById("ev-preguntas-extra").value || "").split("\n").map((q) => q.trim()).filter(Boolean), creadoEn: existingEv?.creadoEn || Date.now()
  });
  document.getElementById("ev-form").reset(); document.getElementById("ev-id").value = ""; panelesListEl.innerHTML = ""; programaListEl.innerHTML = ""; currentEventFlyer = "";
  await loadEventsFromFirestore(); setStatus("ev-status", "Actividad guardada.", "success");
});

function renderTablaInscritos() {
  const body = document.getElementById("reg-modal-body");
  const blq = Boolean(activeModalEvent?.requiereQR) && currentUserRole !== "master";
  const isMaster = currentUserRole === "master";
  body.innerHTML = activeModalRows.length ? `
    <div style="margin-bottom:1rem; display:flex; gap:0.5rem; flex-wrap:wrap;">
      <button type="button" class="btn success small" id="modal-open-scanner-btn">Escanear QR</button>
      <button type="button" class="btn small" id="modal-download-csv-btn">Descargar Excel (.csv)</button>
    </div>
    <div class="table-wrap"><table class="musa-table"><thead><tr><th>Asistió</th><th>Nombre</th><th>Matrícula</th><th>Programa</th>${isMaster ? "<th>Baja</th>" : ""}</tr></thead><tbody>
      ${activeModalRows.map((r) => `
        <tr>
          <td><input type="checkbox" class="att-checkbox" data-reg-id="${r._id}" ${r.asistio ? "checked" : ""} ${blq ? "disabled" : ""} /></td>
          <td><strong>${escHtml(r.nombre)}</strong><br><small>${escHtml(r.correo)}</small></td>
          <td>${escHtml(r.matricula)}</td>
          <td>${escHtml(r.programa)} (${escHtml(r.semestre)}°)</td>
          ${isMaster ? `<td><button type="button" class="btn danger small del-reg-btn" data-reg-id="${r._id}">Eliminar</button></td>` : ""}
        </tr>
      `).join("")}
    </tbody></table></div>
  ` : `<p>Sin inscritos.</p>`;

  if (!blq) {
    body.querySelectorAll(".att-checkbox").forEach((c) => c.addEventListener("change", () => updateDoc(doc(db, "registros_eventos", c.dataset.regId), { asistio: c.checked, horaAsistencia: c.checked ? Date.now() : null })));
  }
  if (isMaster) {
    body.querySelectorAll(".del-reg-btn").forEach((b) => b.addEventListener("click", async () => {
      if (!confirm("¿Eliminar este registro y liberar su lugar en el evento?")) return;
      await deleteDoc(doc(db, "registros_eventos", b.dataset.regId));
      activeModalRows = activeModalRows.filter((x) => x._id !== b.dataset.regId);
      if (activeModalEvent) {
        const nuevoCont = Math.max(0, activeModalRows.length);
        await updateDoc(doc(db, "eventos", activeModalEvent.id), { inscritosCount: nuevoCont });
        activeModalEvent.inscritosCount = nuevoCont;
        await loadEventsFromFirestore();
      }
      renderTablaInscritos();
    }));
  }
  const csvBtn = document.getElementById("modal-download-csv-btn");
  if (csvBtn) csvBtn.addEventListener("click", () => {
    const pregs = Array.isArray(activeModalEvent?.preguntasExtra) ? activeModalEvent.preguntasExtra : [];
    const headers = ["Nombre", "Correo", "Matrícula", "Programa", "Semestre", "Asistencia", ...pregs];
    const filas = activeModalRows.map((r) => [r.nombre || "", r.correo || "", r.matricula || "", r.programa || "", r.semestre || "", r.asistio ? "ASISTIÓ" : "NO ASISTIÓ", ...pregs.map((q) => r.respuestasExtra?.[q] || "")]);
    descargarCSV(`inscritos_${(activeModalEvent?.titulo || "evento").toLowerCase().replace(/[^a-z0-9]+/g, "_")}.csv`, headers, filas);
  });
  const scanBtn = document.getElementById("modal-open-scanner-btn");
  if (scanBtn) scanBtn.addEventListener("click", async () => {
    document.getElementById("scanner-modal").classList.add("open");
    if (!html5QrCode) html5QrCode = new Html5Qrcode("qr-reader");
    await html5QrCode.start({ facingMode: "environment" }, { fps: 10, qrbox: 240 }, async (txt) => {
      if (scannerPaused) return; scannerPaused = true;
      const id = txt.startsWith("MUSA|") ? txt.split("|")[2] : txt.trim();
      const asis = activeModalRows.find((r) => r._id === id);
      if (asis) { await updateDoc(doc(db, "registros_eventos", id), { asistio: true, horaAsistencia: Date.now() }); document.getElementById("scan-result-title").textContent = "✓ ASISTENCIA REGISTRADA"; document.getElementById("scan-result-info").innerHTML = `<div>${escHtml(asis.nombre)}</div>`; document.getElementById("scan-result-card").style.display = "block"; }
    }, () => {}).catch(() => {});
  });
}

async function abrirModalInscritos(evId) {
  activeModalEvent = eventsCache.find((x) => x.id === evId);
  document.getElementById("reg-modal-title").textContent = `INSCRITOS: ${activeModalEvent?.titulo || ""}`;
  document.getElementById("registrations-modal").classList.add("open");
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", evId)));
  activeModalRows = []; snap.forEach((d) => activeModalRows.push({ _id: d.id, ...d.data() }));
  renderTablaInscritos();
}
document.getElementById("close-reg-modal").addEventListener("click", () => document.getElementById("registrations-modal").classList.remove("open"));
document.getElementById("close-scanner-modal").addEventListener("click", async () => { document.getElementById("scanner-modal").classList.remove("open"); if (html5QrCode?.isScanning) await html5QrCode.stop().catch(() => {}); });
document.getElementById("scan-next-btn").addEventListener("click", () => { document.getElementById("scan-result-card").style.display = "none"; scannerPaused = false; });

async function loadEventsFromFirestore() {
  const c = document.getElementById("events-admin-list"), isMaster = currentUserRole === "master";
  const snap = await getDocs(collection(db, "eventos"));
  eventsCache = []; snap.forEach((d) => eventsCache.push({ id: d.id, ...d.data() }));
  eventsCache.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));
  c.innerHTML = eventsCache.length ? eventsCache.map((ev) => {
    const cupoMax = Number(ev.cupoMaximo || 0);
    const ocupados = Number(ev.inscritosCount || 0);
    const disp = cupoMax > 0 ? Math.max(0, cupoMax - ocupados) : null;
    const cupoTxt = cupoMax > 0 ? (disp <= 0 ? " · CUPO LLENO" : ` · ${disp} lugares disponibles`) : "";
    return `<div class="post-item"><div class="post-item-info"><div class="post-meta">${escHtml(ev.fecha)} · ${escHtml(ev.lugar)}${escHtml(cupoTxt)}</div><h3>${escHtml(ev.titulo)} ${ev.destacar ? `<span class="pill-tag">DESTACADO</span>` : ""}</h3></div><div class="post-item-actions"><a href="evento?id=${encodeURIComponent(ev.id)}" target="_blank" class="btn outline small">Micrositio ↗</a><button type="button" class="btn small view-reg-btn" data-id="${ev.id}">Asistencia / QR</button>${isMaster ? `<button type="button" class="btn danger small del-ev-btn" data-id="${ev.id}">Eliminar</button>` : ""}</div></div>`;
  }).join("") : `<p style="color:var(--text-muted);">Sin actividades.</p>`;
  c.querySelectorAll(".view-reg-btn").forEach((b) => b.addEventListener("click", () => abrirModalInscritos(b.dataset.id)));
  if (isMaster) c.querySelectorAll(".del-ev-btn").forEach((b) => b.addEventListener("click", async () => { if (confirm("¿Eliminar actividad?")) { await deleteDoc(doc(db, "eventos", b.dataset.id)); await loadEventsFromFirestore(); } }));
}

const anBtnChk = document.getElementById("anuncio-mostrar-btn"), anBtnFields = document.getElementById("anuncio-btn-fields");
anBtnChk.addEventListener("change", () => { anBtnFields.style.display = anBtnChk.checked ? "grid" : "none"; });
document.getElementById("anuncio-img-file").addEventListener("change", async (e) => { if (e.target.files[0]) { currentAnuncioImg = await compressImage(e.target.files[0], 820, false, 0.72); document.getElementById("anuncio-img-preview").innerHTML = `<img src="${currentAnuncioImg}">`; } });
document.getElementById("anuncio-img-url").addEventListener("input", (e) => { currentAnuncioImg = e.target.value.trim(); document.getElementById("anuncio-img-preview").innerHTML = currentAnuncioImg ? `<img src="${currentAnuncioImg}">` : "Sin imagen"; });
document.getElementById("anuncio-img-clear").addEventListener("click", () => { currentAnuncioImg = ""; document.getElementById("anuncio-img-preview").innerHTML = "Sin imagen"; });
document.getElementById("anuncio-form").addEventListener("submit", async (e) => {
  e.preventDefault(); if (currentUserRole !== "master") return;
  const docId = document.getElementById("anuncio-id").value || `anuncio_${Date.now()}`, mb = anBtnChk.checked;
  await setDoc(doc(db, "sitio", docId), { tipo: "anuncio", titulo: document.getElementById("anuncio-titulo").value.trim(), descripcion: document.getElementById("anuncio-desc").value.trim(), imagen: currentAnuncioImg, mostrarBoton: mb, botonTexto: mb ? document.getElementById("anuncio-btn-texto").value.trim() : "", botonLink: mb ? document.getElementById("anuncio-btn-link").value.trim() : "", creadoEn: Date.now() });
  document.getElementById("anuncio-form").reset(); currentAnuncioImg = ""; document.getElementById("anuncio-img-preview").innerHTML = "Sin imagen"; anBtnFields.style.display = "none";
  await loadAnunciosFromFirestore(); setStatus("anuncio-status", "Anuncio guardado.", "success");
});
async function loadAnunciosFromFirestore() {
  const c = document.getElementById("anuncios-admin-list"), snap = await getDocs(collection(db, "sitio"));
  anunciosCache = []; snap.forEach((d) => { const data = d.data(); if (d.id.startsWith("anuncio_") || data.tipo === "anuncio") anunciosCache.push({ id: d.id, ...data }); });
  c.innerHTML = anunciosCache.length ? anunciosCache.map((a) => `<div class="post-item"><div class="post-item-info"><h3>${escHtml(a.titulo)}</h3><p style="font-size:0.86rem;">${escHtml(a.descripcion)}</p></div><div class="post-item-actions"><button type="button" class="btn danger small del-an-btn" data-id="${a.id}">Eliminar</button></div></div>`).join("") : `<p style="color:var(--text-muted);">Sin anuncios.</p>`;
  c.querySelectorAll(".del-an-btn").forEach((b) => b.addEventListener("click", async () => { if (confirm("¿Eliminar anuncio?")) { await deleteDoc(doc(db, "sitio", b.dataset.id)); await loadAnunciosFromFirestore(); } }));
}
