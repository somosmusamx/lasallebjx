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
const WA_GROUP_LINK = ORG_CONFIG?.whatsappGroupUrl || "https://chat.whatsapp.com/BfCqKdq1b1C5liTS6GgRO0";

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
let qrScanner = null;
let lastScannedInfo = null;

let perfilFotoBase64 = "";
let postImagenesLista = [];
let evFlyerBase64 = "";
let anuncioImgBase64 = "";
let imgsEditState = {
  logoHeaderMusa: "",
  logoGrupos: "",
  fotoPortada: "",
  fotoQuienes: "",
  fotoEnfermeria: "",
  fotoEje1: "",
  fotoEje2: "",
  fotoEje3: ""
};

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function generarPassword(length = 10) {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$";
  let pass = "";
  for (let i = 0; i < length; i++) pass += chars.charAt(Math.floor(Math.random() * chars.length));
  return pass;
}

function leerImagenComprimida(file, maxDim = 800, quality = 0.8, callback) {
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

// Ciclos académicos La Salle Bajío: Febrero-Junio (mes 1 = feb) y Agosto-Diciembre (mes 7 = ago)
function obtenerClaveCicloActual() {
  const ahora = new Date();
  const anio = ahora.getFullYear();
  const mes = ahora.getMonth(); // 0 = ene, 1 = feb, 7 = ago
  if (mes >= 1 && mes <= 5) return `${anio}-FEB-JUN`;
  if (mes >= 7 && mes <= 11) return `${anio}-AGO-DIC`;
  return null;
}

// Menú desplegable
const adminMenuDropdown = document.getElementById("admin-menu-dropdown");
document.getElementById("admin-menu-trigger").addEventListener("click", (e) => {
  e.stopPropagation();
  adminMenuDropdown.classList.toggle("open");
});
document.addEventListener("click", (e) => {
  if (!adminMenuDropdown.contains(e.target)) adminMenuDropdown.classList.remove("open");
});

function activarPestana(tabName) {
  document.querySelectorAll(".panel-section").forEach((sec) => sec.classList.remove("is-active"));
  const sec = document.getElementById(`tab-${tabName}`);
  if (sec) sec.classList.add("is-active");
  document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((b) => {
    b.classList.toggle("is-active", b.getAttribute("data-tab") === tabName);
  });
  adminMenuDropdown.classList.remove("open");
}

document.querySelectorAll(".menu-nav-btn[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => activarPestana(btn.getAttribute("data-tab")));
});

// Modal olvidé contraseña
const forgotModal = document.getElementById("forgot-modal");
document.getElementById("open-forgot-btn").addEventListener("click", () => forgotModal.classList.add("open"));
document.getElementById("close-forgot-modal").addEventListener("click", () => forgotModal.classList.remove("open"));
forgotModal.addEventListener("click", (e) => { if (e.target === forgotModal) forgotModal.classList.remove("open"); });

document.getElementById("forgot-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("forgot-status");
  const btn = document.getElementById("forgot-submit-btn");
  btn.disabled = true;
  st.textContent = "Enviando solicitud...";
  st.className = "status-msg";
  try {
    await addDoc(collection(db, "solicitudes_password"), {
      correo: document.getElementById("forgot-email").value.trim().toLowerCase(),
      motivo: document.getElementById("forgot-motivo").value.trim(),
      estado: "pendiente",
      solicitadoEn: Date.now()
    });
    st.textContent = "¡Solicitud enviada a liderazgo!";
    st.className = "status-msg success";
    e.target.reset();
  } catch (err) {
    st.textContent = "Error al enviar solicitud.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

// Login / Logout
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("login-status");
  const btn = document.getElementById("login-btn");
  btn.disabled = true;
  st.textContent = "Verificando acceso...";
  st.className = "status-msg";
  try {
    await signInWithEmailAndPassword(auth, document.getElementById("login-email").value.trim(), document.getElementById("login-password").value);
  } catch (err) {
    st.textContent = "Correo o contraseña incorrectos.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("logout-btn").addEventListener("click", () => {
  if (unsubscribeChat) unsubscribeChat();
  signOut(auth);
});

function actualizarTopbarUsuario() {
  const nombreVisible = currentUserData?.apodo || currentUserData?.nombre || auth.currentUser?.email || "Usuario";
  document.getElementById("topbar-user-name").textContent = nombreVisible;
  document.getElementById("topbar-role-badge").textContent = currentUserRole.toUpperCase();
  const av = document.getElementById("topbar-avatar");
  if (perfilFotoBase64) {
    av.innerHTML = `<img src="${escHtml(perfilFotoBase64)}" alt="" />`;
  } else {
    av.textContent = nombreVisible.charAt(0).toUpperCase();
  }
}

async function verificarRenovacionSemestralLaSalle() {
  const cicloActual = obtenerClaveCicloActual();
  if (!cicloActual || !currentUserDocId || !currentUserData) return;
  if (currentUserRole === "master") return;
  if (currentUserData.ultimoCicloRenovado === cicloActual) return;

  const semActualNum = parseInt(currentUserData.semestre || "1", 10) || 1;
  const semMusaActual = parseInt(currentUserData.semestresEnMusa ?? "1", 10) || 1;
  const sigue = confirm(
    `Ciclo ${cicloActual} en La Salle Bajío.\n\n¿Deseas continuar en MUSA este semestre?\n\n• Aceptar: Sí, sigo en MUSA (tu semestre pasará a ${semActualNum + 1} y llevarás ${semMusaActual + 1} semestres en MUSA).\n• Cancelar: No, deseo darme de baja.`
  );

  if (sigue) {
    const nuevoSem = String(semActualNum + 1);
    const nuevoSemMusa = semMusaActual + 1;
    await updateDoc(doc(db, "usuarios", currentUserDocId), {
      semestre: nuevoSem,
      semestresEnMusa: nuevoSemMusa,
      ultimoCicloRenovado: cicloActual
    });
    currentUserData.semestre = nuevoSem;
    currentUserData.semestresEnMusa = nuevoSemMusa;
    currentUserData.ultimoCicloRenovado = cicloActual;
  } else {
    await addDoc(collection(db, "bajas_musa"), {
      ...currentUserData,
      motivoBaja: `No renovó en ciclo ${cicloActual}`,
      bajaEn: Date.now()
    });
    await deleteDoc(doc(db, "usuarios", currentUserDocId));
    await signOut(auth);
  }
}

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
      currentUserData = { nombre: "Administración MUSA", apodo: "MUSA - Admin", correo: email, rol: "master", semestresEnMusa: 2 };
    }
  } else {
    currentUserRole = (currentUserData?.rol || "miembro").toLowerCase();
  }

  await verificarRenovacionSemestralLaSalle();
  perfilFotoBase64 = currentUserData?.foto || "";

  document.getElementById("login-view").style.display = "none";
  document.getElementById("admin-view").style.display = "block";
  actualizarTopbarUsuario();

  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  document.getElementById("avisos-create-card").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("menu-grp-sitio").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("tab-btn-imagenes").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("tab-btn-blog").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("tab-btn-equipo").style.display = esLiderOMaster ? "flex" : "none";
  document.getElementById("ev-create-card").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("anuncios-card").style.display = esLiderOMaster ? "block" : "none";

  document.getElementById("propuestas-master-view").style.display = esLiderOMaster ? "block" : "none";
  document.getElementById("propuestas-member-view").style.display = !esLiderOMaster ? "block" : "none";
  document.getElementById("tab-propuestas-label").textContent = esLiderOMaster ? "Propuestas" : "Proponer Actividad";

  cargarLogosHeaderAdmin();
  cargarPerfilTab();
  cargarAvisosSede();
  renderChatSidebar("");
  cargarPropuestas();
  cargarEventosAdmin();

  if (esLiderOMaster) {
    renderImagesGrid();
    await cargarImagenesSitio();
    cargarPostsAdmin();
    cargarAnunciosAdmin();
    cargarEquipoYBajas();
  }

  activarPestana("avisos");
});

async function cargarLogosHeaderAdmin() {
  try {
    const snap = await getDoc(doc(db, "sitio", "imagenes"));
    if (!snap.exists()) return;
    const d = snap.data() || {};
    const mSrc = d.logoHeaderMusa || d.logo || "";
    const gSrc = d.logoGrupos || "";
    let any = false;
    if (mSrc) { const el = document.getElementById("admin-header-logo-musa"); el.src = mSrc; el.style.display = "block"; any = true; }
    if (gSrc) { const el = document.getElementById("admin-header-logo-grupos"); el.src = gSrc; el.style.display = "block"; any = true; }
    if (any) document.getElementById("admin-brand-fallback").style.display = "none";
  } catch (e) {}
}

// ================= AVISOS LOCALES + NACIONALES =================
function cargarAvisosSede() {
  const cont = document.getElementById("avisos-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const myNombre = currentUserData?.apodo || currentUserData?.nombre || myEmail;
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";

  let locales = [];
  let nacionales = [];

  function pintarCombinados() {
    const combinados = [
      ...nacionales.map((n) => ({ ...n, _esNacional: true, tipo: n.prioridad || "normal", mensaje: n.texto || "" })),
      ...locales.map((l) => ({ ...l, _esNacional: false }))
    ];
    combinados.sort((a, b) => (b.creadoEn || 0) - (a.creadoEn || 0));

    if (!combinados.length) {
      cont.innerHTML = `<p style="color:var(--text-muted); font-size:0.9rem;">No hay avisos publicados aún.</p>`;
      return;
    }

    cont.innerHTML = combinados.map((av) => {
      const enterados = Array.isArray(av.enterados) ? av.enterados : [];
      const yaEnterado = enterados.some((x) => (x.correo || "").toLowerCase() === myEmail);
      const comentarios = Array.isArray(av.comentarios) ? av.comentarios : [];
      const fechaTxt = av.creadoEn ? new Date(av.creadoEn).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) : "";

      return `
        <div class="aviso-card ${av.tipo === "importante" ? "is-importante" : ""}">
          <div class="aviso-head">
            <div>
              <span class="aviso-badge ${av.tipo === "importante" ? "importante" : ""}">${av._esNacional ? "RED NACIONAL" : (av.tipo === "importante" ? "Importante" : "Aviso")}</span>
              <h3 class="aviso-title">${escHtml(av.titulo)}</h3>
            </div>
            ${!av._esNacional && esLiderOMaster ? `<button type="button" class="btn danger small" onclick="eliminarAviso('${av.id}')">Eliminar</button>` : ""}
          </div>
          <div class="post-meta">Publicado por ${escHtml(av.autor || (av._esNacional ? "Dirección Nacional MUSA" : "Liderazgo MUSA"))} · ${fechaTxt}</div>
          <div class="aviso-body">${escHtml(av.mensaje)}</div>
          ${!av._esNacional ? `
            <div class="aviso-footer">
              <button type="button" class="enterado-btn ${yaEnterado ? "is-checked" : ""}" onclick="toggleEnterado('${av.id}', ${yaEnterado})">
                ${yaEnterado ? "✓ Enterado" : "Marcar enterado"} (${enterados.length})
              </button>
              <span class="enterados-names">${enterados.length ? "Enterados: " + enterados.map((x) => escHtml(x.nombre)).join(", ") : "Nadie ha marcado enterado aún"}</span>
            </div>
            <div class="aviso-comments">
              ${comentarios.map((c, idx) => {
                const esMio = (c.correo || "").toLowerCase() === myEmail;
                return `
                  <div class="aviso-comment-item">
                    <div class="aviso-comment-content">
                      <div class="aviso-comment-meta">${escHtml(c.autor)}</div>
                      <div>${escHtml(c.texto)}</div>
                    </div>
                    ${(esMio || esLiderOMaster) ? `
                      <div class="aviso-comment-actions">
                        ${esMio ? `<button type="button" class="comment-mini-btn edit" onclick="editarComentarioAviso('${av.id}', ${idx})">Editar</button>` : ""}
                        <button type="button" class="comment-mini-btn del" onclick="borrarComentarioAviso('${av.id}', ${idx})">Borrar</button>
                      </div>
                    ` : ""}
                  </div>
                `;
              }).join("")}
              <form class="aviso-comment-form" onsubmit="comentarAviso(event, '${av.id}')">
                <input type="text" required placeholder="Escribe un comentario o duda..." />
                <button type="submit" class="btn outline small">Comentar</button>
              </form>
            </div>
          ` : ""}
        </div>
      `;
    }).join("");
  }

  onSnapshot(collection(db, "avisos"), (snap) => {
    locales = [];
    snap.forEach((d) => locales.push({ id: d.id, ...d.data() }));
    pintarCombinados();
  });

  onSnapshot(collection(db, "nacional_avisos"), (snap) => {
    nacionales = [];
    snap.forEach((d) => {
      const data = d.data();
      const aud = data.audiencia || "ambos";
      if (aud === "ambos" || (aud === "lideres" && esLiderOMaster) || (aud === "miembros" && !esLiderOMaster)) {
        nacionales.push({ id: d.id, ...data });
      }
    });
    pintarCombinados();
  });

  window.__myNombreAviso = myNombre;
  window.__myEmailAviso = myEmail;
}

document.getElementById("aviso-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("av-status");
  const btn = document.getElementById("av-submit-btn");
  btn.disabled = true;
  st.textContent = "Publicando aviso...";
  st.className = "status-msg";
  try {
    await addDoc(collection(db, "avisos"), {
      titulo: document.getElementById("av-titulo").value.trim(),
      tipo: document.getElementById("av-tipo").value,
      mensaje: document.getElementById("av-contenido").value.trim(),
      autor: currentUserData?.apodo || currentUserData?.nombre || "Líder MUSA",
      enterados: [],
      comentarios: [],
      creadoEn: Date.now()
    });
    e.target.reset();
    st.textContent = "¡Aviso publicado!";
    st.className = "status-msg success";
  } catch (err) {
    st.textContent = "Error al publicar aviso.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

window.eliminarAviso = async (id) => {
  if (!confirm("¿Eliminar este aviso?")) return;
  await deleteDoc(doc(db, "avisos", id));
};

window.toggleEnterado = async (id, yaEnterado) => {
  const ref = doc(db, "avisos", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  let arr = Array.isArray(snap.data().enterados) ? snap.data().enterados : [];
  if (yaEnterado) {
    arr = arr.filter((x) => (x.correo || "").toLowerCase() !== window.__myEmailAviso);
  } else {
    arr.push({ correo: window.__myEmailAviso, nombre: window.__myNombreAviso });
  }
  await updateDoc(ref, { enterados: arr });
};

window.comentarAviso = async (e, id) => {
  e.preventDefault();
  const inp = e.target.querySelector("input");
  const texto = inp.value.trim();
  if (!texto) return;
  const ref = doc(db, "avisos", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const comentarios = Array.isArray(snap.data().comentarios) ? snap.data().comentarios : [];
  comentarios.push({
    autor: window.__myNombreAviso,
    correo: window.__myEmailAviso,
    texto,
    creadoEn: Date.now()
  });
  await updateDoc(ref, { comentarios });
  inp.value = "";
};

window.editarComentarioAviso = async (id, idx) => {
  const ref = doc(db, "avisos", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const comentarios = Array.isArray(snap.data().comentarios) ? [...snap.data().comentarios] : [];
  if (!comentarios[idx]) return;
  const nuevo = prompt("Editar comentario:", comentarios[idx].texto);
  if (nuevo === null || !nuevo.trim()) return;
  comentarios[idx] = { ...comentarios[idx], texto: nuevo.trim() };
  await updateDoc(ref, { comentarios });
};

window.borrarComentarioAviso = async (id, idx) => {
  if (!confirm("¿Borrar este comentario?")) return;
  const ref = doc(db, "avisos", id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const comentarios = Array.isArray(snap.data().comentarios) ? [...snap.data().comentarios] : [];
  comentarios.splice(idx, 1);
  await updateDoc(ref, { comentarios });
};

// ================= CHAT INTERNO CON BUSCADOR =================
document.getElementById("chat-search-input")?.addEventListener("input", (e) => {
  renderChatSidebar(e.target.value.trim().toLowerCase());
});

function renderChatSidebar(filtro = "") {
  const box = document.getElementById("chat-contacts-list");
  const myEmail = (auth.currentUser?.email || "").toLowerCase();
  const lista = allUsersCache.filter((u) => {
    const mail = (u.correo || "").toLowerCase();
    if (!mail || mail === myEmail) return false;
    if (!filtro) return true;
    return (
      (u.nombre || "").toLowerCase().includes(filtro) ||
      (u.apodo || "").toLowerCase().includes(filtro) ||
      (u.carrera || "").toLowerCase().includes(filtro) ||
      (u.rol || "").toLowerCase().includes(filtro)
    );
  });

  if (!lista.length) {
    box.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); padding:0.5rem;">Sin coincidencias.</p>`;
    return;
  }

  box.innerHTML = lista.map((u) => {
    const dmId = "dm_" + [myEmail, (u.correo || "").toLowerCase()].sort().join("__").replace(/[^a-z0-9_]/gi, "_");
    const label = u.apodo || u.nombre || u.correo;
    const inicial = label.charAt(0).toUpperCase();
    return `
      <button type="button" class="chat-contact-btn ${activeChatRoomId === dmId ? "is-active" : ""}" onclick="abrirChatDirecto('${dmId}', '${escHtml(label)}')">
        <span class="user-avatar-sm">${u.foto ? `<img src="${escHtml(u.foto)}" alt="" />` : escHtml(inicial)}</span>
        <div>
          <div class="chat-contact-name">${escHtml(label)}</div>
          <div class="chat-contact-role">${escHtml(u.rol || "miembro")}</div>
        </div>
      </button>
    `;
  }).join("");
}

window.abrirChatDirecto = (roomId, nombre) => {
  activeChatRoomId = roomId;
  document.getElementById("chat-active-header").textContent = `Chat con ${nombre}`;
  document.getElementById("chat-send-form").style.display = "flex";
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());

  if (unsubscribeChat) unsubscribeChat();
  const msgBox = document.getElementById("chat-messages-box");
  msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Cargando conversación...</p>`;

  const q = query(collection(db, "chats", roomId, "messages"), orderBy("creadoEn", "asc"));
  unsubscribeChat = onSnapshot(q, (snap) => {
    const myEmail = (auth.currentUser?.email || "").toLowerCase();
    if (snap.empty) {
      msgBox.innerHTML = `<p style="font-size:0.84rem; color:var(--text-muted); margin:auto;">Aún no hay mensajes. ¡Saluda!</p>`;
      return;
    }
    msgBox.innerHTML = snap.docs.map((d) => {
      const m = d.data();
      if (m.tipo === "sistema") {
        return `<div class="chat-bubble system"><div>${escHtml(m.texto)}</div></div>`;
      }
      const mine = (m.correo || "").toLowerCase() === myEmail;
      return `
        <div class="chat-bubble ${mine ? "mine" : ""}">
          <div class="chat-bubble-meta">${escHtml(m.autor || "")}</div>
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
  const inp = document.getElementById("chat-message-input");
  const texto = inp.value.trim();
  if (!texto) return;
  inp.value = "";
  await addDoc(collection(db, "chats", activeChatRoomId, "messages"), {
    autor: currentUserData?.apodo || currentUserData?.nombre || auth.currentUser?.email || "Integrante",
    correo: auth.currentUser?.email || "",
    texto,
    creadoEn: Date.now()
  });
});

// ================= IMÁGENES DEL SITIO =================
const SITIO_IMG_SLOTS = [
  { key: "logoHeaderMusa", label: "Logo MUSA (Header)", isLogo: true },
  { key: "logoGrupos", label: "Logo Grupos Estudiantiles (Header)", isLogo: true },
  { key: "fotoPortada", label: "Foto principal de portada", isLogo: false },
  { key: "fotoQuienes", label: "Foto ¿Quiénes somos?", isLogo: false },
  { key: "fotoEnfermeria", label: "Foto Núcleo de Enfermería", isLogo: false },
  { key: "fotoEje1", label: "Foto Eje 1", isLogo: false },
  { key: "fotoEje2", label: "Foto Eje 2", isLogo: false },
  { key: "fotoEje3", label: "Foto Eje 3", isLogo: false }
];

function renderImagesGrid() {
  const grid = document.getElementById("images-grid");
  grid.innerHTML = SITIO_IMG_SLOTS.map((slot) => {
    const val = imgsEditState[slot.key] || "";
    return `
      <div class="img-slot">
        <div class="img-slot-title">${escHtml(slot.label)}</div>
        <div class="img-preview-box ${slot.isLogo ? "is-logo" : ""}">
          ${val ? `<img src="${escHtml(val)}" alt="" />` : "Sin imagen"}
        </div>
        <div class="img-slot-actions">
          <label class="btn outline small" style="cursor:pointer;">
            Subir archivo
            <input type="file" accept="image/*" style="display:none;" onchange="onSlotImgFileChange(event, '${slot.key}')" />
          </label>
          <button type="button" class="btn danger small" onclick="limpiarSlotImg('${slot.key}')">Quitar</button>
        </div>
        <input type="url" value="${val.startsWith("data:") ? "" : escHtml(val)}" placeholder="O URL directa (https://...)" oninput="onSlotImgUrlChange(event, '${slot.key}')" />
      </div>
    `;
  }).join("");
}

window.onSlotImgFileChange = (e, key) => {
  leerImagenComprimida(e.target.files[0], key.startsWith("logo") ? 500 : 900, 0.8, (dataUrl) => {
    imgsEditState[key] = dataUrl;
    renderImagesGrid();
  });
};

window.onSlotImgUrlChange = (e, key) => {
  imgsEditState[key] = e.target.value.trim();
};

window.limpiarSlotImg = (key) => {
  imgsEditState[key] = "";
  renderImagesGrid();
};

async function cargarImagenesSitio() {
  try {
    const snap = await getDoc(doc(db, "sitio", "imagenes"));
    if (snap.exists()) {
      const d = snap.data() || {};
      SITIO_IMG_SLOTS.forEach((s) => {
        imgsEditState[s.key] = s.key === "logoHeaderMusa" ? (d.logoHeaderMusa || d.logo || "") : (d[s.key] || "");
      });
    }
    renderImagesGrid();
  } catch (e) {}
}

document.getElementById("save-images-btn").addEventListener("click", async () => {
  const st = document.getElementById("images-status");
  st.textContent = "Guardando imágenes...";
  st.className = "status-msg";
  try {
    const payload = { ...imgsEditState, logo: imgsEditState.logoHeaderMusa || "" };
    await setDoc(doc(db, "sitio", "imagenes"), payload, { merge: true });
    st.textContent = "¡Imágenes guardadas correctamente!";
    st.className = "status-msg success";
    cargarLogosHeaderAdmin();
  } catch (err) {
    st.textContent = "Error al guardar imágenes.";
    st.className = "status-msg error";
  }
});

// ================= PUBLICACIONES DEL BLOG =================
function renderPostGallery() {
  const gal = document.getElementById("post-img-gallery");
  const empty = document.getElementById("post-img-empty");
  if (!postImagenesLista.length) {
    gal.innerHTML = "";
    empty.style.display = "block";
    return;
  }
  empty.style.display = "none";
  gal.innerHTML = postImagenesLista.map((src, idx) => `
    <div class="post-thumb">
      <img src="${escHtml(src)}" alt="" />
      <button type="button" class="post-thumb-remove" onclick="quitarImgPost(${idx})">✕</button>
    </div>
  `).join("");
}

window.quitarImgPost = (idx) => {
  postImagenesLista.splice(idx, 1);
  renderPostGallery();
};

document.getElementById("post-img-file").addEventListener("change", (e) => {
  [...(e.target.files || [])].forEach((file) => {
    leerImagenComprimida(file, 900, 0.8, (dataUrl) => {
      postImagenesLista.push(dataUrl);
      renderPostGallery();
    });
  });
  e.target.value = "";
});

document.getElementById("post-img-add-url").addEventListener("click", () => {
  const inp = document.getElementById("post-img-url");
  const url = inp.value.trim();
  if (!url) return;
  postImagenesLista.push(url);
  inp.value = "";
  renderPostGallery();
});

document.getElementById("post-img-clear").addEventListener("click", () => {
  postImagenesLista = [];
  renderPostGallery();
});

function limpiarFormPost() {
  document.getElementById("post-form").reset();
  document.getElementById("post-id").value = "";
  postImagenesLista = [];
  renderPostGallery();
  document.getElementById("post-form-heading").textContent = "NUEVA PUBLICACIÓN";
  document.getElementById("post-submit-btn").textContent = "Publicar entrada";
  document.getElementById("post-cancel-btn").style.display = "none";
}

document.getElementById("post-cancel-btn").addEventListener("click", limpiarFormPost);

document.getElementById("post-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("post-status");
  const btn = document.getElementById("post-submit-btn");
  btn.disabled = true;
  st.textContent = "Guardando publicación...";
  st.className = "status-msg";

  const payload = {
    tipo: "post",
    titulo: document.getElementById("post-titulo").value.trim(),
    fechaOrden: document.getElementById("post-fecha-orden").value,
    fecha: document.getElementById("post-fecha").value.trim(),
    tags: document.getElementById("post-tags").value.split(",").map((t) => t.trim()).filter(Boolean),
    imagenes: [...postImagenesLista],
    imagen: postImagenesLista[0] || "",
    resumen: document.getElementById("post-resumen").value.trim(),
    contenido: document.getElementById("post-contenido").value.trim(),
    creadoEn: Date.now()
  };

  try {
    const editId = document.getElementById("post-id").value;
    if (editId) {
      await setDoc(doc(db, "sitio", editId), payload, { merge: true });
    } else {
      await setDoc(doc(db, "sitio", `post_${Date.now()}`), payload);
    }
    st.textContent = "¡Publicación guardada!";
    st.className = "status-msg success";
    limpiarFormPost();
    cargarPostsAdmin();
  } catch (err) {
    st.textContent = "Error al guardar publicación.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

async function cargarPostsAdmin() {
  const cont = document.getElementById("posts-admin-list");
  const snap = await getDocs(collection(db, "sitio"));
  const posts = [];
  snap.forEach((d) => {
    const data = d.data();
    if (d.id.startsWith("post_") || data.tipo === "post") posts.push({ id: d.id, ...data });
  });
  posts.sort((a, b) => (b.fechaOrden || "").localeCompare(a.fechaOrden || "") || (b.creadoEn || 0) - (a.creadoEn || 0));
  window.__postsAdminCache = posts;

  cont.innerHTML = posts.length ? posts.map((p) => `
    <div class="post-item">
      <div class="post-item-info">
        <div class="post-meta">${escHtml(p.fecha || p.fechaOrden || "")}</div>
        <h3>${escHtml(p.titulo)}</h3>
        <p style="font-size:0.88rem; color:var(--text-muted);">${escHtml(p.resumen || "")}</p>
      </div>
      <div class="post-item-actions">
        <button type="button" class="btn outline small" onclick="editarPostAdmin('${p.id}')">Editar</button>
        <button type="button" class="btn danger small" onclick="eliminarPostAdmin('${p.id}')">Eliminar</button>
      </div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay publicaciones en el blog.</p>`;
}

window.editarPostAdmin = (id) => {
  const p = (window.__postsAdminCache || []).find((x) => x.id === id);
  if (!p) return;
  document.getElementById("post-form-details").open = true;
  document.getElementById("post-id").value = p.id;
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
  document.getElementById("post-cancel-btn").style.display = "inline-flex";
};

window.eliminarPostAdmin = async (id) => {
  if (!confirm("¿Eliminar esta publicación?")) return;
  await deleteDoc(doc(db, "sitio", id));
  cargarPostsAdmin();
};

// ================= PRÓXIMAS ACTIVIDADES + ANUNCIOS + ASISTENCIA =================
function agregarPanelEv(titulo = "", contenido = "") {
  const list = document.getElementById("ev-paneles-list");
  document.getElementById("ev-paneles-empty").style.display = "none";
  const div = document.createElement("div");
  div.className = "builder-item";
  div.innerHTML = `
    <div class="builder-item-top"><span>Pestaña</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div>
    <div class="form-group"><input type="text" class="ev-p-tit" value="${escHtml(titulo)}" placeholder="Título (Ej. Requisitos)" /></div>
    <div class="form-group" style="margin-bottom:0;"><textarea class="ev-p-cont" rows="2" placeholder="Contenido (Markdown)">${escHtml(contenido)}</textarea></div>
  `;
  list.appendChild(div);
}

function agregarProgEv(tipo = "actividad", item = {}) {
  const list = document.getElementById("ev-programa-list");
  document.getElementById("ev-programa-empty").style.display = "none";
  const div = document.createElement("div");
  div.className = "builder-item";
  div.dataset.tipo = tipo;
  if (tipo === "descanso") {
    div.innerHTML = `
      <div class="builder-item-top"><span>Descanso</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div>
      <input type="text" class="ev-pr-txt" value="${escHtml(item.texto || "Receso")}" placeholder="Texto del descanso" />
    `;
  } else {
    div.innerHTML = `
      <div class="builder-item-top"><span>Actividad</span><button type="button" class="btn danger small" onclick="this.closest('.builder-item').remove()">Quitar</button></div>
      <div class="form-row-3" style="margin-bottom:0;">
        <input type="text" class="ev-pr-hora" value="${escHtml(item.hora || "")}" placeholder="Hora" />
        <input type="text" class="ev-pr-act" value="${escHtml(item.actividad || "")}" placeholder="Actividad" />
        <input type="text" class="ev-pr-imp" value="${escHtml(item.imparte || "")}" placeholder="Imparte" />
      </div>
    `;
  }
  list.appendChild(div);
}

document.getElementById("add-panel-btn").addEventListener("click", () => agregarPanelEv());
document.getElementById("add-prog-act-btn").addEventListener("click", () => agregarProgEv("actividad"));
document.getElementById("add-prog-break-btn").addEventListener("click", () => agregarProgEv("descanso"));

function renderEvFlyerPreview() {
  const box = document.getElementById("ev-flyer-preview");
  const url = document.getElementById("ev-flyer-url").value.trim();
  const src = evFlyerBase64 || url;
  box.innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin flyer seleccionado";
}

document.getElementById("ev-flyer-file").addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files[0], 900, 0.8, (dataUrl) => {
    evFlyerBase64 = dataUrl;
    renderEvFlyerPreview();
  });
});
document.getElementById("ev-flyer-url").addEventListener("input", renderEvFlyerPreview);
document.getElementById("ev-flyer-clear").addEventListener("click", () => {
  evFlyerBase64 = "";
  document.getElementById("ev-flyer-url").value = "";
  renderEvFlyerPreview();
});

function limpiarFormEvento() {
  document.getElementById("ev-form").reset();
  document.getElementById("ev-id").value = "";
  evFlyerBase64 = "";
  renderEvFlyerPreview();
  document.getElementById("ev-paneles-list").innerHTML = "";
  document.getElementById("ev-programa-list").innerHTML = "";
  document.getElementById("ev-paneles-empty").style.display = "block";
  document.getElementById("ev-programa-empty").style.display = "block";
  document.getElementById("ev-form-heading").textContent = "NUEVA ACTIVIDAD / EVENTO";
  document.getElementById("ev-submit-btn").textContent = "Publicar actividad";
  document.getElementById("ev-cancel-btn").style.display = "none";
}
document.getElementById("ev-cancel-btn").addEventListener("click", limpiarFormEvento);

document.getElementById("ev-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("ev-status");
  const btn = document.getElementById("ev-submit-btn");
  btn.disabled = true;
  st.textContent = "Guardando actividad...";
  st.className = "status-msg";

  const panelesInfo = [...document.querySelectorAll("#ev-paneles-list .builder-item")].map((b) => ({
    titulo: b.querySelector(".ev-p-tit").value.trim(),
    contenido: b.querySelector(".ev-p-cont").value.trim()
  })).filter((p) => p.titulo || p.contenido);

  const programaEvento = [...document.querySelectorAll("#ev-programa-list .builder-item")].map((b) => {
    if (b.dataset.tipo === "descanso") return { tipo: "descanso", texto: b.querySelector(".ev-pr-txt").value.trim() };
    return {
      tipo: "actividad",
      hora: b.querySelector(".ev-pr-hora").value.trim(),
      actividad: b.querySelector(".ev-pr-act").value.trim(),
      imparte: b.querySelector(".ev-pr-imp").value.trim()
    };
  }).filter((r) => r.texto || r.actividad);

  const preguntasExtra = document.getElementById("ev-preguntas-extra").value.split("\n").map((x) => x.trim()).filter(Boolean);
  const flyer = evFlyerBase64 || document.getElementById("ev-flyer-url").value.trim();

  const payload = {
    destacar: document.getElementById("ev-destacar").checked,
    requiereQR: document.getElementById("ev-requiere-qr").checked,
    titulo: document.getElementById("ev-titulo").value.trim(),
    fechaOrden: document.getElementById("ev-fecha-orden").value,
    fecha: document.getElementById("ev-fecha").value.trim(),
    hora: document.getElementById("ev-hora").value.trim(),
    lugar: document.getElementById("ev-lugar").value.trim(),
    colorFondo: document.getElementById("ev-color-fondo").value,
    colorAcento: document.getElementById("ev-color-acento").value,
    habilitarRegistro: document.getElementById("ev-registro").value === "true",
    flyer,
    descripcionRapida: document.getElementById("ev-desc-rapida").value.trim(),
    infoCompleta: document.getElementById("ev-info-completa").value.trim(),
    panelesInfo,
    programaEvento,
    preguntasExtra
  };

  try {
    const editId = document.getElementById("ev-id").value;
    if (editId) {
      await updateDoc(doc(db, "eventos", editId), payload);
    } else {
      await addDoc(collection(db, "eventos"), { ...payload, creadoEn: Date.now() });
    }
    st.textContent = "¡Actividad guardada!";
    st.className = "status-msg success";
    limpiarFormEvento();
    cargarEventosAdmin();
  } catch (err) {
    st.textContent = "Error al guardar actividad.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

async function cargarEventosAdmin() {
  const cont = document.getElementById("events-admin-list");
  const snap = await getDocs(collection(db, "eventos"));
  allEventsCache = [];
  snap.forEach((d) => allEventsCache.push({ id: d.id, ...d.data() }));
  allEventsCache.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));

  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  cont.innerHTML = allEventsCache.length ? allEventsCache.map((ev) => `
    <div class="post-item">
      <div class="post-item-info">
        <div class="post-meta">${escHtml(ev.fecha || "")} · ${escHtml(ev.hora || "")} · ${escHtml(ev.lugar || "")}</div>
        <h3>
          ${escHtml(ev.titulo)}
          ${ev.destacar ? `<span class="pill-tag">DESTACADO</span>` : ""}
          ${ev.requiereQR ? `<span class="pill-tag qr">QR</span>` : ""}
        </h3>
        <p style="font-size:0.88rem; color:var(--text-muted);">${escHtml(ev.descripcionRapida || "")}</p>
      </div>
      <div class="post-item-actions">
        <button type="button" class="btn small" onclick="abrirInscritosEvento('${ev.id}', '${escHtml(ev.titulo)}')">
          ${esLiderOMaster ? "Inscritos y Asistencia" : "Pasar Asistencia"}
        </button>
        ${esLiderOMaster ? `
          <button type="button" class="btn outline small" onclick="editarEventoAdmin('${ev.id}')">Editar</button>
          <button type="button" class="btn danger small" onclick="eliminarEventoAdmin('${ev.id}')">Eliminar</button>
        ` : ""}
      </div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay actividades registradas.</p>`;
}

window.editarEventoAdmin = (id) => {
  const ev = allEventsCache.find((x) => x.id === id);
  if (!ev) return;
  document.getElementById("ev-create-card").open = true;
  document.getElementById("ev-id").value = ev.id;
  document.getElementById("ev-destacar").checked = Boolean(ev.destacar);
  document.getElementById("ev-requiere-qr").checked = Boolean(ev.requiereQR);
  document.getElementById("ev-titulo").value = ev.titulo || "";
  document.getElementById("ev-fecha-orden").value = ev.fechaOrden || "";
  document.getElementById("ev-fecha").value = ev.fecha || "";
  document.getElementById("ev-hora").value = ev.hora || "";
  document.getElementById("ev-lugar").value = ev.lugar || "";
  document.getElementById("ev-color-fondo").value = ev.colorFondo || "#fcfbf5";
  document.getElementById("ev-color-acento").value = ev.colorAcento || "#4a145c";
  document.getElementById("ev-registro").value = ev.habilitarRegistro === false ? "false" : "true";
  evFlyerBase64 = (ev.flyer || "").startsWith("data:") ? ev.flyer : "";
  document.getElementById("ev-flyer-url").value = (ev.flyer || "").startsWith("data:") ? "" : (ev.flyer || "");
  renderEvFlyerPreview();
  document.getElementById("ev-desc-rapida").value = ev.descripcionRapida || "";
  document.getElementById("ev-info-completa").value = ev.infoCompleta || "";

  document.getElementById("ev-paneles-list").innerHTML = "";
  (ev.panelesInfo || []).forEach((p) => agregarPanelEv(p.titulo, p.contenido));
  document.getElementById("ev-programa-list").innerHTML = "";
  (ev.programaEvento || []).forEach((r) => agregarProgEv(r.tipo || "actividad", r));
  document.getElementById("ev-preguntas-extra").value = (ev.preguntasExtra || []).join("\n");

  document.getElementById("ev-form-heading").textContent = "EDITAR ACTIVIDAD / EVENTO";
  document.getElementById("ev-submit-btn").textContent = "Guardar cambios";
  document.getElementById("ev-cancel-btn").style.display = "inline-flex";
};

window.eliminarEventoAdmin = async (id) => {
  if (!confirm("¿Eliminar este evento?")) return;
  await deleteDoc(doc(db, "eventos", id));
  cargarEventosAdmin();
};

// Anuncios del carrusel
document.getElementById("anuncio-mostrar-btn").addEventListener("change", (e) => {
  document.getElementById("anuncio-btn-fields").style.display = e.target.checked ? "grid" : "none";
});

function renderAnuncioImgPreview() {
  const box = document.getElementById("anuncio-img-preview");
  const src = anuncioImgBase64 || document.getElementById("anuncio-img-url").value.trim();
  box.innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin imagen";
}
document.getElementById("anuncio-img-file").addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files[0], 800, 0.8, (dataUrl) => { anuncioImgBase64 = dataUrl; renderAnuncioImgPreview(); });
});
document.getElementById("anuncio-img-url").addEventListener("input", renderAnuncioImgPreview);
document.getElementById("anuncio-img-clear").addEventListener("click", () => { anuncioImgBase64 = ""; document.getElementById("anuncio-img-url").value = ""; renderAnuncioImgPreview(); });

document.getElementById("anuncio-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    titulo: document.getElementById("anuncio-titulo").value.trim(),
    descripcionRapida: document.getElementById("anuncio-desc").value.trim(),
    imagen: anuncioImgBase64 || document.getElementById("anuncio-img-url").value.trim(),
    mostrarBoton: document.getElementById("anuncio-mostrar-btn").checked,
    botonTexto: document.getElementById("anuncio-btn-texto").value.trim(),
    botonLink: document.getElementById("anuncio-btn-link").value.trim()
  };
  const editId = document.getElementById("anuncio-id").value;
  if (editId) await updateDoc(doc(db, "anuncios_carrusel", editId), payload);
  else await addDoc(collection(db, "anuncios_carrusel"), { ...payload, creadoEn: Date.now() });
  e.target.reset();
  anuncioImgBase64 = "";
  document.getElementById("anuncio-id").value = "";
  renderAnuncioImgPreview();
  cargarAnunciosAdmin();
});

async function cargarAnunciosAdmin() {
  const cont = document.getElementById("anuncios-admin-list");
  const snap = await getDocs(collection(db, "anuncios_carrusel"));
  const arr = [];
  snap.forEach((d) => arr.push({ id: d.id, ...d.data() }));
  cont.innerHTML = arr.length ? arr.map((a) => `
    <div class="post-item">
      <div class="post-item-info"><h3>${escHtml(a.titulo)}</h3><p style="font-size:0.86rem; color:var(--text-muted);">${escHtml(a.descripcionRapida || "")}</p></div>
      <div class="post-item-actions"><button type="button" class="btn danger small" onclick="borrarAnuncio('${a.id}')">Eliminar</button></div>
    </div>
  `).join("") : `<p style="font-size:0.86rem; color:var(--text-muted);">Sin anuncios extra en el carrusel.</p>`;
}
window.borrarAnuncio = async (id) => { await deleteDoc(doc(db, "anuncios_carrusel", id)); cargarAnunciosAdmin(); };

// Inscritos y asistencia (manual y QR)
const regModal = document.getElementById("registrations-modal");
document.getElementById("close-reg-modal").addEventListener("click", () => regModal.classList.remove("open"));
regModal.addEventListener("click", (e) => { if (e.target === regModal) regModal.classList.remove("open"); });

window.abrirInscritosEvento = async (eventId, titulo) => {
  currentRegistradosEventId = eventId;
  currentRegistradosEventTitle = titulo;
  document.getElementById("reg-modal-title").textContent = titulo;
  const body = document.getElementById("reg-modal-body");
  body.innerHTML = "Cargando inscritos...";
  regModal.classList.add("open");

  const snap = await getDocs(collection(db, "registros_eventos"));
  currentRegistradosList = [];
  snap.forEach((d) => {
    const data = d.data();
    if (data.eventoId === eventId) currentRegistradosList.push({ id: d.id, ...data });
  });

  renderInscritosModalBody();
};

function renderInscritosModalBody() {
  const body = document.getElementById("reg-modal-body");
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  const ev = allEventsCache.find((x) => x.id === currentRegistradosEventId);

  body.innerHTML = `
    <div style="display:flex; gap:0.5rem; flex-wrap:wrap; margin-bottom:1rem;">
      ${ev?.requiereQR ? `<button type="button" class="btn small" onclick="abrirEscanerQR()">Escanear QR</button>` : ""}
      ${esLiderOMaster ? `<button type="button" class="btn outline small" onclick="descargarCsvInscritos()">Exportar CSV</button>` : ""}
    </div>
    ${!currentRegistradosList.length ? `<p style="color:var(--text-muted);">Sin inscritos registrados.</p>` : `
      <div class="table-wrap">
        <table class="musa-table">
          <thead><tr><th>Nombre</th><th>Matrícula</th><th>Carrera / Sem.</th>${esLiderOMaster ? "<th>Correo</th>" : ""}<th>Asistencia</th></tr></thead>
          <tbody>
            ${currentRegistradosList.map((r) => `
              <tr>
                <td><strong>${escHtml(r.nombre)}</strong></td>
                <td>${escHtml(r.matricula || "-")}</td>
                <td>${escHtml(r.programa || "-")} (${escHtml(r.semestre || "-")}°)</td>
                ${esLiderOMaster ? `<td>${escHtml(r.correo || "-")}</td>` : ""}
                <td>
                  <input type="checkbox" class="att-checkbox" ${r.asistio ? "checked" : ""} onchange="marcarAsistenciaManual('${r.id}', this.checked)" />
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `}
  `;
}

window.marcarAsistenciaManual = async (regId, estado) => {
  await updateDoc(doc(db, "registros_eventos", regId), { asistio: estado });
  const item = currentRegistradosList.find((r) => r.id === regId);
  if (item) item.asistio = estado;
};

window.descargarCsvInscritos = () => {
  if (!currentRegistradosList.length) return;
  const rows = [["Nombre", "Correo", "Matricula", "Programa", "Semestre", "Asistio"]];
  currentRegistradosList.forEach((r) => rows.push([r.nombre, r.correo, r.matricula, r.programa, r.semestre, r.asistio ? "SI" : "NO"]));
  const csv = rows.map((row) => row.map((v) => `"${String(v || "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `inscritos-${currentRegistradosEventTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`;
  a.click();
};

// Escáner QR de asistencia
const scannerModal = document.getElementById("scanner-modal");
window.abrirEscanerQR = () => {
  scannerModal.classList.add("open");
  document.getElementById("scan-result-card").style.display = "none";
  qrScanner = new Html5Qrcode("qr-reader");
  qrScanner.start({ facingMode: "environment" }, { fps: 10, qrbox: 220 }, async (decodedText) => {
    const parts = decodedText.split("|");
    const resCard = document.getElementById("scan-result-card");
    if (parts[0] === "MUSA" && parts[1] === currentRegistradosEventId && parts[2]) {
      await updateDoc(doc(db, "registros_eventos", parts[2]), { asistio: true });
      const reg = currentRegistradosList.find((r) => r.id === parts[2]);
      if (reg) reg.asistio = true;
      lastScannedInfo = parts[2];
      resCard.className = "scan-result-card";
      resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "✓ Asistencia registrada";
      document.getElementById("scan-result-info").innerHTML = `
        <div><strong>Nombre:</strong> ${escHtml(reg?.nombre || parts[2])}</div>
        <div><strong>Matrícula:</strong> ${escHtml(reg?.matricula || "-")}</div>
      `;
      document.getElementById("scan-undo-btn").style.display = "inline-flex";
      renderInscritosModalBody();
    } else {
      resCard.className = "scan-result-card is-error";
      resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "QR no válido";
      document.getElementById("scan-result-info").innerHTML = `<div>El código no corresponde a este evento.</div>`;
    }
  }).catch(() => {});
};

document.getElementById("scan-undo-btn").addEventListener("click", async () => {
  if (!lastScannedInfo) return;
  await updateDoc(doc(db, "registros_eventos", lastScannedInfo), { asistio: false });
  const reg = currentRegistradosList.find((r) => r.id === lastScannedInfo);
  if (reg) reg.asistio = false;
  document.getElementById("scan-result-card").style.display = "none";
  renderInscritosModalBody();
});

document.getElementById("scan-next-btn").addEventListener("click", () => {
  document.getElementById("scan-result-card").style.display = "none";
});

async function cerrarEscanerQR() {
  if (qrScanner) { try { await qrScanner.stop(); } catch (e) {} qrScanner = null; }
  scannerModal.classList.remove("open");
}
document.getElementById("close-scanner-modal").addEventListener("click", cerrarEscanerQR);

// ================= PROPUESTAS (FORMATO MUSA + JEFATURA + OBSERVACIONES) =================
const PASOS_PROP = ["Recibida", "Revisión liderazgo", "Jefatura Grupos Estudiantiles", "Aprobada"];

function renderStepperProp(estado, motivoRechazo) {
  if (estado === "rechazada") {
    return `
      <div class="prop-rejected-wrap">
        <div class="prop-rejected-circle">✕</div>
        <div class="prop-rejected-title">Propuesta no aprobada</div>
        <div class="prop-rejected-box">
          <div class="prop-rejected-motivo">${escHtml(motivoRechazo || "Sin motivo especificado.")}</div>
        </div>
      </div>
    `;
  }
  const mapIdx = { recibida: 0, revision_lideres: 1, jefatura: 2, aprobada: 3 };
  const idx = mapIdx[estado] ?? 0;
  return `
    <div class="prop-stepper">
      ${PASOS_PROP.map((lbl, i) => `
        <div class="prop-step ${i <= idx ? "is-done" : ""}">
          <div class="prop-circle">${i <= idx ? "✓" : (i + 1)}</div>
          <div class="prop-step-label">${lbl}</div>
        </div>
      `).join("")}
    </div>
  `;
}

function cargarPropuestas() {
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  const myEmail = (auth.currentUser?.email || "").toLowerCase();

  onSnapshot(collection(db, "propuestas"), (snap) => {
    const lista = [];
    snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.actualizadoEn || b.creadoEn || 0) - (a.actualizadoEn || a.creadoEn || 0));
    window.__propuestasCache = lista;

    if (esLiderOMaster) {
      const box = document.getElementById("master-propuestas-list");
      box.innerHTML = lista.length ? lista.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header">
            <div>
              <h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3>
              <div class="post-meta">Por ${escHtml(p.proponenteNombre)} (${escHtml(p.proponenteCorreo)}) · ${escHtml(p.tipoActividad || "")} · Lugar: ${escHtml(p.lugarTentativo || "-")}</div>
            </div>
            <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button>
          </div>
          ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
          <div class="form-group" style="margin-top:0.75rem; margin-bottom:0.65rem;">
            <label for="obs-${p.id}">Observaciones (responsables / Jefatura — no editable por el proponente)</label>
            <input type="text" id="obs-${p.id}" value="${escHtml(p.observacionesResponsables || "")}" placeholder="Escribe observaciones o acuerdos..." />
          </div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'revision_lideres')">Revisión liderazgo</button>
            <button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'jefatura')">Jefatura Grupos Estudiantiles</button>
            <button type="button" class="btn success small" onclick="cambiarEstadoPropuesta('${p.id}', 'aprobada')">Aprobar</button>
            <button type="button" class="btn danger small" onclick="rechazarPropuesta('${p.id}')">No aprobar</button>
          </div>
        </div>
      `).join("") : `<p style="color:var(--text-muted);">No hay propuestas enviadas.</p>`;
    } else {
      const mias = lista.filter((p) => (p.proponenteCorreo || "").toLowerCase() === myEmail);
      const box = document.getElementById("my-propuestas-list");
      box.innerHTML = mias.length ? mias.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header">
            <div>
              <h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3>
              <div class="post-meta">${escHtml(p.fechasTentativas || "")} · ${escHtml(p.lugarTentativo || "")}</div>
            </div>
            <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button>
          </div>
          ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
          ${p.observacionesResponsables ? `<div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0;"><strong>Observaciones (no editable)</strong>${escHtml(p.observacionesResponsables)}</div>` : ""}
        </div>
      `).join("") : `<p style="color:var(--text-muted);">Aún no has enviado propuestas.</p>`;
    }
  });
}

window.verDetallePropuesta = (id) => {
  const p = (window.__propuestasCache || []).find((x) => x.id === id);
  if (!p) return;
  document.getElementById("prop-modal-title").textContent = p.nombreActividad || "Detalle de Propuesta";
  document.getElementById("prop-modal-body").innerHTML = `
    <div class="prop-detail-block"><strong>Datos del proponente</strong>${escHtml(p.proponenteNombre)} · ${escHtml(p.proponenteCorreo)} · Tel: ${escHtml(p.telefono || "-")}</div>
    <div class="prop-detail-block"><strong>Datos generales</strong>Tipo: ${escHtml(p.tipoActividad || "-")} · Pilar: ${escHtml(p.pilarMusa || "-")}<br>Fechas tentativas: ${escHtml(p.fechasTentativas || "-")} · Lugar requerido: ${escHtml(p.lugarTentativo || "-")}<br>Créditos: ${escHtml((p.creditos || []).join(", ") || "No aplica")}</div>
    <div class="prop-detail-block"><strong>Objetivo general</strong>${escHtml(p.objetivoGeneral || "-")}</div>
    <div class="prop-detail-block"><strong>Justificación y población</strong>${escHtml(p.justificacion || "-")}<br><br>Población objetivo: ${escHtml(p.poblacionObjetivo || "-")} · Asistentes esperados: ${escHtml(p.asistentesEsperados || "-")}</div>
    <div class="prop-detail-block"><strong>Descripción detallada y cronograma</strong>${escHtml(p.descripcionDetallada || "-")}<hr style="margin:0.55rem 0;"><strong>Cronograma:</strong><br>${escHtml(p.cronograma || "-")}</div>
    <div class="prop-detail-block"><strong>Recursos y presupuesto</strong>Humanos: ${escHtml(p.recursosHumanos || "-")}<br>Materiales / Técnicos: ${escHtml(p.recursosMateriales || "-")}<br>Presupuesto: ${escHtml(p.presupuesto || "No aplica")}</div>
    <div class="prop-detail-block"><strong>Indicadores y anexos</strong>Indicadores: ${escHtml(p.indicadores || "-")}<br>Anexos: ${escHtml(p.anexos || "Ninguno")}</div>
    <div class="prop-detail-block"><strong>Observaciones (no editable)</strong>${escHtml(p.observacionesResponsables || "Sin observaciones registradas.")}</div>
  `;
  document.getElementById("prop-detail-modal").classList.add("open");
};

document.getElementById("close-prop-modal").addEventListener("click", () => {
  document.getElementById("prop-detail-modal").classList.remove("open");
});

window.cambiarEstadoPropuesta = async (id, nuevoEstado) => {
  const obsVal = document.getElementById(`obs-${id}`)?.value.trim() || "";
  await updateDoc(doc(db, "propuestas", id), {
    estado: nuevoEstado,
    observacionesResponsables: obsVal,
    actualizadoEn: Date.now()
  });
};

window.rechazarPropuesta = async (id) => {
  const motivo = prompt("Motivo por el que no se aprueba:");
  if (motivo === null) return;
  const obsVal = document.getElementById(`obs-${id}`)?.value.trim() || "";
  await updateDoc(doc(db, "propuestas", id), {
    estado: "rechazada",
    motivoRechazo: motivo.trim(),
    observacionesResponsables: obsVal || motivo.trim(),
    actualizadoEn: Date.now()
  });
};

document.getElementById("prop-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("prop-status");
  const btn = document.getElementById("prop-submit-btn");
  btn.disabled = true;
  st.textContent = "Enviando propuesta...";
  st.className = "status-msg";

  const creditos = [...document.querySelectorAll(".prop-credito-chk:checked")].map((c) => c.value);
  try {
    await addDoc(collection(db, "propuestas"), {
      proponenteNombre: currentUserData?.nombre || currentUserData?.apodo || "",
      proponenteCorreo: (auth.currentUser?.email || "").toLowerCase(),
      telefono: document.getElementById("prop-telefono").value.trim(),
      nombreActividad: document.getElementById("prop-nombre").value.trim(),
      tipoActividad: document.getElementById("prop-tipo").value,
      creditos,
      fechasTentativas: document.getElementById("prop-fechas").value.trim(),
      lugarTentativo: document.getElementById("prop-lugar").value.trim(),
      pilarMusa: document.getElementById("prop-pilar").value,
      objetivoGeneral: document.getElementById("prop-objetivo").value.trim(),
      justificacion: document.getElementById("prop-justificacion").value.trim(),
      poblacionObjetivo: document.getElementById("prop-poblacion").value.trim(),
      asistentesEsperados: document.getElementById("prop-asistentes").value.trim(),
      descripcionDetallada: document.getElementById("prop-descripcion").value.trim(),
      cronograma: document.getElementById("prop-cronograma").value.trim(),
      recursosHumanos: document.getElementById("prop-rec-humanos").value.trim(),
      recursosMateriales: document.getElementById("prop-rec-materiales").value.trim(),
      presupuesto: document.getElementById("prop-presupuesto").value.trim(),
      indicadores: document.getElementById("prop-indicadores").value.trim(),
      anexos: document.getElementById("prop-anexos").value.trim(),
      observacionesResponsables: "",
      estado: "recibida",
      creadoEn: Date.now(),
      actualizadoEn: Date.now()
    });
    e.target.reset();
    document.getElementById("prop-proponente-nombre").value = currentUserData?.nombre || "";
    document.getElementById("prop-proponente-correo").value = auth.currentUser?.email || "";
    st.textContent = "¡Propuesta enviada!";
    st.className = "status-msg success";
  } catch (err) {
    st.textContent = "Error al enviar propuesta.";
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

// ================= EQUIPO MUSA + EDICIÓN EXCLUSIVA DEL MASTER + PADRÓN + BAJAS =================
const teamProgSel = document.getElementById("team-programa");
teamProgSel?.addEventListener("change", () => {
  const esOtro = teamProgSel.value === "__OTRA__";
  const wrap = document.getElementById("team-programa-otro-wrap");
  const inp = document.getElementById("team-programa-otro");
  if (wrap) wrap.style.display = esOtro ? "block" : "none";
  if (inp) inp.required = esOtro;
});

async function cargarEquipoYBajas() {
  const esMaster = currentUserRole === "master";

  const pwdCard = document.getElementById("pwd-requests-card");
  const pwdSnap = await getDocs(collection(db, "solicitudes_password"));
  const pwdList = [];
  pwdSnap.forEach((d) => { if (d.data().estado !== "resuelta") pwdList.push({ id: d.id, ...d.data() }); });
  pwdCard.style.display = pwdList.length ? "block" : "none";
  document.getElementById("pwd-requests-list").innerHTML = pwdList.map((p) => `
    <div class="post-item is-alert">
      <div class="post-item-info"><h3>${escHtml(p.correo)}</h3><p style="font-size:0.86rem;">${escHtml(p.motivo || "Solicitud de cambio de contraseña")}</p></div>
      <div class="post-item-actions"><button type="button" class="btn small" onclick="resolverPwdReq('${p.id}')">Marcar resuelta</button></div>
    </div>
  `).join("");
  window.resolverPwdReq = async (id) => { await updateDoc(doc(db, "solicitudes_password", id), { estado: "resuelta" }); cargarEquipoYBajas(); };

  const nuevosSnap = await getDocs(collection(db, "nuevos_miembros"));
  const nuevosList = [];
  nuevosSnap.forEach((d) => nuevosList.push({ id: d.id, ...d.data() }));
  window.__nuevosCache = nuevosList;

  const badge = document.getElementById("nuevos-badge-count");
  if (nuevosList.length) { badge.textContent = nuevosList.length; badge.style.display = "inline-block"; }
  else badge.style.display = "none";

  document.getElementById("nuevos-miembros-list").innerHTML = nuevosList.length ? nuevosList.map((n) => `
    <div class="post-item">
      <div class="post-item-info">
        <h3>${escHtml(n.nombre)} ${n.apodo ? `(${escHtml(n.apodo)})` : ""}</h3>
        <div class="post-meta">${escHtml(n.correo)} · Mat: ${escHtml(n.matricula || "-")} · ${escHtml(n.programa || n.carrera || "")} (${escHtml(n.semestre || "")}° sem) · WA: ${escHtml(n.whatsapp || "-")}</div>
      </div>
      <div class="post-item-actions">
        <button type="button" class="btn success small" onclick="aprobarNuevoMiembro('${n.id}')">Enviar Credenciales</button>
        <button type="button" class="btn danger small" onclick="rechazarNuevoMiembro('${n.id}')">Rechazar</button>
      </div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay solicitudes nuevas pendientes.</p>`;

  const uSnap = await getDocs(collection(db, "usuarios"));
  allUsersCache = [];
  uSnap.forEach((d) => allUsersCache.push({ id: d.id, ...d.data() }));
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());

  const teamWrap = document.getElementById("team-admin-list");
  teamWrap.innerHTML = allUsersCache.length ? `
    <div class="table-wrap">
      <table class="musa-table">
        <thead>
          <tr>
            <th>Nombre</th>
            <th>Matrícula</th>
            <th>Carrera</th>
            <th>Sem.</th>
            <th>Sem. en MUSA</th>
            <th>Rol</th>
            <th>Correo</th>
            <th>Acción</th>
          </tr>
        </thead>
        <tbody>
          ${allUsersCache.map((u) => {
            const semMusa = u.semestresEnMusa ?? 1;
            return `
              <tr>
                <td><strong>${escHtml(u.nombre || u.apodo || "")}</strong></td>
                <td>${escHtml(u.matricula || "-")}</td>
                <td>${escHtml(u.programa || u.carrera || "-")}</td>
                <td>${escHtml(u.semestre || "-")}</td>
                <td><strong>${escHtml(semMusa)}</strong></td>
                <td><span class="pill-tag member">${escHtml((u.rol || "miembro").toUpperCase())}</span></td>
                <td>${escHtml(u.correo)}</td>
                <td style="display:flex; gap:0.35rem; flex-wrap:wrap;">
                  ${esMaster ? `<button type="button" class="btn outline small" onclick="editarMiembroMaster('${u.id}')">Editar (Master)</button>` : ""}
                  <button type="button" class="btn danger small" onclick="darBajaUsuario('${u.id}')">Dar de baja</button>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  ` : `<p style="color:var(--text-muted);">Sin miembros registrados en colección usuarios.</p>`;

  const bSnap = await getDocs(collection(db, "bajas_musa"));
  const bajas = [];
  bSnap.forEach((d) => bajas.push({ id: d.id, ...d.data() }));
  document.getElementById("bajas-admin-list").innerHTML = bajas.length ? bajas.map((b) => `
    <div class="post-item">
      <div class="post-item-info"><h3>${escHtml(b.nombre || b.correo)}</h3><div class="post-meta">${escHtml(b.correo)} · ${escHtml(b.motivoBaja || "Baja")}</div></div>
    </div>
  `).join("") : `<p style="color:var(--text-muted); font-size:0.88rem;">Sin historial de bajas.</p>`;
}

window.editarMiembroMaster = async (userId) => {
  if (currentUserRole !== "master") {
    alert("Solo el Master puede editar la información y semestres en MUSA de los miembros.");
    return;
  }
  const u = allUsersCache.find((x) => x.id === userId);
  if (!u) return;

  const nombre = prompt("Nombre completo:", u.nombre || "");
  if (nombre === null) return;
  const apodo = prompt("Apodo:", u.apodo || "");
  if (apodo === null) return;
  const matricula = prompt("Matrícula (uni):", u.matricula || "");
  if (matricula === null) return;
  const programa = prompt("Programa académico / Carrera:", u.programa || u.carrera || "");
  if (programa === null) return;
  const semestre = prompt("Semestre actual (1-10):", u.semestre || "1");
  if (semestre === null) return;
  const semMusaStr = prompt("¿Cuántos semestres lleva en MUSA? (número):", String(u.semestresEnMusa ?? 1));
  if (semMusaStr === null) return;
  const rol = prompt("Rol (miembro / lider):", u.rol || "miembro");
  if (rol === null) return;

  const semestresEnMusa = Math.max(0, parseInt(semMusaStr, 10) || 0);
  const rolLimpio = rol.trim().toLowerCase() === "lider" ? "lider" : "miembro";

  await updateDoc(doc(db, "usuarios", userId), {
    nombre: nombre.trim(),
    apodo: apodo.trim(),
    matricula: matricula.trim(),
    programa: programa.trim(),
    carrera: programa.trim(),
    semestre: semestre.trim(),
    semestresEnMusa,
    rol: rolLimpio
  });

  if (userId === currentUserDocId) {
    currentUserData = { ...currentUserData, nombre: nombre.trim(), apodo: apodo.trim(), matricula: matricula.trim(), programa: programa.trim(), semestre: semestre.trim(), semestresEnMusa, rol: rolLimpio };
    cargarPerfilTab();
    actualizarTopbarUsuario();
  }

  cargarEquipoYBajas();
};

window.aprobarNuevoMiembro = async (id) => {
  const n = (window.__nuevosCache || []).find((x) => x.id === id);
  if (!n) return;
  const pass = generarPassword(10);
  try {
    await createUserWithEmailAndPassword(secondaryAuth, n.correo.toLowerCase(), pass);
    await signOut(secondaryAuth);
  } catch (e) {}

  await addDoc(collection(db, "usuarios"), {
    nombre: n.nombre,
    apodo: n.apodo || "",
    correo: n.correo.toLowerCase(),
    matricula: n.matricula || "",
    programa: n.programa || n.carrera || "",
    carrera: n.programa || n.carrera || "",
    semestre: n.semestre || "",
    semestresEnMusa: 1,
    whatsapp: n.whatsapp || n.telefono || "",
    rol: "miembro",
    foto: "",
    creadoEn: Date.now()
  });

  await fetch(CREDENTIALS_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      nombre: n.nombre,
      correo: n.correo.toLowerCase(),
      rol: "miembro",
      password: pass,
      whatsappGroupUrl: WA_GROUP_LINK,
      panelUrl: `${window.location.origin}/admin.html`
    })
  }).catch(() => {});

  await deleteDoc(doc(db, "nuevos_miembros", id));
  cargarEquipoYBajas();
};

window.rechazarNuevoMiembro = async (id) => {
  if (!confirm("¿Rechazar y eliminar esta solicitud?")) return;
  await deleteDoc(doc(db, "nuevos_miembros", id));
  cargarEquipoYBajas();
};

window.darBajaUsuario = async (id) => {
  const u = allUsersCache.find((x) => x.id === id);
  if (!u || !confirm(`¿Dar de baja a ${u.nombre || u.correo}?`)) return;
  await addDoc(collection(db, "bajas_musa"), { ...u, motivoBaja: "Baja administrativa", bajaEn: Date.now() });
  await deleteDoc(doc(db, "usuarios", id));
  cargarEquipoYBajas();
};

document.getElementById("team-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("team-status");
  const btn = document.getElementById("team-submit-btn");
  btn.disabled = true;

  const nombre = document.getElementById("team-nombre").value.trim();
  const apodo = document.getElementById("team-apodo").value.trim();
  const matricula = document.getElementById("team-matricula").value.trim();
  const semestre = document.getElementById("team-semestre").value;
  const rol = document.getElementById("team-rol").value;
  const programa = teamProgSel.value === "__OTRA__"
    ? document.getElementById("team-programa-otro").value.trim()
    : teamProgSel.value;
  const whatsapp = document.getElementById("team-whatsapp").value.trim();
  const correo = document.getElementById("team-correo").value.trim().toLowerCase();
  const pass = generarPassword(10);

  try {
    try {
      await createUserWithEmailAndPassword(secondaryAuth, correo, pass);
      await signOut(secondaryAuth);
    } catch (authErr) {
      if (authErr.code !== "auth/email-already-in-use") throw authErr;
    }

    await addDoc(collection(db, "usuarios"), {
      nombre,
      apodo,
      matricula,
      semestre,
      semestresEnMusa: 1,
      programa,
      carrera: programa,
      whatsapp,
      correo,
      rol,
      foto: "",
      creadoEn: Date.now()
    });

    await fetch(CREDENTIALS_API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nombre,
        correo,
        rol,
        password: pass,
        whatsappGroupUrl: WA_GROUP_LINK,
        panelUrl: `${window.location.origin}/admin.html`
      })
    }).catch(() => {});

    e.target.reset();
    const wrapOtro = document.getElementById("team-programa-otro-wrap");
    if (wrapOtro) wrapOtro.style.display = "none";
    st.textContent = `¡Cuenta creada y enviada a ${correo} (incluye enlace de WhatsApp)!`;
    st.className = "status-msg success";
    cargarEquipoYBajas();
  } catch (err) {
    st.textContent = "Error: " + err.message;
    st.className = "status-msg error";
  } finally {
    btn.disabled = false;
  }
});

document.getElementById("download-team-csv-btn").addEventListener("click", () => {
  if (!allUsersCache.length) return;
  const rows = [["Nombre", "Apodo", "Matricula", "Carrera", "Semestre", "Semestres en MUSA", "Rol", "WhatsApp", "Correo"]];
  allUsersCache.forEach((u) => rows.push([
    u.nombre || "",
    u.apodo || "",
    u.matricula || "",
    u.programa || u.carrera || "",
    u.semestre || "",
    u.semestresEnMusa ?? 1,
    u.rol || "",
    u.whatsapp || u.telefono || "",
    u.correo || ""
  ]));
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "padron-musa-lasallebjx.csv";
  a.click();
});

// ================= MI PERFIL, CREDENCIAL LOCAL Y CONTRASEÑA =================
function renderProfileAvatar() {
  const box = document.getElementById("profile-avatar-preview");
  const lbl = currentUserData?.apodo || currentUserData?.nombre || "M";
  box.innerHTML = perfilFotoBase64 ? `<img src="${escHtml(perfilFotoBase64)}" alt="" />` : escHtml(lbl.charAt(0).toUpperCase());

  const credFoto = document.getElementById("sede-cred-foto");
  if (credFoto) {
    credFoto.innerHTML = perfilFotoBase64 ? `<img src="${escHtml(perfilFotoBase64)}" alt="" />` : escHtml(lbl.charAt(0).toUpperCase());
  }
  const credNom = document.getElementById("sede-cred-nombre");
  if (credNom) credNom.textContent = lbl;
  const credRol = document.getElementById("sede-cred-rol");
  if (credRol) credRol.textContent = `${currentUserRole.toUpperCase()} · MUSA LA SALLE BAJÍO`;
  const credMat = document.getElementById("sede-cred-mat");
  if (credMat) credMat.textContent = `MATRÍCULA UNI: ${currentUserData?.matricula || "-"}`;
  const credCar = document.getElementById("sede-cred-carrera");
  if (credCar) {
    const car = currentUserData?.programa || currentUserData?.carrera || "Carrera";
    const sem = currentUserData?.semestre ? `Semestre ${currentUserData.semestre}` : "";
    const sMusa = `${currentUserData?.semestresEnMusa ?? 1} sem. en MUSA`;
    credCar.textContent = [car, sem, sMusa].filter(Boolean).join(" · ");
  }
}

function cargarPerfilTab() {
  const email = auth.currentUser?.email || "";
  document.getElementById("profile-nombre-ro").value = currentUserData?.nombre || "";
  document.getElementById("profile-rol-ro").value = currentUserRole.toUpperCase();
  document.getElementById("profile-correo-ro").value = email;
  const matRo = document.getElementById("profile-matricula-ro");
  if (matRo) matRo.value = currentUserData?.matricula || "-";
  document.getElementById("profile-apodo").value = currentUserData?.apodo || "";
  document.getElementById("prop-proponente-nombre").value = currentUserData?.nombre || currentUserData?.apodo || "";
  document.getElementById("prop-proponente-correo").value = email;
  renderProfileAvatar();
}

document.getElementById("profile-photo-file").addEventListener("change", (e) => {
  leerImagenComprimida(e.target.files[0], 320, 0.78, (dataUrl) => {
    perfilFotoBase64 = dataUrl;
    renderProfileAvatar();
  });
});

document.getElementById("profile-photo-clear").addEventListener("click", () => {
  perfilFotoBase64 = "";
  renderProfileAvatar();
});

document.getElementById("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("profile-status");
  const apodo = document.getElementById("profile-apodo").value.trim();
  if (currentUserDocId) {
    await updateDoc(doc(db, "usuarios", currentUserDocId), { apodo, foto: perfilFotoBase64 });
    if (currentUserData) {
      currentUserData.apodo = apodo;
      currentUserData.foto = perfilFotoBase64;
    }
  }
  actualizarTopbarUsuario();
  renderProfileAvatar();
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());
  st.textContent = "¡Perfil guardado!";
  st.className = "status-msg success";
});

document.getElementById("change-pwd-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("change-pwd-status");
  const p1 = document.getElementById("new-pwd-1").value;
  const p2 = document.getElementById("new-pwd-2").value;
  if (p1 !== p2) {
    st.textContent = "Las contraseñas no coinciden.";
    st.className = "status-msg error";
    return;
  }
  try {
    await updatePassword(auth.currentUser, p1);
    e.target.reset();
    st.textContent = "¡Contraseña actualizada!";
    st.className = "status-msg success";
  } catch (err) {
    st.textContent = err.code === "auth/requires-recent-login"
      ? "Vuelve a iniciar sesión para cambiar tu contraseña."
      : "No se pudo actualizar la contraseña.";
    st.className = "status-msg error";
  }
});
