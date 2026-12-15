/**
 * pwa.js — App instalable (PWA) de LAMA QuitoConnect.
 *  - Registra el service worker (sw.js).
 *  - Muestra en la pantalla de ingreso cómo instalar la app: en iPhone, las instrucciones de Safari
 *    (Compartir → Añadir a pantalla de inicio); en Android/Chrome, un botón "Instalar app".
 *  - entregar(): guarda un archivo generado (PDF, respaldo). En la app instalada del iPhone las
 *    descargas normales no funcionan bien, así que se ofrece la hoja de Compartir
 *    (Guardar en Archivos, WhatsApp, correo…).
 */
const PWA = (() => {
  const CLAVE_OCULTO = "qc_instalar_oculto";
  const ua = navigator.userAgent || "";
  const esIOS = () => /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const esInstalada = () =>
    window.navigator.standalone === true ||
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches);

  // ---------- Service worker ----------
  function registrar() {
    if (!("serviceWorker" in navigator)) return;
    const seguro = location.protocol === "https:" || ["localhost", "127.0.0.1"].includes(location.hostname);
    if (!seguro) return;
    navigator.serviceWorker.register("sw.js").catch(err => console.warn("No se pudo registrar el service worker:", err));
  }

  // ---------- Aviso de instalación ----------
  let _eventoInstalar = null;   // Android/Chrome: permite mostrar el diálogo de instalación propio

  const ICONO_COMPARTIR = `<svg class="ia-compartir" width="14" height="17" viewBox="0 0 14 17" aria-label="Compartir">
    <path d="M7 1v10M3.5 4.5 7 1l3.5 3.5" fill="none" stroke="#1f5fa8" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M4.5 7H2.2A1.2 1.2 0 0 0 1 8.2v6.6A1.2 1.2 0 0 0 2.2 16h9.6a1.2 1.2 0 0 0 1.2-1.2V8.2A1.2 1.2 0 0 0 11.8 7H9.5" fill="none" stroke="#1f5fa8" stroke-width="1.6" stroke-linecap="round"/></svg>`;

  function pintarAviso() {
    const card = document.querySelector(".login-card");
    if (!card) return;
    let caja = document.getElementById("instalarApp");
    const oculto = (() => { try { return localStorage.getItem(CLAVE_OCULTO) === "1"; } catch (e) { return false; } })();
    let html = "";
    if (!esInstalada() && !oculto) {
      if (esIOS()) {
        html = `<span class="ia-ico" aria-hidden="true">📲</span>
          <span class="ia-txt"><b>Instala la app en tu iPhone</b><br />
          En Safari toca ${ICONO_COMPARTIR} <b>Compartir</b> y luego <b>“Añadir a pantalla de inicio”</b>.</span>`;
      } else if (_eventoInstalar) {
        html = `<span class="ia-ico" aria-hidden="true">📲</span>
          <span class="ia-txt"><b>Instala la app en tu celular</b><br />Ábrela desde la pantalla de inicio, como cualquier otra app.<br />
          <button type="button" class="btn btn-sm" id="btnInstalarApp">Instalar app</button></span>`;
      }
    }
    if (!html) { if (caja) caja.remove(); return; }
    if (!caja) {
      caja = document.createElement("div");
      caja.id = "instalarApp";
      caja.className = "instalar-app";
      card.appendChild(caja);
    }
    caja.innerHTML = html + `<button type="button" class="ia-cerrar" id="btnOcultarInstalar" aria-label="Ocultar aviso" title="No mostrar de nuevo">&times;</button>`;
    document.getElementById("btnOcultarInstalar").addEventListener("click", () => {
      try { localStorage.setItem(CLAVE_OCULTO, "1"); } catch (e) { /* modo privado */ }
      caja.remove();
    });
    const btn = document.getElementById("btnInstalarApp");
    if (btn) btn.addEventListener("click", async () => {
      if (!_eventoInstalar) return;
      _eventoInstalar.prompt();
      try { await _eventoInstalar.userChoice; } catch (e) { /* cancelado */ }
      _eventoInstalar = null;
      pintarAviso();
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();          // se muestra el botón propio en lugar de la barra del navegador
    _eventoInstalar = e;
    pintarAviso();
  });
  window.addEventListener("appinstalled", () => { _eventoInstalar = null; pintarAviso(); });

  // ---------- Entrega de archivos ----------
  // En la app instalada del iPhone: hoja de Compartir. En los demás casos: descarga normal.
  const usarCompartir = () => esIOS() && esInstalada() && typeof navigator.share === "function";

  function descargar(blob, nombre) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  function entregar(blob, nombre) {
    const archivo = new File([blob], nombre, { type: blob.type || "application/octet-stream" });
    if (!usarCompartir() || (navigator.canShare && !navigator.canShare({ files: [archivo] }))) {
      descargar(blob, nombre);
      return;
    }
    // La generación del PDF puede tardar (mapa, fuente) y Safari exige un toque reciente para
    // abrir la hoja de Compartir: por eso se pide un toque en este botón.
    const url = URL.createObjectURL(blob);
    UI.openModal("Archivo listo", `
      <p style="margin-top:0"><b>${UI.esc(nombre)}</b></p>
      <p class="muted">Elige <b>Guardar en Archivos</b> para tenerlo en el iPhone, o compártelo por WhatsApp o correo.</p>
      <div class="btn-row">
        <button type="button" class="btn" id="btnCompartirArchivo">📤 Guardar o compartir</button>
        <a class="btn btn-outline" id="btnAbrirArchivo" href="${url}" target="_blank" rel="noopener">Abrir</a>
      </div>`);
    document.getElementById("btnCompartirArchivo").addEventListener("click", async () => {
      try {
        await navigator.share({ files: [archivo], title: nombre });
        UI.closeModal();
      } catch (err) {
        if (err && err.name === "AbortError") return;   // el usuario cerró la hoja de Compartir
        console.warn("No se pudo compartir; se descarga:", err);
        descargar(blob, nombre);
      }
    });
  }

  // jsPDF: reemplaza doc.save(nombre)
  function guardarPDF(doc, nombre) {
    if (!usarCompartir()) { doc.save(nombre); return; }
    entregar(doc.output("blob"), nombre);
  }

  // ---------- Arranque ----------
  registrar();
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", pintarAviso);
  else pintarAviso();

  return { esIOS, esInstalada, entregar, guardarPDF, pintarAviso };
})();
window.PWA = PWA;
