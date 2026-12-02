const { useState, useEffect } = React;

// Cuenta del administrador en Firebase Authentication
const CORREO_ADMIN = "coordinacion.fimeed05@gmail.com";

// [NUEVO] === UTILIDADES DEL MODO "SELECCIONAR DÍAS" (días sueltos, no consecutivos) ===
// Un evento por días sueltos guarda: diasSeleccionados: ["2026-12-03", "2026-12-10", ...]
// (además de fecha = primer día y fechaFin = último día). Si el campo no existe, el evento funciona como siempre.
const obtenerListaDias = (diasSeleccionados) =>
  Array.isArray(diasSeleccionados)
    ? [...new Set(diasSeleccionados.filter(Boolean))].sort()
    : [];

// Posición (1, 2, 3...) de una fecha dentro de los días elegidos. Devuelve 0 si ese día NO hay sesión.
const numeroDiaSeleccionado = (diasSeleccionados, fechaISO) =>
  obtenerListaDias(diasSeleccionados).indexOf(fechaISO) + 1;

// Lista de fechas reales (YYYY-MM-DD) que cubre un evento, sea consecutivo o de días sueltos.
const obtenerFechasDeEvento = (ev) => {
  const sueltos = obtenerListaDias(ev?.diasSeleccionados);
  if (sueltos.length > 0) return sueltos;
  if (!ev || !ev.fecha) return [];
  if (!ev.esMultiDia || !ev.fechaFin || ev.fechaFin <= ev.fecha) return [ev.fecha];
  const fechas = [];
  const cursor = new Date(`${ev.fecha}T00:00:00`);
  const fin = new Date(`${ev.fechaFin}T00:00:00`);
  while (cursor <= fin && fechas.length < 400) {
    fechas.push(cursor.toLocaleDateString("en-CA"));
    cursor.setDate(cursor.getDate() + 1);
  }
  return fechas;
};

// Al cambiar las fechas de un evento, mueve las asistencias a su nuevo número de día POR FECHA REAL.
// Los días que ya no existen se descartan.
const reacomodarDiasAsistidos = (diasAntes, fechasViejas, fechasNuevas) => [
  ...new Set(
    (diasAntes || [])
      .map(Number)
      .map((n) => fechasViejas[n - 1])
      .filter(Boolean)
      .map((f) => fechasNuevas.indexOf(f) + 1)
      .filter((n) => n > 0),
  ),
].sort((a, b) => a - b);

// Texto para las tarjetas: " y 10/12, 15/12" (vacío si el evento no es por días sueltos o solo tiene 1 día)
const textoDiasExtra = (ev) => {
  const lista = obtenerListaDias(ev?.diasSeleccionados);
  if (lista.length < 2) return "";
  const anioBase = lista[0].split("-")[0];
  const resto = lista.slice(1).map((f) => {
    const [a, m, d] = f.split("-");
    return `${d}/${m}${a !== anioBase ? `/${a}` : ""}`;
  });
  return ` y ${resto.join(", ")}`;
};

// Mensaje cuando alguien escanea el QR un día en el que no hay sesión
const mensajeSinSesionHoy = (diasSeleccionados, hoyISO) => {
  const proximo = obtenerListaDias(diasSeleccionados).find((f) => f > hoyISO);
  if (!proximo) return "📅 Hoy no hay sesión programada de este evento.";
  const [a, m, d] = proximo.split("-");
  return `📅 Hoy no hay sesión de este evento. La próxima es el ${d}/${m}/${a}.`;
};

// === COMPONENTE DINÁMICO DE ASISTENCIA PARA DOCENTES ===
const BannerAsistenciaDinamico = ({ evento, numEmpleado }) => {
  const [asistioHoy, setAsistioHoy] = useState(false);
  const [horaRegistro, setHoraRegistro] = useState("");
  const [cargandoBanner, setCargandoBanner] = useState(true);

  const hoyISO = new Date().toLocaleDateString("en-CA");
  const eventoAunNoInicia = Boolean(evento?.fecha && hoyISO < evento.fecha);

  useEffect(() => {
    if (!evento || !numEmpleado) return;

    if (eventoAunNoInicia) {
      setAsistioHoy(false);
      setHoraRegistro("");
      setCargandoBanner(false);
      return;
    }

    setCargandoBanner(true);
    setAsistioHoy(false);
    setHoraRegistro("");

    const calcularDiasEvento = (fechaInicio, fechaFin, esMultiDia) => {
      if (!esMultiDia || !fechaFin || !fechaInicio) return 1;
      const inicio = new Date(`${fechaInicio}T00:00:00`);
      const fin = new Date(`${fechaFin}T00:00:00`);
      const diferenciaMs = fin - inicio;
      const dias = Math.round(diferenciaMs / (1000 * 60 * 60 * 24)) + 1;

      // BLINDAJE ANTI-NaN: Si el cálculo da error, devolvemos 1 día por defecto
      return dias > 0 && !isNaN(dias) ? dias : 1;
    };

    const docIdUnico = `${evento.id}_${String(numEmpleado).trim()}`;

    const unsubscribe = db
      .collection("asistencias")
      .doc(docIdUnico)
      .onSnapshot(
        (docSnap) => {
          if (docSnap.exists) {
            const data = docSnap.data();
            const fechaHoyLocal = new Date().toLocaleDateString("en-CA");
            // [NUEVO] Por días sueltos: el número de día es la posición de hoy en la lista (0 = hoy no hay sesión)
            const diaDeHoyNumero =
              obtenerListaDias(evento.diasSeleccionados).length > 0
                ? numeroDiaSeleccionado(evento.diasSeleccionados, fechaHoyLocal)
                : Number(
              calcularDiasEvento(evento.fecha, fechaHoyLocal, evento.esMultiDia),
            );

            const diasAsistidos = data.diasAsistidos
              ? data.diasAsistidos.map(Number)
              : [];

            if (diasAsistidos.includes(diaDeHoyNumero)) {
              setAsistioHoy(true);
              const timestampFirma = data.ultimaFirma || data.fechaFirma;
              if (timestampFirma && timestampFirma.toDate) {
                setHoraRegistro(
                  new Date(timestampFirma.toDate()).toLocaleTimeString("es-MX", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                );
              } else {
                setHoraRegistro("");
              }
            } else {
              setAsistioHoy(false);
              setHoraRegistro("");
            }
          } else {
            setAsistioHoy(false);
            setHoraRegistro("");
          }

          setCargandoBanner(false);
        },
        (err) => {
          console.error("Error al verificar asistencia del día:", err);
          setCargandoBanner(false);
        },
      );

    return () => unsubscribe();
  }, [evento, numEmpleado, eventoAunNoInicia]);

  const fechaVisual = new Date().toLocaleDateString("es-MX", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });

  // [NUEVO] ESTADO AZUL (Evento por días sueltos y hoy NO hay sesión)
  const listaDiasSel = obtenerListaDias(evento?.diasSeleccionados);
  if (!eventoAunNoInicia && listaDiasSel.length > 0 && !listaDiasSel.includes(hoyISO)) {
    const proximo = listaDiasSel.find((f) => f > hoyISO);
    const [pAnio, pMes, pDia] = proximo ? proximo.split("-") : [];
    return (
      <div className="w-full bg-sky-50 p-4 rounded-xl border border-sky-200 text-center flex flex-col justify-center shadow-inner transition-all duration-300">
        <span className="font-semibold text-sky-800 text-sm mb-1">
          Hoy no hay sesión de este evento.
        </span>
        <span className="font-black tracking-wide text-sky-700 drop-shadow-sm text-[0.90rem] sm:text-base">
          {proximo ? `PRÓXIMA SESIÓN: ${pDia}/${pMes}/${pAnio}` : "NO HAY MÁS SESIONES PROGRAMADAS"}
        </span>
      </div>
    );
  }

  // 1. ESTADO AZUL (El evento aún no inicia — se evalúa antes que todo)
  if (eventoAunNoInicia) {
    const [anio, mes, dia] = evento.fecha.split("-");
    return (
      <div className="w-full bg-sky-50 p-4 rounded-xl border border-sky-200 text-center flex flex-col justify-center shadow-inner transition-all duration-300">
        <span className="font-semibold text-sky-800 text-sm mb-1">
          Este evento aún no inicia.
        </span>
        <span className="font-black tracking-wide text-sky-700 drop-shadow-sm text-[0.90rem] sm:text-base">
          INICIA EL {dia}/{mes}/{anio}
        </span>
      </div>
    );
  }

  // 2. ESTADO DE CARGA (Evita el parpadeo)
  if (cargandoBanner) {
    return (
      <div className="w-full bg-gray-50 p-4 rounded-xl border border-gray-200 text-center flex flex-col justify-center shadow-inner transition-all duration-300 animate-pulse">
        <span className="font-semibold text-gray-400 text-sm mb-1">
          Verificando registro del día...
        </span>
        <span className="font-black tracking-wide text-gray-300 drop-shadow-sm text-[0.90rem] sm:text-base">
          CARGANDO
        </span>
      </div>
    );
  }

  // 3. ESTADO VERDE (Ya asistió)
  if (asistioHoy) {
    return (
      <div className="w-full bg-green-50 p-4 rounded-xl border border-green-200 text-center flex flex-col justify-center shadow-inner transition-all duration-300">
        <span className="font-semibold text-green-800 text-sm mb-1">
          Ya estás registrado en el día <strong>{fechaVisual}</strong>
          {horaRegistro ? ` a las ${horaRegistro}` : ""}.
        </span>
        <span className="font-black tracking-wide text-green-700 drop-shadow-sm text-[0.90rem] sm:text-base">
          ¡TE ESPERAMOS EN EL EVENTO!
        </span>
      </div>
    );
  }

  // 4. ESTADO NARANJA (Falta asistir)
  return (
    <div className="w-full bg-gradient-to-r from-amber-50 to-orange-50 p-4 rounded-xl border border-amber-200 text-center flex flex-col justify-center shadow-inner transition-all duration-300">
      <span className="font-semibold text-gray-700 text-sm mb-1">
        No has confirmado asistencia para el día <strong>{fechaVisual}</strong>.
      </span>
      <span className="font-black tracking-wide text-orange-600 drop-shadow-sm text-[0.90rem] sm:text-base">
        FAVOR DE CONFIRMAR ASISTENCIA MEDIANTE EL QR ENVIADO
      </span>
    </div>
  );
};

// [NUEVO] === CALENDARIO PARA ELEGIR VARIOS DÍAS SUELTOS (botón "Seleccionar Días") ===
const CalendarioMultiDia = ({ diasSeleccionados, onChange, permitirPasado }) => {
  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const MESES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const DIAS_SEMANA = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
  const hoyISO = new Date().toLocaleDateString("en-CA");
  const seleccionados = obtenerListaDias(diasSeleccionados);

  // El calendario abre en el mes del primer día elegido (o en el mes actual)
  const [vista, setVista] = useState(() => {
    const [a, m] = (seleccionados[0] || hoyISO).split("-");
    return { anio: Number(a), mes: Number(m) - 1 };
  });

  const huecosInicio = new Date(vista.anio, vista.mes, 1).getDay();
  const diasEnMes = new Date(vista.anio, vista.mes + 1, 0).getDate();
  const aISO = (dia) =>
    `${vista.anio}-${String(vista.mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;

  const alternarDia = (iso) => {
    const nueva = seleccionados.includes(iso)
      ? seleccionados.filter((f) => f !== iso)
      : [...seleccionados, iso];
    onChange(obtenerListaDias(nueva));
  };

  const moverMes = (delta) => {
    const f = new Date(vista.anio, vista.mes + delta, 1);
    setVista({ anio: f.getFullYear(), mes: f.getMonth() });
  };

  const etiquetaChip = (iso) => {
    const [a, m, d] = iso.split("-");
    return `${DIAS_SEMANA[new Date(a, m - 1, d).getDay()]} ${d} ${MESES_CORTOS[m - 1]} ${a}`;
  };

  return (
    <div className="mt-4 max-w-sm mx-auto bg-white border border-sky-200 rounded-xl p-3 shadow-sm">
      <div className="flex items-center justify-between mb-2">
        <button
          type="button"
          onClick={() => moverMes(-1)}
          aria-label="Mes anterior"
          className="w-8 h-8 rounded-lg text-sky-700 text-lg font-bold hover:bg-sky-50 transition-colors"
        >
          ‹
        </button>
        <span className="text-sm font-bold text-gray-700">
          {MESES[vista.mes]} {vista.anio}
        </span>
        <button
          type="button"
          onClick={() => moverMes(1)}
          aria-label="Mes siguiente"
          className="w-8 h-8 rounded-lg text-sky-700 text-lg font-bold hover:bg-sky-50 transition-colors"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center mb-1">
        {DIAS_SEMANA.map((d) => (
          <span key={d} className="text-[0.65rem] font-semibold text-gray-400">
            {d}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1">
        {[...Array(huecosInicio)].map((_, i) => (
          <span key={`hueco-${i}`} />
        ))}
        {[...Array(diasEnMes)].map((_, i) => {
          const dia = i + 1;
          const iso = aISO(dia);
          const marcado = seleccionados.includes(iso);
          const bloqueado = !permitirPasado && iso < hoyISO;
          return (
            <button
              key={iso}
              type="button"
              disabled={bloqueado}
              aria-pressed={marcado}
              onClick={() => alternarDia(iso)}
              className={`h-9 rounded-lg text-sm transition-colors ${
                marcado
                  ? "bg-sky-600 text-white font-bold shadow-sm"
                  : bloqueado
                    ? "text-gray-300 cursor-not-allowed"
                    : "text-gray-700 hover:bg-sky-100"
              } ${iso === hoyISO && !marcado ? "ring-1 ring-sky-300" : ""}`}
            >
              {dia}
            </button>
          );
        })}
      </div>

      <div className="mt-3 pt-3 border-t border-gray-100">
        {seleccionados.length === 0 ? (
          <p className="text-xs text-gray-400 text-center">
            Toca los días del calendario para agregarlos.
          </p>
        ) : (
          <>
            <p className="text-xs font-semibold text-gray-500 mb-2">
              {seleccionados.length}{" "}
              {seleccionados.length === 1 ? "día seleccionado" : "días seleccionados"}
            </p>
            <div className="flex flex-wrap gap-2">
              {seleccionados.map((iso) => (
                <span
                  key={iso}
                  className="inline-flex items-center gap-1 bg-sky-50 border border-sky-200 text-sky-800 text-xs font-bold pl-3 pr-1 py-1 rounded-full"
                >
                  {etiquetaChip(iso)}
                  <button
                    type="button"
                    onClick={() => alternarDia(iso)}
                    aria-label={`Quitar ${etiquetaChip(iso)}`}
                    className="w-5 h-5 rounded-full text-sky-600 leading-none hover:bg-red-100 hover:text-red-600 transition-colors"
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

function App() {
  // === 1. DETECCIÓN DEL LINK DEL QR ===
  const urlParams = new URLSearchParams(window.location.search);
  const urlEventoId = urlParams.get("asistencia");
  const [qrEventoId, setQrEventoId] = useState(urlEventoId);

  const [pantallaActual, setPantallaActual] = useState(() => {
    return sessionStorage.getItem("pantallaFime") || "validacion";
  });

  const [mostrarPopupErrorFecha, setMostrarPopupErrorFecha] = useState(false);

  const [numEmpleado, setNumEmpleado] = useState(
    () => sessionStorage.getItem("numEmpleadoFime") || "",
  );
  const [mostrarPassword, setMostrarPassword] = useState(false);
  const [error, setError] = useState("");

  const [cargando, setCargando] = useState(false);
  const [nombreMaestro, setNombreMaestro] = useState(
    () => sessionStorage.getItem("nombreMaestroFime") || "",
  );
  const [menuAbierto, setMenuAbierto] = useState(false);
  const [colorTema, setColorTema] = useState(
    () => sessionStorage.getItem("colorTemaFime") || "bg-fime-main",
  );
  const [mostrarMenuColor, setMostrarMenuColor] = useState(false);
  const coloresAdmin = ["bg-sky-400", "bg-[#c8b28a]", "bg-violet-400"];
  const coloresDocente = [
    "bg-pink-500",
    "bg-orange-400",
    "bg-yellow-500",
    "bg-blue-800",
    "bg-fime-main",
  ];
  // NUEVO: Paleta de 10 colores vibrantes y llamativos exclusivos para Tablas
  const coloresTablas = [
    "bg-red-500",
    "bg-rose-500",
    "bg-fuchsia-500",
    "bg-purple-500",
    "bg-indigo-500",
    "bg-blue-500",
    "bg-cyan-500",
    "bg-emerald-500",
    "bg-lime-500",
    "bg-amber-500"
  ];
  //AQUI SE HIZO EL PRIMER ERROR

  const [esAdmin, setEsAdmin] = useState(() => {
    return sessionStorage.getItem("esAdminFime") === "true";
  });
  const coloresDisponibles = esAdmin ? coloresAdmin : coloresDocente;

  const [listaDirectorio, setListaDirectorio] = useState([]);
  const [filaNuevaIndex, setFilaNuevaIndex] = useState(null);
  const [colorAdminGlobal, setColorAdminGlobal] = useState("bg-fime-main");
  const [listaEventos, setListaEventos] = useState([]);

  const [modoEdicion, setModoEdicion] = useState(false);
  const [cambiosDirectorio, setCambiosDirectorio] = useState([]);
  const [eventoSeleccionado, setEventoSeleccionado] = useState(null);

  const [mostrarPopup, setMostrarPopup] = useState(false);

  // ESTADOS DE ASISTENCIAS
  const [preRegistradosEvento, setPreRegistradosEvento] = useState([]);
  const [asistentesFinalesEvento, setAsistentesFinalesEvento] = useState({});
  const [yaRegistrado, setYaRegistrado] = useState(false);
  const [misInvitaciones, setMisInvitaciones] = useState([]); // Para visualizacion de tarjetas de evento de usuarios permitidos

  // ESTADOS DEL QR Y CONFIRMACIÓN FINAL
  const [mostrarModalQR, setMostrarModalQR] = useState(false);
  const [linkQRDinamico, setLinkQRDinamico] = useState("");
  const [confirmacionExitosa, setConfirmacionExitosa] = useState(false);
  const [modalYaRegistrado, setModalYaRegistrado] = useState({
    visible: false,
    dia: "",
    fecha: "",
    hora: "",
  });

  const [formEvento, setFormEvento] = useState({
    titulo: "",
    descripcion: "",
    fecha: "",
    fechaFin: "", // NUEVO
    hora: "",
    horaFin: "", // NUEVO
    portada:
      "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=600&q=80",
    tipo: "publico",
    esMultiDia: false, // NUEVO: Controla el switch de varios días
  });
  const [editandoEventoId, setEditandoEventoId] = useState(null);

  // NUEVO: ESTADOS PARA BUSCADORES Y DESCARGAS
  const [listaEventosInternos, setListaEventosInternos] = useState([]);
  const [busquedaMaestros, setBusquedaMaestros] = useState("");
  const [busquedaAsistencias, setBusquedaAsistencias] = useState("");
  const [menuDescargaAbierto, setMenuDescargaAbierto] = useState(false);

  // === NUEVOS ESTADOS PARA SELECCIÓN ===
  const [modoSeleccionDescarga, setModoSeleccionDescarga] = useState(false);
  const [maestrosSeleccionados, setMaestrosSeleccionados] = useState([]);
  const [menuDescargaGeneralAbierto, setMenuDescargaGeneralAbierto] =
    useState(false);

  // === NUEVOS ESTADOS PARA AGREGAR MAESTRO MANUAL ===
  const [mostrarModalAgregarMaestro, setMostrarModalAgregarMaestro] =
    useState(false);
  const [formNuevoMaestro, setFormNuevoMaestro] = useState({
    id: "",
    nombreCompleto: "",
  });
  const [errorModalMaestro, setErrorModalMaestro] = useState("");
  const [resaltarFechas, setResaltarFechas] = useState(false); // Para el efecto visual al clonar

  // === NUEVOS ESTADOS PARA GESTIÓN DE TABLAS ===
  const [mostrarModalCrearTabla, setMostrarModalCrearTabla] = useState(false);
  const [mostrarModalImportarTabla, setMostrarModalImportarTabla] = useState(false);
  const [menuAccionesMovil, setMenuAccionesMovil] = useState(false);
  const [listaDeTablasPersonalizadas, setListaDeTablasPersonalizadas] = useState([]);
  
  // Estado para el formulario del modal bonito
  const [formNuevaTabla, setFormNuevaTabla] = useState({
    nombre: "",
    color: "bg-cyan-500", // Color vibrante por defecto
    columnasManuales: "",
    archivo: null, // Volvemos a un solo archivo
    fechaSubida: "" // Guardamos la fecha/hora de carga
  });

  // ESTADOS PARA ÉXITO Y EDICIÓN DE TABLA PERSONALIZADA
  const [modalExitoTabla, setModalExitoTabla] = useState({ visible: false, tablaId: null, nombre: "", maestros: [] });
  const [tablaPersonalizadaEnEdicion, setTablaPersonalizadaEnEdicion] = useState(null);
  const [filasTablaPersonalizada, setFilasTablaPersonalizada] = useState([]);

  

  // === CÁLCULO DE DÍAS PARA EVENTOS MULTI-DÍA ===
  const calcularDiasEvento = (fechaInicio, fechaFin, esMultiDia, diasSeleccionados) => {
    // [NUEVO] Por días sueltos: el total de días es la cantidad de fechas elegidas
    if (obtenerListaDias(diasSeleccionados).length > 0) return obtenerListaDias(diasSeleccionados).length;
    if (!esMultiDia || !fechaFin || !fechaInicio) return 1;
    const inicio = new Date(`${fechaInicio}T00:00:00`);
    const fin = new Date(`${fechaFin}T00:00:00`);
    const diferenciaMs = fin - inicio;
    const dias = Math.round(diferenciaMs / (1000 * 60 * 60 * 24)) + 1;

    // BLINDAJE ANTI-NaN: Si el cálculo da error, devolvemos 1 día por defecto
    return dias > 0 && !isNaN(dias) ? dias : 1;
  };

  // === NUEVO: CEREBRO DEL TIEMPO (CADUCIDAD Y AUTODESTRUCCIÓN) ===
  const esEventoCaducado = (evento) => {
    if (!evento || !evento.fecha) return false;
    const fechaRef =
      evento.esMultiDia && evento.fechaFin ? evento.fechaFin : evento.fecha;
    // CORRECCIÓN: Ya NO toma evento.hora. Si no hay hora fin, se va hasta las 23:59.
    const horaRef = evento.horaFin || "23:59";
    const limite = new Date(`${fechaRef}T${horaRef}:00`);
    return new Date() > limite;
  };

  const diasParaEliminacion = (evento) => {
    if (!evento || !evento.fecha) return 7;
    const fechaRef =
      evento.esMultiDia && evento.fechaFin ? evento.fechaFin : evento.fecha;
    // CORRECCIÓN: Ya NO toma evento.hora. Si no hay hora fin, se va hasta las 23:59.
    const horaRef = evento.horaFin || "23:59";
    const limite = new Date(`${fechaRef}T${horaRef}:00`);
    const diferenciaMs = new Date() - limite;
    const diasPasados = Math.floor(diferenciaMs / (1000 * 60 * 60 * 24));
    return Math.max(7 - diasPasados, 0);
  };

  // === NUEVO: TRADUCTOR DE FECHAS (EJ. 2026-Ago-22) ===
  const obtenerFechaFormateada = (fechaInicio, diaIndex, diasSeleccionados) => {
    if (!fechaInicio) return `DÍA ${diaIndex + 1}`;
    // [NUEVO] Por días sueltos: la columna N es la N-ésima fecha elegida (sin sumar días corridos)
    const fechaSuelta = obtenerListaDias(diasSeleccionados)[diaIndex];
    const [year, month, day] = (fechaSuelta || fechaInicio).split("-");
    const fecha = new Date(year, month - 1, day);
    fecha.setDate(fecha.getDate() + (fechaSuelta ? 0 : diaIndex));
    const meses = [
      "Ene",
      "Feb",
      "Mar",
      "Abr",
      "May",
      "Jun",
      "Jul",
      "Ago",
      "Sep",
      "Oct",
      "Nov",
      "Dic",
    ];
    return `${fecha.getFullYear()}-${meses[fecha.getMonth()]}-${String(fecha.getDate()).padStart(2, "0")}`;
  };

  // === NUEVO: DETECTOR DE EVENTOS FUTUROS ===
  const esEventoFuturo = (fechaEvento) => {
    if (!fechaEvento) return false;
    const fechaHoyLocal = new Date().toLocaleDateString("en-CA"); // Calcula el hoy exacto (YYYY-MM-DD)
    return fechaEvento > fechaHoyLocal;
  };

  // === NUEVO: MODO DIOS (ALTERAR ASISTENCIAS CON 1 CLIC) BLINDADO ===
  const toggleAsistenciaManual = async (maestro, diaColumna) => {
    if (!eventoSeleccionado) return;

    const idLimpio = String(maestro.id).trim();
    const docIdUnico = `${eventoSeleccionado.id}_${idLimpio}`;
    const docRef = db.collection("asistencias").doc(docIdUnico);

    try {
      const docSnap = await docRef.get();

      if (docSnap.exists) {
        // 1. Extraemos el arreglo de la BD y forzamos que TODO sea número
        const dataActual = docSnap.data();
        let diasActuales = dataActual.diasAsistidos
          ? dataActual.diasAsistidos.map(Number)
          : [];
        const diaBuscado = Number(diaColumna);

        // 2. Lógica matemática a prueba de fallos
        if (diasActuales.includes(diaBuscado)) {
          diasActuales = diasActuales.filter((d) => d !== diaBuscado); // Quitamos la palomita
        } else {
          diasActuales.push(diaBuscado); // Ponemos la palomita
        }

        // 3. Sobrescribimos el arreglo completo en la nube
        await docRef.update({
          diasAsistidos: diasActuales,
          ultimaModificacionAdmin:
            firebase.firestore.FieldValue.serverTimestamp(),
        });
      } else {
        // Si no existe el documento, lo creamos
        await docRef.set({
          eventoId: eventoSeleccionado.id,
          numEmpleado: idLimpio,
          nombreMaestro: maestro.nombreCompleto || "Desconocido",
          diasAsistidos: [Number(diaColumna)],
          fechaFirma: firebase.firestore.FieldValue.serverTimestamp(),
        });
      }
    } catch (error) {
      console.error("Error al modificar asistencia:", error);
      alert("❌ Error de conexión al intentar cambiar la asistencia.");
    }
  };

  // 1. FUNCIÓN PARA AGREGAR MAESTRO MANUAL BLINDADA
  const agregarMaestroManualEvento = async (e) => {
    e.preventDefault();
    if (!eventoSeleccionado || !formNuevoMaestro.id) return;
    
    setCargando(true);
    setErrorModalMaestro(""); // Limpiamos errores previos

    try {
      const idLimpio = String(formNuevoMaestro.id).trim();
      if (!idLimpio || idLimpio.includes("/") || idLimpio === "." || idLimpio === "..") {
        setErrorModalMaestro("⚠️ Ingresa un número de empleado válido (sin '/').");
        setCargando(false);
        return;
      }
      
      // NUEVA VALIDACIÓN: Revisar si ya está registrado en este evento
      if (preRegistradosEvento && preRegistradosEvento.includes(idLimpio)) {
        setErrorModalMaestro("⚠️ Este maestro ya se encuentra en la tabla de este evento.");
        setCargando(false);
        return;
      }

      // Si el directorio aún no termina de cargarse en memoria, lo consultamos de emergencia
      let directorioActual = listaDirectorio;
      if (directorioActual.length === 0) {
        const dirSnap = await db.collection("directorio_fime").get();
        directorioActual = dirSnap.docs.map((doc) => ({
          id: doc.id,
          nombreCompleto: doc.data().nombreCompleto || "",
          trayectoria: doc.data().trayectoria || "",
          registrado: doc.data().registrado || false,
        }));
        setListaDirectorio(directorioActual);
      }

      // VALIDACIÓN ESTRICTA: Buscamos en el directorio
      const maestroEnDirectorio = directorioActual.find(
        (m) => String(m.id).trim() === idLimpio
      );

      if (!maestroEnDirectorio) {
        setErrorModalMaestro("Este número de empleado no existe en la Base de Datos General. Regístralo en 'Lista Maestros Registro' primero.");
        setCargando(false);
        return; // Detenemos la función aquí mismo
      }

      // Si sí existe, usamos su nombre oficial del directorio
      const nombreOficial = maestroEnDirectorio.nombreCompleto;
      const docIdUnico = `${eventoSeleccionado.id}_${idLimpio}`;
      const preAsisRef = db.collection("pre_asistencias").doc(docIdUnico);
      
      await preAsisRef.set({
        eventoId: eventoSeleccionado.id,
        numEmpleado: idLimpio,
        nombreMaestro: nombreOficial,
        fechaRegistro: firebase.firestore.FieldValue.serverTimestamp(),
      });

      setPreRegistradosEvento((prev) => [
        ...new Set([...(prev || []), idLimpio]),
      ]);

      // SOLUCIÓN AL FANTASMA: Si por alguna razón no estaba visualmente en la tabla del evento, lo inyectamos
      setListaDirectorio((prev) => {
        const yaExiste = prev.find(m => String(m.id).trim() === idLimpio);
        if (yaExiste) return prev;
        return [...prev, { id: idLimpio, nombreCompleto: nombreOficial, trayectoria: "", registrado: true }];
      });

      setMostrarModalAgregarMaestro(false);
      setFormNuevoMaestro({ id: "", nombreCompleto: "" });
      // Se quitó el alert() molesto, la UI lo reflejará solo.
    } catch (error) {
      console.error(error);
      setErrorModalMaestro("❌ Error de conexión al agregar maestro.");
    }
    setCargando(false);
  };

  const prepararReutilizacionEvento = async (eventoViejo) => {
    setCargando(true);
    try {
      // CORRECCIÓN: Eliminado el 'db.collection(...).doc(...).delete()'
      // Solo preparamos los datos clonados en el formulario, añadiendo "(Copia)" al nombre
      setFormEvento({
        titulo: eventoViejo.titulo ? `${eventoViejo.titulo} (Copia)` : "",
        descripcion: eventoViejo.descripcion || "",
        fecha: "",
        fechaFin: "",
        hora: eventoViejo.hora || "",
        horaFin: eventoViejo.horaFin || "",
        portada: eventoViejo.portada || "",
        esMultiDia: eventoViejo.esMultiDia || false,
        diasSeleccionados: obtenerListaDias(eventoViejo.diasSeleccionados).length > 0 ? [] : undefined, // [NUEVO] conserva el modo "Seleccionar Días" con el calendario vacío
        tipo: eventoViejo.tipo || "publico",
      });

      setEditandoEventoId(null); // NULL asegura que Firebase asigne un ID completamente nuevo

      setResaltarFechas(true);
      setTimeout(() => setResaltarFechas(false), 5000);
      setPantallaActual("registrar_evento");
    } catch (error) {
      console.error("Error al clonar el evento:", error);
      alert("⚠️ Hubo un error de conexión al intentar clonar el evento.");
    } finally {
      setCargando(false);
    }
  };

  // === EFECTOS DE GUARDADO Y CARGA INICIAL ===
  useEffect(() => {
    sessionStorage.setItem("pantallaFime", pantallaActual);
    sessionStorage.setItem("esAdminFime", esAdmin);
    sessionStorage.setItem("numEmpleadoFime", numEmpleado);
    sessionStorage.setItem("nombreMaestroFime", nombreMaestro);
    sessionStorage.setItem("colorTemaFime", colorTema);
  }, [pantallaActual, esAdmin, numEmpleado, nombreMaestro, colorTema]);

    // === EVENTOS EN TIEMPO REAL (solo con sesión iniciada) ===
  const necesitaEventos =
    !!numEmpleado &&
    pantallaActual !== "validacion" &&
    pantallaActual !== "confirmar_asistencia";

  useEffect(() => {
    if (!necesitaEventos) return;

    const mapear = (snapshot) =>
      snapshot.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    const unsubPublicos = db.collection("eventos_fime").onSnapshot(
      (snap) => setListaEventos(mapear(snap)),
      (err) => console.error("Error al escuchar eventos públicos:", err),
    );
    const unsubInternos = db.collection("eventos_internos_fime").onSnapshot(
      (snap) => setListaEventosInternos(mapear(snap)),
      (err) => console.error("Error al escuchar eventos internos:", err),
    );

    // NUEVO: Escuchador en vivo de las Tablas Personalizadas (Solo se activa si es Admin)
    const unsubTablas = esAdmin
      ? db.collection("tablas_maestros")
          .orderBy("creadaEl", "desc")
          .onSnapshot(
            (snap) => setListaDeTablasPersonalizadas(mapear(snap)),
            (err) => console.error("Error al escuchar tablas:", err)
          )
      : () => {};

    return () => {
      unsubPublicos();
      unsubInternos();
      unsubTablas();
    };
  }, [necesitaEventos, esAdmin]);

  // Directorio: solo se descarga cuando una pantalla lo necesita
  useEffect(() => {
    if (
      esAdmin &&
      listaDirectorio.length === 0 &&
      (pantallaActual === "admin_maestros" ||
                pantallaActual === "admin_asistencia_evento")
    ) {
      obtenerMaestros();
    }
  }, [esAdmin, pantallaActual]);


    // === NUEVO: SINCRONIZACIÓN EN TIEMPO REAL DEL EVENTO SELECCIONADO ===
  // Esto hace que el banner cambie de azul a naranja inmediatamente si el admin cambia la fecha
  useEffect(() => {
    if (eventoSeleccionado && pantallaActual === "detalle_evento") {
      const eventoActualizado = [...listaEventos, ...listaEventosInternos].find(
        (e) => e.id === eventoSeleccionado.id
      );

      if (!eventoActualizado) {
        // Si el admin borró el evento por completo
        setPantallaActual(esAdmin ? "admin_eventos" : "eventos");
      } else if (
        eventoSeleccionado.titulo !== eventoActualizado.titulo ||
        eventoSeleccionado.descripcion !== eventoActualizado.descripcion ||
        eventoSeleccionado.fecha !== eventoActualizado.fecha ||
        eventoSeleccionado.fechaFin !== eventoActualizado.fechaFin ||
        eventoSeleccionado.hora !== eventoActualizado.hora ||
        eventoSeleccionado.horaFin !== eventoActualizado.horaFin ||
        eventoSeleccionado.esMultiDia !== eventoActualizado.esMultiDia ||
        JSON.stringify(eventoSeleccionado.diasSeleccionados || []) !== JSON.stringify(eventoActualizado.diasSeleccionados || []) ||
        eventoSeleccionado.portada !== eventoActualizado.portada
      ) {
        // Si el admin editó cualquier dato del evento, actualizamos la tarjeta en vivo
        setEventoSeleccionado(eventoActualizado);
      }
    }
  }, [listaEventos, listaEventosInternos, eventoSeleccionado, pantallaActual, esAdmin]);


  // === EFECTOS EN TIEMPO REAL (ADIÓS AL F5 Y RETRASOS) ===
  useEffect(() => {
    let unsubscribePre = null;
    let unsubscribeAsis = null;
    let unsubscribeUsuario = null;

    // 1. Seguro Anti-F5
    if (pantallaActual === "confirmar_asistencia" && !qrEventoId) {
      setPantallaActual(numEmpleado ? (esAdmin ? "admin_eventos" : "eventos") : "validacion");
      return;
    }

    if (
      (pantallaActual === "admin_asistencia_evento" ||
        pantallaActual === "detalle_evento") &&
      !eventoSeleccionado
    ) {
      setPantallaActual(esAdmin ? "admin_eventos" : "eventos");
      return;
    }

    // 2. Tiempo real para el ADMIN
    if (
      esAdmin &&
      pantallaActual === "admin_asistencia_evento" &&
      eventoSeleccionado
    ) {
      // Limpiar datos del evento anterior mientras llega el snapshot actual
      setPreRegistradosEvento([]);
      setAsistentesFinalesEvento({});

      // ESCUCHADOR 1: Va a Firebase y trae a los invitados (Pre-asistencias)
      unsubscribePre = db
        .collection("pre_asistencias")
        .where("eventoId", "==", eventoSeleccionado.id)
        .onSnapshot(
          (snapshot) => {
            const listaPre = snapshot.docs.map((doc) =>
              String(doc.data().numEmpleado).trim(),
            );
            setPreRegistradosEvento(listaPre);
          },
          (err) => console.error("Error al escuchar pre-asistencias:", err),
        );

      // ESCUCHADOR 2: Va a Firebase y trae los días asistidos (El diccionario multidía)
      unsubscribeAsis = db
        .collection("asistencias")
        .where("eventoId", "==", eventoSeleccionado.id)
        .onSnapshot(
          (snapshot) => {
            const diccionarioAsistencias = {};
            snapshot.docs.forEach((doc) => {
              const data = doc.data();
              if (data.numEmpleado) {
                // BLINDAJE AL LEER: Quitamos espacios y forzamos números
                const empId = String(data.numEmpleado).trim();
                const diasNum = (data.diasAsistidos || [1]).map((d) => Number(d));
                diccionarioAsistencias[empId] = diasNum;
              }
            });
            setAsistentesFinalesEvento(diccionarioAsistencias);
          },
          (err) => console.error("Error al escuchar asistencias:", err),
        );
    }

    /// 3.1 Escuchador Global: Descarga todas las invitaciones de este usuario
      if (numEmpleado && !esAdmin) {
        unsubscribeUsuario = db
          .collection("pre_asistencias")
          .where("numEmpleado", "==", String(numEmpleado).trim())
          .onSnapshot(
            (snapshot) => {
              // Extraemos solo los IDs de los eventos a los que lo invitaron
              const invitaciones = snapshot.docs.map((doc) => doc.data().eventoId);
              
              setMisInvitaciones(invitaciones);

              // NUEVO: Si el maestro está viendo la tarjeta de un evento interno y el admin borra la lista, lo expulsa.
              if (
                pantallaActual === "detalle_evento" &&
                eventoSeleccionado &&
                eventoSeleccionado.tipo === "interno" &&
                !invitaciones.includes(eventoSeleccionado.id)
              ) {
                setPantallaActual("eventos");
              }
            },
            (err) => console.error("Error al escuchar invitaciones:", err),
          );
      }

    return () => {
      if (unsubscribePre) unsubscribePre();
      if (unsubscribeAsis) unsubscribeAsis();
      if (unsubscribeUsuario) unsubscribeUsuario();
    };
    // CORRECCIÓN: 'pantallaActual' DEBE estar aquí para que la base de datos despierte al abrir la tabla
  }, [eventoSeleccionado, esAdmin, numEmpleado, pantallaActual]);

    // === COLOR DEL ADMIN PARA EVENTOS INTERNOS ===
  useEffect(() => {
    // No suscribirse mientras se está escribiendo la clave en el login
    if (!numEmpleado || pantallaActual === "validacion") return;
    let primeraLectura = true;
    const unsub = db
      .collection("tema")
      .doc("admin")
      .onSnapshot(
        (snap) => {
          if (snap.exists && snap.data().color) {
            setColorAdminGlobal(snap.data().color);
            // El admin recupera su propio color al entrar
            if (esAdmin && primeraLectura) setColorTema(snap.data().color);
          }
          primeraLectura = false;
        },
        (err) => console.error("Error al escuchar tema global:", err),
      );
    return () => unsub();
  }, [esAdmin, numEmpleado, pantallaActual === "validacion"]);


    // === SEGURIDAD: el modo admin solo existe con sesión real de Firebase ===
  useEffect(() => {
    const unsub = auth.onAuthStateChanged((user) => {
      if (!user && sessionStorage.getItem("esAdminFime") === "true") {
        cerrarSesion();
      }
    });
    return () => unsub();
  }, []);


  // === EFECTO DE INACTIVIDAD (60 MIN ADMIN / 3 MIN DOCENTE) ===
  useEffect(() => {
    if (!numEmpleado || pantallaActual === "validacion") return;

    let timeoutId;
    const tiempoLimiteMs = (esAdmin ? 60 : 3) * 60 * 1000;

    const resetTimer = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        auth.signOut().finally(() => {
          sessionStorage.clear();
          window.location.reload();
        });
      }, tiempoLimiteMs);
    };

    const eventosUsuario = ["keydown", "click"];
    eventosUsuario.forEach((evt) =>
      window.addEventListener(evt, resetTimer, { passive: true }),
    );

    resetTimer();

    return () => {
      clearTimeout(timeoutId);
      eventosUsuario.forEach((evt) =>
        window.removeEventListener(evt, resetTimer),
      );
    };
  }, [esAdmin, numEmpleado, pantallaActual]);

  // === NUEVO: EFECTO DE AUTODESTRUCCIÓN DE EVENTOS (+15 DÍAS) ===
  useEffect(() => {
    const limpiarEventosCaducados = async () => {
      const todosLosEventos = [...listaEventos, ...listaEventosInternos];
      const eventosParaBorrar = todosLosEventos.filter(
        (ev) => esEventoCaducado(ev) && diasParaEliminacion(ev) === 0,
      );

      if (eventosParaBorrar.length > 0) {
        try {
          // 1. Recolectar TODA la basura asociada al evento antes de borrarlo
          const refsABorrar = [];

          for (const ev of eventosParaBorrar) {
            // Rastrear pre-asistencias huérfanas
            const preSnap = await db
              .collection("pre_asistencias")
              .where("eventoId", "==", ev.id)
              .get();
            preSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

            // Rastrear firmas huérfanas
            const asisSnap = await db
              .collection("asistencias")
              .where("eventoId", "==", ev.id)
              .get();
            asisSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

            // Añadir el propio evento a la lista de ejecución
            const coleccion =
              ev.tipo === "interno" ? "eventos_internos_fime" : "eventos_fime";
            refsABorrar.push(db.collection(coleccion).doc(ev.id));
          }

          // 2. Destrucción segura en lotes de 490 para evitar colapso de Firebase
          const CHUNK_SIZE = 490;
          for (let i = 0; i < refsABorrar.length; i += CHUNK_SIZE) {
            const chunk = refsABorrar.slice(i, i + CHUNK_SIZE);
            const batch = db.batch();
            chunk.forEach((ref) => batch.delete(ref));
            await batch.commit();
          }

          // --- CORRECCIÓN: Dejamos que el onSnapshot actualice la UI automáticamente ---
          // Al borrar en Firebase, el listener en tiempo real refresca la memoria de forma segura.
        } catch (error) {
          console.error("Error en autodestrucción:", error);
        }
      }
    };

    // SOLO EL ADMIN TIENE PERMISO DE EJECUTAR LA LIMPIEZA AUTOMÁTICA
    if (
      esAdmin &&
      (listaEventos.length > 0 || listaEventosInternos.length > 0)
    ) {
      limpiarEventosCaducados();
    }
  }, [listaEventos, listaEventosInternos, esAdmin]);

  // Agrega este useEffect justo después de tus otros useEffects globales
  useEffect(() => {
       if (
      qrEventoId &&
      numEmpleado &&
      !esAdmin &&
      pantallaActual !== "confirmar_asistencia"
    ) {
      // Si escaneó un QR y ya estaba logueado, forzar la validación para ir a la firma
      const e = { preventDefault: () => { } };
      manejarValidacion(e);
    }
  }, [qrEventoId]);

  // ==========================================
  // FUNCIONES DE CARGA Y VALIDACIÓN
  // ==========================================
  const obtenerMaestros = async () => {
    try {
      const snapshot = await db.collection("directorio_fime").get();
      const maestrosArreglo = snapshot.docs.map((doc) => ({
        id: doc.id,
        nombreCompleto: doc.data().nombreCompleto || "",
        trayectoria: doc.data().trayectoria || "",
        registrado: doc.data().registrado || false,
      }));
      setListaDirectorio(maestrosArreglo);
    } catch (err) {
      console.error("Error al traer maestros:", err);
    }
  };


  const manejarValidacion = async (e) => {
    e.preventDefault();
    const inputLimpio = String(numEmpleado || "").trim();
    if (!inputLimpio) {
      setError("⚠️ Ingresa una clave de acceso válida.");
      return;
    }

    setCargando(true);
    setError("");

    try {
      // Evita que una contraseña con "/", "." o ".." rompa la consulta a Firestore antes de probar Auth
      const esIdValidoFirestore =
        !inputLimpio.includes("/") && inputLimpio !== "." && inputLimpio !== "..";

      // REGLA MÁXIMA: Si no existe en la Lista de Maestros General, aquí mismo rebota (Público o Interno).
      const docSnap = esIdValidoFirestore
        ? await db.collection("directorio_fime").doc(inputLimpio).get()
        : { exists: false };

      if (docSnap.exists) {
        const datos = docSnap.data();
        setNumEmpleado(inputLimpio);
        setNombreMaestro(datos.nombreCompleto);
        setColorTema(
          coloresDocente.includes(datos.colorTema)
            ? datos.colorTema
            : "bg-fime-main",
        );
        setEsAdmin(false);

        if (qrEventoId) {
          const reportarErrorQR = (mensaje) => {
            if (pantallaActual !== "validacion") {
              alert(mensaje);
              setQrEventoId(null);
              window.history.replaceState({}, document.title, window.location.pathname);
            } else {
              setError(mensaje);
            }
            setCargando(false);
          };

          const qrIdLimpio = String(qrEventoId).trim();
          if (!qrIdLimpio || qrIdLimpio.includes("/") || qrIdLimpio === "." || qrIdLimpio === "..") {
            reportarErrorQR("❌ El código QR escaneado no es válido.");
            return;
          }

          // --- EL CADENERO DEL QR ---
          let eventoDoc = await db
            .collection("eventos_fime")
            .doc(qrIdLimpio)
            .get();
          let esInterno = false;

          // Si no lo encuentra en públicos, busca en internos
          if (!eventoDoc.exists) {
            eventoDoc = await db
              .collection("eventos_internos_fime")
              .doc(qrIdLimpio)
              .get();
            if (eventoDoc.exists) esInterno = true;
          }

          if (!eventoDoc.exists) {
            reportarErrorQR("❌ El evento que escaneaste ya no existe.");
            return;
          }

          // BLINDAJE ANTI-TRAMPAS: Bloquear si el evento ya caducó
          const eventoData = { id: eventoDoc.id, ...eventoDoc.data() };
          if (esEventoCaducado(eventoData)) {
            reportarErrorQR(
              "⏳ Este evento ya ha finalizado. No se aceptan más registros de asistencia.",
            );
            return;
          }

          // BLINDAJE ANTI-VIAJEROS: Bloquear si el evento aún no inicia
          if (esEventoFuturo(eventoData.fecha)) {
            reportarErrorQR(
              "⏳ Este evento aún no comienza. Podrás registrar tu asistencia el día del evento.",
            );
            return;
          }

          // [NUEVO] Evento por días sueltos: solo se acepta el QR en los días elegidos
          const hoyQR = new Date().toLocaleDateString("en-CA");
          if (
            obtenerListaDias(eventoData.diasSeleccionados).length > 0 &&
            numeroDiaSeleccionado(eventoData.diasSeleccionados, hoyQR) === 0
          ) {
            reportarErrorQR(mensajeSinSesionHoy(eventoData.diasSeleccionados, hoyQR));
            return;
          }

          // Si el evento es interno, exige que el usuario esté específicamente en el Excel de invitados
          if (esInterno) {
            const docIdUnico = `${qrIdLimpio}_${inputLimpio}`;
            const preSnap = await db
              .collection("pre_asistencias")
              .doc(docIdUnico)
              .get();

            if (!preSnap.exists) {
              reportarErrorQR(
                "⚠️ Acceso denegado: No estás en la lista exclusiva de invitados para esta reunión.",
              );
              return;
            }
          }
          // Si es público, pasa directo porque ya validamos que existe en la Lista de Maestros arriba.
          // --------------------------

          setPantallaActual("confirmar_asistencia");
        } else {
          setPantallaActual("registro");
        }
            } else {
        // No es maestro: se intenta como administrador con Firebase Auth
        try {
                    await auth.signInWithEmailAndPassword(CORREO_ADMIN, inputLimpio);
          setNumEmpleado("ADMIN"); // no dejar la contraseña en memoria ni en sessionStorage
          setNombreMaestro("Administrador"); // cámbialo por el nombre que quieras mostrar
          setEsAdmin(true);
          setPantallaActual("registro");
                } catch (errAuth) {
          //console.error("Error de Auth:", errAuth.code, errAuth.message);
          console.error("Error real de Firebase Auth:", errAuth); // <-- 💡 AGREGA ESTA LÍNEA AQUÍ
          if (errAuth.code === "auth/too-many-requests") {
            setError("Demasiados intentos. Espera unos minutos e inténtalo de nuevo.");
          } else {
            setError(
              "Acceso denegado. Número de empleado no registrado en la Base de Datos de FIME.",
            );
          }
        }
      }
    } catch (err) {
      console.error("Error al consultar:", err);
      setError("Error de conexión con la base de datos.");
    } finally {
      setCargando(false);
    }
  };

  const cerrarSesion = () => {
    sessionStorage.clear();
    auth.signOut();
    setPantallaActual("validacion");
    setNumEmpleado("");
    setNombreMaestro("");
    setEsAdmin(false);
    setMenuAbierto(false);
    setModoEdicion(false);
    setMostrarPopup(false);
    setConfirmacionExitosa(false);
    setMostrarMenuColor(false);
    setMenuDescargaAbierto(false);
    setMenuDescargaGeneralAbierto(false);
    setMenuAccionesMovil(false);
    setTablaPersonalizadaEnEdicion(null);
    // Vaciamos arreglos de Firebase para no contaminar al siguiente usuario
    setColorTema("bg-fime-main");
    setMisInvitaciones([]);
    setListaDirectorio([]);
    setListaEventos([]);
    setListaEventosInternos([]);
    setListaDeTablasPersonalizadas([]);
    setPreRegistradosEvento([]);
    setAsistentesFinalesEvento({});
    setEventoSeleccionado(null);
    
    // --- CORRECCIÓN: Liberar memoria y limpiar URL para no atrapar al usuario ---
    setQrEventoId(null);
    window.history.replaceState({}, document.title, window.location.pathname);
  };

  const navegarA = (pantalla) => {
    setPantallaActual(pantalla);
    setMenuAbierto(false);
    setModoEdicion(false);
    setEditandoEventoId(null);
    setMostrarPopup(false);
    setResaltarFechas(false);
    setMostrarMenuColor(false);
    setMenuDescargaAbierto(false);
    setMenuDescargaGeneralAbierto(false);
    setMenuAccionesMovil(false);
    setBusquedaMaestros(""); // Limpia el buscador de directorio al cambiar de módulo
    setBusquedaAsistencias(""); // Limpia el buscador de asistencias
  };

  // ==========================================
  // FUNCIONES DE ADMIN (SIMPLIFICADAS POR EL TIEMPO REAL)
  // ==========================================
  const abrirAsistenciasAdmin = (evento) => {
    setEventoSeleccionado(evento);
    navegarA("admin_asistencia_evento");
  };

  const abrirModalQR = (evento) => {
    const baseUrl = window.location.origin + window.location.pathname;
    const qrLink = `${baseUrl}?asistencia=${evento.id}`;

    setLinkQRDinamico(qrLink);
    setEventoSeleccionado(evento);
    setMostrarModalQR(true);
  };

  // ==========================================
  // FLUJO DE CONFIRMACIÓN FINAL (QR SCANEADO)
  // ==========================================
  const registrarAsistenciaFinal = async () => {
    const qrIdLimpio = String(qrEventoId || "").trim();
    if (!qrIdLimpio || qrIdLimpio.includes("/") || qrIdLimpio === "." || qrIdLimpio === "..") {
      alert("❌ Enlace de asistencia inválido. Escanea el código QR nuevamente.");
      cerrarSesion();
      return;
    }

    setCargando(true);
    try {
      // 1. Buscamos el evento para saber su fecha de inicio y si es multidia
      let eventoDoc = await db.collection("eventos_fime").doc(qrIdLimpio).get();
      if (!eventoDoc.exists) {
        eventoDoc = await db
          .collection("eventos_internos_fime")
          .doc(qrIdLimpio)
          .get();
      }

      if (!eventoDoc.exists) {
        alert("❌ Evento no encontrado en la base de datos.");
        setCargando(false);
        return;
      }

      const eventoData = { id: eventoDoc.id, ...eventoDoc.data() };

      // Re-validar horario al momento exacto de confirmar (por si dejó la pantalla abierta)
      if (esEventoCaducado(eventoData)) {
        alert("⏳ Este evento ya ha finalizado. No se aceptan más registros de asistencia.");
        setCargando(false);
        cerrarSesion();
        return;
      }
      if (esEventoFuturo(eventoData.fecha)) {
        alert("⏳ Este evento aún no comienza. Podrás registrar tu asistencia el día del evento.");
        setCargando(false);
        cerrarSesion();
        return;
      }

      // 2. Calculamos qué día es HOY (Forzamos a que sea NÚMERO)
      const fechaHoyLocal = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD
      // [NUEVO] Por días sueltos: el número de día es la posición de hoy en la lista (0 = hoy no hay sesión)
      const esPorDiasSueltos = obtenerListaDias(eventoData.diasSeleccionados).length > 0;
      const diaEscaneado = esPorDiasSueltos
        ? numeroDiaSeleccionado(eventoData.diasSeleccionados, fechaHoyLocal)
        : Number(
        calcularDiasEvento(
          eventoData.fecha,
          fechaHoyLocal,
          eventoData.esMultiDia,
        ),
      );
      if (esPorDiasSueltos && diaEscaneado === 0) {
        alert(mensajeSinSesionHoy(eventoData.diasSeleccionados, fechaHoyLocal));
        setCargando(false);
        cerrarSesion();
        return;
      }

      // BLINDAJE: Limpiamos espacios basura del número de empleado
      const numLimpio = String(numEmpleado).trim();
      const docIdUnico = `${qrIdLimpio}_${numLimpio}`;

      const docRef = db.collection("asistencias").doc(docIdUnico);
      const docSnap = await docRef.get();

      if (docSnap.exists) {
        const dataAnterior = docSnap.data();
        if (
          dataAnterior.diasAsistidos &&
          dataAnterior.diasAsistidos
            .map((d) => Number(d))
            .includes(diaEscaneado)
        ) {
          // 1. Calculamos la hora exacta sacándola del timestamp de Firebase
          let horaFirma = "Hora no disponible";
          const timestamp = dataAnterior.ultimaFirma || dataAnterior.fechaFirma;
          if (timestamp && timestamp.toDate) {
            horaFirma = new Date(timestamp.toDate()).toLocaleTimeString(
              "es-MX",
              { hour: "2-digit", minute: "2-digit" },
            );
          }

          // 2. Calculamos la fecha exacta de ese día del evento
          const fechaExacta = obtenerFechaFormateada(
            eventoData.fecha,
            diaEscaneado - 1,
            eventoData.diasSeleccionados,
          );

          // 3. Encendemos el popup
          setModalYaRegistrado({
            visible: true,
            dia: diaEscaneado,
            fecha: fechaExacta,
            hora: horaFirma,
          });
          setCargando(false);
          return; // Detenemos la función aquí
        } else {
          // Si ya existía pero es un día nuevo, le sumamos el día al arreglo
          await docRef.update({
            diasAsistidos:
              firebase.firestore.FieldValue.arrayUnion(diaEscaneado),
            ultimaFirma: firebase.firestore.FieldValue.serverTimestamp(),
          });
          setConfirmacionExitosa(true);
        }
      } else {
        // Registro por primera vez
        await docRef.set({
          eventoId: qrIdLimpio,
          numEmpleado: numLimpio, // ID ultra limpio
          nombreMaestro: nombreMaestro,
          diasAsistidos: [diaEscaneado], // Guardado como número real
          fechaFirma: firebase.firestore.FieldValue.serverTimestamp(),
        });
        setConfirmacionExitosa(true);
      }

      if (
        confirmacionExitosa ||
        !docSnap.exists ||
        (docSnap.exists &&
          !docSnap
            .data()
            .diasAsistidos?.map((d) => Number(d))
            .includes(diaEscaneado))
      ) {
        setTimeout(() => {
          window.history.replaceState(
            {},
            document.title,
            window.location.pathname,
          );
          setQrEventoId(null);
          cerrarSesion();
        }, 3500);
      }
    } catch (err) {
      console.error(err);
      alert("Error de conexión al firmar.");
    }
    setCargando(false);
  };

  // ==========================================
  // FUNCIONES DE USUARIO Y EVENTOS (SIMPLIFICADAS)
  // ==========================================
  const abrirDetalleEventoUsuario = (evento) => {
    setEventoSeleccionado(evento);
    setYaRegistrado(misInvitaciones.includes(evento.id)); // <-- ESTO REINICIA LA MEMORIA
    navegarA("detalle_evento");
  };

  const registrarPreAsistencia = async () => {
    const numLimpio = String(numEmpleado || "").trim();
    if (!eventoSeleccionado || !numLimpio) return;
    setCargando(true);

    try {
      const docIdUnico = `${eventoSeleccionado.id}_${numLimpio}`;
      const docRef = db.collection("pre_asistencias").doc(docIdUnico);
      const docSnap = await docRef.get();

      if (docSnap.exists) {
        alert("⚠️ Ya te encuentras registrado para este evento.");
        setYaRegistrado(true);
      } else {
        await docRef.set({
          eventoId: eventoSeleccionado.id,
          numEmpleado: numLimpio,
          nombreMaestro: nombreMaestro,
          fechaRegistro: firebase.firestore.FieldValue.serverTimestamp(),
        });

        setYaRegistrado(true);
        setMostrarPopup(true);
      }
    } catch (err) {
      console.error(err);
      alert("❌ Error de conexión al intentar registrar tu asistencia.");
    }
    setCargando(false);
  };

  // ==========================================
  // EDICIÓN DE DIRECTORIO Y EVENTOS
  // ==========================================
  const iniciarEdicion = () => {
    setCambiosDirectorio(JSON.parse(JSON.stringify(listaDirectorio)));
    setModoEdicion(true);
    setBusquedaMaestros(""); // Limpia el buscador al entrar a editar
  };
  const cancelarEdicion = () => {
    setModoEdicion(false);
    setCambiosDirectorio([]);
    setBusquedaMaestros(""); // Limpia el buscador al cancelar
  };
  const handleCambioInput = (index, campo, valor) => {
    const nuevaLista = [...cambiosDirectorio];
    nuevaLista[index][campo] = valor;
    setCambiosDirectorio(nuevaLista);
    // Si estás escribiendo en la fila nueva, apagamos el brillo al instante
    if (index === filaNuevaIndex) {
      setFilaNuevaIndex(null);
    }
  };
  const agregarFila = () => {
    setCambiosDirectorio([
      { id: "", nombreCompleto: "", trayectoria: "", registrado: false },
      ...cambiosDirectorio,
    ]);
    setFilaNuevaIndex(0); // El brillo se queda encendido hasta que escribas algo
  };

  const eliminarFila = async (index) => {
    const maestroAEliminar = cambiosDirectorio[index];
    const idLimpioFila = String(maestroAEliminar.id || "").trim();
    const existeEnBD = listaDirectorio.some(
      (m) => String(m.id).trim() === idLimpioFila,
    );

    if (
      !idLimpioFila ||
      idLimpioFila.includes("/") ||
      idLimpioFila === "." ||
      idLimpioFila === ".." ||
      !existeEnBD
    ) {
      const nuevaLista = [...cambiosDirectorio];
      nuevaLista.splice(index, 1);
      setCambiosDirectorio(nuevaLista);
      return;
    }

    const confirmacion = window.confirm(
      `⚠️ ¿Estás seguro de eliminar PERMANENTEMENTE a ${maestroAEliminar.nombreCompleto || maestroAEliminar.id}?\n\nEsto borrará de inmediato todo su historial, asistencias y registros en TODOS los eventos. Esta acción NO se puede deshacer.`,
    );
    if (!confirmacion) return;

    setCargando(true);
    try {
      const idLimpio = String(maestroAEliminar.id).trim();
      const refsABorrar = [];

      refsABorrar.push(db.collection("directorio_fime").doc(idLimpio));

      const preSnap = await db
        .collection("pre_asistencias")
        .where("numEmpleado", "==", idLimpio)
        .get();
      preSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

      const asisSnap = await db
        .collection("asistencias")
        .where("numEmpleado", "==", idLimpio)
        .get();
      asisSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

      // BORRADO SEGURO CON CHUNK DE 490
      const CHUNK_SIZE = 490;
      for (let i = 0; i < refsABorrar.length; i += CHUNK_SIZE) {
        const chunk = refsABorrar.slice(i, i + CHUNK_SIZE);
        const batch = db.batch();
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      const nuevaLista = [...cambiosDirectorio];
      nuevaLista.splice(index, 1);
      setCambiosDirectorio(nuevaLista);
      setListaDirectorio((prev) =>
        prev.filter((m) => String(m.id).trim() !== idLimpio),
      );

      alert(
        "🗑️ Maestro y todos sus registros han sido eliminados permanentemente.",
      );
    } catch (error) {
      console.error(error);
      alert("❌ Error al intentar eliminar al maestro de la base de datos.");
    }
    setCargando(false);
  };

  const guardarCambios = async () => {
    const maestrosValidos = cambiosDirectorio
      .filter((emp) => emp.id && String(emp.id).trim() !== "")
      .map((emp) => ({
        ...emp,
        id: String(emp.id).trim(),
        nombreCompleto: String(emp.nombreCompleto || "").trim(),
        trayectoria: String(emp.trayectoria || "").trim(),
      }));

    // Validar caracteres inválidos para Firestore ('/', '.', '..') e IDs duplicados
    const idsVistos = new Set();
    for (const emp of maestrosValidos) {
      if (emp.id.includes("/") || emp.id === "." || emp.id === "..") {
        alert(`⚠️ El número de empleado "${emp.id}" contiene caracteres no permitidos (no uses "/").`);
        return;
      }
      if (idsVistos.has(emp.id)) {
        alert(`⚠️ El número de empleado "${emp.id}" está duplicado. Corrige los repetidos antes de guardar.`);
        return;
      }
      idsVistos.add(emp.id);
    }

    const eliminados = listaDirectorio.filter(
      (orig) => !maestrosValidos.some((c) => c.id === String(orig.id).trim()),
    );

    if (eliminados.length > 0) {
      const listaIds = eliminados.map((e) => e.id).slice(0, 5).join(", ");
      const confirmCambioId = window.confirm(
        `⚠️ Modificaste o quitaste ${eliminados.length} número(s) de empleado (${listaIds}${eliminados.length > 5 ? "..." : ""}).\n\nEsto eliminará permanentemente sus asistencias y pre-registros anteriores asociados a esos IDs. ¿Deseas continuar?`,
      );
      if (!confirmCambioId) return;
    }

    setCargando(true);
    try {

      // NUEVO: Promesas para borrar el rastro de los eliminados en todos lados sin saturar el Batch
      const promesasLimpieza = [];

      eliminados.forEach((emp) => {
        const idLimpio = String(emp.id).trim();
        promesasLimpieza.push(
          db.collection("directorio_fime").doc(idLimpio).delete(),
        );

        // Buscar y destruir en pre_asistencias con Chunks
        const p1 = db
          .collection("pre_asistencias")
          .where("numEmpleado", "==", idLimpio)
          .get()
          .then(async (snap) => {
            const CHUNK_SIZE = 490;
            for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
              const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
              const batchBorrado = db.batch();
              chunk.forEach((d) => batchBorrado.delete(d.ref));
              await batchBorrado.commit();
            }
          });

        // Buscar y destruir en asistencias con Chunks
        const p2 = db
          .collection("asistencias")
          .where("numEmpleado", "==", idLimpio)
          .get()
          .then(async (snap) => {
            const CHUNK_SIZE = 490;
            for (let i = 0; i < snap.docs.length; i += CHUNK_SIZE) {
              const chunk = snap.docs.slice(i, i + CHUNK_SIZE);
              const batchBorrado = db.batch();
              chunk.forEach((d) => batchBorrado.delete(d.ref));
              await batchBorrado.commit();
            }
          });

        promesasLimpieza.push(p1, p2);
      });

      const maestrosAActualizar = maestrosValidos.filter((empMod) => {
        const original = listaDirectorio.find(
          (orig) => String(orig.id).trim() === empMod.id,
        );
        if (!original) return true; // Es un maestro nuevo
        return (
          original.nombreCompleto !== empMod.nombreCompleto ||
          (original.trayectoria || "") !== empMod.trayectoria
        );
      });

      const CHUNK_SIZE = 490;
      for (let i = 0; i < maestrosAActualizar.length; i += CHUNK_SIZE) {
        const chunk = maestrosAActualizar.slice(i, i + CHUNK_SIZE);
        const batchGuardado = db.batch();

        chunk.forEach((emp) => {
          const docRef = db.collection("directorio_fime").doc(emp.id);
          batchGuardado.set(
            docRef,
            {
              nombreCompleto: emp.nombreCompleto,
              trayectoria: emp.trayectoria || "",
              registrado: emp.registrado || false,
            },
            { merge: true },
          );
        });
        await batchGuardado.commit();
      }

      await Promise.all(promesasLimpieza);

      setListaDirectorio(maestrosValidos);
      setModoEdicion(false);
      setBusquedaMaestros("");
      alert("✅ Cambios guardados y base de datos limpia con éxito.");
      obtenerMaestros();
    } catch (err) {
      alert("❌ Error al guardar: " + err.message);
    }
    setCargando(false);
  };

  const guardarEvento = async (e) => {
    e.preventDefault();

    // [NUEVO] Modo "Seleccionar Días": se necesita al menos un día elegido en el calendario
    const modoSeleccionDias = Array.isArray(formEvento.diasSeleccionados);
    const diasOrdenados = modoSeleccionDias ? obtenerListaDias(formEvento.diasSeleccionados) : [];
    if (modoSeleccionDias && diasOrdenados.length === 0) {
      alert("Selecciona al menos un día en el calendario.");
      return;
    }
    if (!formEvento.titulo || !formEvento.fecha || !formEvento.descripcion) {
      alert("Por favor completa el título, la fecha y la descripción corta.");
      return;
    }

    // === VALIDADOR ESTRICTO DE TIEMPO ===
    // 1. Evaluamos SIEMPRE la fecha de INICIO, no la de fin
    const horaEvaluar = formEvento.hora || "23:59";

    // Creamos objetos de tiempo real para evitar errores
    const fechaInicioIngresada = new Date(
      `${formEvento.fecha}T${horaEvaluar}:00`,
    );
    const fechaActual = new Date();

    // Si la fecha de inicio ya pasó (ya sea el día o la hora de hoy)
    // CORRECCIÓN: Si estamos editando (!editandoEventoId es falso), ignoramos el bloqueo de tiempo pasado.
    if (!editandoEventoId && fechaInicioIngresada < fechaActual) {
      setMostrarPopupErrorFecha(true);
      return;
    }
    
    // 1b. En eventos de un solo día, la hora de fin debe ser posterior a la de inicio
    const terminaElMismoDia =
      !formEvento.esMultiDia ||
      !formEvento.fechaFin ||
      formEvento.fechaFin === formEvento.fecha;
    if (
      formEvento.hora &&
      formEvento.horaFin &&
      terminaElMismoDia &&
      formEvento.horaFin <= formEvento.hora
    ) {
      alert(
        "⚠️ La hora de fin debe ser posterior a la hora de inicio. Corrige la hora de fin para que el evento no termine antes de empezar.",
      );
      return;
    }

    // 2. BLINDAJE EXTRA PARA EVENTOS MULTIDÍA
    if (formEvento.esMultiDia && formEvento.fechaFin) {
      const fechaFinIngresada = new Date(`${formEvento.fechaFin}T23:59:00`);
      if (fechaFinIngresada < new Date(`${formEvento.fecha}T00:00:00`)) {
        alert(
          "⚠️ La fecha de término no puede ser anterior a la fecha de inicio.",
        );
        return;
      }
    }
    
    // [CAMBIO] Ya no se pide confirmación de borrado: al editar se CONSERVAN los invitados y las asistencias.
    
    setCargando(true);

    // Definir a qué colección se va a guardar según su tipo
    const coleccionDestino =
      formEvento.tipo === "interno" ? "eventos_internos_fime" : "eventos_fime";

    try {
      if (editandoEventoId) {
        // [NUEVO] Si el evento usa (o usaba) "Seleccionar Días" y cambiaron las fechas, se reacomodan
        // las asistencias por FECHA REAL para que ninguna marca se mueva de día por error.
        const eventoViejo = [...listaEventos, ...listaEventosInternos].find(
          (ev) => ev.id === editandoEventoId,
        );
        const fechasViejas = obtenerFechasDeEvento(eventoViejo);
        const fechasNuevas = obtenerFechasDeEvento({
          fecha: formEvento.fecha,
          fechaFin: formEvento.fechaFin,
          esMultiDia: formEvento.esMultiDia,
          diasSeleccionados: diasOrdenados,
        });
        const usabaSeleccion = obtenerListaDias(eventoViejo?.diasSeleccionados).length > 0;
        const actualizacionesAsistencia = [];
        if (
          eventoViejo &&
          (usabaSeleccion || modoSeleccionDias) &&
          JSON.stringify(fechasViejas) !== JSON.stringify(fechasNuevas)
        ) {
          const asisSnap = await db
            .collection("asistencias")
            .where("eventoId", "==", editandoEventoId)
            .get();
          let marcasPerdidas = 0;
          asisSnap.docs.forEach((docAsis) => {
            const diasAntes = (docAsis.data().diasAsistidos || []).map(Number);
            const diasDespues = reacomodarDiasAsistidos(diasAntes, fechasViejas, fechasNuevas);
            marcasPerdidas += diasAntes.length - diasDespues.length;
            if (JSON.stringify([...diasAntes].sort((a, b) => a - b)) !== JSON.stringify(diasDespues)) {
              actualizacionesAsistencia.push({ ref: docAsis.ref, dias: diasDespues });
            }
          });
          if (
            marcasPerdidas > 0 &&
            !window.confirm(
              `⚠️ Quitaste días que ya tienen ${marcasPerdidas} asistencia(s) registrada(s). Esas marcas se perderán. ¿Deseas continuar?`,
            )
          ) {
            setCargando(false);
            return;
          }
        }

        await db
          .collection(coleccionDestino)
          .doc(editandoEventoId)
          .update({
            titulo: formEvento.titulo,
            descripcion: formEvento.descripcion,
            fecha: formEvento.fecha,
            fechaFin: formEvento.fechaFin || "", 
            hora: formEvento.hora,
            horaFin: formEvento.horaFin || "", 
            esMultiDia: formEvento.esMultiDia || false, 
            diasSeleccionados: diasOrdenados, // [NUEVO]
            portada: formEvento.portada,
            tipo: formEvento.tipo,
          });
          
        // [NUEVO] Aplicamos el reacomodo de asistencias calculado arriba (solo si cambiaron los días)
        for (let i = 0; i < actualizacionesAsistencia.length; i += 490) {
          const batchAsis = db.batch();
          actualizacionesAsistencia
            .slice(i, i + 490)
            .forEach((a) => batchAsis.update(a.ref, { diasAsistidos: a.dias }));
          await batchAsis.commit();
        }

        // [CAMBIO] Ya NO se borran las pre-asistencias / lista de invitados al editar.
        alert("✅ Evento actualizado. Los invitados y las asistencias se conservaron.");
      } else {
        await db.collection(coleccionDestino).add({
          titulo: formEvento.titulo,
          descripcion: formEvento.descripcion,
          fecha: formEvento.fecha,
          fechaFin: formEvento.fechaFin || "", 
          hora: formEvento.hora,
          horaFin: formEvento.horaFin || "", 
          esMultiDia: formEvento.esMultiDia || false, 
          diasSeleccionados: diasOrdenados, // [NUEVO]
          portada: formEvento.portada,
          tipo: formEvento.tipo || "publico",
          creado: firebase.firestore.FieldValue.serverTimestamp(),
        });
      }

      
      setFormEvento({
        titulo: "",
        descripcion: "",
        fecha: "",
        fechaFin: "",
        hora: "",
        horaFin: "",
        esMultiDia: false,
        portada:
          "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=600&q=80",
        tipo: "publico",
      });
      const tipoGuardado = formEvento.tipo;
      setEditandoEventoId(null);
      navegarA(
        tipoGuardado === "interno" ? "admin_eventos_internos" : "admin_eventos",
      );
    } catch (err) {
      alert("❌ Error al guardar evento: " + err.message);
    }
    setCargando(false);
  };


  // === FASE 3: LÓGICA HÍBRIDA DE TABLAS (LIBERTAD TOTAL + UN SOLO ARCHIVO) ===
  const guardarNuevaTabla = async () => {
    if (!formNuevaTabla.nombre.trim()) {
      alert("⚠️ Por favor, asigna un nombre a la tabla.");
      return;
    }
    setCargando(true);

    try {
      let maestrosExtraidos = [];
      let columnasExtraidas = ["ID USUARIO", "NOMBRE DEL DOCENTE"];

      // PROCESAR UN SOLO ARCHIVO EXCEL SI HAY UNO
      if (formNuevaTabla.archivo) {
        await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject("No se pudo leer el archivo seleccionado.");
          reader.onload = (evt) => {
            try {
              const data = new Uint8Array(evt.target.result);
              const wb = XLSX.read(data, { type: "array" });
              const wsname = wb.SheetNames[0];
              const filas = XLSX.utils.sheet_to_json(wb.Sheets[wsname], { header: 1 });
              
              let idxFilaTitulos = -1;
              let maxCols = 0;
              
              for (let i = 0; i < Math.min(10, filas.length); i++) {
                if (!filas[i]) continue;
                const celdasValidas = filas[i].filter(c => c && String(c).trim() !== "").length;
                if (celdasValidas > maxCols) {
                  maxCols = celdasValidas;
                  idxFilaTitulos = i;
                }
              }
              
              if (idxFilaTitulos === -1 && filas.length > 0) idxFilaTitulos = 0;

              if (idxFilaTitulos !== -1) {
                let columnasExcel = filas[idxFilaTitulos].map(c => String(c || `Columna ${Math.random().toString().slice(2,5)}`).trim());
                
                let idxColEmp = -1;
                const normalizar = (texto) => String(texto).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
                
                idxColEmp = columnasExcel.findIndex(c => {
                  const norm = normalizar(c);
                  return norm.includes("empleado") || norm.includes("matricula") || norm.includes("id");
                });

                if (idxColEmp === -1) {
                  const filaMuestra = filas.slice(idxFilaTitulos + 1).find(f => f && f.length > 0);
                  if (filaMuestra) {
                    idxColEmp = filaMuestra.findIndex(celda => celda !== undefined && /^\d{4,8}$/.test(String(celda).trim()));
                  }
                }

                let idxColNom = columnasExcel.findIndex(c => {
                  const norm = normalizar(c);
                  return norm.includes("nombre") || norm.includes("docente") || norm.includes("maestro");
                });

                if (idxColNom === -1) idxColNom = idxColEmp === 0 && columnasExcel.length > 1 ? 1 : 0;

                columnasExtraidas = idxColEmp === -1 ? ["ID USUARIO", ...columnasExcel] : columnasExcel;

                for (let i = idxFilaTitulos + 1; i < filas.length; i++) {
                  if (!filas[i]) continue;
                  const rawEmp = idxColEmp !== -1 ? String(filas[i][idxColEmp] ?? "").trim() : "";
                  const esIdSeguro = rawEmp.length >= 4 && rawEmp.length <= 8 && !rawEmp.includes("/") && rawEmp !== "." && rawEmp !== "..";
                  const idValido = esIdSeguro ? rawEmp : "";
                  const nom = filas[i][idxColNom];
                  
                  if (nom && String(nom).trim() !== "") {
                    maestrosExtraidos.push({
                      id: idValido,
                      nombreCompleto: String(nom).trim()
                    });
                  }
                }
                resolve();
              } else {
                resolve(); 
              }
            } catch (e) {
              reject(e);
            }
          };
          reader.readAsArrayBuffer(formNuevaTabla.archivo);
        });
      }

      // Si no hay archivo y el usuario escribió columnas manuales, las respetamos
      if (!formNuevaTabla.archivo && formNuevaTabla.columnasManuales.trim()) {
        const manuales = formNuevaTabla.columnasManuales.split(",").map(c => c.trim()).filter(Boolean);
        const tieneId = manuales.some(c => {
          const norm = c.toLowerCase();
          return norm.includes("empleado") || norm.includes("matricula") || norm.includes("id");
        });
        columnasExtraidas = tieneId ? manuales : ["ID USUARIO", ...manuales];
      }

      // GUARDAR EN FIREBASE (Colección tablas_maestros)
      const docRef = await db.collection("tablas_maestros").add({
        nombre: formNuevaTabla.nombre.trim(),
        color: formNuevaTabla.color,
        columnas: columnasExtraidas,
        maestros: maestrosExtraidos,
        creadaEl: firebase.firestore.FieldValue.serverTimestamp()
      });

      // Si ya venían maestros con ID válido en el Excel, los sincronizamos de una vez al Directorio General
      const maestrosConId = maestrosExtraidos.filter(m => m.id && m.id.trim() !== "");
      if (maestrosConId.length > 0) {
        const CHUNK_SIZE = 490;
        for (let i = 0; i < maestrosConId.length; i += CHUNK_SIZE) {
          const chunk = maestrosConId.slice(i, i + CHUNK_SIZE);
          const batch = db.batch();
          chunk.forEach((emp) => {
            const idLimpio = String(emp.id).trim();
            batch.set(db.collection("directorio_fime").doc(idLimpio), {
              nombreCompleto: emp.nombreCompleto,
              registrado: true,
            }, { merge: true });
          });
          await batch.commit();
        }
        obtenerMaestros();
      }

      setMostrarModalCrearTabla(false);
      setFormNuevaTabla({ nombre: "", color: "bg-cyan-500", columnasManuales: "", archivo: null, fechaSubida: "" });
      setModalExitoTabla({ visible: true, tablaId: docRef.id, nombre: formNuevaTabla.nombre.trim(), maestros: maestrosExtraidos });

    } catch (err) {
      console.error(err);
      alert(typeof err === "string" ? "⚠️ " + err : "❌ Error al procesar el archivo. Revisa el formato.");
    }
    setCargando(false);
  };
  
  const abrirEdicionTablaPersonalizada = (tablaId, nombre, maestros) => {
    setTablaPersonalizadaEnEdicion({ id: tablaId, nombre: nombre });
    setFilasTablaPersonalizada(JSON.parse(JSON.stringify(maestros || [])));
    setModalExitoTabla({ visible: false, tablaId: null, nombre: "", maestros: [] });
  };

  const generarIdsAleatorios6Digitos = () => {
    const confirmacion = window.confirm("⚡ ¿Generar un ID de 6 dígitos aleatorio para todos los campos vacíos?");
    if (!confirmacion) return;

    const idsUsados = new Set([
      ...listaDirectorio.map(m => String(m.id).trim()),
      ...filasTablaPersonalizada.map(m => String(m.id || "").trim()).filter(Boolean)
    ]);

    const nuevasFilas = filasTablaPersonalizada.map(m => {
      if (!m.id || String(m.id).trim() === "") {
        let idAleatorio = "";
        do {
          idAleatorio = Math.floor(100000 + Math.random() * 900000).toString();
        } while (idsUsados.has(idAleatorio));
        idsUsados.add(idAleatorio);
        return { ...m, id: idAleatorio };
      }
      return m;
    });
    setFilasTablaPersonalizada(nuevasFilas);
  };

  const guardarCambiosTablaPersonalizada = async () => {
    setCargando(true);
    try {
      const filasLimpias = filasTablaPersonalizada
        .filter(m => (m.id && String(m.id).trim() !== "") || (m.nombreCompleto && String(m.nombreCompleto).trim() !== ""))
        .map(m => ({
          ...m,
          id: String(m.id || "").trim(),
          nombreCompleto: String(m.nombreCompleto || "").trim(),
        }));
      const hayVacios = filasLimpias.some(m => !m.id || !m.nombreCompleto);
      
      if (hayVacios) {
        alert("⚠️ Todavía hay filas sin ID o sin Nombre. Usa el botón '⚡ Crear IDs Aleatorios' o complétalos manualmente antes de guardar.");
        setCargando(false);
        return;
      }

      // Validar caracteres inválidos para Firestore ('/', '.', '..') e IDs duplicados
      const idsVistos = new Set();
      for (const emp of filasLimpias) {
        if (emp.id.includes("/") || emp.id === "." || emp.id === "..") {
          alert(`⚠️ El ID "${emp.id}" contiene caracteres no permitidos (no uses "/").`);
          setCargando(false);
          return;
        }
        if (idsVistos.has(emp.id)) {
          alert(`⚠️ El ID "${emp.id}" está duplicado en esta tabla. Corrige los repetidos antes de guardar.`);
          setCargando(false);
          return;
        }
        idsVistos.add(emp.id);
      }

      // 1. Guardar en la colección de tablas
      await db.collection("tablas_maestros").doc(tablaPersonalizadaEnEdicion.id).update({
        maestros: filasLimpias
      });

      // 2. SINCRONIZACIÓN AUTOMÁTICA AL DIRECTORIO GENERAL (Por chunks de 490)
      const CHUNK_SIZE = 490;
      for (let i = 0; i < filasLimpias.length; i += CHUNK_SIZE) {
        const chunk = filasLimpias.slice(i, i + CHUNK_SIZE);
        const batch = db.batch();
        chunk.forEach((emp) => {
          const idLimpio = String(emp.id).trim();
          const docRef = db.collection("directorio_fime").doc(idLimpio);
          batch.set(docRef, {
            nombreCompleto: emp.nombreCompleto.trim(),
            registrado: true,
          }, { merge: true });
        });
        await batch.commit();
      }

      await obtenerMaestros();
      alert("✅ Tabla actualizada y todos los maestros fueron sincronizados al Directorio General listos para usar.");
      setTablaPersonalizadaEnEdicion(null);

    } catch (error) {
      console.error(error);
      alert("❌ Error al guardar los cambios.");
    }
    setCargando(false);
  };

  const importarTablaAlEvento = async (tabla) => {
    if (!eventoSeleccionado) return;
    if (!tabla.maestros || tabla.maestros.length === 0) {
      alert("⚠️ Esta tabla está vacía. Edítala en 'Lista Maestros Registro' para agregar maestros.");
      return;
    }

    const hayIdsInvalidos = tabla.maestros.some((m) => {
      const id = String(m.id || "").trim();
      return !id || id.includes("/") || id === "." || id === "..";
    });
    if (hayIdsInvalidos) {
      alert("⚠️ Algunos maestros en esta tabla no tienen un ID Usuario válido (o contienen '/'). Te abriremos el editor para corregirlos o generarlos con 1 clic.");
      setMostrarModalImportarTabla(false);
      abrirEdicionTablaPersonalizada(tabla.id, tabla.nombre, tabla.maestros);
      return;
    }

    const confirmacion = window.confirm(`¿Estás seguro de importar a los ${tabla.maestros.length} maestros de "${tabla.nombre}" a este evento?`);
    if (!confirmacion) return;

    setCargando(true);
    try {
      const esInterno = eventoSeleccionado.tipo === "interno";
      const numEmpleadosNuevos = [];
      const nuevosColores = { ...(eventoSeleccionado.coloresMaestros || {}) };
      const colorTabla = tabla.color || "bg-cyan-500";
      const CHUNK_SIZE = 240;

      for (let i = 0; i < tabla.maestros.length; i += CHUNK_SIZE) {
        const chunk = tabla.maestros.slice(i, i + CHUNK_SIZE);
        const batch = db.batch();
        chunk.forEach((maestro) => {
          const idLimpio = String(maestro.id).trim();
          const nombreLimpio = (maestro.nombreCompleto || "Sin Nombre").trim();

          // Sincroniza al directorio general sin duplicar (usa el No. Empleado como ID único)
          const dirRef = db.collection("directorio_fime").doc(idLimpio);
          batch.set(dirRef, { nombreCompleto: nombreLimpio, registrado: true }, { merge: true });

          // Guarda el color de la tabla para iluminar el borde de este docente en el evento
          nuevosColores[idLimpio] = colorTabla;

          // Solo en eventos INTERNOS se agregan a pre_asistencias (lista de invitados).
          // En eventos PÚBLICOS no se marcan como pre-asistencia para que el docente la confirme por sí mismo.
          if (esInterno) {
            const docIdUnico = `${eventoSeleccionado.id}_${idLimpio}`;
            const preAsisRef = db.collection("pre_asistencias").doc(docIdUnico);
            batch.set(preAsisRef, {
              eventoId: eventoSeleccionado.id,
              numEmpleado: idLimpio,
              nombreMaestro: nombreLimpio,
              fechaRegistro: firebase.firestore.FieldValue.serverTimestamp(),
            });
            numEmpleadosNuevos.push(idLimpio);
          }
        });
        await batch.commit();
      }

      // Guardar el mapa de colores en el documento del evento para mantener el borde iluminado
      const coleccionEvento = esInterno ? "eventos_internos_fime" : "eventos_fime";
      await db.collection(coleccionEvento).doc(eventoSeleccionado.id).set(
        { coloresMaestros: nuevosColores },
        { merge: true },
      );

      setEventoSeleccionado((prev) =>
        prev ? { ...prev, coloresMaestros: nuevosColores } : prev,
      );

      if (esInterno) {
        setPreRegistradosEvento((prev) => [...new Set([...(prev || []), ...numEmpleadosNuevos])]);
      }

      await obtenerMaestros();
      alert(`✅ Se importaron ${tabla.maestros.length} maestros de la tabla "${tabla.nombre}".`);
      setMostrarModalImportarTabla(false);
    } catch(error) {
      console.error(error);
      alert("❌ Error al importar la tabla.");
    }
    setCargando(false);
  };

  const eliminarTablaPersonalizada = async (idTabla, nombreTabla) => {
    const confirmacion = window.confirm(`⚠️ ¿Estás seguro de eliminar PERMANENTEMENTE la tabla "${nombreTabla}"?`);
    if (confirmacion) {
      try {
        await db.collection("tablas_maestros").doc(idTabla).delete();
      } catch (err) {
        console.error(err);
        alert("❌ Error al eliminar la tabla.");
      }
    }
  };
  
  const eliminarEvento = async () => {
    if (!editandoEventoId) return;
    const confirmacion = window.confirm(
      "⚠️ ¿Estás seguro de eliminar este evento permanentemente?",
    );
    if (confirmacion) {
      setCargando(true);
      try {
        // Detectamos la colección correcta según si es interno o público
        const coleccionDestino =
          formEvento.tipo === "interno"
            ? "eventos_internos_fime"
            : "eventos_fime";

        await db.collection(coleccionDestino).doc(editandoEventoId).delete();

        // LIMPIEZA PROFUNDA: Borrar todo rastro de pre-asistencias y firmas de este evento
        const refsABorrar = [];

        const preSnap = await db
          .collection("pre_asistencias")
          .where("eventoId", "==", editandoEventoId)
          .get();
        preSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

        const asisSnap = await db
          .collection("asistencias")
          .where("eventoId", "==", editandoEventoId)
          .get();
        asisSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

        const CHUNK_SIZE = 490;
        for (let i = 0; i < refsABorrar.length; i += CHUNK_SIZE) {
          const chunk = refsABorrar.slice(i, i + CHUNK_SIZE);
          const batch = db.batch();
          chunk.forEach((ref) => batch.delete(ref));
          await batch.commit();
        }

        alert(
          "🗑️ El evento y todas sus firmas han sido eliminados permanentemente de la base de datos.",
        );
        setEditandoEventoId(null);

        // Redirigimos a su pantalla correspondiente
        navegarA(
          formEvento.tipo === "interno"
            ? "admin_eventos_internos"
            : "admin_eventos",
        );
      } catch (err) {
        alert("❌ Error al eliminar el evento: " + err.message);
      }
      setCargando(false);
    }
  };


  const eliminarEventoDesdeTarjeta = async (eventoAEliminar) => {
    const confirmacion = window.confirm(
      `⚠️ ¿Estás seguro de eliminar PERMANENTEMENTE el evento "${eventoAEliminar.titulo}" del historial?`
    );
    if (!confirmacion) return;
    
    setCargando(true);
    try {
      const coleccionDestino =
        eventoAEliminar.tipo === "interno" ? "eventos_internos_fime" : "eventos_fime";

      // 1. Borramos el documento principal
      await db.collection(coleccionDestino).doc(eventoAEliminar.id).delete();

      // 2. Limpieza profunda: Borrar rastros de asistencias
      const refsABorrar = [];
      const preSnap = await db.collection("pre_asistencias").where("eventoId", "==", eventoAEliminar.id).get();
      preSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

      const asisSnap = await db.collection("asistencias").where("eventoId", "==", eventoAEliminar.id).get();
      asisSnap.docs.forEach((doc) => refsABorrar.push(doc.ref));

      const CHUNK_SIZE = 490;
      for (let i = 0; i < refsABorrar.length; i += CHUNK_SIZE) {
        const chunk = refsABorrar.slice(i, i + CHUNK_SIZE);
        const batch = db.batch();
        chunk.forEach((ref) => batch.delete(ref));
        await batch.commit();
      }

      alert("🗑️ Evento histórico eliminado permanentemente.");
      // Firebase actualizará la pantalla automáticamente en vivo
    } catch (err) {
      alert("❌ Error al eliminar el evento: " + err.message);
    }
    setCargando(false);
  };


  const prepararEdicionEvento = (evento) => {
    setFormEvento({
      titulo: evento.titulo || "",
      descripcion: evento.descripcion || "",
      fecha: evento.fecha || "",
      fechaFin: evento.fechaFin || "", // Agregado
      hora: evento.hora || "",
      horaFin: evento.horaFin || "", // Agregado
      portada: evento.portada || "",
      esMultiDia: evento.esMultiDia || false, // Agregado
      diasSeleccionados: obtenerListaDias(evento.diasSeleccionados).length > 0 ? obtenerListaDias(evento.diasSeleccionados) : undefined, // [NUEVO]
      tipo: evento.tipo || "publico",
    });
    setEditandoEventoId(evento.id);
    setPantallaActual("registrar_evento");
  };

  // Helper para crear el tono oscuro del panel lateral dinámicamente
  const obtenerColorOscuro = (color) => {
    if (!color) return "bg-fime-dark";
    if (color.includes("sky")) return "bg-sky-900";
    if (color.includes("#c8b28a")) return "bg-[#5c4b2e]";
    if (color.includes("violet")) return "bg-violet-900";
    if (color.includes("fuchsia")) return "bg-fuchsia-900";
    if (color.includes("purple")) return "bg-purple-900";
    if (color.includes("pink")) return "bg-pink-900";
    if (color.includes("orange")) return "bg-orange-900";
    if (color.includes("yellow")) return "bg-yellow-900";
    if (color.includes("blue")) return "bg-blue-900";
    // Colores de Tablas Vibrantes
    if (color.includes("red")) return "bg-red-900";
    if (color.includes("rose")) return "bg-rose-900";
    if (color.includes("fuchsia")) return "bg-fuchsia-900";
    if (color.includes("purple")) return "bg-purple-900";
    if (color.includes("indigo")) return "bg-indigo-900";
    if (color.includes("blue")) return "bg-blue-900";
    if (color.includes("cyan")) return "bg-cyan-900";
    if (color.includes("emerald")) return "bg-emerald-900";
    if (color.includes("lime")) return "bg-lime-900";
    if (color.includes("amber")) return "bg-amber-900";
    return "bg-fime-dark";
  };

  const themeBg = colorTema || "bg-fime-main";
  const themeDarkBg = obtenerColorOscuro(colorTema);

  // Convierte el color de fondo del tema en su versión de texto (para la "A" del logo)
  const mapaTextoTema = {
    "bg-pink-500": "text-pink-500",
    "bg-orange-400": "text-orange-400",
    "bg-yellow-500": "text-yellow-500",
    "bg-blue-800": "text-blue-800",
    "bg-fime-main": "text-fime-main",
    "bg-sky-400": "text-sky-400",
    "bg-[#c8b28a]": "text-[#c8b28a]",
    "bg-violet-400": "text-violet-400",
    "bg-fuchsia-600": "text-fuchsia-600",
    "bg-purple-600": "text-purple-600",
    // Colores de Tablas Vibrantes
    "bg-red-500": "text-red-500",
    "bg-rose-500": "text-rose-500",
    "bg-fuchsia-500": "text-fuchsia-500",
    "bg-purple-500": "text-purple-500",
    "bg-indigo-500": "text-indigo-500",
    "bg-blue-500": "text-blue-500",
    "bg-cyan-500": "text-cyan-500",
    "bg-emerald-500": "text-emerald-500",
    "bg-lime-500": "text-lime-500",
    "bg-amber-500": "text-amber-500",
  };
  const mapaHexTablas = {
    "bg-red-500": "#ef4444",
    "bg-rose-500": "#f43f5e",
    "bg-fuchsia-500": "#d946ef",
    "bg-purple-500": "#a855f7",
    "bg-indigo-500": "#6366f1",
    "bg-blue-500": "#3b82f6",
    "bg-cyan-500": "#06b6d4",
    "bg-emerald-500": "#10b981",
    "bg-lime-500": "#84cc16",
    "bg-amber-500": "#f59e0b",
  };

  const themeTextColor = mapaTextoTema[colorTema] || "text-fime-main";
  const themeHover = "hover:brightness-90 transition-all";
  const themeText = "text-fime-main";
  const themeTextDark = "text-white";
  const themeBorder = "border-gray-200";
  const themeLightBg = "bg-gray-100";

  // ==========================================
  // EXPORTACIÓN A EXCEL Y PDF
  // ==========================================

  const exportarDirectorio = () => {
    // 1. Mapeamos la lista general con los encabezados exactos que pide el sistema
    const datosExportar = maestrosFiltradosGeneral.map((m) => ({
      TRAYECTORIA: m.trayectoria || "",
      "NO. EMPLEADO": m.id,
      "NOMBRE DEL DOCENTE": m.nombreCompleto,
    }));

    // 2. Creamos y descargamos el Excel
    const worksheet = XLSX.utils.json_to_sheet(datosExportar);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Directorio_FIME");
    XLSX.writeFile(workbook, `Directorio_General_FIME.xlsx`);
  };

  // === NUEVA FUNCIÓN: EXPORTAR SOLO LOS SELECCIONADOS ===
  const exportarSeleccion = () => {
    if (maestrosSeleccionados.length === 0) {
      alert("⚠️ Selecciona al menos un maestro para descargar.");
      return;
    }
    const datosExportar = listaDirectorio
      .filter((m) => maestrosSeleccionados.includes(m.id))
      .map((m) => ({
        "NO. EMPLEADO": m.id,
        "NOMBRE DEL DOCENTE": m.nombreCompleto,
      }));

    const worksheet = XLSX.utils.json_to_sheet(datosExportar);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "Invitados");
    XLSX.writeFile(workbook, `Invitados_Seleccionados.xlsx`);

    // Limpiamos y salimos del modo
    setModoSeleccionDescarga(false);
    setMaestrosSeleccionados([]);
  };

  const cargarTodosLosMaestrosEventoInterno = async () => {
    if (!eventoSeleccionado) return;
    const confirmacion = window.confirm(
      "¿Estás seguro de registrar a TODOS los maestros del directorio general en este evento?",
    );
    if (!confirmacion) return;

    setCargando(true);
    try {
      let directorioActual = listaDirectorio;
      if (directorioActual.length === 0) {
        const dirSnap = await db.collection("directorio_fime").get();
        directorioActual = dirSnap.docs.map((doc) => ({
          id: doc.id,
          nombreCompleto: doc.data().nombreCompleto || "",
          trayectoria: doc.data().trayectoria || "",
          registrado: doc.data().registrado || false,
        }));
        setListaDirectorio(directorioActual);
      }

      if (directorioActual.length === 0) {
        alert("⚠️ El directorio general está vacío. Agrega maestros primero.");
        setCargando(false);
        return;
      }

      const numEmpleadosNuevos = [];
      const CHUNK_SIZE = 490; // Salvavidas de Firebase

      for (let i = 0; i < directorioActual.length; i += CHUNK_SIZE) {
        const chunk = directorioActual.slice(i, i + CHUNK_SIZE);
        const batch = db.batch();

        chunk.forEach((maestro) => {
          const idLimpio = String(maestro.id).trim();
          const docIdUnico = `${eventoSeleccionado.id}_${idLimpio}`;
          const preAsisRef = db.collection("pre_asistencias").doc(docIdUnico);

          batch.set(preAsisRef, {
            eventoId: eventoSeleccionado.id,
            numEmpleado: idLimpio,
            nombreMaestro: maestro.nombreCompleto,
            fechaRegistro: firebase.firestore.FieldValue.serverTimestamp(),
          });
          numEmpleadosNuevos.push(idLimpio);
        });
        await batch.commit(); // Subimos el bloque actual y pasamos al siguiente
      }

      setPreRegistradosEvento((prev) => [
        ...new Set([...(prev || []), ...numEmpleadosNuevos]),
      ]);
      alert(
        `✅ Carga masiva exitosa. Se registraron ${directorioActual.length} maestros en el evento.`,
      );
    } catch (error) {
      console.error(error);
      alert("❌ Error al cargar la lista de maestros.");
    }
    setCargando(false);
  };

  // === NUEVO: DESCARGAR HISTÓRICO DIRECTO (ADMIN) BLINDADO ===
  const descargarHistoricoAdmin = async (evento) => {
    setCargando(true);
    try {
      // 1. SEGURO: Si el directorio está vacío en memoria, lo descargamos de emergencia
      let directorioActual = listaDirectorio;
      if (directorioActual.length === 0) {
        const dirSnap = await db.collection("directorio_fime").get();
        directorioActual = dirSnap.docs.map((doc) => ({
          id: doc.id,
          nombreCompleto: doc.data().nombreCompleto || "",
        }));
        setListaDirectorio(directorioActual);
      }

      // Traemos pre-asistencias
      const preSnap = await db
        .collection("pre_asistencias")
        .where("eventoId", "==", evento.id)
        .get();
      const preIds = preSnap.docs.map((doc) =>
        String(doc.data().numEmpleado).trim(),
      );

      // Traemos asistencias finales
      const asisSnap = await db
        .collection("asistencias")
        .where("eventoId", "==", evento.id)
        .get();
      const asisDict = {};
      asisSnap.docs.forEach((doc) => {
        const data = doc.data();
        if (data.numEmpleado)
          asisDict[String(data.numEmpleado).trim()] = (
            data.diasAsistidos || [1]
          ).map(Number);
      });

      const numDias = calcularDiasEvento(
        evento.fecha,
        evento.fechaFin,
        evento.esMultiDia,
        evento.diasSeleccionados,
      );

      // Usamos directorioActual que ya está blindado
      const maestrosAExportar = directorioActual.filter((m) =>
        evento.tipo === "interno" ? preIds.includes(String(m.id).trim()) : true,
      );

      const datosExportar = maestrosAExportar.map((m) => {
        const idLimpio = String(m.id || "").trim();
        const fila = {
          "NO. EMPLEADO": idLimpio,
          "NOMBRE DEL DOCENTE": m.nombreCompleto || "",
        };
        if (evento.tipo !== "interno")
          fila["PRE-ASISTENCIA"] = preIds.includes(idLimpio) ? "SI" : "NO";
        for (let i = 1; i <= numDias; i++) {
          const nombreColumna = obtenerFechaFormateada(
            evento.fecha,
            i - 1,
            evento.diasSeleccionados,
          ).toUpperCase();
          fila[nombreColumna] = asisDict[idLimpio]?.includes(i) ? "SI" : "NO";
        }
        return fila;
      });

      const nombreSeguro = String(evento.titulo || "Evento")
        .replace(/[\\/:*?"<>|]/g, "_")
        .trim();
      const worksheet = XLSX.utils.json_to_sheet(datosExportar);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Historial");
      XLSX.writeFile(workbook, `Historial_${nombreSeguro}.xlsx`);
    } catch (err) {
      console.error(err);
      alert("❌ Error al descargar el archivo histórico.");
    }
    setCargando(false);
  };

  const exportarLista = (formato) => {
    if (!eventoSeleccionado) return;

    const numDias = calcularDiasEvento(
      eventoSeleccionado.fecha,
      eventoSeleccionado.fechaFin,
      eventoSeleccionado.esMultiDia,
        eventoSeleccionado.diasSeleccionados,
    );

    const maestrosAExportar = maestrosFiltradosAsistencia.filter((maestro) =>
      eventoSeleccionado.tipo === "interno"
        ? preRegistradosEvento.includes(String(maestro.id).trim())
        : true,
    );

    const datosExportar = maestrosAExportar.map((m) => {
      const idLimpio = String(m.id || "").trim();
      const fila = {
        "NO. EMPLEADO": idLimpio,
        "NOMBRE DEL DOCENTE": m.nombreCompleto || "",
      };

      if (eventoSeleccionado.tipo !== "interno") {
        fila["PRE-ASISTENCIA"] = preRegistradosEvento.includes(idLimpio)
          ? "SI"
          : "NO";
      }

      for (let i = 1; i <= numDias; i++) {
        const asistio = asistentesFinalesEvento[idLimpio]?.includes(i);
        const nombreColumna = obtenerFechaFormateada(
          eventoSeleccionado.fecha,
          i - 1,
          eventoSeleccionado.diasSeleccionados,
        ).toUpperCase();
        fila[nombreColumna] = asistio ? "SI" : "NO";
      }

      return fila;
    });

    const nombreSeguro = String(eventoSeleccionado.titulo || "Evento")
      .replace(/[\\/:*?"<>|]/g, "_")
      .trim();

    if (formato === "xlsx") {
      const worksheet = XLSX.utils.json_to_sheet(datosExportar);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "Asistencias");
      XLSX.writeFile(workbook, `Asistencias_${nombreSeguro}.xlsx`);
    } else if (formato === "pdf") {
      const doc = new window.jspdf.jsPDF();
      doc.text(`Reporte de Asistencias: ${eventoSeleccionado.titulo}`, 14, 15);

      const encabezadosPDF = ["NO. EMPLEADO", "NOMBRE DEL DOCENTE"];
      if (eventoSeleccionado.tipo !== "interno")
        encabezadosPDF.push("PRE-ASISTENCIA");
      for (let i = 1; i <= numDias; i++)
        encabezadosPDF.push(
          obtenerFechaFormateada(eventoSeleccionado.fecha, i - 1, eventoSeleccionado.diasSeleccionados).toUpperCase(),
        );

      const cuerpoPDF = datosExportar.map((d) => {
        const filaDoc = [d["NO. EMPLEADO"], d["NOMBRE DEL DOCENTE"]];
        if (eventoSeleccionado.tipo !== "interno")
          filaDoc.push(d["PRE-ASISTENCIA"]);
        for (let i = 1; i <= numDias; i++)
          filaDoc.push(
            d[
            obtenerFechaFormateada(
              eventoSeleccionado.fecha,
              i - 1,
              eventoSeleccionado.diasSeleccionados,
            ).toUpperCase()
            ],
          );
        return filaDoc;
      });

      doc.autoTable({
        head: [encabezadosPDF],
        body: cuerpoPDF,
        startY: 25,
      });
      doc.save(`Asistencias_${nombreSeguro}.pdf`);
    }

    // Cierra el menú automáticamente al terminar
    setMenuDescargaAbierto(false);
  };

  const procesarArchivoLista = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) {
      alert(
        "⚠️ Formato no válido. Sube un archivo Excel (.xlsx, .xls) o CSV (.csv).",
      );
      e.target.value = null;
      return;
    }

    setCargando(true);
    const reader = new FileReader();
    reader.onerror = () => {
      alert("❌ No se pudo leer el archivo seleccionado.");
      setCargando(false);
      e.target.value = null;
    };

    reader.onload = async (evt) => {
      try {
        const data = new Uint8Array(evt.target.result);
        const wb = XLSX.read(data, { type: "array" });
        const wsname = wb.SheetNames[0];

        const filas = XLSX.utils.sheet_to_json(wb.Sheets[wsname], {
          header: 1,
        });
        let agregados = 0;
        const numEmpleadosNuevos = [];

        const normalizar = (texto) =>
          String(texto)
            .toLowerCase()
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .trim();

        let idxFilaTitulos = -1;
        let idxColEmp = -1;
        let idxColNom = -1;

        for (let i = 0; i < Math.min(10, filas.length); i++) {
          const fila = filas[i];
          if (!fila || fila.length === 0) continue;

          idxColEmp = fila.findIndex(
            (celda) =>
              celda &&
              (normalizar(celda).includes("empleado") ||
                normalizar(celda).includes("matricula") ||
                normalizar(celda).includes("emp")),
          );
          idxColNom = fila.findIndex(
            (celda) =>
              celda &&
              (normalizar(celda).includes("nombre") ||
                normalizar(celda).includes("docente") ||
                normalizar(celda).includes("maestro")),
          );

          if (idxColEmp !== -1 && idxColNom !== -1) {
            idxFilaTitulos = i;
            break;
          }
        }

        if (idxFilaTitulos === -1) {
          alert(
            "⚠️ El sistema no pudo encontrar las columnas de 'No. Empleado' y 'Nombre'.",
          );
          setCargando(false);
          e.target.value = null;
          return;
        }

        // CORRECCIÓN: Separamos los datos a subir en un arreglo temporal (filtrando IDs inválidos para Firestore)
        const datosExtraidos = [];
        let omitidosInvalidos = 0;
        for (let i = idxFilaTitulos + 1; i < filas.length; i++) {
          if (!filas[i]) continue;
          const numEmpRaw = filas[i][idxColEmp];
          const nombreRaw = filas[i][idxColNom];

          if (
            numEmpRaw !== undefined &&
            numEmpRaw !== null &&
            String(numEmpRaw).trim() !== ""
          ) {
            const numEmpStr = String(numEmpRaw).trim();
            if (numEmpStr.includes("/") || numEmpStr === "." || numEmpStr === "..") {
              omitidosInvalidos++;
              continue;
            }
            datosExtraidos.push({
              numEmpStr,
              nombreDocente: nombreRaw
                ? String(nombreRaw).trim()
                : "SIN NOMBRE",
            });
          }
        }

        if (datosExtraidos.length === 0) {
          alert("⚠️ No se encontraron registros con un número de empleado válido en el archivo.");
          setCargando(false);
          e.target.value = null;
          return;
        }

        // CORRECCIÓN: Procesamos en Lotes (Batches) de 240 para no romper el límite de Firebase
        const CHUNK_SIZE = 240;
        for (let i = 0; i < datosExtraidos.length; i += CHUNK_SIZE) {
          const chunk = datosExtraidos.slice(i, i + CHUNK_SIZE);
          const batch = db.batch();

          chunk.forEach(({ numEmpStr, nombreDocente }) => {
            const docRef = db.collection("directorio_fime").doc(numEmpStr);
            batch.set(
              docRef,
              { nombreCompleto: nombreDocente, registrado: true },
              { merge: true },
            );

            if (eventoSeleccionado) {
              const docIdUnico = `${eventoSeleccionado.id}_${numEmpStr}`;
              const preAsisRef = db
                .collection("pre_asistencias")
                .doc(docIdUnico);
              batch.set(preAsisRef, {
                eventoId: eventoSeleccionado.id,
                numEmpleado: numEmpStr,
                nombreMaestro: nombreDocente,
                fechaRegistro: firebase.firestore.FieldValue.serverTimestamp(),
              });
              numEmpleadosNuevos.push(numEmpStr);
            }
            agregados++;
          });
          await batch.commit(); // Subimos el lote actual
        }

        if (eventoSeleccionado) {
          setPreRegistradosEvento((prev) => [
            ...new Set([...(prev || []), ...numEmpleadosNuevos]),
          ]);
        }

        alert(
          omitidosInvalidos > 0
            ? `✅ Carga exitosa. Se registraron ${agregados} maestros (${omitidosInvalidos} filas omitidas por tener ID inválido como "/" o "N/A").`
            : `✅ Carga exitosa. Se detectaron y registraron ${agregados} maestros.`,
        );
        obtenerMaestros();
      } catch (error) {
        console.error(error);
        alert("❌ Error al procesar el archivo Excel.");
      } finally {
        setCargando(false);
        e.target.value = null;
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const eliminarExcelCargado = async () => {
    const confirmacion = window.confirm(
      "⚠️ ¿Estás seguro de eliminar a todos los invitados de este evento? Esta acción vaciará la lista permanentemente.",
    );
    if (!confirmacion) return;

    setCargando(true);
    try {
      const snapshotPre = await db
        .collection("pre_asistencias")
        .where("eventoId", "==", eventoSeleccionado.id)
        .get();

      if (!snapshotPre.empty) {
        const CHUNK_SIZE = 490;
        for (let i = 0; i < snapshotPre.docs.length; i += CHUNK_SIZE) {
          const chunk = snapshotPre.docs.slice(i, i + CHUNK_SIZE);
          const batch = db.batch();

          chunk.forEach((doc) => {
            batch.delete(doc.ref);
          });
          await batch.commit();
        }
      }

      const coleccionEvento =
        eventoSeleccionado.tipo === "interno" ? "eventos_internos_fime" : "eventos_fime";
      await db.collection(coleccionEvento).doc(eventoSeleccionado.id).set(
        { coloresMaestros: {} },
        { merge: true },
      );
      setEventoSeleccionado((prev) =>
        prev ? { ...prev, coloresMaestros: {} } : prev,
      );

      // Vaciamos la memoria visual al instante
      setPreRegistradosEvento([]);
      alert("🗑️ Lista de invitados eliminada correctamente.");
    } catch (error) {
      console.error(error);
      alert("❌ Error al eliminar el archivo.");
    }
    setCargando(false);
  };

  // ==========================================
  // FILTROS DE BÚSQUEDA EN TIEMPO REAL
  // ==========================================
  const maestrosFiltradosGeneral = listaDirectorio.filter(
    (m) =>
      String(m.nombreCompleto || "")
        .toLowerCase()
        .includes(busquedaMaestros.toLowerCase()) ||
      String(m.id || "")
        .toLowerCase()
        .includes(busquedaMaestros.toLowerCase()),
  );

  const maestrosFiltradosAsistencia = listaDirectorio.filter(
    (m) =>
      String(m.nombreCompleto || "")
        .toLowerCase()
        .includes(busquedaAsistencias.toLowerCase()) ||
      String(m.id || "")
        .toLowerCase()
        .includes(busquedaAsistencias.toLowerCase()),
  );

  // ==============================================================
  // PANTALLAS DE INICIO (PANTALLA COMPLETA, SIN MENÚ)
  // ==============================================================
  if (
    pantallaActual === "validacion" ||
    pantallaActual === "registro" ||
    pantallaActual === "confirmar_asistencia"
  ) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-4">
        {pantallaActual === "validacion" && (
          <div className="bg-white p-8 rounded-xl shadow-lg w-full max-w-md border-t-8 border-fime-main relative">
            {qrEventoId && (
              <div className="absolute -top-4 right-0 left-0 mx-auto w-max bg-yellow-400 text-yellow-900 text-xs font-bold px-3 py-1 rounded-full shadow">
                Mode:Asistencia Rápida ⚡
              </div>
            )}
            <div className="text-center mb-8">
              <div className="w-20 h-20 bg-fime-light rounded-full mx-auto mb-4 border-2 border-fime-main flex items-center justify-center">
                <span className="text-fime-main font-bold text-2xl">FIME</span>
              </div>
              <h2 className="text-2xl font-extrabold text-gray-800">Asistfy</h2>
              <p className="text-gray-500 text-sm mt-1 font-medium">
                Coordinación de Mecánica y Eléctrica
              </p>
            </div>

            <form onSubmit={manejarValidacion} className="space-y-5">
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  Clave de Acceso
                </label>
                <div className="relative w-full">
                  <input
                    type={mostrarPassword ? "text" : "password"}
                    value={numEmpleado}
                    onChange={(e) => setNumEmpleado(e.target.value)}
                    placeholder="Ingresa tu clave"
                    className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-fime-main pr-12"
                    required
                    disabled={cargando}
                  />
                  <button
                    type="button"
                    onClick={() => setMostrarPassword(!mostrarPassword)}
                    disabled={cargando}
                    className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-500 hover:text-gray-700 text-xl focus:outline-none"
                  >
                    {mostrarPassword ? "🙈" : "👁️"}
                  </button>
                </div>
              </div>
              {error && (
                <div className="bg-red-50 border-l-4 border-red-500 p-3 rounded">
                  <p className="text-red-700 text-sm font-semibold">{error}</p>
                </div>
              )}
              <button
                type="submit"
                disabled={cargando}
                className="w-full bg-fime-main text-white py-3 px-4 rounded-lg font-bold hover:bg-fime-dark transition-all flex justify-center items-center"
              >
                {cargando ? "Consultando..." : "Verificar Identidad"}
              </button>
            </form>
          </div>
        )}

        {pantallaActual === "registro" && (
          <div
            className={`bg-white p-8 rounded-xl shadow-lg w-full max-w-md text-center border-t-8 ${themeBorder}`}
          >
            <div
              className={`w-16 h-16 ${themeLightBg} ${themeText} rounded-full mx-auto mb-4 flex items-center justify-center text-3xl`}
            >
              ✓
            </div>
            <h2 className="text-2xl font-bold text-gray-800 mb-2">
              ¡Bienvenid{esAdmin ? "a" : "o"}!
            </h2>
            <p className="text-gray-800 font-bold mb-1">{nombreMaestro}</p>

            {esAdmin ? (
              <p className="text-sky-600 text-sm font-bold mb-6 mt-2">
                🛡️ Modo Administrador Activado
              </p>
            ) : (
              <p className="text-gray-600 text-sm mb-6">
                Identidad confirmada en el directorio FIME.
              </p>
            )}

            <button
              onClick={() => navegarA(esAdmin ? "admin_eventos" : "eventos")}
              className={`w-full ${themeBg} text-white py-3 px-4 rounded-lg font-bold ${themeHover} transition-all`}
            >
              Entrar al Sistema
            </button>
          </div>
        )}

        {pantallaActual === "confirmar_asistencia" && (
          <div className="bg-white p-8 rounded-xl shadow-lg w-full max-w-md text-center border-t-8 border-green-500 transform transition-all">
            {!confirmacionExitosa ? (
              <>
                <div className="w-20 h-20 bg-green-100 text-green-600 rounded-full mx-auto mb-5 border-4 border-white flex items-center justify-center shadow-inner text-4xl">
                  👋
                </div>
                <h2 className="text-2xl font-extrabold text-gray-800 mb-1">
                  ¡Hola de nuevo!
                </h2>
                <p className="text-gray-800 font-bold mb-6">{nombreMaestro}</p>
                <p className="text-gray-500 text-sm mb-8 font-medium">
                  Estás a un paso de confirmar tu asistencia en sala para el
                  evento.
                </p>

                <button
                  onClick={registrarAsistenciaFinal}
                  disabled={cargando}
                  className="w-full bg-green-600 text-white py-4 px-4 rounded-xl font-bold hover:bg-green-700 transition-all shadow-md flex justify-center items-center gap-2 text-lg"
                >
                  {cargando ? "Registrando firma..." : "Confirmar Asistencia"}
                </button>
                <button
                  onClick={cerrarSesion}
                  className="mt-4 text-gray-400 text-sm font-bold hover:text-gray-600"
                >
                  Cancelar y Salir
                </button>
              </>
            ) : (
              <div className="animate-bounce-short">
                <div className="w-20 h-20 bg-fime-light text-fime-main rounded-full mx-auto mb-5 border-4 border-white flex items-center justify-center shadow-inner text-4xl">
                  🎉
                </div>
                <h2 className="text-2xl font-extrabold text-gray-800 mb-2">
                  ¡Confirmación Exitosa!
                </h2>
                <p className="text-gray-600 mb-6 font-medium leading-relaxed">
                  Gracias por asistir al evento. Que lo disfrutes.
                </p>
                <p className="text-fime-main text-xs font-bold animate-pulse">
                  Cerrando sesión de forma segura...
                </p>
              </div>
            )}
          </div>
        )}

        {/* NUEVO MODAL: ASISTENCIA DUPLICADA */}
        {modalYaRegistrado.visible && (
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
            <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center border-t-4 border-amber-500 transform scale-100 transition-all">
              <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-amber-100 mb-4 shadow-inner text-3xl">
                ⚠️
              </div>
              <h3 className="text-xl font-black text-gray-900 mb-2">
                Asistencia Duplicada
              </h3>
              <p className="text-sm text-gray-600 mb-5 font-medium">
                Ya habías registrado tu asistencia para este día previamente.
              </p>

              <div className="bg-gray-50 rounded-xl p-4 mb-6 text-left border border-gray-200 shadow-inner">
                <p className="text-sm text-gray-700 mb-2">
                  📅 <strong>Día del evento:</strong> Día{" "}
                  {modalYaRegistrado.dia}
                </p>
                <p className="text-sm text-gray-700 mb-2">
                  📆 <strong>Fecha:</strong> {modalYaRegistrado.fecha}
                </p>
                <p className="text-sm text-gray-700">
                  ⏰ <strong>Hora de registro:</strong> {modalYaRegistrado.hora}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  setModalYaRegistrado({
                    visible: false,
                    dia: "",
                    fecha: "",
                    hora: "",
                  });
                  // Limpiamos la URL y la sesión para dejar listo el dispositivo
                  window.history.replaceState(
                    {},
                    document.title,
                    window.location.pathname,
                  );
                  setQrEventoId(null);
                  cerrarSesion();
                }}
                className="w-full inline-flex justify-center rounded-xl border border-transparent bg-amber-500 px-4 py-3 text-sm font-bold text-white hover:bg-amber-600 shadow-md transition-colors"
              >
                Entendido
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ==============================================================
  // PANTALLAS CON MENÚ LATERAL (SISTEMA INTERNO)
  // ==============================================================
  return (
    <div className="flex h-[100dvh] w-full bg-gray-100 overflow-hidden relative overscroll-none">
      {menuAbierto && (
        <div
          className="fixed inset-0 bg-black/50 z-30 md:hidden"
          onClick={() => setMenuAbierto(false)}
        ></div>
      )}

      <aside
        className={`fixed md:relative z-40 h-full w-64 ${themeDarkBg} text-white flex flex-col shadow-xl flex-shrink-0 transition-transform duration-300 ease-in-out ${menuAbierto ? "translate-x-0" : "-translate-x-full"} md:translate-x-0`}
      >
        <div className="p-6 border-b border-white/10 flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div
              className={`w-10 h-10 bg-white rounded-full flex items-center justify-center ${themeTextColor} font-bold`}
            >
              A
            </div>
            <span className="font-bold text-lg tracking-wide">Asistfy</span>
          </div>
        </div>

        <div className="p-6 text-center border-b border-white/10 relative">
          {esAdmin && <div className="absolute top-4 right-4 text-xl">🛡️</div>}
          <div className="relative inline-block w-full">
            <button
              onClick={() => setMostrarMenuColor(!mostrarMenuColor)}
              className={`w-20 h-20 ${themeBg} hover:opacity-80 transition-opacity rounded-full mx-auto mb-3 border-4 border-white/20 flex items-center justify-center text-2xl font-bold shadow-lg text-white cursor-pointer`}
            >
              {nombreMaestro ? nombreMaestro.charAt(0) : "U"}
            </button>
            {mostrarMenuColor && (
              <div className="absolute top-16 left-1/2 transform -translate-x-1/2 mt-4 p-2 bg-white rounded-lg shadow-xl border flex flex-wrap justify-center w-40 gap-2 z-50">
                {coloresDisponibles.map((color) => (
                  <button
                    key={color}
                    onClick={() => {
                      setColorTema(color);
                      if (esAdmin) {
                        db.collection("tema").doc("admin").set({ color }).catch((err) => {
                          console.error("No se pudo guardar el color:", err);
                          alert("⚠️ No se pudo guardar el color para los usuarios. Revisa las reglas de Firestore.");
                        });
                      }
                      if (!esAdmin && numEmpleado) {
                        db.collection("directorio_fime")
                          .doc(String(numEmpleado).trim())
                          .update({ colorTema: color })
                          .catch((err) =>
                            console.error("No se pudo guardar el color:", err),
                          );
                      }
                      setMostrarMenuColor(false);
                    }}
                    className={`w-6 h-6 rounded-full ${color} border border-gray-300 hover:scale-110 transition shadow-sm`}
                  />
                ))}
              </div>
            )}
          </div>
          <p className="font-semibold text-sm truncate px-2 mt-2">
            {nombreMaestro}
          </p>
          <p className="text-xs text-white/60 mt-1">
            {esAdmin ? "Coordinación" : `No. Emp: ${numEmpleado}`}
          </p>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:bg-white/20 hover:[&::-webkit-scrollbar-thumb]:bg-white/40 [&::-webkit-scrollbar-thumb]:rounded-full [scrollbar-width:thin] [scrollbar-color:rgba(255,255,255,0.2)_transparent]">
          {esAdmin ? (
            <>
              <div className="pt-2 pb-1">
                <p className="text-xs font-bold text-white/40 uppercase tracking-wider px-4">
                  Administración
                </p>
              </div>
              <button
                onClick={() => navegarA("admin_eventos")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "admin_eventos" || (pantallaActual === "admin_asistencia_evento" && eventoSeleccionado?.tipo !== "interno" && !esEventoCaducado(eventoSeleccionado)) ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>📅 Eventos Públicos</span>
              </button>
              {/* NUEVO BOTÓN: EVENTOS INTERNOS */}
              <button
                onClick={() => navegarA("admin_eventos_internos")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "admin_eventos_internos" || (pantallaActual === "admin_asistencia_evento" && eventoSeleccionado?.tipo === "interno" && !esEventoCaducado(eventoSeleccionado)) ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>📅 Eventos Internos (Admin)</span>
              </button>
              <button
                onClick={() => navegarA("eventos_recientes")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "eventos_recientes" || (pantallaActual === "admin_asistencia_evento" && esEventoCaducado(eventoSeleccionado)) ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>🕒 Historial / Recientes</span>
              </button>
              <button
                onClick={() => navegarA("admin_maestros")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "admin_maestros" ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>📋 Lista Maestros Registro</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => navegarA("eventos")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "eventos" || pantallaActual === "detalle_evento" ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>📅 Inicio / Eventos</span>
              </button>
              <button
                onClick={() => navegarA("mis_eventos")}
                className={`w-full text-left px-4 py-3 rounded-lg transition-colors font-medium flex items-center space-x-3 ${pantallaActual === "mis_eventos" ? `${themeBg} text-white` : "hover:bg-white/10 text-white/80"}`}
              >
                <span>🎟 Mis Registros</span>
              </button>
            </>
          )}
        </nav>

        <div className="p-4 border-t border-white/10">
          <button
            onClick={cerrarSesion}
            className="w-full bg-red-600/80 hover:bg-red-600 text-white py-2 rounded-lg text-sm font-bold transition-colors"
          >
            Cerrar Sesión
          </button>
        </div>
      </aside>

      <main 
        className="flex-1 overflow-y-auto overflow-x-hidden flex flex-col bg-gray-50 relative"
        style={{ WebkitOverflowScrolling: 'touch' }}
      >
        <header className="md:hidden bg-white shadow-sm p-4 flex items-center justify-between shrink-0">
          <div className="flex items-center space-x-2">
            <div
              className={`w-8 h-8 ${themeBg} rounded-full flex items-center justify-center text-white font-bold text-xs`}
            >
              A
            </div>
            <span className="font-bold text-gray-800">Asistfy</span>
          </div>
          <button
            onClick={() => setMenuAbierto(true)}
            className={`text-gray-600 hover:${themeText} focus:outline-none`}
          >
            <svg
              className="w-7 h-7"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M4 6h16M4 12h16M4 18h16"
              ></path>
            </svg>
          </button>
        </header>

        <div className="p-6 md:p-8 flex-1 flex flex-col">
          {(pantallaActual === "admin_eventos" ||
            pantallaActual === "admin_eventos_internos") &&
            esAdmin && (
              <div>
                <div className="flex justify-between items-center mb-6">
                  <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                    {pantallaActual === "admin_eventos"
                      ? "Eventos Públicos"
                      : "Eventos Internos (Administrativos)"}
                  </h2>
                  <button
                    onClick={() => {
                      setEditandoEventoId(null);
                      setFormEvento({
                        titulo: "",
                        descripcion: "",
                        fecha: "",
                        fechaFin: "", // Agregado
                        hora: "",
                        horaFin: "", // Agregado
                        esMultiDia: false, // Agregado
                        portada:
                          "https://images.unsplash.com/photo-1517245386807-bb43f82c33c4?auto=format&fit=crop&w=600&q=80",
                        tipo:
                          pantallaActual === "admin_eventos"
                            ? "publico"
                            : "interno",
                      });
                      navegarA("registrar_evento");
                    }}
                    className={`${themeBg} text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:opacity-90`}
                  >
                    ➕ Nuevo Evento
                  </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {(pantallaActual === "admin_eventos"
                    ? listaEventos
                    : listaEventosInternos
                  )
                    .filter((evento) => !esEventoCaducado(evento))
                    .map((evento) => (
                      <div
                        key={evento.id}
                        className="bg-white rounded-xl shadow-md overflow-hidden flex flex-col border border-gray-100"
                      >
                        <div className="h-40 bg-gray-200 relative overflow-hidden">
                          <img
                            src={evento.portada}
                            alt={evento.titulo}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-5 flex-1 flex flex-col justify-between">
                          <div>
                            {evento.tipo === "interno" && (
                              <span
                                className={`${colorTema} text-white text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mb-1`}
                              >
                                🔒 INTERNO
                              </span>
                            )}
                            <h3 className="text-lg font-bold text-gray-800">
                              {evento.titulo}
                            </h3>
                            <p className="text-gray-500 text-xs mt-1">
                              📅 {evento.fecha}{" "}
                              {evento.esMultiDia && evento.fechaFin && obtenerListaDias(evento.diasSeleccionados).length === 0
                                ? `al ${evento.fechaFin}`
                                : textoDiasExtra(evento)}{" "}
                              • {evento.hora || "Por definir"}{" "}
                              {evento.horaFin ? `- ${evento.horaFin}` : ""}
                            </p>
                            <p className="text-gray-600 text-sm mt-2 line-clamp-2">
                              {evento.descripcion}
                            </p>
                          </div>

                          <div className="mt-5 pt-3 border-t border-gray-100 flex flex-wrap justify-between items-center gap-2">
                            <button
                              onClick={() => abrirAsistenciasAdmin(evento)}
                              className="text-sky-600 text-sm font-bold hover:underline whitespace-nowrap"
                            >
                              Ver Asistencias →
                            </button>
                            <div className="flex gap-2">
                              <button
                                onClick={() => abrirModalQR(evento)}
                                disabled={
                                  evento.tipo === "interno" &&
                                  esEventoFuturo(evento.fecha)
                                }
                                className={`text-xs font-bold py-1.5 px-3 rounded-lg transition-colors flex items-center gap-1 ${evento.tipo === "interno" && esEventoFuturo(evento.fecha) ? "bg-gray-300 text-gray-500 cursor-not-allowed" : "bg-black hover:bg-gray-800 text-white"}`}
                                title={
                                  evento.tipo === "interno" &&
                                    esEventoFuturo(evento.fecha)
                                    ? "El QR se habilitará el día del evento"
                                    : "Mostrar QR de Asistencia"
                                }
                              >
                                📱 QR
                              </button>
                              <button
                                onClick={() => prepararEdicionEvento(evento)}
                                className="bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-bold py-1.5 px-3 rounded-lg transition-colors"
                              >
                                ✏️ Editar
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}

                  {(pantallaActual === "admin_eventos"
                    ? listaEventos
                    : listaEventosInternos
                  ).filter((evento) => !esEventoCaducado(evento)).length === 0 && (
                      <div className="col-span-full bg-white rounded-xl shadow-sm border border-gray-200 p-12 text-center text-gray-500">
                        <p className="font-medium text-lg">
                          No hay eventos activos en esta sección.
                        </p>
                      </div>
                    )}
                </div>

                {mostrarModalQR && (
                  <div
                    className="fixed inset-0 bg-black/80 z-50 flex items-center justify-center p-4 backdrop-blur-sm"
                    onClick={() => setMostrarModalQR(false)}
                  >
                    <div
                      className="bg-white rounded-2xl shadow-2xl p-8 text-center max-w-sm w-full"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <h3 className="text-2xl font-extrabold text-gray-800 mb-2">
                        Acceso Rápido
                      </h3>
                      <p className="text-gray-500 text-sm mb-6">
                        Pide a los maestros escanear este código en la puerta
                        para confirmar asistencia.
                      </p>

                      <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 inline-block mb-6 shadow-inner">
                        <img
                          src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(linkQRDinamico)}`}
                          alt="Código QR Asistencia"
                          className="w-48 h-48 mx-auto"
                        />
                      </div>

                      <div className="bg-sky-50 text-sky-800 text-xs p-3 rounded-lg mb-6 break-all font-mono shadow-sm">
                        {linkQRDinamico}
                      </div>

                      <button
                        onClick={() => setMostrarModalQR(false)}
                        className="w-full bg-gray-800 text-white py-3 rounded-xl font-bold hover:bg-black transition-all shadow-md"
                      >
                        Cerrar
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

          {pantallaActual === "admin_asistencia_evento" &&
            esAdmin &&
            eventoSeleccionado && (
              <div className="flex flex-col h-full">
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <button
                      onClick={() =>
                        navegarA(
                          esEventoCaducado(eventoSeleccionado)
                            ? "eventos_recientes"
                            : eventoSeleccionado?.tipo === "interno"
                              ? "admin_eventos_internos"
                              : "admin_eventos",
                        )
                      }
                      className="text-gray-500 hover:text-gray-700 font-medium text-sm transition-colors"
                    >
                      ← Regresar
                    </button>
                    <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                      {eventoSeleccionado?.titulo}
                    </h2>
                  </div>
                  {/* BOTÓN DESCARGAR: Se queda solo arriba a la derecha */}
                  <div className="relative">
                    <button
                      onClick={() => setMenuDescargaAbierto(!menuDescargaAbierto)}
                      className="bg-gray-800 text-white px-4 py-2.5 rounded-lg text-sm font-bold shadow-sm flex items-center gap-2"
                    >
                      <span className="text-lg">📥</span> Descargar ▼
                    </button>
                    {menuDescargaAbierto && (
                      <div className="absolute right-0 mt-2 w-48 bg-white border border-gray-200 rounded-lg shadow-xl overflow-hidden z-50">
                        <button onClick={() => exportarLista("xlsx")} className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm font-bold text-green-700">
                          📊 Como Excel (.xlsx)
                        </button>
                        <button onClick={() => exportarLista("pdf")} className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm font-bold text-red-600">
                          📄 Como PDF
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* --- EL SÁNDWICH --- */}
                <div className="bg-white p-3 rounded-xl shadow-sm border border-gray-200 mb-4 flex flex-col gap-3">
                  {/* CAPA 1: BOTONES DE ACCIÓN (Responsivo: Centrado en PC, Dropdown en Móvil) */}
                  {!esEventoCaducado(eventoSeleccionado) && (
                    <div className="relative w-full">
                      {/* --- VISTA MÓVIL: Botón Desplegable --- */}
                      <div className="md:hidden mb-2">
                        <button
                          onClick={() => setMenuAccionesMovil(!menuAccionesMovil)}
                          className="w-full bg-gray-800 text-white px-4 py-3 rounded-lg text-sm font-bold shadow-sm flex items-center justify-between"
                        >
                          <span>⚡ Acciones Rápidas</span>
                          <span>{menuAccionesMovil ? "▲" : "▼"}</span>
                        </button>
                      </div>

                      {/* --- VISTA PC (O Móvil si está desplegado) --- */}
                      <div className={`${menuAccionesMovil ? "flex" : "hidden"} md:flex flex-col md:flex-row flex-wrap justify-center items-center gap-3 bg-gray-50 md:bg-transparent p-3 md:p-0 rounded-lg border md:border-none border-gray-200`}>
                        <button
                          onClick={() => {
                            setErrorModalMaestro("");
                            setMostrarModalAgregarMaestro(true);
                            setMenuAccionesMovil(false);
                          }}
                          className="w-full md:w-auto bg-purple-100 text-purple-700 border border-purple-200 hover:bg-purple-200 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                        >
                          ➕ Maestro Manual
                        </button>

                        {/* NUEVO BOTÓN: Importar Tabla */}
                        <button
                          onClick={() => {
                            setMostrarModalImportarTabla(true);
                            setMenuAccionesMovil(false);
                          }}
                          className="w-full md:w-auto bg-fuchsia-100 text-fuchsia-700 border border-fuchsia-200 hover:bg-fuchsia-200 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                        >
                          📑 Importar Tabla
                        </button>

                        <button
                          onClick={() => {
                            cargarTodosLosMaestrosEventoInterno();
                            setMenuAccionesMovil(false);
                          }}
                          disabled={cargando}
                          className="w-full md:w-auto bg-indigo-100 text-indigo-700 border border-indigo-200 hover:bg-indigo-200 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2"
                        >
                          👥 Cargar Todos
                        </button>

                        <label className="w-full md:w-auto bg-green-100 text-green-700 border border-green-200 hover:bg-green-200 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center cursor-pointer gap-2 m-0">
                          <span>📁 Subir Excel</span>
                          <input type="file" accept=".xlsx, .xls, .csv" onChange={(e) => { procesarArchivoLista(e); setMenuAccionesMovil(false); }} className="hidden" />
                        </label>

                        {preRegistradosEvento && preRegistradosEvento.length > 0 && (
                          <button
                            onClick={() => {
                              eliminarExcelCargado();
                              setMenuAccionesMovil(false);
                            }}
                            disabled={cargando}
                            className="w-full md:w-auto bg-red-50 text-red-600 border border-red-200 hover:bg-red-100 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors flex items-center justify-center gap-2 md:ml-auto"
                          >
                            🗑️ Vaciar
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* CAPA 2: BUSCADOR */}
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                      <span className="text-gray-400">🔍</span>
                    </div>
                    <input
                      type="text"
                      value={busquedaAsistencias}
                      onChange={(e) => setBusquedaAsistencias(e.target.value)}
                      placeholder="Buscar maestro por nombre o número..."
                      className="w-full pl-10 pr-4 py-2.5 bg-gray-50 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-400 focus:bg-white outline-none transition-all text-sm"
                    />
                  </div>
                </div>

                <div className="bg-white rounded-xl shadow-sm border border-gray-200 flex-1 overflow-hidden flex flex-col">
                  {/* VARIABLE QUE CALCULA LOS DÍAS EN VIVO */}
                  {(() => {
                    const numDias = eventoSeleccionado?.fecha
                      ? calcularDiasEvento(
                        eventoSeleccionado.fecha,
                        eventoSeleccionado.fechaFin,
                        eventoSeleccionado.esMultiDia,
        eventoSeleccionado.diasSeleccionados,
                      )
                      : 1;

                    return (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left border-collapse">
                          <thead>
                            <tr className="bg-gray-50 border-b border-gray-200">
                              <th className="p-4 text-sm font-bold text-gray-600">
                                NO. EMPLEADO
                              </th>
                              <th className="p-4 text-sm font-bold text-gray-600">
                                NOMBRE DEL DOCENTE
                              </th>
                              {eventoSeleccionado?.tipo !== "interno" && (
                                <th className="p-4 text-sm font-bold text-gray-600 text-center">
                                  PRE-ASISTENCIA
                                </th>
                              )}
                              {[...Array(numDias)].map((_, index) => (
                                <th
                                  key={index}
                                  className="p-4 text-sm font-bold text-gray-600 text-center"
                                >
                                  {obtenerFechaFormateada(
                                    eventoSeleccionado.fecha,
                                    index,
                                    eventoSeleccionado.diasSeleccionados,
                                  ).toUpperCase()}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                            {maestrosFiltradosAsistencia
                              .filter((maestro) =>
                                eventoSeleccionado?.tipo === "interno"
                                  ? (preRegistradosEvento || []).some(
                                    (idPre) =>
                                      String(idPre).trim() ===
                                      String(maestro.id).trim(),
                                  )
                                  : true,
                              )
                              .map((maestro) => {
                                const idMaestroLimpio = String(maestro.id).trim();
                                const colorClaseTabla =
                                  eventoSeleccionado?.coloresMaestros?.[idMaestroLimpio];
                                const colorHexFila = colorClaseTabla
                                  ? mapaHexTablas[colorClaseTabla]
                                  : null;

                                return (
                                  <tr
                                    key={maestro.id}
                                    className="hover:bg-gray-50 transition-colors"
                                    style={
                                      colorHexFila
                                        ? {
                                            backgroundColor: `${colorHexFila}12`,
                                            outline: `2px solid ${colorHexFila}`,
                                            outlineOffset: "-2px",
                                          }
                                        : undefined
                                    }
                                  >
                                    <td
                                      className="p-4 text-sm font-semibold text-gray-700"
                                      style={
                                        colorHexFila
                                          ? { borderLeft: `6px solid ${colorHexFila}` }
                                          : undefined
                                      }
                                    >
                                      {maestro.id}
                                    </td>
                                    <td className="p-4 text-sm text-gray-800 font-medium">
                                      {maestro.nombreCompleto}
                                    </td>
                                    {eventoSeleccionado?.tipo !== "interno" && (
                                      <td className="p-4 text-center text-xl">
                                        {preRegistradosEvento.includes(idMaestroLimpio)
                                          ? "✅"
                                          : "❗"}
                                      </td>
                                    )}
                                    {[...Array(numDias)].map((_, index) => {
                                      const diaColumna = index + 1;
                                      const asistioEseDia =
                                        asistentesFinalesEvento[
                                          idMaestroLimpio
                                        ]?.includes(diaColumna);

                                      return (
                                        <td
                                          key={index}
                                          className="p-4 text-center text-xl bg-gray-50/30 border-l border-gray-100"
                                        >
                                          <button
                                            onClick={(e) => {
                                              e.preventDefault();
                                              if (
                                                !esEventoCaducado(
                                                  eventoSeleccionado,
                                                )
                                              ) {
                                                toggleAsistenciaManual(
                                                  maestro,
                                                  diaColumna,
                                                );
                                              }
                                            }}
                                            className={`w-full h-full py-2 flex items-center justify-center focus:outline-none select-none ${esEventoCaducado(eventoSeleccionado) ? "cursor-default opacity-80" : "hover:scale-125 transition-transform cursor-pointer"}`}
                                            title={
                                              esEventoCaducado(eventoSeleccionado)
                                                ? "Archivo Histórico (Solo lectura)"
                                                : asistioEseDia
                                                  ? "Quitar asistencia"
                                                  : "Marcar asistencia"
                                            }
                                          >
                                            {asistioEseDia ? "✅" : "❗"}
                                          </button>
                                        </td>
                                      );
                                    })}
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </div>
              </div>
            )}

          {mostrarModalAgregarMaestro && (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
              <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-7 transform transition-all">
                <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-purple-100 mb-3 shadow-inner">
                  <span className="text-2xl">➕</span>
                </div>
                <h3 className="text-xl font-extrabold text-gray-800 mb-4 text-center">
                  Agregar Maestro
                </h3>
                
                {errorModalMaestro && (
                  <div className="mb-4 bg-red-50 border-l-4 border-red-500 p-3 rounded-r-lg text-sm text-red-700 font-medium animate-in slide-in-from-top-2">
                    {errorModalMaestro}
                  </div>
                )}

                <form onSubmit={agregarMaestroManualEvento} className="space-y-5">
                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">
                      No. Empleado
                    </label>
                    <input
                      type="text"
                      value={formNuevoMaestro.id}
                      onChange={(e) => {
                        setErrorModalMaestro(""); // Oculta el error al escribir
                        setFormNuevoMaestro({
                          ...formNuevoMaestro,
                          id: e.target.value,
                        });
                      }}
                      className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-purple-400 outline-none transition-all font-semibold text-gray-700"
                      placeholder="Ej. 123456"
                      required
                      autoFocus
                    />
                    <p className="text-xs text-gray-500 mt-2">
                      El sistema buscará su nombre automáticamente.
                    </p>
                  </div>
                  <div className="flex gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => setMostrarModalAgregarMaestro(false)}
                      className="flex-1 bg-gray-200 text-gray-700 py-2 rounded-lg font-bold hover:bg-gray-300 transition-colors"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={cargando}
                      className="flex-1 bg-purple-600 text-white py-2 rounded-lg font-bold hover:bg-purple-700 transition-colors"
                    >
                      {cargando ? "Guardando..." : "Guardar"}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* === MODAL BONITO: IMPORTAR TABLA AL EVENTO === */}
          {mostrarModalImportarTabla && (
            <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
              <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-7 transform transition-all flex flex-col max-h-[90vh]">
                <div className="flex justify-between items-center mb-5 border-b border-gray-100 pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-fuchsia-100 rounded-full flex items-center justify-center text-xl">📑</div>
                    <h3 className="text-xl font-extrabold text-gray-800">Importar Tabla</h3>
                  </div>
                  <button onClick={() => setMostrarModalImportarTabla(false)} className="text-gray-400 hover:text-gray-600 text-2xl font-bold">&times;</button>
                </div>

                <div className="overflow-y-auto flex-1 pr-2 space-y-3 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-gray-100 [&::-webkit-scrollbar-thumb]:bg-gray-300">
                  {listaDeTablasPersonalizadas.length === 0 ? (
                    <div className="text-center py-8 text-gray-500">
                      <p className="text-3xl mb-3">📭</p>
                      <p className="font-semibold">Aún no has creado ninguna tabla.</p>
                      <p className="text-sm mt-1">Ve a "Lista Maestros Registro" para crear una.</p>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-bold text-gray-700 mb-2">Selecciona la tabla que deseas cargar:</p>
                      {listaDeTablasPersonalizadas.map(tabla => (
                        <button
                          key={tabla.id}
                          onClick={() => importarTablaAlEvento(tabla)}
                          disabled={cargando}
                          className={`w-full text-left p-4 rounded-xl border border-gray-200 shadow-sm transition-all hover:-translate-y-1 hover:shadow-md flex items-center gap-4 ${tabla.color} hover:brightness-110 group`}
                        >
                          <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center text-white font-bold shrink-0">
                            {tabla.maestros?.length || 0}
                          </div>
                          <div className="text-white">
                            <p className="font-bold text-lg leading-tight">{tabla.nombre}</p>
                            <p className="text-xs opacity-90">Hacer clic para importar</p>
                          </div>
                        </button>
                      ))}
                    </>
                  )}
                </div>

                <div className="pt-4 mt-4 border-t border-gray-100">
                  <button
                    onClick={() => setMostrarModalImportarTabla(false)}
                    className="w-full bg-gray-200 text-gray-700 py-3 rounded-xl font-bold hover:bg-gray-300 transition-colors"
                  >
                    Cerrar
                  </button>
                </div>
              </div>
            </div>
          )}

          {pantallaActual === "admin_maestros" && esAdmin && (
            <div className="flex flex-col h-full">
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
                <div className="flex items-center gap-3">
                  <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                    Gestor de Tablas
                  </h2>
                  <button
                    onClick={() => setMostrarModalCrearTabla(true)}
                    className="bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-sm font-bold shadow-sm hover:bg-indigo-700 transition-colors flex items-center gap-1"
                  >
                    ✨ Crear Tabla
                  </button>
                </div>

                {modoEdicion ? (
                  <div className="flex space-x-2">
                    <button
                      onClick={cancelarEdicion}
                      disabled={cargando}
                      className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-bold hover:bg-gray-300"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={guardarCambios}
                      disabled={cargando}
                      className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-green-700 flex items-center"
                    >
                      {cargando ? "Guardando..." : "💾 Guardar Todo"}
                    </button>
                  </div>
                ) : modoSeleccionDescarga ? (
                  <div className="flex space-x-2">
                    <button
                      onClick={() => {
                        setModoSeleccionDescarga(false);
                        setMaestrosSeleccionados([]);
                      }}
                      className="bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-bold hover:bg-gray-300"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={exportarSeleccion}
                      className="bg-orange-500 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-orange-600 flex items-center gap-2"
                    >
                      📥 Descargar Selección ({maestrosSeleccionados.length})
                    </button>
                  </div>
                ) : (
                  <div className="flex space-x-3 relative">
                    <div>
                      <button
                        onClick={() =>
                          setMenuDescargaGeneralAbierto(
                            !menuDescargaGeneralAbierto,
                          )
                        }
                        className="bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-green-700 flex items-center gap-2"
                      >
                        📥 Descargar Excel ▼
                      </button>
                      {menuDescargaGeneralAbierto && (
                        <div className="absolute right-[130px] mt-2 w-56 bg-white border border-gray-200 rounded-lg shadow-xl overflow-hidden z-50">
                          <button
                            onClick={() => {
                              exportarDirectorio();
                              setMenuDescargaGeneralAbierto(false);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm font-bold text-gray-700 border-b border-gray-100"
                          >
                            📄 Descargar Toda la Lista
                          </button>
                          <button
                            onClick={() => {
                              setModoSeleccionDescarga(true);
                              setMenuDescargaGeneralAbierto(false);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-gray-100 text-sm font-bold text-orange-600"
                          >
                            ☑️ Seleccionar y Descargar
                          </button>
                        </div>
                      )}
                    </div>
                    <button
                      onClick={iniciarEdicion}
                      className={`${themeBg} text-white px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:opacity-90 flex items-center gap-2`}
                    >
                      ✏️ Editar Tabla
                    </button>
                  </div>
                )}
              </div>
                
              {/* === CARRUSEL DE TABLAS PERSONALIZADAS === */}
              {listaDeTablasPersonalizadas.length > 0 && (
                <div className="mb-6 bg-white p-4 rounded-xl shadow-sm border border-gray-200">
                  <h3 className="text-sm font-bold text-gray-500 mb-3 uppercase tracking-wider">Tus Tablas Creadas</h3>
                  <div className="flex gap-4 overflow-x-auto pb-2 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-thumb]:rounded-full">
                    {listaDeTablasPersonalizadas.map((tabla) => (
                      <div key={tabla.id} className={`shrink-0 w-64 ${tabla.color} rounded-xl p-4 text-white shadow-md relative group flex flex-col justify-between transition-transform hover:-translate-y-1`}>
                        <div className="pr-16">
                          <h4 className="font-bold text-lg leading-tight mb-1 truncate" title={tabla.nombre}>{tabla.nombre}</h4>
                          <p className="text-xs opacity-90 font-medium">{tabla.maestros?.length || 0} maestros listos</p>
                        </div>
                        <div className="absolute top-2 right-2 opacity-100 md:opacity-0 md:group-hover:opacity-100 flex gap-1 transition-all">
                          <button onClick={() => abrirEdicionTablaPersonalizada(tabla.id, tabla.nombre, tabla.maestros)} className="bg-black/20 hover:bg-black/40 w-8 h-8 rounded-full flex items-center justify-center text-sm" title="Editar IDs de Tabla">✏️</button>
                          <button onClick={() => eliminarTablaPersonalizada(tabla.id, tabla.nombre)} className="bg-black/20 hover:bg-red-500/80 w-8 h-8 rounded-full flex items-center justify-center text-sm" title="Eliminar Permanente">✕</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}


              {/* NUEVO: BARRA DE BÚSQUEDA GENERAL */}
              <input
                type="text"
                value={busquedaMaestros}
                onChange={(e) => setBusquedaMaestros(e.target.value)}
                placeholder="🔍 Buscar por nombre o número de empleado..."
                className="w-full mb-4 px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-sky-400 outline-none"
              />

              <div
                className={`bg-white rounded-xl shadow-sm border flex-1 flex flex-col ${modoEdicion ? "border-sky-300 ring-2 ring-sky-100" : "border-gray-200"}`}
              >
                {/* BOTÓN MOVIDO A LA PARTE SUPERIOR */}
                {modoEdicion && (
                  <div className="p-4 border-b border-gray-100 bg-sky-50/30 flex justify-start">
                    <button
                      onClick={agregarFila}
                      className="text-sky-600 font-bold text-sm bg-sky-100 hover:bg-sky-200 px-5 py-2 rounded-lg transition-colors shadow-sm flex items-center gap-2"
                    >
                      ➕ Agregar Maestro
                    </button>
                  </div>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-gray-50 border-b border-gray-200">
                        {modoSeleccionDescarga && (
                          <th className="p-4 text-sm font-bold text-orange-500 text-center w-16">
                            ☑️
                          </th>
                        )}
                        <th className="p-4 text-sm font-bold text-gray-600 w-1/4">
                          TRAYECTORIA
                        </th>
                        <th className="p-4 text-sm font-bold text-gray-600 w-1/4">
                          NO. EMPLEADO
                        </th>
                        <th className="p-4 text-sm font-bold text-gray-600 w-2/4">
                          NOMBRE DEL DOCENTE
                        </th>
                        {modoEdicion && (
                          <th className="p-4 text-sm font-bold text-red-500 text-center">
                            ELIMINAR
                          </th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {!modoEdicion &&
                        maestrosFiltradosGeneral.map((maestro) => (
                          <tr
                            key={maestro.id}
                            className={`transition-colors ${maestrosSeleccionados.includes(maestro.id) ? "bg-orange-50" : "hover:bg-gray-50"}`}
                          >
                            {modoSeleccionDescarga && (
                              <td className="p-4 text-center">
                                <input
                                  type="checkbox"
                                  className="w-5 h-5 accent-orange-500 cursor-pointer"
                                  checked={maestrosSeleccionados.includes(
                                    maestro.id,
                                  )}
                                  onChange={(e) => {
                                    if (e.target.checked)
                                      setMaestrosSeleccionados([
                                        ...maestrosSeleccionados,
                                        maestro.id,
                                      ]);
                                    else
                                      setMaestrosSeleccionados(
                                        maestrosSeleccionados.filter(
                                          (id) => id !== maestro.id,
                                        ),
                                      );
                                  }}
                                />
                              </td>
                            )}
                            <td className="p-4 text-sm text-gray-500">
                              {maestro.trayectoria || "-"}
                            </td>
                            <td className="p-4 text-sm font-semibold text-gray-700">
                              {maestro.id}
                            </td>
                            <td className="p-4 text-sm text-gray-800 font-medium">
                              {maestro.nombreCompleto}
                            </td>
                          </tr>
                        ))}

                      {modoEdicion &&
                        cambiosDirectorio.map((maestro, index) => {
                          const textoBusqueda = busquedaMaestros.toLowerCase();
                          const nombre = maestro.nombreCompleto
                            ? maestro.nombreCompleto.toLowerCase()
                            : "";
                          const idMaestro = maestro.id
                            ? String(maestro.id).toLowerCase()
                            : "";

                          if (
                            busquedaMaestros &&
                            !nombre.includes(textoBusqueda) &&
                            !idMaestro.includes(textoBusqueda)
                          ) {
                            return null;
                          }

                          return (
                            <tr
                              key={index}
                              className={`transition-all duration-500 ${filaNuevaIndex === index ? "bg-orange-50 border-2 border-orange-400 ring-4 ring-orange-200 animate-pulse shadow-lg scale-[1.01]" : "bg-sky-50/30"}`}
                            >
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={maestro.trayectoria}
                                  onChange={(e) =>
                                    handleCambioInput(
                                      index,
                                      "trayectoria",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full p-2 border border-sky-200 rounded outline-none focus:border-sky-400 text-sm"
                                  placeholder="Ej. 10 años"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={maestro.id}
                                  onChange={(e) =>
                                    handleCambioInput(
                                      index,
                                      "id",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full p-2 border border-sky-200 rounded outline-none focus:border-sky-400 text-sm font-semibold"
                                  placeholder="No. Empleado"
                                />
                              </td>
                              <td className="p-2">
                                <input
                                  type="text"
                                  value={maestro.nombreCompleto}
                                  onChange={(e) =>
                                    handleCambioInput(
                                      index,
                                      "nombreCompleto",
                                      e.target.value,
                                    )
                                  }
                                  className="w-full p-2 border border-sky-200 rounded outline-none focus:border-sky-400 text-sm"
                                  placeholder="Nombre completo"
                                />
                              </td>
                              <td className="p-2 text-center">
                                <button
                                  onClick={() => eliminarFila(index)}
                                  className="text-red-500 hover:text-red-700 p-2 bg-red-50 rounded-lg cursor-pointer"
                                >
                                  🗑️
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* === MODAL BONITO: CREAR NUEVA TABLA === */}
              {mostrarModalCrearTabla && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
                  <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-7 transform transition-all flex flex-col max-h-[90vh]">
                    <div className="flex justify-between items-center mb-5 border-b border-gray-100 pb-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-indigo-100 rounded-full flex items-center justify-center text-xl">✨</div>
                        <h3 className="text-xl font-extrabold text-gray-800">Crear Nueva Tabla</h3>
                      </div>
                      <button
                        onClick={() => {
                          setMostrarModalCrearTabla(false);
                          setFormNuevaTabla({ nombre: "", color: "bg-cyan-500", columnasManuales: "", archivo: null, fechaSubida: "" });
                        }}
                        className="text-gray-400 hover:text-gray-600 text-2xl font-bold"
                      >
                        &times;
                      </button>
                    </div>

                    <div className="overflow-y-auto flex-1 pr-2 space-y-5 [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-track]:bg-gray-100 [&::-webkit-scrollbar-thumb]:bg-gray-300 [&::-webkit-scrollbar-thumb]:rounded-full">
                      {/* Nombre de la Tabla */}
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1">Nombre de la Tabla <span className="text-red-500">*</span></label>
                        <input
                          type="text"
                          value={formNuevaTabla.nombre}
                          onChange={(e) => setFormNuevaTabla({...formNuevaTabla, nombre: e.target.value})}
                          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-400 outline-none font-semibold text-gray-700 transition-all"
                          placeholder="Ej. Academia de Matemáticas"
                        />
                      </div>

                      {/* Color de la Tabla */}
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-2">Color de Identificación</label>
                        <div className="flex flex-wrap gap-3 p-3 bg-gray-50 rounded-xl border border-gray-200">
                          {coloresTablas.map(color => (
                            <button
                              key={color}
                              type="button"
                              onClick={() => setFormNuevaTabla({...formNuevaTabla, color: color})}
                              className={`w-8 h-8 rounded-full ${color} transition-all shadow-sm ${formNuevaTabla.color === color ? 'ring-4 ring-offset-2 ring-indigo-400 scale-110' : 'hover:scale-110 border border-gray-300'}`}
                              title="Seleccionar color"
                            />
                          ))}
                        </div>
                        <p className="text-xs text-gray-500 mt-1 font-medium">Este color se usará en el encabezado y en las tarjetas de eventos.</p>
                      </div>

                      <div className="relative flex py-2 items-center">
                        <div className="flex-grow border-t border-gray-200"></div>
                        <span className="flex-shrink-0 mx-4 text-gray-400 text-xs font-bold uppercase tracking-wider">Cargar Datos</span>
                        <div className="flex-grow border-t border-gray-200"></div>
                      </div>

                      {/* Subir Archivo Excel/CSV */}
                      <div>
                        <div className="mb-3">
                          <label className="block text-sm font-bold text-gray-700">Opción A: Subir Excel / CSV</label>
                          <p className="text-[11.5px] text-gray-500 font-medium leading-tight mt-1 bg-gray-50 p-2 rounded-lg border border-gray-200">
                            <strong className="text-gray-700">Estructura esperada:</strong> Matrícula, Nombre, Departamento (o como las tengas). 
                            <br/>Si el sistema no detecta una columna con IDs (4 a 8 dígitos), creará una automáticamente.
                          </p>
                        </div>
                        
                        <label 
                          className="flex flex-col items-center justify-center w-full h-28 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer bg-gray-50 hover:bg-indigo-50 hover:border-indigo-400 transition-colors group relative"
                          onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('bg-indigo-50', 'border-indigo-400'); }}
                          onDragLeave={(e) => { e.preventDefault(); e.currentTarget.classList.remove('bg-indigo-50', 'border-indigo-400'); }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.currentTarget.classList.remove('bg-indigo-50', 'border-indigo-400');
                            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                              const f = e.dataTransfer.files[0];
                              if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
                                alert("⚠️ Solo se permiten archivos Excel (.xlsx, .xls) o CSV (.csv).");
                                return;
                              }
                              const ahora = new Date();
                              const fFormat = `${String(ahora.getDate()).padStart(2, '0')}/${String(ahora.getMonth() + 1).padStart(2, '0')}/${ahora.getFullYear().toString().slice(-2)} - ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')} hrs`;
                              setFormNuevaTabla({...formNuevaTabla, archivo: f, fechaSubida: fFormat, columnasManuales: ""});
                            }
                          }}
                        >
                          <div className="flex flex-col items-center justify-center pt-5 pb-6 text-center px-4 pointer-events-none">
                            <span className="text-3xl mb-2 group-hover:scale-110 transition-transform">📁</span>
                            <p className="mb-1 text-sm text-gray-600 font-bold">Haz clic o arrastra para subir tu archivo</p>
                            <p className="text-xs text-gray-400 font-medium">Soporta un archivo .xlsx, .xls o .csv</p>
                          </div>
                          <input 
                            type="file" 
                            className="hidden" 
                            accept=".xlsx, .xls, .csv" 
                            onChange={(e) => {
                              if (e.target.files.length > 0) {
                                const f = e.target.files[0];
                                if (!/\.(xlsx|xls|csv)$/i.test(f.name)) {
                                  alert("⚠️ Solo se permiten archivos Excel (.xlsx, .xls) o CSV (.csv).");
                                  e.target.value = null;
                                  return;
                                }
                                const ahora = new Date();
                                const fFormat = `${String(ahora.getDate()).padStart(2, '0')}/${String(ahora.getMonth() + 1).padStart(2, '0')}/${ahora.getFullYear().toString().slice(-2)} - ${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')} hrs`;
                                setFormNuevaTabla({...formNuevaTabla, archivo: f, fechaSubida: fFormat, columnasManuales: ""});
                              }
                              e.target.value = null; 
                            }}
                          />
                        </label>

                        {/* ARCHIVO SELECCIONADO (CON BOTÓN BORRAR Y FECHA) */}
                        {formNuevaTabla.archivo && (
                          <div className="mt-3 text-sm text-indigo-700 flex flex-col bg-indigo-50 p-3 rounded-xl border border-indigo-200 shadow-sm animate-in slide-in-from-bottom-2">
                            <div className="flex justify-between items-start mb-1">
                              <span className="font-bold flex items-center gap-2 truncate pr-2">
                                <span>✅</span> {formNuevaTabla.archivo.name}
                              </span>
                              <button
                                type="button"
                                onClick={(e) => { e.preventDefault(); setFormNuevaTabla({...formNuevaTabla, archivo: null, fechaSubida: ""}); }}
                                className="text-red-500 hover:text-red-700 bg-white hover:bg-red-50 p-1.5 rounded-lg transition-colors shadow-sm shrink-0 border border-red-100"
                                title="Eliminar archivo"
                              >
                                🗑️
                              </button>
                            </div>
                            <span className="text-[11px] text-indigo-500 font-semibold uppercase tracking-wider pl-6">
                              Subido el {formNuevaTabla.fechaSubida}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Columnas Manuales */}
                      <div className={`transition-opacity duration-300 ${formNuevaTabla.archivo ? "opacity-50 cursor-not-allowed" : "opacity-100"}`}>
                        <label className="block text-sm font-bold text-gray-700 mb-1">Opción B: Crear Columnas Manualmente</label>
                        <p className="text-xs text-gray-500 mb-2 font-medium">Si no tienes archivo, escribe los nombres de las columnas separados por comas.</p>
                        <textarea
                          value={formNuevaTabla.columnasManuales}
                          onChange={(e) => setFormNuevaTabla({...formNuevaTabla, columnasManuales: e.target.value})}
                          rows="2"
                          disabled={!!formNuevaTabla.archivo}
                          className="w-full px-4 py-3 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-400 outline-none text-sm transition-all disabled:bg-gray-100 disabled:text-gray-400"
                          placeholder={formNuevaTabla.archivo ? "Bloqueado porque ya subiste un archivo." : "Ej. No. Empleado, Nombre Completo, Departamento"}
                        />
                      </div>
                    </div>

                    <div className="flex gap-3 pt-5 mt-2 border-t border-gray-100">
                      <button
                        onClick={() => {
                          setMostrarModalCrearTabla(false);
                          setFormNuevaTabla({ nombre: "", color: "bg-cyan-500", columnasManuales: "", archivo: null, fechaSubida: "" });
                        }}
                        className="flex-1 bg-gray-200 text-gray-700 py-3 rounded-xl font-bold hover:bg-gray-300 transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        onClick={guardarNuevaTabla}
                        disabled={cargando}
                        className={`flex-1 text-white py-3 rounded-xl font-bold transition-all shadow-md hover:shadow-lg ${formNuevaTabla.color} hover:brightness-90 flex items-center justify-center`}
                      >
                        {cargando ? "Guardando..." : "Guardar Tabla"}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* === MODAL DE ÉXITO INTERACTIVO === */}
              {modalExitoTabla.visible && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm animate-in fade-in duration-200">
                  <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-7 text-center transform transition-all">
                    <div className="mx-auto flex items-center justify-center h-16 w-16 rounded-full bg-green-100 mb-4 shadow-inner">
                      <span className="text-3xl">🎉</span>
                    </div>
                    <h3 className="text-2xl font-extrabold text-gray-800 mb-2">¡Tabla Creada!</h3>
                    <p className="text-sm text-gray-600 mb-6 font-medium">
                      La tabla <strong>{modalExitoTabla.nombre}</strong> se guardó exitosamente. Puedes editarla ahora mismo para asignar los IDs faltantes, o dejarlo para después.
                    </p>
                    <div className="flex flex-col gap-3">
                      <button
                        onClick={() => abrirEdicionTablaPersonalizada(modalExitoTabla.tablaId, modalExitoTabla.nombre, modalExitoTabla.maestros)}
                        className="w-full bg-fime-main text-white py-3 rounded-xl font-bold hover:bg-fime-dark transition-all shadow-md"
                      >
                        ✏️ Editar Tabla Ahora
                      </button>
                      <button
                        onClick={() => setModalExitoTabla({ visible: false, tablaId: null, nombre: "", maestros: [] })}
                        className="w-full bg-gray-100 text-gray-700 py-3 rounded-xl font-bold hover:bg-gray-200 transition-all"
                      >
                        Lo haré después
                      </button>
                    </div>
                  </div>
                </div>
              )}

              </div>
          )}

          {pantallaActual === "registrar_evento" && esAdmin && (
            <div className="max-w-2xl mx-auto w-full">
              <div className="flex justify-between items-center mb-6">
                <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                  {editandoEventoId ? "Editar Evento" : "Crear Nuevo Evento"}
                </h2>
                <button
                  onClick={() =>
                    navegarA(
                      formEvento.tipo === "interno"
                        ? "admin_eventos_internos"
                        : "admin_eventos",
                    )
                  }
                  className="text-gray-500 hover:text-gray-800 text-sm font-bold"
                >
                  &larr; Cancelar
                </button>
              </div>
              <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-6 md:p-8">
                <form onSubmit={guardarEvento} className="space-y-5">
                  {/* SELECTOR DE DURACIÓN (CON BRILLO AL CLONAR) — [NUEVO] ahora visible en eventos públicos e internos */}
                  {formEvento && (
                    <div
                      className={`p-4 rounded-xl border transition-all mb-2 ${resaltarFechas ? "bg-orange-50 border-orange-400 ring-4 ring-orange-400 animate-pulse shadow-lg" : "bg-sky-50 border-sky-100"}`}
                    >
                      <label className="block text-sm font-bold text-gray-700 mb-3 text-center">
                        ¿Cuál es la duración de este evento?
                      </label>
                      <div className="flex flex-wrap justify-center gap-3">
                        <button
                          type="button"
                          onClick={() =>
                            setFormEvento({
                              ...formEvento,
                              esMultiDia: false,
                              fechaFin: "",
                              horaFin: "",
                              diasSeleccionados: undefined,
                            })
                          }
                          className={`px-5 py-2 rounded-lg font-bold text-sm transition-all ${!formEvento.esMultiDia ? "bg-sky-600 text-white shadow-md" : "bg-white text-gray-500 border border-gray-200 hover:bg-gray-50"}`}
                        >
                          📅 Único Día
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setFormEvento({ ...formEvento, esMultiDia: true, diasSeleccionados: undefined })
                          }
                          className={`px-5 py-2 rounded-lg font-bold text-sm transition-all ${(formEvento.esMultiDia && !Array.isArray(formEvento.diasSeleccionados)) ? "bg-sky-600 text-white shadow-md" : "bg-white text-gray-500 border border-gray-200 hover:bg-gray-50"}`}
                        >
                          🗓️ Varios Días
                        </button>
                        {/* [NUEVO] BOTÓN SELECCIONAR DÍAS */}
                        <button
                          type="button"
                          onClick={() =>
                            setFormEvento({
                              ...formEvento,
                              esMultiDia: true,
                              diasSeleccionados: Array.isArray(formEvento.diasSeleccionados)
                                ? formEvento.diasSeleccionados
                                : formEvento.fecha
                                  ? [formEvento.fecha]
                                  : [],
                            })
                          }
                          className={`px-5 py-2 rounded-lg font-bold text-sm transition-all ${Array.isArray(formEvento.diasSeleccionados) ? "bg-sky-600 text-white shadow-md" : "bg-white text-gray-500 border border-gray-200 hover:bg-gray-50"}`}
                        >
                          📌 Seleccionar Días
                        </button>
                      </div>
                      {/* [NUEVO] CALENDARIO + FECHAS ELEGIDAS */}
                      {Array.isArray(formEvento.diasSeleccionados) && (
                        <CalendarioMultiDia
                          diasSeleccionados={formEvento.diasSeleccionados}
                          permitirPasado={Boolean(editandoEventoId)}
                          onChange={(lista) =>
                            setFormEvento({
                              ...formEvento,
                              diasSeleccionados: lista,
                              esMultiDia: true,
                              fecha: lista[0] || "",
                              fechaFin: lista.length ? lista[lista.length - 1] : "",
                            })
                          }
                        />
                      )}
                    </div>
                  )}

                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">
                      Título del Evento <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={formEvento.titulo}
                      onChange={(e) =>
                        setFormEvento({ ...formEvento, titulo: e.target.value })
                      }
                      placeholder="Ej. Junta de Academia"
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                      required
                    />
                  </div>

                  <div
                    className={`grid grid-cols-1 md:grid-cols-2 gap-4 p-3 rounded-xl transition-all ${resaltarFechas ? "bg-orange-50 border-2 border-orange-400 ring-4 ring-orange-400 animate-pulse shadow-lg" : ""}`}
                  >
                    {/* FECHA INICIO ([NUEVO] se oculta en el modo Seleccionar Días) */}
                    {!Array.isArray(formEvento.diasSeleccionados) && (
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">
                        {formEvento.esMultiDia
                          ? "Fecha Inicio"
                          : "Fecha del Evento"}{" "}
                        <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="date"
                        value={formEvento.fecha}
                        onChange={(e) =>
                          setFormEvento({
                            ...formEvento,
                            fecha: e.target.value,
                          })
                        }
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                        required
                      />
                    </div>
                    )}

                    {/* FECHA FIN */}
                    {formEvento.esMultiDia && !Array.isArray(formEvento.diasSeleccionados) && (
                      <div>
                        <label className="block text-sm font-bold text-gray-700 mb-1">
                          Fecha Fin <span className="text-red-500">*</span>
                        </label>
                        <input
                          type="date"
                          value={formEvento.fechaFin}
                          onChange={(e) =>
                            setFormEvento({
                              ...formEvento,
                              fechaFin: e.target.value,
                            })
                          }
                          className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                          required={formEvento.esMultiDia}
                        />
                      </div>
                    )}

                    {/* HORA INICIO */}
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">
                        Hora de Inicio <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="time"
                        value={formEvento.hora}
                        onChange={(e) =>
                          setFormEvento({ ...formEvento, hora: e.target.value })
                        }
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                        required
                      />
                    </div>

                    {/* HORA FIN */}
                    <div>
                      <label className="block text-sm font-bold text-gray-700 mb-1">
                        Hora de Fin{" "}
                        <span className="text-gray-400 font-normal">
                          (Opcional - RECOMENDADO)
                        </span>
                      </label>
                      <input
                        type="time"
                        value={formEvento.horaFin}
                        onChange={(e) =>
                          setFormEvento({
                            ...formEvento,
                            horaFin: e.target.value,
                          })
                        }
                        className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-sm font-bold text-gray-700 mb-1">
                      Descripción Corta <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      value={formEvento.descripcion}
                      onChange={(e) =>
                        setFormEvento({
                          ...formEvento,
                          descripcion: e.target.value,
                        })
                      }
                      rows="2"
                      placeholder="Breve detalle del evento..."
                      className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-sky-400 text-sm"
                      required
                    />
                  </div>

                  <div className="flex justify-between items-center w-full pt-4 mt-2 border-t border-gray-100">
                    {/* BOTÓN ELIMINAR: Alineado a la izquierda (Solo aparece al editar) */}
                    {editandoEventoId ? (
                      <button
                        type="button"
                        onClick={eliminarEvento}
                        disabled={cargando}
                        className="bg-red-50 text-red-600 hover:bg-red-100 border border-red-200 font-bold px-4 py-2.5 rounded-lg text-sm transition-all shadow-sm flex items-center gap-2"
                      >
                        🗑️ Eliminar Permanente
                      </button>
                    ) : (
                      <div></div> /* Div invisible para empujar el botón de guardar a la derecha si es un evento nuevo */
                    )}

                    {/* BOTÓN GUARDAR: Alineado a la derecha */}
                    <button
                      type="submit"
                      disabled={cargando}
                      className="bg-sky-600 hover:bg-sky-700 text-white font-bold px-6 py-2.5 rounded-lg text-sm shadow-sm transition-all"
                    >
                      {cargando ? "Guardando..." : "Guardar Evento"}
                    </button>
                  </div>
                </form>

                {/* POPUP ANIMADO DE ERROR DE FECHA */}
                {mostrarPopupErrorFecha && (
                  <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4 animate-in fade-in duration-200">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-sm w-full p-6 text-center border-t-4 border-red-500 transform scale-100 transition-all">
                      <div className="mx-auto flex items-center justify-center h-14 w-14 rounded-full bg-red-100 mb-4 shadow-inner">
                        <span className="text-3xl">⏳</span>
                      </div>
                      <h3 className="text-xl font-black text-gray-900 mb-2">
                        ¡Oops! Ese día ya pasó
                      </h3>
                      <p className="text-sm text-gray-600 mb-6 font-medium">
                        No puedes registrar un evento en el pasado. Por favor
                        selecciona una fecha y horario en el futuro para
                        continuar.
                      </p>
                      <button
                        type="button"
                        onClick={() => setMostrarPopupErrorFecha(false)}
                        className="w-full inline-flex justify-center rounded-xl border border-transparent bg-red-600 px-4 py-3 text-sm font-bold text-white hover:bg-red-700 shadow-md transition-colors"
                      >
                        Entendido, cambiaré la fecha
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {!esAdmin && pantallaActual === "eventos" && (
            <div>
              <div className="mb-6">
                <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                  Próximos Eventos
                </h2>
                <p className="text-gray-500 text-sm mt-1">
                  Selecciona un evento para registrar tu pre-asistencia o ver
                  los detalles.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {/* Juntamos ambas listas en una sola antes de filtrarlas */}
                {[...listaEventos, ...listaEventosInternos]
                  .filter((evento) => !esEventoCaducado(evento))
                  /* --- EL CANDADO MÁGICO DE SEGURIDAD --- */
                  .filter((evento) => {
                    // 1. Si el evento es público, pasa directo sin pedir credencial
                    if (evento.tipo !== "interno") return true;

                    // 2. Si es interno, revisamos si el ID del evento está en su cartera de invitaciones
                    return misInvitaciones.includes(evento.id);
                  })
                  /* -------------------------------------- */
                  .map((evento) => (
                    <div
                      key={evento.id}
                      className="bg-white rounded-xl shadow-md overflow-hidden flex flex-col border border-gray-100 transition-transform hover:-translate-y-1"
                    >
                      <div className="h-40 bg-gray-200 relative overflow-hidden">
                        <img
                          src={evento.portada}
                          alt={evento.titulo}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          {evento.tipo === "interno" && (
                            <span
                              className={`${colorAdminGlobal} text-white text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mb-1`}
                            >
                              🔒 INTERNO
                            </span>
                          )}
                          <h3 className="text-lg font-bold text-gray-800">
                            {evento.titulo}
                          </h3>
                          <p className="text-gray-500 text-xs mt-1">
                            📅 {evento.fecha}{" "}
                            {evento.esMultiDia && evento.fechaFin && obtenerListaDias(evento.diasSeleccionados).length === 0
                              ? `al ${evento.fechaFin}`
                              : textoDiasExtra(evento)}{" "}
                            • {evento.hora || "Por definir"}{" "}
                            {evento.horaFin ? `- ${evento.horaFin}` : ""}
                          </p>
                          <p className="text-gray-600 text-sm mt-2 line-clamp-2">
                            {evento.descripcion}
                          </p>
                        </div>
                        <div className="mt-5 pt-3 border-t border-gray-100">
                          <button
                            onClick={() => abrirDetalleEventoUsuario(evento)}
                            className={`w-full text-white py-2.5 rounded-lg font-bold text-sm flex justify-center items-center gap-2 transition-all ${evento.tipo === "interno" ? `${colorAdminGlobal} ${themeHover} shadow-sm` : `${themeBg} ${themeHover} shadow-md`}`}
                          >
                            👁️ Ver Detalles
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {!esAdmin && pantallaActual === "mis_eventos" && (
            <div>
              <div className="mb-6">
                <h2 className="text-2xl md:text-3xl font-bold text-gray-800">
                  Mis Registros
                </h2>
                <p className="text-gray-500 text-sm mt-1">
                  Tu agenda personal. Eventos a los que estás pre-registrado o
                  invitado oficialmente.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[...listaEventos, ...listaEventosInternos]
                  /* MAGIA: Solo eventos vigentes donde su ID esté en tu cartera */
                  .filter(
                    (evento) =>
                      misInvitaciones.includes(evento.id) &&
                      !esEventoCaducado(evento),
                  )
                  .map((evento) => (
                    <div
                      key={evento.id}
                      className="bg-white rounded-xl shadow-md overflow-hidden flex flex-col border border-gray-100 transition-transform hover:-translate-y-1"
                    >
                      <div className="h-40 bg-gray-200 relative overflow-hidden">
                        <img
                          src={evento.portada}
                          alt={evento.titulo}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-5 flex-1 flex flex-col justify-between">
                        <div>
                          {evento.tipo === "interno" && (
                            <span className={`${colorAdminGlobal} text-white text-[10px] font-bold px-2 py-0.5 rounded-full inline-block mb-1`}>
                              🔒 INTERNO
                            </span>
                          )}
                          <h3 className="text-lg font-bold text-gray-800">
                            {evento.titulo}
                          </h3>
                          <p className="text-gray-500 text-xs mt-1">
                            📅 {evento.fecha}{textoDiasExtra(evento)} • {evento.hora || "Por definir"}
                          </p>
                        </div>
                        <div className="mt-5 pt-3 border-t border-gray-100">
                          <button
                            onClick={() => abrirDetalleEventoUsuario(evento)}
                            className={`w-full text-white py-2.5 rounded-lg font-bold transition-all text-sm flex justify-center items-center gap-2 ${evento.tipo === "interno" ? `${colorAdminGlobal} ${themeHover}` : `${themeBg} ${themeHover}`}`}
                          >
                            👁️ Ver Detalles
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {pantallaActual === "eventos_recientes" && (
            <div>
              {/* EL MENSAJE ROJO SOLO LO VE EL ADMIN */}
              {esAdmin && (
                <div className="mb-6 bg-red-50 border border-red-200 p-4 rounded-xl shadow-sm">
                  <h2 className="text-red-700 font-bold text-lg mb-1 flex items-center gap-2">
                    ⚠️ Limpieza Automática
                  </h2>
                  <p className="text-red-600 text-sm font-medium">
                    Estos eventos han finalizado. Se borrarán de forma
                    permanente y automática de la base de datos dentro de 7 días
                    a partir de su cierre.
                  </p>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[...listaEventos, ...listaEventosInternos]
                  .filter((ev) => esEventoCaducado(ev))
                  .filter(
                    (ev) =>
                      esAdmin ||
                      ev.tipo !== "interno" ||
                      misInvitaciones.includes(ev.id),
                  )
                  .map((evento) => {
                    const diasRestantes = diasParaEliminacion(evento);
                    return (
                      <div
                        key={evento.id}
                        className="bg-white rounded-xl shadow-md overflow-hidden flex flex-col border border-gray-100 opacity-90 hover:opacity-100 transition-opacity"
                      >
                        <div className="bg-red-600 text-white text-xs font-bold text-center py-2 shadow-inner tracking-wide">
                          🔴 TERMINÓ EL{" "}
                          {evento.esMultiDia && evento.fechaFin
                            ? evento.fechaFin.toUpperCase()
                            : evento.fecha.toUpperCase()}
                        </div>
                        <div className="h-40 bg-gray-200 relative overflow-hidden grayscale-[30%]">
                          <img
                            src={evento.portada}
                            alt={evento.titulo}
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="p-5 flex-1 flex flex-col justify-between">
                          <div>
                            <h3 className="text-lg font-bold text-gray-800">
                              {evento.titulo}
                            </h3>
                            <p className="text-gray-500 text-xs mt-1">
                              📅 {evento.fecha}{textoDiasExtra(evento)} • {evento.hora || "Por definir"}
                            </p>
                            <p className="text-gray-600 text-sm mt-2 line-clamp-2">
                              {evento.descripcion}
                            </p>
                          </div>

                          <div className="mt-4 pt-3 border-t border-gray-100">
                            {/* AQUÍ SEPARRAMOS QUÉ VE EL ADMIN Y QUÉ VE EL MAESTRO */}
                            {esAdmin ? (
                              <>
                                <p className="text-center text-red-500 text-xs font-bold mb-3 animate-pulse">
                                  ⏳ Se elimina en {diasRestantes} día
                                  {diasRestantes !== 1 ? "s" : ""}
                                </p>
                                <div className="flex flex-col gap-2">
                                  <button
                                    onClick={() => {
                                      setEventoSeleccionado(evento);
                                      navegarA("detalle_evento");
                                    }}
                                    className="w-full bg-gray-800 text-white py-2.5 rounded-lg font-bold hover:bg-black transition-all text-sm flex justify-center items-center gap-2"
                                  >
                                    👁️ Ver Archivo Histórico
                                  </button>
                                  
                                  {/* BOTONES DIVIDIDOS: Clonar y Borrar */}
                                  <div className="flex gap-2">
                                    <button
                                      onClick={() => prepararReutilizacionEvento(evento)}
                                      className="flex-1 bg-emerald-600 text-white py-2.5 rounded-lg font-bold hover:bg-emerald-700 transition-all text-sm flex justify-center items-center gap-2 shadow-sm"
                                    >
                                      🔄 Clonar
                                    </button>
                                    <button
                                      onClick={() => eliminarEventoDesdeTarjeta(evento)}
                                      disabled={cargando}
                                      className="flex-1 bg-red-50 text-red-600 hover:bg-red-100 border border-red-200 py-2.5 rounded-lg font-bold transition-all text-sm flex justify-center items-center gap-2 shadow-sm"
                                    >
                                      🗑️ Borrar
                                    </button>
                                  </div>
                                </div>
                              </>
                            ) : (
                              <button
                                onClick={() => {
                                  setEventoSeleccionado(evento);
                                  navegarA("detalle_evento");
                                }}
                                className="w-full bg-fime-main text-white py-2.5 rounded-lg font-bold hover:bg-fime-dark transition-all text-sm flex justify-center items-center gap-2"
                              >
                                👁️ Ver Detalles
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {pantallaActual === "detalle_evento" && eventoSeleccionado && (
            <div className="max-w-3xl mx-auto w-full relative">
              <button
                onClick={() =>
                  navegarA(
                    esEventoCaducado(eventoSeleccionado)
                      ? "eventos_recientes"
                      : esAdmin
                        ? "admin_eventos"
                        : "eventos",
                  )
                }
                className="text-gray-500 hover:text-gray-800 text-sm font-bold mb-4 flex items-center transition-colors"
              >
                &larr; Regresar
              </button>
              <div className="bg-white rounded-xl shadow-md overflow-hidden border border-gray-100">
                <div className="h-64 bg-gray-200 relative overflow-hidden">
                  <img
                    src={eventoSeleccionado.portada}
                    alt={eventoSeleccionado.titulo}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-6 md:p-8">
                  <h2 className="text-2xl md:text-3xl font-bold text-gray-800 mb-2">
                    {eventoSeleccionado.titulo}
                  </h2>
                  <div className="flex items-center space-x-4 text-sm text-gray-500 mb-6 font-medium">
                    <span className="flex items-center bg-gray-50 px-3 py-1 rounded-full border border-gray-100">
                      📅 {eventoSeleccionado.fecha}{textoDiasExtra(eventoSeleccionado)}
                    </span>
                    <span className="flex items-center bg-gray-50 px-3 py-1 rounded-full border border-gray-100">
                      ⏰ {eventoSeleccionado.hora || "Por definir"}
                    </span>
                  </div>
                  <div className="text-gray-600 mb-8 whitespace-pre-wrap leading-relaxed">
                    {eventoSeleccionado.descripcion ||
                      "Sin descripción detallada."}
                  </div>

                  {/* === LÓGICA MÁGICA DE BOTONES (HISTÓRICO VS ACTIVO) === */}
                  <div className="flex flex-col sm:flex-row gap-4 border-t border-gray-100 pt-6">
                    {esEventoCaducado(eventoSeleccionado) ? (
                      // MODO HISTÓRICO (EL EVENTO YA PASÓ)
                      esAdmin ? (
                        <>
                          <button
                            onClick={() =>
                              abrirAsistenciasAdmin(eventoSeleccionado)
                            }
                            className="flex-1 bg-sky-600 text-white py-3 px-4 rounded-lg font-bold hover:bg-sky-700 transition-all flex justify-center items-center gap-2"
                          >
                            👁️ Ver Lista de Maestros
                          </button>
                          <button
                            onClick={() =>
                              descargarHistoricoAdmin(eventoSeleccionado)
                            }
                            disabled={cargando}
                            className="flex-1 bg-green-600 text-white py-3 px-4 rounded-lg font-bold hover:bg-green-700 transition-all flex justify-center items-center gap-2"
                          >
                            {cargando ? "Descargando..." : "📥 Descargar Excel"}
                          </button>
                        </>
                      ) : (
                        <div className="w-full bg-gray-100 text-gray-500 py-3 rounded-lg font-bold flex justify-center items-center cursor-not-allowed text-center">
                          🔒 Archivo Histórico: Este evento ha finalizado
                        </div>
                      )
                    ) : (
                      // MODO ACTIVO (SOLO MORTALES LLEGAN AQUÍ)
                      !esAdmin &&
                      (eventoSeleccionado.tipo === "interno" ? (
                        <BannerAsistenciaDinamico
                          evento={eventoSeleccionado}
                          numEmpleado={numEmpleado}
                        />
                      ) : (
                        <button
                          onClick={registrarPreAsistencia}
                          disabled={cargando || yaRegistrado}
                          className={`w-full text-white py-3 px-4 rounded-lg font-bold transition-all flex justify-center items-center gap-2 ${yaRegistrado ? "bg-gray-400 cursor-not-allowed" : eventoSeleccionado.tipo === "interno" ? "bg-fime-main hover:bg-fime-dark shadow-md" : `${themeBg} hover:opacity-90 shadow-md`}`}
                        >
                          {cargando
                            ? "Procesando..."
                            : yaRegistrado
                              ? "✅ Ya estás registrado"
                              : "✅ Pre-asistencia"}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* MODAL DE ÉXITO DE PRE-ASISTENCIA */}
              {mostrarPopup && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
                  <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 text-center transform transition-all animate-bounce-short">
                    <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-5 shadow-inner border-4 border-white">
                      <span className="text-4xl">🎉</span>
                    </div>
                    <h3 className="text-2xl font-extrabold text-gray-800 mb-2">
                      ¡Pre-asistencia enviada!
                    </h3>
                    <p className="text-gray-600 mb-6 font-medium leading-relaxed">
                      Tu registro para{" "}
                      <strong className="text-gray-800">
                        {eventoSeleccionado.titulo}
                      </strong>{" "}
                      ha sido confirmado exitosamente.
                    </p>
                    <button
                      onClick={() => {
                        setMostrarPopup(false);
                        navegarA("eventos");
                      }}
                      className="w-full bg-green-600 text-white py-3 rounded-xl font-bold hover:bg-green-700 transition-all shadow-md hover:shadow-lg"
                    >
                      Entendido
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </main>

      {/* === MODO EDICIÓN GLOBAL: TABLA PERSONALIZADA (IDs) === */}
      {esAdmin && tablaPersonalizadaEnEdicion && (
        <div className="fixed inset-0 bg-white z-[60] flex flex-col animate-in slide-in-from-bottom-4 duration-300">
          <div className="bg-white border-b border-gray-200 p-4 md:p-6 shadow-sm flex flex-col md:flex-row justify-between items-center gap-4 shrink-0">
            <div>
              <h2 className="text-2xl font-bold text-gray-800 flex items-center gap-2">
                <span className="bg-indigo-100 text-indigo-700 px-3 py-1 rounded-lg text-sm">Editando Tabla</span>
                {tablaPersonalizadaEnEdicion.nombre}
              </h2>
              <p className="text-xs text-gray-500 mt-1 font-medium">Aquí asignas los No. de Empleado (IDs) para que los maestros puedan iniciar sesión.</p>
            </div>
            <div className="flex flex-wrap gap-2 w-full md:w-auto">
              <button onClick={generarIdsAleatorios6Digitos} className="flex-1 md:flex-none bg-amber-400 text-amber-900 px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-amber-500 transition-colors flex items-center justify-center gap-2">
                ⚡ Crear IDs Aleatorios
              </button>
              <button onClick={() => setTablaPersonalizadaEnEdicion(null)} className="flex-1 md:flex-none bg-gray-200 text-gray-700 px-4 py-2 rounded-lg text-sm font-bold hover:bg-gray-300 transition-colors">
                Cancelar
              </button>
              <button onClick={guardarCambiosTablaPersonalizada} disabled={cargando} className="flex-1 md:flex-none bg-green-600 text-white px-6 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-green-700 transition-colors flex items-center justify-center gap-2">
                {cargando ? "Guardando..." : "💾 Guardar y Sincronizar"}
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto bg-gray-50 p-4 md:p-6">
            <div className="max-w-4xl mx-auto bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
              <div className="p-4 border-b border-gray-100 bg-sky-50/40 flex justify-between items-center">
                <button
                  type="button"
                  onClick={() => setFilasTablaPersonalizada([{ id: "", nombreCompleto: "" }, ...filasTablaPersonalizada])}
                  className="text-sky-700 font-bold text-sm bg-sky-100 hover:bg-sky-200 px-4 py-2 rounded-lg transition-colors shadow-sm flex items-center gap-2"
                >
                  ➕ Agregar Fila Manual
                </button>
                <span className="text-xs font-bold text-gray-500">Total: {filasTablaPersonalizada.length} registros</span>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-sky-50 border-b border-gray-200">
                    <th className="p-4 text-sm font-bold text-sky-800 w-1/3">No. Empleado / ID Usuario</th>
                    <th className="p-4 text-sm font-bold text-gray-600">Nombre del Docente</th>
                    <th className="p-4 text-sm font-bold text-red-500 text-center w-20">Quitar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filasTablaPersonalizada.map((m, idx) => (
                    <tr key={idx} className="hover:bg-gray-50 transition-colors">
                      <td className="p-3">
                        <input
                          type="text"
                          value={m.id || ""}
                          onChange={(e) => {
                            const nuevasFilas = [...filasTablaPersonalizada];
                            nuevasFilas[idx].id = e.target.value;
                            setFilasTablaPersonalizada(nuevasFilas);
                          }}
                          className={`w-full p-2 border rounded-lg outline-none focus:ring-2 focus:ring-indigo-400 font-semibold text-sm transition-all ${!m.id ? "bg-red-50 border-red-300 text-red-700 placeholder-red-300" : "border-gray-300 text-gray-700"}`}
                          placeholder="Escribe un ID (6 dígitos)..."
                        />
                      </td>
                      <td className="p-3 text-sm text-gray-800 font-medium">
                        <input
                          type="text"
                          value={m.nombreCompleto || ""}
                          onChange={(e) => {
                            const nuevasFilas = [...filasTablaPersonalizada];
                            nuevasFilas[idx].nombreCompleto = e.target.value;
                            setFilasTablaPersonalizada(nuevasFilas);
                          }}
                          placeholder="Nombre completo del docente..."
                          className="w-full p-2 border border-gray-200 focus:border-indigo-400 rounded-lg outline-none text-sm transition-colors"
                        />
                      </td>
                      <td className="p-3 text-center">
                        <button
                          type="button"
                          onClick={() => setFilasTablaPersonalizada(filasTablaPersonalizada.filter((_, i) => i !== idx))}
                          className="text-red-500 hover:text-red-700 p-2 bg-red-50 rounded-lg"
                          title="Quitar de esta tabla"
                        >
                          🗑️
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ==============================================================
// EL VERDADERO CANDADO ANTI-CLONES (NIVEL DIOS)
// Se ejecuta ANTES de que React despierte. Si es clon, lo mata aquí mismo.
// ==============================================================
if (!window.name) {
  // Le ponemos una placa de identidad a la pestaña original
  window.name = "FimeTab_" + Date.now();

  // Si la pestaña NO tenía placa, pero SÍ tiene memoria guardada, es un clon (Chrome copió la memoria).
  if (sessionStorage.getItem("pantallaFime")) {
    sessionStorage.clear(); // Le borramos la memoria robada
    window.location.replace(window.location.pathname); // Lo regresamos al login sin dejar historial
  }
}

// Ya que pasamos la seguridad, encendemos React
const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
