/* ============================================================================
   LegalTech — Datos base, tarifario notarial, rangos e insignias
   Configurado para Español (El Salvador) · Moneda USD ($) · IVA 13% · CNR
   ============================================================================ */
(function () {
  const CURRENCIES = {
    USD: { symbol: "$", locale: "es-SV", label: "USD" },
    EUR: { symbol: "€", locale: "es-ES", label: "EUR" },
    GTQ: { symbol: "Q", locale: "es-GT", label: "GTQ" },
    HNL: { symbol: "L", locale: "es-HN", label: "HNL" },
    CRC: { symbol: "₡", locale: "es-CR", label: "CRC" },
    MXN: { symbol: "$", locale: "es-MX", label: "MXN" },
    COP: { symbol: "$", locale: "es-CO", label: "COP" }
  };

  const REFERENCE_TARIFF_PRICES = {
    compraventa: 550,
    testamento: 200,
    sociedad: 950,
    poder: 75,
    hipoteca: 280,
    donacion: 450,
    aceptacion_herencia: 1100,
    divorcio: 550,
    litigio_civil: 1500,
    arrendamiento: 150,
    acta_notarial: 45,
    laboral: 650
  };

  const DEFAULT_TARIFFS = [
    {
      id: "compraventa",
      name: "Compraventa de Inmueble",
      type: "escritura",
      icon: "🏠",
      price: 0,
      defaultSteps: [
        "Recepción de DUI, NIT y antecedente registral",
        "Estudio registral / Certificación extractada (CNR)",
        "Redacción de escritura pública en protocolo",
        "Firma de otorgantes ante notario",
        "Pago de derechos registrales e impuesto de transferencia",
        "Presentación e inscripción en CNR (RPRH)"
      ]
    },
    {
      id: "testamento",
      name: "Testamento Abierto",
      type: "escritura",
      icon: "📜",
      price: 0,
      defaultSteps: [
        "Entrevista, DUI/NIT y designación de herederos",
        "Verificación de testigos instrumentales",
        "Redacción y lectura en protocolo",
        "Firma del testador y testigos",
        "Remisión de testimonio a la Sección del Notariado (CSJ)"
      ]
    },
    {
      id: "sociedad",
      name: "Constitución de Sociedad (S.A. de C.V.)",
      type: "escritura",
      icon: "🏢",
      price: 0,
      defaultSteps: [
        "Búsqueda de nombre y reserva en Registro de Comercio",
        "Definición de pacto social y capital",
        "Firma de escritura pública de constitución",
        "Inscripción en CNR (Registro de Comercio)",
        "Trámite de NIT y NRC en Ministerio de Hacienda"
      ]
    },
    {
      id: "poder",
      name: "Poder General Judicial con Cláusula Especial",
      type: "escritura",
      icon: "✍️",
      price: 0,
      defaultSteps: [
        "Identificación de otorgante y apoderado (DUI)",
        "Definición de facultades generales y especiales",
        "Firma en protocolo y expedición de testimonio"
      ]
    },
    {
      id: "hipoteca",
      name: "Cancelación de Hipoteca",
      type: "escritura",
      icon: "🔓",
      price: 0,
      defaultSteps: [
        "Carta de cancelación o finiquito del banco",
        "Revisión de matrícula en CNR",
        "Firma de escritura de cancelación",
        "Inscripción de cancelación en RPRH (CNR)"
      ]
    },
    {
      id: "donacion",
      name: "Donación Irrevocable",
      type: "escritura",
      icon: "🎁",
      price: 0,
      defaultSteps: [
        "Acreditación de parentesco y antecedentes",
        "Redacción de escritura pública de donación",
        "Firma de donante y donatario",
        "Presentación e inscripción en CNR"
      ]
    },
    {
      id: "aceptacion_herencia",
      name: "Diligencias de Aceptación de Herencia",
      type: "caso",
      icon: "🏛️",
      price: 0,
      defaultSteps: [
        "Partida de defunción y partidas de parentesco",
        "Informe a Secretaría de la Corte Suprema de Justicia",
        "Resolución inicial y publicaciones en Diario Oficial",
        "Declaratoria de heredero definitivo",
        "Inscripción de traspaso por herencia en CNR"
      ]
    },
    {
      id: "divorcio",
      name: "Divorcio por Mutuo Consentimiento",
      type: "caso",
      icon: "📑",
      price: 0,
      defaultSteps: [
        "Entrevista inicial y elaboración de convenio",
        "Presentación de solicitud en Juzgado de Familia",
        "Audiencia de sentencia y ratificación",
        "Certificación y marginación en Registro del Estado Familiar"
      ]
    },
    {
      id: "litigio_civil",
      name: "Proceso Civil y Mercantil",
      type: "caso",
      icon: "⚖️",
      price: 0,
      defaultSteps: [
        "Análisis del caso y estrategia procesal (CPCM)",
        "Redacción y presentación de demanda",
        "Emplazamiento y contestación",
        "Audiencia preparatoria y probatoria",
        "Sentencia y seguimiento de ejecución"
      ]
    },
    {
      id: "arrendamiento",
      name: "Contrato de Arrendamiento",
      type: "caso",
      icon: "🔑",
      price: 0,
      defaultSteps: [
        "Verificación de DUI/NIT de arrendatario y fiador",
        "Redacción de cláusulas y acta notarial de reconocimiento",
        "Firma de partes y entrega de inventario"
      ]
    },
    {
      id: "acta_notarial",
      name: "Acta Notarial / Declaración Jurada",
      type: "escritura",
      icon: "📄",
      price: 0,
      defaultSteps: [
        "Revisión de DUI y hechos a hacer constar",
        "Redacción y firma del acta notarial",
        "Entrega de documento sellado"
      ]
    },
    {
      id: "laboral",
      name: "Asesoría / Proceso Laboral",
      type: "caso",
      icon: "💼",
      price: 0,
      defaultSteps: [
        "Cálculo de indemnización y prestaciones laborales",
        "Conciliación en Ministerio de Trabajo",
        "Demanda en Juzgado de lo Laboral o acuerdo de pago"
      ]
    }
  ];

  function createReferenceTariffs() {
    return DEFAULT_TARIFFS.map((t) => ({
      ...t,
      price: REFERENCE_TARIFF_PRICES[t.id] || 0,
      defaultSteps: [...t.defaultSteps]
    }));
  }

  const RANKS = [
    { level: 1, title: "Colaborador Jurídico", icon: "📘", minXP: 0 },
    { level: 2, title: "Abogado Asociado", icon: "⚖️", minXP: 400 },
    { level: 3, title: "Abogado de la República", icon: "📜", minXP: 950 },
    { level: 4, title: "Abogado y Notario", icon: "🏛️", minXP: 1700 },
    { level: 5, title: "Socio Director", icon: "👑", minXP: 2800 },
    { level: 6, title: "Notario Maestro", icon: "🏆", minXP: 4200 }
  ];

  const BADGES = [
    { id: "first_done", icon: "🎯", title: "Primer Sello", desc: "Completá tu primera escritura o caso.", check: (s) => s.completedCount >= 1 },
    { id: "five_done", icon: "📚", title: "Protocolo Activo", desc: "Completá 5 casos o escrituras.", check: (s) => s.completedCount >= 5 },
    { id: "ten_done", icon: "🏅", title: "Maestría Notarial", desc: "Completá 10 casos o escrituras.", check: (s) => s.completedCount >= 10 },
    { id: "first_deed", icon: "📜", title: "Fe Pública", desc: "Concluí al menos 3 escrituras públicas.", check: (s) => s.completedDeeds >= 3 },
    { id: "first_paid", icon: "💰", title: "Honorarios Asegurados", desc: "Marcá 3 expedientes como pagados al 100%.", check: (s) => s.paidCount >= 3 },
    { id: "high_ticket", icon: "💎", title: "Asunto de Alto Valor", desc: "Registrá un caso o escritura de $1,000 o más.", check: (s) => s.maxPrice >= 1000 },
    { id: "goal_hit", icon: "🚀", title: "Meta Mensual Cumplida", desc: "Alcanzá el 100% de tu meta mensual.", check: (s) => s.goalPct >= 100 },
    { id: "streak_3", icon: "🔥", title: "Racha Imparable", desc: "Mantené una racha de 3 o más cierres recientes.", check: (s) => s.streak >= 3 }
  ];

  function isoDaysAgo(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return d.toISOString().slice(0, 10);
  }

  function isoDaysAhead(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString().slice(0, 10);
  }

  function createSampleRecords() {
    return [
      {
        id: "rec-101",
        folio: "ESC-2026-001",
        type: "escritura",
        title: "Compraventa de Casa — Colonia Escalón",
        categoryId: "compraventa",
        client: "Familia Mendoza Rivera",
        phone: "+503 7845-9012",
        email: "rmendoza@correo.sv",
        date: isoDaysAgo(6),
        deadline: isoDaysAgo(1),
        status: "completado",
        priority: "normal",
        price: 750,
        paid: 750,
        includeIva: false,
        notes: "Escritura inscrita en el CNR (RPRH San Salvador). Testimonio entregado.",
        steps: [
          { text: "Recepción de DUI, NIT y antecedente registral", done: true },
          { text: "Estudio registral / Certificación extractada (CNR)", done: true },
          { text: "Redacción de escritura pública en protocolo", done: true },
          { text: "Firma de otorgantes ante notario", done: true },
          { text: "Pago de derechos registrales e impuesto de transferencia", done: true },
          { text: "Presentación e inscripción en CNR (RPRH)", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 1).toISOString()
      },
      {
        id: "rec-102",
        folio: "ESC-2026-002",
        type: "escritura",
        title: "Constitución Inversiones Cuscatlán, S.A. de C.V.",
        categoryId: "sociedad",
        client: "Ing. Ricardo Paredes",
        phone: "+503 7120-4421",
        email: "rparedes@cuscatlan.sv",
        date: isoDaysAgo(14),
        deadline: isoDaysAgo(4),
        status: "completado",
        priority: "alta",
        price: 1100,
        paid: 1100,
        includeIva: true,
        notes: "Inscrita en Registro de Comercio del CNR. NIT/NRC tramitado en Hacienda.",
        steps: [
          { text: "Búsqueda de nombre y reserva en Registro de Comercio", done: true },
          { text: "Definición de pacto social y capital", done: true },
          { text: "Firma de escritura pública de constitución", done: true },
          { text: "Inscripción en CNR (Registro de Comercio)", done: true },
          { text: "Trámite de NIT y NRC en Ministerio de Hacienda", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 4).toISOString()
      },
      {
        id: "rec-103",
        folio: "ESC-2026-003",
        type: "escritura",
        title: "Testamento Abierto — Sra. Elena Cruz",
        categoryId: "testamento",
        client: "Elena Cruz Domínguez",
        phone: "+503 7612-3309",
        email: "elena.cruz@mail.sv",
        date: isoDaysAgo(3),
        deadline: isoDaysAhead(2),
        status: "por_firmar",
        priority: "alta",
        price: 225,
        paid: 112.5,
        includeIva: false,
        notes: "Cita de firma agendada a las 10:00 a. m. Confirmar 3 testigos hábiles.",
        steps: [
          { text: "Entrevista, DUI/NIT y designación de herederos", done: true },
          { text: "Verificación de testigos instrumentales", done: true },
          { text: "Redacción y lectura en protocolo", done: false },
          { text: "Firma del testador y testigos", done: false },
          { text: "Remisión de testimonio a la Sección del Notariado (CSJ)", done: false }
        ],
        completedAt: null
      },
      {
        id: "rec-104",
        folio: "CAS-2026-001",
        type: "caso",
        title: "Aceptación de Herencia — Familia Navarro",
        categoryId: "aceptacion_herencia",
        client: "Sofía Navarro Torres",
        phone: "+503 7882-1044",
        email: "snavarro@correo.sv",
        date: isoDaysAgo(22),
        deadline: isoDaysAhead(12),
        status: "en_proceso",
        priority: "normal",
        price: 1200,
        paid: 600,
        includeIva: false,
        notes: "Diligencias notariales en trámite. Pendiente tercera publicación en Diario Oficial.",
        steps: [
          { text: "Partida de defunción y partidas de parentesco", done: true },
          { text: "Informe a Secretaría de la Corte Suprema de Justicia", done: true },
          { text: "Resolución inicial y publicaciones en Diario Oficial", done: false },
          { text: "Declaratoria de heredero definitivo", done: false },
          { text: "Inscripción de traspaso por herencia en CNR", done: false }
        ],
        completedAt: null
      },
      {
        id: "rec-105",
        folio: "ESC-2026-004",
        type: "escritura",
        title: "Poder General Judicial con Cláusula Especial",
        categoryId: "poder",
        client: "Distribuidora San Miguel, S.A.",
        phone: "+503 2661-7788",
        email: "legal@distsanmiguel.sv",
        date: isoDaysAgo(9),
        deadline: isoDaysAgo(7),
        status: "completado",
        priority: "normal",
        price: 85,
        paid: 85,
        includeIva: false,
        notes: "Entregado testimonio sellado al apoderado.",
        steps: [
          { text: "Identificación de otorgante y apoderado (DUI)", done: true },
          { text: "Definición de facultades generales y especiales", done: true },
          { text: "Firma en protocolo y expedición de testimonio", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 7).toISOString()
      },
      {
        id: "rec-106",
        folio: "ESC-2026-005",
        type: "escritura",
        title: "Cancelación de Hipoteca — Res. Santa Elena",
        categoryId: "hipoteca",
        client: "Mauricio Salazar Vega",
        phone: "+503 7450-9811",
        email: "msalazar@correo.sv",
        date: isoDaysAgo(5),
        deadline: isoDaysAhead(5),
        status: "por_firmar",
        priority: "urgente",
        price: 300,
        paid: 0,
        includeIva: false,
        notes: "El banco emitió carta de liberación. Pendiente firma del apoderado bancario.",
        steps: [
          { text: "Carta de cancelación o finiquito del banco", done: true },
          { text: "Revisión de matrícula en CNR", done: true },
          { text: "Firma de escritura de cancelación", done: false },
          { text: "Inscripción de cancelación en RPRH (CNR)", done: false }
        ],
        completedAt: null
      },
      {
        id: "rec-107",
        folio: "CAS-2026-002",
        type: "caso",
        title: "Divorcio por Mutuo Consentimiento",
        categoryId: "divorcio",
        client: "Valeria Domínguez / Jorge Ruiz",
        phone: "+503 7490-2233",
        email: "vdominguez@mail.sv",
        date: isoDaysAgo(38),
        deadline: isoDaysAgo(25),
        status: "completado",
        priority: "normal",
        price: 600,
        paid: 600,
        includeIva: false,
        notes: "Sentencia firme del Juzgado de Familia de Santa Tecla y marginación realizada.",
        steps: [
          { text: "Entrevista inicial y elaboración de convenio", done: true },
          { text: "Presentación de solicitud en Juzgado de Familia", done: true },
          { text: "Audiencia de sentencia y ratificación", done: true },
          { text: "Certificación y marginación en Registro del Estado Familiar", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 25).toISOString()
      },
      {
        id: "rec-108",
        folio: "ESC-2026-006",
        type: "escritura",
        title: "Donación Irrevocable — Finca en Santa Ana",
        categoryId: "donacion",
        client: "Héctor Ramírez Soto",
        phone: "+503 7710-4901",
        email: "hramirez@correo.sv",
        date: isoDaysAgo(10),
        deadline: isoDaysAhead(14),
        status: "en_proceso",
        priority: "alta",
        price: 520,
        paid: 260,
        includeIva: false,
        notes: "Pendiente certificación extractada actualizada de RPRH Santa Ana.",
        steps: [
          { text: "Acreditación de parentesco y antecedentes", done: true },
          { text: "Redacción de escritura pública de donación", done: false },
          { text: "Firma de donante y donatario", done: false },
          { text: "Presentación e inscripción en CNR", done: false }
        ],
        completedAt: null
      },
      {
        id: "rec-109",
        folio: "CAS-2026-003",
        type: "caso",
        title: "Proceso Ejecutivo Mercantil — Cobro de Pagarés",
        categoryId: "litigio_civil",
        client: "Importadora Alfa, S.A. de C.V.",
        phone: "+503 2248-1122",
        email: "finanzas@alfa.sv",
        date: isoDaysAgo(64),
        deadline: isoDaysAgo(42),
        status: "completado",
        priority: "alta",
        price: 1650,
        paid: 1650,
        includeIva: true,
        notes: "Sentencia favorable y acuerdo de pago liquidado al 100%.",
        steps: [
          { text: "Análisis del caso y estrategia procesal (CPCM)", done: true },
          { text: "Redacción y presentación de demanda", done: true },
          { text: "Emplazamiento y contestación", done: true },
          { text: "Audiencia preparatoria y probatoria", done: true },
          { text: "Sentencia y seguimiento de ejecución", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 42).toISOString()
      },
      {
        id: "rec-110",
        folio: "CAS-2026-004",
        type: "caso",
        title: "Contrato de Arrendamiento Local — San Benito",
        categoryId: "arrendamiento",
        client: "Café Altura San Benito",
        phone: "+503 7827-3645",
        email: "contacto@cafealtura.sv",
        date: isoDaysAgo(1),
        deadline: isoDaysAhead(4),
        status: "en_proceso",
        priority: "normal",
        price: 175,
        paid: 0,
        includeIva: false,
        notes: "Pendiente copia de DUI del fiador solidario.",
        steps: [
          { text: "Verificación de DUI/NIT de arrendatario y fiador", done: true },
          { text: "Redacción de cláusulas y acta notarial de reconocimiento", done: false },
          { text: "Firma de partes y entrega de inventario", done: false }
        ],
        completedAt: null
      },
      {
        id: "rec-111",
        folio: "ESC-2026-007",
        type: "escritura",
        title: "Acta Notarial de Declaración Jurada",
        categoryId: "acta_notarial",
        client: "Carla Sofía Lemus",
        phone: "+503 7901-6543",
        email: "cslemus@correo.sv",
        date: isoDaysAgo(92),
        deadline: isoDaysAgo(90),
        status: "completado",
        priority: "normal",
        price: 50,
        paid: 50,
        includeIva: false,
        notes: "Entregada en el mismo día con sello de notario.",
        steps: [
          { text: "Revisión de DUI y hechos a hacer constar", done: true },
          { text: "Redacción y firma del acta notarial", done: true },
          { text: "Entrega de documento sellado", done: true }
        ],
        completedAt: new Date(Date.now() - 86400000 * 90).toISOString()
      }
    ];
  }

  window.LexData = {
    CURRENCIES,
    DEFAULT_TARIFFS,
    createReferenceTariffs,
    RANKS,
    BADGES,
    createSampleRecords
  };
})();
