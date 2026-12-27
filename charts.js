/**
 * MedTrack Zero-Dependency Interactive SVG Charts
 * Renders:
 *  - Blood Pressure (SYS / DIA with threshold shading)
 *  - Heart Rate (bpm with 60-100 normal band)
 *  - Capillary Blood Glucose (mmol/L with 3.9-10.0 target band + insulin/oral treatment badges)
 */

(function (global) {
  "use strict";

  const { formatDateVN, evaluateVitals, evaluateGlucose, formatGlucoseTreatment } = global.MedTrackStorage;

  function createSvgEl(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        el.setAttribute(k, String(v));
      }
    }
    return el;
  }

  function ensureTooltip(container) {
    let tip = container.querySelector(".chart-tooltip");
    if (!tip) {
      tip = document.createElement("div");
      tip.className = "chart-tooltip hidden";
      container.appendChild(tip);
    }
    return tip;
  }

  function showTooltip(container, tip, xPx, yPx, html) {
    tip.innerHTML = html;
    tip.classList.remove("hidden");
    const cWidth = container.clientWidth || 600;
    const left = Math.min(Math.max(8, xPx + 12), Math.max(8, cWidth - 245));
    const top = Math.max(8, yPx - 68);
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function hideTooltip(tip) {
    tip.classList.add("hidden");
  }

  function renderEmpty(container, msg) {
    container.innerHTML = `<div class="empty-state">${msg}</div>`;
  }

  function formatShortDate(d, t) {
    const parts = (d || "").split("-");
    const ddmm = parts.length === 3 ? `${parts[2]}/${parts[1]}` : d;
    return t ? `${ddmm} ${t}` : ddmm;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * 1. Blood Pressure Chart (SYS & DIA)
   */
  function renderBloodPressureChart(container, records) {
    container.innerHTML = "";
    if (!records || records.length === 0) {
      renderEmpty(container, "Chưa có dữ liệu huyết áp trong khoảng thời gian này.");
      return;
    }

    const sorted = records.slice().sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
    const width = Math.max(580, sorted.length * 64 + 100);
    const height = 230;
    const pad = { top: 18, right: 24, bottom: 38, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const allVals = sorted.flatMap((r) => [Number(r.sys), Number(r.dia)]);
    const yMin = Math.min(50, Math.floor((Math.min(...allVals) - 10) / 10) * 10);
    const yMax = Math.max(180, Math.ceil((Math.max(...allVals) + 12) / 10) * 10);

    const xPos = (i) =>
      sorted.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (sorted.length - 1)) * plotW;
    const yPos = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * plotH;

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      width: "100%",
      height: height,
      style: `min-width: ${Math.min(width, 640)}px; display: block;`,
    });

    const y140 = yPos(140);
    if (y140 > pad.top) {
      svg.appendChild(
        createSvgEl("rect", {
          x: pad.left,
          y: pad.top,
          width: plotW,
          height: Math.max(0, y140 - pad.top),
          fill: "rgba(224, 49, 49, 0.08)",
        })
      );
    }

    const y90 = yPos(90);
    const yBottom = pad.top + plotH;
    if (y90 < yBottom) {
      svg.appendChild(
        createSvgEl("rect", {
          x: pad.left,
          y: y90,
          width: plotW,
          height: Math.max(0, yBottom - y90),
          fill: "rgba(28, 126, 214, 0.05)",
        })
      );
    }

    const ticks = [60, 80, 90, 100, 120, 130, 140, 160, 180, 200].filter((v) => v >= yMin && v <= yMax);
    for (const tv of ticks) {
      const y = yPos(tv);
      const isAlertLine = tv === 140 || tv === 90;
      const isTargetLine = tv === 130 || tv === 80;
      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: isAlertLine
            ? "rgba(201, 42, 42, 0.45)"
            : isTargetLine
            ? "rgba(26, 135, 84, 0.42)"
            : "#dce6ef",
          "stroke-width": isAlertLine ? 1.2 : isTargetLine ? 1.1 : 1,
          "stroke-dasharray": isAlertLine ? "5 4" : isTargetLine ? "3 3" : "none",
        })
      );
      const lbl = createSvgEl("text", {
        x: pad.left - 8,
        y: y + 4,
        "text-anchor": "end",
        "font-size": 11,
        fill: isAlertLine ? "#c92a2a" : isTargetLine ? "#187a52" : "#566d80",
        "font-weight": isAlertLine || isTargetLine ? "700" : "400",
      });
      lbl.textContent = String(tv);
      svg.appendChild(lbl);
    }

    sorted.forEach((r, i) => {
      const x = xPos(i);
      svg.appendChild(
        createSvgEl("line", {
          x1: x,
          y1: yPos(r.sys),
          x2: x,
          y2: yPos(r.dia),
          stroke: "#b8cad8",
          "stroke-width": 2,
        })
      );
    });

    if (sorted.length > 1) {
      const sysPts = sorted.map((r, i) => `${xPos(i)},${yPos(r.sys)}`).join(" ");
      const diaPts = sorted.map((r, i) => `${xPos(i)},${yPos(r.dia)}`).join(" ");
      svg.appendChild(
        createSvgEl("polyline", {
          points: sysPts,
          fill: "none",
          stroke: "#e03131",
          "stroke-width": 2.4,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        })
      );
      svg.appendChild(
        createSvgEl("polyline", {
          points: diaPts,
          fill: "none",
          stroke: "#1c7ed6",
          "stroke-width": 2.4,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        })
      );
    }

    container.appendChild(svg);
    const tip = ensureTooltip(container);
    const labelStep = sorted.length > 10 ? Math.ceil(sorted.length / 8) : 1;

    sorted.forEach((r, i) => {
      const x = xPos(i);
      const ySys = yPos(r.sys);
      const yDia = yPos(r.dia);
      const evalRes = evaluateVitals(r.sys, r.dia, r.hr, r.rr, r.spo2, r.temp);

      svg.appendChild(
        createSvgEl("circle", {
          cx: x,
          cy: ySys,
          r: evalRes.isAbnormal ? 5.5 : 4.5,
          fill: "#e03131",
          stroke: "#ffffff",
          "stroke-width": 2,
        })
      );
      svg.appendChild(
        createSvgEl("circle", {
          cx: x,
          cy: yDia,
          r: 4.5,
          fill: "#1c7ed6",
          stroke: "#ffffff",
          "stroke-width": 2,
        })
      );

      if (sorted.length <= 12) {
        const valText = createSvgEl("text", {
          x: x,
          y: ySys - 9,
          "text-anchor": "middle",
          "font-size": 10.5,
          "font-weight": "700",
          fill: evalRes.severity === "danger" ? "#c92a2a" : "#0f2537",
        });
        valText.textContent = `${r.sys}/${r.dia}`;
        svg.appendChild(valText);
      }

      if (i % labelStep === 0 || i === sorted.length - 1) {
        const xl = createSvgEl("text", {
          x: x,
          y: height - 12,
          "text-anchor": "middle",
          "font-size": 10.5,
          fill: "#566d80",
        });
        xl.textContent = formatShortDate(r.date, r.time);
        svg.appendChild(xl);
      }

      const hitArea = createSvgEl("rect", {
        x: x - 18,
        y: pad.top,
        width: 36,
        height: plotH,
        fill: "transparent",
        style: "cursor: pointer;",
      });

      hitArea.addEventListener("mouseenter", (evt) => {
        const rect = container.getBoundingClientRect();
        const relX = evt.clientX - rect.left + container.scrollLeft;
        const relY = evt.clientY - rect.top;
        const extras = [];
        if (r.rr != null && r.rr !== "") extras.push(`NT: ${r.rr} l/p`);
        if (r.spo2 != null && r.spo2 !== "") extras.push(`SpO2: ${r.spo2}%`);
        if (r.temp != null && r.temp !== "") extras.push(`t°: ${r.temp}°C`);
        const extraLine = extras.length ? `<div>${escapeHtml(extras.join(" · "))}</div>` : "";
        const noteLine = r.note ? `<div style="margin-top:4px;opacity:.9;">Ghi chú: ${escapeHtml(r.note)}</div>` : "";
        const bpDetail = evalRes.bpClass ? `${evalRes.bpClass.label}${evalRes.bpClass.map ? ` · MAP ${evalRes.bpClass.map}` : ""}` : evalRes.label;
        showTooltip(
          container,
          tip,
          relX,
          relY,
          `<div><strong>${formatDateVN(r.date)} ${r.time || ""} (${r.session || ""})</strong></div>
           <div>Huyết áp: <strong>${r.sys}/${r.dia} mmHg</strong> (${escapeHtml(bpDetail)})</div>
           <div>Nhịp tim: <strong>${r.hr} lần/phút</strong></div>${extraLine}
           <div>Đánh giá: <strong>${escapeHtml(evalRes.label)}</strong></div>${noteLine}`
        );
      });
      hitArea.addEventListener("mouseleave", () => hideTooltip(tip));
      svg.appendChild(hitArea);
    });
  }

  /**
   * 2. Heart Rate Chart (bpm with 60-100 normal band)
   */
  function renderHeartRateChart(container, records) {
    container.innerHTML = "";
    if (!records || records.length === 0) {
      renderEmpty(container, "Chưa có dữ liệu nhịp tim trong khoảng thời gian này.");
      return;
    }

    const sorted = records.slice().sort((a, b) => `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
    const width = Math.max(580, sorted.length * 64 + 100);
    const height = 195;
    const pad = { top: 18, right: 24, bottom: 38, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const hrs = sorted.map((r) => Number(r.hr));
    const yMin = Math.min(45, Math.floor((Math.min(...hrs) - 10) / 10) * 10);
    const yMax = Math.max(120, Math.ceil((Math.max(...hrs) + 12) / 10) * 10);

    const xPos = (i) =>
      sorted.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (sorted.length - 1)) * plotW;
    const yPos = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * plotH;

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      width: "100%",
      height: height,
      style: `min-width: ${Math.min(width, 640)}px; display: block;`,
    });

    const y100 = yPos(100);
    const y60 = yPos(60);
    svg.appendChild(
      createSvgEl("rect", {
        x: pad.left,
        y: y100,
        width: plotW,
        height: Math.max(0, y60 - y100),
        fill: "rgba(22, 128, 75, 0.11)",
      })
    );

    const ticks = [40, 60, 80, 100, 120, 140, 160].filter((v) => v >= yMin && v <= yMax);
    for (const tv of ticks) {
      const y = yPos(tv);
      const isBound = tv === 60 || tv === 100;
      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: isBound ? "rgba(22, 128, 75, 0.45)" : "#dce6ef",
          "stroke-dasharray": isBound ? "5 4" : "none",
          "stroke-width": 1,
        })
      );
      const lbl = createSvgEl("text", {
        x: pad.left - 8,
        y: y + 4,
        "text-anchor": "end",
        "font-size": 11,
        fill: isBound ? "#16804b" : "#566d80",
        "font-weight": isBound ? "700" : "400",
      });
      lbl.textContent = String(tv);
      svg.appendChild(lbl);
    }

    if (sorted.length > 1) {
      const pts = sorted.map((r, i) => `${xPos(i)},${yPos(r.hr)}`).join(" ");
      svg.appendChild(
        createSvgEl("polyline", {
          points: pts,
          fill: "none",
          stroke: "#1a6fb5",
          "stroke-width": 2.4,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        })
      );
    }

    container.appendChild(svg);
    const tip = ensureTooltip(container);
    const labelStep = sorted.length > 10 ? Math.ceil(sorted.length / 8) : 1;

    sorted.forEach((r, i) => {
      const x = xPos(i);
      const y = yPos(r.hr);
      const abnormalHr = Number(r.hr) > 100 || Number(r.hr) < 60;

      svg.appendChild(
        createSvgEl("circle", {
          cx: x,
          cy: y,
          r: abnormalHr ? 5.5 : 4.5,
          fill: abnormalHr ? "#c43a3a" : "#1a6fb5",
          stroke: "#ffffff",
          "stroke-width": 2,
        })
      );

      if (sorted.length <= 12) {
        const valText = createSvgEl("text", {
          x: x,
          y: y - 9,
          "text-anchor": "middle",
          "font-size": 10.5,
          "font-weight": "700",
          fill: abnormalHr ? "#c43a3a" : "#1a6fb5",
        });
        valText.textContent = `${r.hr}`;
        svg.appendChild(valText);
      }

      if (i % labelStep === 0 || i === sorted.length - 1) {
        const xl = createSvgEl("text", {
          x: x,
          y: height - 12,
          "text-anchor": "middle",
          "font-size": 10.5,
          fill: "#566d80",
        });
        xl.textContent = formatShortDate(r.date, r.time);
        svg.appendChild(xl);
      }

      const hitArea = createSvgEl("rect", {
        x: x - 18,
        y: pad.top,
        width: 36,
        height: plotH,
        fill: "transparent",
        style: "cursor: pointer;",
      });

      hitArea.addEventListener("mouseenter", (evt) => {
        const rect = container.getBoundingClientRect();
        const relX = evt.clientX - rect.left + container.scrollLeft;
        const relY = evt.clientY - rect.top;
        const status = Number(r.hr) > 100 ? "Nhịp tim nhanh" : Number(r.hr) < 60 ? "Nhịp tim chậm" : "Bình thường";
        showTooltip(
          container,
          tip,
          relX,
          relY,
          `<div><strong>${formatDateVN(r.date)} ${r.time || ""}</strong></div>
           <div>Nhịp tim: <strong>${r.hr} lần/phút</strong> (${status})</div>
           <div>Huyết áp kèm theo: <strong>${r.sys}/${r.dia} mmHg</strong></div>`
        );
      });
      hitArea.addEventListener("mouseleave", () => hideTooltip(tip));
      svg.appendChild(hitArea);
    });
  }

  /**
   * 3. Capillary Blood Glucose Chart (normalized to mmol/L)
   * Highlights target zone 3.9–10.0 mmol/L, hypo <3.9, hyper >10.0, and marks insulin/oral doses
   */
  function renderGlucoseChart(container, records) {
    container.innerHTML = "";
    if (!records || records.length === 0) {
      renderEmpty(container, "Chưa có dữ liệu đường huyết mao mạch trong khoảng thời gian này.");
      return;
    }

    const sorted = records
      .slice()
      .sort((a, b) => `${a.date}T${a.time || "00:00"}`.localeCompare(`${b.date}T${b.time || "00:00"}`));
    const enriched = sorted.map((r) => Object.assign({}, r, { evalRes: evaluateGlucose(r.value, r.unit) }));

    const width = Math.max(600, enriched.length * 68 + 100);
    const height = 225;
    const pad = { top: 24, right: 26, bottom: 40, left: 48 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const vals = enriched.map((r) => r.evalRes.mmol);
    const yMin = Math.min(2.0, Math.floor(Math.min(...vals) - 1));
    const yMax = Math.max(16.0, Math.ceil((Math.max(...vals) + 2) / 2) * 2);

    const xPos = (i) =>
      enriched.length === 1 ? pad.left + plotW / 2 : pad.left + (i / (enriched.length - 1)) * plotW;
    const yPos = (val) => pad.top + ((yMax - val) / (yMax - yMin)) * plotH;

    const svg = createSvgEl("svg", {
      viewBox: `0 0 ${width} ${height}`,
      width: "100%",
      height: height,
      style: `min-width: ${Math.min(width, 640)}px; display: block;`,
    });

    // High zone (>= 14.0 mmol/L)
    const y14 = yPos(14.0);
    if (y14 > pad.top) {
      svg.appendChild(
        createSvgEl("rect", {
          x: pad.left,
          y: pad.top,
          width: plotW,
          height: Math.max(0, y14 - pad.top),
          fill: "rgba(224, 49, 49, 0.08)",
        })
      );
    }

    // Target zone (3.9 - 10.0 mmol/L)
    const y10 = yPos(10.0);
    const y39 = yPos(3.9);
    svg.appendChild(
      createSvgEl("rect", {
        x: pad.left,
        y: y10,
        width: plotW,
        height: Math.max(0, y39 - y10),
        fill: "rgba(22, 128, 75, 0.10)",
      })
    );

    // Hypo zone (< 3.9 mmol/L)
    const yBottom = pad.top + plotH;
    if (y39 < yBottom) {
      svg.appendChild(
        createSvgEl("rect", {
          x: pad.left,
          y: y39,
          width: plotW,
          height: Math.max(0, yBottom - y39),
          fill: "rgba(224, 49, 49, 0.10)",
        })
      );
    }

    const ticks = [2, 3.9, 6, 8, 10, 12, 14, 16, 18, 20, 24].filter((v) => v >= yMin && v <= yMax);
    for (const tv of ticks) {
      const y = yPos(tv);
      const isDangerBound = tv === 3.9 || tv === 14;
      const isWarnBound = tv === 10;
      svg.appendChild(
        createSvgEl("line", {
          x1: pad.left,
          y1: y,
          x2: pad.left + plotW,
          y2: y,
          stroke: isDangerBound ? "rgba(201, 42, 42, 0.45)" : isWarnBound ? "rgba(184, 102, 0, 0.45)" : "#dce6ef",
          "stroke-dasharray": isDangerBound || isWarnBound ? "5 4" : "none",
          "stroke-width": isDangerBound || isWarnBound ? 1.2 : 1,
        })
      );
      const lbl = createSvgEl("text", {
        x: pad.left - 8,
        y: y + 4,
        "text-anchor": "end",
        "font-size": 10.5,
        fill: isDangerBound ? "#c92a2a" : isWarnBound ? "#b86600" : "#566d80",
        "font-weight": isDangerBound || isWarnBound ? "700" : "400",
      });
      lbl.textContent = String(tv);
      svg.appendChild(lbl);
    }

    if (enriched.length > 1) {
      const pts = enriched.map((r, i) => `${xPos(i)},${yPos(r.evalRes.mmol)}`).join(" ");
      svg.appendChild(
        createSvgEl("polyline", {
          points: pts,
          fill: "none",
          stroke: "#2f5aa8",
          "stroke-width": 2.4,
          "stroke-linejoin": "round",
          "stroke-linecap": "round",
        })
      );
    }

    container.appendChild(svg);
    const tip = ensureTooltip(container);
    const labelStep = enriched.length > 12 ? Math.ceil(enriched.length / 9) : 1;

    enriched.forEach((r, i) => {
      const x = xPos(i);
      const y = yPos(r.evalRes.mmol);
      const dotColor =
        r.evalRes.severity === "danger"
          ? "#e03131"
          : r.evalRes.severity === "warning"
          ? "#e67700"
          : "#2f5aa8";

      svg.appendChild(
        createSvgEl("circle", {
          cx: x,
          cy: y,
          r: r.evalRes.isAbnormal ? 5.8 : 4.8,
          fill: dotColor,
          stroke: "#ffffff",
          "stroke-width": 2,
        })
      );

      // Value + concise clinical marker above dot when <= 14 points (T=Tiêm, V=Viên)
      if (enriched.length <= 14) {
        const marker =
          r.treatmentType === "injection"
            ? "[T]"
            : r.treatmentType === "oral"
            ? "[V]"
            : r.treatmentType === "both"
            ? "[TV]"
            : "";
        const valText = createSvgEl("text", {
          x: x,
          y: y - 9,
          "text-anchor": "middle",
          "font-size": 10.5,
          "font-weight": "700",
          fill: dotColor,
        });
        valText.textContent = `${r.evalRes.mmol}${marker ? " " + marker : ""}`;
        svg.appendChild(valText);
      }

      if (i % labelStep === 0 || i === enriched.length - 1) {
        const xl = createSvgEl("text", {
          x: x,
          y: height - 12,
          "text-anchor": "middle",
          "font-size": 10.5,
          fill: "#566d80",
        });
        xl.textContent = formatShortDate(r.date, r.time);
        svg.appendChild(xl);
      }

      const hitArea = createSvgEl("rect", {
        x: x - 18,
        y: pad.top,
        width: 36,
        height: plotH,
        fill: "transparent",
        style: "cursor: pointer;",
      });

      hitArea.addEventListener("mouseenter", (evt) => {
        const rect = container.getBoundingClientRect();
        const relX = evt.clientX - rect.left + container.scrollLeft;
        const relY = evt.clientY - rect.top;
        const unitShown = r.unit === "mg/dL" ? `${r.value} mg/dL (${r.evalRes.mmol} mmol/L)` : `${r.evalRes.mmol} mmol/L`;
        const txText = formatGlucoseTreatment(r);
        const noteLine = r.note ? `<div style="margin-top:4px;opacity:.9;">Ghi chú: ${escapeHtml(r.note)}</div>` : "";
        showTooltip(
          container,
          tip,
          relX,
          relY,
          `<div><strong>${formatDateVN(r.date)} ${r.time || ""} (${escapeHtml(r.slot || "Bất kỳ")})</strong></div>
           <div>Đường huyết: <strong>${escapeHtml(unitShown)}</strong></div>
           <div>Đánh giá: <strong>${escapeHtml(r.evalRes.label)}</strong></div>
           <div>Xử trí: <strong>${escapeHtml(txText)}</strong></div>${noteLine}`
        );
      });
      hitArea.addEventListener("mouseleave", () => hideTooltip(tip));
      svg.appendChild(hitArea);
    });
  }

  global.MedTrackCharts = {
    renderBloodPressureChart,
    renderHeartRateChart,
    renderGlucoseChart,
  };
})(window);
