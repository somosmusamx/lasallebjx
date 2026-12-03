import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, updateDoc, deleteDoc,
  collection, getDocs, addDoc, query, orderBy, onSnapshot
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, ORG_CONFIG } from "./config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const secondaryApp = initializeApp(firebaseConfig, "SecondaryAuthApp");
const secondaryAuth = getAuth(secondaryApp);

const MASTER_EMAIL = (ORG_CONFIG?.masterEmail || "lasallebjx@somosmusa.com.mx").toLowerCase();
const CREDENTIALS_API_URL = ORG_CONFIG?.credentialsApiUrl || "https://api.somosmusa.com.mx/enviar_credenciales.php";

let currentUserDocId = null;
let currentUserData = null;
let currentUserRole = "miembro";
let allUsersCache = [];
let allEventsCache = [];
let activeChatRoomId = null;
let unsubscribeChat = null;
let currentRegistradosEventId = null;
let currentRegistradosEventTitle = "";
let currentRegistradosList = [];
let miembroAsistenciaList = [];
let qrScanner = null;
let qrScanMode = "lider";

let perfilFotoBase64 = "";
let blogImagenSubidaBase64 = "";
let imgsSubidasBase64 = {
  logoHeaderMusa: "",
  logoGrupos: "",
  fotoPortada: "",
  fotoQuienes: "",
  fotoEnfermeria: "",
  fotoEje1: "",
  fotoEje2: "",
  fotoEje3: ""
};

function generarPassword(length = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  let pass = "";
  for (let i = 0; i < length; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
  return pass;
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function leerImagenComprimida(file, maxDim = 640, quality = 0.78, callback) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const mime = file.type === "image/png" ? "image/png" : "image/jpeg";
      callback(canvas.toDataURL(mime, quality));
    };
    img.src = ev.target.result;
  };
  reader.readAsDataURL(file);
}

// MENÚ DESPLEGABLE
const adminMenuDropdown = document.getElementById("admin-menu-dropdown");
document.getElementById("admin-menu-trigger").addEventListener("click", (e) => {
  e.stopPropagation();
  adminMenuDropdown.classList.toggle("open");
});
document.addEventListener("click", (e) => {
  if (!adminMenuDropdown.contains(e.target)) adminMenuDropdown.classList.remove("open");
});

document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tabName = btn.getAttribute("data-tab");
    document.querySelectorAll(".panel-section").forEach((sec) => sec.classList.remove("is-active"));
    document.getElementById(`tab-${tabName}`).classList.add("is-active");
    document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((b) => b.classList.toggle("is-active", b === btn));
    adminMenuDropdown.classList.remove("open");
  });
});

// MODAL OLVIDÉ CONTRASEÑA
const forgotModal = document.getElementById("forgot-pass-modal");
document.getElementById("open-forgot-pass-btn").addEventListener("click", () => forgotModal.classList.add("open"));
document.getElementById("close-forgot-pass-btn").addEventListener("click", () => forgotModal.classList.remove("open"));
forgotModal.addEventListener("click", (e) => { if (e.target === forgotModal) forgotModal.classList.remove("open"); });

document.getElementById("forgot-pass-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("fp-status");
  const btn = document.getElementById("fp-submit-btn");
  btn.disabled = true;
  statusEl.textContent = "Enviando solicitud...";
  statusEl.className = "status-msg";
  try {
    await addDoc(collection(db, "solicitudes_password"), {
      nombre: document.getElementById("fp-nombre").value.trim(),
      correo: document.getElementById("fp-correo").value.trim().toLowerCase(),
      estado: "pendiente",
      solicitadoEn: Date.now()
    });
    statusEl.textContent = "¡Solicitud enviada! Un líder te hará llegar tu nueva contraseña.";
    statusEl.className = "status-msg ok";
    e.target.reset();
  } catch (err) {
    statusEl.textContent = "No se pudo enviar la solicitud.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

// MODAL VER PERFIL DE INTEGRANTE
window.verPerfilIntegrante = (userId) => {
  const u = allUsersCache.find((x) => x.id === userId);
  if (!u) return;
  const nombre = u.nombre || u.apodo || u.correo;
  const inicial = nombre.charAt(0).toUpperCase();
  document.getElementById("member-profile-content").innerHTML = `
    <div style="text-align:center; margin-bottom:1rem;">
      <div class="sede-id-avatar" style="margin:0 auto 0.6rem;">
        ${u.foto ? `<img src="${escHtml(u.foto)}" alt="Foto">` : escHtml(inicial)}
      </div>
      <h4 style="color:var(--musa-deep-purple); font-size:1.15rem;">${escHtml(nombre)}</h4>
      <span class="aviso-badge">${escHtml((u.rol || "miembro").toUpperCase())}</span>
    </div>
    <p><strong>Correo:</strong> ${escHtml(u.correo || "-")}</p>
    <p><strong>Matrícula:</strong> ${escHtml(u.matricula || "-")}</p>
    <p><strong>Carrera:</strong> ${escHtml(u.carrera || "-")}</p>
    <p><strong>Semestre:</strong> ${escHtml(u.semestre || "-")}</p>
  `;
  document.getElementById("member-profile-modal").classList.add("open");
};

window.cerrarPerfilIntegrante = () => {
  document.getElementById("member-profile-modal").classList.remove("open");
};

// LOGIN / LOGOUT
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("login-status");
  const btn = document.getElementById("login-btn");
  btn.disabled = true;
  statusEl.textContent = "Verificando credenciales...";
  statusEl.className = "status-msg";
  try {
    await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value);
  } catch (err) {
    statusEl.textContent = "Correo o contraseña incorrectos.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  if (unsubscribeChat) unsubscribeChat();
  signOut(auth);
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    document.getElementById("login-view").style.display = "flex";
    document.getElementById("admin-view").style.display = "none";
    return;
  }

  const email = (user.email || "").toLowerCase();
  const usersSnap = await getDocs(collection(db, "usuarios"));
  allUsersCache = [];
  currentUserDocId = null;
  currentUserData = null;

  usersSnap.forEach((docSnap) => {
    const d = docSnap.data();
    const row = { id: docSnap.id, ...d };
    allUsersCache.push(row);
    if ((d.correo || "").toLowerCase() === email) {
      currentUserDocId = docSnap.id;
      currentUserData = row;
    }
  });

  if (email === MASTER_EMAIL) {
    currentUserRole = "master";
    if (!currentUserData) {
      currentUserData = { nombre: "Administración MUSA", apodo: "MUSA - Admin", correo: email, rol: "master" };
    }
  } else {
    currentUserRole = (currentUserData?.rol || "miembro").toLowerCase();
  }

  perfilFotoBase64 = currentUserData?.foto || "";

  document.getElementById("login-view").style.display = "none";
  document.getElementById("admin-view").style.display = "block";
  document.getElementById("topbar-user-name").textContent = currentUserData?.apodo || currentUserData?.nombre || email;
  document.getElementById("topbar-role-badge").textContent = currentUserRole.toUpperCase();

  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  document.getElementById("nav-btn-asistencia-miembro").style.display = !esLiderOMaster ? "flex" : "none";
  document.getElementById("aviso-form-wrap").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("nav-btn-eventos").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("nav-btn-equipo").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("nav-btn-sitio").style.display = esLiderOMaster ? "flex" : "none";

  cargarPerfil();
  cargarAvisosNacionalesEnSede();
  cargarAvisos();
  cargarPropuestas();
  renderChatSidebar("");

  if (!esLiderOMaster) {
    await cargarEventosParaMiembro();
  } else {
    cargarEventosAdmin();
    cargarPadronYSolicitudes();
    cargarBlogAdmin();
    cargarSitioTextosYImagenes();
  }
});

// ================= AVISOS DE DIRECCIÓN NACIONAL (FILTRADOS POR ROL) =================
function cargarAvisosNacionalesEnSede() {
  const cont = document.getElementById("nacional-avisos-sede-list");
  if (!cont) return;
  onSnapshot(collection(db, "nacional_avisos"), (snap) => {
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    const filtrados = lista.filter((av) => {
      const aud = av.audiencia || "ambos";
      if (aud === "ambos") return true;
      if (aud === "lideres") return currentUserRole === "master" || currentUserRole === "lider";
      if (aud === "miembros") return currentUserRole === "miembro" || currentUserRole === "master";
      return true;
    });

    cont.innerHTML = filtrados.length
      ? filtrados.map((av) => `
          <div class="aviso-card ${av.prioridad === "importante" ? "is-importante" : ""}">
            <div class="aviso-head">
              <div>
                <span class="aviso-badge ${av.prioridad === "importante" ? "importante" : ""}">RED NACIONAL</span>
                <h3 class="aviso-title">${escHtml(av.titulo)}</h3>
              </div>
            </div>
            <div class="aviso-body">${escHtml(av.texto)}</div>
          </div>`).join("")
      : `<p style="color:var(--text-muted); font-size:0.88rem;">Sin avisos nacionales dirigidos a tu rol por ahora.</p>`;
  }, () => {
    cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.88rem;">No se pudieron cargar los avisos nacionales.</p>`;
  });
}

// ================= 1. AVISOS LOCALES =================
function cargarAvisos() {
  const cont = document.getElementById("avisos-list");
  onSnapshot(collection(db, "avisos"), (snap) => {
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    if (!lista.length) {
      cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">No hay avisos publicados aún.</p>`;
      return;
    }
    const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
    cont.innerHTML = lista.map((av) => {
      const fechaTxt = av.creadoEn ? new Date(av.creadoEn).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";
      return `
        <div class="aviso-card ${av.tipo === "importante" ? "is-importante" : ""}">
          <div class="aviso-head">
            <div>
              <span class="aviso-badge ${av.tipo === "importante" ? "importante" : ""}">${av.tipo === "importante" ? "Importante" : "Aviso"}</span>
              <h3 class="aviso-title">${escHtml(av.titulo)}</h3>
            </div>
            ${esLiderOMaster ? `<button type="button" class="btn danger small" onclick="eliminarAviso('${av.id}')">Eliminar</button>` : ""}
          </div>
          <div class="aviso-meta">Publicado por ${escHtml(av.autor || "Liderazgo MUSA")} · ${fechaTxt}</div>
          <div class="aviso-body">${escHtml(av.mensaje)}</div>
        </div>
      `;
    }).join("");
  }, () => {
    cont.innerHTML = `<p style="color:var(--danger); font-size:0.9rem;">Error al cargar avisos locales.</p>`;
  });
}

document.getElementById("aviso-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("av-status");
  const btn = document.getElementById("av-submit-btn");
  btn.disabled = true;
  statusEl.textContent = "Publicando aviso...";
  statusEl.className = "status-msg";
  try {
    await addDoc(collection(db, "avisos"), {
      titulo: document.getElementById("av-titulo").value.trim(),
      tipo: document.getElementById("av-tipo").value,
      mensaje: document.getElementById("av-mensaje").value.trim(),
      autor: currentUserData?.apodo || currentUserData?.nombre || "Líder MUSA",
      creadoEn: Date.now()
    });
    e.target.reset();
    statusEl.textContent = "¡Aviso publicado!";
    statusEl.className = "status-msg ok";
  } catch (err) {
    statusEl.textContent = "Error al publicar aviso.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

window.eliminarAviso = async (id) => {
  if (!confirm("¿Eliminar este aviso?")) return;
  await deleteDoc(doc(db, "avisos", id));
};

// ================= 2. PROPUESTAS (CAMPOS COMPLETOS LA SALLE) =================
const ESTADOS_PROPUESTA = [
  { key: "recibida", label: "1. Recibida" },
  { key: "revisada_lider", label: "2. Revisada por líder" },
  { key: "enviada_jefatura", label: "3. Enviada a Jefatura" },
  { key: "aprobada", label: "4. Aprobada" }
];

function renderStepper(estadoActual) {
  if (estadoActual === "rechazada") {
    return `<div class="stepper"><div class="step-pill rejected" style="grid-column: 1 / -1;">Propuesta no aprobada / requiere replanteamiento</div></div>`;
  }
  const idx = ESTADOS_PROPUESTA.findIndex((s) => s.key === estadoActual);
  const activo = idx >= 0 ? idx : 0;
  return `<div class="stepper">${ESTADOS_PROPUESTA.map((st, i) => {
    const cls = i < activo ? "done" : (i === activo ? "active" : "");
    return `<div class="step-pill ${cls}">${st.label}</div>`;
  }).join("")}</div>`;
}

function cargarPropuestas() {
  const cont = document.getElementById("propuestas-list");
  onSnapshot(collection(db, "propuestas"), (snap) => {
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    if (!lista.length) {
      cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">Aún no hay propuestas enviadas.</p>`;
      return;
    }

    const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
    cont.innerHTML = lista.map((p) => `
      <div class="propuesta-card">
        <div style="display:flex; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
          <strong style="font-size:1.05rem; color:var(--musa-deep-purple);">${escHtml(p.titulo)}</strong>
          <span class="aviso-badge">${escHtml(p.tipo || "Actividad")}</span>
        </div>
        <div class="aviso-meta">Propuesta por ${escHtml(p.autorNombre || "")}</div>
        <div class="propuesta-grid-meta">
          <div><strong>Fecha:</strong> ${escHtml(p.fecha || "-")}</div>
          <div><strong>Horario:</strong> ${escHtml(p.horario || "-")}</div>
          <div><strong>Lugar:</strong> ${escHtml(p.lugar || "-")}</div>
          <div><strong>Población:</strong> ${escHtml(p.poblacion || "-")}</div>
          <div style="grid-column: 1 / -1;"><strong>Materiales:</strong> ${escHtml(p.materiales || "-")}</div>
        </div>
        ${renderStepper(p.estado || "recibida")}
        ${p.objetivo ? `<p style="font-size:0.88rem; margin-bottom:0.45rem;"><strong>Objetivo:</strong> ${escHtml(p.objetivo)}</p>` : ""}
        <p style="font-size:0.9rem; white-space:pre-wrap; margin-bottom:0.65rem;">${escHtml(p.descripcion)}</p>
        ${p.notaLider ? `<p style="font-size:0.84rem; background:var(--musa-lilac-soft); padding:0.55rem 0.8rem; border-radius:10px; margin-bottom:0.65rem;"><strong>Nota de liderazgo:</strong> ${escHtml(p.notaLider)}</p>` : ""}
        ${esLiderOMaster ? `
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; border-top:1px solid var(--musa-lilac-soft); padding-top:0.65rem;">
            <select id="est-${p.id}" style="padding:0.4rem 0.65rem; border-radius:999px; border:1.5px solid var(--musa-lilac); font-size:0.8rem;">
              <option value="recibida" ${p.estado === "recibida" ? "selected" : ""}>1. Recibida</option>
              <option value="revisada_lider" ${p.estado === "revisada_lider" ? "selected" : ""}>2. Revisada por líder</option>
              <option value="enviada_jefatura" ${p.estado === "enviada_jefatura" ? "selected" : ""}>3. Enviada a Jefatura</option>
              <option value="aprobada" ${p.estado === "aprobada" ? "selected" : ""}>4. Aprobada</option>
              <option value="rechazada" ${p.estado === "rechazada" ? "selected" : ""}>No aprobada</option>
            </select>
            <input type="text" id="nota-${p.id}" value="${escHtml(p.notaLider || "")}" placeholder="Comentario opcional..." style="flex:1; min-width:160px; padding:0.4rem 0.75rem; border-radius:999px; border:1.5px solid var(--musa-lilac); font-size:0.82rem;" />
            <button type="button" class="btn small" onclick="actualizarPropuesta('${p.id}')">Actualizar</button>
          </div>
        ` : ""}
      </div>
    `).join("");
  });
}

document.getElementById("propuesta-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("prop-status");
  const btn = document.getElementById("prop-submit-btn");
  btn.disabled = true;
  statusEl.textContent = "Enviando propuesta...";
  statusEl.className = "status-msg";
  try {
    await addDoc(collection(db, "propuestas"), {
      titulo: document.getElementById("prop-titulo").value.trim(),
      tipo: document.getElementById("prop-tipo").value,
      fecha: document.getElementById("prop-fecha").value.trim(),
      horario: document.getElementById("prop-horario").value.trim(),
      lugar: document.getElementById("prop-lugar").value.trim(),
      poblacion: document.getElementById("prop-poblacion").value.trim(),
      materiales: document.getElementById("prop-materiales").value.trim(),
      objetivo: document.getElementById("prop-objetivo").value.trim(),
      descripcion: document.getElementById("prop-desc").value.trim(),
      autorNombre: currentUserData?.apodo || currentUserData?.nombre || "Integrante",
      autorCorreo: auth.currentUser?.email || "",
      estado: "recibida",
      notaLider: "",
      creadoEn: Date.now()
    });
    e.target.reset();
    statusEl.textContent = "¡Propuesta enviada! Podrás ver su avance aquí abajo.";
    statusEl.className = "status-msg ok";
  } catch (err) {
    statusEl.textContent = "Error al enviar propuesta.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

window.actualizarPropuesta = async (id) => {
  const estado = document.getElementById(`est-${id}`).value;
  const notaLider = document.getElementById(`nota-${id}`).value.trim();
  await updateDoc(doc(db, "propuestas", id), { estado, notaLider });
};

// ================= 3. CHAT DEL EQUIPO (CON FOTO DE PERFIL) =================
document.getElementById("chat-search-input").addEventListener("input", (e) => {
  renderChatSidebar(e.target.value.trim().toLowerCase());
});

function renderAvatarHtml(foto, nombre) {
  if (foto) {
    return `<span class="chat-avatar"><img src="${escHtml(foto)}" alt="${escHtml(nombre)}" /></span>`;
  }
  const inicial = (nombre || "M").charAt(0).toUpperCase();
  return `<span class="chat-avatar">${escHtml(inicial)}</span>`;
}

function renderChatSidebar(filtro) {
  const box = document.getElementById("chat-contacts-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";

  let html = `<div class="chat-section-lbl">Canales grupales</div>`;
  html += `
    <button type="button" class="chat-contact-btn ${activeChatRoomId === "general" ? "is-active" : ""}" onclick="abrirSalaChat('general', '#Chat General MUSA')">
      <span class="chat-avatar">#</span>
      <span class="chat-contact-info">
        <span class="chat-contact-name">#Chat General MUSA</span>
        <span class="chat-contact-sub">Todo el equipo</span>
      </span>
    </button>
  `;
  if (esLiderOMaster) {
    html += `
      <button type="button" class="chat-contact-btn ${activeChatRoomId === "lideres" ? "is-active" : ""}" onclick="abrirSalaChat('lideres', '#Coordinación Líderes')">
        <span class="chat-avatar">★</span>
        <span class="chat-contact-info">
          <span class="chat-contact-name">#Coordinación Líderes</span>
          <span class="chat-contact-sub">Solo líderes y dirección</span>
        </span>
      </button>
    `;
  }

  const companeros = allUsersCache.filter((u) => {
    const mail = (u.correo || "").toLowerCase();
    if (!mail || mail === myEmail) return false;
    if (!filtro) return true;
    return (u.nombre || "").toLowerCase().includes(filtro) || (u.apodo || "").toLowerCase().includes(filtro) || (u.carrera || "").toLowerCase().includes(filtro);
  });

  html += `<div class="chat-section-lbl">Mensajes directos</div>`;
  if (!companeros.length) {
    html += `<p style="font-size:0.78rem; color:var(--text-muted); padding:0.4rem;">Sin coincidencias.</p>`;
  } else {
    html += companeros.map((u) => {
      const dmId = "dm_" + [myEmail, u.correo.toLowerCase()].sort().join("__").replace(/[^a-z0-9_]/gi, "_");
      const label = u.apodo || u.nombre;
      const detalle = [u.carrera, u.rol].filter(Boolean).join(" · ");
      return `
        <button type="button" class="chat-contact-btn ${activeChatRoomId === dmId ? "is-active" : ""}" onclick="abrirSalaChat('${dmId}', '${escHtml(label)}')">
          ${renderAvatarHtml(u.foto, label)}
          <span class="chat-contact-info">
            <span class="chat-contact-name">${escHtml(label)}</span>
            <span class="chat-contact-sub">${escHtml(detalle || "Miembro")}</span>
          </span>
        </button>
      `;
    }).join("");
  }
  box.innerHTML = html;
}

window.abrirSalaChat = (roomId, titulo) => {
  activeChatRoomId = roomId;
  document.getElementById("chat-active-header").textContent = titulo;
  document.getElementById("chat-send-form").style.display = "flex";
  renderChatSidebar(document.getElementById("chat-search-input").value.trim().toLowerCase());

  if (unsubscribeChat) unsubscribeChat();
  const msgBox = document.getElementById("chat-messages-box");
  msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Cargando mensajes...</p>`;

  const q = query(collection(db, "chats", roomId, "messages"), orderBy("creadoEn", "asc"));
  unsubscribeChat = onSnapshot(q, (snap) => {
    const myEmail = (auth.currentUser?.email || "").toLowerCase();
    if (snap.empty) {
      msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Inicia la conversación en ${escHtml(titulo)}.</p>`;
      return;
    }
    msgBox.innerHTML = snap.docs.map((d) => {
      const m = d.data();
      const mine = (m.correo || "").toLowerCase() === myEmail;
      return `
        <div class="chat-bubble ${mine ? "mine" : ""}">
          <div class="chat-bubble-meta">${escHtml(m.autor || "Integrante")}</div>
          <div>${escHtml(m.texto)}</div>
        </div>
      `;
    }).join("");
    msgBox.scrollTop = msgBox.scrollHeight;
  });
};

document.getElementById("chat-send-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!activeChatRoomId) return;
  const input = document.getElementById("chat-message-input");
  const texto = input.value.trim();
  if (!texto) return;
  input.value = "";
  await addDoc(collection(db, "chats", activeChatRoomId, "messages"), {
    autor: currentUserData?.apodo || currentUserData?.nombre || "Integrante",
    correo: auth.currentUser?.email || "",
    texto,
    creadoEn: Date.now()
  });
});

// ================= 4. MI PERFIL + CREDENCIAL =================
function renderCredencialSede() {
  const nombreVisible = document.getElementById("perf-apodo")?.value.trim() || document.getElementById("perf-nombre")?.value.trim() || "Integrante MUSA";
  const mat = currentUserData?.matricula || "N/A";
  const carrera = currentUserData?.carrera || "N/A";
  const sem = currentUserData?.semestre || "N/A";

  document.getElementById("sede-cred-nombre").textContent = nombreVisible;
  document.getElementById("sede-cred-rol").textContent = `${currentUserRole.toUpperCase()} · MUSA LA SALLE BAJÍO`;
  document.getElementById("sede-cred-mat").textContent = `MATRÍCULA: ${mat}`;
  document.getElementById("sede-cred-carrera").textContent = `${carrera} · Semestre ${sem}`;

  const av = document.getElementById("sede-cred-avatar");
  if (perfilFotoBase64) {
    av.innerHTML = `<img src="${perfilFotoBase64}" alt="Foto" />`;
  } else {
    av.textContent = nombreVisible.charAt(0).toUpperCase();
  }
}

function cargarPerfil() {
  const email = auth.currentUser?.email || "";
  document.getElementById("perf-correo").value = email;
  document.getElementById("perf-nombre").value = currentUserData?.nombre || "";
  document.getElementById("perf-apodo").value = currentUserData?.apodo || "";
  document.getElementById("perf-matricula").value = currentUserData?.matricula || "N/A";
  document.getElementById("perf-carrera").value = currentUserData?.carrera || "N/A";
  document.getElementById("perf-semestre").value = currentUserData?.semestre || "N/A";
  renderCredencialSede();
}

document.getElementById("perf-foto-file").addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files[0], 300, 0.78, (dataUrl) => {
    perfilFotoBase64 = dataUrl;
    renderCredencialSede();
  });
});

document.getElementById("perf-nombre").addEventListener("input", renderCredencialSede);
document.getElementById("perf-apodo").addEventListener("input", renderCredencialSede);

document.getElementById("perfil-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("perf-status");
  const btn = document.getElementById("perf-submit-btn");
  btn.disabled = true;
  statusEl.textContent = "Guardando cambios...";
  statusEl.className = "status-msg";

  const nombre = document.getElementById("perf-nombre").value.trim();
  const apodo = document.getElementById("perf-apodo").value.trim();
  const newPass = document.getElementById("perf-password").value;

  try {
    if (currentUserDocId) {
      await updateDoc(doc(db, "usuarios", currentUserDocId), { nombre, apodo, foto: perfilFotoBase64 });
      const cached = allUsersCache.find((x) => x.id === currentUserDocId);
      if (cached) { cached.nombre = nombre; cached.apodo = apodo; cached.foto = perfilFotoBase64; }
    }
    if (newPass) {
      await updatePassword(auth.currentUser, newPass);
      document.getElementById("perf-password").value = "";
    }
    document.getElementById("topbar-user-name").textContent = apodo || nombre;
    renderCredencialSede();
    renderChatSidebar(document.getElementById("chat-search-input").value.trim().toLowerCase());
    statusEl.textContent = "¡Perfil actualizado correctamente!";
    statusEl.className = "status-msg ok";
  } catch (err) {
    statusEl.textContent = err.code === "auth/requires-recent-login"
      ? "Para cambiar la contraseña vuelve a iniciar sesión e intenta de nuevo."
      : "No se pudieron guardar los cambios.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

// ================= PASE DE ASISTENCIA PARA MIEMBRO LOCAL (SOLO ASISTENCIA) =================
async function cargarEventosParaMiembro() {
  const sel = document.getElementById("miembro-ev-select");
  if (!sel) return;
  const snap = await getDocs(collection(db, "eventos"));
  allEventsCache = [];
  snap.forEach((d) => allEventsCache.push({ id: d.id, ...d.data() }));
  allEventsCache.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));

  if (!allEventsCache.length) {
    sel.innerHTML = `<option value="">No hay actividades disponibles</option>`;
    document.getElementById("miembro-asistencia-lista").innerHTML = `<p style="color:var(--text-muted); font-size:0.88rem;">Sin actividades locales registradas.</p>`;
    return;
  }

  sel.innerHTML = allEventsCache.map((ev) => `<option value="${escHtml(ev.id)}">${escHtml(ev.titulo)} (${escHtml(ev.fecha || "")})</option>`).join("");
  sel.onchange = () => cargarListaAsistenciaMiembro(sel.value);
  await cargarListaAsistenciaMiembro(sel.value);
}

async function cargarListaAsistenciaMiembro(eventId) {
  const wrap = document.getElementById("miembro-asistencia-lista");
  if (!eventId) return;
  wrap.innerHTML = `<p style="font-size:0.85rem; color:var(--text-muted);">Cargando lista...</p>`;
  const snap = await getDocs(collection(db, "registros_eventos"));
  miembroAsistenciaList = [];
  snap.forEach((d) => {
    const data = d.data();
    if (data.eventoId === eventId) miembroAsistenciaList.push({ id: d.id, ...data });
  });

  if (!miembroAsistenciaList.length) {
    wrap.innerHTML = `<p style="font-size:0.88rem; color:var(--text-muted);">Aún no hay inscritos en esta actividad.</p>`;
    return;
  }

  wrap.innerHTML = `
    <div class="table-wrap">
      <table class="musa-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Asistencia</th></tr></thead>
        <tbody>
          ${miembroAsistenciaList.map((r) => `
            <tr>
              <td><strong>${escHtml(r.nombre)}</strong></td>
              <td>${escHtml(r.matricula || "-")}</td>
              <td>
                <button type="button" class="btn small ${r.asistio ? "success" : "outline"}" onclick="marcarAsistenciaMiembro('${r.id}', ${!r.asistio})">
                  ${r.asistio ? "✓ Asistió" : "Marcar asistencia"}
                </button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

window.marcarAsistenciaMiembro = async (regId, estado) => {
  await updateDoc(doc(db, "registros_eventos", regId), { asistio: estado });
  const item = miembroAsistenciaList.find((r) => r.id === regId);
  if (item) item.asistio = estado;
  const selVal = document.getElementById("miembro-ev-select")?.value;
  if (selVal) await cargarListaAsistenciaMiembro(selVal);
};

document.getElementById("miembro-scan-qr-btn")?.addEventListener("click", () => {
  const evId = document.getElementById("miembro-ev-select")?.value;
  if (!evId) return;
  qrScanMode = "miembro";
  currentRegistradosEventId = evId;
  abrirModalQR();
});

// ================= 5. EVENTOS Y ASISTENCIA (LÍDER / MASTER) =================
function agregarPreguntaExtraRow(texto = "") {
  const wrap = document.getElementById("ev-extra-q-list");
  const div = document.createElement("div");
  div.style.cssText = "display:flex; gap:0.5rem; margin-bottom:0.5rem;";
  div.innerHTML = `<input type="text" class="ev-extra-q-inp" value="${escHtml(texto)}" placeholder="Ej. ¿Tienes alguna alergia o restricción alimentaria?" style="flex:1;" /><button type="button" class="btn danger small" onclick="this.parentElement.remove()">✕</button>`;
  wrap.appendChild(div);
}

function agregarPanelInfoRow(titulo = "", contenido = "") {
  const wrap = document.getElementById("ev-panels-list");
  const div = document.createElement("div");
  div.className = "panel-row-box";
  div.innerHTML = `
    <div style="display:flex; justify-content:space-between; gap:0.5rem; margin-bottom:0.45rem;">
      <input type="text" class="ev-panel-tit" value="${escHtml(titulo)}" placeholder="Título de la pestaña (Ej. Requisitos)" style="flex:1;" />
      <button type="button" class="btn danger small" onclick="this.closest('.panel-row-box').remove()">Eliminar</button>
    </div>
    <textarea class="ev-panel-cont" rows="2" placeholder="Contenido (soporta Markdown)...">${escHtml(contenido)}</textarea>
  `;
  wrap.appendChild(div);
}

function agregarProgramaRow(tipo = "actividad", data = {}) {
  const wrap = document.getElementById("ev-program-list");
  const div = document.createElement("div");
  div.className = "prog-row-box";
  div.dataset.tipo = tipo;
  if (tipo === "descanso") {
    div.innerHTML = `
      <input type="text" class="prog-texto" value="${escHtml(data.texto || "Receso / Descanso")}" placeholder="Texto del descanso" style="grid-column: 1 / 4;" />
      <button type="button" class="btn danger small" onclick="this.parentElement.remove()">✕</button>
    `;
  } else {
    div.innerHTML = `
      <input type="text" class="prog-hora" value="${escHtml(data.hora || "")}" placeholder="Hora (Ej. 10:00 - 11:00)" />
      <input type="text" class="prog-act" value="${escHtml(data.actividad || "")}" placeholder="Actividad o ponencia" />
      <input type="text" class="prog-imp" value="${escHtml(data.imparte || "")}" placeholder="Imparte / Ponente" />
      <button type="button" class="btn danger small" onclick="this.parentElement.remove()">✕</button>
    `;
  }
  wrap.appendChild(div);
}

document.getElementById("add-extra-q-btn").addEventListener("click", () => agregarPreguntaExtraRow());
document.getElementById("add-panel-btn").addEventListener("click", () => agregarPanelInfoRow());
document.getElementById("add-prog-row-btn").addEventListener("click", () => agregarProgramaRow("actividad"));
document.getElementById("add-prog-break-btn").addEventListener("click", () => agregarProgramaRow("descanso"));

function limpiarFormEvento() {
  document.getElementById("evento-form").reset();
  document.getElementById("ev-edit-id").value = "";
  document.getElementById("ev-color-bg").value = "#fcfbf5";
  document.getElementById("ev-color-accent").value = "#4a145c";
  document.getElementById("ev-habilitar-reg").checked = true;
  document.getElementById("ev-extra-q-list").innerHTML = "";
  document.getElementById("ev-panels-list").innerHTML = "";
  document.getElementById("ev-program-list").innerHTML = "";
  document.getElementById("ev-cancel-edit-btn").style.display = "none";
}
document.getElementById("ev-cancel-edit-btn").addEventListener("click", limpiarFormEvento);

document.getElementById("evento-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("ev-status");
  const btn = document.getElementById("ev-save-btn");
  btn.disabled = true;
  statusEl.textContent = "Guardando actividad...";
  statusEl.className = "status-msg";

  const preguntasExtra = [...document.querySelectorAll(".ev-extra-q-inp")].map((i) => i.value.trim()).filter(Boolean);
  const panelesInfo = [...document.querySelectorAll("#ev-panels-list .panel-row-box")].map((box) => ({
    titulo: box.querySelector(".ev-panel-tit").value.trim(),
    contenido: box.querySelector(".ev-panel-cont").value.trim()
  })).filter((p) => p.titulo || p.contenido);

  const programaEvento = [...document.querySelectorAll("#ev-program-list .prog-row-box")].map((row) => {
    if (row.dataset.tipo === "descanso") {
      return { tipo: "descanso", texto: row.querySelector(".prog-texto").value.trim() };
    }
    return {
      tipo: "actividad",
      hora: row.querySelector(".prog-hora").value.trim(),
      actividad: row.querySelector(".prog-act").value.trim(),
      imparte: row.querySelector(".prog-imp").value.trim()
    };
  }).filter((r) => r.texto || r.actividad);

  const payload = {
    titulo: document.getElementById("ev-titulo").value.trim(),
    mes: document.getElementById("ev-mes").value.trim(),
    fechaOrden: document.getElementById("ev-fecha-orden").value,
    fecha: document.getElementById("ev-fecha").value.trim(),
    hora: document.getElementById("ev-hora").value.trim(),
    lugar: document.getElementById("ev-lugar").value.trim(),
    cupoMaximo: Number(document.getElementById("ev-cupo").value || 0),
    flyer: document.getElementById("ev-flyer").value.trim(),
    descripcionRapida: document.getElementById("ev-desc-rapida").value.trim(),
    infoCompleta: document.getElementById("ev-info-completa").value.trim(),
    colorFondo: document.getElementById("ev-color-bg").value,
    colorAcento: document.getElementById("ev-color-accent").value,
    destacar: document.getElementById("ev-destacar").checked,
    habilitarRegistro: document.getElementById("ev-habilitar-reg").checked,
    requiereQR: document.getElementById("ev-requiere-qr").checked,
    preguntasExtra,
    panelesInfo,
    programaEvento
  };

  try {
    const editId = document.getElementById("ev-edit-id").value;
    if (editId) {
      await updateDoc(doc(db, "eventos", editId), payload);
      statusEl.textContent = "¡Actividad actualizada!";
    } else {
      await addDoc(collection(db, "eventos"), { ...payload, inscritosCount: 0, creadoEn: Date.now() });
      statusEl.textContent = "¡Actividad publicada!";
    }
    statusEl.className = "status-msg ok";
    limpiarFormEvento();
    cargarEventosAdmin();
  } catch (err) {
    statusEl.textContent = "Error al guardar actividad.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

async function cargarEventosAdmin() {
  const cont = document.getElementById("eventos-admin-list");
  const snap = await getDocs(collection(db, "eventos"));
  const lista = [];
  snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
  lista.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));
  allEventsCache = lista;

  if (!lista.length) {
    cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">No hay eventos creados aún.</p>`;
    return;
  }

  cont.innerHTML = lista.map((ev) => `
    <div class="aviso-card">
      <div class="aviso-head">
        <div>
          <h3 class="aviso-title">${escHtml(ev.titulo)}</h3>
          <div class="aviso-meta">${escHtml(ev.fecha)} · ${escHtml(ev.hora)} · ${escHtml(ev.lugar)} · Inscritos: ${ev.inscritosCount || 0}</div>
        </div>
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap;">
          <button type="button" class="btn small" onclick="verRegistradosEvento('${ev.id}', '${escHtml(ev.titulo)}')">Inscritos y QR</button>
          <button type="button" class="btn outline small" onclick="editarEvento('${ev.id}')">Editar</button>
          <button type="button" class="btn danger small" onclick="eliminarEvento('${ev.id}')">Eliminar</button>
        </div>
      </div>
    </div>
  `).join("");
}

window.editarEvento = (id) => {
  const ev = allEventsCache.find((x) => x.id === id);
  if (!ev) return;
  document.getElementById("ev-edit-id").value = ev.id;
  document.getElementById("ev-titulo").value = ev.titulo || "";
  document.getElementById("ev-mes").value = ev.mes || "";
  document.getElementById("ev-fecha-orden").value = ev.fechaOrden || "";
  document.getElementById("ev-fecha").value = ev.fecha || "";
  document.getElementById("ev-hora").value = ev.hora || "";
  document.getElementById("ev-lugar").value = ev.lugar || "";
  document.getElementById("ev-cupo").value = ev.cupoMaximo || 0;
  document.getElementById("ev-flyer").value = ev.flyer || "";
  document.getElementById("ev-desc-rapida").value = ev.descripcionRapida || "";
  document.getElementById("ev-info-completa").value = ev.infoCompleta || "";
  document.getElementById("ev-color-bg").value = ev.colorFondo || "#fcfbf5";
  document.getElementById("ev-color-accent").value = ev.colorAcento || "#4a145c";
  document.getElementById("ev-destacar").checked = Boolean(ev.destacar);
  document.getElementById("ev-habilitar-reg").checked = ev.habilitarRegistro !== false;
  document.getElementById("ev-requiere-qr").checked = Boolean(ev.requiereQR);

  document.getElementById("ev-extra-q-list").innerHTML = "";
  (ev.preguntasExtra || []).forEach((q) => agregarPreguntaExtraRow(q));

  document.getElementById("ev-panels-list").innerHTML = "";
  (ev.panelesInfo || []).forEach((p) => agregarPanelInfoRow(p.titulo, p.contenido));

  document.getElementById("ev-program-list").innerHTML = "";
  (ev.programaEvento || []).forEach((r) => agregarProgramaRow(r.tipo || "actividad", r));

  document.getElementById("ev-cancel-edit-btn").style.display = "inline-flex";
  document.getElementById("evento-form").scrollIntoView({ behavior: "smooth" });
};

window.eliminarEvento = async (id) => {
  if (!confirm("¿Eliminar este evento?")) return;
  await deleteDoc(doc(db, "eventos", id));
  cargarEventosAdmin();
};

window.verRegistradosEvento = async (eventId, titulo) => {
  currentRegistradosEventId = eventId;
  currentRegistradosEventTitle = titulo;
  const card = document.getElementById("registrados-card");
  document.getElementById("registrados-title").textContent = `INSCRITOS: ${titulo}`;
  card.style.display = "block";
  card.open = true;

  const snap = await getDocs(collection(db, "registros_eventos"));
  currentRegistradosList = [];
  snap.forEach((d) => {
    const data = d.data();
    if (data.eventoId === eventId) currentRegistradosList.push({ id: d.id, ...data });
  });

  renderTablaRegistrados();
  card.scrollIntoView({ behavior: "smooth" });
};

function renderTablaRegistrados() {
  const wrap = document.getElementById("registrados-table-wrap");
  if (!currentRegistradosList.length) {
    wrap.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">Aún no hay inscritos en este evento.</p>`;
    return;
  }
  wrap.innerHTML = `
    <div class="table-wrap">
      <table class="musa-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Carrera / Sem.</th><th>Correo</th><th>Asistencia</th></tr></thead>
        <tbody>
          ${currentRegistradosList.map((r) => `
            <tr>
              <td><strong>${escHtml(r.nombre)}</strong></td>
              <td>${escHtml(r.matricula || "-")}</td>
              <td>${escHtml(r.programa || "-")} (${escHtml(r.semestre || "-")}°)</td>
              <td>${escHtml(r.correo || "-")}</td>
              <td>
                <button type="button" class="btn small ${r.asistio ? "success" : "outline"}" onclick="toggleAsistencia('${r.id}', ${!r.asistio})">
                  ${r.asistio ? "✓ Asistió" : "Marcar asistencia"}
                </button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

window.toggleAsistencia = async (regId, estado) => {
  await updateDoc(doc(db, "registros_eventos", regId), { asistio: estado });
  const item = currentRegistradosList.find((r) => r.id === regId);
  if (item) item.asistio = estado;
  renderTablaRegistrados();
};

document.getElementById("close-registrados-btn").addEventListener("click", () => {
  document.getElementById("registrados-card").style.display = "none";
});

document.getElementById("export-csv-btn").addEventListener("click", () => {
  if (!currentRegistradosList.length) return;
  const rows = [["Nombre", "Correo", "Matricula", "Programa", "Semestre", "Asistio"]];
  currentRegistradosList.forEach((r) => rows.push([r.nombre, r.correo, r.matricula, r.programa, r.semestre, r.asistio ? "SI" : "NO"]));
  const csv = rows.map((row) => row.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `inscritos-${currentRegistradosEventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
});

// ESCÁNER QR EVENTOS LOCALES (MIEMBRO Y LÍDER)
const qrModal = document.getElementById("qr-scanner-modal");
function abrirModalQR() {
  qrModal.classList.add("open");
  const resEl = document.getElementById("qr-scan-result");
  resEl.style.display = "none";
  qrScanner = new Html5Qrcode("qr-reader");
  qrScanner.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (decodedText) => {
    const parts = decodedText.split("|");
    if (parts[0] === "MUSA" && parts[1] === currentRegistradosEventId && parts[2]) {
      await updateDoc(doc(db, "registros_eventos", parts[2]), { asistio: true });
      const reg = currentRegistradosList.find((r) => r.id === parts[2]);
      if (reg) reg.asistio = true;
      if (qrScanMode === "miembro") {
        const selVal = document.getElementById("miembro-ev-select")?.value;
        if (selVal) await cargarListaAsistenciaMiembro(selVal);
      } else {
        renderTablaRegistrados();
      }
      resEl.textContent = `✓ Asistencia registrada: ${reg?.nombre || parts[2]}`;
      resEl.className = "scan-result ok";
      resEl.style.display = "block";
    } else {
      resEl.textContent = "QR no válido para este evento.";
      resEl.className = "scan-result err";
      resEl.style.display = "block";
    }
  }).catch(() => {});
}

document.getElementById("open-qr-scanner-btn").addEventListener("click", () => {
  qrScanMode = "lider";
  abrirModalQR();
});

document.getElementById("close-qr-scanner-btn").addEventListener("click", async () => {
  if (qrScanner) { try { await qrScanner.stop(); } catch (e) {} qrScanner = null; }
  qrModal.classList.remove("open");
});

// ================= 6. EQUIPO Y PADRÓN =================
const altCarreraSel = document.getElementById("alt-carrera");
altCarreraSel.addEventListener("change", () => {
  const otra = altCarreraSel.value === "__OTRA__";
  document.getElementById("alt-carrera-otra-wrap").style.display = otra ? "block" : "none";
});

document.getElementById("alta-miembro-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("alt-status");
  const btn = document.getElementById("alt-submit-btn");
  btn.disabled = true;
  statusEl.textContent = "Registrando integrante y enviando correo...";
  statusEl.className = "status-msg";

  const nombre = document.getElementById("alt-nombre").value.trim();
  const correo = document.getElementById("alt-correo").value.trim().toLowerCase();
  const matricula = document.getElementById("alt-matricula").value.trim();
  const semestre = document.getElementById("alt-semestre").value;
  const rol = document.getElementById("alt-rol").value;
  const carrera = altCarreraSel.value === "__OTRA__" ? document.getElementById("alt-carrera-otra").value.trim() : altCarreraSel.value;
  const password = generarPassword(10);

  try {
    try {
      await createUserWithEmailAndPassword(secondaryAuth, correo, password);
      await signOut(secondaryAuth);
    } catch (authErr) {
      if (authErr.code !== "auth/email-already-in-use") throw authErr;
    }

    await addDoc(collection(db, "usuarios"), {
      nombre, correo, matricula, semestre, carrera, rol, foto: "", creadoEn: Date.now()
    });

    await fetch(CREDENTIALS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre, correo, rol, password,
        panelUrl: `${window.location.origin}/admin.html`
      })
    }).catch(() => {});

    e.target.reset();
    document.getElementById("alt-carrera-otra-wrap").style.display = "none";
    statusEl.textContent = `¡Integrante registrado! Credenciales enviadas a ${correo}.`;
    statusEl.className = "status-msg ok";
    cargarPadronYSolicitudes();
  } catch (err) {
    statusEl.textContent = "Error al dar de alta: " + err.message;
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

async function cargarPadronYSolicitudes() {
  const passWrap = document.getElementById("pass-requests-list");
  const passSnap = await getDocs(collection(db, "solicitudes_password"));
  const passList = [];
  passSnap.forEach((d) => { if (d.data().estado !== "resuelta") passList.push({ id: d.id, ...d.data() }); });
  passWrap.innerHTML = passList.length ? passList.map((p) => `
    <div class="aviso-card">
      <strong>${escHtml(p.nombre)}</strong> (${escHtml(p.correo)})
      <div style="margin-top:0.5rem;"><button type="button" class="btn small" onclick="marcarPassResuelta('${p.id}')">Marcar atendida</button></div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.88rem;">Sin solicitudes de contraseña pendientes.</p>`;

  const solWrap = document.getElementById("solicitudes-list");
  const solSnap = await getDocs(collection(db, "nuevos_miembros"));
  const solList = [];
  solSnap.forEach((d) => solList.push({ id: d.id, ...d.data() }));
  solWrap.innerHTML = solList.length ? solList.map((s) => `
    <div class="aviso-card">
      <strong>${escHtml(s.nombre)}</strong> · ${escHtml(s.carrera)} (${escHtml(s.semestre)}° sem) · Mat: ${escHtml(s.matricula)}
      <div class="aviso-meta">${escHtml(s.correo)} · WhatsApp: ${escHtml(s.telefono || "-")}</div>
      <p style="font-size:0.86rem; margin-bottom:0.55rem;">${escHtml(s.motivo || "")}</p>
      <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
        <button type="button" class="btn success small" onclick="aceptarNuevoMiembro('${s.id}')">Aceptar y dar de alta</button>
        <button type="button" class="btn danger small" onclick="rechazarSolicitudMiembro('${s.id}')">Descartar</button>
      </div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.88rem;">No hay solicitudes de ingreso pendientes.</p>`;
  window.__solMiembrosCache = solList;

  const uSnap = await getDocs(collection(db, "usuarios"));
  const padron = [];
  allUsersCache = [];
  uSnap.forEach((d) => {
    const row = { id: d.id, ...d.data() };
    padron.push(row);
    allUsersCache.push(row);
  });
  window.__padronCache = padron;
  renderChatSidebar(document.getElementById("chat-search-input").value.trim().toLowerCase());

  const padWrap = document.getElementById("padron-table-wrap");
  padWrap.innerHTML = `
    <div class="table-wrap">
      <table class="musa-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Carrera</th><th>Sem.</th><th>Rol</th><th>Correo</th><th>Acciones</th></tr></thead>
        <tbody>
          ${padron.map((u) => `
            <tr>
              <td><strong>${escHtml(u.nombre)}</strong></td>
              <td>${escHtml(u.matricula || "-")}</td>
              <td>${escHtml(u.carrera || "-")}</td>
              <td>${escHtml(u.semestre || "-")}</td>
              <td>${escHtml((u.rol || "miembro").toUpperCase())}</td>
              <td>${escHtml(u.correo)}</td>
              <td style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                <button type="button" class="btn outline small" onclick="verPerfilIntegrante('${u.id}')">Ver perfil</button>
                <button type="button" class="btn danger small" onclick="darDeBajaMiembro('${u.id}')">Baja</button>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

window.marcarPassResuelta = async (id) => {
  await updateDoc(doc(db, "solicitudes_password", id), { estado: "resuelta" });
  cargarPadronYSolicitudes();
};

window.aceptarNuevoMiembro = async (id) => {
  const s = (window.__solMiembrosCache || []).find((x) => x.id === id);
  if (!s) return;
  const password = generarPassword(10);
  try {
    await createUserWithEmailAndPassword(secondaryAuth, s.correo.toLowerCase(), password);
    await signOut(secondaryAuth);
  } catch (e) {}

  await addDoc(collection(db, "usuarios"), {
    nombre: s.nombre,
    correo: s.correo.toLowerCase(),
    matricula: s.matricula,
    carrera: s.carrera,
    semestre: s.semestre,
    rol: "miembro",
    foto: "",
    creadoEn: Date.now()
  });

  await fetch(CREDENTIALS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: s.nombre,
      correo: s.correo.toLowerCase(),
      rol: "miembro",
      password,
      panelUrl: `${window.location.origin}/admin.html`
    })
  }).catch(() => {});

  await deleteDoc(doc(db, "nuevos_miembros", id));
  cargarPadronYSolicitudes();
};

window.rechazarSolicitudMiembro = async (id) => {
  if (!confirm("¿Descartar esta solicitud?")) return;
  await deleteDoc(doc(db, "nuevos_miembros", id));
  cargarPadronYSolicitudes();
};

window.darDeBajaMiembro = async (id) => {
  if (!confirm("¿Dar de baja a este integrante del padrón?")) return;
  const u = (window.__padronCache || []).find((x) => x.id === id);
  if (u) await addDoc(collection(db, "bajas_musa"), { ...u, bajaEn: Date.now() });
  await deleteDoc(doc(db, "usuarios", id));
  cargarPadronYSolicitudes();
};

document.getElementById("export-padron-btn").addEventListener("click", () => {
  const list = window.__padronCache || [];
  if (!list.length) return;
  const rows = [["Nombre", "Matricula", "Carrera", "Semestre", "Rol", "Correo"]];
  list.forEach((u) => rows.push([u.nombre, u.matricula, u.carrera, u.semestre, u.rol, u.correo]));
  const csv = rows.map((r) => r.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "padron-musa.csv";
  a.click();
});

// ================= 7. BLOG, IMÁGENES Y TEXTOS =================
document.getElementById("blog-imagen-file").addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files[0], 900, 0.8, (dataUrl) => {
    blogImagenSubidaBase64 = dataUrl;
  });
});

document.getElementById("blog-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("blog-status");
  const btn = document.getElementById("blog-save-btn");
  btn.disabled = true;
  statusEl.textContent = "Guardando artículo...";
  statusEl.className = "status-msg";

  const urls = document.getElementById("blog-imagenes").value.split("\n").map((u) => u.trim()).filter(Boolean);
  const imagenes = blogImagenSubidaBase64 ? [blogImagenSubidaBase64, ...urls] : urls;
  const tags = document.getElementById("blog-tags").value.split(",").map((t) => t.trim()).filter(Boolean);

  const payload = {
    tipo: "post",
    titulo: document.getElementById("blog-titulo").value.trim(),
    fecha: document.getElementById("blog-fecha").value.trim(),
    fechaOrden: document.getElementById("blog-fecha-orden").value || new Date().toISOString().slice(0, 10),
    tags,
    imagenes,
    imagen: imagenes[0] || "",
    resumen: document.getElementById("blog-resumen").value.trim(),
    contenido: document.getElementById("blog-contenido").value.trim(),
    creadoEn: Date.now()
  };

  try {
    const editId = document.getElementById("blog-edit-id").value;
    if (editId) {
      await setDoc(doc(db, "sitio", editId), payload, { merge: true });
    } else {
      await setDoc(doc(db, "sitio", `post_${Date.now()}`), payload);
    }
    e.target.reset();
    blogImagenSubidaBase64 = "";
    document.getElementById("blog-edit-id").value = "";
    document.getElementById("blog-cancel-edit-btn").style.display = "none";
    statusEl.textContent = "¡Artículo guardado!";
    statusEl.className = "status-msg ok";
    cargarBlogAdmin();
  } catch (err) {
    statusEl.textContent = "Error al guardar artículo.";
    statusEl.className = "status-msg err";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("blog-cancel-edit-btn").addEventListener("click", () => {
  document.getElementById("blog-form").reset();
  blogImagenSubidaBase64 = "";
  document.getElementById("blog-edit-id").value = "";
  document.getElementById("blog-cancel-edit-btn").style.display = "none";
});

async function cargarBlogAdmin() {
  const cont = document.getElementById("blog-admin-list");
  const snap = await getDocs(collection(db, "sitio"));
  const posts = [];
  snap.forEach((d) => {
    const data = d.data();
    if (d.id.startsWith("post_") || data.tipo === "post") posts.push({ id: d.id, ...data });
  });
  posts.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));
  window.__blogPostsCache = posts;

  cont.innerHTML = posts.map((p) => {
    const imgSrc = (Array.isArray(p.imagenes) && p.imagenes[0]) || p.imagen || "";
    return `
      <div class="aviso-card">
        <div class="aviso-head">
          <div style="display:flex; gap:0.75rem; align-items:center;">
            ${imgSrc ? `<img src="${escHtml(imgSrc)}" alt="" style="width:64px; height:48px; object-fit:cover; border-radius:8px; border:1px solid var(--musa-lilac);" />` : ""}
            <div><strong>${escHtml(p.titulo)}</strong><div class="aviso-meta">${escHtml(p.fecha)}</div></div>
          </div>
          <div style="display:flex; gap:0.4rem;">
            <button type="button" class="btn outline small" onclick="editarPostBlog('${p.id}')">Editar</button>
            <button type="button" class="btn danger small" onclick="eliminarPostBlog('${p.id}')">Eliminar</button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

window.editarPostBlog = (id) => {
  const p = (window.__blogPostsCache || []).find((x) => x.id === id);
  if (!p) return;
  document.getElementById("blog-edit-id").value = p.id;
  document.getElementById("blog-titulo").value = p.titulo || "";
  document.getElementById("blog-fecha").value = p.fecha || "";
  document.getElementById("blog-fecha-orden").value = p.fechaOrden || "";
  document.getElementById("blog-tags").value = (p.tags || []).join(", ");
  const imgsArr = Array.isArray(p.imagenes) ? p.imagenes : (p.imagen ? [p.imagen] : []);
  document.getElementById("blog-imagenes").value = imgsArr.filter((u) => !u.startsWith("data:")).join("\n");
  blogImagenSubidaBase64 = imgsArr.find((u) => u.startsWith("data:")) || "";
  document.getElementById("blog-resumen").value = p.resumen || "";
  document.getElementById("blog-contenido").value = p.contenido || "";
  document.getElementById("blog-cancel-edit-btn").style.display = "inline-flex";
};

window.eliminarPostBlog = async (id) => {
  if (!confirm("¿Eliminar este artículo del blog?")) return;
  await deleteDoc(doc(db, "sitio", id));
  cargarBlogAdmin();
};

const IMAGENES_CAMPOS = [
  { key: "logoHeaderMusa", inputId: "img-logo-musa", fileId: "img-logo-musa-file", prevId: "prev-img-logo-musa" },
  { key: "logoGrupos", inputId: "img-logo-grupos", fileId: "img-logo-grupos-file", prevId: "prev-img-logo-grupos" },
  { key: "fotoPortada", inputId: "img-portada", fileId: "img-portada-file", prevId: "prev-img-portada" },
  { key: "fotoQuienes", inputId: "img-quienes", fileId: "img-quienes-file", prevId: "prev-img-quienes" },
  { key: "fotoEnfermeria", inputId: "img-enfermeria", fileId: "img-enfermeria-file", prevId: "prev-img-enfermeria" },
  { key: "fotoEje1", inputId: "img-eje1", fileId: "img-eje1-file", prevId: "prev-img-eje1" },
  { key: "fotoEje2", inputId: "img-eje2", fileId: "img-eje2-file", prevId: "prev-img-eje2" },
  { key: "fotoEje3", inputId: "img-eje3", fileId: "img-eje3-file", prevId: "prev-img-eje3" }
];

function actualizarPreviewsSitio() {
  IMAGENES_CAMPOS.forEach((cfg) => {
    const urlVal = (document.getElementById(cfg.inputId)?.value || "").trim();
    const prevEl = document.getElementById(cfg.prevId);
    if (prevEl) prevEl.src = imgsSubidasBase64[cfg.key] || urlVal || "";
  });
}

IMAGENES_CAMPOS.forEach((cfg) => {
  document.getElementById(cfg.inputId)?.addEventListener("input", actualizarPreviewsSitio);
  document.getElementById(cfg.fileId)?.addEventListener("change", (e) => {
    const maxDim = cfg.key.startsWith("logo") ? 500 : 900;
    leerImagenComprimida(e.target.files[0], maxDim, 0.8, (dataUrl) => {
      imgsSubidasBase64[cfg.key] = dataUrl;
      actualizarPreviewsSitio();
    });
  });
});

async function cargarSitioTextosYImagenes() {
  const imgSnap = await getDoc(doc(db, "sitio", "imagenes"));
  if (imgSnap.exists()) {
    const d = imgSnap.data();
    IMAGENES_CAMPOS.forEach((cfg) => {
      const raw = cfg.key === "logoHeaderMusa" ? (d.logoHeaderMusa || d.logo || "") : (d[cfg.key] || "");
      const inp = document.getElementById(cfg.inputId);
      if (inp) inp.value = raw.startsWith("data:") ? "" : raw;
      imgsSubidasBase64[cfg.key] = raw.startsWith("data:") ? raw : "";
    });
    actualizarPreviewsSitio();
  }

  const txtSnap = await getDoc(doc(db, "sitio", "contenido"));
  if (txtSnap.exists()) {
    const d = txtSnap.data();
    document.getElementById("txt-lema1").value = d.portada?.lemaParte1 || "";
    document.getElementById("txt-lema2").value = d.portada?.lemaParte2 || "";
    document.getElementById("txt-subtitulo").value = d.portada?.subtitulo || "";
    document.getElementById("txt-banner").value = d.portada?.bannerDerecho || "";
    document.getElementById("txt-quienes").value = d.identidad?.quienesTexto || "";
    document.getElementById("txt-footer").value = d.contacto?.textoFooter || "";
  }
}

document.getElementById("imgs-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("imgs-status");
  const payload = {};
  IMAGENES_CAMPOS.forEach((cfg) => {
    const urlVal = (document.getElementById(cfg.inputId)?.value || "").trim();
    payload[cfg.key] = imgsSubidasBase64[cfg.key] || urlVal || "";
  });
  payload.logo = payload.logoHeaderMusa || "";
  await setDoc(doc(db, "sitio", "imagenes"), payload, { merge: true });
  statusEl.textContent = "¡Imágenes guardadas!";
  statusEl.className = "status-msg ok";
});

document.getElementById("textos-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const statusEl = document.getElementById("textos-status");
  await setDoc(doc(db, "sitio", "contenido"), {
    portada: {
      lemaParte1: document.getElementById("txt-lema1").value.trim(),
      lemaParte2: document.getElementById("txt-lema2").value.trim(),
      subtitulo: document.getElementById("txt-subtitulo").value.trim(),
      bannerDerecho: document.getElementById("txt-banner").value.trim()
    },
    identidad: { quienesTexto: document.getElementById("txt-quienes").value.trim() },
    contacto: { textoFooter: document.getElementById("txt-footer").value.trim() }
  }, { merge: true });
  statusEl.textContent = "¡Textos guardados!";
  statusEl.className = "status-msg ok";
});
