/* ============================================================================
   LegalTech — Hand-Crafted Interactive SVG Charts (Zero external libs / Offline)
   ============================================================================ */
(function () {
  const MONTHS_ES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const PALETTE = ["#d4af37", "#10b981", "#3b82f6", "#8b5cf6", "#f59e0b", "#ec4899", "#06b6d4"];

  function showTip(evt, html) {
    const tip = document.getElementById("chart-tooltip");
    if (!tip) return;
    tip.innerHTML = html;
    tip.hidden = false;
    positionTip(evt);
  }

  function positionTip(evt) {
    const tip = document.getElementById("chart-tooltip");
    if (!tip || tip.hidden) return;
    const x = Math.min(window.innerWidth - tip.offsetWidth - 14, evt.clientX + 14);
    const y = Math.max(12, evt.clientY - tip.offsetHeight - 12);
    tip.style.left = x + "px";
    tip.style.top = y + "px";
  }

  function hideTip() {
    const tip = document.getElementById("chart-tooltip");
    if (tip) tip.hidden = true;
  }

  function renderMonthlyChart(container, records, goal, formatMoney) {
    if (!container) return;
    const now = new Date();
    const buckets = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: MONTHS_ES[d.getMonth()],
        total: 0,
        paid: 0,
        count: 0
      });
    }

    records.forEach((r) => {
      const dateStr = r.date || (r.completedAt ? r.completedAt.slice(0, 10) : "");
      if (!dateStr) return;
      const key = dateStr.slice(0, 7);
      const b = buckets.find((x) => x.key === key);
      if (b) {
        b.total += Number(r.price) || 0;
        b.paid += Number(r.paid) || 0;
        b.count += 1;
      }
    });

    const maxVal = Math.max(
      goal * 1.08 || 0,
      ...buckets.map((b) => b.total),
      1500
    );

    const W = 560, H = 228;
    const padL = 56, padR = 16, padT = 18, padB = 34;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const stepX = plotW / buckets.length;
    const barW = Math.min(44, stepX * 0.54);

    let gridLines = "";
    for (let i = 0; i <= 4; i++) {
      const val = (maxVal / 4) * i;
      const y = padT + plotH - (val / maxVal) * plotH;
      const shortVal = val >= 1000 ? (val / 1000).toFixed(val % 1000 === 0 ? 0 : 1) + "k" : Math.round(val);
      gridLines += `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="currentColor" stroke-opacity="0.1" stroke-dasharray="4 4"/>
        <text x="${padL - 8}" y="${y + 4}" text-anchor="end" fill="currentColor" fill-opacity="0.52" font-size="11" font-weight="600">${shortVal}</text>
      `;
    }

    let goalLine = "";
    if (goal > 0 && goal <= maxVal) {
      const gy = padT + plotH - (goal / maxVal) * plotH;
      goalLine = `
        <line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="#d4af37" stroke-width="1.5" stroke-dasharray="6 4" stroke-opacity="0.8"/>
        <text x="${W - padR}" y="${gy - 5}" text-anchor="end" fill="#d4af37" font-size="10" font-weight="700">META</text>
      `;
    }

    let bars = "";
    buckets.forEach((b, idx) => {
      const cx = padL + stepX * idx + stepX / 2;
      const hTotal = Math.max(b.total > 0 ? 4 : 0, (b.total / maxVal) * plotH);
      const hPaid = Math.max(b.paid > 0 ? 4 : 0, (Math.min(b.paid, b.total) / maxVal) * plotH);
      const yTotal = padT + plotH - hTotal;
      const yPaid = padT + plotH - hPaid;
      bars += `
        <g class="bar-group" data-idx="${idx}" style="cursor:pointer">
          <rect x="${cx - barW / 2}" y="${padT}" width="${barW}" height="${plotH}" fill="transparent"/>
          <rect x="${cx - barW / 2}" y="${yTotal}" width="${barW}" height="${hTotal}" rx="7" fill="var(--gold-soft)" stroke="var(--gold)" stroke-opacity="0.45" stroke-width="1"/>
          <rect x="${cx - barW / 2}" y="${yPaid}" width="${barW}" height="${hPaid}" rx="7" fill="url(#goldBarGrad)"/>
          <text x="${cx}" y="${H - 12}" text-anchor="middle" fill="currentColor" fill-opacity="0.72" font-size="12" font-weight="600">${b.label}</text>
        </g>
      `;
    });

    const hasAnyData = buckets.some((b) => b.total > 0 || b.paid > 0);
    const emptyHint = !hasAnyData
      ? `<text x="${padL + plotW / 2}" y="${padT + plotH / 2}" text-anchor="middle" fill="currentColor" fill-opacity="0.45" font-size="12.5" font-weight="600">Sin movimientos aún — registrá tu primer caso o escritura</text>`
      : "";

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ingresos mensuales">
        <defs>
          <linearGradient id="goldBarGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ecd06f"/>
            <stop offset="100%" stop-color="#c39523"/>
          </linearGradient>
        </defs>
        ${gridLines}
        ${goalLine}
        ${bars}
        ${emptyHint}
      </svg>
    `;

    container.querySelectorAll(".bar-group").forEach((g) => {
      const idx = Number(g.dataset.idx);
      const b = buckets[idx];
      g.addEventListener("mouseenter", (e) => {
        showTip(e, `
          <div style="font-weight:800;color:var(--gold);margin-bottom:3px">${b.label} · ${b.count} registro${b.count === 1 ? "" : "s"}</div>
          <div>Facturado: <strong>${formatMoney(b.total)}</strong></div>
          <div>Cobrado: <strong style="color:var(--emerald)">${formatMoney(b.paid)}</strong></div>
        `);
      });
      g.addEventListener("mousemove", positionTip);
      g.addEventListener("mouseleave", hideTip);
    });
  }

  function renderCategoryDonut(container, records, tariffs, formatMoney) {
    if (!container) return;
    const map = {};
    records.forEach((r) => {
      const cat = tariffs.find((t) => t.id === r.categoryId);
      const name = cat ? cat.name : "Otros";
      map[name] = (map[name] || 0) + (Number(r.price) || 0);
    });

    const entries = Object.entries(map)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);
    const total = entries.reduce((sum, [, v]) => sum + v, 0);

    if (!total) {
      container.innerHTML = `<div class="empty-state" style="padding:24px 0"><p>Aún no hay montos registrados.</p></div>`;
      return;
    }

    const r = 64, cx = 86, cy = 86, circ = 2 * Math.PI * r;
    let offset = 0;
    let arcs = "";
    let legend = "";

    entries.forEach(([name, val], i) => {
      const color = PALETTE[i % PALETTE.length];
      const frac = val / total;
      const dash = frac * circ;
      const pct = Math.round(frac * 100);
      arcs += `
        <circle class="donut-seg" data-name="${name.replace(/"/g, "&quot;")}" data-val="${val}" data-pct="${pct}"
          cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="22"
          stroke-dasharray="${Math.max(1, dash - 2)} ${circ}" stroke-dashoffset="${-offset}"
          transform="rotate(-90 ${cx} ${cy})" style="cursor:pointer;transition:stroke-width 0.18s ease"/>
      `;
      offset += dash;
      legend += `
        <div class="legend-row">
          <div class="legend-left">
            <span class="legend-dot" style="background:${color}"></span>
            <span class="legend-name" title="${name}">${name}</span>
          </div>
          <span class="legend-val">${pct}%</span>
        </div>
      `;
    });

    container.innerHTML = `
      <div class="donut-layout">
        <div class="donut-svg-wrap">
          <svg viewBox="0 0 172 172" role="img" aria-label="Distribución por categoría">
            <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(148,163,184,0.14)" stroke-width="22"/>
            ${arcs}
            <text x="${cx}" y="${cy - 4}" text-anchor="middle" fill="currentColor" font-size="11" font-weight="600" opacity="0.65">TOTAL</text>
            <text x="${cx}" y="${cy + 14}" text-anchor="middle" fill="currentColor" font-size="14" font-weight="800">${formatMoney(total, true)}</text>
          </svg>
        </div>
        <div class="donut-legend">${legend}</div>
      </div>
    `;

    container.querySelectorAll(".donut-seg").forEach((seg) => {
      seg.addEventListener("mouseenter", (e) => {
        seg.setAttribute("stroke-width", "26");
        showTip(e, `
          <div style="font-weight:800;color:var(--gold)">${seg.dataset.name}</div>
          <div>${formatMoney(Number(seg.dataset.val))} (${seg.dataset.pct}%)</div>
        `);
      });
      seg.addEventListener("mousemove", positionTip);
      seg.addEventListener("mouseleave", () => {
        seg.setAttribute("stroke-width", "22");
        hideTip();
      });
    });
  }

  window.LexCharts = {
    renderMonthlyChart,
    renderCategoryDonut
  };
})();
