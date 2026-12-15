/**
 * db.js — Capa de datos de LAMA QuitoConnect (Supabase)
 * -------------------------------------------------------------
 * Usa Supabase (PostgreSQL) como almacén en la nube. Mantiene el
 * MISMO contrato público (window.DB) que la versión IndexedDB, por
 * lo que el resto de la aplicación no cambia.
 *
 * Requiere:
 *   - El cliente supabase-js cargado en index.html (window.supabase).
 *   - js/config.js con window.APP_CONFIG = { SUPABASE_URL, SUPABASE_ANON_KEY }.
 *
 * Mapeo de columnas (la interfaz usa camelCase; Postgres usa snake_case):
 *   socios.fechaNacimiento        <-> fecha_nacimiento
 *   asambleas.mesCorrespondencia  <-> mes_correspondencia
 *   asambleas.ordenDia (array)    <-> orden_dia (jsonb)
 *   asistencia.asambleaId         <-> asamblea_id
 *   asistencia.socioId            <-> socio_id
 *   *.creado                      <-> creado (timestamptz)
 */
const DB = (() => {
  const cfg = window.APP_CONFIG || {};
  if (!window.supabase || !cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    console.error("[db.js] Falta el cliente supabase-js o js/config.js con las credenciales.");
  }
  const sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

  function uid() {
    // id compatible con la versión anterior (texto); Postgres lo guarda como text
    return (Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
  }

  function check(error) {
    if (error) throw new Error(error.message || "Error de Supabase");
  }

  // -------- Mapeos fila (DB) -> objeto (app) --------
  const socioDesde = (r) => ({
    id: r.id,
    nombre: r.nombre || "",
    identificacion: r.identificacion || "",
    telefono: r.telefono || "",
    email: r.email || "",
    fechaNacimiento: r.fecha_nacimiento || "",
    tipoSangre: r.tipo_sangre || "",
    sectorResidencia: r.sector_residencia || "",
    fotoPath: r.foto_path || "",
    rango: r.rango || "",
    activo: r.activo !== false,
    comparteContacto: r.comparte_contacto === true,
    creado: r.creado,
  });
  const asambleaDesde = (r) => ({
    id: r.id,
    fecha: r.fecha || "",
    hora: r.hora || "",
    lugar: r.lugar || "",
    mesCorrespondencia: r.mes_correspondencia || "",
    ordenDia: Array.isArray(r.orden_dia) ? r.orden_dia : (r.orden_dia || []),
    temas: r.temas || "",
    extraordinaria: r.extraordinaria === true,   // false = Ordinaria (por defecto)
    // coordenadas del lugar (null si no se registraron)
    lugarLat: r.lugar_lat == null ? null : Number(r.lugar_lat),
    lugarLng: r.lugar_lng == null ? null : Number(r.lugar_lng),
    creado: r.creado,
  });
  const asistenciaDesde = (r) => ({
    id: r.id,
    asambleaId: r.asamblea_id,
    socioId: r.socio_id,
    presente: !!r.presente,
    observacion: r.observacion || "",
  });

  // ====================== SOCIOS ======================
  const socios = {
    listar: async () => {
      const { data, error } = await sb.from("socios").select("*").order("nombre", { ascending: true });
      check(error);
      return (data || []).map(socioDesde);
    },
    obtener: async (id) => {
      const { data, error } = await sb.from("socios").select("*").eq("id", id).maybeSingle();
      check(error);
      return data ? socioDesde(data) : null;
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        nombre: (d.nombre || "").trim(),
        identificacion: (d.identificacion || "").trim(),
        telefono: (d.telefono || "").trim(),
        email: (d.email || "").trim(),
        fecha_nacimiento: d.fechaNacimiento || null,
        tipo_sangre: d.tipoSangre || "",
        sector_residencia: (d.sectorResidencia || "").trim(),
        foto_path: d.fotoPath || null,
        rango: d.rango || null,
        activo: d.activo !== false,
        creado: d.creado || new Date().toISOString(),
      };
      // aprobación de compartir teléfono y correo con invitados (respaldos antiguos no la traen: se conserva la actual)
      if (d.comparteContacto !== undefined) fila.comparte_contacto = !!d.comparteContacto;
      let { data, error } = await sb.from("socios").upsert(fila).select().single();
      if (error && /comparte_contacto/i.test(error.message || "")) {
        // falta la columna (docs/supabase_invitado.sql sin ejecutar): se guarda el resto del socio
        delete fila.comparte_contacto;
        ({ data, error } = await sb.from("socios").upsert(fila).select().single());
        check(error);
        return { ...socioDesde(data), sinConsentimiento: d.comparteContacto === true };
      }
      check(error);
      return socioDesde(data);
    },
    eliminar: async (id) => {
      const { error } = await sb.from("socios").delete().eq("id", id);
      check(error);
    },
  };

  // ====================== COPILOTOS ======================
  const copilotoDesde = (r) => ({
    id: r.id,
    nombre: r.nombre || "",
    parentesco: r.parentesco || "",
    tipoSangre: r.tipo_sangre || "",
    fechaNacimiento: r.fecha_nacimiento || "",
    socioId: r.socio_id || "",   // socio con quien tiene afinidad
    creado: r.creado,
  });

  const copilotos = {
    listar: async () => {
      const { data, error } = await sb.from("copilotos").select("*").order("nombre", { ascending: true });
      check(error);
      return (data || []).map(copilotoDesde);
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        nombre: (d.nombre || "").trim(),
        parentesco: d.parentesco || null,
        tipo_sangre: d.tipoSangre || null,
        fecha_nacimiento: d.fechaNacimiento || null,
        socio_id: d.socioId || null,
        creado: d.creado || new Date().toISOString(),
      };
      const { data, error } = await sb.from("copilotos").upsert(fila).select().single();
      check(error);
      return copilotoDesde(data);
    },
    eliminar: async (id) => {
      const { error } = await sb.from("copilotos").delete().eq("id", id);
      check(error);
    },
  };

  // ====================== MOTOCICLETAS ======================
  const motoDesde = (r) => ({
    id: r.id,
    marca: r.marca || "",
    modelo: r.modelo || "",
    color: r.color || "",
    anio: r.anio == null ? "" : r.anio,
    cilindraje: r.cilindraje == null ? "" : r.cilindraje,
    placa: r.placa || "",
    socioId: r.socio_id || "",
    creado: r.creado,
  });

  const entOpc = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Math.trunc(Number(v)));

  const motos = {
    listar: async () => {
      const { data, error } = await sb.from("motos").select("*").order("marca", { ascending: true });
      check(error);
      return (data || []).map(motoDesde);
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        marca: (d.marca || "").trim(),
        modelo: (d.modelo || "").trim() || null,
        color: (d.color || "").trim() || null,
        anio: entOpc(d.anio),
        cilindraje: entOpc(d.cilindraje),
        placa: (d.placa || "").trim().toUpperCase() || null,
        socio_id: d.socioId || null,
        creado: d.creado || new Date().toISOString(),
      };
      const { data, error } = await sb.from("motos").upsert(fila).select().single();
      check(error);
      return motoDesde(data);
    },
    eliminar: async (id) => {
      const { error } = await sb.from("motos").delete().eq("id", id);
      check(error);
    },
  };

  // ====================== DOCUMENTOS (tabla + Storage, bucket privado) ======================
  const BUCKET_DOCS = "documentos";

  const documentoDesde = (r) => ({
    id: r.id,
    titulo: r.titulo || "",
    descripcion: r.descripcion || "",
    categoria: r.categoria || "Otros",
    archivoPath: r.archivo_path || "",
    nombreArchivo: r.nombre_archivo || "",
    mime: r.mime || "",
    tamano: Number(r.tamano) || 0,
    subidoPor: r.subido_por || "",
    creado: r.creado,
  });

  // Quita tildes y caracteres que Storage no acepta en el nombre guardado
  const nombreSeguro = (nombre) =>
    String(nombre || "archivo")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Za-z0-9._-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "archivo";

  const documentos = {
    listar: async () => {
      const { data, error } = await sb.from("documentos").select("*").order("creado", { ascending: false });
      check(error);
      return (data || []).map(documentoDesde);
    },
    // Sube el archivo al bucket y devuelve su ruta
    subirArchivo: async (id, file, mime) => {
      const path = `${id}/${nombreSeguro(file.name)}`;
      const { error } = await sb.storage.from(BUCKET_DOCS)
        .upload(path, file, { contentType: mime, upsert: false });
      check(error);
      return path;
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        titulo: (d.titulo || "").trim(),
        descripcion: (d.descripcion || "").trim() || null,
        categoria: d.categoria || "Otros",
        archivo_path: d.archivoPath,
        nombre_archivo: d.nombreArchivo || null,
        mime: d.mime || null,
        tamano: d.tamano || null,
        subido_por: d.subidoPor || null,
        creado: d.creado || new Date().toISOString(),
      };
      const { data, error } = await sb.from("documentos").upsert(fila).select().single();
      check(error);
      return documentoDesde(data);
    },
    eliminarArchivo: async (path) => {
      if (!path) return;
      const { error } = await sb.storage.from(BUCKET_DOCS).remove([path]);
      check(error);
    },
    eliminar: async (id) => {
      const { error } = await sb.from("documentos").delete().eq("id", id);
      check(error);
    },
    // URL firmada temporal (5 min). Con "descargar" el navegador baja el archivo con su nombre original.
    url: async (path, { descargar = false, nombre = "" } = {}) => {
      const opciones = descargar ? { download: nombre || true } : undefined;
      const { data, error } = await sb.storage.from(BUCKET_DOCS).createSignedUrl(path, 300, opciones);
      check(error);
      return data.signedUrl;
    },
  };

  // ====================== FOTOS (Storage, bucket privado) ======================
  const BUCKET_FOTOS = "fotos-socios";
  const fotos = {
    // Sube la imagen con un nombre único; devuelve la ruta para guardarla en el socio.
    subir: async (socioId, blob) => {
      const path = `${socioId}/${Date.now()}.jpg`;
      const { error } = await sb.storage.from(BUCKET_FOTOS)
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      check(error);
      return path;
    },
    eliminar: async (path) => {
      if (!path) return;
      const { error } = await sb.storage.from(BUCKET_FOTOS).remove([path]);
      check(error);
    },
    // Devuelve { ruta: urlFirmada } válidas por 1 hora.
    urls: async (paths) => {
      const lista = [...new Set((paths || []).filter(Boolean))];
      if (!lista.length) return {};
      const { data, error } = await sb.storage.from(BUCKET_FOTOS).createSignedUrls(lista, 3600);
      check(error);
      const mapa = {};
      (data || []).forEach((x) => { if (x.signedUrl) mapa[x.path] = x.signedUrl; });
      return mapa;
    },
  };

  // ====================== ASAMBLEAS ======================
  const asambleas = {
    listar: async () => {
      const { data, error } = await sb.from("asambleas").select("*").order("fecha", { ascending: false });
      check(error);
      return (data || []).map(asambleaDesde);
    },
    obtener: async (id) => {
      const { data, error } = await sb.from("asambleas").select("*").eq("id", id).maybeSingle();
      check(error);
      return data ? asambleaDesde(data) : null;
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        fecha: d.fecha || null,
        hora: d.hora || null,
        lugar: (d.lugar || "").trim(),
        mes_correspondencia: d.mesCorrespondencia || "",
        orden_dia: Array.isArray(d.ordenDia) ? d.ordenDia : [],
        temas: d.temas || "",
        extraordinaria: d.extraordinaria === true,
        lugar_lat: d.lugarLat == null || d.lugarLat === "" || isNaN(Number(d.lugarLat)) ? null : Number(d.lugarLat),
        lugar_lng: d.lugarLng == null || d.lugarLng === "" || isNaN(Number(d.lugarLng)) ? null : Number(d.lugarLng),
        creado: d.creado || new Date().toISOString(),
      };
      if (fila.lugar_lat == null || fila.lugar_lng == null) { fila.lugar_lat = null; fila.lugar_lng = null; }
      // Si aún no se ejecutó docs/supabase_asambleas_coordenadas.sql, las columnas no existen:
      // sin coordenadas se guarda igual; con coordenadas se avisa qué falta.
      const sinColumnasCoord = async (error) => {
        if (!error || !/lugar_(lat|lng)/i.test(error.message || "")) return null;
        if (fila.lugar_lat != null) {
          throw new Error("Para guardar coordenadas, ejecuta primero docs/supabase_asambleas_coordenadas.sql en Supabase.");
        }
        delete fila.lugar_lat; delete fila.lugar_lng;
        return await sb.from("asambleas").upsert(fila).select().single();
      };
      let { data, error } = await sb.from("asambleas").upsert(fila).select().single();
      const reintento = await sinColumnasCoord(error);
      if (reintento) ({ data, error } = reintento);
      // Si aún no se ejecutó docs/supabase_asambleas_extraordinaria.sql, la columna no existe:
      // una asamblea Ordinaria se guarda igual; una Extraordinaria avisa qué falta.
      if (error && /extraordinaria/i.test(error.message || "")) {
        if (fila.extraordinaria) {
          throw new Error("Para guardar asambleas extraordinarias, ejecuta primero docs/supabase_asambleas_extraordinaria.sql en Supabase.");
        }
        delete fila.extraordinaria;
        ({ data, error } = await sb.from("asambleas").upsert(fila).select().single());
        const otra = await sinColumnasCoord(error);   // por si también faltan las coordenadas
        if (otra) ({ data, error } = otra);
      }
      check(error);
      return asambleaDesde(data);
    },
    eliminar: async (id) => {
      // la FK con ON DELETE CASCADE borra la asistencia asociada en la BD
      const { error } = await sb.from("asambleas").delete().eq("id", id);
      check(error);
    },
  };

  // ====================== ASISTENCIA ======================
  const asistencia = {
    porAsamblea: async (asambleaId) => {
      const { data, error } = await sb.from("asistencia").select("*").eq("asamblea_id", asambleaId);
      check(error);
      return (data || []).map(asistenciaDesde);
    },
    porSocio: async (socioId) => {
      const { data, error } = await sb.from("asistencia").select("*").eq("socio_id", socioId);
      check(error);
      return (data || []).map(asistenciaDesde);
    },
    marcar: async ({ asambleaId, socioId, presente, observacion }) => {
      const fila = {
        id: `${asambleaId}__${socioId}`,
        asamblea_id: asambleaId,
        socio_id: socioId,
        presente: !!presente,
        observacion: observacion || "",
      };
      const { error } = await sb.from("asistencia").upsert(fila, { onConflict: "id" });
      check(error);
      return asistenciaDesde(fila);
    },
    eliminar: async (id) => {
      const { error } = await sb.from("asistencia").delete().eq("id", id);
      check(error);
    },
    todos: async () => {
      const { data, error } = await sb.from("asistencia").select("*");
      check(error);
      return (data || []).map(asistenciaDesde);
    },
  };

  // ====================== RODADAS ======================
  const rodadaDesde = (r) => ({
    id: r.id,
    fecha: r.fecha || "",
    horaEncuentro: r.hora_encuentro ? String(r.hora_encuentro).slice(0, 5) : "",
    horaSalida: r.hora_salida ? String(r.hora_salida).slice(0, 5) : "",
    lugarEncuentro: r.lugar_encuentro || "",
    destino: r.destino || "",
    tipo: Puntos.normalizarTipo(r.tipo),   // código del tipo de evento (ver js/puntos.js)
    distanciaKm: r.distancia_km == null ? "" : Number(r.distancia_km),
    socioEncargadoId: r.socio_encargado_id || "",
    // coordenadas del punto de encuentro (null si no se registraron)
    encuentroLat: r.encuentro_lat == null ? null : Number(r.encuentro_lat),
    encuentroLng: r.encuentro_lng == null ? null : Number(r.encuentro_lng),
    creado: r.creado,
  });
  const rodadaAsisDesde = (r) => ({
    id: r.id,
    rodadaId: r.rodada_id,
    socioId: r.socio_id,
    presente: !!r.presente,
    acompanante: r.acompanante === true,   // fue como acompañante en otra moto: no suma puntos
    observacion: r.observacion || "",
  });
  const decOpc = (v) => (v === "" || v == null || isNaN(Number(v)) ? null : Number(v));

  const rodadas = {
    listar: async () => {
      const { data, error } = await sb.from("rodadas").select("*").order("fecha", { ascending: false });
      check(error);
      return (data || []).map(rodadaDesde);
    },
    obtener: async (id) => {
      const { data, error } = await sb.from("rodadas").select("*").eq("id", id).maybeSingle();
      check(error);
      return data ? rodadaDesde(data) : null;
    },
    guardar: async (d) => {
      const fila = {
        id: d.id || uid(),
        fecha: d.fecha || null,
        hora_encuentro: d.horaEncuentro || null,
        hora_salida: d.horaSalida || null,
        lugar_encuentro: (d.lugarEncuentro || "").trim(),
        destino: (d.destino || "").trim(),
        tipo: Puntos.normalizarTipo(d.tipo),
        distancia_km: decOpc(d.distanciaKm),
        socio_encargado_id: d.socioEncargadoId || null,
        encuentro_lat: decOpc(d.encuentroLat),
        encuentro_lng: decOpc(d.encuentroLng),
        creado: d.creado || new Date().toISOString(),
      };
      if (fila.encuentro_lat == null || fila.encuentro_lng == null) { fila.encuentro_lat = null; fila.encuentro_lng = null; }
      let { data, error } = await sb.from("rodadas").upsert(fila).select().single();
      // Si aún no se ejecutó docs/supabase_rodadas_coordenadas.sql, las columnas no existen:
      // sin coordenadas se guarda igual; con coordenadas se avisa qué falta.
      if (error && /encuentro_(lat|lng)/i.test(error.message || "")) {
        if (fila.encuentro_lat != null) {
          throw new Error("Para guardar coordenadas, ejecuta primero docs/supabase_rodadas_coordenadas.sql en Supabase.");
        }
        delete fila.encuentro_lat; delete fila.encuentro_lng;
        ({ data, error } = await sb.from("rodadas").upsert(fila).select().single());
      }
      // tipos nuevos sin haber ejecutado docs/supabase_puntos.sql: la restricción anterior los rechaza
      if (error && /rodadas_tipo_check/i.test(error.message || "")) {
        throw new Error("Para usar este tipo de evento, ejecuta primero docs/supabase_puntos.sql en Supabase.");
      }
      if (error && /rodadas/i.test(error.message || "") && /(relation|table|schema cache)/i.test(error.message || "")) {
        throw new Error("Falta crear las tablas: ejecuta docs/supabase_rodadas.sql en Supabase.");
      }
      check(error);
      return rodadaDesde(data);
    },
    eliminar: async (id) => {
      // la FK con ON DELETE CASCADE borra la asistencia asociada
      const { error } = await sb.from("rodadas").delete().eq("id", id);
      check(error);
    },
  };

  const rodadasAsistencia = {
    porRodada: async (rodadaId) => {
      const { data, error } = await sb.from("rodadas_asistencia").select("*").eq("rodada_id", rodadaId);
      check(error);
      return (data || []).map(rodadaAsisDesde);
    },
    todos: async () => {
      const { data, error } = await sb.from("rodadas_asistencia").select("*");
      check(error);
      return (data || []).map(rodadaAsisDesde);
    },
    marcar: async ({ rodadaId, socioId, presente, acompanante = false, observacion }) => {
      const fila = {
        id: `${rodadaId}__${socioId}`,
        rodada_id: rodadaId,
        socio_id: socioId,
        presente: !!presente,
        acompanante: !!presente && !!acompanante,   // solo tiene sentido si asistió
        observacion: observacion || "",
      };
      let { error } = await sb.from("rodadas_asistencia").upsert(fila, { onConflict: "id" });
      // sin docs/supabase_puntos.sql la columna no existe: se guarda sin ella, salvo que se marque
      if (error && /acompanante/i.test(error.message || "")) {
        if (fila.acompanante) throw new Error("Para marcar acompañantes, ejecuta primero docs/supabase_puntos.sql en Supabase.");
        delete fila.acompanante;
        ({ error } = await sb.from("rodadas_asistencia").upsert(fila, { onConflict: "id" }));
      }
      check(error);
      return rodadaAsisDesde(fila);
    },
  };

  // ====================== PARÁMETROS DE PUNTAJE ======================
  // Una sola fila (id = "actual"). Leer: cualquier usuario con sesión; guardar: solo admin (RLS).
  const puntos = {
    obtener: async () => {
      const { data, error } = await sb.from("puntos_config").select("*").eq("id", "actual").maybeSingle();
      check(error);
      return data ? { valores: data.valores || {}, actualizado: data.actualizado, actualizadoPor: data.actualizado_por || "" } : null;
    },
    guardar: async (valores, por) => {
      const fila = { id: "actual", valores, actualizado: new Date().toISOString(), actualizado_por: por || null };
      const { data, error } = await sb.from("puntos_config").upsert(fila).select().single();
      if (error && /puntos_config/i.test(error.message || "") && /(relation|table|schema cache|does not exist)/i.test(error.message || "")) {
        throw new Error("Falta crear la tabla de puntaje: ejecuta docs/supabase_puntos.sql en Supabase.");
      }
      check(error);
      return { valores: data.valores, actualizado: data.actualizado, actualizadoPor: data.actualizado_por || "" };
    },
  };

  // ====================== GALERÍA (portafolios y fotos, bucket privado) ======================
  const BUCKET_GALERIA = "galeria";
  const FALTA_GALERIA = "Falta crear la galería: ejecuta docs/supabase_galeria.sql en Supabase.";
  const checkGaleria = (error) => {
    if (error && /galeria/i.test(error.message || "") && /(relation|table|schema cache|does not exist|bucket not found)/i.test(error.message || "")) {
      throw new Error(FALTA_GALERIA);
    }
    check(error);
  };

  const portafolioDesde = (r) => ({
    id: r.id,
    nombre: r.nombre || "",
    descripcion: r.descripcion || "",
    fecha: r.fecha || "",
    portadaId: r.portada_id || "",
    creadoPor: r.creado_por || "",
    creado: r.creado,
  });
  const fotoGaleriaDesde = (r) => ({
    id: r.id,
    portafolioId: r.portafolio_id,
    archivoPath: r.archivo_path,
    miniaturaPath: r.miniatura_path,
    titulo: r.titulo || "",
    favorita: !!r.favorita,
    ancho: Number(r.ancho) || 0,
    alto: Number(r.alto) || 0,
    tamano: Number(r.tamano) || 0,
    subidoPor: r.subido_por || "",
    creado: r.creado,
  });

  // Lee todas las filas en bloques de 1000 (límite por consulta de la API de Supabase)
  async function leerTodo(consulta) {
    const BLOQUE = 1000;
    let todo = [];
    for (let desde = 0; ; desde += BLOQUE) {
      const { data, error } = await consulta().range(desde, desde + BLOQUE - 1);
      checkGaleria(error);
      todo = todo.concat(data || []);
      if (!data || data.length < BLOQUE) return todo;
    }
  }

  const galeria = {
    portafolios: {
      listar: async () => {
        const filas = await leerTodo(() => sb.from("galeria_portafolios").select("*").order("creado", { ascending: false }));
        return filas.map(portafolioDesde);
      },
      guardar: async (d) => {
        const fila = {
          id: d.id || uid(),
          nombre: (d.nombre || "").trim(),
          descripcion: (d.descripcion || "").trim() || null,
          fecha: d.fecha || null,
          portada_id: d.portadaId || null,
          creado_por: d.creadoPor || null,
          creado: d.creado || new Date().toISOString(),
        };
        const { data, error } = await sb.from("galeria_portafolios").upsert(fila).select().single();
        checkGaleria(error);
        return portafolioDesde(data);
      },
      // borra las fotos (filas) y luego el portafolio; los archivos se borran aparte
      eliminar: async (id) => {
        let r = await sb.from("galeria_fotos").delete().eq("portafolio_id", id);
        checkGaleria(r.error);
        r = await sb.from("galeria_portafolios").delete().eq("id", id);
        checkGaleria(r.error);
      },
    },
    fotos: {
      // todas las fotos (de un portafolio si se indica), más recientes primero
      listar: async (portafolioId) => {
        const filas = await leerTodo(() => {
          let q = sb.from("galeria_fotos").select("*");
          if (portafolioId) q = q.eq("portafolio_id", portafolioId);
          return q.order("creado", { ascending: false });
        });
        return filas.map(fotoGaleriaDesde);
      },
      guardar: async (d) => {
        const fila = {
          id: d.id || uid(),
          portafolio_id: d.portafolioId,
          archivo_path: d.archivoPath,
          miniatura_path: d.miniaturaPath,
          titulo: (d.titulo || "").trim() || null,
          favorita: !!d.favorita,
          ancho: d.ancho || null,
          alto: d.alto || null,
          tamano: d.tamano || null,
          subido_por: d.subidoPor || null,
          creado: d.creado || new Date().toISOString(),
        };
        const { data, error } = await sb.from("galeria_fotos").upsert(fila).select().single();
        checkGaleria(error);
        return fotoGaleriaDesde(data);
      },
      eliminar: async (id) => {
        const { error } = await sb.from("galeria_fotos").delete().eq("id", id);
        checkGaleria(error);
      },
    },
    // Sube una imagen JPEG al bucket y devuelve su ruta
    subirArchivo: async (path, blob) => {
      const { error } = await sb.storage.from(BUCKET_GALERIA)
        .upload(path, blob, { contentType: "image/jpeg", upsert: false });
      checkGaleria(error);
      return path;
    },
    // Borra archivos del bucket (Storage acepta hasta 1000 por llamada)
    eliminarArchivos: async (paths) => {
      const lista = (paths || []).filter(Boolean);
      for (let i = 0; i < lista.length; i += 1000) {
        const { error } = await sb.storage.from(BUCKET_GALERIA).remove(lista.slice(i, i + 1000));
        check(error);
      }
    },
    // { ruta: urlFirmada } válidas por 1 hora
    urls: async (paths) => {
      const lista = [...new Set((paths || []).filter(Boolean))];
      if (!lista.length) return {};
      const { data, error } = await sb.storage.from(BUCKET_GALERIA).createSignedUrls(lista, 3600);
      checkGaleria(error);
      const mapa = {};
      (data || []).forEach((x) => { if (x.signedUrl) mapa[x.path] = x.signedUrl; });
      return mapa;
    },
    // URL firmada para descargar la foto con un nombre de archivo
    urlDescarga: async (path, nombre) => {
      const { data, error } = await sb.storage.from(BUCKET_GALERIA).createSignedUrl(path, 300, { download: nombre || true });
      checkGaleria(error);
      return data.signedUrl;
    },
  };

  // ====================== INVITADO (sin sesión, solo lectura) ======================
  // Funciones de docs/supabase_invitado.sql: devuelven solo lo que se muestra en pantalla.
  const FALTA_INVITADO = "El acceso de invitado aún no está habilitado: ejecuta docs/supabase_invitado.sql en Supabase.";
  async function rpcInvitado(fn) {
    const { data, error } = await sb.rpc(fn);
    if (error && /(could not find the function|does not exist|schema cache)/i.test(error.message || "")) throw new Error(FALTA_INVITADO);
    check(error);
    return data;
  }
  const invitado = {
    resumen: async () => {
      const r = (await rpcInvitado("invitado_resumen")) || {};
      return {
        socios: Number(r.socios) || 0,
        activos: Number(r.activos) || 0,
        asambleasRealizadas: Number(r.asambleas_realizadas) || 0,
        promedio: Number(r.promedio) || 0,
        rodadasRealizadas: Number(r.rodadas_realizadas) || 0,
        km: Number(r.km) || 0,
        proximasRodadas: (r.proximas_rodadas || []).map(x => ({
          fecha: x.fecha, horaEncuentro: x.hora_encuentro || "", destino: x.destino || "", tipo: x.tipo || "Interna",
          lugarEncuentro: x.lugar_encuentro || "", encargado: x.encargado || "",
        })),
        cumpleaneros: (r.cumpleaneros || []).map(x => ({ nombre: x.nombre || "", dia: Number(x.dia) || 0, fotoPath: x.foto_path || "" })),
        ultimasAsambleas: (r.ultimas_asambleas || []).map(x => ({
          fecha: x.fecha, lugar: x.lugar || "", mesCorrespondencia: x.mes_correspondencia || "", asistentes: Number(x.asistentes) || 0,
        })),
      };
    },
    // teléfono y correo llegan solo de quien aprobó compartirlos
    directiva: async () => ((await rpcInvitado("invitado_directiva")) || [])
      .map(x => ({ rango: x.rango, nombre: x.nombre || "", fotoPath: x.foto_path || "",
                   telefono: x.telefono || "", email: x.email || "" })),
  };

  // ====================== RESPALDO ======================
  // true si el error indica que la tabla aún no existe (SQL de rodadas sin ejecutar)
  const faltaTabla = (err) => /(does not exist|schema cache|relation)/i.test((err && err.message) || "");

  async function exportar() {
    const [s, a, as] = await Promise.all([socios.listar(), asambleas.listar(), asistencia.todos()]);
    let r = [], ra = [];
    try {
      [r, ra] = await Promise.all([rodadas.listar(), rodadasAsistencia.todos()]);
    } catch (err) {
      if (!faltaTabla(err)) throw err;   // sin tablas de rodadas: el respaldo sale sin ellas
    }
    let pc = null;
    try {
      const fila = await puntos.obtener();
      pc = fila ? fila.valores : null;
    } catch (err) {
      if (!faltaTabla(err)) throw err;   // sin tabla de puntaje: el respaldo sale sin parámetros
    }
    return {
      version: 4, exportado: new Date().toISOString(),
      socios: s, asambleas: a, asistencia: as, rodadas: r, rodadasAsistencia: ra, puntosConfig: pc,
    };
  }

  async function importar(data) {
    if (!data || !Array.isArray(data.socios)) throw new Error("Archivo de respaldo inválido.");
    // inserta/actualiza respetando el mapeo de columnas
    for (const s of data.socios || []) await socios.guardar(s);
    for (const a of data.asambleas || []) await asambleas.guardar(a);
    for (const x of data.asistencia || []) {
      await asistencia.marcar({
        asambleaId: x.asambleaId, socioId: x.socioId,
        presente: x.presente, observacion: x.observacion,
      });
    }
    // rodadas (respaldos versión 3 en adelante)
    for (const r of data.rodadas || []) await rodadas.guardar(r);
    for (const x of data.rodadasAsistencia || []) {
      await rodadasAsistencia.marcar({
        rodadaId: x.rodadaId, socioId: x.socioId,
        presente: x.presente, acompanante: x.acompanante, observacion: x.observacion,
      });
    }
    // parámetros de puntaje (respaldos versión 4 en adelante)
    if (data.puntosConfig && typeof data.puntosConfig === "object") {
      await puntos.guardar(data.puntosConfig, "respaldo importado");
    }
  }

  async function borrarTodo() {
    // borra asistencia primero por la relación de claves foráneas
    // (si las tablas de rodadas no existen, Supabase devuelve error y se ignora)
    await sb.from("rodadas_asistencia").delete().neq("id", "");
    await sb.from("rodadas").delete().neq("id", "");
    await sb.from("asistencia").delete().neq("id", "");
    await sb.from("asambleas").delete().neq("id", "");
    await sb.from("socios").delete().neq("id", "");
  }

  return { socios, copilotos, motos, fotos, documentos, galeria, invitado, asambleas, asistencia, rodadas, rodadasAsistencia, puntos, exportar, importar, borrarTodo, _uid: uid, _sb: sb };
})();

window.DB = DB;
