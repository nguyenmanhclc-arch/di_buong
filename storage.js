/**
 * MedTrack Storage & Clinical Domain Layer
 * - Default: LocalStorageAdapter (runs offline immediately in any browser)
 * - Cloud-ready: SupabaseRestAdapter (connects via Supabase REST API when configured)
 * - Includes clinical threshold evaluators (BP, HR, Capillary Glucose, Nutrition),
 *   active-medication synthesizer, CSV (UTF-8 BOM) & JSON helpers
 */

(function (global) {
  "use strict";

  const STORAGE_KEY = "medtrack_db_v1";
  const CLOUD_CONFIG_KEY = "medtrack_cloud_config_v1";
  const AUTH_SESSION_KEY = "medtrack_auth_session_v1";

  function generateId(prefix) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `${prefix}_${Date.now().toString(36)}_${rand}`;
  }

  function formatDateISO(dateObj) {
    const d = dateObj || new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function formatTimeHM(dateObj) {
    const d = dateObj || new Date();
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mm}`;
  }

  function formatDateVN(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function daysAgoISO(days) {
    const d = new Date();
    d.setDate(d.getDate() - days);
    return formatDateISO(d);
  }

  function addDaysISO(isoDate, days) {
    if (!isoDate) return "";
    const [y, m, d] = isoDate.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + Number(days));
    return formatDateISO(dt);
  }

  function diffDaysISO(fromIso, toIso) {
    if (!fromIso || !toIso) return 0;
    const [y1, m1, d1] = fromIso.split("-").map(Number);
    const [y2, m2, d2] = toIso.split("-").map(Number);
    const dt1 = new Date(y1, m1 - 1, d1);
    const dt2 = new Date(y2, m2 - 1, d2);
    return Math.round((dt2 - dt1) / 86400000);
  }

  function normalizeTimeHM(t) {
    const raw = String(t || "").trim();
    const m = raw.match(/^(\d{1,2}):(\d{1,2})/);
    if (!m) return "00:00";
    return `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}`;
  }

  function timeToMinutesHM(t) {
    const raw = String(t || "").trim();
    const m = raw.match(/^(\d{1,2}):(\d{1,2})/);
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h < 0 || h > 23 || min < 0 || min > 59) return null;
    return h * 60 + min;
  }

  function hasNewVitalExtras(existing, cand) {
    const checkNum = (oldVal, newVal) => {
      if (newVal == null || newVal === "") return false;
      if (oldVal == null || oldVal === "") return true;
      return Number(oldVal) !== Number(newVal);
    };
    if (checkNum(existing.rr, cand.rr)) return true;
    if (checkNum(existing.spo2, cand.spo2)) return true;
    if (checkNum(existing.temp, cand.temp)) return true;
    const newNote = String(cand.note || "").trim();
    const oldNote = String(existing.note || "").trim();
    if (newNote && newNote !== oldNote) return true;
    return false;
  }

  /**
   * Detect duplicate or same-timestamp overwrite/merge for Vitals (DHST)
   * Returns { status: "new" | "update" | "duplicate", reason, existing }
   */
  function inspectVitalConflict(existingVitals, cand, excludeId) {
    if (!cand || !cand.patientId || !cand.date) {
      return { status: "new", reason: "", existing: null };
    }
    const candTime = normalizeTimeHM(cand.time);
    const candMin = timeToMinutesHM(candTime);
    const cSys = Number(cand.sys);
    const cDia = Number(cand.dia);
    const cHr = Number(cand.hr);

    const sameDay = (existingVitals || []).filter(
      (v) => v.patientId === cand.patientId && v.date === cand.date && (!excludeId || v.id !== excludeId)
    );

    // 1. Exact same HH:MM timestamp
    const sameTime = sameDay.find((v) => normalizeTimeHM(v.time) === candTime);
    if (sameTime) {
      const sameCore = Number(sameTime.sys) === cSys && Number(sameTime.dia) === cDia && Number(sameTime.hr) === cHr;
      if (sameCore) {
        if (hasNewVitalExtras(sameTime, cand)) {
          return { status: "update", reason: "merge_extra", existing: sameTime };
        }
        return { status: "duplicate", reason: "exact_same_time", existing: sameTime };
      }
      return { status: "update", reason: "same_time_overwrite", existing: sameTime };
    }

    // 2. Within ±15 minutes with identical BP & HR
    if (candMin != null) {
      let bestNear = null;
      let bestDiff = 999;
      for (const v of sameDay) {
        const vm = timeToMinutesHM(v.time);
        if (vm == null) continue;
        const diff = Math.abs(vm - candMin);
        if (diff <= 15 && Number(v.sys) === cSys && Number(v.dia) === cDia && Number(v.hr) === cHr) {
          if (diff < bestDiff) {
            bestDiff = diff;
            bestNear = v;
          }
        }
      }
      if (bestNear) {
        if (hasNewVitalExtras(bestNear, cand)) {
          return { status: "update", reason: "near_merge", existing: bestNear };
        }
        return { status: "duplicate", reason: "near_duplicate", existing: bestNear };
      }
    }

    return { status: "new", reason: "", existing: null };
  }

  /**
   * Smart Upsert (Cách A):
   * - Exact/near identical duplicate -> skip (no duplicate entry)
   * - Same timestamp with updated/extra values -> smart overwrite/merge in place (preserving non-empty old optional fields)
   * - Truly new reading -> insert
   */
  function upsertVitalInDb(db, fields) {
    db.vitals = db.vitals || [];
    const normTime = normalizeTimeHM(fields.time);
    const normalized = Object.assign({}, fields, {
      time: normTime,
      session: fields.session || guessSession(normTime),
    });
    const conflict = inspectVitalConflict(db.vitals, normalized);
    const nowIso = new Date().toISOString();

    if (conflict.status === "duplicate") {
      return { action: "skipped", record: conflict.existing, conflict };
    }

    if (conflict.status === "update" && conflict.existing) {
      const ex = conflict.existing;
      const prevSummary = `${ex.sys}/${ex.dia} · M ${ex.hr}`;
      ex.sys = normalized.sys;
      ex.dia = normalized.dia;
      ex.hr = normalized.hr;
      ex.session = normalized.session || ex.session;
      if (normalized.rr != null && normalized.rr !== "") ex.rr = normalized.rr;
      if (normalized.spo2 != null && normalized.spo2 !== "") ex.spo2 = normalized.spo2;
      if (normalized.temp != null && normalized.temp !== "") ex.temp = normalized.temp;
      if (normalized.note && String(normalized.note).trim()) ex.note = String(normalized.note).trim();
      if (normalized.roundId && !ex.roundId) ex.roundId = normalized.roundId;
      ex.updatedAt = nowIso;

      // Keep linked roundLog vitals in sync if present
      if (ex.roundId && Array.isArray(db.roundLogs)) {
        const linkedRd = db.roundLogs.find((r) => r.id === ex.roundId);
        if (linkedRd) {
          linkedRd.vitals = {
            sys: ex.sys,
            dia: ex.dia,
            hr: ex.hr,
            rr: ex.rr != null ? ex.rr : null,
            spo2: ex.spo2 != null ? ex.spo2 : null,
            temp: ex.temp != null ? ex.temp : null,
            note: ex.note || "",
          };
        }
      }

      const action = conflict.reason === "merge_extra" || conflict.reason === "near_merge" ? "merged" : "updated";
      return { action, record: ex, prevSummary, conflict };
    }

    const created = Object.assign({ id: generateId("vt"), createdAt: nowIso, updatedAt: nowIso }, normalized);
    db.vitals.push(created);
    return { action: "inserted", record: created, conflict };
  }

  function hasNewGlucoseExtras(existing, cand) {
    const cTx = cand.treatmentType || "none";
    const eTx = existing.treatmentType || "none";
    const cDet = String(cand.treatmentDetail || "").trim();
    const eDet = String(existing.treatmentDetail || "").trim();
    const cNote = String(cand.note || "").trim();
    const eNote = String(existing.note || "").trim();
    if (cTx !== "none" && (cTx !== eTx || (cDet && cDet !== eDet))) return true;
    if (cNote && cNote !== eNote) return true;
    return false;
  }

  /**
   * Detect duplicate or same-timestamp overwrite/merge for Capillary Blood Glucose
   */
  function inspectGlucoseConflict(existingLogs, cand, excludeId) {
    if (!cand || !cand.patientId || !cand.date) {
      return { status: "new", reason: "", existing: null };
    }
    const candTime = normalizeTimeHM(cand.time);
    const candMin = timeToMinutesHM(candTime);
    const candMmol = toMmolL(cand.value, cand.unit || "mmol/L");

    const sameDay = (existingLogs || []).filter(
      (g) => g.patientId === cand.patientId && g.date === cand.date && (!excludeId || g.id !== excludeId)
    );

    const sameTime = sameDay.find((g) => normalizeTimeHM(g.time) === candTime);
    if (sameTime) {
      const oldMmol = toMmolL(sameTime.value, sameTime.unit || "mmol/L");
      if (Math.abs(oldMmol - candMmol) < 0.05) {
        if (hasNewGlucoseExtras(sameTime, cand)) {
          return { status: "update", reason: "merge_extra", existing: sameTime };
        }
        return { status: "duplicate", reason: "exact_same_time", existing: sameTime };
      }
      return { status: "update", reason: "same_time_overwrite", existing: sameTime };
    }

    if (candMin != null) {
      let bestNear = null;
      let bestDiff = 999;
      for (const g of sameDay) {
        const gm = timeToMinutesHM(g.time);
        if (gm == null) continue;
        const diff = Math.abs(gm - candMin);
        const oldMmol = toMmolL(g.value, g.unit || "mmol/L");
        if (diff <= 15 && Math.abs(oldMmol - candMmol) < 0.05) {
          if (diff < bestDiff) {
            bestDiff = diff;
            bestNear = g;
          }
        }
      }
      if (bestNear) {
        if (hasNewGlucoseExtras(bestNear, cand)) {
          return { status: "update", reason: "near_merge", existing: bestNear };
        }
        return { status: "duplicate", reason: "near_duplicate", existing: bestNear };
      }
    }

    return { status: "new", reason: "", existing: null };
  }

  function upsertGlucoseInDb(db, fields) {
    db.glucoseLogs = db.glucoseLogs || [];
    const normTime = normalizeTimeHM(fields.time);
    const normalized = Object.assign({}, fields, { time: normTime });
    const conflict = inspectGlucoseConflict(db.glucoseLogs, normalized);
    const nowIso = new Date().toISOString();

    if (conflict.status === "duplicate") {
      return { action: "skipped", record: conflict.existing, conflict };
    }

    if (conflict.status === "update" && conflict.existing) {
      const ex = conflict.existing;
      const prevMmol = toMmolL(ex.value, ex.unit || "mmol/L");
      ex.value = normalized.value;
      ex.unit = normalized.unit || ex.unit || "mmol/L";
      ex.slot = normalized.slot || ex.slot || "Bất kỳ";
      if (normalized.treatmentType && normalized.treatmentType !== "none") {
        ex.treatmentType = normalized.treatmentType;
        if (normalized.treatmentDetail && String(normalized.treatmentDetail).trim()) {
          ex.treatmentDetail = String(normalized.treatmentDetail).trim();
        }
      } else if (conflict.reason === "same_time_overwrite" && normalized.treatmentType === "none" && normalized.explicitTx) {
        ex.treatmentType = "none";
        ex.treatmentDetail = "";
      }
      if (normalized.note && String(normalized.note).trim()) ex.note = String(normalized.note).trim();
      ex.updatedAt = nowIso;
      const action = conflict.reason === "merge_extra" || conflict.reason === "near_merge" ? "merged" : "updated";
      return { action, record: ex, prevSummary: `${prevMmol} mmol/L`, conflict };
    }

    const created = Object.assign({ id: generateId("gl"), createdAt: nowIso, updatedAt: nowIso }, normalized);
    db.glucoseLogs.push(created);
    return { action: "inserted", record: created, conflict };
  }

  function guessSession(timeStr) {
    if (!timeStr) return "Sáng";
    const h = parseInt(String(timeStr).split(":")[0], 10);
    if (isNaN(h)) return "Sáng";
    if (h < 11) return "Sáng";
    if (h < 14) return "Trưa";
    if (h < 18) return "Chiều";
    return "Tối";
  }

  /**
   * Blood Pressure Classification per VSH/VNHA 2026 (Bảng 3.2 & Phần XVI)
   */
  function classifyBpVnha2026(sys, dia) {
    const s = Number(sys);
    const d = Number(dia);
    const map = s > 0 && d > 0 ? Math.round((s + 2 * d) / 3) : null;
    const isIsolatedSystolic = s >= 140 && d < 90;

    if (s < 90 || d < 60) {
      return {
        code: "low",
        label: "Hạ huyết áp",
        shortLabel: "Hạ HA",
        severity: "danger",
        isIsolatedSystolic: false,
        map,
      };
    }
    if (s > 180 || d > 120) {
      return {
        code: "severe",
        label: "THA nặng (>180/120)",
        shortLabel: "THA nặng",
        severity: "danger",
        isIsolatedSystolic,
        map,
      };
    }
    if (s >= 160 || d >= 100) {
      return {
        code: "grade2",
        label: isIsolatedSystolic ? "THA độ 2 (tâm thu đơn độc)" : "THA độ 2",
        shortLabel: "THA độ 2",
        severity: "danger",
        isIsolatedSystolic,
        map,
      };
    }
    if (s >= 140 || d >= 90) {
      return {
        code: "grade1",
        label: isIsolatedSystolic ? "THA độ 1 (tâm thu đơn độc)" : "THA độ 1",
        shortLabel: "THA độ 1",
        severity: "warning",
        isIsolatedSystolic,
        map,
      };
    }
    if (s >= 130 || d >= 80) {
      return {
        code: "prehtn",
        label: "Tiền THA",
        shortLabel: "Tiền THA",
        severity: "normal",
        isIsolatedSystolic: false,
        map,
      };
    }
    if (s >= 120 && d < 80) {
      return {
        code: "high_normal",
        label: "HA bình thường cao",
        shortLabel: "HA BT cao",
        severity: "normal",
        isIsolatedSystolic: false,
        map,
      };
    }
    return {
      code: "normal",
      label: "HA bình thường",
      shortLabel: "Bình thường",
      severity: "normal",
      isIsolatedSystolic: false,
      map,
    };
  }

  /**
   * Individualized BP Target per VSH/VNHA 2026 (Bảng 10.2, 12.2, 12.13, Hình 15.1)
   */
  function getPatientBpTargetVnha2026(patient, scoreLogs) {
    if (!patient) {
      return {
        contextKey: "general",
        contextTag: "Dân số chung",
        targetShort: "<130/80 mmHg",
        targetDetail: "Mục tiêu chung VSH/VNHA 2026: <130/80 mmHg (có thể <120/80 nếu dung nạp tốt).",
      };
    }
    const diagText = `${patient.diagnosis || ""} ${patient.secondaryDiagnosis || ""} ${patient.notes || ""}`.toLowerCase();
    const age = patient.birthYear ? new Date().getFullYear() - Number(patient.birthYear) : null;

    // Check latest saved CFS score (Hình 15.1)
    let latestCfs = null;
    if (Array.isArray(scoreLogs) && patient.id) {
      const cfsLogs = scoreLogs
        .filter((x) => x.patientId === patient.id && x.scoreId === "cfs_2026")
        .slice()
        .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`));
      if (cfsLogs.length > 0) {
        const m = String(cfsLogs[0].scoreDisplay || "").match(/(\d+)/);
        if (m) latestCfs = Number(m[1]);
      }
    }

    if (/(xuất huyết não|chảy máu não|\bxhn\b|xuất huyết dưới nhện|chảy máu dưới nhện)/i.test(diagText)) {
      return {
        contextKey: "ich",
        contextTag: "XHN cấp",
        targetShort: "130 – <140 mmHg",
        targetDetail: "XHN cấp (VSH/VNHA 2026): HATT 150–220 hạ sớm & êm dịu về 130–<140 mmHg ≥7 ngày; nếu >220 hạ thận trọng 160–180, tránh <130.",
      };
    }
    if (/(nhồi máu não|\bnmn\b|đột quỵ thiếu máu|thiếu máu não cấp|nhồi máu ổ khuyết)/i.test(diagText)) {
      return {
        contextKey: "ais",
        contextTag: "NMN cấp / Đột quỵ",
        targetShort: "<185/110 (rTPA) · <220/120 (KTT)",
        targetDetail: "NMN cấp (VSH/VNHA 2026): trước rTPA <185/110 (24h sau <180/105); không tái thông chỉ hạ khi ≥220/120 (giảm ~15%/24h); sau lấy huyết khối tránh <140; ổn định/dự phòng <130/80.",
      };
    }
    if (latestCfs != null && latestCfs >= 7) {
      return {
        contextKey: "frail_severe",
        contextTag: `CFS ${latestCfs}`,
        targetShort: "Cá thể hóa (<150/90)",
        targetDetail: `Suy yếu nghiêm trọng (CFS ${latestCfs} — Hình 15.1 VNHA 2026): cá thể hóa mục tiêu HA, tránh hạ áp quá mức & hạ HA tư thế.`,
      };
    }
    if (latestCfs != null && latestCfs >= 5) {
      return {
        contextKey: "frail_mod",
        contextTag: `CFS ${latestCfs}`,
        targetShort: "<140/90 mmHg",
        targetDetail: `Suy yếu nhẹ–trung bình (CFS ${latestCfs} — Hình 15.1 VNHA 2026): mục tiêu <140/90 mmHg tùy dung nạp, theo dõi hạ HA tư thế.`,
      };
    }
    if (age != null && age >= 80) {
      return {
        contextKey: "elderly80",
        contextTag: `${age}t`,
        targetShort: "<140/90 (<130/80 nếu dung nạp)",
        targetDetail: "Người ≥80 tuổi không suy yếu (Bảng 10.2 VNHA 2026): mục tiêu <140/90 mmHg, có thể <130/80 nếu dung nạp; nên đánh giá thêm CFS.",
      };
    }
    if (/(đái tháo đường|tiểu đường|\bđtđ\b|bệnh thận mạn|suy thận|\bbtm\b|\bckd\b|mạch vành|nhồi máu cơ tim|suy tim|đột quỵ|\btia\b)/i.test(diagText)) {
      return {
        contextKey: "high_risk_comorbid",
        contextTag: "Nguy cơ cao",
        targetShort: "<130/80 mmHg",
        targetDetail: "Bệnh đồng mắc nguy cơ cao (ĐTĐ/BTM/BMV/Suy tim/Đột quỵ — VNHA 2026): khởi trị từ ≥130/80, mục tiêu <130/80 mmHg (tránh HATTr <60 nếu BMV chưa tái thông).",
      };
    }
    return {
      contextKey: "general",
      contextTag: "Chuẩn VNHA 2026",
      targetShort: "<130/80 mmHg",
      targetDetail: "Dân số chung <80 tuổi (Bảng 10.2 VNHA 2026): mục tiêu <130/80 mmHg (có thể <120/80 nếu dung nạp tốt).",
    };
  }

  /**
   * Evaluate Blood Pressure, Heart Rate, Respiratory Rate, SpO2 & Temperature
   */
  function evaluateVitals(sys, dia, hr, rr, spo2, temp) {
    const s = Number(sys);
    const d = Number(dia);
    const h = Number(hr);
    const r = rr !== "" && rr != null ? Number(rr) : null;
    const sp = spo2 !== "" && spo2 != null ? Number(spo2) : null;
    const t = temp !== "" && temp != null ? Number(temp) : null;
    const alerts = [];
    let severity = "normal"; // normal | warning | danger

    const upgrade = (level) => {
      if (level === "danger") severity = "danger";
      else if (level === "warning" && severity === "normal") severity = "warning";
    };

    const bpClass = classifyBpVnha2026(s, d);
    if (bpClass.severity === "danger" || bpClass.severity === "warning") {
      alerts.push(bpClass.label);
      upgrade(bpClass.severity);
    } else if (bpClass.code === "prehtn") {
      // Tiền THA (130-139 / 80-89 theo Bảng 3.2 VNHA 2026): giữ severity="normal" để không gây nhiễu danh sách Chỉ số bất thường
      alerts.push("Tiền THA");
    }

    if (h > 120) {
      alerts.push("Nhịp tim rất nhanh");
      upgrade("danger");
    } else if (h > 100) {
      alerts.push("Nhịp tim nhanh");
      upgrade("warning");
    } else if (h < 50) {
      alerts.push("Nhịp tim rất chậm");
      upgrade("danger");
    } else if (h < 60) {
      alerts.push("Nhịp tim chậm");
      upgrade("warning");
    }

    if (r != null && !isNaN(r) && r > 0) {
      if (r < 12) {
        alerts.push("Nhịp thở chậm (<12)");
        upgrade("danger");
      } else if (r >= 25) {
        alerts.push("Thở nhanh nhiều (≥25)");
        upgrade("danger");
      } else if (r > 20) {
        alerts.push("Thở nhanh (>20)");
        upgrade("warning");
      }
    }

    if (sp != null && !isNaN(sp) && sp > 0) {
      if (sp < 90) {
        alerts.push("SpO2 rất thấp (<90%)");
        upgrade("danger");
      } else if (sp < 95) {
        alerts.push("SpO2 thấp (<95%)");
        upgrade("warning");
      }
    }

    if (t != null && !isNaN(t) && t > 0) {
      if (t >= 38.5) {
        alerts.push("Sốt cao (≥38.5°C)");
        upgrade("danger");
      } else if (t >= 37.5) {
        alerts.push("Sốt nhẹ (≥37.5°C)");
        upgrade("warning");
      } else if (t < 35.5) {
        alerts.push("Hạ thân nhiệt (<35.5°C)");
        upgrade("danger");
      }
    }

    const label = alerts.length > 0 ? alerts.join(" · ") : "Ổn định";
    return {
      severity,
      label,
      alerts,
      bpClass,
      isAbnormal: severity !== "normal",
    };
  }

  /**
   * Evaluate Capillary Blood Glucose (supports mmol/L and mg/dL)
   * Always returns normalized mmol/L value for consistent charting
   */
  function toMmolL(value, unit) {
    const num = Number(value);
    if (isNaN(num)) return 0;
    if (unit === "mg/dL") return Math.round((num / 18) * 10) / 10;
    return Math.round(num * 10) / 10;
  }

  function evaluateGlucose(value, unit) {
    const mmol = toMmolL(value, unit || "mmol/L");
    let severity = "normal";
    let label = "Đạt mục tiêu";

    if (mmol < 3.0) {
      severity = "danger";
      label = "Hạ ĐH nặng (<3.0)";
    } else if (mmol < 3.9) {
      severity = "danger";
      label = "Hạ đường huyết (<3.9)";
    } else if (mmol >= 16.7) {
      severity = "danger";
      label = "Tăng ĐH rất cao (≥16.7)";
    } else if (mmol >= 14.0) {
      severity = "danger";
      label = "Tăng đường huyết cao (≥14.0)";
    } else if (mmol > 10.0) {
      severity = "warning";
      label = "Đường huyết tăng (>10.0)";
    } else if (mmol <= 7.8) {
      severity = "normal";
      label = "Bình thường / Mục tiêu tốt";
    } else {
      severity = "normal";
      label = "Trong ngưỡng chấp nhận";
    }

    return {
      mmol,
      severity,
      label,
      isAbnormal: severity !== "normal",
    };
  }

  function formatGlucoseTreatment(log) {
    const type = log.treatmentType || "none";
    const labels = {
      none: "Không xử trí",
      injection: "Tiêm",
      oral: "Thuốc viên",
      both: "Thuốc viên + Tiêm",
    };
    const base = labels[type] || "Không xử trí";
    const detail = (log.treatmentDetail || "").trim();
    return detail ? `${base}: ${detail}` : base;
  }

  /**
   * Evaluate Nutrition Score (0-6) and re-assessment interval:
   * - 0-2 điểm: Bình thường -> đánh giá lại sau 7 ngày
   * - 3-4 điểm: Nguy cơ vừa -> đánh giá lại sau 5 ngày
   * - 5-6 điểm: Nguy cơ cao -> đánh giá lại sau 3 ngày
   */
  function evaluateNutritionScore(score) {
    const s = Number(score);
    if (s <= 2) {
      return {
        score: s,
        intervalDays: 7,
        level: "Bình thường (0–2 điểm)",
        shortLevel: "Bình thường",
        severity: "normal",
        ruleText: "Đánh giá lại sau 7 ngày",
      };
    }
    if (s <= 4) {
      return {
        score: s,
        intervalDays: 5,
        level: "Nguy cơ suy dinh dưỡng vừa (3–4 điểm)",
        shortLevel: "Nguy cơ vừa",
        severity: "warning",
        ruleText: "Đánh giá lại sau 5 ngày",
      };
    }
    return {
      score: s,
      intervalDays: 3,
      level: "Nguy cơ suy dinh dưỡng cao (5–6 điểm)",
      shortLevel: "Nguy cơ cao",
      severity: "danger",
      ruleText: "Đánh giá lại sau 3 ngày",
    };
  }

  /**
   * Compute latest nutrition status & reminder relative to `referenceDate` (defaults to today)
   */
  function getPatientNutritionStatus(nutritionLogs, patientId, referenceDate) {
    const refDate = referenceDate || formatDateISO(new Date());
    const logs = (nutritionLogs || [])
      .filter((n) => n.patientId === patientId)
      .slice()
      .sort((a, b) => `${b.date}T${b.createdAt || ""}`.localeCompare(`${a.date}T${a.createdAt || ""}`));

    if (logs.length === 0) {
      return {
        hasAssessment: false,
        latest: null,
        evalInfo: null,
        nextDueDate: refDate,
        daysUntilDue: 0,
        reminderState: "missing", // missing | overdue | due_today | due_soon | ok
        reminderLabel: "Chưa đánh giá dinh dưỡng",
        needsAction: true,
        history: [],
      };
    }

    const latest = logs[0];
    const evalInfo = evaluateNutritionScore(latest.score);
    const nextDueDate = latest.nextDueDate || addDaysISO(latest.date, evalInfo.intervalDays);
    const daysUntilDue = diffDaysISO(refDate, nextDueDate);

    let reminderState = "ok";
    let reminderLabel = `Còn ${daysUntilDue} ngày (${formatDateVN(nextDueDate)})`;
    let needsAction = false;

    if (daysUntilDue < 0) {
      reminderState = "overdue";
      reminderLabel = `Quá hạn ${Math.abs(daysUntilDue)} ngày (hẹn ${formatDateVN(nextDueDate)})`;
      needsAction = true;
    } else if (daysUntilDue === 0) {
      reminderState = "due_today";
      reminderLabel = `Đến hạn đánh giá lại hôm nay (${formatDateVN(nextDueDate)})`;
      needsAction = true;
    } else if (daysUntilDue === 1) {
      reminderState = "due_soon";
      reminderLabel = `Sắp đến hạn: ngày mai (${formatDateVN(nextDueDate)})`;
      needsAction = false;
    }

    return {
      hasAssessment: true,
      latest,
      evalInfo,
      nextDueDate,
      daysUntilDue,
      reminderState,
      reminderLabel,
      needsAction,
      history: logs,
    };
  }

  /**
   * Automatically synthesize current active medications & discontinued medications
   * from chronological ADD and WITHDRAW events for a given patient.
   */
  function computePatientMedications(medEvents, patientId) {
    const events = (medEvents || [])
      .filter((e) => e.patientId === patientId)
      .slice()
      .sort((a, b) => {
        const ka = `${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`;
        const kb = `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`;
        return ka.localeCompare(kb);
      });

    const map = new Map();
    for (const ev of events) {
      const key = (ev.medName || "").trim().toLowerCase();
      if (!key) continue;

      if (ev.action === "ADD") {
        map.set(key, {
          medName: ev.medName.trim(),
          dosage: ev.dosage || "",
          source: ev.source || "",
          addedDate: ev.date,
          addedTime: ev.time || "",
          reason: ev.reason || "",
          note: ev.note || "",
          status: "ACTIVE",
          lastEventId: ev.id,
        });
      } else if (ev.action === "WITHDRAW") {
        const existing = map.get(key);
        map.set(key, {
          medName: existing ? existing.medName : ev.medName.trim(),
          dosage: existing ? existing.dosage : ev.dosage || "",
          addedDate: existing ? existing.addedDate : "",
          withdrawnDate: ev.date,
          withdrawnTime: ev.time || "",
          withdrawReason: ev.reason || "",
          note: ev.note || "",
          status: "WITHDRAWN",
          lastEventId: ev.id,
        });
      }
    }

    const active = [];
    const withdrawn = [];
    for (const item of map.values()) {
      if (item.status === "ACTIVE") active.push(item);
      else withdrawn.push(item);
    }

    active.sort((a, b) => a.medName.localeCompare(b.medName, "vi"));
    withdrawn.sort((a, b) => (b.withdrawnDate || "").localeCompare(a.withdrawnDate || ""));

    return {
      active,
      withdrawn,
      history: events.slice().reverse(),
    };
  }

  /**
   * Realistic sample data relative to today
   */
  function createSampleDatabase() {
    const today = formatDateISO(new Date());
    const p1 = "pt_sample_1";
    const p2 = "pt_sample_2";
    const p3 = "pt_sample_3";

    return {
      meta: {
        version: 2,
        isSampleData: true,
        updatedAt: new Date().toISOString(),
      },
      patients: [
        {
          id: p1,
          name: "Nguyễn Văn An",
          bed: "G1",
          room: "P.201",
          birthYear: 1958,
          gender: "Nam",
          admissionDate: daysAgoISO(10),
          deptAdmissionDate: daysAgoISO(10),
          diagnosis: "Tăng huyết áp độ 2",
          secondaryDiagnosis: "Rối loạn lipid máu",
          allergy: "Không ghi nhận",
          notes: "Theo dõi sát HA buổi sáng, thường tăng nhẹ khi thức dậy.",
          createdAt: daysAgoISO(10) + "T08:00:00.000Z",
        },
        {
          id: p2,
          name: "Trần Thị Bích",
          bed: "G2",
          room: "P.201",
          birthYear: 1965,
          gender: "Nữ",
          admissionDate: daysAgoISO(12),
          deptAdmissionDate: daysAgoISO(6),
          diagnosis: "Suy tim độ II, Tăng huyết áp",
          secondaryDiagnosis: "Nhịp nhanh xoang, Suy dinh dưỡng nhẹ",
          allergy: "Sulfonamide",
          notes: "Hạn chế muối, ăn kém 3 ngày nay cần đánh giá lại dinh dưỡng.",
          plannedDischargeDate: addDaysISO(today, 3),
          dischargeNote: "Nếu ổn định nhịp tim và hết ho khan dự kiến ra viện",
          createdAt: daysAgoISO(9) + "T08:30:00.000Z",
        },
        {
          id: p3,
          name: "Lê Minh Châu",
          bed: "G1",
          room: "P.204",
          birthYear: 1971,
          gender: "Nam",
          admissionDate: daysAgoISO(8),
          deptAdmissionDate: daysAgoISO(5),
          diagnosis: "Đái tháo đường type 2",
          secondaryDiagnosis: "Tăng huyết áp kiểm soát tốt",
          allergy: "Không ghi nhận",
          notes: "Theo dõi đường huyết mao mạch 4 lần/ngày (6h, 11h, 17h, 21h).",
          createdAt: daysAgoISO(8) + "T09:00:00.000Z",
        },
      ],
      vitals: [
        { id: "vt_101", patientId: p1, date: daysAgoISO(5), time: "07:30", session: "Sáng", sys: 158, dia: 96, hr: 82, rr: 18, spo2: 98, temp: 36.7, note: "Đau đầu nhẹ vùng chẩm" },
        { id: "vt_102", patientId: p1, date: daysAgoISO(4), time: "07:45", session: "Sáng", sys: 152, dia: 92, hr: 78, rr: 18, spo2: 98, temp: 36.6, note: "Ngủ ít" },
        { id: "vt_103", patientId: p1, date: daysAgoISO(3), time: "08:00", session: "Sáng", sys: 162, dia: 98, hr: 84, rr: 19, spo2: 97, temp: 36.8, note: "HA còn cao trước uống thuốc" },
        { id: "vt_104", patientId: p1, date: daysAgoISO(2), time: "16:30", session: "Chiều", sys: 146, dia: 90, hr: 76, rr: 18, spo2: 98, temp: 36.7, note: "Đỡ đau đầu" },
        { id: "vt_105", patientId: p1, date: daysAgoISO(1), time: "07:40", session: "Sáng", sys: 154, dia: 94, hr: 80, rr: 18, spo2: 98, temp: 36.6, note: "Cân nhắc phối hợp thêm thuốc HA" },
        { id: "vt_106", patientId: p1, date: today, time: "07:35", session: "Sáng", sys: 164, dia: 102, hr: 86, rr: 19, spo2: 98, temp: 36.8, note: "HA tăng độ 2 buổi sáng -> đã bổ sung Amlodipin 5mg" },
        { id: "vt_107", patientId: p1, date: today, time: "14:00", session: "Chiều", sys: 142, dia: 88, hr: 78, rr: 18, spo2: 98, temp: 36.7, note: "HA bắt đầu hạ, bệnh nhân tỉnh táo" },

        { id: "vt_201", patientId: p2, date: daysAgoISO(4), time: "08:00", session: "Sáng", sys: 132, dia: 82, hr: 108, rr: 22, spo2: 95, temp: 36.9, note: "Hồi hộp nhẹ khi đi lại" },
        { id: "vt_202", patientId: p2, date: daysAgoISO(3), time: "08:15", session: "Sáng", sys: 128, dia: 80, hr: 104, rr: 21, spo2: 96, temp: 36.8, note: "Đã uống Bisoprolol" },
        { id: "vt_203", patientId: p2, date: daysAgoISO(2), time: "08:00", session: "Sáng", sys: 124, dia: 78, hr: 94, rr: 19, spo2: 97, temp: 36.7, note: "Đỡ mệt, không khó thở" },
        { id: "vt_204", patientId: p2, date: daysAgoISO(1), time: "08:10", session: "Sáng", sys: 122, dia: 76, hr: 88, rr: 18, spo2: 97, temp: 36.6, note: "Ổn định, ho khan nhẹ" },
        { id: "vt_205", patientId: p2, date: today, time: "08:05", session: "Sáng", sys: 126, dia: 78, hr: 104, rr: 20, spo2: 96, temp: 36.9, note: "Nhịp hơi nhanh, ho khan -> thu hồi Enalapril đổi sang Losartan" },

        { id: "vt_301", patientId: p3, date: daysAgoISO(4), time: "07:50", session: "Sáng", sys: 122, dia: 78, hr: 74, rr: 18, spo2: 99, temp: 36.6, note: "Ổn định" },
        { id: "vt_302", patientId: p3, date: daysAgoISO(2), time: "08:00", session: "Sáng", sys: 118, dia: 76, hr: 72, rr: 17, spo2: 99, temp: 36.5, note: "Ăn ngủ tốt" },
        { id: "vt_303", patientId: p3, date: daysAgoISO(1), time: "08:05", session: "Sáng", sys: 124, dia: 78, hr: 75, rr: 18, spo2: 98, temp: 36.7, note: "Ổn định" },
      ],
      glucoseLogs: [
        // Patient 3 (ĐTĐ type 2 — thử 4 lần/ngày 6h, 11h, 17h, 21h)
        { id: "gl_301", patientId: p3, date: daysAgoISO(2), time: "06:00", slot: "06:00", value: 8.6, unit: "mmol/L", treatmentType: "oral", treatmentDetail: "Metformin 850mg x 1 viên", note: "Đường huyết đói sáng" },
        { id: "gl_302", patientId: p3, date: daysAgoISO(2), time: "11:00", slot: "11:00", value: 12.4, unit: "mmol/L", treatmentType: "injection", treatmentDetail: "Actrapid 4 UI (tiêm dưới da)", note: "Trước ăn trưa tăng nhẹ" },
        { id: "gl_303", patientId: p3, date: daysAgoISO(2), time: "17:00", slot: "17:00", value: 10.8, unit: "mmol/L", treatmentType: "oral", treatmentDetail: "Metformin 850mg x 1 viên", note: "Trước ăn chiều" },
        { id: "gl_304", patientId: p3, date: daysAgoISO(2), time: "21:00", slot: "21:00", value: 9.2, unit: "mmol/L", treatmentType: "injection", treatmentDetail: "Lantus 12 UI (tiêm tối)", note: "Ổn định trước ngủ" },

        { id: "gl_305", patientId: p3, date: daysAgoISO(1), time: "06:00", slot: "06:00", value: 7.4, unit: "mmol/L", treatmentType: "oral", treatmentDetail: "Metformin 850mg x 1 viên", note: "Đạt mục tiêu" },
        { id: "gl_306", patientId: p3, date: daysAgoISO(1), time: "11:00", slot: "11:00", value: 14.6, unit: "mmol/L", treatmentType: "injection", treatmentDetail: "Actrapid 6 UI (tiêm dưới da)", note: "Ăn sáng nhiều tinh bột -> tăng liều tiêm" },
        { id: "gl_307", patientId: p3, date: daysAgoISO(1), time: "17:00", slot: "17:00", value: 9.5, unit: "mmol/L", treatmentType: "oral", treatmentDetail: "Metformin 850mg x 1 viên", note: "Đã hạ tốt" },
        { id: "gl_308", patientId: p3, date: daysAgoISO(1), time: "21:00", slot: "21:00", value: 8.1, unit: "mmol/L", treatmentType: "injection", treatmentDetail: "Lantus 12 UI", note: "Không hạ ĐH đêm" },

        { id: "gl_309", patientId: p3, date: today, time: "06:00", slot: "06:00", value: 6.9, unit: "mmol/L", treatmentType: "oral", treatmentDetail: "Metformin 850mg x 1 viên", note: "Sáng ổn định" },
        { id: "gl_310", patientId: p3, date: today, time: "11:00", slot: "11:00", value: 11.2, unit: "mmol/L", treatmentType: "injection", treatmentDetail: "Actrapid 4 UI", note: "Trước ăn trưa" },
        { id: "gl_311", patientId: p3, date: today, time: "17:00", slot: "17:00", value: 8.8, unit: "mmol/L", treatmentType: "none", treatmentDetail: "", note: "Theo dõi không tiêm thêm" },

        // Patient 1 (1 sample random test)
        { id: "gl_101", patientId: p1, date: today, time: "06:00", slot: "06:00", value: 5.9, unit: "mmol/L", treatmentType: "none", treatmentDetail: "", note: "Kiểm tra sàng lọc sáng — bình thường" },
      ],
      nutritionLogs: [
        // Patient 1: 1 điểm (0-2 -> sau 7 ngày) -> mới đánh giá 2 ngày trước (còn 5 ngày)
        {
          id: "nt_101",
          patientId: p1,
          date: daysAgoISO(2),
          score: 1,
          intervalDays: 7,
          nextDueDate: addDaysISO(daysAgoISO(2), 7),
          note: "Ăn uống tốt, không sụt cân. Duy trì chế độ ăn giảm muối.",
          createdAt: daysAgoISO(2) + "T09:00:00Z",
        },
        // Patient 2: 5 điểm (5-6 -> sau 3 ngày) -> đánh giá 4 ngày trước => QUÁ HẠN 1 NGÀY!
        {
          id: "nt_201",
          patientId: p2,
          date: daysAgoISO(4),
          score: 5,
          intervalDays: 3,
          nextDueDate: addDaysISO(daysAgoISO(4), 3),
          note: "Ăn kém <50% khẩu phần, sụt cân nhẹ. Đề nghị hội chẩn dinh dưỡng & bổ sung sữa.",
          createdAt: daysAgoISO(4) + "T09:30:00Z",
        },
        // Patient 3: 3 điểm (3-4 -> sau 5 ngày) -> đánh giá 5 ngày trước => ĐẾN HẠN HÔM NAY!
        {
          id: "nt_301",
          patientId: p3,
          date: daysAgoISO(5),
          score: 3,
          intervalDays: 5,
          nextDueDate: today,
          note: "Nguy cơ vừa, áp dụng chế độ ăn tiểu đường chia nhỏ bữa.",
          createdAt: daysAgoISO(5) + "T10:00:00Z",
        },
      ],
      medEvents: [
        { id: "md_101", patientId: p1, action: "ADD", medName: "Losartan 50mg", dosage: "1 viên/ngày (uống sáng)", date: daysAgoISO(6), time: "08:00", reason: "Bắt đầu phác đồ điều trị tăng huyết áp nền", note: "", createdAt: daysAgoISO(6) + "T08:00:00Z" },
        { id: "md_102", patientId: p1, action: "ADD", medName: "Atorvastatin 20mg", dosage: "1 viên/ngày (uống tối)", date: daysAgoISO(6), time: "08:05", reason: "Kiểm soát rối loạn lipid máu", note: "", createdAt: daysAgoISO(6) + "T08:05:00Z" },
        { id: "md_103", patientId: p1, action: "ADD", medName: "Amlodipin 5mg", dosage: "1 viên/ngày (uống sáng)", date: today, time: "08:15", reason: "HA sáng còn cao 164/102 mmHg, cần phối hợp thuốc", note: "Theo dõi phù cổ chân", createdAt: today + "T08:15:00Z" },

        { id: "md_201", patientId: p2, action: "ADD", medName: "Bisoprolol 2.5mg", dosage: "1 viên/ngày (uống sáng)", date: daysAgoISO(5), time: "08:00", reason: "Kiểm soát nhịp nhanh xoang & suy tim", note: "", createdAt: daysAgoISO(5) + "T08:00:00Z" },
        { id: "md_202", patientId: p2, action: "ADD", medName: "Enalapril 5mg", dosage: "1 viên x 2 lần/ngày (sáng - chiều)", date: daysAgoISO(5), time: "08:05", reason: "Bảo vệ tim mạch & kiểm soát HA", note: "", createdAt: daysAgoISO(5) + "T08:05:00Z" },
        { id: "md_203", patientId: p2, action: "WITHDRAW", medName: "Enalapril 5mg", dosage: "", date: today, time: "08:30", reason: "Tác dụng phụ: bệnh nhân ho khan nhiều do ức chế men chuyển", note: "Đã thu hồi vỉ thuốc còn lại", createdAt: today + "T08:30:00Z" },
        { id: "md_204", patientId: p2, action: "ADD", medName: "Losartan 25mg", dosage: "1 viên/ngày (uống sáng)", date: today, time: "08:35", reason: "Đổi thay thế Enalapril 5mg do ho khan", note: "", createdAt: today + "T08:35:00Z" },

        { id: "md_301", patientId: p3, action: "ADD", medName: "Metformin 850mg", dosage: "1 viên x 2 lần/ngày (sau ăn)", date: daysAgoISO(7), time: "08:00", reason: "Kiểm soát đường huyết nền ĐTĐ type 2", note: "", createdAt: daysAgoISO(7) + "T08:00:00Z" },
        { id: "md_302", patientId: p3, action: "ADD", medName: "Perindopril 5mg", dosage: "1 viên/ngày (uống sáng trước ăn)", date: daysAgoISO(7), time: "08:05", reason: "Kiểm soát huyết áp & bảo vệ thận", note: "", createdAt: daysAgoISO(7) + "T08:05:00Z" },
      ],
      tasks: [
        {
          id: "tk_101",
          date: today,
          patientId: p1,
          category: "Thuốc mới bàn giao",
          priority: "high",
          title: "Bàn giao Amlodipin 5mg (mới thêm) và đo lại huyết áp lúc 18h kiểm tra đáp ứng",
          done: false,
          createdAt: today + "T08:20:00Z",
        },
        {
          id: "tk_102",
          date: today,
          patientId: p2,
          category: "Thu hồi thuốc",
          priority: "high",
          title: "Thu hồi vỉ Enalapril 5mg còn lại, hướng dẫn đổi sang Losartan 25mg từ sáng mai",
          done: false,
          createdAt: today + "T08:40:00Z",
        },
        {
          id: "tk_103",
          date: today,
          patientId: p3,
          category: "Theo dõi bệnh nhân",
          priority: "normal",
          title: "Thử đường huyết mao mạch 21h và tiêm Lantus 12 UI cho BN Lê Minh Châu",
          done: false,
          createdAt: today + "T09:00:00Z",
        },
      ],
      roundLogs: [
        {
          id: "rd_101",
          patientId: p1,
          date: today,
          time: "08:15",
          vitals: { sys: 164, dia: 102, hr: 86, rr: 19, spo2: 98, temp: 36.8, note: "HA sáng tăng độ 2" },
          addedDiagnosis: { target: "secondary", text: "" },
          addedMeds: [{ medName: "Amlodipin 5mg", dosage: "1 viên sáng", source: "Tủ trực", reason: "Phối hợp", dates: [today, addDaysISO(today, 1)] }],
          removedMeds: [],
          labs: "Điện giải đồ, SHM, ECG",
          labsDate: today,
          consult: "",
          dischargePlan: { planned: false, date: "", note: "" },
          hisEntered: false,
          createdAt: today + "T08:15:00Z",
        },
        {
          id: "rd_102",
          patientId: p2,
          date: today,
          time: "08:35",
          vitals: { sys: 126, dia: 78, hr: 104, rr: 20, spo2: 96, temp: 36.9, note: "Ho khan nhiều, nhịp nhanh nhẹ" },
          addedDiagnosis: { target: "secondary", text: "Ho khan do ức chế men chuyển" },
          addedMeds: [{ medName: "Losartan 25mg", dosage: "1 viên sáng", source: "Lĩnh", reason: "Thay thuốc cũ", dates: [today, addDaysISO(today, 1)] }],
          removedMeds: [{ medName: "Enalapril 5mg", quantity: "2 viên", reason: "Tác dụng phụ", dates: [today, addDaysISO(today, 1)] }],
          labs: "NT-proBNP, Siêu âm",
          labsDate: addDaysISO(today, 1),
          consult: "Hội chẩn Dinh dưỡng — ăn kém, nguy cơ suy dinh dưỡng cao",
          dischargePlan: { planned: true, date: addDaysISO(today, 3), note: "Nếu ổn định nhịp tim và hết ho khan dự kiến ra viện" },
          hisEntered: false,
          createdAt: today + "T08:35:00Z",
        },
      ],
    };
  }

  function createEmptyDatabase() {
    return {
      meta: {
        version: 3,
        isSampleData: false,
        updatedAt: new Date().toISOString(),
      },
      patients: [],
      vitals: [],
      glucoseLogs: [],
      nutritionLogs: [],
      medEvents: [],
      tasks: [],
      roundLogs: [],
      scoreLogs: [],
      dischargedLogs: [],
      dismissedPriorityByDate: {},
    };
  }

  function normalizeDatabase(obj) {
    const base = createEmptyDatabase();
    if (!obj || typeof obj !== "object") return base;
    return {
      meta: Object.assign(base.meta, obj.meta || {}),
      patients: Array.isArray(obj.patients) ? obj.patients : [],
      vitals: Array.isArray(obj.vitals) ? obj.vitals : [],
      glucoseLogs: Array.isArray(obj.glucoseLogs) ? obj.glucoseLogs : [],
      nutritionLogs: Array.isArray(obj.nutritionLogs) ? obj.nutritionLogs : [],
      medEvents: Array.isArray(obj.medEvents) ? obj.medEvents : [],
      tasks: Array.isArray(obj.tasks) ? obj.tasks : [],
      roundLogs: Array.isArray(obj.roundLogs) ? obj.roundLogs : [],
      scoreLogs: Array.isArray(obj.scoreLogs) ? obj.scoreLogs : [],
      dischargedLogs: Array.isArray(obj.dischargedLogs) ? obj.dischargedLogs : [],
      dismissedPriorityByDate:
        obj.dismissedPriorityByDate && typeof obj.dismissedPriorityByDate === "object"
          ? obj.dismissedPriorityByDate
          : {},
    };
  }

  /**
   * LocalStorage Adapter
   */
  const LocalStorageAdapter = {
    name: "local",
    load() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) {
          const sample = createSampleDatabase();
          this.save(sample);
          return sample;
        }
        const parsed = JSON.parse(raw);
        const norm = normalizeDatabase(parsed);
        // Upgrade older sample data smoothly so user sees latest sample schema (room/bed, rr/spo2/temp, glucose, nutrition)
        if (
          norm.meta &&
          norm.meta.isSampleData &&
          (!norm.glucoseLogs.length ||
            !norm.nutritionLogs.length ||
            !norm.roundLogs.length ||
            (norm.patients[0] && (!norm.patients[0].room || !norm.patients[0].admissionDate)) ||
            (norm.patients[1] && !norm.patients[1].plannedDischargeDate) ||
            (norm.vitals[0] && norm.vitals[0].spo2 == null))
        ) {
          const freshSample = createSampleDatabase();
          this.save(freshSample);
          return freshSample;
        }
        return norm;
      } catch (err) {
        console.error("Failed to load local database:", err);
        return createSampleDatabase();
      }
    },
    save(db) {
      db.meta = db.meta || { version: 2 };
      db.meta.version = 2;
      db.meta.updatedAt = new Date().toISOString();
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
      return true;
    },
  };

  /**
   * Supabase Cloud Config & Auth + Private RLS Sync
   * Priority:
   *   1. window.MEDTRACK_CONFIG (from config.js — shipped on GitHub Pages for all devices)
   *   2. LocalStorage manual config (entered via Reports -> Cloud Config)
   */
  const SupabaseConfig = {
    get() {
      const fileCfg = global.MEDTRACK_CONFIG || {};
      const fileUrl = String(fileCfg.SUPABASE_URL || "").trim().replace(/\/+$/, "");
      const fileKey = String(fileCfg.SUPABASE_ANON_KEY || "").trim();
      if (fileUrl && fileKey) {
        return {
          url: fileUrl,
          anonKey: fileKey,
          requireLogin: fileCfg.REQUIRE_LOGIN !== false,
          source: "config.js",
        };
      }
      try {
        const raw = localStorage.getItem(CLOUD_CONFIG_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (parsed && parsed.url && parsed.anonKey) {
          return {
            url: String(parsed.url).trim().replace(/\/+$/, ""),
            anonKey: String(parsed.anonKey).trim(),
            requireLogin: true,
            source: "localStorage",
          };
        }
        return null;
      } catch (_) {
        return null;
      }
    },
    isConfigured() {
      return Boolean(this.get());
    },
    set(url, anonKey) {
      const cleanUrl = String(url || "").trim().replace(/\/+$/, "");
      const cleanKey = String(anonKey || "").trim();
      if (!cleanUrl || !cleanKey) return false;
      localStorage.setItem(CLOUD_CONFIG_KEY, JSON.stringify({ url: cleanUrl, anonKey: cleanKey }));
      return true;
    },
    clear() {
      localStorage.removeItem(CLOUD_CONFIG_KEY);
    },
  };

  const SupabaseAuth = {
    getSession() {
      try {
        const raw = localStorage.getItem(AUTH_SESSION_KEY);
        if (!raw) return null;
        const s = JSON.parse(raw);
        if (!s || !s.access_token || !s.user || !s.user.id) return null;
        return s;
      } catch (_) {
        return null;
      }
    },
    saveSession(data) {
      if (!data || !data.access_token || !data.user) return null;
      const expiresIn = Number(data.expires_in) || 3600;
      const session = {
        access_token: data.access_token,
        refresh_token: data.refresh_token || "",
        expires_at: Date.now() + expiresIn * 1000,
        user: {
          id: data.user.id,
          email: data.user.email || "",
        },
      };
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
      return session;
    },
    clearSession() {
      localStorage.removeItem(AUTH_SESSION_KEY);
    },
    async signIn(email, password) {
      const cfg = SupabaseConfig.get();
      if (!cfg) {
        return { ok: false, error: "Chưa cấu hình Supabase URL và Anon Key trong config.js." };
      }
      try {
        const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: cfg.anonKey,
          },
          body: JSON.stringify({
            email: String(email || "").trim(),
            password: String(password || ""),
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          const msg = data.error_description || data.msg || data.message || `Lỗi đăng nhập (HTTP ${res.status})`;
          if (/invalid login credentials/i.test(msg)) {
            return { ok: false, error: "Email hoặc mật khẩu không đúng. Vui lòng kiểm tra lại." };
          }
          if (/email not confirmed/i.test(msg)) {
            return { ok: false, error: "Tài khoản chưa được xác nhận Email trên Supabase (bật Auto Confirm User khi tạo tài khoản)." };
          }
          return { ok: false, error: msg };
        }
        const session = this.saveSession(data);
        return { ok: true, session };
      } catch (err) {
        return { ok: false, error: "Không thể kết nối tới Supabase. Kiểm tra kết nối Internet hoặc Project URL." };
      }
    },
    async refreshSession() {
      const cfg = SupabaseConfig.get();
      const current = this.getSession();
      if (!cfg || !current || !current.refresh_token) return null;
      try {
        const res = await fetch(`${cfg.url}/auth/v1/token?grant_type=refresh_token`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: cfg.anonKey,
          },
          body: JSON.stringify({ refresh_token: current.refresh_token }),
        });
        if (!res.ok) {
          this.clearSession();
          return null;
        }
        const data = await res.json();
        return this.saveSession(data);
      } catch (_) {
        return current; // Keep cached session while temporarily offline
      }
    },
    async ensureValidSession() {
      const current = this.getSession();
      if (!current) return null;
      // Refresh if token expires within 2 minutes
      if (current.expires_at && Date.now() > current.expires_at - 120000) {
        return await this.refreshSession();
      }
      return current;
    },
    async signOut(clearLocalData) {
      const cfg = SupabaseConfig.get();
      const session = this.getSession();
      if (cfg && session && session.access_token) {
        try {
          await fetch(`${cfg.url}/auth/v1/logout`, {
            method: "POST",
            headers: {
              apikey: cfg.anonKey,
              Authorization: `Bearer ${session.access_token}`,
            },
          });
        } catch (_) {
          // Ignore network errors during logout
        }
      }
      this.clearSession();
      if (clearLocalData) {
        localStorage.removeItem(STORAGE_KEY);
      }
    },
  };

  async function syncToSupabaseIfConfigured(db) {
    const cfg = SupabaseConfig.get();
    if (!cfg) return { synced: false, mode: "local" };

    const session = await SupabaseAuth.ensureValidSession();
    if (!session) return { synced: false, mode: "auth_required" };

    try {
      const res = await fetch(`${cfg.url}/rest/v1/medtrack_user_data?on_conflict=user_id`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          apikey: cfg.anonKey,
          Authorization: `Bearer ${session.access_token}`,
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify({
          user_id: session.user.id,
          payload: db,
          updated_at: new Date().toISOString(),
        }),
      });
      if (res.status === 401) {
        return { synced: false, mode: "auth_expired", error: "Phiên đăng nhập đã hết hạn" };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return { synced: true, mode: "cloud", syncedAt: new Date().toISOString() };
    } catch (err) {
      console.warn("Supabase sync skipped/failed (local copy kept):", err);
      return { synced: false, mode: "cloud_offline", error: err.message };
    }
  }

  async function pullFromSupabaseIfConfigured() {
    const cfg = SupabaseConfig.get();
    if (!cfg) return { ok: false, mode: "local", data: null };

    const session = await SupabaseAuth.ensureValidSession();
    if (!session) return { ok: false, mode: "auth_required", data: null };

    try {
      const res = await fetch(
        `${cfg.url}/rest/v1/medtrack_user_data?user_id=eq.${encodeURIComponent(session.user.id)}&select=payload,updated_at`,
        {
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );
      if (res.status === 401) {
        return { ok: false, mode: "auth_expired", data: null };
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rows = await res.json();
      if (Array.isArray(rows) && rows.length > 0 && rows[0].payload) {
        return { ok: true, mode: "cloud", hasRemoteRow: true, data: normalizeDatabase(rows[0].payload), updatedAt: rows[0].updated_at };
      }
      return { ok: true, mode: "cloud", hasRemoteRow: false, data: null };
    } catch (err) {
      console.warn("Supabase pull failed, using local data:", err);
      return { ok: false, mode: "cloud_offline", data: null, error: err.message };
    }
  }

  /**
   * CSV Export with UTF-8 BOM (opens cleanly in Microsoft Excel with Vietnamese accents)
   */
  function escapeCsvCell(val) {
    const s = val == null ? "" : String(val);
    if (/[",\r\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function downloadCsv(filename, headers, rows) {
    const lines = [headers.map(escapeCsvCell).join(",")];
    for (const row of rows) {
      lines.push(row.map(escapeCsvCell).join(","));
    }
    const bom = "\uFEFF";
    const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    triggerDownload(blob, filename);
  }

  function downloadJson(filename, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: "application/json;charset=utf-8;" });
    triggerDownload(blob, filename);
  }

  function downloadDoc(filename, innerHtml, title) {
    const docHtml = `<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" lang="vi">
<head>
<meta charset="utf-8" />
<title>${title || "Phiếu Bàn Giao Chung"}</title>
<style>
  body { font-family: "Times New Roman", Arial, sans-serif; font-size: 13pt; color: #111; line-height: 1.45; }
  h1 { font-size: 16pt; text-align: center; text-transform: uppercase; margin: 0 0 6pt 0; color: #0d2b3e; }
  .meta { text-align: center; font-size: 11.5pt; color: #333; margin-bottom: 12pt; }
  .summary { font-size: 11pt; background: #f3f7fa; border: 1px solid #c6d6e5; padding: 6pt 10pt; margin-bottom: 12pt; }
  table { width: 100%; border-collapse: collapse; font-size: 11.5pt; margin-bottom: 18pt; }
  th, td { border: 1px solid #555; padding: 6pt 7pt; text-align: left; vertical-align: top; }
  th { background: #e8f1f6; font-weight: bold; }
  .sig-table { width: 100%; border: none; margin-top: 24pt; }
  .sig-table td { border: none; text-align: center; width: 50%; padding-top: 8pt; }
  .sig-space { height: 55pt; }
</style>
</head>
<body>${innerHtml}</body>
</html>`;
    const bom = "\uFEFF";
    const blob = new Blob([bom + docHtml], { type: "application/msword;charset=utf-8;" });
    triggerDownload(blob, filename);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
  }

  global.MedTrackStorage = {
    generateId,
    formatDateISO,
    formatTimeHM,
    formatDateVN,
    daysAgoISO,
    addDaysISO,
    diffDaysISO,
    normalizeTimeHM,
    timeToMinutesHM,
    inspectVitalConflict,
    upsertVitalInDb,
    inspectGlucoseConflict,
    upsertGlucoseInDb,
    guessSession,
    classifyBpVnha2026,
    getPatientBpTargetVnha2026,
    evaluateVitals,
    toMmolL,
    evaluateGlucose,
    formatGlucoseTreatment,
    evaluateNutritionScore,
    getPatientNutritionStatus,
    computePatientMedications,
    createSampleDatabase,
    createEmptyDatabase,
    normalizeDatabase,
    LocalStorageAdapter,
    SupabaseConfig,
    SupabaseAuth,
    syncToSupabaseIfConfigured,
    pullFromSupabaseIfConfigured,
    downloadCsv,
    downloadJson,
    downloadDoc,
  };
})(window);
