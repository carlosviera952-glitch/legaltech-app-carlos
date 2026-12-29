# LegalTech v2.1 — Gestión Segura de Casos, Escrituras, Inventario y Honorarios

**Desarrollado por LatamTech** · Configurado en **español de El Salvador (`es-SV`)**, moneda **USD (`$`)** e **IVA del 13%**.

**Todos los datos inician en `0`**, protegidos por **inicio de sesión local obligatorio**, **cambio de contraseña seguro** y **aislamiento estricto por usuario**.

## Instalación en cualquier PC con Windows

1. Abrí **`Instalador\LegalTech_Instalador_v2.1.exe`** (verificable con `LegalTech_Instalador_v2.1_SHA256.txt`).
2. Seguí el asistente en español (crea acceso directo en el Escritorio y Menú Inicio, e incluye desinstalador en Windows).
3. Funciona en **Windows 10 y Windows 11 (64 bits)** sin instalar Python ni dependencias externas.

## Seguridad y Acceso Local (v2.1)

- **100% usuarios locales (sin Google ni servicios externos):** cada abogado puede crear su propia cuenta local fácilmente desde la pantalla de acceso (**Crear usuario**).
- **Cambio de contraseña en dos lugares:**
  1. Directamente en la pestaña **Cambiar clave** de la pantalla de inicio de sesión (pide usuario, contraseña actual y nueva contraseña).
  2. Dentro de la App, haciendo clic en el **ícono de llave (`🔑`)** junto a tu usuario en la barra lateral o en **Configuración → Seguridad y sesión**.
- **Aislamiento total por usuario:** cada cuenta guarda sus datos cifrados (`datos.enc` con **Fernet AES-128-CBC + HMAC-SHA256** protegido por **Windows DPAPI**), sus archivos privados en `inventario\` y su propio registro `audit.log` en `%APPDATA%\LegalTech\users\<user_id>\`.
- **Protección contra ataques:**
  - **PBKDF2-HMAC-SHA256 (600,000 iteraciones)** con *salt* aleatorio único y comparación en tiempo constante.
  - Bloqueo temporal progresivo tras 5 intentos fallidos (tanto en inicio de sesión como en cambio de contraseña).
  - Auto-bloqueo por inactividad configurable.
  - `Content-Security-Policy (CSP)` estricta sin dominios externos de scripts/conexiones, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, anti DNS-rebinding y protección contra inyección de fórmulas CSV (CWE-1236).
  - Bloqueo de ejecución directa de archivos peligrosos (`.exe`, `.bat`, `.ps1`, `.vbs`, `.msi`, etc.) en el Inventario.

---
*Desarrollado por LatamTech*
