/**
 * galeria.js — Módulo "Galería".
 *  - Pantalla principal: carrete con las fotos favoritas y la lista de portafolios.
 *  - Portafolio: fotos en cuadrícula; admin y secretario suben fotos, marcan favoritas,
 *    eligen la portada, cambian títulos y eliminan.
 *  - Visor a pantalla completa con flechas, deslizamiento y teclado; descarga solo para el administrador.
 * Las fotos se reducen en el navegador (máx. 1600 px y una miniatura de 480 px) antes de subirlas.
 */
const Galeria = (() => {
  const MAX_LADO = 1600, CALIDAD = 0.85;
  const MAX_MINI = 480, CALIDAD_MINI = 0.8;
  const MAX_ARCHIVO_MB = 25;      // tamaño máximo del archivo original
  const MAX_POR_VEZ = 30;         // fotos por subida
  const INTERVALO = 5000;         // carrete: cambio automático cada 5 s
  const VIGENCIA = 50 * 60 * 1000; // las URL firmadas duran 1 h; se renuevan a los 50 min

  let _portafolios = [];
  let _fotos = [];       // todas las fotos (para portadas, conteos y favoritas)
  let _actual = null;    // id del portafolio abierto
  let _subiendo = false;
  let _favCambio = false;  // se cambió una favorita desde el visor
  const _urls = {};      // ruta -> { url, hasta }

  const esc = (s) => UI.esc(s);
  const puede = () => UI.puede("galeria");
  const puedeDescargar = () => UI.puede("galeria_descarga");   // solo administrador
  const $ = (id) => document.getElementById(id);

  // ---------------- URLs firmadas con caché ----------------
  async function urlsDe(paths) {
    const ahora = Date.now();
    const faltan = [...new Set(paths.filter(p => p && !(_urls[p] && _urls[p].hasta > ahora)))];
    if (faltan.length) {
      const mapa = await DB.galeria.urls(faltan);
      Object.entries(mapa).forEach(([p, url]) => { _urls[p] = { url, hasta: ahora + VIGENCIA }; });
    }
    const r = {};
    paths.forEach(p => { if (p && _urls[p]) r[p] = _urls[p].url; });
    return r;
  }

  // ---------------- Procesar imágenes ----------------
  function cargarImagen(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("no es una imagen válida")); };
      img.src = url;
    });
  }
  function aJpeg(img, max, calidad) {
    return new Promise((resolve, reject) => {
      const escala = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * escala));
      const h = Math.max(1, Math.round(img.naturalHeight * escala));
      const canvas = document.createElement("canvas");
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";             // transparencias de PNG sobre blanco
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(b => (b ? resolve({ blob: b, w, h }) : reject(new Error("no se pudo procesar"))), "image/jpeg", calidad);
    });
  }

  // ---------------- Utilidades ----------------
  const fotosDe = (pid) => _fotos.filter(f => f.portafolioId === pid);
  const favoritas = () => _fotos.filter(f => f.favorita);
  const portafolio = (id) => _portafolios.find(p => p.id === id);
  function portadaDe(p) {
    const lista = fotosDe(p.id);
    return lista.find(f => f.id === p.portadaId) || lista[0] || null;
  }
  const ordenPortafolios = (a, b) => String(b.fecha || b.creado || "").localeCompare(String(a.fecha || a.creado || ""));
  function nombreArchivo(f) {
    const p = portafolio(f.portafolioId);
    const base = (f.titulo || (p && p.nombre) || "foto")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
    return `${base || "foto"}-${f.id}.jpg`;
  }
  const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

  // ---------------- Carga ----------------
  async function render() {
    _actual = null;
    mostrarInicio();
    $("btnNuevoPortafolio").style.display = puede() ? "" : "none";
    $("galPortafolios").innerHTML = `<p class="muted">Cargando...</p>`;
    $("carreteVacio").textContent = "Cargando...";
    try {
      await recargar();
      pintarInicio();
    } catch (err) {
      console.error("Error al cargar la galería:", err);
      Carrete.detener();
      $("carreteVacio").textContent = "";
      $("galPortafolios").innerHTML = `<p class="login-error">No se pudo cargar la galería: ${esc(err.message || String(err))}</p>`;
    }
  }
  async function recargar() {
    const [p, f] = await Promise.all([DB.galeria.portafolios.listar(), DB.galeria.fotos.listar()]);
    _portafolios = p.sort(ordenPortafolios);
    _fotos = f;
  }

  function mostrarInicio() {
    $("galeriaInicio").classList.remove("hidden");
    $("galeriaDetalle").classList.add("hidden");
  }

  // ---------------- Pantalla principal ----------------
  async function pintarInicio() {
    await Carrete.cargar(favoritas());
    await pintarPortafolios();
  }

  async function pintarPortafolios() {
    const cont = $("galPortafolios");
    const q = ($("buscarPortafolio").value || "").trim().toLowerCase();
    const lista = _portafolios.filter(p => !q || p.nombre.toLowerCase().includes(q) || p.descripcion.toLowerCase().includes(q));
    if (!_portafolios.length) {
      cont.innerHTML = `<p class="muted">Aún no hay portafolios.${puede() ? " Crea el primero con <b>+ Nuevo portafolio</b>." : ""}</p>`;
      return;
    }
    if (!lista.length) { cont.innerHTML = `<p class="muted">Ningún portafolio coincide con la búsqueda.</p>`; return; }
    let urls = {};
    try { urls = await urlsDe(lista.map(p => (portadaDe(p) || {}).miniaturaPath)); }
    catch (err) { console.warn("No se pudieron obtener las portadas:", err); }
    cont.innerHTML = lista.map(p => {
      const portada = portadaDe(p);
      const src = portada && urls[portada.miniaturaPath];
      const n = fotosDe(p.id).length;
      const nf = fotosDe(p.id).filter(f => f.favorita).length;
      return `
        <button type="button" class="gal-portafolio" data-abrir="${esc(p.id)}">
          <span class="gal-portada">${src ? `<img src="${esc(src)}" alt="" loading="lazy" />` : `<span class="gal-portada-vacia" aria-hidden="true">📷</span>`}</span>
          <span class="gal-portafolio-info">
            <b>${esc(p.nombre)}</b>
            <span class="muted">${p.fecha ? esc(UI.fmtFecha(p.fecha)) + " · " : ""}${plural(n, "foto", "fotos")}${nf ? ` · ★ ${nf}` : ""}</span>
          </span>
        </button>`;
    }).join("");
  }

  // ---------------- Carrete de favoritas ----------------
  const Carrete = (() => {
    let lista = [], i = 0, timer = null, pausa = false, urls = {};
    const reducido = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    async function cargar(fotos) {
      detener();
      lista = fotos;
      i = 0;
      const vacio = $("carreteVacio");
      const cuerpo = $("carreteCuerpo");
      if (!lista.length) {
        cuerpo.classList.add("hidden");
        vacio.innerHTML = puede()
          ? "Aún no hay fotos favoritas. Abre un portafolio y toca la ☆ de una foto para que aparezca aquí."
          : "Aún no hay fotos favoritas.";
        return;
      }
      vacio.textContent = "";
      cuerpo.classList.remove("hidden");
      try { urls = await urlsDe(lista.map(f => f.archivoPath)); }
      catch (err) { console.warn("No se pudieron obtener las fotos favoritas:", err); urls = {}; }
      const puntos = $("carretePuntos");
      puntos.innerHTML = lista.length <= 12
        ? lista.map((_, k) => `<button type="button" class="carrete-punto" data-ir="${k}" aria-label="Foto ${k + 1}"></button>`).join("")
        : "";
      const varias = lista.length > 1;
      $("carreteAnt").classList.toggle("hidden", !varias);
      $("carreteSig").classList.toggle("hidden", !varias);
      mostrar(0);
      iniciar();
    }

    function mostrar(k) {
      if (!lista.length) return;
      i = (k + lista.length) % lista.length;
      const f = lista[i];
      const p = portafolio(f.portafolioId);
      const img = $("carreteImg");
      img.src = urls[f.archivoPath] || "";
      img.alt = f.titulo || (p ? p.nombre : "Foto favorita");
      $("carreteTitulo").textContent = f.titulo || "";
      $("carretePortafolio").textContent = p ? p.nombre : "";
      $("carreteContador").textContent = `${i + 1} / ${lista.length}`;
      document.querySelectorAll("#carretePuntos .carrete-punto").forEach((b, k) => b.setAttribute("aria-current", String(k === i)));
      // precarga la siguiente
      const sig = lista[(i + 1) % lista.length];
      if (sig && urls[sig.archivoPath]) { const pre = new Image(); pre.src = urls[sig.archivoPath]; }
    }

    function iniciar() {
      detener();
      if (lista.length < 2 || reducido()) return;
      timer = setInterval(() => {
        const visible = $("view-galeria").classList.contains("active") && !$("galeriaInicio").classList.contains("hidden");
        if (!visible) { detener(); return; }
        if (!pausa && !document.hidden && $("visor").classList.contains("hidden")) mostrar(i + 1);
      }, INTERVALO);
    }
    function detener() { if (timer) clearInterval(timer); timer = null; }
    function mover(d) { mostrar(i + d); iniciar(); }  // al mover a mano se reinicia el tiempo

    function init() {
      const c = $("carrete");
      $("carreteAnt").addEventListener("click", () => mover(-1));
      $("carreteSig").addEventListener("click", () => mover(1));
      $("carretePuntos").addEventListener("click", (e) => {
        const b = e.target.closest("[data-ir]");
        if (b) { mostrar(Number(b.dataset.ir)); iniciar(); }
      });
      $("carreteAbrir").addEventListener("click", () => { if (lista.length) Visor.abrir(lista, i); });
      c.addEventListener("mouseenter", () => { pausa = true; });
      c.addEventListener("mouseleave", () => { pausa = false; });
      c.addEventListener("focusin", () => { pausa = true; });
      c.addEventListener("focusout", () => { pausa = false; });
      c.addEventListener("keydown", (e) => {
        if (e.key === "ArrowLeft") { e.preventDefault(); mover(-1); }
        if (e.key === "ArrowRight") { e.preventDefault(); mover(1); }
      });
      deslizar($("carreteMarco"), (d) => mover(d));
    }
    return { cargar, init, detener, mostrar, actual: () => i, total: () => lista.length };
  })();

  // Deslizar con el dedo: llama fn(+1) hacia la izquierda y fn(-1) hacia la derecha
  function deslizar(el, fn) {
    let x0 = null, y0 = null;
    el.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    el.addEventListener("touchend", (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) fn(dx < 0 ? 1 : -1);
    });
  }

  // ---------------- Detalle de un portafolio ----------------
  async function abrirPortafolio(id) {
    const p = portafolio(id);
    if (!p) return;
    _actual = id;
    Carrete.detener();
    $("galeriaInicio").classList.add("hidden");
    $("galeriaDetalle").classList.remove("hidden");
    $("galAccionesAdmin").classList.toggle("hidden", !puede());
    $("galProgreso").textContent = "";
    pintarCabecera();
    window.scrollTo(0, 0);
    await pintarFotos();
  }

  function pintarCabecera() {
    const p = portafolio(_actual);
    if (!p) return;
    $("galDetTitulo").textContent = p.nombre;
    const n = fotosDe(p.id).length;
    $("galDetInfo").innerHTML = [p.fecha ? esc(UI.fmtFecha(p.fecha)) : "", plural(n, "foto", "fotos")].filter(Boolean).join(" · ")
      + (p.descripcion ? `<br>${esc(p.descripcion)}` : "");
  }

  async function pintarFotos() {
    const cont = $("galFotos");
    const p = portafolio(_actual);
    const lista = fotosDe(_actual);
    if (!lista.length) {
      cont.innerHTML = `<p class="muted">Este portafolio aún no tiene fotos.${puede() ? " Usa <b>📤 Subir fotos</b>." : ""}</p>`;
      return;
    }
    let urls = {};
    try { urls = await urlsDe(lista.map(f => f.miniaturaPath)); }
    catch (err) { console.warn("No se pudieron obtener las miniaturas:", err); }
    const admin = puede();
    cont.innerHTML = lista.map((f, k) => {
      const esPortada = portadaDe(p) && portadaDe(p).id === f.id;
      return `
      <figure class="gal-foto${f.favorita ? " es-favorita" : ""}" data-id="${esc(f.id)}">
        <button type="button" class="gal-foto-ver" data-ver="${k}" aria-label="Ver foto ${k + 1}${f.titulo ? ": " + esc(f.titulo) : ""}">
          ${urls[f.miniaturaPath] ? `<img src="${esc(urls[f.miniaturaPath])}" alt="" loading="lazy" />` : `<span class="gal-portada-vacia">📷</span>`}
        </button>
        ${admin
          ? `<button type="button" class="gal-fav" data-fav="${esc(f.id)}" aria-pressed="${f.favorita}"
               title="${f.favorita ? "Quitar de favoritas" : "Marcar como favorita"}" aria-label="${f.favorita ? "Quitar de favoritas" : "Marcar como favorita"}">${f.favorita ? "★" : "☆"}</button>`
          : (f.favorita ? `<span class="gal-fav gal-fav-fija" title="Favorita" aria-label="Favorita">★</span>` : "")}
        ${esPortada ? `<span class="gal-etiqueta">Portada</span>` : ""}
        <figcaption>
          <span class="gal-foto-titulo">${esc(f.titulo || "")}</span>
          ${admin ? `<span class="gal-foto-acciones">
            <button type="button" class="icon-btn" data-titulo="${esc(f.id)}" title="Cambiar título" aria-label="Cambiar título">✏️</button>
            ${esPortada ? "" : `<button type="button" class="icon-btn" data-portada="${esc(f.id)}" title="Usar como portada" aria-label="Usar como portada">🖼️</button>`}
            <button type="button" class="icon-btn" data-borrar="${esc(f.id)}" title="Eliminar foto" aria-label="Eliminar foto">🗑️</button>
          </span>` : ""}
        </figcaption>
      </figure>`;
    }).join("");
  }

  // ---------------- Acciones sobre fotos ----------------
  async function alternarFavorita(id) {
    const f = _fotos.find(x => x.id === id);
    if (!f) return;
    try {
      const g = await DB.galeria.fotos.guardar({ ...f, favorita: !f.favorita });
      Object.assign(f, g);
      _favCambio = true;
      UI.toast(f.favorita ? "Foto agregada al carrete de favoritas." : "Foto quitada de favoritas.");
      if (_actual) await pintarFotos();
      Visor.refrescar();
    } catch (err) {
      console.error(err);
      UI.toast("No se pudo cambiar la favorita: " + (err.message || err));
    }
  }

  async function usarPortada(id) {
    const p = portafolio(_actual);
    if (!p) return;
    try {
      Object.assign(p, await DB.galeria.portafolios.guardar({ ...p, portadaId: id }));
      UI.toast("Portada actualizada.");
      await pintarFotos();
    } catch (err) {
      console.error(err);
      UI.toast("No se pudo cambiar la portada: " + (err.message || err));
    }
  }

  function editarTitulo(id) {
    const f = _fotos.find(x => x.id === id);
    if (!f) return;
    UI.openModal("Título de la foto", `
      <form id="formTituloFoto">
        <div class="form-field">
          <label for="tituloFoto">Título (opcional, se muestra en el carrete y el visor)</label>
          <input id="tituloFoto" name="titulo" maxlength="200" value="${esc(f.titulo)}" />
        </div>
        <p class="login-error" id="tituloFotoError"></p>
        <div class="btn-row">
          <button type="submit" class="btn">Guardar</button>
          <button type="button" class="btn btn-outline" id="cancelTituloFoto">Cancelar</button>
        </div>
      </form>`);
    $("cancelTituloFoto").addEventListener("click", UI.closeModal);
    $("tituloFoto").focus();
    $("formTituloFoto").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector("button[type=submit]");
      btn.disabled = true;
      try {
        Object.assign(f, await DB.galeria.fotos.guardar({ ...f, titulo: $("tituloFoto").value }));
        UI.closeModal();
        UI.toast("Título guardado.");
        await pintarFotos();
        Visor.refrescar();
      } catch (err) {
        $("tituloFotoError").textContent = err.message || String(err);
        btn.disabled = false;
      }
    });
  }

  async function borrarFoto(id) {
    const f = _fotos.find(x => x.id === id);
    if (!f) return;
    if (!confirm("¿Eliminar esta foto? No se puede deshacer.")) return;
    try {
      await DB.galeria.fotos.eliminar(id);
      _fotos = _fotos.filter(x => x.id !== id);
      const p = portafolio(f.portafolioId);
      if (p && p.portadaId === id) {
        // la portada vuelve a ser la foto más reciente
        try { Object.assign(p, await DB.galeria.portafolios.guardar({ ...p, portadaId: "" })); }
        catch (e) { console.warn("No se pudo quitar la portada:", e); p.portadaId = ""; }
      }
      DB.galeria.eliminarArchivos([f.archivoPath, f.miniaturaPath]).catch(e => console.warn("No se borró el archivo:", e));
      UI.toast("Foto eliminada.");
      pintarCabecera();
      await pintarFotos();
    } catch (err) {
      console.error(err);
      UI.toast("No se pudo eliminar la foto: " + (err.message || err));
    }
  }

  // ---------------- Subir fotos ----------------
  async function subir(files) {
    if (_subiendo || !_actual) return;
    const pid = _actual;
    let lista = [...files];
    if (!lista.length) return;
    const prog = $("galProgreso");
    if (lista.length > MAX_POR_VEZ) {
      UI.toast(`Se subirán solo las primeras ${MAX_POR_VEZ} fotos. Sube el resto en otra tanda.`);
      lista = lista.slice(0, MAX_POR_VEZ);
    }
    _subiendo = true;
    $("btnSubirFotos").classList.add("deshabilitado");
    $("inputFotos").disabled = true;
    const fallas = [];
    let ok = 0;
    for (let k = 0; k < lista.length; k++) {
      const file = lista[k];
      prog.textContent = `Subiendo ${k + 1} de ${lista.length}...`;
      const subidas = [];
      try {
        if (file.type && !file.type.startsWith("image/")) throw new Error("no es una imagen");
        if (file.size > MAX_ARCHIVO_MB * 1024 * 1024) throw new Error(`supera ${MAX_ARCHIVO_MB} MB`);
        const img = await cargarImagen(file);
        const grande = await aJpeg(img, MAX_LADO, CALIDAD);
        const mini = await aJpeg(img, MAX_MINI, CALIDAD_MINI);
        const id = DB._uid();
        const rutaG = `${pid}/${id}.jpg`, rutaM = `${pid}/${id}_m.jpg`;
        subidas.push(await DB.galeria.subirArchivo(rutaG, grande.blob));
        subidas.push(await DB.galeria.subirArchivo(rutaM, mini.blob));
        const foto = await DB.galeria.fotos.guardar({
          id, portafolioId: pid, archivoPath: rutaG, miniaturaPath: rutaM, favorita: false,
          ancho: grande.w, alto: grande.h, tamano: grande.blob.size,
          subidoPor: (Auth.usuario() && Auth.usuario().cedula) || "",
        });
        _fotos.unshift(foto);
        ok++;
      } catch (err) {
        console.warn("No se subió", file.name, err);
        // sin registro, no se dejan archivos huérfanos en el bucket
        if (subidas.length) DB.galeria.eliminarArchivos(subidas).catch(() => {});
        fallas.push(`${file.name} (${err.message || err})`);
        if (/supabase_galeria\.sql/.test(err.message || "")) break;   // falta el SQL: no sigue intentando
      }
    }
    _subiendo = false;
    $("btnSubirFotos").classList.remove("deshabilitado");
    $("inputFotos").disabled = false;
    $("inputFotos").value = "";
    prog.textContent = fallas.length
      ? `${plural(ok, "foto subida", "fotos subidas")}. No se pudieron subir: ${fallas.join("; ")}`
      : "";
    UI.toast(fallas.length ? `Se subieron ${ok} de ${lista.length} fotos.` : `${plural(ok, "foto subida", "fotos subidas")}.`);
    if (_actual === pid) { pintarCabecera(); await pintarFotos(); }
  }

  // ---------------- Portafolios: crear, editar y eliminar ----------------
  function abrirForm(id) {
    const p = id ? portafolio(id) : null;
    UI.openModal(p ? "Editar portafolio" : "Nuevo portafolio", `
      <form id="formPortafolio">
        <div class="form-field">
          <label for="pfNombre">Nombre *</label>
          <input id="pfNombre" name="nombre" maxlength="100" required value="${esc(p ? p.nombre : "")}" placeholder="Ej.: Rodada a Baños 2026" />
        </div>
        <div class="form-field">
          <label for="pfFecha">Fecha del evento</label>
          <input id="pfFecha" name="fecha" type="date" value="${esc(p ? p.fecha : "")}" />
        </div>
        <div class="form-field">
          <label for="pfDesc">Descripción</label>
          <textarea id="pfDesc" name="descripcion" maxlength="500" rows="3">${esc(p ? p.descripcion : "")}</textarea>
        </div>
        <p class="login-error" id="pfError"></p>
        <div class="btn-row">
          <button type="submit" class="btn">${p ? "Guardar cambios" : "Crear portafolio"}</button>
          <button type="button" class="btn btn-outline" id="cancelPortafolio">Cancelar</button>
        </div>
      </form>`);
    $("cancelPortafolio").addEventListener("click", UI.closeModal);
    $("formPortafolio").addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const err = $("pfError");
      const btn = e.target.querySelector("button[type=submit]");
      err.textContent = "";
      const nombre = String(fd.get("nombre") || "").trim();
      if (!nombre) { err.textContent = "Escribe el nombre del portafolio."; return; }
      btn.disabled = true;
      try {
        const g = await DB.galeria.portafolios.guardar({
          ...(p || {}), nombre, fecha: fd.get("fecha") || "", descripcion: fd.get("descripcion") || "",
          creadoPor: p ? p.creadoPor : ((Auth.usuario() && Auth.usuario().cedula) || ""),
        });
        if (p) Object.assign(p, g); else _portafolios.push(g);
        _portafolios.sort(ordenPortafolios);
        UI.closeModal();
        UI.toast(p ? "Portafolio actualizado." : "Portafolio creado. Ya puedes subir fotos.");
        await abrirPortafolio(g.id);
      } catch (ex) {
        console.error(ex);
        err.textContent = ex.message || String(ex);
        btn.disabled = false;
      }
    });
  }

  async function eliminarPortafolio() {
    const p = portafolio(_actual);
    if (!p) return;
    const fotos = fotosDe(p.id);
    const aviso = fotos.length ? `\n\nSe eliminarán también sus ${plural(fotos.length, "foto", "fotos")}.` : "";
    if (!confirm(`¿Eliminar el portafolio "${p.nombre}"?${aviso}\n\nNo se puede deshacer.`)) return;
    try {
      await DB.galeria.portafolios.eliminar(p.id);
      DB.galeria.eliminarArchivos(fotos.flatMap(f => [f.archivoPath, f.miniaturaPath]))
        .catch(e => console.warn("No se borraron todos los archivos:", e));
      _portafolios = _portafolios.filter(x => x.id !== p.id);
      _fotos = _fotos.filter(f => f.portafolioId !== p.id);
      UI.toast("Portafolio eliminado.");
      await volver();
    } catch (err) {
      console.error(err);
      UI.toast("No se pudo eliminar el portafolio: " + (err.message || err));
    }
  }

  async function volver() {
    _actual = null;
    mostrarInicio();
    await pintarInicio();
  }

  // ---------------- Visor a pantalla completa ----------------
  const Visor = (() => {
    let lista = [], i = 0, urls = {}, anterior = null;

    async function abrir(fotos, k) {
      lista = fotos;
      anterior = document.activeElement;
      $("visor").classList.remove("hidden");
      document.body.classList.add("sin-scroll");
      try { urls = await urlsDe(lista.map(f => f.archivoPath)); }
      catch (err) { console.warn(err); urls = {}; }
      mostrar(k);
      $("visorCerrar").focus();
    }
    function mostrar(k) {
      if (!lista.length) return;
      i = (k + lista.length) % lista.length;
      const f = lista[i];
      const p = portafolio(f.portafolioId);
      const img = $("visorImg");
      img.src = urls[f.archivoPath] || "";
      img.alt = f.titulo || (p ? p.nombre : "Foto");
      $("visorTitulo").textContent = f.titulo || (p ? p.nombre : "");
      $("visorSub").textContent = `${f.titulo && p ? p.nombre + " · " : ""}${i + 1} / ${lista.length}`;
      const fav = $("visorFav");
      fav.classList.toggle("hidden", !puede());
      fav.textContent = f.favorita ? "★ Favorita" : "☆ Marcar favorita";
      fav.setAttribute("aria-pressed", String(f.favorita));
      $("visorDescargar").classList.toggle("hidden", !puedeDescargar());
      const varias = lista.length > 1;
      $("visorAnt").classList.toggle("hidden", !varias);
      $("visorSig").classList.toggle("hidden", !varias);
    }
    function cerrar() {
      if ($("visor").classList.contains("hidden")) return;
      $("visor").classList.add("hidden");
      document.body.classList.remove("sin-scroll");
      $("visorImg").src = "";
      // si se cambió alguna favorita desde el carrete, se actualiza el carrete
      if (_favCambio && !_actual) { _favCambio = false; Carrete.cargar(favoritas()); }
      if (anterior && anterior.focus && document.contains(anterior)) anterior.focus();
    }
    function refrescar() { if (!$("visor").classList.contains("hidden")) mostrar(i); }
    async function descargar() {
      const f = lista[i];
      if (!f || !puedeDescargar()) return;
      try {
        const url = await DB.galeria.urlDescarga(f.archivoPath, nombreArchivo(f));
        const a = document.createElement("a");
        a.href = url; a.download = nombreArchivo(f); a.rel = "noopener";
        document.body.appendChild(a); a.click(); a.remove();
      } catch (err) {
        UI.toast("No se pudo descargar la foto: " + (err.message || err));
      }
    }
    function init() {
      $("visorCerrar").addEventListener("click", cerrar);
      $("visorAnt").addEventListener("click", () => mostrar(i - 1));
      $("visorSig").addEventListener("click", () => mostrar(i + 1));
      $("visorFav").addEventListener("click", () => { if (lista[i]) alternarFavorita(lista[i].id); });
      $("visorDescargar").addEventListener("click", descargar);
      $("visor").addEventListener("click", (e) => { if (e.target.id === "visor" || e.target.id === "visorMarco") cerrar(); });
      document.addEventListener("keydown", (e) => {
        if ($("visor").classList.contains("hidden")) return;
        if (e.key === "Escape") { e.preventDefault(); cerrar(); }
        else if (e.key === "ArrowLeft") { e.preventDefault(); mostrar(i - 1); }
        else if (e.key === "ArrowRight") { e.preventDefault(); mostrar(i + 1); }
      });
      deslizar($("visorMarco"), (d) => mostrar(i + d));
    }
    return { abrir, cerrar, refrescar, init, actual: () => i };
  })();

  // ---------------- Eventos (una sola vez) ----------------
  function init() {
    $("btnNuevoPortafolio").addEventListener("click", () => abrirForm(null));
    $("buscarPortafolio").addEventListener("input", () => pintarPortafolios());
    $("galPortafolios").addEventListener("click", (e) => {
      const b = e.target.closest("[data-abrir]");
      if (b) abrirPortafolio(b.dataset.abrir);
    });
    $("btnVolverGaleria").addEventListener("click", volver);
    $("btnEditarPortafolio").addEventListener("click", () => abrirForm(_actual));
    $("btnEliminarPortafolio").addEventListener("click", eliminarPortafolio);
    $("inputFotos").addEventListener("change", (e) => subir(e.target.files));
    $("galFotos").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      if (b.dataset.ver !== undefined) Visor.abrir(fotosDe(_actual), Number(b.dataset.ver));
      else if (b.dataset.fav) alternarFavorita(b.dataset.fav);
      else if (b.dataset.portada) usarPortada(b.dataset.portada);
      else if (b.dataset.titulo) editarTitulo(b.dataset.titulo);
      else if (b.dataset.borrar) borrarFoto(b.dataset.borrar);
    });
    Carrete.init();
    Visor.init();
  }

  return { init, render, _carrete: Carrete, _visor: Visor };
})();
window.Galeria = Galeria;
