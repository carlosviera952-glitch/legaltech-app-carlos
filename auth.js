/* ============================================================================
   LegalTech — Security & Local Authentication Module (v2.1)
   Desarrollado por LatamTech
   - Desktop mode: delegates all auth, hashing, locking & per-user encryption
     to Python DesktopAPI (PBKDF2-HMAC-SHA256 600k + Fernet AES + DPAPI).
   - Browser mode: Web Crypto API PBKDF2-HMAC-SHA256 (600,000 iterations + salt)
     with brute-force lockout and strict per-user namespace isolation.
   Zero plaintext passwords are ever stored. 100% local user accounts.
   ============================================================================ */
(function () {
  "use strict";

  const USERS_KEY = "legaltech_users_v1";
  const SESSION_KEY = "legaltech_session_v1";
  const PBKDF2_ITERS = 600000;
  const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;
  const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

  function isDesktopAuth() {
    return !!(window.pywebview && window.pywebview.api && typeof window.pywebview.api.login_local === "function");
  }

  function bytesToB64(bytes) {
    let bin = "";
    const arr = new Uint8Array(bytes);
    for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i]);
    return btoa(bin);
  }

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function constantTimeEq(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
    return diff === 0;
  }

  async function pbkdf2Browser(password, saltBytes, iterations) {
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      "raw",
      enc.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"]
    );
    const bits = await window.crypto.subtle.deriveBits(
      { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
      baseKey,
      256
    );
    return new Uint8Array(bits);
  }

  function loadBrowserUsers() {
    try {
      const raw = localStorage.getItem(USERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveBrowserUsers(list) {
    localStorage.setItem(USERS_KEY, JSON.stringify(list));
  }

  function publicUser(u) {
    return {
      userId: u.userId,
      provider: "local",
      username: u.username || "",
      displayName: u.displayName || "",
      email: u.email || "",
      createdAt: u.createdAt || "",
      lastLoginAt: u.lastLoginAt || ""
    };
  }

  function validatePasswordFormat(pw) {
    const s = String(pw || "");
    if (s.length < 8) return "La contraseña debe tener al menos 8 caracteres.";
    if (!(/[a-zA-Z]/.test(s) && /\d/.test(s))) {
      return "La contraseña debe combinar al menos letras y números.";
    }
    return null;
  }

  function passwordStrength(pw) {
    const s = String(pw || "");
    let score = 0;
    if (s.length >= 8) score++;
    if (s.length >= 12) score++;
    if (/[a-z]/.test(s) && /[A-Z]/.test(s)) score++;
    if (/\d/.test(s)) score++;
    if (/[^a-zA-Z0-9]/.test(s)) score++;
    const labels = ["Muy débil", "Débil", "Regular", "Buena", "Fuerte", "Excelente"];
    const colors = ["#ef4444", "#ef4444", "#f59e0b", "#3b82f6", "#10b981", "#10b981"];
    return { score, pct: Math.round((score / 5) * 100), label: labels[score], color: colors[score] };
  }

  function csvSafe(val) {
    let s = String(val ?? "");
    // Prevent CSV Formula Injection (CWE-1236) in Excel / Calc
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function randomHex(byteLen) {
    const arr = new Uint8Array(byteLen);
    window.crypto.getRandomValues(arr);
    return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  const LegalTechAuth = {
    isDesktop: isDesktopAuth,
    passwordStrength,
    csvSafe,

    async getStatus() {
      if (isDesktopAuth()) {
        return await window.pywebview.api.get_security_status();
      }
      const users = loadBrowserUsers();
      let activeUser = null;
      try {
        const sid = sessionStorage.getItem(SESSION_KEY);
        if (sid) {
          const found = users.find((u) => u.userId === sid);
          if (found) activeUser = publicUser(found);
        }
      } catch (_) {}
      return {
        ok: true,
        isDesktop: false,
        version: "2.1.0",
        hasUsers: users.length > 0,
        userCount: users.length,
        encryption: "Aislamiento por usuario + Web Crypto",
        passwordHash: `PBKDF2-HMAC-SHA256 (${PBKDF2_ITERS.toLocaleString("es-SV")} iteraciones)`,
        activeUser
      };
    },

    async listUsers() {
      if (isDesktopAuth()) {
        return await window.pywebview.api.list_local_usernames();
      }
      const users = loadBrowserUsers();
      return {
        ok: true,
        users: users
          .filter((u) => (u.provider || "local") === "local")
          .map((u) => ({
            username: u.username || "",
            displayName: u.displayName || ""
          }))
      };
    },

    async registerLocal({ username, password, displayName, email }) {
      if (isDesktopAuth()) {
        return await window.pywebview.api.register_local(username, password, displayName, email || "");
      }
      const uname = String(username || "").trim().toLowerCase();
      const dname = String(displayName || "").trim();
      const mail = String(email || "").trim().toLowerCase();
      const pw = String(password || "");

      if (!USERNAME_RE.test(uname)) {
        return { ok: false, error: "El usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo)." };
      }
      if (dname.length < 2) return { ok: false, error: "Ingresá tu nombre completo." };
      if (mail && !EMAIL_RE.test(mail)) return { ok: false, error: "El correo electrónico no tiene un formato válido." };
      const pwErr = validatePasswordFormat(pw);
      if (pwErr) return { ok: false, error: pwErr };
      if (!window.crypto || !window.crypto.subtle) {
        return { ok: false, error: "Tu navegador no soporta cifrado Web Crypto. Usá LegalTech.exe o localhost/HTTPS." };
      }

      const users = loadBrowserUsers();
      if (users.some((u) => (u.username || "").toLowerCase() === uname)) {
        return { ok: false, error: "Ese nombre de usuario ya existe. Elegí otro." };
      }
      if (mail && users.some((u) => u.email && u.email.toLowerCase() === mail)) {
        return { ok: false, error: "Ya existe una cuenta con ese correo electrónico." };
      }

      const salt = new Uint8Array(16);
      window.crypto.getRandomValues(salt);
      const hash = await pbkdf2Browser(pw, salt, PBKDF2_ITERS);
      const nowIso = new Date().toISOString();
      const newUser = {
        userId: "usr-" + randomHex(8),
        provider: "local",
        username: uname,
        displayName: dname.slice(0, 80),
        email: mail,
        passwordHash: bytesToB64(hash),
        salt: bytesToB64(salt),
        iterations: PBKDF2_ITERS,
        createdAt: nowIso,
        lastLoginAt: nowIso,
        failedAttempts: 0,
        lockedUntil: 0
      };
      users.push(newUser);
      saveBrowserUsers(users);
      sessionStorage.setItem(SESSION_KEY, newUser.userId);
      return { ok: true, user: publicUser(newUser) };
    },

    async loginLocal(identifier, password) {
      if (isDesktopAuth()) {
        return await window.pywebview.api.login_local(identifier, password);
      }
      const ident = String(identifier || "").trim().toLowerCase();
      const pw = String(password || "");
      if (!ident || !pw) return { ok: false, error: "Ingresá tu usuario y contraseña." };

      const users = loadBrowserUsers();
      const u = users.find(
        (x) => (x.username || "").toLowerCase() === ident || (x.email && x.email.toLowerCase() === ident)
      );
      if (!u) {
        await pbkdf2Browser(pw, new Uint8Array(16), 20000);
        return { ok: false, error: "Usuario o contraseña incorrectos." };
      }

      const now = Date.now();
      if ((u.lockedUntil || 0) > now) {
        const waitSec = Math.ceil((u.lockedUntil - now) / 1000);
        return { ok: false, error: `Cuenta bloqueada temporalmente por seguridad. Intentá en ${waitSec} s.` };
      }

      const saltBytes = b64ToBytes(u.salt);
      const expected = b64ToBytes(u.passwordHash);
      const actual = await pbkdf2Browser(pw, saltBytes, Number(u.iterations) || PBKDF2_ITERS);
      if (!constantTimeEq(actual, expected)) {
        const fails = (Number(u.failedAttempts) || 0) + 1;
        u.failedAttempts = fails;
        if (fails >= 5) {
          const penaltySec = Math.min(300, 30 * Math.pow(2, fails - 5));
          u.lockedUntil = now + penaltySec * 1000;
          saveBrowserUsers(users);
          return { ok: false, error: `Demasiados intentos fallidos. Cuenta bloqueada por ${penaltySec} s.` };
        }
        saveBrowserUsers(users);
        return { ok: false, error: `Usuario o contraseña incorrectos. (${5 - fails} intentos restantes)` };
      }

      u.failedAttempts = 0;
      u.lockedUntil = 0;
      u.lastLoginAt = new Date().toISOString();
      saveBrowserUsers(users);
      sessionStorage.setItem(SESSION_KEY, u.userId);
      return { ok: true, user: publicUser(u) };
    },

    async changePassword(currentPassword, newPassword) {
      if (isDesktopAuth()) {
        return await window.pywebview.api.change_password(currentPassword, newPassword);
      }
      const sid = sessionStorage.getItem(SESSION_KEY);
      if (!sid) return { ok: false, error: "Sesión no iniciada." };
      const pwErr = validatePasswordFormat(newPassword);
      if (pwErr) return { ok: false, error: pwErr };
      if (currentPassword === newPassword) {
        return { ok: false, error: "La nueva contraseña debe ser diferente a la actual." };
      }
      const users = loadBrowserUsers();
      const u = users.find((x) => x.userId === sid);
      if (!u) return { ok: false, error: "Usuario no encontrado." };

      const actual = await pbkdf2Browser(currentPassword, b64ToBytes(u.salt), Number(u.iterations) || PBKDF2_ITERS);
      if (!constantTimeEq(actual, b64ToBytes(u.passwordHash))) {
        return { ok: false, error: "La contraseña actual es incorrecta." };
      }
      const newSalt = new Uint8Array(16);
      window.crypto.getRandomValues(newSalt);
      const newHash = await pbkdf2Browser(newPassword, newSalt, PBKDF2_ITERS);
      u.salt = bytesToB64(newSalt);
      u.passwordHash = bytesToB64(newHash);
      u.iterations = PBKDF2_ITERS;
      u.failedAttempts = 0;
      u.lockedUntil = 0;
      saveBrowserUsers(users);
      return { ok: true };
    },

    async changePasswordByUser(identifier, currentPassword, newPassword) {
      if (isDesktopAuth()) {
        return await window.pywebview.api.change_password_by_user(identifier, currentPassword, newPassword);
      }
      const ident = String(identifier || "").trim().toLowerCase();
      const curPw = String(currentPassword || "");
      const newPw = String(newPassword || "");
      if (!ident || !curPw) return { ok: false, error: "Ingresá tu usuario y contraseña actual." };
      const pwErr = validatePasswordFormat(newPw);
      if (pwErr) return { ok: false, error: pwErr };
      if (curPw === newPw) {
        return { ok: false, error: "La nueva contraseña debe ser diferente a la actual." };
      }

      const users = loadBrowserUsers();
      const u = users.find(
        (x) => (x.username || "").toLowerCase() === ident || (x.email && x.email.toLowerCase() === ident)
      );
      if (!u) {
        await pbkdf2Browser(curPw, new Uint8Array(16), 20000);
        return { ok: false, error: "Usuario o contraseña actual incorrectos." };
      }

      const now = Date.now();
      if ((u.lockedUntil || 0) > now) {
        const waitSec = Math.ceil((u.lockedUntil - now) / 1000);
        return { ok: false, error: `Cuenta bloqueada temporalmente por seguridad. Intentá en ${waitSec} s.` };
      }

      const actual = await pbkdf2Browser(curPw, b64ToBytes(u.salt), Number(u.iterations) || PBKDF2_ITERS);
      if (!constantTimeEq(actual, b64ToBytes(u.passwordHash))) {
        const fails = (Number(u.failedAttempts) || 0) + 1;
        u.failedAttempts = fails;
        if (fails >= 5) {
          const penaltySec = Math.min(300, 30 * Math.pow(2, fails - 5));
          u.lockedUntil = now + penaltySec * 1000;
          saveBrowserUsers(users);
          return { ok: false, error: `Demasiados intentos fallidos. Cuenta bloqueada por ${penaltySec} s.` };
        }
        saveBrowserUsers(users);
        return { ok: false, error: `Usuario o contraseña actual incorrectos. (${5 - fails} intentos restantes)` };
      }

      const newSalt = new Uint8Array(16);
      window.crypto.getRandomValues(newSalt);
      const newHash = await pbkdf2Browser(newPw, newSalt, PBKDF2_ITERS);
      u.salt = bytesToB64(newSalt);
      u.passwordHash = bytesToB64(newHash);
      u.iterations = PBKDF2_ITERS;
      u.failedAttempts = 0;
      u.lockedUntil = 0;
      saveBrowserUsers(users);
      return { ok: true };
    },

    async logout() {
      if (isDesktopAuth()) {
        return await window.pywebview.api.logout();
      }
      sessionStorage.removeItem(SESSION_KEY);
      return { ok: true };
    },

    async getAuditLog() {
      if (isDesktopAuth()) {
        return await window.pywebview.api.get_audit_log();
      }
      return { ok: true, entries: [] };
    }
  };

  window.LexAuth = LegalTechAuth;
})();
