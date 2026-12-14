(function (global) {
  "use strict";

  function escapeXml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderVerticalBarChart(container, items, options) {
    if (!container) return;
    const opts = options || {};
    const maxVal = Math.max(1, ...items.map((i) => Number(i.value) || 0));
    const width = 560;
    const height = 250;
    const padLeft = 40;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 38;
    const chartW = width - padLeft - padRight;
    const chartH = height - padTop - padBottom;
    const barGap = 14;
    const barW = Math.max(18, (chartW - barGap * (items.length - 1)) / Math.max(1, items.length));

    const palette = ["#2563eb", "#0ea5e9", "#101218", "#f4cb63", "#8b5cf6", "#2563eb", "#0ea5e9", "#101218"];

    let gridLines = "";
    for (let g = 0; g <= 4; g++) {
      const y = padTop + chartH - (chartH * g) / 4;
      const val = Math.round((maxVal * g) / 4);
      gridLines += `<line x1="${padLeft}" y1="${y}" x2="${width - padRight}" y2="${y}" stroke="#e3e8f0" stroke-dasharray="3,3" />`;
      gridLines += `<text x="${padLeft - 8}" y="${y + 4}" text-anchor="end" font-size="11" fill="#8892a6" font-weight="600">${val}</text>`;
    }

    let bars = "";
    items.forEach((item, idx) => {
      const val = Number(item.value) || 0;
      const barH = Math.max(val > 0 ? 6 : 2, (val / maxVal) * chartH);
      const x = padLeft + idx * (barW + barGap);
      const y = padTop + chartH - barH;
      const color = item.color || palette[idx % palette.length];
      bars += `
        <g>
          <title>${escapeXml(item.tooltip || item.label + ": " + val)}</title>
          <rect x="${x}" y="${y}" width="${barW}" height="${barH}" rx="8" fill="${color}" opacity="${val > 0 ? 0.92 : 0.25}" />
          <text x="${x + barW / 2}" y="${y - 6}" text-anchor="middle" font-size="11" font-weight="700" fill="#111318">${val}</text>
          <text x="${x + barW / 2}" y="${height - 14}" text-anchor="middle" font-size="11" font-weight="700" fill="#5d6678">${escapeXml(item.label)}</text>
        </g>`;
    });

    container.innerHTML = `
      <svg viewBox="0 0 ${width} ${height}" width="100%" height="100%" role="img" aria-label="${escapeXml(opts.ariaLabel || "Bar Chart")}">
        ${gridLines}
        ${bars}
      </svg>`;
  }

  function renderHorizontalRanking(container, items) {
    if (!container) return;
    if (!items || items.length === 0) {
      container.innerHTML = `
        <div class="empty-state" style="padding:28px 14px;">
          <h4>No Subject Views Recorded Yet</h4>
          <p>Add subjects and browse their pages to see subject-wise analytics here.</p>
        </div>`;
      return;
    }

    const top = items.slice(0, 7);
    const maxVal = Math.max(1, ...top.map((i) => Number(i.value) || 0));
    const colors = ["#2563eb", "#0ea5e9", "#f4cb63", "#dfaef7", "#101218", "#2563eb", "#0ea5e9"];

    container.innerHTML = top
      .map((item, idx) => {
        const val = Number(item.value) || 0;
        const pct = Math.max(val > 0 ? 4 : 0, Math.round((val / maxVal) * 100));
        return `
          <div style="margin-bottom:12px;">
            <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.84rem;font-weight:700;margin-bottom:5px;gap:8px;">
              <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeXml(item.label)}</span>
              <span style="color:#5d6678;font-variant-numeric:tabular-nums;">${val} views</span>
            </div>
            <div style="width:100%;height:8px;border-radius:999px;background:#ebeff6;overflow:hidden;">
              <div style="width:${pct}%;height:100%;border-radius:999px;background:${colors[idx % colors.length]};transition:width 0.3s ease;"></div>
            </div>
          </div>`;
      })
      .join("");
  }

  global.MechCharts = {
    renderVerticalBarChart: renderVerticalBarChart,
    renderHorizontalRanking: renderHorizontalRanking,
  };
})(window);
