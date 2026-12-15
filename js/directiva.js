/**
 * directiva.js — Vista "Directiva de Capítulo".
 * Muestra a los socios con cargo de directiva (foto, nombre completo y cargo).
 * Presidente y Vicepresidente se destacan en grande en la fila superior.
 * Al tocar el nombre se muestra u oculta la tarjeta de contacto (teléfono, WhatsApp y correo).
 */
const Directiva = (() => {
  // Cargos destacados (fila superior) y cargos del resto de la directiva
  const DESTACADOS = ["Presidente", "Vicepresidente"];
  const RESTO = ["Tesorero", "Secretario", "Oficial de Mototurismo", "Gerente de Negocios"];
  let _eventos = false;

  // Número para wa.me: solo dígitos y con código de Ecuador (593) si viene en formato local
  function numeroWhatsApp(tel) {
    let d = String(tel || "").replace(/\D/g, "");
    if (d.startsWith("00")) d = d.slice(2);
    if (d.length === 10 && d.startsWith("0")) d = "593" + d.slice(1);
    else if (d.length === 9 && d.startsWith("9")) d = "593" + d;
    return d.length >= 10 ? d : "";
  }

  function contactoHtml(socio, idPanel) {
    const tel = (socio.telefono || "").trim();
    const mail = (socio.email || "").trim();
    const wa = numeroWhatsApp(tel);
    const filas = [];
    if (tel) {
      filas.push(`
        <a class="dir-contacto-item" href="tel:${UI.esc(tel.replace(/[^\d+]/g, ""))}">
          <span class="dir-contacto-ico" aria-hidden="true">📞</span>
          <span><small>Teléfono</small>${UI.esc(tel)}</span>
        </a>`);
    }
    if (wa) {
      filas.push(`
        <a class="dir-contacto-item" href="https://wa.me/${wa}" target="_blank" rel="noopener">
          <span class="dir-contacto-ico" aria-hidden="true">💬</span>
          <span><small>WhatsApp</small>Enviar mensaje</span>
        </a>`);
    }
    if (mail) {
      filas.push(`
        <a class="dir-contacto-item" href="mailto:${UI.esc(mail)}">
          <span class="dir-contacto-ico" aria-hidden="true">✉️</span>
          <span><small>Correo</small>${UI.esc(mail)}</span>
        </a>`);
    }
    return `
      <div class="dir-contacto" id="${idPanel}" hidden>
        ${filas.length ? filas.join("") : `<p class="muted dir-contacto-vacio">Sin datos de contacto registrados.</p>`}
      </div>`;
  }

  function tarjeta(cargo, socio, url, clase) {
    if (!socio) {
      return `
        <article class="dir-card ${clase} dir-vacante">
          ${Socios.avatarHtml("?", "", "avatar-xl")}
          <h3 class="dir-nombre muted">Vacante</h3>
          <p class="dir-cargo">${UI.esc(cargo)}</p>
        </article>`;
    }
    // invitado: tarjeta de contacto solo si el socio aprobó compartir sus datos
    // (la base de datos entrega teléfono y correo únicamente en ese caso)
    if (Auth.esInvitado() && !(socio.telefono || socio.email)) {
      return `
      <article class="dir-card ${clase}">
        ${Socios.avatarHtml(socio.nombre, url, "avatar-xl")}
        <h3 class="dir-nombre">${UI.esc(socio.nombre)}</h3>
        <p class="dir-cargo">${UI.esc(cargo)}</p>
      </article>`;
    }
    const idPanel = "dirContacto-" + cargo.toLowerCase().replace(/[^a-z]/g, "");
    return `
      <article class="dir-card ${clase}">
        ${Socios.avatarHtml(socio.nombre, url, "avatar-xl")}
        <h3 class="dir-nombre">
          <button type="button" class="dir-nombre-btn" aria-expanded="false" aria-controls="${idPanel}"
            title="Ver u ocultar contacto"><span class="dir-nombre-txt">${UI.esc(socio.nombre)}</span><span class="dir-flecha" aria-hidden="true">▾</span></button>
        </h3>
        <p class="dir-cargo">${UI.esc(cargo)}</p>
        ${contactoHtml(socio, idPanel)}
      </article>`;
  }

  function alternar(btn) {
    const panel = document.getElementById(btn.getAttribute("aria-controls"));
    if (!panel) return;
    const abrir = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", String(abrir));
    panel.hidden = !abrir;
    btn.closest(".dir-card").classList.toggle("dir-abierta", abrir);
  }

  async function render() {
    const cont = document.getElementById("directivaContenido");
    if (!_eventos) {
      cont.addEventListener("click", e => {
        const btn = e.target.closest(".dir-nombre-btn");
        if (btn) alternar(btn);
      });
      _eventos = true;
    }
    cont.innerHTML = `<p class="muted">Cargando...</p>`;
    try {
      // el invitado no lee la tabla de socios: recibe solo nombre, cargo y foto
      const invitado = Auth.esInvitado();
      const socios = invitado ? await DB.invitado.directiva() : await DB.socios.listar();
      const porCargo = {};
      socios.forEach(s => { if (s.rango && !porCargo[s.rango]) porCargo[s.rango] = s; });

      // URLs firmadas solo de quienes ocupan un cargo; si falla se muestran iniciales
      let urls = {};
      try {
        urls = await DB.fotos.urls([...DESTACADOS, ...RESTO].map(c => porCargo[c] && porCargo[c].fotoPath));
      } catch (err) {
        console.warn("No se pudieron obtener las fotos de la directiva:", err);
      }

      const fila = (cargos, clase) => cargos
        .map(c => tarjeta(c, porCargo[c], porCargo[c] ? urls[porCargo[c].fotoPath] : "", clase))
        .join("");

      cont.innerHTML = `
        ${!invitado || socios.some(s => s.telefono || s.email)
          ? `<p class="muted dir-ayuda">Toca el nombre de una persona para ver sus datos de contacto.</p>` : ""}
        <div class="dir-fila dir-destacados">${fila(DESTACADOS, "dir-card-grande")}</div>
        <div class="dir-fila dir-resto">${fila(RESTO, "dir-card-normal")}</div>`;
    } catch (err) {
      console.error("Error al cargar la directiva:", err);
      cont.innerHTML = `<p class="login-error">No se pudo cargar la directiva: ${UI.esc(err.message || String(err))}</p>`;
    }
  }

  return { render, numeroWhatsApp };
})();
window.Directiva = Directiva;
