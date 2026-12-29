/* ============================================================================
   LegalTech — Main Application Controller
   Desarrollado por LatamTech
   Zero-dependency ES6+, LocalStorage persistence, Game-Feel FX, Print & Export
   ============================================================================ */
(function () {
  "use strict";

  const STORAGE_KEY = "legaltech_sv_clean_v1";
  const VIEW_META = {
    dashboard: { title: "Resumen Ejecutivo", subtitle: "Control integral de tus casos, escrituras y honorarios (todo inicia en 0)" },
    records: { title: "Casos y Escrituras", subtitle: "Marca avances, edita precios al instante y gestiona tu tablero" },
    inventory: { title: "Inventario de Archivos", subtitle: "Subí archivos desde PC o USB (se guarda copia) y anotá el monto cobrado por cada escritura o caso" },
    pricing: { title: "Tarifario de Honorarios", subtitle: "Personaliza precios base (inician en $0) y cotiza escrituras en segundos" },
    finance: { title: "Finanzas y Cobros", subtitle: "Seguimiento de ingresos, anticipos, deudas y estado de cuenta" },
    achievements: { title: "Rango y Logros", subtitle: "Tu progreso profesional, racha de cierres e insignias desbloqueadas" }
  };

  const STATUS_LABELS = {
    en_proceso: "En proceso",
    por_firmar: "Por firmar",
    completado: "Completado"
  };

  const DEFAULT_SETTINGS = {
    firmName: "Mi Oficina Jurídica y Notarial",
    lawyerName: "Abogado y Notario",
    currency: "USD",
    monthlyGoal: 0,
    ivaRate: 13,
    autoLockMin: 15,
    sound: true,
    fx: true,
    theme: "dark"
  };

  const DEFAULT_BASE_TOTALS = {
    deedsCompleted: 0,
    casesClosed: 0,
    billed: 0,
    paid: 0,
    debt: 0
  };

  let currentUser = null;
  let inactivityTimer = null;
  let state = createEmptyState();
  let activeView = "dashboard";
  let recordsMode = "list"; // list | kanban
  let filters = {
    search: "",
    type: "all",       // all | escritura | caso
    status: "all",     // all | en_proceso | por_firmar | completado
    payment: "all",    // all | pagado | anticipo | pendiente
    sort: "date_desc"
  };

  let editingId = null;
  let drawerType = "escritura";
  let drawerSteps = [];
  let unlockedCache = new Set();
  let lastGoalHit = false;
  let calcState = { tariffId: "compraventa", qty: 1, extras: 0, includeIva: true };
  let inlineEditId = null;
  let payModalId = null;
  let financeFilter = "unpaid"; // unpaid | all
  let invFilter = "all"; // all | escritura | caso

  /* ---------------- Persistent File Store (IndexedDB for browser fallback) ---------------- */
  const LexFileStore = {
    dbPromise: null,
    open() {
      if (this.dbPromise) return this.dbPromise;
      this.dbPromise = new Promise((resolve, reject) => {
        if (!window.indexedDB) return reject(new Error("IndexedDB no disponible"));
        const req = window.indexedDB.open("LegalTechFilesDB", 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      return this.dbPromise;
    },
    async put(key, blob) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").put(blob, key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },
    async get(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readonly");
        const req = tx.objectStore("files").get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    },
    async remove(key) {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").delete(key);
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    },
    async clearAll() {
      const db = await this.open();
      return new Promise((resolve, reject) => {
        const tx = db.transaction("files", "readwrite");
        tx.objectStore("files").clear();
        tx.oncomplete = () => resolve(true);
        tx.onerror = () => reject(tx.error);
      });
    }
  };

  function isDesktopHost() {
    return !!(window.pywebview && window.pywebview.api && typeof window.pywebview.api.pick_and_copy_inventory_files === "function");
  }

  function formatFileSize(bytes) {
    const b = Number(bytes) || 0;
    if (b <= 0) return "—";
    if (b < 1024) return `${b} B`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
    return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  }

  function getFileIcon(ext) {
    const e = (ext || "").toLowerCase();
    if (e === ".pdf") return "📕";
    if ([".doc", ".docx", ".rtf", ".odt"].includes(e)) return "📘";
    if ([".xls", ".xlsx", ".csv", ".ods"].includes(e)) return "📗";
    if ([".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp"].includes(e)) return "🖼️";
    if ([".zip", ".rar", ".7z"].includes(e)) return "🗜️";
    if (!e) return "📝";
    return "📄";
  }

  /* ---------------- Utilities ---------------- */
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function userStorageKey() {
    if (!currentUser || !currentUser.userId) return "";
    return `legaltech_user_data_${currentUser.userId}`;
  }

  function userFileKey(fileId) {
    if (!currentUser || !currentUser.userId) return fileId;
    return `${currentUser.userId}::${fileId}`;
  }

  function createEmptyState() {
    return {
      version: 4,
      settings: { ...DEFAULT_SETTINGS },
      baseTotals: { ...DEFAULT_BASE_TOTALS },
      tariffs: JSON.parse(JSON.stringify(window.LexData.DEFAULT_TARIFFS)),
      records: [],
      inventory: []
    };
  }

  function normalizeState(parsed) {
    if (parsed && Array.isArray(parsed.records)) {
      return {
        version: 4,
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
        baseTotals: { ...DEFAULT_BASE_TOTALS, ...(parsed.baseTotals || {}) },
        tariffs: Array.isArray(parsed.tariffs) && parsed.tariffs.length
          ? parsed.tariffs
          : JSON.parse(JSON.stringify(window.LexData.DEFAULT_TARIFFS)),
        records: parsed.records,
        inventory: Array.isArray(parsed.inventory) ? parsed.inventory : []
      };
    }
    return createEmptyState();
  }

  function loadStateForUser(user) {
    currentUser = user || null;
    if (!currentUser) return createEmptyState();
    try {
      const raw = localStorage.getItem(userStorageKey());
      if (raw) {
        return normalizeState(JSON.parse(raw));
      }
    } catch (_) {
      // Fallback to clean zero state for this new user
    }
    const fresh = createEmptyState();
    if (user.displayName) fresh.settings.lawyerName = user.displayName;
    return fresh;
  }

  function saveState() {
    if (!currentUser) return;
    try {
      const json = JSON.stringify(state);
      localStorage.setItem(userStorageKey(), json);
      // Mirror-save encrypted per-user state to disk inside LegalTech.exe
      if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.save_state === "function") {
        window.pywebview.api.save_state(json).catch(() => {});
      }
    } catch (_) {
      toast("No se pudo guardar localmente (almacenamiento lleno).", "error");
    }
  }

  function getCurrency() {
    return window.LexData.CURRENCIES[state.settings.currency] || window.LexData.CURRENCIES.USD;
  }

  function formatMoney(val, compact) {
    const num = Number(val) || 0;
    const cur = getCurrency();
    if (compact && Math.abs(num) >= 1000) {
      const k = num / 1000;
      return `${cur.symbol}${Number.isInteger(k) ? k : k.toFixed(1)}k`;
    }
    try {
      return new Intl.NumberFormat(cur.locale, {
        style: "currency",
        currency: state.settings.currency,
        maximumFractionDigits: num % 1 === 0 ? 0 : 2
      }).format(num);
    } catch (_) {
      return `${cur.symbol}${num.toFixed(2)}`;
    }
  }

  function formatDate(iso) {
    if (!iso) return "—";
    const parts = iso.slice(0, 10).split("-");
    if (parts.length !== 3) return iso;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function getPaymentStatus(rec) {
    const price = Number(rec.price) || 0;
    const paid = Number(rec.paid) || 0;
    if (price > 0 && paid >= price) return "pagado";
    if (paid > 0 && paid < price) return "anticipo";
    return "pendiente";
  }

  function getPaymentLabel(st) {
    if (st === "pagado") return "Pagado";
    if (st === "anticipo") return "Anticipo";
    return "Pendiente";
  }

  function getTariff(id) {
    return state.tariffs.find((t) => t.id === id) || null;
  }

  function generateFolio(type) {
    const prefix = type === "escritura" ? "ESC" : "CAS";
    const year = new Date().getFullYear();
    const nums = state.records
      .filter((r) => r.type === type && typeof r.folio === "string")
      .map((r) => {
        const m = r.folio.match(/(\d+)$/);
        return m ? Number(m[1]) : 0;
      });
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    return `${prefix}-${year}-${String(next).padStart(3, "0")}`;
  }

  function getStepsProgress(rec) {
    const steps = Array.isArray(rec.steps) ? rec.steps : [];
    if (!steps.length) return { done: 0, total: 0, pct: rec.status === "completado" ? 100 : 0 };
    const done = steps.filter((s) => s.done).length;
    return { done, total: steps.length, pct: Math.round((done / steps.length) * 100) };
  }

  /* ---------------- Stats, XP & Achievements ---------------- */
  function computeStats() {
    const now = new Date();
    const curMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

    const base = state.baseTotals || DEFAULT_BASE_TOTALS;
    const baseDeeds = Math.max(0, Number(base.deedsCompleted) || 0);
    const baseCases = Math.max(0, Number(base.casesClosed) || 0);
    const baseBilled = Math.max(0, Number(base.billed) || 0);
    const basePaid = Math.max(0, Number(base.paid) || 0);
    const baseDebt = Math.max(0, Number(base.debt) || 0);
    const hasBaseData = baseDeeds > 0 || baseCases > 0 || baseBilled > 0 || basePaid > 0 || baseDebt > 0;

    let recBilled = 0;
    let recPaid = 0;
    let recDebt = 0;
    let recCompleted = 0;
    let recDeedsDone = 0;
    let monthBilled = 0;
    let monthPaid = 0;
    let pendingCount = 0;
    let paidCount = 0;
    let maxPrice = 0;
    let stepsDone = 0;

    state.records.forEach((r) => {
      const p = Number(r.price) || 0;
      const paid = Math.min(Number(r.paid) || 0, p || Number(r.paid) || 0);
      recBilled += p;
      recPaid += paid;
      recDebt += Math.max(0, p - paid);
      if (p > maxPrice) maxPrice = p;
      if (getPaymentStatus(r) === "pagado") paidCount++;

      const dKey = (r.date || (r.completedAt ? r.completedAt.slice(0, 10) : "")).slice(0, 7);
      if (dKey === curMonth) {
        monthBilled += p;
        monthPaid += paid;
      }

      if (r.status === "completado") {
        recCompleted++;
        if (r.type === "escritura") recDeedsDone++;
      } else {
        pendingCount++;
      }
      if (Array.isArray(r.steps)) {
        stepsDone += r.steps.filter((s) => s.done).length;
      }
    });

    const totalBilled = baseBilled + recBilled;
    const totalPaid = basePaid + recPaid;
    const totalPending = baseDebt + recDebt;
    const completedDeeds = baseDeeds + recDeedsDone;
    const completedCount = baseDeeds + baseCases + recCompleted;
    const totalRecordsCount = baseDeeds + baseCases + state.records.length;

    const goal = Number(state.settings.monthlyGoal) || 0;
    const goalPct = goal > 0 ? Math.round((monthBilled / goal) * 100) : 0;

    // Streak: consecutive recent completions inside last 30 days
    const streak = Math.min(
      recCompleted,
      state.records.filter((r) => r.status === "completado" && r.completedAt && (Date.now() - new Date(r.completedAt).getTime()) < 86400000 * 30).length
    );

    // XP Formula (starts strictly at 0 when empty!)
    const xp = completedCount * 140 + paidCount * 75 + stepsDone * 12 + state.records.length * 25;
    const ranks = window.LexData.RANKS;
    let rank = ranks[0];
    let nextRank = ranks[1] || null;
    for (let i = 0; i < ranks.length; i++) {
      if (xp >= ranks[i].minXP) {
        rank = ranks[i];
        nextRank = ranks[i + 1] || null;
      }
    }
    const xpIntoRank = xp - rank.minXP;
    const xpNeeded = nextRank ? nextRank.minXP - rank.minXP : 1;
    const xpPct = nextRank ? Math.min(100, Math.round((xpIntoRank / xpNeeded) * 100)) : 100;

    return {
      totalBilled,
      totalPaid,
      totalPending,
      monthBilled,
      monthPaid,
      completedCount,
      totalRecordsCount,
      pendingCount,
      completedDeeds,
      paidCount,
      maxPrice,
      goal,
      goalPct,
      hasBaseData,
      baseDeeds,
      baseCases,
      baseBilled,
      basePaid,
      baseDebt,
      streak,
      xp,
      rank,
      nextRank,
      xpPct
    };
  }

  function syncAchievements(notifyNew) {
    const stats = computeStats();
    const newlyUnlocked = [];
    window.LexData.BADGES.forEach((b) => {
      const ok = b.check(stats);
      if (ok && !unlockedCache.has(b.id)) {
        unlockedCache.add(b.id);
        if (notifyNew) newlyUnlocked.push(b);
      } else if (!ok && unlockedCache.has(b.id)) {
        unlockedCache.delete(b.id);
      }
    });
    if (notifyNew && newlyUnlocked.length) {
      newlyUnlocked.forEach((b) => {
        toast(`${b.icon} Logro desbloqueado: ${b.title}`, "success");
      });
      if (state.settings.sound) window.LexAudio.fanfare();
    }
    if (notifyNew && stats.goal > 0 && stats.goalPct >= 100 && !lastGoalHit) {
      lastGoalHit = true;
      launchParticles(70);
      toast("🚀 ¡Felicidades! Alcanzaste tu meta mensual de honorarios.", "success");
    } else if (stats.goal === 0 || stats.goalPct < 100) {
      lastGoalHit = false;
    }
  }

  /* ---------------- Game-Feel Visual FX ---------------- */
  let stampTimer = null;
  function triggerStampCelebration(labelText) {
    if (!state.settings.fx) return;
    const overlay = document.getElementById("stamp-overlay");
    const label = document.getElementById("stamp-label");
    if (overlay && label) {
      label.textContent = labelText || "COMPLETADA";
      overlay.classList.remove("show");
      void overlay.offsetWidth; // Restart animation cleanly
      overlay.classList.add("show");
      clearTimeout(stampTimer);
      stampTimer = setTimeout(() => overlay.classList.remove("show"), 1300);
    }
    launchParticles(48);
  }

  function launchParticles(count) {
    if (!state.settings.fx) return;
    const canvas = document.getElementById("fx-canvas");
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const colors = ["#d4af37", "#ecd06f", "#10b981", "#f59e0b", "#ffffff"];
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const parts = Array.from({ length: count || 42 }, () => {
      const angle = Math.random() * Math.PI * 2;
      const speed = 3 + Math.random() * 8.5;
      return {
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 3.5,
        size: 4 + Math.random() * 5,
        color: colors[Math.floor(Math.random() * colors.length)],
        life: 1,
        decay: 0.015 + Math.random() * 0.015,
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 0.25
      };
    });

    function frame() {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      let alive = false;
      parts.forEach((p) => {
        if (p.life <= 0) return;
        alive = true;
        p.x += p.vx;
        p.y += p.vy;
        p.vy += 0.22;
        p.vx *= 0.985;
        p.rot += p.vRot;
        p.life -= p.decay;
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
        ctx.restore();
      });
      if (alive) requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
    requestAnimationFrame(frame);
  }

  /* ---------------- Toast with Undo ---------------- */
  function toast(message, kind, undoCallback) {
    const container = document.getElementById("toast-container");
    if (!container) return;
    const el = document.createElement("div");
    el.className = `toast ${kind || ""}`;
    el.innerHTML = `<span>${esc(message)}</span>`;
    if (undoCallback) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "toast-undo";
      btn.textContent = "Deshacer";
      btn.addEventListener("click", () => {
        undoCallback();
        el.remove();
      });
      el.appendChild(btn);
    }
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateX(20px)";
      el.style.transition = "all 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, undoCallback ? 5200 : 3200);
  }

  /* ---------------- Animated Count-Up ---------------- */
  function animateValue(el, target, formatter, duration) {
    if (!el) return;
    const start = performance.now();
    const dur = duration || 480;
    function step(now) {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      el.textContent = formatter(target * eased);
      if (t < 1) requestAnimationFrame(step);
      else el.textContent = formatter(target);
    }
    requestAnimationFrame(step);
  }

  /* ---------------- Filtering & Sorting ---------------- */
  function getFilteredRecords() {
    const q = filters.search.trim().toLowerCase();
    return state.records
      .filter((r) => {
        if (filters.type !== "all" && r.type !== filters.type) return false;
        if (filters.status !== "all" && r.status !== filters.status) return false;
        if (filters.payment !== "all" && getPaymentStatus(r) !== filters.payment) return false;
        if (q) {
          const cat = getTariff(r.categoryId);
          const hay = [r.title, r.folio, r.client, r.notes, cat ? cat.name : ""].join(" ").toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        switch (filters.sort) {
          case "price_desc": return (Number(b.price) || 0) - (Number(a.price) || 0);
          case "price_asc": return (Number(a.price) || 0) - (Number(b.price) || 0);
          case "client_asc": return (a.client || "").localeCompare(b.client || "", "es");
          case "status": {
            const ord = { por_firmar: 0, en_proceso: 1, completado: 2 };
            return (ord[a.status] ?? 9) - (ord[b.status] ?? 9);
          }
          case "date_asc": return (a.date || "").localeCompare(b.date || "");
          default: return (b.date || "").localeCompare(a.date || "");
        }
      });
  }

  /* ---------------- Core Mutations ---------------- */
  function toggleComplete(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const prevStatus = rec.status;
    const prevCompletedAt = rec.completedAt;
    const prevSteps = JSON.parse(JSON.stringify(rec.steps || []));

    if (rec.status === "completado") {
      rec.status = "en_proceso";
      rec.completedAt = null;
      if (state.settings.sound) window.LexAudio.softDown();
      toast(`"${rec.title}" regresó a En proceso.`, "warn");
    } else {
      rec.status = "completado";
      rec.completedAt = new Date().toISOString();
      if (Array.isArray(rec.steps) && rec.steps.length) {
        rec.steps.forEach((s) => (s.done = true));
      }
      if (state.settings.sound) window.LexAudio.stamp();
      triggerStampCelebration(rec.type === "escritura" ? "CERTIFICADA" : "CERRADO");
      toast(
        rec.type === "escritura" ? `Escritura ${rec.folio} completada (+140 XP)` : `Caso ${rec.folio} cerrado (+140 XP)`,
        "success",
        () => {
          rec.status = prevStatus;
          rec.completedAt = prevCompletedAt;
          rec.steps = prevSteps;
          saveState();
          renderAll();
        }
      );
    }

    saveState();
    syncAchievements(true);
    renderAll();
  }

  function cyclePayment(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const st = getPaymentStatus(rec);
    const price = Number(rec.price) || 0;
    if (st === "pendiente") {
      rec.paid = Math.round(price * 0.5 * 100) / 100;
      if (state.settings.sound) window.LexAudio.tick();
      toast(`Anticipo 50% registrado (${formatMoney(rec.paid)})`, "warn");
    } else if (st === "anticipo") {
      rec.paid = price;
      if (state.settings.sound) window.LexAudio.coin();
      toast(`¡Pago completo registrado! (${formatMoney(price)})`, "success");
    } else {
      rec.paid = 0;
      if (state.settings.sound) window.LexAudio.softDown();
      toast("Cobro marcado como pendiente.", "");
    }
    saveState();
    syncAchievements(true);
    renderAll();
  }

  function updatePriceInline(id, newPrice) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const val = Math.max(0, Number(newPrice) || 0);
    const wasPaid = getPaymentStatus(rec) === "pagado";
    rec.price = val;
    if (wasPaid) rec.paid = val;
    saveState();
    if (state.settings.sound) window.LexAudio.coin();
    toast(`Precio actualizado a ${formatMoney(val)}`, "success");
    inlineEditId = null;
    syncAchievements(true);
    renderAll();
  }

  function moveRecordStatus(id, newStatus) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec || rec.status === newStatus) return;
    if (newStatus === "completado") {
      toggleComplete(id);
      return;
    }
    rec.status = newStatus;
    rec.completedAt = null;
    if (state.settings.sound) window.LexAudio.tick();
    saveState();
    renderAll();
  }

  function deleteRecord(id) {
    const idx = state.records.findIndex((r) => r.id === id);
    if (idx === -1) return;
    const removed = state.records[idx];
    state.records.splice(idx, 1);
    saveState();
    if (state.settings.sound) window.LexAudio.softDown();
    closeDrawer();
    renderAll();
    toast(`Eliminado: ${removed.folio}`, "warn", () => {
      state.records.splice(idx, 0, removed);
      saveState();
      renderAll();
    });
  }

  /* ---------------- Theme, Sound & Shell Chrome ---------------- */
  function applySettingsToChrome() {
    document.documentElement.setAttribute("data-theme", state.settings.theme || "dark");
    window.LexAudio.setEnabled(!!state.settings.sound);

    const firmEl = document.getElementById("sidebar-firm-name");
    if (firmEl) firmEl.textContent = state.settings.firmName || "Despacho Jurídico";

    document.getElementById("icon-sun").classList.toggle("hidden", state.settings.theme === "light");
    document.getElementById("icon-moon").classList.toggle("hidden", state.settings.theme !== "light");
    document.getElementById("icon-sound-on").classList.toggle("hidden", !state.settings.sound);
    document.getElementById("icon-sound-off").classList.toggle("hidden", !!state.settings.sound);

    const stats = computeStats();
    document.getElementById("nav-badge-pending").textContent = stats.pendingCount;
    const invBadge = document.getElementById("nav-badge-inventory");
    if (invBadge) invBadge.textContent = (state.inventory || []).length;

    // Active user pill in sidebar
    if (currentUser) {
      const unameEl = document.getElementById("sidebar-user-name");
      const uhandleEl = document.getElementById("sidebar-user-handle");
      const uavatarEl = document.getElementById("sidebar-user-avatar");
      if (unameEl) unameEl.textContent = currentUser.displayName || currentUser.username || "Usuario";
      if (uhandleEl) {
        uhandleEl.textContent = `@${currentUser.username || "local"}`;
      }
      if (uavatarEl) {
        const initial = ((currentUser.displayName || currentUser.username || "U").trim()[0] || "U").toUpperCase();
        uavatarEl.textContent = initial;
      }
    }
    document.getElementById("sidebar-rank-icon").textContent = stats.rank.icon;
    document.getElementById("sidebar-rank-title").textContent = stats.rank.title;
    document.getElementById("sidebar-rank-lvl").textContent = `Nv. ${stats.rank.level}`;
    document.getElementById("sidebar-xp-fill").style.width = `${stats.xpPct}%`;
    document.getElementById("sidebar-xp-text").textContent = stats.nextRank
      ? `${stats.xp} / ${stats.nextRank.minXP} XP`
      : `${stats.xp} XP · MÁX`;
    document.getElementById("sidebar-streak").textContent = `🔥 ${stats.streak}`;
  }

  function switchView(view) {
    if (!VIEW_META[view]) return;
    activeView = view;
    document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
    document.getElementById(`view-${view}`).classList.add("active");

    document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });

    document.getElementById("page-title").textContent = VIEW_META[view].title;
    document.getElementById("page-subtitle").textContent = VIEW_META[view].subtitle;
    document.getElementById("sidebar").classList.remove("open");

    renderActiveView();
  }

  function renderAll() {
    applySettingsToChrome();
    renderActiveView();
  }

  function renderActiveView() {
    if (activeView === "dashboard") renderDashboard();
    else if (activeView === "records") renderRecords();
    else if (activeView === "inventory") renderInventory();
    else if (activeView === "pricing") renderPricing();
    else if (activeView === "finance") renderFinance();
    else if (activeView === "achievements") renderAchievements();
  }

  /* ---------------- VIEW 2.5: INVENTORY (FILES + BLANK PRICE INPUTS) ---------------- */
  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        const idx = res.indexOf(",");
        resolve(idx >= 0 ? res.slice(idx + 1) : res);
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }

  async function ingestBrowserFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let added = 0;
    for (const file of files) {
      const extMatch = file.name.match(/(\.[^.]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : "";
      try {
        let meta = null;
        if (isDesktopHost() && typeof window.pywebview.api.save_inventory_file_base64 === "function") {
          const b64 = await fileToBase64(file);
          const res = await window.pywebview.api.save_inventory_file_base64(file.name, b64);
          if (res && res.ok && res.file) meta = res.file;
        }
        if (!meta) {
          const fileId = "invf-" + Date.now() + "-" + Math.random().toString(36).slice(2, 7);
          await LexFileStore.put(userFileKey(fileId), file);
          meta = {
            fileId,
            storage: "idb",
            storedName: "",
            fileName: file.name,
            size: file.size,
            ext,
            mime: file.type || "application/octet-stream",
            uploadedAt: new Date().toISOString()
          };
        }
        state.inventory.unshift({
          id: "inv-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          type: "escritura",
          description: "",
          charged: "", // Recuadro en blanco editable manualmente por cada abogado
          ...meta
        });
        added++;
      } catch (_) {
        toast(`No se pudo guardar copia de "${file.name}".`, "error");
      }
    }
    if (added > 0) {
      saveState();
      if (state.settings.sound) window.LexAudio.pop();
      toast(`${added} archivo${added === 1 ? "" : "s"} guardado${added === 1 ? "" : "s"} en Inventario (copia local).`, "success");
      renderAll();
    }
  }

  async function pickDesktopOrBrowserFiles() {
    if (isDesktopHost()) {
      const res = await window.pywebview.api.pick_and_copy_inventory_files();
      if (res && !res.ok) {
        toast(res.error || "No se pudieron copiar los archivos.", "error");
        return;
      }
      if (!res || res.canceled || !res.files || !res.files.length) return;
      res.files.forEach((f) => {
        state.inventory.unshift({
          id: "inv-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
          type: "escritura",
          description: "",
          charged: "", // Recuadro en blanco editable manualmente
          ...f
        });
      });
      saveState();
      if (state.settings.sound) window.LexAudio.pop();
      toast(`${res.files.length} copia${res.files.length === 1 ? "" : "s"} guardada${res.files.length === 1 ? "" : "s"} dentro de la App.`, "success");
      renderAll();
    } else {
      const inp = document.getElementById("inv-file-input");
      if (inp) inp.click();
    }
  }

  async function openOrDownloadInventoryFile(item) {
    if (!item || !item.fileId) return;
    if (item.storage === "disk" && window.pywebview && window.pywebview.api) {
      const res = await window.pywebview.api.open_inventory_file(item.storedName);
      if (!res || !res.ok) toast((res && res.error) || "No se pudo abrir la copia.", "error");
      return;
    }
    try {
      const blob = await LexFileStore.get(userFileKey(item.fileId));
      if (!blob) {
        toast("La copia del archivo no se encontró en este navegador.", "warn");
        return;
      }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = item.fileName || "archivo";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      toast(`Copia abierta/descargada: ${item.fileName}`, "success");
    } catch (_) {
      toast("No se pudo recuperar el archivo guardado.", "error");
    }
  }

  async function exportInventoryFileCopy(item) {
    if (!item || !item.fileId) return;
    if (item.storage === "disk" && window.pywebview && window.pywebview.api && typeof window.pywebview.api.export_inventory_file === "function") {
      const res = await window.pywebview.api.export_inventory_file(item.storedName, item.fileName);
      if (res && res.saved) toast(`Copia exportada en: ${res.path}`, "success");
      else if (res && !res.ok) toast(res.error || "Error al exportar copia.", "error");
      return;
    }
    await openOrDownloadInventoryFile(item);
  }

  async function deleteInventoryItem(id) {
    const idx = state.inventory.findIndex((x) => x.id === id);
    if (idx === -1) return;
    const item = state.inventory[idx];
    if (!confirm(`¿Eliminar "${item.fileName || item.description || "este registro"}" del inventario y borrar su copia guardada?`)) return;
    if (item.storage === "disk" && item.storedName && window.pywebview && window.pywebview.api) {
      await window.pywebview.api.delete_inventory_file(item.storedName).catch(() => {});
    } else if (item.storage === "idb" && item.fileId) {
      await LexFileStore.remove(userFileKey(item.fileId)).catch(() => {});
    }
    state.inventory.splice(idx, 1);
    saveState();
    if (state.settings.sound) window.LexAudio.softDown();
    toast("Elemento eliminado del inventario.", "warn");
    renderAll();
  }

  function exportInventoryCSV() {
    const header = ["Archivo", "Tipo", "Descripción / N.° Escritura o Caso", "Cantidad Cobrada", "Tamaño", "Fecha Guardado", "Copia Guardada"];
    const rows = (state.inventory || []).map((it) => [
      it.fileName || "Sin archivo",
      it.type === "caso" ? "Caso Judicial" : "Escritura",
      it.description || "",
      it.charged !== "" && it.charged !== null && it.charged !== undefined ? it.charged : "",
      it.size ? formatFileSize(it.size) : "",
      it.uploadedAt ? formatDate(it.uploadedAt) : "",
      it.fileId ? "Sí" : "No"
    ].map((v) => window.LexAuth.csvSafe(v)).join(","));
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    downloadBlob(csv, `LegalTech_Inventario_${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8");
    toast("Inventario CSV exportado (listo para Excel).", "success");
  }

  function computeInventoryTotals() {
    const items = state.inventory || [];
    let deeds = 0, cases = 0, totalCharged = 0, filesStored = 0;
    items.forEach((it) => {
      if (it.type === "caso") cases++;
      else deeds++;
      if (it.fileId) filesStored++;
      const n = parseFloat(it.charged);
      if (!isNaN(n) && n > 0) totalCharged += n;
    });
    return { total: items.length, deeds, cases, totalCharged, filesStored };
  }

  function renderInventory() {
    const el = document.getElementById("view-inventory");
    const cur = getCurrency();
    const q = filters.search.trim().toLowerCase();
    const items = (state.inventory || []).filter((it) => {
      if (invFilter !== "all" && it.type !== invFilter) return false;
      if (q) {
        const hay = [it.fileName, it.description, it.type].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const totals = computeInventoryTotals();

    el.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Archivos Guardados</span><div class="kpi-icon blue">🗂️</div></div>
          <div class="kpi-value" id="inv-kpi-files">${totals.filesStored}</div>
          <div class="kpi-meta">Copias locales seguras en la App</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Escrituras en Inventario</span><div class="kpi-icon gold">📜</div></div>
          <div class="kpi-value" id="inv-kpi-deeds">${totals.deeds}</div>
          <div class="kpi-meta">Editables manualmente</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Casos Judiciales</span><div class="kpi-icon amber">⚖️</div></div>
          <div class="kpi-value" id="inv-kpi-cases">${totals.cases}</div>
          <div class="kpi-meta">Registrados en inventario</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-top"><span class="kpi-label">Total Cobrado (Inventario)</span><div class="kpi-icon emerald">💵</div></div>
          <div class="kpi-value" id="inv-kpi-total" style="color:var(--emerald)">${formatMoney(totals.totalCharged)}</div>
          <div class="kpi-meta">Suma en tiempo real de tus montos</div>
        </div>
      </div>

      <div class="inv-dropzone" id="inv-dropzone">
        <div class="inv-drop-icon">📂</div>
        <h3 class="inv-drop-title">Subí archivos desde tu PC o memoria USB</h3>
        <p class="inv-drop-sub">PDF, Word, Excel, imágenes u otros documentos. Se guarda una <strong>copia permanente</strong> dentro de la App aunque desconectés la USB o movás el archivo original.</p>
        <div class="inv-drop-actions">
          <button type="button" class="btn btn-primary" id="inv-btn-upload">📁 Subir archivos (PC / USB)</button>
          <button type="button" class="btn btn-secondary" id="inv-btn-add-row">+ Agregar fila en blanco</button>
          ${isDesktopHost() ? `<button type="button" class="btn btn-secondary" id="inv-btn-open-folder">🗂️ Abrir carpeta de copias</button>` : ""}
        </div>
        <input type="file" id="inv-file-input" multiple hidden />
      </div>

      <div class="toolbar">
        <div class="filters-row">
          <div class="filter-tabs" role="tablist">
            <button type="button" class="filter-tab ${invFilter === "all" ? "active" : ""}" data-if="all">Todos (${totals.total})</button>
            <button type="button" class="filter-tab ${invFilter === "escritura" ? "active" : ""}" data-if="escritura">📜 Escrituras (${totals.deeds})</button>
            <button type="button" class="filter-tab ${invFilter === "caso" ? "active" : ""}" data-if="caso">⚖️ Casos Judiciales (${totals.cases})</button>
          </div>
        </div>
        <div class="filters-row">
          <button type="button" class="btn btn-secondary btn-sm" id="inv-btn-csv">↓ Exportar Inventario CSV</button>
        </div>
      </div>

      ${items.length ? `
        <div class="table-wrap">
          <table class="records-table">
            <thead>
              <tr>
                <th>Archivo / Copia</th>
                <th>Tipo</th>
                <th>Descripción / N.° Escritura o Caso</th>
                <th>Cantidad cobrada (manual)</th>
                <th style="text-align:right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              ${items.map((it) => {
                const chargedVal = (it.charged !== "" && it.charged !== null && it.charged !== undefined) ? it.charged : "";
                return `
                  <tr data-inv-row="${esc(it.id)}">
                    <td>
                      <div class="inv-file-cell">
                        <div class="inv-file-icon">${getFileIcon(it.ext)}</div>
                        <div class="inv-file-meta">
                          <span class="inv-file-name" title="${esc(it.fileName || "Registro sin archivo")}">${esc(it.fileName || "Registro manual")}</span>
                          <span class="inv-file-sub">
                            ${it.fileId ? `<span class="inv-copy-ok">✓ Copia guardada</span>` : `<span class="inv-no-file">Sin archivo</span>`}
                            ${it.size ? `<span>· ${formatFileSize(it.size)}</span>` : ""}
                            ${it.uploadedAt ? `<span>· ${formatDate(it.uploadedAt)}</span>` : ""}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <select class="inv-type-sel" data-inv-type="${esc(it.id)}" aria-label="Tipo">
                        <option value="escritura" ${it.type !== "caso" ? "selected" : ""}>📜 Escritura</option>
                        <option value="caso" ${it.type === "caso" ? "selected" : ""}>⚖️ Caso Judicial</option>
                      </select>
                    </td>
                    <td>
                      <input type="text" class="inv-text-input" data-inv-desc="${esc(it.id)}" value="${esc(it.description || "")}" placeholder="Ej. Escritura #12 — Compraventa..." />
                    </td>
                    <td>
                      <div class="inv-price-wrap">
                        <span class="inv-price-sym">${esc(cur.symbol)}</span>
                        <input type="number" min="0" step="any" class="inv-price-input" data-inv-price="${esc(it.id)}" value="${esc(chargedVal)}" placeholder="Escribir..." aria-label="Cantidad cobrada" />
                      </div>
                    </td>
                    <td style="text-align:right;white-space:nowrap">
                      <div class="row-actions" style="justify-content:flex-end">
                        ${it.fileId ? `
                          <button type="button" class="icon-btn" data-inv-open="${esc(it.id)}" title="${it.storage === "disk" ? "Abrir copia guardada" : "Descargar copia guardada"}">
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                          </button>
                          ${it.storage === "disk" ? `
                            <button type="button" class="icon-btn" data-inv-export="${esc(it.id)}" title="Guardar copia en otra carpeta o USB">
                              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                            </button>
                          ` : ""}
                        ` : ""}
                        <button type="button" class="icon-btn" data-inv-del="${esc(it.id)}" title="Eliminar registro y copia">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join("")}
            </tbody>
          </table>
        </div>
      ` : `
        <div class="card empty-state">
          <div class="empty-state-icon">📁</div>
          <h3>Tu inventario está vacío</h3>
          <p>Subí archivos desde tu PC o USB para guardar una copia aquí y anotar manualmente cuánto cobraste por cada escritura o caso judicial.</p>
          <button type="button" class="btn btn-primary" id="inv-empty-upload">+ Subir primer archivo</button>
        </div>
      `}
    `;

    const dz = document.getElementById("inv-dropzone");
    const fileInput = document.getElementById("inv-file-input");

    document.getElementById("inv-btn-upload").addEventListener("click", (e) => {
      e.stopPropagation();
      pickDesktopOrBrowserFiles();
    });
    const emptyUp = document.getElementById("inv-empty-upload");
    if (emptyUp) emptyUp.addEventListener("click", () => pickDesktopOrBrowserFiles());

    document.getElementById("inv-btn-add-row").addEventListener("click", (e) => {
      e.stopPropagation();
      state.inventory.unshift({
        id: "inv-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        type: "escritura",
        description: "",
        charged: "", // Recuadro en blanco editable
        fileId: "",
        storage: "none",
        storedName: "",
        fileName: "",
        size: 0,
        ext: "",
        uploadedAt: new Date().toISOString()
      });
      saveState();
      if (state.settings.sound) window.LexAudio.tick();
      renderAll();
    });

    const openFolderBtn = document.getElementById("inv-btn-open-folder");
    if (openFolderBtn) {
      openFolderBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        window.pywebview.api.open_inventory_folder().catch(() => {});
      });
    }

    document.getElementById("inv-btn-csv").addEventListener("click", exportInventoryCSV);

    dz.addEventListener("click", () => pickDesktopOrBrowserFiles());
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("drag-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
    dz.addEventListener("drop", (e) => {
      e.preventDefault();
      dz.classList.remove("drag-over");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        ingestBrowserFiles(e.dataTransfer.files);
      }
    });

    if (fileInput) {
      fileInput.addEventListener("change", (e) => {
        if (e.target.files && e.target.files.length) {
          ingestBrowserFiles(e.target.files);
        }
        e.target.value = "";
      });
    }

    el.querySelectorAll("[data-if]").forEach((btn) =>
      btn.addEventListener("click", () => {
        invFilter = btn.dataset.if;
        if (state.settings.sound) window.LexAudio.tick();
        renderInventory();
      })
    );

    const refreshInvKpis = () => {
      const t = computeInventoryTotals();
      const kf = document.getElementById("inv-kpi-files");
      const kd = document.getElementById("inv-kpi-deeds");
      const kc = document.getElementById("inv-kpi-cases");
      const kt = document.getElementById("inv-kpi-total");
      if (kf) kf.textContent = t.filesStored;
      if (kd) kd.textContent = t.deeds;
      if (kc) kc.textContent = t.cases;
      if (kt) kt.textContent = formatMoney(t.totalCharged);
    };

    el.querySelectorAll("[data-inv-type]").forEach((sel) => {
      sel.addEventListener("change", () => {
        const it = state.inventory.find((x) => x.id === sel.dataset.invType);
        if (it) {
          it.type = sel.value;
          saveState();
          refreshInvKpis();
          renderInventory();
        }
      });
    });

    el.querySelectorAll("[data-inv-desc]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const it = state.inventory.find((x) => x.id === inp.dataset.invDesc);
        if (it) {
          it.description = inp.value;
          saveState();
        }
      });
    });

    el.querySelectorAll("[data-inv-price]").forEach((inp) => {
      inp.addEventListener("input", () => {
        const it = state.inventory.find((x) => x.id === inp.dataset.invPrice);
        if (it) {
          const v = inp.value.trim();
          it.charged = v === "" ? "" : Math.max(0, Number(v) || 0);
          saveState();
          refreshInvKpis();
        }
      });
      inp.addEventListener("change", () => {
        if (inp.value.trim() !== "" && state.settings.sound) window.LexAudio.coin();
      });
    });

    el.querySelectorAll("[data-inv-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = state.inventory.find((x) => x.id === btn.dataset.invOpen);
        openOrDownloadInventoryFile(it);
      });
    });

    el.querySelectorAll("[data-inv-export]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = state.inventory.find((x) => x.id === btn.dataset.invExport);
        exportInventoryFileCopy(it);
      });
    });

    el.querySelectorAll("[data-inv-del]").forEach((btn) => {
      btn.addEventListener("click", () => deleteInventoryItem(btn.dataset.invDel));
    });
  }

  /* ---------------- VIEW 1: DASHBOARD ---------------- */
  function renderDashboard() {
    const el = document.getElementById("view-dashboard");
    const stats = computeStats();
    const goal = stats.goal;
    const clampedGoalPct = Math.min(100, stats.goalPct);
    const pendingList = state.records
      .filter((r) => r.status !== "completado")
      .sort((a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"))
      .slice(0, 5);
    const recentDone = state.records
      .filter((r) => r.status === "completado")
      .sort((a, b) => (b.completedAt || b.date || "").localeCompare(a.completedAt || a.date || ""))
      .slice(0, 5);

    const monthName = new Intl.DateTimeFormat("es-SV", { month: "long", year: "numeric" }).format(new Date());
    const isAllZero = state.records.length === 0 && !stats.hasBaseData;

    el.innerHTML = `
      <div class="hero-banner">
        <div class="hero-card">
          <div>
            <div class="hero-eyebrow">${esc(monthName)} · ${esc(state.settings.lawyerName)}</div>
            <h2 class="hero-title">${isAllZero ? "Bienvenido a tu oficina jurídica digital" : "Tu oficina jurídica al día, con precisión y control"}</h2>
            <p class="hero-desc">
              ${isAllZero
                ? "Todo inicia en <strong>0</strong>. Registrá tus propias escrituras y casos, o editá tus <strong>datos base</strong> (escrituras previas, precios, cobros y deudas) desde aquí."
                : `Tenés <strong>${stats.pendingCount}</strong> trámite${stats.pendingCount === 1 ? "" : "s"} pendiente${stats.pendingCount === 1 ? "" : "s"} y <strong>${stats.completedCount}</strong> completado${stats.completedCount === 1 ? "" : "s"}.`}
            </p>
          </div>
          <div class="hero-actions">
            <button type="button" class="btn btn-primary" id="dash-new-deed">📜 Nueva Escritura</button>
            <button type="button" class="btn btn-secondary" id="dash-new-case">⚖️ Nuevo Caso</button>
            <button type="button" class="btn btn-secondary" id="dash-edit-base">✎ Editar datos base</button>
          </div>
        </div>

        <div class="goal-card">
          <div class="goal-header">
            <div>
              <div class="kpi-label">Meta Mensual de Honorarios</div>
              <div class="goal-numbers">
                <span class="goal-current" id="kpi-goal-curr">${formatMoney(stats.monthBilled)}</span>
                <span class="goal-target">${goal > 0 ? `de ${formatMoney(goal)}` : "· Sin meta definida"}</span>
              </div>
            </div>
            <span class="goal-pct-badge ${goal > 0 && stats.goalPct >= 100 ? "done" : ""}">${goal > 0 ? `${stats.goalPct}%` : "0%"}</span>
          </div>
          <div class="goal-track">
            <div class="goal-fill ${goal > 0 && stats.goalPct >= 100 ? "done" : ""}" style="width:${clampedGoalPct}%"></div>
          </div>
          <div class="goal-foot">
            <span>${goal <= 0 ? "Definí tu meta mensual para dar seguimiento." : stats.goalPct >= 100 ? "🎉 ¡Meta superada este mes!" : `Faltan ${formatMoney(Math.max(0, goal - stats.monthBilled))} para tu meta`}</span>
            <button type="button" class="link-btn" id="dash-edit-goal">✎ Editar meta</button>
          </div>
        </div>
      </div>

      <div class="kpi-grid">
        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar datos base">
          <div class="kpi-top">
            <span class="kpi-label">Total Facturado</span>
            <span class="kpi-edit-btn">✎ Editar</span>
          </div>
          <div class="kpi-value" id="kpi-billed">${formatMoney(0)}</div>
          <div class="kpi-meta"><span class="kpi-accent gold">${stats.totalRecordsCount}</span> registros totales${stats.baseBilled > 0 ? ` (incl. base)` : ""}</div>
        </div>

        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar cobros base">
          <div class="kpi-top">
            <span class="kpi-label">Cobrado</span>
            <span class="kpi-edit-btn">✎ Editar</span>
          </div>
          <div class="kpi-value" id="kpi-paid" style="color:var(--emerald)">${formatMoney(0)}</div>
          <div class="kpi-meta"><span class="kpi-accent emerald">${stats.paidCount}</span> liquidados al 100%${stats.basePaid > 0 ? ` (incl. base)` : ""}</div>
        </div>

        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar deuda / saldo pendiente base">
          <div class="kpi-top">
            <span class="kpi-label">Deuda / Por Cobrar</span>
            <span class="kpi-edit-btn">✎ Editar</span>
          </div>
          <div class="kpi-value" id="kpi-pending" style="color:var(--amber)">${formatMoney(0)}</div>
          <div class="kpi-meta"><span class="kpi-accent amber">${Math.max(0, state.records.length - stats.paidCount)}</span> expedientes con saldo${stats.baseDebt > 0 ? ` (incl. base)` : ""}</div>
        </div>

        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar escrituras o casos completados base">
          <div class="kpi-top">
            <span class="kpi-label">Escrituras / Casos Listos</span>
            <span class="kpi-edit-btn">✎ Editar</span>
          </div>
          <div class="kpi-value" id="kpi-done">0 / ${stats.totalRecordsCount}</div>
          <div class="kpi-meta"><span class="kpi-accent gold">${stats.completedDeeds}</span> escrituras completadas</div>
        </div>
      </div>

      <div class="charts-grid">
        <div class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">📊 Ingresos de los últimos 6 meses</h3>
              <span class="card-sub">Barra exterior: facturado · Relleno dorado: cobrado · Pasa el cursor para detalles</span>
            </div>
          </div>
          <div class="chart-container" id="chart-monthly"></div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">🎯 Honorarios por categoría</h3>
              <span class="card-sub">Principales áreas de ingreso</span>
            </div>
          </div>
          <div class="chart-container" id="chart-donut"></div>
        </div>
      </div>

      <div class="dash-bottom-grid">
        <div class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">⚡ Próximos por marcar como listos</h3>
              <span class="card-sub">Haz clic en el círculo para sellar y completar</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" id="dash-see-all">Ver todos →</button>
          </div>
          <div class="quick-list" id="dash-pending-list">
            ${pendingList.length ? pendingList.map((r) => renderQuickItem(r)).join("") : `<div class="empty-state" style="padding:20px"><h3>¡Todo al día!</h3><p>No tienes escrituras ni casos pendientes.</p></div>`}
          </div>
        </div>

        <div class="card">
          <div class="card-head">
            <div>
              <h3 class="card-title">🏅 Últimos sellados y completados</h3>
              <span class="card-sub">Historial reciente de cierres</span>
            </div>
          </div>
          <div class="quick-list">
            ${recentDone.length ? recentDone.map((r) => renderQuickItem(r)).join("") : `<div class="empty-state" style="padding:20px"><p>Completa tu primer registro para verlo aquí.</p></div>`}
          </div>
        </div>
      </div>
    `;

    // Animate KPI counters smoothly
    animateValue(document.getElementById("kpi-billed"), stats.totalBilled, (v) => formatMoney(v));
    animateValue(document.getElementById("kpi-paid"), stats.totalPaid, (v) => formatMoney(v));
    animateValue(document.getElementById("kpi-pending"), stats.totalPending, (v) => formatMoney(v));
    animateValue(
      document.getElementById("kpi-done"),
      stats.completedCount,
      (v) => `${Math.round(v)} / ${stats.totalRecordsCount}`,
      380
    );

    window.LexCharts.renderMonthlyChart(document.getElementById("chart-monthly"), state.records, goal, formatMoney);
    window.LexCharts.renderCategoryDonut(document.getElementById("chart-donut"), state.records, state.tariffs, formatMoney);

    document.getElementById("dash-new-deed").addEventListener("click", () => openDrawer(null, "escritura"));
    document.getElementById("dash-new-case").addEventListener("click", () => openDrawer(null, "caso"));
    document.getElementById("dash-edit-base").addEventListener("click", openSettings);
    document.getElementById("dash-see-all").addEventListener("click", () => switchView("records"));
    document.getElementById("dash-edit-goal").addEventListener("click", openSettings);
    el.querySelectorAll("[data-open-settings]").forEach((card) =>
      card.addEventListener("click", openSettings)
    );

    bindQuickItems(el);
  }

  function renderQuickItem(r) {
    const isDone = r.status === "completado";
    const paySt = getPaymentStatus(r);
    const payColor = paySt === "pagado" ? "var(--emerald)" : paySt === "anticipo" ? "var(--amber)" : "var(--crimson)";
    return `
      <div class="quick-item" data-id="${esc(r.id)}">
        <button type="button" class="check-btn ${isDone ? "checked" : ""}" data-action="check" data-id="${esc(r.id)}" title="${isDone ? "Marcar pendiente" : "Marcar completado"}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
        </button>
        <div class="quick-item-info" data-action="open" data-id="${esc(r.id)}">
          <div class="quick-item-title">${esc(r.title)}</div>
          <div class="quick-item-sub">
            <span style="color:var(--gold);font-weight:700">${esc(r.folio)}</span>
            <span>${esc(r.client)}</span>
            ${r.priority === "urgente" ? `<span class="pill pill-urgente">Urgente</span>` : ""}
          </div>
        </div>
        <div class="quick-item-price">
          ${formatMoney(r.price)}
          <span class="quick-item-pay" style="color:${payColor}">${getPaymentLabel(paySt)}</span>
        </div>
      </div>
    `;
  }

  function bindQuickItems(root) {
    root.querySelectorAll("[data-action='check']").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleComplete(btn.dataset.id);
      });
    });
    root.querySelectorAll("[data-action='open']").forEach((el) => {
      el.addEventListener("click", () => openDrawer(el.dataset.id));
    });
  }

  /* ---------------- VIEW 2: RECORDS (LIST & KANBAN) ---------------- */
  function renderRecords() {
    const el = document.getElementById("view-records");
    const list = getFilteredRecords();
    const sumPrice = list.reduce((s, r) => s + (Number(r.price) || 0), 0);
    const sumPaid = list.reduce((s, r) => s + (Number(r.paid) || 0), 0);
    const sumDone = list.filter((r) => r.status === "completado").length;

    el.innerHTML = `
      <div class="toolbar">
        <div class="filters-row">
          <div class="filter-tabs" role="tablist">
            <button type="button" class="filter-tab ${filters.type === "all" ? "active" : ""}" data-ftype="all">Todos</button>
            <button type="button" class="filter-tab ${filters.type === "escritura" ? "active" : ""}" data-ftype="escritura">📜 Escrituras</button>
            <button type="button" class="filter-tab ${filters.type === "caso" ? "active" : ""}" data-ftype="caso">⚖️ Casos</button>
          </div>

          <select class="select-compact" id="f-sel-status" aria-label="Filtrar por estado">
            <option value="all" ${filters.status === "all" ? "selected" : ""}>Estado: Todos</option>
            <option value="en_proceso" ${filters.status === "en_proceso" ? "selected" : ""}>En proceso</option>
            <option value="por_firmar" ${filters.status === "por_firmar" ? "selected" : ""}>Por firmar</option>
            <option value="completado" ${filters.status === "completado" ? "selected" : ""}>Completados</option>
          </select>

          <select class="select-compact" id="f-sel-pay" aria-label="Filtrar por pago">
            <option value="all" ${filters.payment === "all" ? "selected" : ""}>Pago: Todos</option>
            <option value="pagado" ${filters.payment === "pagado" ? "selected" : ""}>Pagados</option>
            <option value="anticipo" ${filters.payment === "anticipo" ? "selected" : ""}>Anticipo</option>
            <option value="pendiente" ${filters.payment === "pendiente" ? "selected" : ""}>Pendientes</option>
          </select>

          <select class="select-compact" id="f-sel-sort" aria-label="Ordenar">
            <option value="date_desc" ${filters.sort === "date_desc" ? "selected" : ""}>Más recientes</option>
            <option value="date_asc" ${filters.sort === "date_asc" ? "selected" : ""}>Más antiguos</option>
            <option value="price_desc" ${filters.sort === "price_desc" ? "selected" : ""}>Mayor precio</option>
            <option value="price_asc" ${filters.sort === "price_asc" ? "selected" : ""}>Menor precio</option>
            <option value="client_asc" ${filters.sort === "client_asc" ? "selected" : ""}>Cliente (A-Z)</option>
            <option value="status" ${filters.sort === "status" ? "selected" : ""}>Por estado</option>
          </select>
        </div>

        <div class="filters-row">
          <div class="filter-tabs" role="tablist">
            <button type="button" class="filter-tab ${recordsMode === "list" ? "active" : ""}" data-mode="list">≡ Lista</button>
            <button type="button" class="filter-tab ${recordsMode === "kanban" ? "active" : ""}" data-mode="kanban">▦ Tablero</button>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" id="rec-export-csv">↓ CSV</button>
        </div>
      </div>

      <div class="summary-strip">
        <span>Mostrando <strong>${list.length}</strong> registro${list.length === 1 ? "" : "s"}</span>
        <span class="sep">•</span>
        <span>Completados: <strong style="color:var(--emerald)">${sumDone}</strong></span>
        <span class="sep">•</span>
        <span>Total listado: <strong style="color:var(--gold)">${formatMoney(sumPrice)}</strong></span>
        <span class="sep">•</span>
        <span>Cobrado: <strong style="color:var(--emerald)">${formatMoney(sumPaid)}</strong></span>
        <span class="sep">•</span>
        <span>Saldo: <strong style="color:var(--amber)">${formatMoney(Math.max(0, sumPrice - sumPaid))}</strong></span>
      </div>

      <div id="records-stage"></div>
    `;

    el.querySelectorAll("[data-ftype]").forEach((b) =>
      b.addEventListener("click", () => {
        filters.type = b.dataset.ftype;
        if (state.settings.sound) window.LexAudio.tick();
        renderRecords();
      })
    );
    el.querySelectorAll("[data-mode]").forEach((b) =>
      b.addEventListener("click", () => {
        recordsMode = b.dataset.mode;
        if (state.settings.sound) window.LexAudio.tick();
        renderRecords();
      })
    );
    document.getElementById("f-sel-status").addEventListener("change", (e) => { filters.status = e.target.value; renderRecords(); });
    document.getElementById("f-sel-pay").addEventListener("change", (e) => { filters.payment = e.target.value; renderRecords(); });
    document.getElementById("f-sel-sort").addEventListener("change", (e) => { filters.sort = e.target.value; renderRecords(); });
    document.getElementById("rec-export-csv").addEventListener("click", exportCSV);

    const stage = document.getElementById("records-stage");
    if (!list.length) {
      stage.innerHTML = `
        <div class="card empty-state">
          <div class="empty-state-icon">📂</div>
          <h3>Sin resultados para estos filtros</h3>
          <p>Prueba ajustando tu búsqueda o agrega una nueva escritura o caso.</p>
          <button type="button" class="btn btn-primary" id="empty-add-btn">+ Agregar Registro</button>
        </div>
      `;
      document.getElementById("empty-add-btn").addEventListener("click", () => openDrawer(null, "escritura"));
      return;
    }

    if (recordsMode === "list") renderRecordsTable(stage, list);
    else renderKanbanBoard(stage, list);
  }

  function renderRecordsTable(stage, list) {
    stage.innerHTML = `
      <div class="table-wrap">
        <table class="records-table">
          <thead>
            <tr>
              <th style="width:46px">Listo</th>
              <th>Folio / Asunto</th>
              <th>Cliente</th>
              <th>Tipo</th>
              <th>Estado</th>
              <th>Precio (clic para editar)</th>
              <th>Cobro</th>
              <th style="text-align:right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((r) => {
              const isDone = r.status === "completado";
              const cat = getTariff(r.categoryId);
              const paySt = getPaymentStatus(r);
              const prog = getStepsProgress(r);
              const priceCell = inlineEditId === r.id
                ? `<input type="number" min="0" step="any" class="inline-price-input" data-inline-input="${esc(r.id)}" value="${Number(r.price) || 0}" />`
                : `<button type="button" class="inline-price-btn" data-action="edit-price" data-id="${esc(r.id)}" title="Clic para editar precio rápido">
                    ${formatMoney(r.price)} <span style="opacity:.5;font-size:11px">✎</span>
                  </button>`;
              return `
                <tr class="${isDone ? "is-done" : ""}">
                  <td>
                    <button type="button" class="check-btn ${isDone ? "checked" : ""}" data-action="check" data-id="${esc(r.id)}" title="${isDone ? "Marcar pendiente" : "Sellar como completado"}">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    </button>
                  </td>
                  <td class="rec-cell-main" data-action="open" data-id="${esc(r.id)}">
                    <span class="rec-folio">${esc(r.folio)} · ${formatDate(r.date)}</span>
                    <span class="rec-title">${esc(r.title)}</span>
                    <div class="row-progress">
                      <span>${cat ? esc(cat.icon + " " + cat.name) : "General"}</span>
                      ${prog.total ? `
                        <div class="row-progress-bar"><div class="row-progress-fill ${prog.pct === 100 ? "full" : ""}" style="width:${prog.pct}%"></div></div>
                        <span>${prog.done}/${prog.total}</span>
                      ` : ""}
                    </div>
                  </td>
                  <td>${esc(r.client)}</td>
                  <td><span class="pill pill-${esc(r.type)}">${r.type === "escritura" ? "📜 Escritura" : "⚖️ Caso"}</span></td>
                  <td><span class="pill pill-${esc(r.status)}">${esc(STATUS_LABELS[r.status] || r.status)}</span></td>
                  <td>${priceCell}</td>
                  <td>
                    <button type="button" class="pill pill-${paySt} pay-toggle-btn" data-action="pay" data-id="${esc(r.id)}" title="Clic para alternar: Pendiente → Anticipo 50% → Pagado">
                      ${paySt === "pagado" ? "✓ " : paySt === "anticipo" ? "◐ " : "○ "}${getPaymentLabel(paySt)}
                    </button>
                  </td>
                  <td style="text-align:right">
                    <div class="row-actions" style="justify-content:flex-end">
                      <button type="button" class="icon-btn" data-action="pay-modal" data-id="${esc(r.id)}" title="Editar precio, cobro y deuda">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
                      </button>
                      <button type="button" class="icon-btn" data-action="print" data-id="${esc(r.id)}" title="Imprimir recibo">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg>
                      </button>
                      <button type="button" class="icon-btn" data-action="open" data-id="${esc(r.id)}" title="Editar detalles">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      </button>
                      <button type="button" class="icon-btn" data-action="del" data-id="${esc(r.id)}" title="Eliminar">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/></svg>
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;

    bindQuickItems(stage);
    stage.querySelectorAll("[data-action='pay-modal']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); openPaymentModal(b.dataset.id); })
    );
    stage.querySelectorAll("[data-action='pay']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); cyclePayment(b.dataset.id); })
    );
    stage.querySelectorAll("[data-action='print']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); printRecord(b.dataset.id); })
    );
    stage.querySelectorAll("[data-action='del']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); deleteRecord(b.dataset.id); })
    );
    stage.querySelectorAll("[data-action='edit-price']").forEach((b) =>
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        inlineEditId = b.dataset.id;
        renderRecordsTable(stage, list);
        const inp = stage.querySelector(`[data-inline-input="${CSS.escape(inlineEditId)}"]`);
        if (inp) { inp.focus(); inp.select(); }
      })
    );
    stage.querySelectorAll("[data-inline-input]").forEach((inp) => {
      let committed = false;
      const commit = () => {
        if (committed) return;
        committed = true;
        updatePriceInline(inp.dataset.inlineInput, inp.value);
      };
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); commit(); }
        if (e.key === "Escape") { committed = true; inlineEditId = null; renderRecordsTable(stage, list); }
      });
      inp.addEventListener("blur", commit);
    });
  }

  function renderKanbanBoard(stage, list) {
    const cols = [
      { key: "en_proceso", label: "En proceso", dot: "var(--blue)" },
      { key: "por_firmar", label: "Por firmar / Audiencia", dot: "var(--amber)" },
      { key: "completado", label: "Completado", dot: "var(--emerald)" }
    ];

    stage.innerHTML = `
      <div class="kanban-board">
        ${cols.map((c) => {
          const items = list.filter((r) => r.status === c.key);
          const colTotal = items.reduce((s, r) => s + (Number(r.price) || 0), 0);
          return `
            <div class="kanban-col" data-col="${c.key}">
              <div class="kanban-col-head">
                <div class="kanban-col-title">
                  <span style="width:10px;height:10px;border-radius:50%;background:${c.dot}"></span>
                  <span>${c.label}</span>
                  <span class="kanban-count">${items.length}</span>
                </div>
                <span class="kanban-total">${formatMoney(colTotal, true)}</span>
              </div>
              <div class="kanban-cards">
                ${items.map((r) => {
                  const paySt = getPaymentStatus(r);
                  const prog = getStepsProgress(r);
                  return `
                    <article class="k-card" draggable="true" data-drag-id="${esc(r.id)}">
                      <div class="k-card-top">
                        <span class="rec-folio">${esc(r.folio)}</span>
                        <button type="button" class="check-btn ${r.status === "completado" ? "checked" : ""}" style="width:24px;height:24px" data-action="check" data-id="${esc(r.id)}" title="Marcar completado">
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                        </button>
                      </div>
                      <div class="k-card-title" data-action="open" data-id="${esc(r.id)}">${esc(r.title)}</div>
                      <div class="k-card-client">👤 ${esc(r.client)}</div>
                      ${prog.total ? `
                        <div class="row-progress" style="margin-bottom:10px">
                          <div class="row-progress-bar" style="flex:1"><div class="row-progress-fill ${prog.pct === 100 ? "full" : ""}" style="width:${prog.pct}%"></div></div>
                          <span>${prog.done}/${prog.total}</span>
                        </div>
                      ` : ""}
                      <div class="k-card-foot">
                        <span class="k-card-price">${formatMoney(r.price)}</span>
                        <button type="button" class="pill pill-${paySt} pay-toggle-btn" data-action="pay" data-id="${esc(r.id)}">${getPaymentLabel(paySt)}</button>
                      </div>
                    </article>
                  `;
                }).join("")}
              </div>
            </div>
          `;
        }).join("")}
      </div>
    `;

    bindQuickItems(stage);
    stage.querySelectorAll("[data-action='pay-modal']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); openPaymentModal(b.dataset.id); })
    );
    stage.querySelectorAll("[data-action='pay']").forEach((b) =>
      b.addEventListener("click", (e) => { e.stopPropagation(); cyclePayment(b.dataset.id); })
    );

    // Drag & Drop between Kanban columns
    let draggedId = null;
    stage.querySelectorAll(".k-card").forEach((card) => {
      card.addEventListener("dragstart", () => {
        draggedId = card.dataset.dragId;
        card.classList.add("dragging");
      });
      card.addEventListener("dragend", () => {
        card.classList.remove("dragging");
        stage.querySelectorAll(".kanban-col").forEach((c) => c.classList.remove("drag-over"));
      });
    });

    stage.querySelectorAll(".kanban-col").forEach((col) => {
      col.addEventListener("dragover", (e) => {
        e.preventDefault();
        col.classList.add("drag-over");
      });
      col.addEventListener("dragleave", () => col.classList.remove("drag-over"));
      col.addEventListener("drop", (e) => {
        e.preventDefault();
        col.classList.remove("drag-over");
        if (draggedId) {
          moveRecordStatus(draggedId, col.dataset.col);
          draggedId = null;
        }
      });
    });
  }

  /* ---------------- VIEW 3: PRICING / TARIFARIO ---------------- */
  function renderPricing() {
    const el = document.getElementById("view-pricing");
    const cur = getCurrency();
    const selTariff = getTariff(calcState.tariffId) || state.tariffs[0];
    const subtotal = (Number(selTariff ? selTariff.price : 0) * Math.max(1, Number(calcState.qty) || 1)) + (Number(calcState.extras) || 0);
    const ivaAmt = calcState.includeIva ? subtotal * ((Number(state.settings.ivaRate) || 0) / 100) : 0;
    const grandTotal = subtotal + ivaAmt;

    el.innerHTML = `
      <div class="calc-banner">
        <div>
          <div class="hero-eyebrow">Calculadora Rápida de Honorarios</div>
          <h2 class="hero-title" style="margin-bottom:12px">Cotiza en segundos y crea el expediente</h2>
          <div class="form-grid">
            <div class="field col-2">
              <label for="calc-tariff">Tipo de escritura o caso</label>
              <select id="calc-tariff">
                ${state.tariffs.map((t) => `<option value="${esc(t.id)}" ${t.id === selTariff.id ? "selected" : ""}>${esc(t.icon)} ${esc(t.name)} (${formatMoney(t.price)})</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label for="calc-qty">Cantidad / Testimonios</label>
              <input type="number" id="calc-qty" min="1" value="${esc(calcState.qty)}" />
            </div>
            <div class="field">
              <label for="calc-extras">Gastos / Derechos extra</label>
              <input type="number" id="calc-extras" min="0" step="any" value="${esc(calcState.extras)}" />
            </div>
          </div>
          <label class="iva-check" style="margin-top:10px;display:inline-flex">
            <input type="checkbox" id="calc-iva" ${calcState.includeIva ? "checked" : ""} />
            <span>Incluir IVA (${state.settings.ivaRate}%)</span>
          </label>
        </div>

        <div class="calc-result">
          <div class="calc-row"><span>Subtotal honorarios</span><strong id="calc-out-sub">${formatMoney(subtotal)}</strong></div>
          <div class="calc-row"><span id="calc-out-iva-lbl">IVA (${calcState.includeIva ? state.settings.ivaRate : 0}%)</span><strong id="calc-out-iva">${formatMoney(ivaAmt)}</strong></div>
          <div class="calc-row total"><span>Total estimado</span><span id="calc-out-total">${formatMoney(grandTotal)}</span></div>
          <button type="button" class="btn btn-primary" id="calc-create-btn" style="width:100%;margin-top:12px">
            Crear con este precio (${formatMoney(grandTotal)})
          </button>
        </div>
      </div>

      <div class="card-head" style="margin-bottom:14px">
        <div>
          <h3 class="card-title">📋 Tarifario editable del despacho</h3>
          <span class="card-sub">Edita cualquier precio base; se auto-sugerirá al crear una escritura o caso nuevo</span>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" id="btn-add-tariff">+ Nueva tarifa</button>
      </div>

      <div class="pricing-grid">
        ${state.tariffs.map((t) => `
          <div class="tariff-card">
            <div class="tariff-top">
              <span class="tariff-icon">${esc(t.icon)}</span>
              <div style="display:flex;align-items:center;gap:6px">
                <span class="pill pill-${esc(t.type)}">${t.type === "escritura" ? "Escritura" : "Caso"}</span>
                ${state.tariffs.length > 1 ? `<button type="button" class="tariff-del-btn" data-del-tariff="${esc(t.id)}" title="Eliminar tarifa">×</button>` : ""}
              </div>
            </div>
            <h4 class="tariff-name">${esc(t.name)}</h4>
            <div class="tariff-price-row">
              <span>${esc(cur.symbol)}</span>
              <input type="number" min="0" step="any" data-tariff-price="${esc(t.id)}" value="${Number(t.price) || 0}" aria-label="Precio base de ${esc(t.name)}" />
            </div>
            <div class="tariff-foot">
              <span style="font-size:11.5px;color:var(--text-muted)">${(t.defaultSteps || []).length} trámites guía</span>
              <button type="button" class="btn btn-primary btn-sm" data-use-tariff="${esc(t.id)}">Usar</button>
            </div>
          </div>
        `).join("")}
      </div>
    `;

    const updateCalcTotals = () => {
      const t = getTariff(calcState.tariffId) || state.tariffs[0];
      const sub = (Number(t ? t.price : 0) * Math.max(1, Number(calcState.qty) || 1)) + (Number(calcState.extras) || 0);
      const iva = calcState.includeIva ? sub * ((Number(state.settings.ivaRate) || 0) / 100) : 0;
      const tot = sub + iva;
      document.getElementById("calc-out-sub").textContent = formatMoney(sub);
      document.getElementById("calc-out-iva-lbl").textContent = `IVA (${calcState.includeIva ? state.settings.ivaRate : 0}%)`;
      document.getElementById("calc-out-iva").textContent = formatMoney(iva);
      document.getElementById("calc-out-total").textContent = formatMoney(tot);
      document.getElementById("calc-create-btn").textContent = `Crear con este precio (${formatMoney(tot)})`;
      return { t, tot };
    };

    document.getElementById("calc-tariff").addEventListener("change", (e) => { calcState.tariffId = e.target.value; updateCalcTotals(); });
    document.getElementById("calc-qty").addEventListener("input", (e) => { calcState.qty = Math.max(1, Number(e.target.value) || 1); updateCalcTotals(); });
    document.getElementById("calc-extras").addEventListener("input", (e) => { calcState.extras = Math.max(0, Number(e.target.value) || 0); updateCalcTotals(); });
    document.getElementById("calc-iva").addEventListener("change", (e) => { calcState.includeIva = e.target.checked; updateCalcTotals(); });

    document.getElementById("calc-create-btn").addEventListener("click", () => {
      const { t, tot } = updateCalcTotals();
      openDrawer(null, t.type, {
        categoryId: t.id,
        price: Math.round(tot * 100) / 100,
        includeIva: calcState.includeIva
      });
    });

    el.querySelectorAll("[data-tariff-price]").forEach((inp) => {
      inp.addEventListener("change", () => {
        const t = getTariff(inp.dataset.tariffPrice);
        if (t) {
          t.price = Math.max(0, Number(inp.value) || 0);
          saveState();
          if (state.settings.sound) window.LexAudio.coin();
          toast(`Tarifa "${t.name}" actualizada a ${formatMoney(t.price)}`, "success");
          renderPricing();
        }
      });
    });

    el.querySelectorAll("[data-use-tariff]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = getTariff(btn.dataset.useTariff);
        if (t) openDrawer(null, t.type, { categoryId: t.id, price: t.price });
      });
    });

    el.querySelectorAll("[data-del-tariff]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.delTariff;
        const t = getTariff(id);
        if (!t || !confirm(`¿Eliminar la tarifa "${t.name}"?`)) return;
        state.tariffs = state.tariffs.filter((x) => x.id !== id);
        if (calcState.tariffId === id && state.tariffs[0]) calcState.tariffId = state.tariffs[0].id;
        saveState();
        toast(`Tarifa "${t.name}" eliminada.`, "warn");
        renderPricing();
      });
    });

    document.getElementById("btn-add-tariff").addEventListener("click", () => {
      const name = prompt("Nombre del nuevo tipo de escritura o caso:");
      if (!name || !name.trim()) return;
      const priceStr = prompt("Precio base de honorarios (USD):", "150");
      const price = Math.max(0, Number(priceStr) || 0);
      const isCase = confirm("¿Es un Caso Jurídico? (Aceptar = Caso, Cancelar = Escritura)");
      state.tariffs.push({
        id: "custom_" + Date.now(),
        name: name.trim(),
        type: isCase ? "caso" : "escritura",
        icon: isCase ? "⚖️" : "📜",
        price,
        defaultSteps: ["Recepción de documentos", "Elaboración / Gestión", "Firma y entrega"]
      });
      saveState();
      if (state.settings.sound) window.LexAudio.pop();
      toast(`Tarifa "${name.trim()}" agregada.`, "success");
      renderPricing();
    });
  }

  /* ---------------- VIEW 4: FINANCE ---------------- */
  function renderFinance() {
    const el = document.getElementById("view-finance");
    const stats = computeStats();
    const denom = stats.totalPaid + stats.totalPending;
    const paidPct = denom > 0 ? Math.round((stats.totalPaid / denom) * 100) : 0;
    const unpaid = state.records.filter((r) => getPaymentStatus(r) !== "pagado");
    const rowsToShow = financeFilter === "unpaid" ? unpaid : state.records;
    const avgTicket = state.records.length ? (stats.totalBilled - stats.baseBilled) / state.records.length : 0;

    el.innerHTML = `
      <div class="finance-grid">
        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar cobros base">
          <div class="kpi-top"><span class="kpi-label">Ingresos Cobrados</span><span class="kpi-edit-btn">✎ Editar</span></div>
          <div class="kpi-value" style="color:var(--emerald)">${formatMoney(stats.totalPaid)}</div>
          <div class="kpi-meta">${paidPct}% del total (${stats.basePaid > 0 ? `incl. ${formatMoney(stats.basePaid)} base` : "solo expedientes"})</div>
        </div>
        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar deuda base">
          <div class="kpi-top"><span class="kpi-label">Deuda / Por Cobrar</span><span class="kpi-edit-btn">✎ Editar</span></div>
          <div class="kpi-value" style="color:var(--amber)">${formatMoney(stats.totalPending)}</div>
          <div class="kpi-meta">${unpaid.length} con saldo${stats.baseDebt > 0 ? ` + ${formatMoney(stats.baseDebt)} base` : ""}</div>
        </div>
        <div class="kpi-card is-editable" data-open-settings="1" title="Clic para editar honorarios base">
          <div class="kpi-top"><span class="kpi-label">Total Facturado</span><span class="kpi-edit-btn">✎ Editar</span></div>
          <div class="kpi-value" style="color:var(--gold)">${formatMoney(stats.totalBilled)}</div>
          <div class="kpi-meta">Ticket promedio: ${formatMoney(avgTicket)}</div>
        </div>
      </div>

      <div class="card" style="margin-bottom:20px">
        <div class="card-head">
          <div>
            <h3 class="card-title">Proporción de cobranza y deuda</h3>
            <span class="card-sub">${formatMoney(stats.totalPaid)} cobrado vs ${formatMoney(stats.totalPending)} en deuda / por cobrar</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="btn btn-secondary btn-sm" id="fin-edit-base">✎ Editar saldos base</button>
            <button type="button" class="btn btn-secondary btn-sm" id="fin-print">🖨️ Estado de cuenta</button>
            <button type="button" class="btn btn-primary btn-sm" id="fin-csv">↓ Exportar Excel (CSV)</button>
          </div>
        </div>
        <div class="stacked-bar">
          <div class="stacked-seg paid" style="width:${paidPct}%"></div>
          <div class="stacked-seg pending" style="width:${denom > 0 ? Math.max(0, 100 - paidPct) : 0}%"></div>
        </div>
        <div style="display:flex;gap:18px;font-size:12.5px;color:var(--text-soft)">
          <span>● <strong style="color:var(--emerald)">Cobrado (${paidPct}%)</strong></span>
          <span>● <strong style="color:var(--amber)">Deuda / Por cobrar (${denom > 0 ? Math.max(0, 100 - paidPct) : 0}%)</strong></span>
        </div>
      </div>

      <div class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">💰 Control de cobros y deuda por expediente</h3>
            <span class="card-sub">Editá precio, abono o deuda exacta de cualquier registro</span>
          </div>
          <div class="filter-tabs">
            <button type="button" class="filter-tab ${financeFilter === "unpaid" ? "active" : ""}" data-ff="unpaid">Con deuda (${unpaid.length})</button>
            <button type="button" class="filter-tab ${financeFilter === "all" ? "active" : ""}" data-ff="all">Todos (${state.records.length})</button>
          </div>
        </div>
        ${rowsToShow.length ? `
          <div class="table-wrap" style="border:none;box-shadow:none">
            <table class="records-table">
              <thead>
                <tr>
                  <th>Folio / Asunto</th>
                  <th>Cliente</th>
                  <th>Precio Total</th>
                  <th>Cobrado</th>
                  <th>Deuda</th>
                  <th style="text-align:right">Acciones</th>
                </tr>
              </thead>
              <tbody>
                ${rowsToShow.map((r) => {
                  const bal = Math.max(0, (Number(r.price) || 0) - (Number(r.paid) || 0));
                  return `
                    <tr>
                      <td class="rec-cell-main" data-action="open" data-id="${esc(r.id)}">
                        <span class="rec-folio">${esc(r.folio)}</span>
                        <span class="rec-title">${esc(r.title)}</span>
                      </td>
                      <td>${esc(r.client)}</td>
                      <td><strong>${formatMoney(r.price)}</strong></td>
                      <td style="color:var(--emerald)">${formatMoney(r.paid)}</td>
                      <td style="color:${bal > 0 ? "var(--amber)" : "var(--emerald)"};font-weight:800">${formatMoney(bal)}</td>
                      <td style="text-align:right;white-space:nowrap">
                        <button type="button" class="btn btn-secondary btn-sm" data-pay-edit="${esc(r.id)}">✎ Cobro / Deuda</button>
                        ${bal > 0 ? `<button type="button" class="btn btn-primary btn-sm" data-mark-paid="${esc(r.id)}">✓ Pagado</button>` : ""}
                      </td>
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        ` : `<div class="empty-state"><div class="empty-state-icon">${state.records.length ? "🎉" : "📒"}</div><h3>${state.records.length ? "¡Sin deudas pendientes!" : "Sin registros todavía"}</h3><p>${state.records.length ? "Todas tus escrituras y casos han sido cobrados al 100%." : "Agregá una escritura o editá tus saldos base arriba."}</p></div>`}
      </div>
    `;

    document.getElementById("fin-edit-base").addEventListener("click", openSettings);
    document.getElementById("fin-csv").addEventListener("click", exportCSV);
    document.getElementById("fin-print").addEventListener("click", printAccountStatement);
    el.querySelectorAll("[data-open-settings]").forEach((card) =>
      card.addEventListener("click", openSettings)
    );
    el.querySelectorAll("[data-ff]").forEach((b) =>
      b.addEventListener("click", () => { financeFilter = b.dataset.ff; renderFinance(); })
    );
    el.querySelectorAll("[data-action='open']").forEach((node) =>
      node.addEventListener("click", () => openDrawer(node.dataset.id))
    );
    el.querySelectorAll("[data-pay-edit]").forEach((btn) =>
      btn.addEventListener("click", () => openPaymentModal(btn.dataset.payEdit))
    );
    el.querySelectorAll("[data-mark-paid]").forEach((btn) =>
      btn.addEventListener("click", () => {
        const rec = state.records.find((r) => r.id === btn.dataset.markPaid);
        if (!rec) return;
        rec.paid = Number(rec.price) || 0;
        saveState();
        if (state.settings.sound) window.LexAudio.coin();
        launchParticles(24);
        toast(`Pago liquidado: ${rec.folio} (${formatMoney(rec.paid)})`, "success");
        syncAchievements(true);
        renderAll();
      })
    );
  }

  /* ---------------- VIEW 5: ACHIEVEMENTS ---------------- */
  function renderAchievements() {
    const el = document.getElementById("view-achievements");
    const stats = computeStats();
    const badges = window.LexData.BADGES;
    const unlockedCount = badges.filter((b) => b.check(stats)).length;

    el.innerHTML = `
      <div class="rank-hero">
        <div class="rank-emblem">${stats.rank.icon}</div>
        <div class="rank-hero-body">
          <div class="hero-eyebrow">Nivel ${stats.rank.level} · ${unlockedCount} de ${badges.length} insignias</div>
          <h2 class="rank-hero-title">${esc(stats.rank.title)}</h2>
          <p style="margin:0 0 12px;color:var(--text-soft);font-size:13.5px">
            Tienes <strong>${stats.xp} XP</strong> acumulados · Racha activa: <strong>🔥 ${stats.streak}</strong> cierres recientes.
            ${stats.nextRank ? `Faltan <strong>${stats.nextRank.minXP - stats.xp} XP</strong> para <em>${esc(stats.nextRank.title)}</em>.` : "¡Has alcanzado el rango máximo!"}
          </p>
          <div class="xp-bar" style="height:10px">
            <div class="xp-bar-fill" style="width:${stats.xpPct}%"></div>
          </div>
        </div>
      </div>

      <div class="card-head" style="margin-bottom:14px">
        <div>
          <h3 class="card-title">🏆 Insignias de desempeño</h3>
          <span class="card-sub">Gana XP al registrar trámites (+25), completar pasos (+12), liquidar cobros (+75) y sellar escrituras (+140)</span>
        </div>
      </div>

      <div class="badges-grid">
        ${badges.map((b) => {
          const unlocked = b.check(stats);
          return `
            <div class="badge-card ${unlocked ? "unlocked" : "locked"}">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <span class="badge-icon-lg">${b.icon}</span>
                <span class="pill ${unlocked ? "pill-completado" : ""}" style="${unlocked ? "" : "background:var(--surface-2);color:var(--text-muted)"}">
                  ${unlocked ? "✓ Desbloqueado" : "🔒 Bloqueado"}
                </span>
              </div>
              <h4 class="badge-title">${esc(b.title)}</h4>
              <p class="badge-desc">${esc(b.desc)}</p>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  /* ---------------- DRAWER (CREATE / EDIT RECORD) ---------------- */
  function populateCategorySelect(type, selectedId) {
    const sel = document.getElementById("f-category");
    const sorted = [...state.tariffs].sort((a, b) => (a.type === type ? -1 : 1) - (b.type === type ? -1 : 1));
    sel.innerHTML = sorted
      .map((t) => `<option value="${esc(t.id)}" ${t.id === selectedId ? "selected" : ""}>${esc(t.icon)} ${esc(t.name)} — ${formatMoney(t.price)}</option>`)
      .join("");
  }

  function renderChecklistEditor() {
    const wrap = document.getElementById("checklist-items");
    const done = drawerSteps.filter((s) => s.done).length;
    const pct = drawerSteps.length ? Math.round((done / drawerSteps.length) * 100) : 0;
    document.getElementById("checklist-pct").textContent = `${pct}%`;
    document.getElementById("checklist-bar").style.width = `${pct}%`;

    wrap.innerHTML = drawerSteps.length
      ? drawerSteps.map((s, idx) => `
          <div class="step-item ${s.done ? "done" : ""}">
            <input type="checkbox" data-step-chk="${idx}" ${s.done ? "checked" : ""} />
            <span>${esc(s.text)}</span>
            <button type="button" class="step-del" data-step-del="${idx}" title="Quitar paso">×</button>
          </div>
        `).join("")
      : `<div style="font-size:12px;color:var(--text-muted);padding:4px 0">Añade etapas para dar seguimiento paso a paso.</div>`;

    wrap.querySelectorAll("[data-step-chk]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const i = Number(chk.dataset.stepChk);
        drawerSteps[i].done = chk.checked;
        if (state.settings.sound) window.LexAudio.tick();
        renderChecklistEditor();
      });
    });
    wrap.querySelectorAll("[data-step-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        drawerSteps.splice(Number(btn.dataset.stepDel), 1);
        renderChecklistEditor();
      });
    });
  }

  function updatePriceSummary() {
    const price = Number(document.getElementById("f-price").value) || 0;
    const paid = Number(document.getElementById("f-paid").value) || 0;
    const incIva = document.getElementById("f-include-iva").checked;
    const rate = Number(state.settings.ivaRate) || 0;
    const total = incIva ? price * (1 + rate / 100) : price;
    const balance = Math.max(0, price - paid);
    document.getElementById("sum-total").textContent = incIva
      ? `${formatMoney(total)} (incl. IVA)`
      : formatMoney(price);
    document.getElementById("sum-balance").textContent = formatMoney(balance);
    document.getElementById("sum-balance").style.color = balance === 0 && price > 0 ? "var(--emerald)" : "var(--amber)";
  }

  function openDrawer(id, defaultType, presetOverrides) {
    editingId = id || null;
    const rec = editingId ? state.records.find((r) => r.id === editingId) : null;
    const cur = getCurrency();

    document.getElementById("f-currency-sym").textContent = cur.symbol;
    document.getElementById("f-currency-sym-2").textContent = cur.symbol;
    document.getElementById("f-iva-rate").textContent = state.settings.ivaRate;

    document.getElementById("btn-print-record").hidden = !rec;
    document.getElementById("btn-duplicate-record").hidden = !rec;
    document.getElementById("btn-delete-record").hidden = !rec;

    if (rec) {
      drawerType = rec.type;
      document.getElementById("drawer-title").textContent = "Editar Registro";
      document.getElementById("drawer-folio").textContent = rec.folio;
      populateCategorySelect(drawerType, rec.categoryId);
      document.getElementById("f-title").value = rec.title || "";
      document.getElementById("f-folio").value = rec.folio || "";
      document.getElementById("f-client").value = rec.client || "";
      document.getElementById("f-phone").value = rec.phone || "";
      document.getElementById("f-email").value = rec.email || "";
      document.getElementById("f-date").value = rec.date || "";
      document.getElementById("f-deadline").value = rec.deadline || "";
      document.getElementById("f-status").value = rec.status || "en_proceso";
      document.getElementById("f-priority").value = rec.priority || "normal";
      document.getElementById("f-price").value = rec.price ?? 0;
      document.getElementById("f-paid").value = rec.paid ?? 0;
      document.getElementById("f-include-iva").checked = !!rec.includeIva;
      document.getElementById("f-notes").value = rec.notes || "";
      drawerSteps = JSON.parse(JSON.stringify(rec.steps || []));
    } else {
      drawerType = defaultType || "escritura";
      const ov = presetOverrides || {};
      const defaultCat = state.tariffs.find((t) => t.id === ov.categoryId) || state.tariffs.find((t) => t.type === drawerType) || state.tariffs[0];
      const folio = generateFolio(drawerType);
      document.getElementById("drawer-title").textContent = drawerType === "escritura" ? "Nueva Escritura" : "Nuevo Caso Jurídico";
      document.getElementById("drawer-folio").textContent = folio;
      populateCategorySelect(drawerType, defaultCat.id);
      document.getElementById("f-title").value = "";
      document.getElementById("f-folio").value = folio;
      document.getElementById("f-client").value = "";
      document.getElementById("f-phone").value = "";
      document.getElementById("f-email").value = "";
      document.getElementById("f-date").value = new Date().toISOString().slice(0, 10);
      document.getElementById("f-deadline").value = "";
      document.getElementById("f-status").value = "en_proceso";
      document.getElementById("f-priority").value = "normal";
      document.getElementById("f-price").value = ov.price ?? defaultCat.price ?? 0;
      document.getElementById("f-paid").value = 0;
      document.getElementById("f-include-iva").checked = !!ov.includeIva;
      document.getElementById("f-notes").value = "";
      drawerSteps = (defaultCat.defaultSteps || []).map((txt) => ({ text: txt, done: false }));
    }

    document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b.dataset.type === drawerType));
    renderChecklistEditor();
    updatePriceSummary();

    document.getElementById("record-backdrop").hidden = false;
    const drawer = document.getElementById("record-drawer");
    drawer.setAttribute("aria-hidden", "false");
    requestAnimationFrame(() => drawer.classList.add("open"));
    setTimeout(() => document.getElementById("f-title").focus(), 120);
  }

  function closeDrawer() {
    const drawer = document.getElementById("record-drawer");
    drawer.classList.remove("open");
    drawer.setAttribute("aria-hidden", "true");
    document.getElementById("record-backdrop").hidden = true;
    editingId = null;
  }

  function saveDrawerForm(e) {
    e.preventDefault();
    const title = document.getElementById("f-title").value.trim();
    const client = document.getElementById("f-client").value.trim();
    if (!title || !client) {
      toast("Completa título y cliente.", "warn");
      return;
    }

    const newStatus = document.getElementById("f-status").value;
    const price = Math.max(0, Number(document.getElementById("f-price").value) || 0);
    const paid = Math.max(0, Number(document.getElementById("f-paid").value) || 0);

    const payload = {
      type: drawerType,
      title,
      folio: document.getElementById("f-folio").value.trim() || generateFolio(drawerType),
      categoryId: document.getElementById("f-category").value,
      client,
      phone: document.getElementById("f-phone").value.trim(),
      email: document.getElementById("f-email").value.trim(),
      date: document.getElementById("f-date").value || new Date().toISOString().slice(0, 10),
      deadline: document.getElementById("f-deadline").value,
      status: newStatus,
      priority: document.getElementById("f-priority").value,
      price,
      paid,
      includeIva: document.getElementById("f-include-iva").checked,
      notes: document.getElementById("f-notes").value.trim(),
      steps: drawerSteps
    };

    let becameCompleted = false;
    if (editingId) {
      const rec = state.records.find((r) => r.id === editingId);
      if (rec) {
        becameCompleted = rec.status !== "completado" && newStatus === "completado";
        Object.assign(rec, payload);
        if (becameCompleted) rec.completedAt = new Date().toISOString();
        else if (newStatus !== "completado") rec.completedAt = null;
      }
      toast("Registro actualizado.", "success");
    } else {
      becameCompleted = newStatus === "completado";
      state.records.unshift({
        id: "rec-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6),
        ...payload,
        completedAt: becameCompleted ? new Date().toISOString() : null
      });
      toast(`${payload.folio} guardado con éxito.`, "success");
    }

    saveState();
    closeDrawer();
    if (becameCompleted) {
      if (state.settings.sound) window.LexAudio.stamp();
      triggerStampCelebration(payload.type === "escritura" ? "CERTIFICADA" : "CERRADO");
    } else if (state.settings.sound) {
      window.LexAudio.pop();
    }
    syncAchievements(true);
    renderAll();
  }

  /* ---------------- QUICK PAYMENT / DEBT MODAL ---------------- */
  function openPaymentModal(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    payModalId = id;
    const cur = getCurrency();
    document.getElementById("pm-sym-1").textContent = cur.symbol;
    document.getElementById("pm-sym-2").textContent = cur.symbol;
    document.getElementById("pm-sym-3").textContent = cur.symbol;
    document.getElementById("pay-modal-folio").textContent = rec.folio;
    document.getElementById("pay-modal-rec-name").textContent = `${rec.title} — ${rec.client}`;
    const price = Number(rec.price) || 0;
    const paid = Number(rec.paid) || 0;
    const debt = Math.max(0, price - paid);
    document.getElementById("pm-price").value = price;
    document.getElementById("pm-paid").value = paid;
    document.getElementById("pm-debt").value = debt;
    document.getElementById("payment-modal").hidden = false;
    setTimeout(() => document.getElementById("pm-paid").focus(), 60);
  }

  function closePaymentModal() {
    document.getElementById("payment-modal").hidden = true;
    payModalId = null;
  }

  /* ---------------- SETTINGS MODAL ---------------- */
  async function openSettings(focusPassword) {
    const base = state.baseTotals || DEFAULT_BASE_TOTALS;
    document.getElementById("s-firm").value = state.settings.firmName || "";
    document.getElementById("s-lawyer").value = state.settings.lawyerName || "";
    document.getElementById("s-currency").value = state.settings.currency || "USD";
    document.getElementById("s-goal").value = state.settings.monthlyGoal || 0;
    document.getElementById("s-iva").value = state.settings.ivaRate ?? 13;
    document.getElementById("s-base-deeds").value = base.deedsCompleted || 0;
    document.getElementById("s-base-cases").value = base.casesClosed || 0;
    document.getElementById("s-base-billed").value = base.billed || 0;
    document.getElementById("s-base-paid").value = base.paid || 0;
    document.getElementById("s-base-debt").value = base.debt || 0;
    document.getElementById("s-sound").checked = !!state.settings.sound;
    document.getElementById("s-fx").checked = !!state.settings.fx;
    document.getElementById("s-autolock").value = String(state.settings.autoLockMin ?? 15);
    document.getElementById("cp-current").value = "";
    document.getElementById("cp-new").value = "";

    const cpBox = document.getElementById("change-pw-box");
    if (cpBox) cpBox.hidden = false;

    const secStrip = document.getElementById("sec-info-strip");
    const status = await window.LexAuth.getStatus().catch(() => null);
    if (secStrip && status) {
      secStrip.innerHTML = `🛡️ <strong>${esc(status.passwordHash)}</strong> · 🔐 ${esc(status.encryption)} · Usuarios 100% locales`;
    }

    const auditWrap = document.getElementById("audit-log-wrap");
    const auditList = document.getElementById("audit-log-list");
    if (auditWrap && auditList && window.LexAuth.isDesktop()) {
      const logRes = await window.LexAuth.getAuditLog().catch(() => ({ entries: [] }));
      if (logRes && Array.isArray(logRes.entries) && logRes.entries.length) {
        auditWrap.hidden = false;
        auditList.innerHTML = logRes.entries
          .map((e) => `<div class="audit-row"><span><strong>${esc(e.event)}</strong> · ${esc(e.detail || "")}</span><span>${esc((e.ts || "").replace("T", " "))}</span></div>`)
          .join("");
      } else {
        auditWrap.hidden = true;
      }
    } else if (auditWrap) {
      auditWrap.hidden = true;
    }

    document.getElementById("settings-modal").hidden = false;
    if (focusPassword === true && cpBox) {
      setTimeout(() => {
        cpBox.scrollIntoView({ behavior: "smooth", block: "center" });
        const curInp = document.getElementById("cp-current");
        if (curInp) curInp.focus();
      }, 80);
    }
  }

  function closeSettings() {
    document.getElementById("settings-modal").hidden = true;
  }

  /* ---------------- EXPORT / IMPORT / PRINT ---------------- */
  function exportCSV() {
    const header = ["Folio", "Tipo", "Título", "Categoría", "Cliente", "Teléfono", "Correo", "Fecha", "Fecha Límite", "Estado", "Precio", "Cobrado", "Saldo", "Estado Pago", "Notas"];
    const rows = state.records.map((r) => {
      const cat = getTariff(r.categoryId);
      const bal = Math.max(0, (Number(r.price) || 0) - (Number(r.paid) || 0));
      return [
        r.folio,
        r.type === "escritura" ? "Escritura" : "Caso",
        r.title,
        cat ? cat.name : "General",
        r.client,
        r.phone || "",
        r.email || "",
        r.date || "",
        r.deadline || "",
        STATUS_LABELS[r.status] || r.status,
        r.price || 0,
        r.paid || 0,
        bal,
        getPaymentLabel(getPaymentStatus(r)),
        (r.notes || "").replace(/\r?\n/g, " ")
      ].map((v) => window.LexAuth.csvSafe(v)).join(",");
    });
    // UTF-8 BOM ensures Excel opens Spanish accents cleanly
    const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
    downloadBlob(csv, `LegalTech_Expedientes_${new Date().toISOString().slice(0, 10)}.csv`, "text/csv;charset=utf-8");
    toast("Archivo CSV exportado (listo para Excel).", "success");
  }

  function exportJSON() {
    const blob = JSON.stringify(state, null, 2);
    downloadBlob(blob, `LegalTech_Respaldo_${new Date().toISOString().slice(0, 10)}.json`, "application/json");
    toast("Respaldo JSON descargado.", "success");
  }

  function downloadBlob(content, filename, mime) {
    if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.save_export === "function") {
      window.pywebview.api.save_export(filename, content).then((res) => {
        if (res && res.saved) toast(`Guardado en: ${res.path}`, "success");
      }).catch(() => {
        fallbackDownloadBlob(content, filename, mime);
      });
      return;
    }
    fallbackDownloadBlob(content, filename, mime);
  }

  function fallbackDownloadBlob(content, filename, mime) {
    const url = URL.createObjectURL(new Blob([content], { type: mime }));
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function printRecord(id) {
    const rec = state.records.find((r) => r.id === id);
    if (!rec) return;
    const cat = getTariff(rec.categoryId);
    const bal = Math.max(0, (Number(rec.price) || 0) - (Number(rec.paid) || 0));
    const ivaAmt = rec.includeIva ? (Number(rec.price) || 0) * ((Number(state.settings.ivaRate) || 0) / 100) : 0;
    const total = (Number(rec.price) || 0) + ivaAmt;

    document.getElementById("print-area").innerHTML = `
      <div class="print-header">
        <div>
          <div class="print-brand">${esc(state.settings.firmName)}</div>
          <div>${esc(state.settings.lawyerName)}</div>
        </div>
        <div class="print-meta">
          <div><strong>FOLIO:</strong> ${esc(rec.folio)}</div>
          <div><strong>FECHA:</strong> ${formatDate(rec.date)}</div>
          <div><strong>ESTADO:</strong> ${esc(STATUS_LABELS[rec.status] || rec.status)}</div>
        </div>
      </div>
      <h1 class="print-title">${rec.type === "escritura" ? "Carátula / Recibo de Escritura" : "Carátula / Recibo de Caso Jurídico"}</h1>
      <div class="print-grid">
        <div class="print-box">
          <strong>Asunto:</strong><br/>${esc(rec.title)}<br/><br/>
          <strong>Categoría:</strong> ${cat ? esc(cat.name) : "General"}
        </div>
        <div class="print-box">
          <strong>Cliente / Compareciente:</strong><br/>${esc(rec.client)}<br/>
          ${rec.phone ? `Tel: ${esc(rec.phone)}<br/>` : ""}
          ${rec.email ? `Correo: ${esc(rec.email)}` : ""}
        </div>
      </div>
      <table class="print-table">
        <thead><tr><th>Concepto</th><th style="text-align:right">Importe</th></tr></thead>
        <tbody>
          <tr><td>Honorarios profesionales (${cat ? esc(cat.name) : "Servicio jurídico"})</td><td style="text-align:right">${formatMoney(rec.price)}</td></tr>
          ${rec.includeIva ? `<tr><td>IVA (${state.settings.ivaRate}%)</td><td style="text-align:right">${formatMoney(ivaAmt)}</td></tr>` : ""}
          <tr><td>Monto pagado / anticipos recibidos</td><td style="text-align:right">${formatMoney(rec.paid)}</td></tr>
        </tbody>
      </table>
      <div class="print-total-row">
        Total: ${formatMoney(total)} &nbsp;|&nbsp; Saldo pendiente: ${formatMoney(bal)}
      </div>
      ${rec.notes ? `<div class="print-box" style="margin-top:16px"><strong>Notas:</strong> ${esc(rec.notes)}</div>` : ""}
      <div class="print-signature">
        <div class="print-sig-line">${esc(state.settings.lawyerName)}<br/>Firma Autorizada</div>
        <div class="print-sig-line">${esc(rec.client)}<br/>Recibí de conformidad</div>
      </div>
    `;
    window.print();
  }

  function printAccountStatement() {
    const stats = computeStats();
    document.getElementById("print-area").innerHTML = `
      <div class="print-header">
        <div>
          <div class="print-brand">${esc(state.settings.firmName)}</div>
          <div>${esc(state.settings.lawyerName)}</div>
        </div>
        <div class="print-meta">
          <div><strong>ESTADO DE CUENTA</strong></div>
          <div>Emitido: ${formatDate(new Date().toISOString().slice(0, 10))}</div>
        </div>
      </div>
      <table class="print-table">
        <thead>
          <tr><th>Folio</th><th>Asunto</th><th>Cliente</th><th>Estado</th><th style="text-align:right">Precio</th><th style="text-align:right">Cobrado</th><th style="text-align:right">Saldo</th></tr>
        </thead>
        <tbody>
          ${state.records.map((r) => {
            const bal = Math.max(0, (Number(r.price) || 0) - (Number(r.paid) || 0));
            return `<tr>
              <td>${esc(r.folio)}</td>
              <td>${esc(r.title)}</td>
              <td>${esc(r.client)}</td>
              <td>${esc(STATUS_LABELS[r.status] || r.status)}</td>
              <td style="text-align:right">${formatMoney(r.price)}</td>
              <td style="text-align:right">${formatMoney(r.paid)}</td>
              <td style="text-align:right">${formatMoney(bal)}</td>
            </tr>`;
          }).join("")}
        </tbody>
      </table>
      <div class="print-total-row">
        Facturado: ${formatMoney(stats.totalBilled)} &nbsp;|&nbsp; Cobrado: ${formatMoney(stats.totalPaid)} &nbsp;|&nbsp; Por Cobrar: ${formatMoney(stats.totalPending)}
      </div>
    `;
    window.print();
  }

  /* ---------------- EVENT BINDING & BOOTSTRAP ---------------- */
  function bindEvents() {
    // Nav items
    document.querySelectorAll(".nav-item, .mobile-nav-item").forEach((btn) =>
      btn.addEventListener("click", () => {
        if (state.settings.sound) window.LexAudio.tick();
        switchView(btn.dataset.view);
      })
    );
    document.getElementById("sidebar-rank-card").addEventListener("click", () => switchView("achievements"));

    // New record buttons
    ["btn-new-sidebar", "btn-new-top", "btn-mobile-new"].forEach((id) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener("click", () => openDrawer(null, "escritura"));
    });

    // Global search
    const searchInput = document.getElementById("global-search");
    searchInput.addEventListener("input", () => {
      filters.search = searchInput.value;
      if (activeView !== "records" && activeView !== "inventory" && searchInput.value.trim().length > 0) {
        switchView("records");
      } else {
        renderActiveView();
      }
    });

    // Sidebar footer controls
    document.getElementById("btn-sound").addEventListener("click", () => {
      state.settings.sound = !state.settings.sound;
      saveState();
      applySettingsToChrome();
      if (state.settings.sound) window.LexAudio.tick();
      toast(state.settings.sound ? "Sonidos activados" : "Sonidos silenciados", "");
    });
    document.getElementById("btn-theme").addEventListener("click", () => {
      state.settings.theme = state.settings.theme === "dark" ? "light" : "dark";
      saveState();
      applySettingsToChrome();
      if (state.settings.sound) window.LexAudio.tick();
    });
    document.getElementById("btn-export-quick").addEventListener("click", exportCSV);
    document.getElementById("btn-settings").addEventListener("click", openSettings);
    document.getElementById("btn-mobile-menu").addEventListener("click", () =>
      document.getElementById("sidebar").classList.toggle("open")
    );

    // Drawer events
    document.getElementById("btn-close-drawer").addEventListener("click", closeDrawer);
    document.getElementById("btn-cancel-drawer").addEventListener("click", closeDrawer);
    document.getElementById("record-backdrop").addEventListener("click", closeDrawer);
    document.getElementById("record-form").addEventListener("submit", saveDrawerForm);

    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        drawerType = btn.dataset.type;
        document.querySelectorAll(".seg-btn").forEach((b) => b.classList.toggle("active", b === btn));
        if (!editingId) {
          const folio = generateFolio(drawerType);
          document.getElementById("f-folio").value = folio;
          document.getElementById("drawer-folio").textContent = folio;
          document.getElementById("drawer-title").textContent = drawerType === "escritura" ? "Nueva Escritura" : "Nuevo Caso Jurídico";
        }
        const match = state.tariffs.find((t) => t.type === drawerType);
        populateCategorySelect(drawerType, match ? match.id : undefined);
      });
    });

    document.getElementById("f-category").addEventListener("change", (e) => {
      if (!editingId) {
        const t = getTariff(e.target.value);
        if (t) {
          document.getElementById("f-price").value = t.price;
          drawerSteps = (t.defaultSteps || []).map((txt) => ({ text: txt, done: false }));
          renderChecklistEditor();
          updatePriceSummary();
        }
      }
    });

    document.getElementById("btn-apply-preset").addEventListener("click", () => {
      const t = getTariff(document.getElementById("f-category").value);
      if (t) {
        document.getElementById("f-price").value = t.price;
        updatePriceSummary();
        if (state.settings.sound) window.LexAudio.tick();
      }
    });

    document.getElementById("f-price").addEventListener("input", updatePriceSummary);
    document.getElementById("f-paid").addEventListener("input", updatePriceSummary);
    document.getElementById("f-include-iva").addEventListener("change", updatePriceSummary);

    document.getElementById("btn-pay-zero").addEventListener("click", () => {
      document.getElementById("f-paid").value = 0;
      updatePriceSummary();
    });
    document.getElementById("btn-pay-half").addEventListener("click", () => {
      const p = Number(document.getElementById("f-price").value) || 0;
      document.getElementById("f-paid").value = Math.round(p * 0.5 * 100) / 100;
      updatePriceSummary();
    });
    document.getElementById("btn-pay-full").addEventListener("click", () => {
      const p = Number(document.getElementById("f-price").value) || 0;
      document.getElementById("f-paid").value = p;
      updatePriceSummary();
      if (state.settings.sound) window.LexAudio.coin();
    });

    const addStepFn = () => {
      const inp = document.getElementById("new-step-input");
      const val = inp.value.trim();
      if (!val) return;
      drawerSteps.push({ text: val, done: false });
      inp.value = "";
      renderChecklistEditor();
    };
    document.getElementById("btn-add-step").addEventListener("click", addStepFn);
    document.getElementById("new-step-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter") { e.preventDefault(); addStepFn(); }
    });

    document.getElementById("btn-print-record").addEventListener("click", () => { if (editingId) printRecord(editingId); });
    document.getElementById("btn-delete-record").addEventListener("click", () => { if (editingId) deleteRecord(editingId); });
    document.getElementById("btn-duplicate-record").addEventListener("click", () => {
      if (!editingId) return;
      const orig = state.records.find((r) => r.id === editingId);
      if (!orig) return;
      const copy = JSON.parse(JSON.stringify(orig));
      copy.id = "rec-" + Date.now();
      copy.folio = generateFolio(copy.type);
      copy.title = copy.title + " (Copia)";
      copy.status = "en_proceso";
      copy.completedAt = null;
      copy.paid = 0;
      copy.date = new Date().toISOString().slice(0, 10);
      copy.steps = (copy.steps || []).map((s) => ({ ...s, done: false }));
      state.records.unshift(copy);
      saveState();
      closeDrawer();
      toast(`Duplicado como ${copy.folio}`, "success");
      renderAll();
    });

    // Quick Payment / Debt modal
    document.getElementById("btn-close-pay-modal").addEventListener("click", closePaymentModal);
    document.getElementById("pm-btn-cancel").addEventListener("click", closePaymentModal);
    document.getElementById("payment-modal").addEventListener("click", (e) => {
      if (e.target.id === "payment-modal") closePaymentModal();
    });
    const pmPrice = document.getElementById("pm-price");
    const pmPaid = document.getElementById("pm-paid");
    const pmDebt = document.getElementById("pm-debt");
    pmPrice.addEventListener("input", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      const paid = Math.max(0, Number(pmPaid.value) || 0);
      pmDebt.value = Math.round(Math.max(0, p - paid) * 100) / 100;
    });
    pmPaid.addEventListener("input", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      const paid = Math.max(0, Number(pmPaid.value) || 0);
      pmDebt.value = Math.round(Math.max(0, p - paid) * 100) / 100;
    });
    pmDebt.addEventListener("input", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      const debt = Math.max(0, Number(pmDebt.value) || 0);
      pmPaid.value = Math.round(Math.max(0, p - debt) * 100) / 100;
    });
    document.getElementById("pm-btn-zero").addEventListener("click", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      pmPaid.value = 0;
      pmDebt.value = p;
    });
    document.getElementById("pm-btn-half").addEventListener("click", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      const half = Math.round(p * 0.5 * 100) / 100;
      pmPaid.value = half;
      pmDebt.value = Math.round((p - half) * 100) / 100;
    });
    document.getElementById("pm-btn-full").addEventListener("click", () => {
      const p = Math.max(0, Number(pmPrice.value) || 0);
      pmPaid.value = p;
      pmDebt.value = 0;
    });
    document.getElementById("pay-modal-form").addEventListener("submit", (e) => {
      e.preventDefault();
      if (!payModalId) return;
      const rec = state.records.find((r) => r.id === payModalId);
      if (!rec) return;
      rec.price = Math.max(0, Number(pmPrice.value) || 0);
      rec.paid = Math.max(0, Number(pmPaid.value) || 0);
      saveState();
      closePaymentModal();
      if (state.settings.sound) window.LexAudio.coin();
      toast(`Montos actualizados en ${rec.folio}.`, "success");
      syncAchievements(true);
      renderAll();
    });

    // Settings modal
    document.getElementById("btn-close-settings").addEventListener("click", closeSettings);
    document.getElementById("settings-modal").addEventListener("click", (e) => {
      if (e.target.id === "settings-modal") closeSettings();
    });
    document.getElementById("btn-save-settings").addEventListener("click", () => {
      state.settings.firmName = document.getElementById("s-firm").value.trim() || DEFAULT_SETTINGS.firmName;
      state.settings.lawyerName = document.getElementById("s-lawyer").value.trim() || DEFAULT_SETTINGS.lawyerName;
      state.settings.currency = document.getElementById("s-currency").value;
      state.settings.monthlyGoal = Math.max(0, Number(document.getElementById("s-goal").value) || 0);
      state.settings.ivaRate = Math.max(0, Number(document.getElementById("s-iva").value) || 0);
      state.baseTotals = {
        deedsCompleted: Math.max(0, Math.floor(Number(document.getElementById("s-base-deeds").value) || 0)),
        casesClosed: Math.max(0, Math.floor(Number(document.getElementById("s-base-cases").value) || 0)),
        billed: Math.max(0, Number(document.getElementById("s-base-billed").value) || 0),
        paid: Math.max(0, Number(document.getElementById("s-base-paid").value) || 0),
        debt: Math.max(0, Number(document.getElementById("s-base-debt").value) || 0)
      };
      state.settings.sound = document.getElementById("s-sound").checked;
      state.settings.fx = document.getElementById("s-fx").checked;
      state.settings.autoLockMin = Math.max(0, Number(document.getElementById("s-autolock").value) || 0);
      saveState();
      resetInactivityTimer();
      closeSettings();
      syncAchievements(false);
      renderAll();
      toast("Datos y configuración guardados.", "success");
    });

    // Change password inside Settings
    document.getElementById("btn-change-pw").addEventListener("click", async () => {
      const curPw = document.getElementById("cp-current").value;
      const newPw = document.getElementById("cp-new").value;
      const res = await window.LexAuth.changePassword(curPw, newPw);
      if (!res || !res.ok) {
        toast((res && res.error) || "No se pudo cambiar la contraseña.", "error");
        return;
      }
      document.getElementById("cp-current").value = "";
      document.getElementById("cp-new").value = "";
      toast("Contraseña actualizada correctamente.", "success");
    });

    document.getElementById("btn-open-pw-change").addEventListener("click", () => openSettings(true));
    document.getElementById("btn-logout").addEventListener("click", () => performLogout("Sesión cerrada correctamente."));

    document.getElementById("btn-export-json").addEventListener("click", exportJSON);
    document.getElementById("btn-export-csv").addEventListener("click", exportCSV);
    document.getElementById("btn-import-json").addEventListener("click", () => document.getElementById("import-file-input").click());
    document.getElementById("import-file-input").addEventListener("change", (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.records)) throw new Error("Formato inválido");
          state.records = parsed.records;
          state.baseTotals = { ...DEFAULT_BASE_TOTALS, ...(parsed.baseTotals || {}) };
          if (Array.isArray(parsed.inventory)) state.inventory = parsed.inventory;
          if (Array.isArray(parsed.tariffs) && parsed.tariffs.length) state.tariffs = parsed.tariffs;
          if (parsed.settings) state.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
          saveState();
          syncAchievements(false);
          closeSettings();
          renderAll();
          toast("Respaldo restaurado correctamente.", "success");
        } catch (_) {
          toast("Archivo JSON inválido.", "error");
        }
      };
      reader.readAsText(file);
      e.target.value = "";
    });
    document.getElementById("btn-load-demo").addEventListener("click", () => {
      if (!confirm("¿Cargar ejemplos de demostración? Esto reemplazará los registros actuales.")) return;
      state.records = window.LexData.createSampleRecords();
      state.baseTotals = { ...DEFAULT_BASE_TOTALS };
      state.settings.monthlyGoal = 4500;
      state.tariffs = window.LexData.createReferenceTariffs();
      saveState();
      syncAchievements(false);
      closeSettings();
      renderAll();
      toast("Datos de ejemplo cargados.", "success");
    });
    document.getElementById("btn-clear-all").addEventListener("click", async () => {
      if (!confirm("¿Seguro que deseas poner en 0 todos los datos de TU usuario (registros, inventario, tarifas y saldos base)? Los datos de otros usuarios no se verán afectados.")) return;
      for (const it of (state.inventory || [])) {
        if (it.storage === "disk" && it.storedName && window.pywebview && window.pywebview.api) {
          await window.pywebview.api.delete_inventory_file(it.storedName).catch(() => {});
        } else if (it.storage === "idb" && it.fileId) {
          await LexFileStore.remove(userFileKey(it.fileId)).catch(() => {});
        }
      }
      state.records = [];
      state.inventory = [];
      state.baseTotals = { ...DEFAULT_BASE_TOTALS };
      state.settings.monthlyGoal = 0;
      state.tariffs = JSON.parse(JSON.stringify(window.LexData.DEFAULT_TARIFFS));
      saveState();
      syncAchievements(false);
      closeSettings();
      renderAll();
      toast("Todos los datos de tu usuario han quedado en 0.", "warn");
    });

    // Keyboard Shortcuts (only when logged in)
    document.addEventListener("keydown", (e) => {
      if (!currentUser) return;
      const tag = (e.target.tagName || "").toLowerCase();
      const typing = tag === "input" || tag === "textarea" || tag === "select";

      if (e.key === "Escape") {
        closeDrawer();
        closeSettings();
        closePaymentModal();
        return;
      }
      if (typing) return;

      if (e.key === "/") {
        e.preventDefault();
        searchInput.focus();
      } else if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        openDrawer(null, "escritura");
      } else if (e.key.toLowerCase() === "t") {
        state.settings.theme = state.settings.theme === "dark" ? "light" : "dark";
        saveState();
        applySettingsToChrome();
      } else if (e.key.toLowerCase() === "m") {
        state.settings.sound = !state.settings.sound;
        saveState();
        applySettingsToChrome();
      } else if (["1", "2", "3", "4", "5", "6"].includes(e.key)) {
        const order = ["dashboard", "records", "inventory", "pricing", "finance", "achievements"];
        switchView(order[Number(e.key) - 1]);
      }
    });
  }

  /* ---------------- AUTH GATE, SESSION & AUTO-LOCK ---------------- */
  function showAuthAlert(kind, msg) {
    const errEl = document.getElementById("auth-error");
    const infoEl = document.getElementById("auth-info");
    if (errEl) { errEl.hidden = true; errEl.textContent = ""; }
    if (infoEl) { infoEl.hidden = true; infoEl.textContent = ""; }
    if (!msg) return;
    const target = kind === "info" ? infoEl : errEl;
    if (target) {
      target.textContent = msg;
      target.hidden = false;
    }
  }

  function resetInactivityTimer() {
    clearTimeout(inactivityTimer);
    if (!currentUser) return;
    const mins = Number(state.settings.autoLockMin);
    if (!mins || mins <= 0) return;
    inactivityTimer = setTimeout(() => {
      if (currentUser) performLogout(`Sesión bloqueada tras ${mins} min de inactividad.`);
    }, mins * 60 * 1000);
  }

  async function refreshAuthScreen() {
    const qWrap = document.getElementById("auth-quick-users");
    if (qWrap) {
      const listRes = await window.LexAuth.listUsers().catch(() => ({ users: [] }));
      const locals = (listRes.users || []).filter((u) => u.username);
      if (locals.length) {
        qWrap.hidden = false;
        qWrap.innerHTML = `<span style="font-size:11px;color:var(--text-muted)">Usuarios:</span>` +
          locals.slice(0, 6).map((u) =>
            `<button type="button" class="auth-user-chip" data-pick-user="${esc(u.username)}">👤 ${esc(u.username)}</button>`
          ).join("");
        qWrap.querySelectorAll("[data-pick-user]").forEach((btn) => {
          btn.addEventListener("click", () => {
            document.getElementById("login-user").value = btn.dataset.pickUser;
            document.getElementById("login-pass").focus();
          });
        });
      } else {
        qWrap.hidden = true;
        qWrap.innerHTML = "";
      }
    }
  }

  function setAuthTab(tab) {
    showAuthAlert("", "");
    document.querySelectorAll("[data-auth-tab]").forEach((b) =>
      b.classList.toggle("active", b.dataset.authTab === tab)
    );
    document.getElementById("auth-login-form").hidden = tab !== "login";
    document.getElementById("auth-register-form").hidden = tab !== "register";
    document.getElementById("auth-changepw-form").hidden = tab !== "changepw";
  }

  async function enterAuthenticatedSession(user) {
    showAuthAlert("", "");
    currentUser = user;
    unlockedCache = new Set();
    state = loadStateForUser(user);

    // Load encrypted per-user file from desktop host if running in LegalTech.exe
    if (window.pywebview && window.pywebview.api && typeof window.pywebview.api.load_state === "function") {
      try {
        const raw = await window.pywebview.api.load_state();
        if (raw) {
          state = normalizeState(JSON.parse(raw));
          localStorage.setItem(userStorageKey(), JSON.stringify(state));
        }
      } catch (_) {}
    }

    document.getElementById("auth-screen").hidden = true;
    document.getElementById("app-shell").hidden = false;
    activeView = "dashboard";
    filters.search = "";
    const si = document.getElementById("global-search");
    if (si) si.value = "";
    syncAchievements(false);
    const st = computeStats();
    lastGoalHit = st.goal > 0 && st.goalPct >= 100;
    switchView("dashboard");
    applySettingsToChrome();
    resetInactivityTimer();
  }

  async function performLogout(message) {
    clearTimeout(inactivityTimer);
    closeDrawer();
    closeSettings();
    closePaymentModal();
    await window.LexAuth.logout().catch(() => {});
    currentUser = null;
    state = createEmptyState();
    unlockedCache = new Set();
    document.getElementById("app-shell").hidden = true;
    document.getElementById("auth-screen").hidden = false;
    document.getElementById("login-pass").value = "";
    setAuthTab("login");
    await refreshAuthScreen();
    if (message) showAuthAlert("info", message);
  }

  function bindAuthEvents() {
    document.querySelectorAll("[data-auth-tab]").forEach((btn) =>
      btn.addEventListener("click", () => setAuthTab(btn.dataset.authTab))
    );

    document.querySelectorAll("[data-toggle-pw]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const inp = document.getElementById(btn.dataset.togglePw);
        if (inp) inp.type = inp.type === "password" ? "text" : "password";
      });
    });

    document.getElementById("auth-theme-toggle").addEventListener("click", () => {
      const cur = document.documentElement.getAttribute("data-theme") || "dark";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem("legaltech_theme_pref", next); } catch (_) {}
      if (currentUser) { state.settings.theme = next; saveState(); applySettingsToChrome(); }
    });

    document.getElementById("reg-pass").addEventListener("input", (e) => {
      const res = window.LexAuth.passwordStrength(e.target.value);
      const bar = document.getElementById("reg-pw-bar");
      const lbl = document.getElementById("reg-pw-label");
      if (bar) { bar.style.width = `${res.pct}%`; bar.style.background = res.color; }
      if (lbl) lbl.textContent = e.target.value ? `Seguridad: ${res.label}` : "Seguridad: —";
    });

    document.getElementById("auth-login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      showAuthAlert("", "");
      const btn = document.getElementById("btn-login-submit");
      btn.disabled = true;
      btn.textContent = "Verificando...";
      try {
        const user = document.getElementById("login-user").value;
        const pass = document.getElementById("login-pass").value;
        const res = await window.LexAuth.loginLocal(user, pass);
        if (!res || !res.ok) {
          showAuthAlert("error", (res && res.error) || "No se pudo iniciar sesión.");
          return;
        }
        await enterAuthenticatedSession(res.user);
        toast(`Bienvenido, ${res.user.displayName}.`, "success");
      } finally {
        btn.disabled = false;
        btn.textContent = "Entrar a LegalTech";
      }
    });

    const btnDemoLogin = document.getElementById("btn-demo-login");
    if (btnDemoLogin) {
      btnDemoLogin.addEventListener("click", async () => {
        showAuthAlert("", "");
        btnDemoLogin.disabled = true;
        btnDemoLogin.textContent = "Preparando entorno demo...";
        try {
          const demoUser = "demo.legaltech";
          const demoPass = "Demo2026!";
          let res = await window.LexAuth.loginLocal(demoUser, demoPass);
          if (!res || !res.ok) {
            res = await window.LexAuth.registerLocal({
              displayName: "Lic. Carlos Viera (Demo)",
              username: demoUser,
              email: "demo@legaltech.sv",
              password: demoPass
            });
          }
          if (!res || !res.ok) {
            showAuthAlert("error", (res && res.error) || "No se pudo iniciar el modo demo.");
            return;
          }
          await enterAuthenticatedSession(res.user);
          const hasData = (state.records.cases && state.records.cases.length > 0) ||
                          (state.records.deeds && state.records.deeds.length > 0);
          if (!hasData && window.LexData && typeof window.LexData.createSampleRecords === "function") {
            state.records = window.LexData.createSampleRecords();
            await saveState();
            renderAll();
          }
          toast("Modo demostración listo con datos de ejemplo.", "success");
        } finally {
          btnDemoLogin.disabled = false;
          btnDemoLogin.textContent = "Explorar con datos de demostración";
        }
      });
    }

    document.getElementById("auth-register-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      showAuthAlert("", "");
      const pw1 = document.getElementById("reg-pass").value;
      const pw2 = document.getElementById("reg-pass-2").value;
      if (pw1 !== pw2) {
        showAuthAlert("error", "Las contraseñas no coinciden.");
        return;
      }
      const btn = document.getElementById("btn-reg-submit");
      btn.disabled = true;
      btn.textContent = "Creando cuenta segura...";
      try {
        const res = await window.LexAuth.registerLocal({
          displayName: document.getElementById("reg-name").value,
          username: document.getElementById("reg-user").value,
          email: document.getElementById("reg-email").value,
          password: pw1
        });
        if (!res || !res.ok) {
          showAuthAlert("error", (res && res.error) || "No se pudo crear la cuenta.");
          return;
        }
        document.getElementById("auth-register-form").reset();
        await enterAuthenticatedSession(res.user);
        toast("Cuenta local creada con cifrado seguro. ¡Bienvenido!", "success");
      } finally {
        btn.disabled = false;
        btn.textContent = "Crear cuenta y entrar";
      }
    });

    document.getElementById("acpw-new").addEventListener("input", (e) => {
      const res = window.LexAuth.passwordStrength(e.target.value);
      const bar = document.getElementById("acpw-pw-bar");
      const lbl = document.getElementById("acpw-pw-label");
      if (bar) { bar.style.width = `${res.pct}%`; bar.style.background = res.color; }
      if (lbl) lbl.textContent = e.target.value ? `Seguridad: ${res.label}` : "Seguridad: —";
    });

    document.getElementById("auth-changepw-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      showAuthAlert("", "");
      const new1 = document.getElementById("acpw-new").value;
      const new2 = document.getElementById("acpw-new-2").value;
      if (new1 !== new2) {
        showAuthAlert("error", "Las nuevas contraseñas no coinciden.");
        return;
      }
      const btn = document.getElementById("btn-acpw-submit");
      btn.disabled = true;
      btn.textContent = "Actualizando...";
      try {
        const userVal = document.getElementById("acpw-user").value;
        const curVal = document.getElementById("acpw-current").value;
        const res = await window.LexAuth.changePasswordByUser(userVal, curVal, new1);
        if (!res || !res.ok) {
          showAuthAlert("error", (res && res.error) || "No se pudo actualizar la contraseña.");
          return;
        }
        document.getElementById("auth-changepw-form").reset();
        const bar = document.getElementById("acpw-pw-bar");
        const lbl = document.getElementById("acpw-pw-label");
        if (bar) bar.style.width = "0%";
        if (lbl) lbl.textContent = "Seguridad: —";
        setAuthTab("login");
        document.getElementById("login-user").value = userVal.trim();
        document.getElementById("login-pass").focus();
        showAuthAlert("info", "✓ Contraseña actualizada correctamente. Ya podés iniciar sesión.");
      } finally {
        btn.disabled = false;
        btn.textContent = "Actualizar contraseña";
      }
    });

    ["click", "keydown", "mousemove", "touchstart"].forEach((evt) => {
      document.addEventListener(evt, () => {
        if (currentUser) resetInactivityTimer();
      }, { passive: true });
    });
  }

  async function bootstrapApp() {
    try {
      const savedTheme = localStorage.getItem("legaltech_theme_pref");
      if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
      }
    } catch (_) {}

    const status = await window.LexAuth.getStatus().catch(() => ({ hasUsers: false, activeUser: null }));
    if (status && status.activeUser) {
      await enterAuthenticatedSession(status.activeUser);
    } else {
      document.getElementById("app-shell").hidden = true;
      document.getElementById("auth-screen").hidden = false;
      setAuthTab(status && status.hasUsers ? "login" : "register");
      await refreshAuthScreen();
    }
  }

  // Init
  bindEvents();
  bindAuthEvents();
  bootstrapApp();
  window.addEventListener("pywebviewready", () => {
    refreshAuthScreen();
  });
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }
})();
