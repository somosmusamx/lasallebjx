// ================= PRÓXIMAS ACTIVIDADES + FORMULARIO ESTILO FORMS =================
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
document.getElementById("add-panel-btn").addEventListener("click", () => agregarPanelEv());
document.getElementById("add-prog-act-btn").addEventListener("click", () => agregarProgEv("actividad"));
document.getElementById("add-prog-break-btn").addEventListener("click", () => agregarProgEv("descanso"));

function renderEvFlyerPreview() {
  const src = evFlyerBase64 || document.getElementById("ev-flyer-url").value.trim();
  document.getElementById("ev-flyer-preview").innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin flyer seleccionado";
}
document.getElementById("ev-flyer-file").addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 900, 0.8, (d) => { evFlyerBase64 = d; renderEvFlyerPreview(); }));
document.getElementById("ev-flyer-url").addEventListener("input", renderEvFlyerPreview);
document.getElementById("ev-flyer-clear").addEventListener("click", () => { evFlyerBase64 = ""; document.getElementById("ev-flyer-url").value = ""; renderEvFlyerPreview(); });

function limpiarFormEvento() {
  document.getElementById("ev-form").reset(); document.getElementById("ev-id").value = "";
  if (document.getElementById("ev-cupo")) document.getElementById("ev-cupo").value = 0;
  evFlyerBase64 = ""; renderEvFlyerPreview();
  document.getElementById("ev-paneles-list").innerHTML = ""; document.getElementById("ev-programa-list").innerHTML = "";
  document.getElementById("ev-paneles-empty").style.display = "block"; document.getElementById("ev-programa-empty").style.display = "block";
  evFormBuilder.setQuestions([]);
  document.getElementById("ev-form-heading").textContent = "NUEVA ACTIVIDAD / EVENTO";
  document.getElementById("ev-submit-btn").textContent = "Publicar actividad";
  document.getElementById("ev-status").textContent = "";
}
document.getElementById("open-ev-modal-btn").addEventListener("click", () => { limpiarFormEvento(); abrirModal("evento-modal"); });
document.getElementById("close-ev-modal").addEventListener("click", () => cerrarModal("evento-modal"));
document.getElementById("ev-cancel-btn").addEventListener("click", () => cerrarModal("evento-modal"));
document.getElementById("evento-modal").addEventListener("click", (e) => { if (e.target.id === "evento-modal") cerrarModal("evento-modal"); });

document.getElementById("ev-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("ev-status"), btn = document.getElementById("ev-submit-btn");
  btn.disabled = true; st.textContent = "Guardando actividad..."; st.className = "status-msg";
  const panelesInfo = [...document.querySelectorAll("#ev-paneles-list .builder-item")].map((b) => ({ titulo: b.querySelector(".ev-p-tit").value.trim(), contenido: b.querySelector(".ev-p-cont").value.trim() })).filter((p) => p.titulo || p.contenido);
  const programaEvento = [...document.querySelectorAll("#ev-programa-list .builder-item")].map((b) => b.dataset.tipo === "descanso" ? { tipo: "descanso", texto: b.querySelector(".ev-pr-txt").value.trim() } : { tipo: "actividad", hora: b.querySelector(".ev-pr-hora").value.trim(), actividad: b.querySelector(".ev-pr-act").value.trim(), imparte: b.querySelector(".ev-pr-imp").value.trim() }).filter((r) => r.texto || r.actividad);
  const formularioExtra = evFormBuilder.getQuestions();

  const payload = {
    destacar: document.getElementById("ev-destacar").checked, requiereQR: document.getElementById("ev-requiere-qr").checked,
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
    if (editId) await updateDoc(doc(db, "eventos", editId), payload);
    else await addDoc(collection(db, "eventos"), { ...payload, creadoEn: Date.now() });
    cerrarModal("evento-modal"); cargarEventosAdmin();
  } catch (err) { st.textContent = "Error al guardar actividad."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

async function cargarEventosAdmin() {
  const cont = document.getElementById("events-admin-list"), snap = await getDocs(collection(db, "eventos"));
  allEventsCache = []; snap.forEach((d) => allEventsCache.push({ id: d.id, ...d.data() }));
  allEventsCache.sort((a, b) => (a.fechaOrden || "9999").localeCompare(b.fechaOrden || "9999"));
  const eventosVisibles = currentUserRole === "master" ? allEventsCache : allEventsCache.filter((ev) => !ev.archivado);
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  cont.innerHTML = eventosVisibles.length ? eventosVisibles.map((ev) => `
    <div class="post-item">
      <div class="post-item-info">
        <div class="post-meta">${escHtml(ev.fecha || "")} · ${escHtml(ev.hora || "")} · ${escHtml(ev.lugar || "")}${ev.cupo > 0 ? ` · Cupo: ${ev.cupo}` : ""}</div>
        <h3>${escHtml(ev.titulo)} ${ev.archivado ? `<span class="pill-tag warn">ARCHIVADO</span>` : ""} ${ev.destacar ? `<span class="pill-tag">DESTACADO</span>` : ""} ${ev.requiereQR ? `<span class="pill-tag qr">QR</span>` : ""}</h3>
        <p style="font-size:0.88rem; color:var(--text-muted);">${escHtml(ev.descripcionRapida || "")}</p>
      </div>
      <div class="post-item-actions">
        <button type="button" class="btn small" onclick="abrirInscritosEvento('${ev.id}', '${escHtml(ev.titulo)}')">${esLiderOMaster ? "Inscritos y Asistencia" : "Pasar Asistencia"}</button>
        ${esLiderOMaster ? `<button type="button" class="btn outline small" onclick="editarEventoAdmin('${ev.id}')">Editar</button>` : ""}
        ${currentUserRole === "master" ? (ev.archivado ? `<button type="button" class="btn outline small" onclick="restaurarEventoAdmin('${ev.id}')">Restaurar</button>` : `<button type="button" class="btn outline small" onclick="archivarEventoAdmin('${ev.id}')">Archivar</button>`) : ""}
        ${currentUserRole === "master" ? `<button type="button" class="btn danger small" onclick="borrarEventoPermanentemente('${ev.id}')">Borrar permanentemente</button>` : currentUserRole === "lider" ? `<button type="button" class="btn danger small" onclick="eliminarEventoAdmin('${ev.id}')">Eliminar</button>` : ""}
      </div>
    </div>`).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay actividades registradas.</p>`;
}

window.editarEventoAdmin = (id) => {
  if (currentUserRole !== "master" && currentUserRole !== "lider") return;
  const ev = allEventsCache.find((x) => x.id === id); if (!ev) return;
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
  if (document.getElementById("ev-cupo")) document.getElementById("ev-cupo").value = ev.cupo ?? 0;
  evFlyerBase64 = (ev.flyer || "").startsWith("data:") ? ev.flyer : "";
  document.getElementById("ev-flyer-url").value = (ev.flyer || "").startsWith("data:") ? "" : (ev.flyer || "");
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
window.archivarEventoAdmin = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar este evento?")) return; await ejecutarModeracion("No se pudo archivar el evento.", async () => { await updateDoc(doc(db, "eventos", id), { archivado: true, archivadoEn: Date.now(), archivadoPor: auth.currentUser.email }); await cargarEventosAdmin(); }); };
window.restaurarEventoAdmin = async (id) => { if (currentUserRole !== "master") return; await ejecutarModeracion("No se pudo restaurar el evento.", async () => { await updateDoc(doc(db, "eventos", id), { archivado: false, archivadoEn: null, archivadoPor: null }); await cargarEventosAdmin(); }); };
async function eliminarRegistrosDeEvento(eventId) {
  const snap = await getDocs(query(collection(db, "registros_eventos"), where("eventoId", "==", eventId)));
  for (let inicio = 0; inicio < snap.docs.length; inicio += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(inicio, inicio + 400).forEach((registro) => batch.delete(registro.ref));
    await batch.commit();
  }
}
window.eliminarEventoAdmin = async (id) => { if (currentUserRole !== "master" && currentUserRole !== "lider") return; if (!confirm("¿Eliminar permanentemente este evento y sus inscripciones?")) return; await ejecutarModeracion("No se pudo completar la eliminación.", async () => { await eliminarRegistrosDeEvento(id); await deleteDoc(doc(db, "eventos", id)); await cargarEventosAdmin(); }); };
window.borrarEventoPermanentemente = async (id) => { if (currentUserRole !== "master" || !confirm("¿Borrar PERMANENTEMENTE el evento y sus registros?")) return; await ejecutarModeracion("No se pudo completar la eliminación.", async () => { await eliminarRegistrosDeEvento(id); await deleteDoc(doc(db, "eventos", id)); await cargarEventosAdmin(); }); };

// Anuncios carrusel
document.getElementById("open-anuncio-modal-btn").addEventListener("click", () => {
  document.getElementById("anuncio-form").reset(); document.getElementById("anuncio-id").value = "";
  document.getElementById("anuncio-form-heading").textContent = "ANUNCIO DEL CARRUSEL";
  document.getElementById("anuncio-submit-btn").textContent = "Publicar anuncio";
  anuncioImgBase64 = ""; renderAnuncioImgPreview(); document.getElementById("anuncio-btn-fields").style.display = "none";
  abrirModal("anuncio-modal");
});
document.getElementById("close-anuncio-modal").addEventListener("click", () => cerrarModal("anuncio-modal"));
document.getElementById("anuncio-cancel-btn").addEventListener("click", () => cerrarModal("anuncio-modal"));
document.getElementById("anuncio-modal").addEventListener("click", (e) => { if (e.target.id === "anuncio-modal") cerrarModal("anuncio-modal"); });
document.getElementById("anuncio-mostrar-btn").addEventListener("change", (e) => { document.getElementById("anuncio-btn-fields").style.display = e.target.checked ? "grid" : "none"; });
function renderAnuncioImgPreview() { const src = anuncioImgBase64 || document.getElementById("anuncio-img-url").value.trim(); document.getElementById("anuncio-img-preview").innerHTML = src ? `<img src="${escHtml(src)}" alt="" />` : "Sin imagen"; }
document.getElementById("anuncio-img-file").addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 800, 0.8, (d) => { anuncioImgBase64 = d; renderAnuncioImgPreview(); }));
document.getElementById("anuncio-img-url").addEventListener("input", renderAnuncioImgPreview);
document.getElementById("anuncio-img-clear").addEventListener("click", () => { anuncioImgBase64 = ""; document.getElementById("anuncio-img-url").value = ""; renderAnuncioImgPreview(); });

document.getElementById("anuncio-form").addEventListener("submit", async (e) => {
  e.preventDefault();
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
    <button type="button" class="btn danger small" onclick="borrarAnuncio('${a.id}')">${esMaster ? "Borrar permanentemente" : "Eliminar"}</button></div></div>`).join("") : "";
}
window.editarAnuncio = (id) => {
  const anuncio = allAdsCache.find((item) => item.id === id);
  if (!anuncio || (currentUserRole !== "master" && currentUserRole !== "lider")) return;
  document.getElementById("anuncio-id").value = id;
  document.getElementById("anuncio-titulo").value = anuncio.titulo || "";
  document.getElementById("anuncio-desc").value = anuncio.descripcionRapida || "";
  anuncioImgBase64 = (anuncio.imagen || "").startsWith("data:") ? anuncio.imagen : "";
  document.getElementById("anuncio-img-url").value = anuncioImgBase64 ? "" : (anuncio.imagen || "");
  document.getElementById("anuncio-mostrar-btn").checked = Boolean(anuncio.mostrarBoton);
  document.getElementById("anuncio-btn-texto").value = anuncio.botonTexto || "Conoce Más";
  document.getElementById("anuncio-btn-link").value = anuncio.botonLink || "";
  document.getElementById("anuncio-btn-fields").style.display = anuncio.mostrarBoton ? "grid" : "none";
  document.getElementById("anuncio-form-heading").textContent = "EDITAR ANUNCIO";
  document.getElementById("anuncio-submit-btn").textContent = "Guardar cambios";
  renderAnuncioImgPreview(); abrirModal("anuncio-modal");
};
window.archivarAnuncio = async (id) => { if (currentUserRole !== "master" || !confirm("¿Ocultar este anuncio?")) return; await ejecutarModeracion("No se pudo archivar el anuncio.", async () => { await updateDoc(doc(db, "anuncios_carrusel", id), { archivado: true, archivadoEn: Date.now(), archivadoPor: auth.currentUser.email }); await cargarAnunciosAdmin(); }); };
window.restaurarAnuncio = async (id) => { if (currentUserRole !== "master") return; await ejecutarModeracion("No se pudo restaurar el anuncio.", async () => { await updateDoc(doc(db, "anuncios_carrusel", id), { archivado: false, archivadoEn: null, archivadoPor: null }); await cargarAnunciosAdmin(); }); };
window.borrarAnuncio = async (id) => {
  if (currentUserRole !== "master" && currentUserRole !== "lider") return;
  if (!confirm(currentUserRole === "master" ? "¿Borrar PERMANENTEMENTE este anuncio?" : "¿Eliminar este anuncio?")) return;
  await ejecutarModeracion("No se pudo borrar el anuncio.", async () => {
    await deleteDoc(doc(db, "anuncios_carrusel", id));
    await cargarAnunciosAdmin();
  });
};

// ================= INSCRITOS, BAJAS Y ESCÁNER QR =================
document.getElementById("close-reg-modal").addEventListener("click", () => cerrarModal("registrations-modal"));
document.getElementById("registrations-modal").addEventListener("click", (e) => { if (e.target.id === "registrations-modal") cerrarModal("registrations-modal"); });

window.abrirInscritosEvento = async (eventId, titulo) => {
  currentRegistradosEventId = eventId; currentRegistradosEventTitle = titulo;
  document.getElementById("reg-modal-title").textContent = titulo;
  document.getElementById("reg-modal-body").innerHTML = "Cargando inscritos...";
  abrirModal("registrations-modal");
  const snap = await getDocs(collection(db, "registros_eventos"));
  currentRegistradosList = []; snap.forEach((d) => { if (d.data().eventoId === eventId) currentRegistradosList.push({ id: d.id, ...d.data() }); });
  renderInscritosModalBody();
};

function renderInscritosModalBody() {
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider";
  const ev = allEventsCache.find((x) => x.id === currentRegistradosEventId);
  const infoCupo = obtenerEstadoCupo(ev?.cupo, currentRegistradosList.length);
  document.getElementById("reg-modal-body").innerHTML = `
    <div style="display:flex; gap:0.5rem; flex-wrap:wrap; align-items:center; margin-bottom:1rem;">
      ${ev?.requiereQR ? `<button type="button" class="btn small" onclick="abrirEscanerQR()">Escanear QR</button>` : ""}
      ${esLiderOMaster ? `<button type="button" class="btn outline small" onclick="descargarCsvInscritos()">Exportar CSV</button>` : ""}
      ${infoCupo.limitado ? `<span class="cupo-tag ${infoCupo.clase}">${infoCupo.etiqueta}</span>` : ""}
    </div>
    ${!currentRegistradosList.length ? `<p style="color:var(--text-muted);">Sin inscritos registrados.</p>` : `
      <div class="table-wrap"><table class="musa-table">
        <thead><tr><th>Nombre</th><th>Matrícula</th><th>Carrera / Sem.</th>${esLiderOMaster ? "<th>Correo</th>" : ""}<th>Asistencia</th>${esLiderOMaster ? "<th>Acción</th>" : ""}</tr></thead>
        <tbody>${currentRegistradosList.map((r) => `<tr>
          <td><strong>${escHtml(r.nombre)}</strong></td>
          <td>${escHtml(r.matricula || "-")}</td>
          <td>${escHtml(r.programa || "-")} (${escHtml(r.semestre || "-")}°)</td>
          ${esLiderOMaster ? `<td>${escHtml(r.correo || "-")}</td>` : ""}
          <td><input type="checkbox" class="att-checkbox" ${r.asistio ? "checked" : ""} onchange="marcarAsistenciaManual('${r.id}', this.checked)" /></td>
          ${esLiderOMaster ? `<td><button type="button" class="btn danger small" onclick="darBajaInscritoEvento('${r.id}')">Dar de baja</button></td>` : ""}
        </tr>`).join("")}</tbody>
      </table></div>`}`;
}

window.marcarAsistenciaManual = async (regId, estado) => {
  await updateDoc(doc(db, "registros_eventos", regId), { asistio: estado });
  const item = currentRegistradosList.find((r) => r.id === regId); if (item) item.asistio = estado;
};

window.darBajaInscritoEvento = async (regId) => {
  if (!confirm("¿Dar de baja a esta persona del evento? Su lugar se reabrirá automáticamente.")) return;
  await deleteDoc(doc(db, "registros_eventos", regId));
  currentRegistradosList = currentRegistradosList.filter((r) => r.id !== regId);
  renderInscritosModalBody();
};

window.descargarCsvInscritos = () => {
  if (!currentRegistradosList.length) return;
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

    const parts = decodedText.split("|");
    if (parts[0] === "MUSA" && parts[1] === currentRegistradosEventId && parts[2]) {
      await updateDoc(doc(db, "registros_eventos", parts[2]), { asistio: true });
      const reg = currentRegistradosList.find((r) => r.id === parts[2]); if (reg) reg.asistio = true;
      lastScannedInfo = parts[2];
      resCard.className = "scan-result-card"; resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "✓ Asistencia registrada";
      document.getElementById("scan-result-info").innerHTML = `<div><strong>Nombre:</strong> ${escHtml(reg?.nombre || parts[2])}</div><div><strong>Matrícula:</strong> ${escHtml(reg?.matricula || "-")}</div>`;
      document.getElementById("scan-undo-btn").style.display = "inline-flex";
      renderInscritosModalBody();
    } else {
      resCard.className = "scan-result-card is-error"; resCard.style.display = "block";
      document.getElementById("scan-result-title").textContent = "QR no válido";
      document.getElementById("scan-result-info").innerHTML = `<div>El código no corresponde a este evento.</div>`;
    }
  }).catch(() => {});
}

window.abrirEscanerQR = () => { qrScannerMode = "evento"; document.getElementById("scanner-modal-title").textContent = "ESCANEAR QR DE ASISTENCIA"; abrirModal("scanner-modal"); iniciarCamaraQR(); };
window.abrirEscanerInterno = (avisoId, titulo) => { if (currentUserRole !== "master" && currentUserRole !== "lider") return; qrScannerMode = "interno"; activeInternoAvisoId = avisoId; document.getElementById("scanner-modal-title").textContent = `ASISTENCIA INTERNA · ${titulo}`; abrirModal("scanner-modal"); iniciarCamaraQR(); };
document.getElementById("scan-undo-btn").addEventListener("click", async () => { if (!lastScannedInfo) return; await updateDoc(doc(db, "registros_eventos", lastScannedInfo), { asistio: false }); const reg = currentRegistradosList.find((r) => r.id === lastScannedInfo); if (reg) reg.asistio = false; document.getElementById("scan-result-card").style.display = "none"; renderInscritosModalBody(); });
document.getElementById("scan-next-btn").addEventListener("click", () => { document.getElementById("scan-result-card").style.display = "none"; });
document.getElementById("close-scanner-modal").addEventListener("click", async () => { if (qrScanner) { try { await qrScanner.stop(); } catch (e) {} qrScanner = null; } cerrarModal("scanner-modal"); });

// ================= PROPUESTAS =================
const PASOS_PROP = ["Recibida", "Revisión liderazgo", "Jefatura Grupos Estudiantiles", "Aprobada"];
function renderStepperProp(estado, motivoRechazo) {
  if (estado === "rechazada") return `<div class="prop-rejected-wrap"><div class="prop-rejected-circle">✕</div><div class="prop-rejected-title">Propuesta no aprobada</div><div class="prop-rejected-box"><div class="prop-rejected-motivo">${escHtml(motivoRechazo || "Sin motivo especificado.")}</div></div></div>`;
  const idx = { recibida: 0, revision_lideres: 1, jefatura: 2, aprobada: 3 }[estado] ?? 0;
  return `<div class="prop-stepper">${PASOS_PROP.map((lbl, i) => `<div class="prop-step ${i <= idx ? "is-done" : ""}"><div class="prop-circle">${i <= idx ? "✓" : i + 1}</div><div class="prop-step-label">${lbl}</div></div>`).join("")}</div>`;
}

function cargarPropuestas() {
  const esLiderOMaster = currentUserRole === "master" || currentUserRole === "lider", myEmail = (auth.currentUser?.email || "").toLowerCase();
  onSnapshot(collection(db, "propuestas"), (snap) => {
    const lista = []; snap.forEach((d) => lista.push({ id: d.id, ...d.data() }));
    lista.sort((a, b) => (b.actualizadoEn || b.creadoEn || 0) - (a.actualizadoEn || a.creadoEn || 0));
    window.__propuestasCache = lista;

    const propNotifs = [];
    lista.forEach((p) => {
      const esMia = (p.proponenteCorreo || "").toLowerCase() === myEmail;
      if (esMia && p.estado && p.estado !== "recibida") {
        propNotifs.push({ id: p.id, badge: "PROPUESTAS", titulo: `¡TIENES UNA ACTUALIZACIÓN EN TU PROPUESTA "${p.nombreActividad || ""}"!`, cta: "Ir a mis propuestas", ts: p.actualizadoEn || p.creadoEn || Date.now(), seenKey: `prop_${p.id}`, action: "propuestas" });
      } else if (esLiderOMaster && !esMia && (p.estado || "recibida") === "recibida") {
        propNotifs.push({ id: p.id, badge: "PROPUESTAS", titulo: `Nueva propuesta recibida: "${p.nombreActividad || ""}"`, cta: "Revisar propuestas", ts: p.creadoEn || Date.now(), seenKey: `prop_${p.id}`, action: "propuestas" });
      }
    });
    notifState.propuestas = propNotifs; renderNotificaciones();

    if (esLiderOMaster) {
      document.getElementById("master-propuestas-list").innerHTML = lista.length ? lista.map((p) => `
        <div class="prop-card">
          <div class="prop-card-header"><div><h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3><div class="post-meta">Por ${escHtml(p.proponenteNombre)} (${escHtml(p.proponenteCorreo)}) · ${escHtml(p.tipoActividad || "")} · Lugar: ${escHtml(p.lugarTentativo || "-")}</div></div>
          <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button></div>
          ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
          <div class="form-group" style="margin-top:0.75rem; margin-bottom:0.65rem;"><label for="obs-${p.id}">Observaciones (responsables / Jefatura — no editable por el proponente)</label><input type="text" id="obs-${p.id}" value="${escHtml(p.observacionesResponsables || "")}" placeholder="Escribe observaciones o acuerdos..." /></div>
          <div style="display:flex; gap:0.5rem; flex-wrap:wrap;">
            <button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'revision_lideres')">Revisión liderazgo</button>
            <button type="button" class="btn small" onclick="cambiarEstadoPropuesta('${p.id}', 'jefatura')">Jefatura Grupos Estudiantiles</button>
            <button type="button" class="btn success small" onclick="cambiarEstadoPropuesta('${p.id}', 'aprobada')">Aprobar</button>
            <button type="button" class="btn danger small" onclick="rechazarPropuesta('${p.id}')">No aprobar</button>
          </div>
        </div>`).join("") : `<p style="color:var(--text-muted);">No hay propuestas enviadas.</p>`;
    }

    const mias = lista.filter((p) => (p.proponenteCorreo || "").toLowerCase() === myEmail);
    document.getElementById("my-propuestas-list").innerHTML = mias.length ? mias.map((p) => `
      <div class="prop-card">
        <div class="prop-card-header"><div><h3 style="color:var(--musa-deep-purple);">${escHtml(p.nombreActividad)}</h3><div class="post-meta">${escHtml(p.fechasTentativas || "")} · ${escHtml(p.lugarTentativo || "")}</div></div>
        <button type="button" class="btn outline small" onclick="verDetallePropuesta('${p.id}')">Ver detalle</button></div>
        ${renderStepperProp(p.estado || "recibida", p.motivoRechazo)}
        ${p.observacionesResponsables ? `<div class="prop-detail-block" style="margin-top:0.75rem; margin-bottom:0;"><strong>Observaciones (no editable)</strong>${escHtml(p.observacionesResponsables)}</div>` : ""}
      </div>`).join("") : `<p style="color:var(--text-muted);">Aún no has enviado propuestas.</p>`;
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
    <div class="prop-detail-block"><strong>Observaciones (no editable)</strong>${escHtml(p.observacionesResponsables || "Sin observaciones registradas.")}</div>`;
  abrirModal("prop-detail-modal");
};
document.getElementById("close-prop-modal").addEventListener("click", () => cerrarModal("prop-detail-modal"));
window.cambiarEstadoPropuesta = async (id, estado) => updateDoc(doc(db, "propuestas", id), { estado, observacionesResponsables: document.getElementById(`obs-${id}`)?.value.trim() || "", actualizadoEn: Date.now() });
window.rechazarPropuesta = async (id) => {
  const motivo = prompt("Motivo por el que no se aprueba:"); if (motivo === null) return;
  const obs = document.getElementById(`obs-${id}`)?.value.trim() || "";
  await updateDoc(doc(db, "propuestas", id), { estado: "rechazada", motivoRechazo: motivo.trim(), observacionesResponsables: obs || motivo.trim(), actualizadoEn: Date.now() });
};

document.getElementById("prop-form").addEventListener("submit", async (e) => {
  e.preventDefault();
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
    e.target.reset();
    document.getElementById("prop-proponente-nombre").value = currentUserData?.nombre || "";
    document.getElementById("prop-proponente-correo").value = auth.currentUser?.email || "";
    st.textContent = "¡Propuesta enviada!"; st.className = "status-msg success";
  } catch (err) { st.textContent = "Error al enviar propuesta."; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

// ================= EQUIPO MUSA (CON CONTRASEÑA INICIAL DIFUMINADA PARA MÁSTER) =================
document.getElementById("open-team-modal-btn").addEventListener("click", () => {
  document.getElementById("team-form").reset(); document.getElementById("team-programa-otro-wrap").style.display = "none";
  document.getElementById("team-status").textContent = ""; abrirModal("team-modal");
});
document.getElementById("close-team-modal").addEventListener("click", () => cerrarModal("team-modal"));
document.getElementById("team-modal").addEventListener("click", (e) => { if (e.target.id === "team-modal") cerrarModal("team-modal"); });

const teamProgSel = document.getElementById("team-programa");
teamProgSel?.addEventListener("change", () => { const esOtro = teamProgSel.value === "__OTRA__"; document.getElementById("team-programa-otro-wrap").style.display = esOtro ? "block" : "none"; document.getElementById("team-programa-otro").required = esOtro; });

document.getElementById("close-edit-member-modal").addEventListener("click", () => cerrarModal("edit-member-modal"));
document.getElementById("cancel-edit-member-btn").addEventListener("click", () => cerrarModal("edit-member-modal"));
document.getElementById("edit-member-modal").addEventListener("click", (e) => { if (e.target.id === "edit-member-modal") cerrarModal("edit-member-modal"); });

async function cargarEquipoYBajas() {
  const esMaster = currentUserRole === "master";
  const pwdSnap = await getDocs(collection(db, "solicitudes_password")), pwdList = [];
  pwdSnap.forEach((d) => { if (d.data().estado !== "resuelta") pwdList.push({ id: d.id, ...d.data() }); });
  document.getElementById("pwd-requests-card").style.display = pwdList.length ? "block" : "none";
  document.getElementById("pwd-requests-list").innerHTML = pwdList.map((p) => `<div class="post-item is-alert"><div class="post-item-info"><h3>${escHtml(p.correo)}</h3><p style="font-size:0.86rem;">${escHtml(p.motivo || "Cambio de contraseña")}</p></div><div class="post-item-actions"><button type="button" class="btn small" onclick="resolverPwdReq('${p.id}')">Marcar resuelta</button></div></div>`).join("");
  window.resolverPwdReq = async (id) => { await updateDoc(doc(db, "solicitudes_password", id), { estado: "resuelta" }); cargarEquipoYBajas(); };

  const nuevosSnap = await getDocs(collection(db, "nuevos_miembros")), nuevosList = [];
  nuevosSnap.forEach((d) => nuevosList.push({ id: d.id, ...d.data() }));
  window.__nuevosCache = nuevosList;
  const badge = document.getElementById("nuevos-badge-count");
  badge.textContent = nuevosList.length; badge.style.display = nuevosList.length ? "inline-block" : "none";
  document.getElementById("nuevos-miembros-list").innerHTML = nuevosList.length ? nuevosList.map((n) => `
    <div class="post-item"><div class="post-item-info"><h3>${escHtml(n.nombre)} ${n.apodo ? `(${escHtml(n.apodo)})` : ""}</h3><div class="post-meta">${escHtml(n.correo)} · Mat: ${escHtml(n.matricula || "-")} · ${escHtml(n.programa || n.carrera || "")} (${escHtml(n.semestre || "")}° sem) · WA: ${escHtml(n.whatsapp || "-")}</div></div>
    <div class="post-item-actions"><button type="button" class="btn success small" onclick="aprobarNuevoMiembro('${n.id}')">Enviar Credenciales</button><button type="button" class="btn danger small" onclick="rechazarNuevoMiembro('${n.id}')">Rechazar</button></div></div>`).join("") : `<p style="color:var(--text-muted); font-size:0.9rem;">No hay solicitudes nuevas pendientes.</p>`;

  const uSnap = await getDocs(collection(db, "usuarios"));
  allUsersCache = []; uSnap.forEach((d) => allUsersCache.push({ id: d.id, ...d.data() }));
  renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());

  document.getElementById("team-admin-list").innerHTML = allUsersCache.length ? `
    <div class="table-wrap"><table class="musa-table">
      <thead>
        <tr>
          <th>Nombre</th><th>Matrícula</th><th>Carrera</th><th>Sem.</th><th>Sem. en MUSA</th><th>Rol</th><th>Correo</th>
          ${esMaster ? "<th>Contraseña inicial</th>" : ""}
          <th>Acción</th>
        </tr>
      </thead>
      <tbody>${allUsersCache.map((u) => `<tr>
        <td><strong>${escHtml(u.nombre || u.apodo || "")}</strong></td>
        <td>${escHtml(u.matricula || "-")}</td>
        <td>${escHtml(u.programa || u.carrera || "-")}</td>
        <td>${escHtml(u.semestre || "-")}</td>
        <td><strong>${escHtml(u.semestresEnMusa ?? 1)}</strong></td>
        <td><span class="pill-tag member">${escHtml((u.rol || "miembro").toUpperCase())}</span></td>
        <td>${escHtml(u.correo)}</td>
        ${esMaster ? `<td>${u.passwordTemporal
          ? `<div style="display:flex; align-items:center; gap:0.4rem;">
               <span id="pwd-blur-${u.id}" style="filter:blur(5px); user-select:none; font-family:monospace; font-weight:700; transition:filter 0.15s;">${escHtml(u.passwordTemporal)}</span>
               <button type="button" class="btn outline small" style="padding:0.2rem 0.55rem; min-height:28px; font-size:0.72rem;" onclick="toggleVerPassword('${u.id}', this)">Ver</button>
             </div>`
          : `<span style="color:var(--text-muted); font-size:0.78rem;">No disponible</span>`}</td>` : ""}
        <td style="display:flex; gap:0.35rem; flex-wrap:wrap;">
          ${esMaster ? `<button type="button" class="btn outline small" onclick="editarMiembroMaster('${u.id}')">Editar</button>` : ""}
          <button type="button" class="btn danger small" onclick="darBajaUsuario('${u.id}')">Baja</button>
        </td>
      </tr>`).join("")}</tbody>
    </table></div>` : `<p style="color:var(--text-muted);">Sin miembros registrados.</p>`;

  const bSnap = await getDocs(collection(db, "bajas_musa")), bajas = [];
  bSnap.forEach((d) => bajas.push({ id: d.id, ...d.data() }));
  document.getElementById("bajas-admin-list").innerHTML = bajas.length ? bajas.map((b) => `
    <div class="post-item">
      <div class="post-item-info"><h3>${escHtml(b.nombre || b.correo)}</h3><div class="post-meta">${escHtml(b.correo)} · ${escHtml(b.motivoBaja || "Baja")}</div></div>
      <div class="post-item-actions"><button type="button" class="btn danger small" onclick="eliminarBajaHistorial('${b.id}')">Eliminar</button></div>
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
  if (currentUserRole !== "master" && currentUserRole !== "lider") return;
  if (!confirm("¿Eliminar este registro del historial de bajas permanentemente?")) return;
  await ejecutarModeracion("No se pudo eliminar el registro de baja.", async () => { await deleteDoc(doc(db, "bajas_musa", id)); await cargarEquipoYBajas(); });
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
  document.getElementById("em-rol").value = (u.rol || "miembro").toLowerCase() === "lider" ? "lider" : "miembro";
  document.getElementById("em-status").textContent = "";
  abrirModal("edit-member-modal");
};

document.getElementById("edit-member-form").addEventListener("submit", async (e) => {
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
  if (id === currentUserDocId) { currentUserData = { ...currentUserData, ...updates }; cargarPerfilTab(); actualizarTopbarUsuario(); }
  cerrarModal("edit-member-modal"); cargarEquipoYBajas();
});

window.aprobarNuevoMiembro = async (id) => {
  const n = (window.__nuevosCache || []).find((x) => x.id === id); if (!n) return;
  const pass = generarPassword(10);
  try { await createUserWithEmailAndPassword(secondaryAuth, n.correo.toLowerCase(), pass); await signOut(secondaryAuth); } catch (e) {}
  await addDoc(collection(db, "usuarios"), {
    nombre: n.nombre, apodo: n.apodo || "", correo: n.correo.toLowerCase(), matricula: n.matricula || "",
    programa: n.programa || n.carrera || "", carrera: n.programa || n.carrera || "", semestre: n.semestre || "",
    semestresEnMusa: 1, whatsapp: n.whatsapp || n.telefono || "", rol: "miembro", foto: "",
    passwordTemporal: pass, creadoEn: Date.now()
  });
  await fetch(CREDENTIALS_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre: n.nombre, correo: n.correo.toLowerCase(), rol: "miembro", password: pass, whatsappGroupUrl: WA_GROUP_LINK, panelUrl: `${window.location.origin}/admin.html` }) }).catch(() => {});
  await deleteDoc(doc(db, "nuevos_miembros", id)); cargarEquipoYBajas();
};
window.rechazarNuevoMiembro = async (id) => { if (confirm("¿Rechazar y eliminar esta solicitud?")) { await deleteDoc(doc(db, "nuevos_miembros", id)); cargarEquipoYBajas(); } };
window.darBajaUsuario = async (id) => { const u = allUsersCache.find((x) => x.id === id); if (!u || !confirm(`¿Dar de baja a ${u.nombre || u.correo}?`)) return; await addDoc(collection(db, "bajas_musa"), { ...u, motivoBaja: "Baja administrativa", bajaEn: Date.now() }); await deleteDoc(doc(db, "usuarios", id)); cargarEquipoYBajas(); };

document.getElementById("team-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const st = document.getElementById("team-status"), btn = document.getElementById("team-submit-btn"); btn.disabled = true;
  const nombre = document.getElementById("team-nombre").value.trim(), apodo = document.getElementById("team-apodo").value.trim();
  const matricula = document.getElementById("team-matricula").value.trim(), semestre = document.getElementById("team-semestre").value;
  const rol = document.getElementById("team-rol").value, programa = teamProgSel.value === "__OTRA__" ? document.getElementById("team-programa-otro").value.trim() : teamProgSel.value;
  const whatsapp = document.getElementById("team-whatsapp").value.trim(), correo = document.getElementById("team-correo").value.trim().toLowerCase(), pass = generarPassword(10);
  try {
    try { await createUserWithEmailAndPassword(secondaryAuth, correo, pass); await signOut(secondaryAuth); }
    catch (authErr) { if (authErr.code !== "auth/email-already-in-use") throw authErr; }
    await addDoc(collection(db, "usuarios"), {
      nombre, apodo, matricula, semestre, semestresEnMusa: 1, programa, carrera: programa,
      whatsapp, correo, rol, foto: "", passwordTemporal: pass, creadoEn: Date.now()
    });
    await fetch(CREDENTIALS_API_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ nombre, correo, rol, password: pass, whatsappGroupUrl: WA_GROUP_LINK, panelUrl: `${window.location.origin}/admin.html` }) }).catch(() => {});
    cerrarModal("team-modal"); cargarEquipoYBajas();
  } catch (err) { st.textContent = "Error: " + err.message; st.className = "status-msg error"; }
  finally { btn.disabled = false; }
});

document.getElementById("download-team-csv-btn").addEventListener("click", () => {
  if (!allUsersCache.length) return;
  const rows = [["Nombre", "Apodo", "Matricula", "Carrera", "Semestre", "Semestres en MUSA", "Rol", "WhatsApp", "Correo"],
    ...allUsersCache.map((u) => [u.nombre || "", u.apodo || "", u.matricula || "", u.programa || u.carrera || "", u.semestre || "", u.semestresEnMusa ?? 1, u.rol || "", u.whatsapp || u.telefono || "", u.correo || ""])];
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
  document.getElementById("sede-cred-rol").textContent = `${currentUserRole.toUpperCase()} · MUSA LA SALLE BAJÍO`;
  document.getElementById("sede-cred-mat").textContent = `MATRÍCULA UNI: ${currentUserData?.matricula || "-"}`;
  document.getElementById("sede-cred-carrera").textContent = [currentUserData?.programa || currentUserData?.carrera || "Carrera", currentUserData?.semestre ? `Semestre ${currentUserData.semestre}` : "", `${currentUserData?.semestresEnMusa ?? 1} sem. en MUSA`].filter(Boolean).join(" · ");
  const email = (auth.currentUser?.email || "").toLowerCase(), qrEl = document.getElementById("sede-cred-qr");
  if (email && qrEl) { qrEl.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(`MUSA_CRED:${email}`)}`; qrEl.style.display = "block"; }
}

function cargarPerfilTab() {
  const email = auth.currentUser?.email || "";
  document.getElementById("profile-nombre-ro").value = currentUserData?.nombre || "";
  document.getElementById("profile-rol-ro").value = currentUserRole.toUpperCase();
  document.getElementById("profile-correo-ro").value = email;
  document.getElementById("profile-matricula-ro").value = currentUserData?.matricula || "-";
  document.getElementById("profile-apodo").value = currentUserData?.apodo || "";
  document.getElementById("prop-proponente-nombre").value = currentUserData?.nombre || currentUserData?.apodo || "";
  document.getElementById("prop-proponente-correo").value = email;
  renderProfileAvatar();
}

document.getElementById("profile-photo-file").addEventListener("change", (e) => leerImagenComprimida(e.target.files[0], 320, 0.78, (d) => { perfilFotoBase64 = d; renderProfileAvatar(); }));
document.getElementById("profile-photo-clear").addEventListener("click", () => { perfilFotoBase64 = ""; renderProfileAvatar(); });
document.getElementById("profile-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const apodo = document.getElementById("profile-apodo").value.trim();
  if (currentUserDocId) { await updateDoc(doc(db, "usuarios", currentUserDocId), { apodo, foto: perfilFotoBase64 }); if (currentUserData) { currentUserData.apodo = apodo; currentUserData.foto = perfilFotoBase64; } }
  actualizarTopbarUsuario(); renderProfileAvatar(); renderChatSidebar((document.getElementById("chat-search-input")?.value || "").trim().toLowerCase());
  const st = document.getElementById("profile-status"); st.textContent = "¡Perfil guardado!"; st.className = "status-msg success";
});

document.getElementById("change-pwd-form").addEventListener("submit", async (e) => {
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

// ================= IMPRIMIR / GUARDAR CREDENCIAL =================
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
