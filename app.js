/**
 * MedTrack Main Application Controller
 * Supports:
 * - Blood Pressure & Heart Rate tracking + SVG charts + alerts
 * - Capillary Blood Glucose (6h/11h/17h/21h or any time) + Injection/Oral/None + SVG chart
 * - Added & Withdrawn Medications with explicit Reasons + automatic Active Medication synthesis
 * - Nutrition Assessment (0-2 -> 7d, 3-4 -> 5d, 5-6 -> 3d) + automatic Due/Overdue Reminders
 * - Daily Handover & Tasks + Printable PDF Sheets + CSV/Excel (UTF-8 BOM) & JSON backup
 */
(function () {
  "use strict";

  const S = window.MedTrackStorage;
  const C = window.MedTrackCharts;
  const SC = window.DiBuongScores;
  const WI = window.DiBuongWordImport;
  const SHIFT_AUTHOR_KEY = "medtrack_shift_author_v1";
  const SIDEBAR_COLLAPSED_KEY = "dibuong_sidebar_collapsed_v1";

  const ADD_MED_REASON_CHIPS = [
    "Bắt đầu phác đồ điều trị",
    "Chỉ số chưa đạt mục tiêu",
    "Phối hợp",
    "Thay thuốc cũ",
    "Triệu chứng mới",
  ];

  const WITHDRAW_MED_REASON_CHIPS = [
    "Tác dụng phụ",
    "Đổi phác đồ",
    "Hết liệu trình",
    "Không dung nạp",
    "Dị ứng",
    "Điều chỉnh liều",
  ];

  // Cấu hình sơ đồ phòng & 66 giường của khoa (2 tầng: Tầng 2 & Tầng 3)
  const WARD_ROOMS_CONFIG = [
    // Tầng 2
    { room: "201", floor: 2, tier: "vip", tierLabel: "VIP", beds: [1, 2] },
    { room: "202", floor: 2, tier: "vip", tierLabel: "VIP", beds: [3, 4] },
    { room: "203", floor: 2, tier: "standard", tierLabel: "Thường", beds: [5, 6, 7, 8] },
    { room: "204", floor: 2, tier: "standard", tierLabel: "Thường", beds: [9, 10, 11, 12] },
    { room: "205", floor: 2, tier: "emergency", tierLabel: "Cấp cứu", beds: [13, 14] },
    { room: "206", floor: 2, tier: "standard", tierLabel: "Thường", beds: [15, 16, 17, 18] },
    { room: "207", floor: 2, tier: "standard", tierLabel: "Thường", beds: [19, 20, 21, 22] },
    { room: "208", floor: 2, tier: "standard", tierLabel: "Thường", beds: [23, 24, 25, 26] },
    { room: "209", floor: 2, tier: "standard", tierLabel: "Thường", beds: [27, 28, 29, 30] },
    { room: "210", floor: 2, tier: "standard", tierLabel: "Thường", beds: [31, 32, 33, 34] },
    // Tầng 3
    { room: "301", floor: 3, tier: "vip", tierLabel: "VIP", beds: [35, 36] },
    { room: "302", floor: 3, tier: "vip", tierLabel: "VIP", beds: [37, 38] },
    { room: "303", floor: 3, tier: "standard", tierLabel: "Thường", beds: [39, 40, 41, 42] },
    { room: "305", floor: 3, tier: "standard", tierLabel: "Thường", beds: [43, 44, 45, 46] },
    { room: "306", floor: 3, tier: "standard", tierLabel: "Thường", beds: [47, 48, 49, 50] },
    { room: "307", floor: 3, tier: "standard", tierLabel: "Thường", beds: [51, 52, 53, 54, 55, 56, 57, 58] },
    { room: "308", floor: 3, tier: "standard", tierLabel: "Thường", beds: [59, 60, 61, 62] },
    { room: "309", floor: 3, tier: "standard", tierLabel: "Thường", beds: [63, 64, 65, 66] },
  ];

  function getRoomConfig(roomStr) {
    const raw = String(roomStr || "").trim();
    if (!raw) return null;
    const num = raw.replace(/^(phòng|phong|p\.?)\s*/i, "").trim().toLowerCase();
    return WARD_ROOMS_CONFIG.find((r) => r.room.toLowerCase() === num) || null;
  }

  function formatBedDisplayCode(bedNum) {
    const n = Number(bedNum);
    if (!Number.isFinite(n)) return String(bedNum || "");
    return String(n);
  }

  function normalizeRoomCode(roomStr) {
    const cfg = getRoomConfig(roomStr);
    if (cfg) return cfg.room;
    return String(roomStr || "").trim();
  }

  function getBaseBedNumber(bedStr) {
    const cleaned = formatBedNumber(bedStr);
    if (!cleaned) return null;
    const m = cleaned.match(/^(\d+)(?:\.\d+)?$/);
    return m ? Number(m[1]) : null;
  }

  function getPatientBedOrderKey(pt) {
    const day = pt.deptAdmissionDate || pt.admissionDate || (pt.createdAt ? String(pt.createdAt).slice(0, 10) : "9999-12-31");
    const ts = pt.createdAt || "";
    return `${day}|${ts}|${pt.id || ""}`;
  }

  function getPatientEffectiveBed(pt) {
    if (!pt || !pt.bed || !String(pt.bed).trim()) return "";
    const baseNum = getBaseBedNumber(pt.bed);
    if (baseNum == null) return formatBedNumber(pt.bed);

    if (!pt.id || !state.db || !Array.isArray(state.db.patients)) {
      const cleaned = formatBedNumber(pt.bed);
      return cleaned.includes(".") ? cleaned : String(baseNum);
    }

    const myRoom = normalizeRoomCode(pt.room);
    const sameBedPatients = state.db.patients.filter((other) => {
      if (normalizeRoomCode(other.room) !== myRoom) return false;
      return getBaseBedNumber(other.bed) === baseNum;
    });

    if (sameBedPatients.length <= 1) return String(baseNum);

    sameBedPatients.sort((a, b) => getPatientBedOrderKey(a).localeCompare(getPatientBedOrderKey(b)));
    const idx = sameBedPatients.findIndex((x) => x.id === pt.id);
    if (idx <= 0) return String(baseNum);
    return `${baseNum}.${idx}`;
  }

  function comparePatientBeds(a, b) {
    const ea = getPatientEffectiveBed(a);
    const eb = getPatientEffectiveBed(b);
    if (ea && !eb) return -1;
    if (!ea && eb) return 1;
    const pa = ea.split(".").map((x) => Number(x));
    const pb = eb.split(".").map((x) => Number(x));
    if (Number.isFinite(pa[0]) && Number.isFinite(pb[0])) {
      if (pa[0] !== pb[0]) return pa[0] - pb[0];
      return (pa[1] || 0) - (pb[1] || 0);
    }
    return ea.localeCompare(eb, "vi", { numeric: true, sensitivity: "base" });
  }

  const state = {
    db: S.LocalStorageAdapter.load(),
    currentView: "round-entry",
    roundReturnView: "",
    roundFormInitialized: false,
    selectedPatientId: null,
    patientSearch: "",
    patientFilter: "all",
    selectedRooms: new Set(),
    chartDays: 7,
    dashInOutDate: S.formatDateISO(new Date()),
    dashInOutTab: "all",
    roundsDate: S.formatDateISO(new Date()),
    roundsHisFilter: "actionable",
    handoverDate: S.formatDateISO(new Date()),
    handoverCatFilter: "all",
    selectedTaskIds: new Set(),
    handoverInitDate: null,
    activeScoreId: "",
    activeHtnCrisisScenario: "ich_150_220",
    scorePatientId: "",
    scoreCheckedIds: new Set(),
    exportVitalsSession: "Sáng",
    wordImport: {
      fixedPatientId: "",
      records: [],
      lastTables: null,
      lastSourceLabel: "",
    },
  };

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const esc = (str) =>
    String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");

  function showToast(msg) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 3000);
  }

  function saveDb() {
    S.LocalStorageAdapter.save(state.db);
    S.syncToSupabaseIfConfigured(state.db).then((res) => {
      if (res.mode === "auth_expired") {
        showToast("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại để đồng bộ.");
        showAuthGate();
        return;
      }
      updateStorageIndicator(res.synced, res.syncedAt);
    });
  }

  function updateStorageIndicator(isCloudSynced, syncedAtIso) {
    const cfg = S.SupabaseConfig.get();
    const session = S.SupabaseAuth.getSession();
    const dot = $("storageModePill").querySelector(".status-dot");
    const text = $("storageModeText");
    const accPanel = $("accountPanel");

    if (cfg && session) {
      accPanel.classList.remove("hidden");
      $("authUserEmail").textContent = session.user.email;
      dot.className = "status-dot cloud";
      const timeLabel = syncedAtIso ? ` (${S.formatTimeHM(new Date(syncedAtIso))})` : "";
      text.textContent = isCloudSynced ? `Đã đồng bộ Cloud${timeLabel}` : "Đang chờ mạng để đồng bộ";
    } else if (cfg) {
      accPanel.classList.add("hidden");
      dot.className = "status-dot cloud";
      text.textContent = "Cloud đã cấu hình (chưa đăng nhập)";
    } else {
      accPanel.classList.add("hidden");
      dot.className = "status-dot local";
      text.textContent = "Lưu cục bộ (Offline-ready)";
    }
  }

  function showAuthGate(errorMsg) {
    $("appShell").classList.add("hidden");
    $("authOverlay").classList.remove("hidden");
    const errBox = $("authErrorBox");
    if (errorMsg) {
      errBox.textContent = errorMsg;
      errBox.classList.remove("hidden");
    } else {
      errBox.classList.add("hidden");
    }
    $("authPasswordInput").value = "";
    setTimeout(() => $("authEmailInput").focus(), 50);
  }

  function hideAuthGate() {
    $("authOverlay").classList.add("hidden");
    $("appShell").classList.remove("hidden");
  }

  async function syncWithCloudNow(isInitialBoot) {
    const pullRes = await S.pullFromSupabaseIfConfigured();
    if (pullRes.mode === "auth_expired" || pullRes.mode === "auth_required") {
      showAuthGate("Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.");
      return false;
    }
    if (pullRes.ok && pullRes.hasRemoteRow && pullRes.data) {
      state.db = pullRes.data;
      S.LocalStorageAdapter.save(state.db);
      updateStorageIndicator(true, pullRes.updatedAt);
      if (!isInitialBoot) {
        renderAll();
        showToast("Đã tải dữ liệu mới nhất từ Supabase Cloud.");
      }
      return true;
    }
    if (pullRes.ok && !pullRes.hasRemoteRow) {
      // First login on an empty Cloud account: upload current local data (if real) or clean DB
      const pushRes = await S.syncToSupabaseIfConfigured(state.db);
      updateStorageIndicator(pushRes.synced, pushRes.syncedAt);
      if (!isInitialBoot) {
        showToast(pushRes.synced ? "Đã khởi tạo và đồng bộ dữ liệu lên Cloud!" : "Không thể đồng bộ lên Cloud lúc này.");
      }
      return pushRes.synced;
    }
    updateStorageIndicator(false);
    if (!isInitialBoot) {
      showToast("Chưa thể kết nối Cloud (kiểm tra mạng hoặc bảng SQL medtrack_user_data).");
    }
    return false;
  }

  // Domain queries
  function getPatientById(id) {
    return state.db.patients.find((p) => p.id === id) || null;
  }

  function normalizeTimeHM(t) {
    const raw = String(t || "").trim();
    const m = raw.match(/^(\d{1,2}):(\d{1,2})/);
    if (!m) return "00:00";
    return `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}`;
  }

  function getPatientVitals(patientId) {
    return (state.db.vitals || [])
      .map((v, idx) => ({ v, idx }))
      .filter(({ v }) => v.patientId === patientId)
      .sort((a, b) => {
        const ka = `${a.v.date || ""}T${normalizeTimeHM(a.v.time)}`;
        const kb = `${b.v.date || ""}T${normalizeTimeHM(b.v.time)}`;
        const cmp = kb.localeCompare(ka);
        if (cmp !== 0) return cmp;
        const ta = a.v.updatedAt || a.v.createdAt || "";
        const tb = b.v.updatedAt || b.v.createdAt || "";
        const tCmp = tb.localeCompare(ta);
        if (tCmp !== 0) return tCmp;
        return b.idx - a.idx;
      })
      .map(({ v }) => v);
  }

  function getLatestVital(patientId) {
    const list = getPatientVitals(patientId);
    return list.length > 0 ? list[0] : null;
  }

  function getPatientGlucose(patientId) {
    return (state.db.glucoseLogs || [])
      .map((g, idx) => ({ g, idx }))
      .filter(({ g }) => g.patientId === patientId)
      .sort((a, b) => {
        const ka = `${a.g.date || ""}T${normalizeTimeHM(a.g.time)}`;
        const kb = `${b.g.date || ""}T${normalizeTimeHM(b.g.time)}`;
        const cmp = kb.localeCompare(ka);
        if (cmp !== 0) return cmp;
        const ta = a.g.updatedAt || a.g.createdAt || "";
        const tb = b.g.updatedAt || b.g.createdAt || "";
        const tCmp = tb.localeCompare(ta);
        if (tCmp !== 0) return tCmp;
        return b.idx - a.idx;
      })
      .map(({ g }) => g);
  }

  function clearPriorityDismissalToday(patientId) {
    const today = S.formatDateISO(new Date());
    if (
      state.db.dismissedPriorityByDate &&
      Array.isArray(state.db.dismissedPriorityByDate[today])
    ) {
      state.db.dismissedPriorityByDate[today] = state.db.dismissedPriorityByDate[today].filter(
        (id) => id !== patientId
      );
    }
  }

  function getLatestGlucose(patientId) {
    const list = getPatientGlucose(patientId);
    return list.length > 0 ? list[0] : null;
  }

  function hasVitalOnDate(patientId, dateStr) {
    return state.db.vitals.some((v) => v.patientId === patientId && v.date === dateStr);
  }

  function hasMedChangeOnDate(patientId, dateStr) {
    return state.db.medEvents.some((e) => e.patientId === patientId && e.date === dateStr);
  }

  function getAgeDisplay(birthYear) {
    if (!birthYear) return "";
    const age = new Date().getFullYear() - Number(birthYear);
    return age > 0 && age < 130 ? `${birthYear} (${age}t)` : String(birthYear);
  }

  function formatShortDateVN(isoDate) {
    if (!isoDate) return "";
    const parts = String(isoDate).split("-");
    if (parts.length !== 3) return isoDate;
    const curYear = String(new Date().getFullYear());
    return parts[0] === curYear ? `${parts[2]}/${parts[1]}` : `${parts[2]}/${parts[1]}/${parts[0]}`;
  }

  function formatCompactDateTime(isoDate, timeStr, todayIso) {
    const today = todayIso || S.formatDateISO(new Date());
    if (isoDate === today) return timeStr || "Hôm nay";
    return `${formatShortDateVN(isoDate)}${timeStr ? ` ${timeStr}` : ""}`;
  }

  function formatRoomBed(pt) {
    if (!pt) return "";
    const parts = [];
    const effBed = getPatientEffectiveBed(pt);
    if (effBed) {
      parts.push(/^g(\.|iường)/i.test(effBed) ? effBed : `Giường ${effBed}`);
    }
    if (pt.room && pt.room.trim()) {
      const r = pt.room.trim();
      parts.push(/^p(\.|hòng)/i.test(r) ? r : `Phòng ${r}`);
    }
    if (parts.length > 0) return parts.join(" - ");
    return pt.code || "";
  }

  function normalizeRoomGroup(roomStr) {
    const raw = String(roomStr || "").trim();
    if (!raw) return { key: "__unassigned__", label: "Chưa phân phòng", rawValue: "" };
    // Normalize "201", "P.201", "P 201", "Phòng 201" -> same group key "201" & clean label "Phòng 201"
    const stripped = raw.replace(/^(phòng|p\.?)\s*/i, "").trim();
    const key = (stripped || raw).toLowerCase();
    const label = stripped ? `Phòng ${stripped}` : raw;
    return { key, label, rawValue: raw };
  }

  function formatBedLabel(bedStr) {
    const raw = String(bedStr || "").trim();
    if (!raw) return "";
    return /^g(\.|iường)/i.test(raw) ? raw : `Giường ${raw}`;
  }

  function formatBedNumber(bedStr) {
    const raw = String(bedStr || "").trim();
    if (!raw) return "";
    return raw.replace(/^(giường|giuong|g\.?)\s*/i, "").trim() || raw;
  }

  function formatRoomBedCompact(pt) {
    if (!pt) return "";
    const parts = [];
    const effBed = getPatientEffectiveBed(pt);
    if (effBed) {
      parts.push(`G${effBed}`);
    }
    if (pt.room && pt.room.trim()) {
      const r = pt.room.trim().replace(/^(phòng|p\.?)\s*/i, "").trim();
      parts.push(r ? `P.${r}` : pt.room.trim());
    }
    return parts.length > 0 ? parts.join(" - ") : pt.code || "";
  }

  function formatPatientOptionLabel(pt) {
    if (!pt) return "";
    const rb = formatRoomBedCompact(pt);
    return rb ? `${rb} - ${pt.name}` : pt.name || "";
  }

  function severityBadgeHtml(evalRes) {
    if (!evalRes) return `<span class="badge badge-neutral">Chưa đo</span>`;
    const cls =
      evalRes.severity === "danger"
        ? "badge-danger"
        : evalRes.severity === "warning"
        ? "badge-warning"
        : "badge-normal";
    return `<span class="badge ${cls}"><span class="badge-dot"></span>${esc(evalRes.label)}</span>`;
  }

  function nutritionBadgeHtml(nutStatus) {
    if (!nutStatus || !nutStatus.hasAssessment) {
      return `<span class="badge badge-danger"><span class="badge-dot"></span>Chưa DD</span>`;
    }
    if (nutStatus.reminderState === "overdue") {
      return `<span class="badge badge-danger"><span class="badge-dot"></span>Quá DD ${Math.abs(nutStatus.daysUntilDue)}N</span>`;
    }
    if (nutStatus.reminderState === "due_today") {
      return `<span class="badge badge-warning"><span class="badge-dot"></span>Hạn DD hôm nay</span>`;
    }
    if (nutStatus.reminderState === "due_soon") {
      return `<span class="badge badge-info"><span class="badge-dot"></span>DD ngày mai</span>`;
    }
    return `<span class="badge badge-normal"><span class="badge-dot"></span>DD ${nutStatus.latest.score}đ · ${formatShortDateVN(nutStatus.nextDueDate)}</span>`;
  }

  function txBadgeHtml(log) {
    const type = log.treatmentType || "none";
    const detail = log.treatmentDetail ? `: ${esc(log.treatmentDetail)}` : "";
    if (type === "injection") return `<span class="badge badge-purple">Tiêm${detail}</span>`;
    if (type === "oral") return `<span class="badge badge-info">Thuốc viên${detail}</span>`;
    if (type === "both") return `<span class="badge badge-warning">Thuốc viên + Tiêm${detail}</span>`;
    return `<span class="badge badge-neutral">Không xử trí</span>`;
  }

  function hasRealAllergy(pt) {
    return Boolean(pt && pt.allergy && pt.allergy.trim() && !/^(không|khong|none|no|-|—)/i.test(pt.allergy.trim()));
  }

  function allergyBadgeHtml(pt) {
    if (!hasRealAllergy(pt)) return "";
    const tip = `Tiền sử dị ứng: ${pt.allergy.trim()}`;
    return `<span class="allergy-badge" title="${esc(tip)}" aria-label="${esc(tip)}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="6" x2="12" y2="14"/><circle cx="12" cy="18.5" r="1" fill="currentColor" stroke="none"/></svg></span>`;
  }

  function patientPrefixBadgesHtml(pt) {
    return `${allergyBadgeHtml(pt)}${dischargeCheckBadgeHtml(pt)}`;
  }

  function isMedEventHisEntered(ev) {
    if (!ev) return false;
    if (typeof ev.hisEntered === "boolean") return ev.hisEntered;
    if (ev.roundId && state.db && Array.isArray(state.db.roundLogs)) {
      const rd = state.db.roundLogs.find((r) => r.id === ev.roundId);
      if (rd && rd.hisEntered) return true;
    }
    return false;
  }

  function sortMedEventsForDisplay(a, b) {
    const hisA = isMedEventHisEntered(a) ? 1 : 0;
    const hisB = isMedEventHisEntered(b) ? 1 : 0;
    if (hisA !== hisB) return hisA - hisB;
    const timeCmp = String(b.time || "").localeCompare(String(a.time || ""));
    if (timeCmp !== 0) return timeCmp;
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  }

  function medHisCheckBadgeHtml(isDone, evId) {
    const checkSvg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
    if (isDone) {
      return `<button type="button" class="med-his-pill is-done" data-toggle-med-his="${esc(evId)}" title="Đã nhập lên HIS — bấm để bỏ đánh dấu"><span class="med-his-dot">${checkSvg}</span>Đã HIS</button>`;
    }
    return `<button type="button" class="med-his-pill" data-toggle-med-his="${esc(evId)}" title="Đánh dấu thuốc này đã nhập lên HIS">Chưa HIS</button>`;
  }

  function dischargeCheckBadgeHtml(pt) {
    if (!pt || !pt.plannedDischargeDate) return "";
    const tip = `Có kế hoạch ra viện: ${S.formatDateVN(pt.plannedDischargeDate)}${pt.dischargeNote ? ` — ${pt.dischargeNote}` : ""}`;
    return `<span class="rv-check-badge" title="${esc(tip)}" aria-label="${esc(tip)}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
  }

  function formatShortDatesList(datesArr) {
    if (!Array.isArray(datesArr) || datesArr.length === 0) return "";
    return datesArr
      .slice()
      .sort()
      .map((iso) => {
        const parts = String(iso).split("-");
        return parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso;
      })
      .join(", ");
  }

  function genderBadgeHtml(gender, withLabel) {
    const g = String(gender || "").trim();
    if (!g) return "";
    if (/^nam$/i.test(g)) {
      const svg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="14" r="5.5"/><line x1="14" y1="10" x2="20.5" y2="3.5"/><polyline points="15 3.5 20.5 3.5 20.5 9"/></svg>`;
      return `<span class="gender-badge gender-male" title="Nam" aria-label="Nam">${svg}${withLabel ? `<span>Nam</span>` : ""}</span>`;
    }
    if (/^nữ$|^nu$/i.test(g)) {
      const svg = `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8.5" r="5.5"/><line x1="12" y1="14" x2="12" y2="21.5"/><line x1="8.5" y1="18.2" x2="15.5" y2="18.2"/></svg>`;
      return `<span class="gender-badge gender-female" title="Nữ" aria-label="Nữ">${svg}${withLabel ? `<span>Nữ</span>` : ""}</span>`;
    }
    return `<span class="gender-badge gender-other" title="${esc(g)}">${esc(g)}</span>`;
  }

  function formatStayDuration(isoDate, todayIso) {
    if (!isoDate) return "";
    const diff = S.diffDaysISO(isoDate, todayIso || S.formatDateISO(new Date()));
    if (diff < 0) return "Chưa đến";
    if (diff === 0) return "N1";
    return `${diff}N`;
  }

  function patientStayBadgeHtml(pt, todayIso) {
    if (!pt || (!pt.admissionDate && !pt.deptAdmissionDate)) return "";
    const ref = todayIso || S.formatDateISO(new Date());
    const parts = [];
    const tips = [];
    let maxDays = 0;

    if (pt.admissionDate) {
      const d = S.diffDaysISO(pt.admissionDate, ref);
      if (d > maxDays) maxDays = d;
      parts.push(`V:${formatStayDuration(pt.admissionDate, ref)}`);
      tips.push(`Vào viện: ${S.formatDateVN(pt.admissionDate)}`);
    }
    if (pt.deptAdmissionDate) {
      const d = S.diffDaysISO(pt.deptAdmissionDate, ref);
      parts.push(`K:${formatStayDuration(pt.deptAdmissionDate, ref)}`);
      tips.push(`Vào khoa: ${S.formatDateVN(pt.deptAdmissionDate)}`);
    }
    const longCls = maxDays >= 14 ? " stay-long" : "";
    return `<div class="stay-pill${longCls}" title="${esc(tips.join(" · "))}">${esc(parts.join(" · "))}</div>`;
  }

  function formatVitalsExtraInline(v) {
    if (!v) return "";
    const parts = [];
    if (v.rr != null && v.rr !== "") parts.push(`NT ${v.rr} l/p`);
    if (v.spo2 != null && v.spo2 !== "") parts.push(`SpO2 ${v.spo2}%`);
    if (v.temp != null && v.temp !== "") parts.push(`t° ${v.temp}°C`);
    return parts.join(" · ");
  }

  function isPatientAbnormal(patientId) {
    const latestV = getLatestVital(patientId);
    const evalV = latestV ? S.evaluateVitals(latestV.sys, latestV.dia, latestV.hr, latestV.rr, latestV.spo2, latestV.temp) : null;
    const latestG = getLatestGlucose(patientId);
    const evalG = latestG ? S.evaluateGlucose(latestG.value, latestG.unit) : null;
    return Boolean((evalV && evalV.isAbnormal) || (evalG && evalG.isAbnormal));
  }

  function formatRealtimeClockVN(d) {
    const now = d || new Date();
    const weekdays = ["Chủ Nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"];
    const wd = weekdays[now.getDay()];
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = now.getFullYear();
    const hh = String(now.getHours()).padStart(2, "0");
    const mi = String(now.getMinutes()).padStart(2, "0");
    const ss = String(now.getSeconds()).padStart(2, "0");
    return `${wd}, ${dd}/${mm}/${yyyy} · ${hh}:${mi}:${ss}`;
  }

  let liveClockTimer = null;
  function updateDashboardLiveClock() {
    if (state.currentView !== "dashboard" && state.currentView !== "round-entry") return;
    const subEl = $("pageSubtitle");
    if (subEl) {
      subEl.textContent = formatRealtimeClockVN(new Date());
      subEl.classList.remove("hidden");
      subEl.classList.add("live-clock");
    }
  }

  // Navigation
  function switchView(viewName, patientId) {
    state.currentView = viewName;
    if (patientId !== undefined) state.selectedPatientId = patientId;

    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    const target = $(`view-${viewName}`);
    if (target) target.classList.add("active");

    document.querySelectorAll(".nav-item, .mbn-item").forEach((btn) => {
      const activeNav = viewName === "patient-detail" ? "patients" : viewName;
      btn.classList.toggle("active", btn.dataset.view === activeNav);
    });

    const titles = {
      "round-entry": ["Đi buồng", formatRealtimeClockVN(new Date())],
      dashboard: ["Tổng quan hôm nay", formatRealtimeClockVN(new Date())],
      patients: ["Danh sách bệnh nhân", ""],
      "patient-detail": ["Hồ sơ theo dõi điều trị", ""],
      rounds: ["Sổ Đi buồng và Y lệnh", ""],
      handover: ["Công việc và Bàn giao ngày", ""],
      scores: ["Thang điểm lâm sàng", ""],
      reports: ["Xuất báo cáo & Sao lưu", "Xuất Excel/CSV, sao lưu JSON và cấu hình đồng bộ Cloud"],
    };
    const [t, sub] = titles[viewName] || ["Đi buồng", ""];
    $("pageTitle").textContent = t;
    const subEl = $("pageSubtitle");
    subEl.textContent = sub;
    subEl.classList.toggle("hidden", !sub);
    subEl.classList.toggle("live-clock", viewName === "dashboard" || viewName === "round-entry");

    closeMobileSidebar();
    renderAll();
    syncTopbarHeightVar();
  }

  function setSidebarCollapsed(collapsed) {
    const sb = $("sidebar");
    const btn = $("btnToggleSidebar");
    sb.classList.toggle("collapsed", Boolean(collapsed));
    if (btn) {
      btn.title = collapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên";
    }
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch (_) {}
  }

  function openMobileSidebar() {
    $("sidebar").classList.add("open");
    $("sidebarBackdrop").classList.remove("hidden");
  }

  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.add("hidden");
  }

  // Main render dispatcher
  function renderAll() {
    const today = S.formatDateISO(new Date());
    $("navPatientCount").textContent = String(state.db.patients.length);

    const pendingTodayTasks = state.db.tasks.filter((t) => t.date === today && !t.done).length;
    const nutritionDueCount = state.db.patients.filter(
      (p) => S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, today).needsAction
    ).length;
    const totalAlerts = pendingTodayTasks + nutritionDueCount;
    const taskBadge = $("navTaskBadge");
    const mbnTaskBadge = $("mbnTaskBadge");
    if (totalAlerts > 0) {
      taskBadge.textContent = String(totalAlerts);
      taskBadge.classList.remove("hidden");
      if (mbnTaskBadge) {
        mbnTaskBadge.textContent = totalAlerts > 99 ? "99+" : String(totalAlerts);
        mbnTaskBadge.classList.remove("hidden");
      }
    } else {
      taskBadge.classList.add("hidden");
      if (mbnTaskBadge) mbnTaskBadge.classList.add("hidden");
    }

    const pendingRoundsToday = (state.db.roundLogs || []).filter(
      (r) => r.date === today && !r.hisEntered && roundIsActionable(r)
    ).length;
    const roundsBadge = $("navRoundsBadge");
    const mbnRoundsBadge = $("mbnRoundsBadge");
    if (pendingRoundsToday > 0) {
      roundsBadge.textContent = String(pendingRoundsToday);
      roundsBadge.classList.remove("hidden");
      if (mbnRoundsBadge) {
        mbnRoundsBadge.textContent = pendingRoundsToday > 99 ? "99+" : String(pendingRoundsToday);
        mbnRoundsBadge.classList.remove("hidden");
      }
    } else {
      roundsBadge.classList.add("hidden");
      if (mbnRoundsBadge) mbnRoundsBadge.classList.add("hidden");
    }

    $("sampleDataBanner").classList.toggle("hidden", !(state.db.meta && state.db.meta.isSampleData));

    if (state.currentView === "round-entry") renderRoundEntryView();
    if (state.currentView === "dashboard") renderDashboard();
    if (state.currentView === "patients") renderPatientsList();
    if (state.currentView === "patient-detail") renderPatientDetail();
    if (state.currentView === "rounds") renderRoundsView();
    if (state.currentView === "handover") renderHandover();
    if (state.currentView === "scores") renderScoresView();
    if (state.currentView === "reports") renderReportsConfig();
    applyResponsiveTableLabels();
  }

  // Gắn nhãn cột (data-label) cho mọi bảng dữ liệu để Android tự hiển thị dạng thẻ dọc dễ đọc
  function applyResponsiveTableLabels() {
    document.querySelectorAll("table.data-table").forEach((table) => {
      const headCells = Array.from(table.querySelectorAll("thead th")).map((th) => th.textContent.trim());
      if (headCells.length === 0) return;
      table.classList.add("stack-mobile");
      table.querySelectorAll("tbody tr").forEach((tr) => {
        Array.from(tr.children).forEach((td, i) => {
          if (td.hasAttribute("colspan")) return;
          const label = headCells[i] || "";
          if (td.getAttribute("data-label") !== label) td.setAttribute("data-label", label);
        });
      });
    });
  }

  // Helper: Render nutrition reminder list (used in Dashboard & Handover)
  function renderNutritionReminderList(container, refDate, showOnlyActionNeeded) {
    const items = state.db.patients
      .map((p) => ({
        patient: p,
        status: S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, refDate),
      }))
      .filter((x) => (showOnlyActionNeeded ? x.status.needsAction : true))
      .sort((a, b) => {
        const rank = (st) =>
          st.reminderState === "overdue"
            ? 0
            : st.reminderState === "due_today"
            ? 1
            : st.reminderState === "missing"
            ? 2
            : st.reminderState === "due_soon"
            ? 3
            : 4;
        return rank(a.status) - rank(b.status) || a.status.daysUntilDue - b.status.daysUntilDue;
      });

    if (items.length === 0) {
      container.innerHTML = `<div class="empty-state">Tất cả bệnh nhân đều đã được đánh giá dinh dưỡng và chưa đến hạn đánh giá lại.</div>`;
      return;
    }

    container.innerHTML = items
      .map(({ patient, status }) => {
        const itemCls =
          status.reminderState === "overdue" || status.reminderState === "missing"
            ? "status-danger"
            : status.reminderState === "due_today" || status.reminderState === "due_soon"
            ? "status-warning"
            : "status-normal";
        const detailLine = status.hasAssessment
          ? `${formatShortDateVN(status.latest.date)} · <strong>${status.latest.score}đ</strong> (${status.evalInfo.intervalDays}N)`
          : `Chưa đánh giá`;

        const rb = formatRoomBedCompact(patient);
        return `
          <div class="nut-card ${itemCls}">
            <div class="nut-card-top">
              <div class="nut-card-who" data-open-patient="${esc(patient.id)}">
                <strong class="nut-card-name">${esc(patient.name)}</strong>
                ${rb ? `<span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""}
              </div>
              <button class="btn btn-xs btn-act-nutrition" data-quick-nutrition="${esc(patient.id)}">Đánh giá</button>
            </div>
            <div class="nut-card-bottom">
              <span class="nut-card-meta">${detailLine}</span>
              ${nutritionBadgeHtml(status)}
            </div>
          </div>
        `;
      })
      .join("");
  }

  // Tính điểm độ nặng lâm sàng để xếp bệnh nhân bất thường nhất lên đầu
  function computeClinicalAcuityScore(latest, evalRes, latestGl, evalGl) {
    let score = 0;
    if (latest && evalRes && evalRes.isAbnormal) {
      const s = Number(latest.sys);
      const d = Number(latest.dia);
      const h = Number(latest.hr);
      const r = latest.rr != null && latest.rr !== "" ? Number(latest.rr) : null;
      const sp = latest.spo2 != null && latest.spo2 !== "" ? Number(latest.spo2) : null;
      const t = latest.temp != null && latest.temp !== "" ? Number(latest.temp) : null;

      // Huyết áp (theo phân độ VSH/VNHA 2026)
      if (s < 90 || d < 60) {
        score += 950 + Math.max(0, 90 - s) * 10 + Math.max(0, 60 - d) * 10;
      } else if (s > 180 || d > 120) {
        score += 900 + Math.max(0, s - 180) * 5 + Math.max(0, d - 120) * 5;
      } else if (s >= 160 || d >= 100) {
        score += 700 + Math.max(0, s - 160) * 4 + Math.max(0, d - 100) * 4;
      } else if (s >= 140 || d >= 90) {
        score += 260 + Math.max(0, s - 140) * 3 + Math.max(0, d - 90) * 3;
      }

      // SpO2
      if (sp != null && !isNaN(sp) && sp > 0) {
        if (sp < 90) score += 1000 + (90 - sp) * 20;
        else if (sp < 95) score += 420 + (95 - sp) * 15;
      }

      // Nhịp thở
      if (r != null && !isNaN(r) && r > 0) {
        if (r < 12) score += 820 + (12 - r) * 20;
        else if (r >= 25) score += 820 + (r - 25) * 15;
        else if (r > 20) score += 360 + (r - 20) * 12;
      }

      // Nhịp tim
      if (h > 120) score += 780 + (h - 120) * 5;
      else if (h < 50) score += 780 + (50 - h) * 10;
      else if (h > 100) score += 320 + (h - 100) * 4;
      else if (h < 60) score += 320 + (60 - h) * 6;

      // Nhiệt độ
      if (t != null && !isNaN(t) && t > 0) {
        if (t >= 38.5) score += 660 + (t - 38.5) * 40;
        else if (t < 35.5) score += 660 + (35.5 - t) * 40;
        else if (t >= 37.5) score += 220 + (t - 37.5) * 30;
      }
    }

    if (latestGl && evalGl && evalGl.isAbnormal) {
      const m = Number(evalGl.mmol);
      if (m < 3.0) score += 980 + (3.0 - m) * 50;
      else if (m < 3.9) score += 860 + (3.9 - m) * 40;
      else if (m >= 16.7) score += 750 + (m - 16.7) * 15;
      else if (m >= 14.0) score += 620 + (m - 14.0) * 15;
      else if (m > 10.0) score += 180 + (m - 10.0) * 10;
    }

    return Math.round(score);
  }

  // VIEW 1: DASHBOARD
  function renderDashboard() {
    const today = S.formatDateISO(new Date());
    const patients = state.db.patients;

    let measuredTodayCount = 0;
    let abnormalCount = 0;
    let nutritionDueCount = 0;

    const enriched = patients.map((p) => {
      const latest = getLatestVital(p.id);
      const evalRes = latest ? S.evaluateVitals(latest.sys, latest.dia, latest.hr, latest.rr, latest.spo2, latest.temp) : null;
      const latestGl = getLatestGlucose(p.id);
      const evalGl = latestGl ? S.evaluateGlucose(latestGl.value, latestGl.unit) : null;
      const nutStatus = S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, today);

      const measuredToday = hasVitalOnDate(p.id, today);
      const isAbnormal = Boolean((evalRes && evalRes.isAbnormal) || (evalGl && evalGl.isAbnormal));
      if (measuredToday) measuredTodayCount++;
      if (isAbnormal) abnormalCount++;
      if (nutStatus.needsAction) nutritionDueCount++;

      const score = isAbnormal ? computeClinicalAcuityScore(latest, evalRes, latestGl, evalGl) : 0;

      return { patient: p, latest, evalRes, latestGl, evalGl, measuredToday, isAbnormal, score };
    });

    const todayMeds = state.db.medEvents
      .filter((e) => e.date === today)
      .slice()
      .sort(sortMedEventsForDisplay);
    const addedCount = todayMeds.filter((e) => e.action === "ADD").length;
    const withdrawnCount = todayMeds.filter((e) => e.action === "WITHDRAW").length;

    const todayTasks = state.db.tasks.filter((t) => t.date === today);
    const pendingTasks = todayTasks.filter((t) => !t.done).length;

    const admittedTodayPts = patients.filter(
      (p) => p.deptAdmissionDate === today || (!p.deptAdmissionDate && p.admissionDate === today)
    );
    const dischargedTodayLogs = (state.db.dischargedLogs || []).filter((d) => d.date === today);
    const plannedDischargeTodayPts = patients.filter((p) => p.plannedDischargeDate === today);
    const totalOutToday = dischargedTodayLogs.length + plannedDischargeTodayPts.length;

    const inTip = admittedTodayPts.length
      ? `BN vào hôm nay: ${admittedTodayPts.map((p) => p.name).join(", ")}`
      : "Chưa có bệnh nhân mới vào hôm nay";
    const outNames = [
      ...dischargedTodayLogs.map((d) => `${d.name} (đã ra)`),
      ...plannedDischargeTodayPts.map((p) => `${p.name} (dự kiến ra)`),
    ];
    const outTip = outNames.length
      ? `BN ra hôm nay: ${outNames.join(", ")}`
      : "Chưa có bệnh nhân ra viện hôm nay";

    $("kpiTotalPatients").textContent = String(patients.length);
    $("kpiInOutToday").innerHTML = `
      <span class="kpi-flow-in" style="cursor:pointer;" data-scroll-inout="in" title="${esc(inTip)}">Vào: ${admittedTodayPts.length}</span>
      <span class="kpi-flow-out" style="cursor:pointer;" data-scroll-inout="out" title="${esc(outTip)}">Ra: ${totalOutToday}</span>
    `;
    $("kpiMeasuredToday").textContent = `Đo HA: ${measuredTodayCount}/${patients.length}`;

    // Render Admitted / Discharged list for selected date (defaults to today)
    renderDashboardInOutLists();
    $("kpiAbnormalCount").textContent = String(abnormalCount);
    $("kpiNutritionDue").textContent = String(nutritionDueCount);
    $("kpiNutritionMeta").textContent = nutritionDueCount > 0 ? "Đến hạn / quá hạn" : "Đủ lịch";
    $("kpiMedChangesToday").textContent = String(todayMeds.length);
    $("kpiMedChangesBreakdown").textContent = `+${addedCount} thêm · −${withdrawnCount} thu hồi`;
    $("kpiPendingTasks").textContent = String(pendingTasks);
    $("kpiTaskSummary").textContent = todayTasks.length ? `${todayTasks.length - pendingTasks}/${todayTasks.length} xong` : "0 việc";

    // Nutrition Reminders card
    renderNutritionReminderList($("dashboardNutritionReminders"), today, false);

    // Priority Patients List — CHỈ hiển thị bệnh nhân bất thường, sắp xếp mức độ bất thường nặng nhất lên đầu
    const priorityEl = $("dashboardPriorityList");
    const dismissedMap = state.db.dismissedPriorityByDate || {};
    const dismissedTodayIds = new Set(Array.isArray(dismissedMap[today]) ? dismissedMap[today] : []);
    const abnormalOnly = enriched.filter((x) => x.isAbnormal);
    const visiblePriority = abnormalOnly.filter((x) => !dismissedTodayIds.has(x.patient.id));
    const hiddenPriorityCount = abnormalOnly.length - visiblePriority.length;

    if (enriched.length === 0) {
      priorityEl.innerHTML = `<div class="empty-state">Chưa có bệnh nhân nào. Nhấn <strong>“Thêm bệnh nhân”</strong> ở góc trên để bắt đầu.</div>`;
    } else if (abnormalOnly.length === 0) {
      priorityEl.innerHTML = `<div class="empty-state" style="color:var(--success);border-color:#bce2cc;background:#f4fbf7;">Hiện không có bệnh nhân nào có chỉ số bất thường — tất cả bệnh nhân đều đang ổn định.</div>`;
    } else if (visiblePriority.length === 0) {
      priorityEl.innerHTML = `
        <div class="empty-state">
          Đã xử lý / ẩn toàn bộ ${hiddenPriorityCount} bệnh nhân bất thường hôm nay.
          <div style="margin-top:8px;">
            <button type="button" class="btn btn-xs btn-outline" data-restore-priority-today>Hiện lại ${hiddenPriorityCount} bệnh nhân</button>
          </div>
        </div>
      `;
    } else {
      visiblePriority.sort((a, b) => b.score - a.score || a.patient.name.localeCompare(b.patient.name, "vi"));
      const restoreBarHtml =
        hiddenPriorityCount > 0
          ? `<div class="dash-restore-bar"><span>Đã ẩn khỏi mục lưu ý hôm nay: ${hiddenPriorityCount} BN</span><button type="button" class="btn-link-inline" data-restore-priority-today>Hiện lại</button></div>`
          : "";
      priorityEl.innerHTML =
        visiblePriority
          .map(({ patient, latest, evalRes, latestGl, evalGl }) => {
            const worstSev =
              (evalRes && evalRes.severity === "danger") || (evalGl && evalGl.severity === "danger")
                ? "danger"
                : "warning";
            const extraBadges = [];
            if (latest) {
              if (latest.spo2 != null && latest.spo2 !== "" && Number(latest.spo2) < 95) {
                extraBadges.push(`<span class="badge ${Number(latest.spo2) < 90 ? "badge-danger" : "badge-warning"}">SpO2 ${latest.spo2}%</span>`);
              }
              if (latest.temp != null && latest.temp !== "" && (Number(latest.temp) >= 37.5 || Number(latest.temp) < 35.5)) {
                extraBadges.push(`<span class="badge ${Number(latest.temp) >= 38.5 || Number(latest.temp) < 35.5 ? "badge-danger" : "badge-warning"}">t° ${latest.temp}°C</span>`);
              }
              if (latest.rr != null && latest.rr !== "" && (Number(latest.rr) > 20 || Number(latest.rr) < 12)) {
                extraBadges.push(`<span class="badge ${Number(latest.rr) >= 25 || Number(latest.rr) < 12 ? "badge-danger" : "badge-warning"}">NT ${latest.rr}</span>`);
              }
            }
            const vitalsHtml = latest
              ? `<span class="badge badge-neutral"><strong>${latest.sys}/${latest.dia}</strong></span>
                 <span class="badge badge-neutral">M ${latest.hr}</span>
                 ${extraBadges.join("")}
                 ${evalRes && evalRes.isAbnormal ? severityBadgeHtml(evalRes) : ""}`
              : "";
            const glHtml =
              latestGl && evalGl && evalGl.isAbnormal
                ? `<span class="badge ${evalGl.severity === "danger" ? "badge-danger" : "badge-warning"}">ĐM ${evalGl.mmol} · ${esc(evalGl.label)}</span>`
                : latestGl
                ? `<span class="badge badge-purple">ĐM ${evalGl.mmol}</span>`
                : "";

            const rb = formatRoomBedCompact(patient);
            return `
              <div class="priority-item status-${worstSev}" data-open-patient="${esc(patient.id)}">
                <div style="min-width:0;flex:1;">
                  <div class="priority-name">${patientPrefixBadgesHtml(patient)}${esc(patient.name)} ${rb ? `<span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""}</div>
                  ${patient.diagnosis ? `<div class="priority-meta">${esc(patient.diagnosis)}</div>` : ""}
                </div>
                <div class="vitals-inline">
                  ${vitalsHtml}
                  ${glHtml}
                  <button type="button" class="inout-del-btn" data-dismiss-priority="${esc(patient.id)}" title="Ẩn khỏi mục lưu ý hôm nay" aria-label="Ẩn khỏi cần lưu ý">×</button>
                </div>
              </div>
            `;
          })
          .join("") + restoreBarHtml;
    }

    // Today's Med Changes
    const medsEl = $("dashboardTodayMeds");
    if (todayMeds.length === 0) {
      medsEl.innerHTML = `<div class="empty-state">Chưa có thuốc thêm / thu hồi hôm nay.</div>`;
    } else {
      medsEl.innerHTML = todayMeds
        .map((ev) => {
          const pt = getPatientById(ev.patientId);
          const rb = pt ? formatRoomBedCompact(pt) : "";
          const isAdd = ev.action === "ADD";
          const hisDone = isMedEventHisEntered(ev);
          const cleanNote = (ev.note || "").replace(/^Ngày (chỉ định|thu hồi):\s*/i, "");
          return `
            <div class="timeline-item type-${ev.action}${hisDone ? " med-his-done" : ""}" style="cursor:pointer;" data-open-patient="${esc(ev.patientId)}">
              <div style="flex:1;min-width:0;">
                <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                  ${hisDone ? `<span class="rv-check-badge" title="Đã nhập lên HIS"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>` : ""}
                  <span class="badge ${isAdd ? "badge-normal" : "badge-danger"}">${isAdd ? "+ Thêm" : "− Thu hồi"}</span>
                  <strong>${esc(ev.medName)}</strong>${ev.dosage ? ` <span class="muted">(${esc(ev.dosage)})</span>` : ""}
                  ${ev.source ? `<span class="badge badge-info">${esc(ev.source)}</span>` : ""}
                </div>
                <div class="med-meta"><strong>${esc(pt ? pt.name : "Đã xóa")}</strong>${rb ? ` <span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""} · ${esc(ev.time || "")}${ev.reason ? ` · ${esc(ev.reason)}` : ""}${cleanNote ? ` · ${esc(cleanNote)}` : ""}</div>
              </div>
              <div class="med-card-actions">
                ${medHisCheckBadgeHtml(hisDone, ev.id)}
                <button type="button" class="inout-del-btn" data-delete-med-event="${esc(ev.id)}" title="Xóa" aria-label="Xóa">×</button>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  function renderDashboardInOutLists() {
    const dateStr = state.dashInOutDate || S.formatDateISO(new Date());
    $("dashInOutDateInput").value = dateStr;

    const admitted = getPatientsSortedByWard().filter(
      (p) => p.deptAdmissionDate === dateStr || (!p.deptAdmissionDate && p.admissionDate === dateStr)
    );
    const dischargedLogs = (state.db.dischargedLogs || []).filter((d) => d.date === dateStr);
    const plannedOut = getPatientsSortedByWard().filter((p) => p.plannedDischargeDate === dateStr);
    const totalOut = dischargedLogs.length + plannedOut.length;

    const totalAll = admitted.length + totalOut;
    const activeTab = state.dashInOutTab || "all";

    const tabAll = $("dashInOutTabAll");
    const tabIn = $("dashInOutTabIn");
    const tabOut = $("dashInOutTabOut");
    if (tabAll) {
      tabAll.textContent = `Tất cả (${totalAll})`;
      tabAll.classList.toggle("active", activeTab === "all");
    }
    if (tabIn) {
      tabIn.textContent = `Vào (${admitted.length})`;
      tabIn.classList.toggle("active", activeTab === "in");
    }
    if (tabOut) {
      tabOut.textContent = `Ra (${totalOut})`;
      tabOut.classList.toggle("active", activeTab === "out");
    }
    const clearBtn = $("btnDashClearInOutHistory");
    if (clearBtn) {
      clearBtn.classList.toggle("hidden", dischargedLogs.length === 0);
    }

    $("dashAdmittedTitle").textContent = `Vào (${admitted.length})`;
    $("dashDischargedTitle").textContent = `Ra (${totalOut})`;

    const admEl = $("dashboardAdmittedList");
    if (admitted.length === 0) {
      admEl.innerHTML = `<div class="muted" style="font-size:12.5px;">Chưa có BN vào.</div>`;
    } else {
      admEl.innerHTML = admitted
        .map((p) => {
          const rb = formatRoomBedCompact(p);
          const transferNote =
            p.admissionDate && p.deptAdmissionDate && p.admissionDate !== p.deptAdmissionDate
              ? ` · Chuyển khoa`
              : "";
          return `
            <div class="inout-card inout-in" style="cursor:pointer;" data-open-patient="${esc(p.id)}">
              <div class="inout-card-top">
                <div class="inout-card-name">${patientPrefixBadgesHtml(p)}${esc(p.name)} ${rb ? `<span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""}</div>
                <div class="inout-card-right">
                  <span class="badge badge-normal">Vào</span>
                  <button type="button" class="inout-del-btn" data-clear-admitted-date="${esc(p.id)}" title="Xóa khỏi danh sách vào ngày này" aria-label="Xóa">×</button>
                </div>
              </div>
              ${p.diagnosis || transferNote ? `<div class="inout-card-meta">${esc(p.diagnosis || "")}${esc(transferNote)}</div>` : ""}
            </div>
          `;
        })
        .join("");
    }

    const outEl = $("dashboardDischargedList");
    if (totalOut === 0) {
      outEl.innerHTML = `<div class="muted" style="font-size:12.5px;">Chưa có BN ra.</div>`;
    } else {
      const plannedHtml = plannedOut
        .map((p) => {
          const rb = formatRoomBedCompact(p);
          return `
            <div class="inout-card inout-planned" style="cursor:pointer;" data-open-patient="${esc(p.id)}">
              <div class="inout-card-top">
                <div class="inout-card-name">${patientPrefixBadgesHtml(p)}${esc(p.name)} ${rb ? `<span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""}</div>
                <div class="inout-card-right">
                  <span class="badge badge-warning">Dự kiến ra</span>
                  <button type="button" class="inout-del-btn" data-clear-planned-discharge="${esc(p.id)}" title="Xóa kế hoạch ra viện ngày này" aria-label="Xóa kế hoạch ra viện">×</button>
                </div>
              </div>
              <div class="inout-card-meta">${esc(p.diagnosis || "—")}${p.dischargeNote ? ` · ${esc(p.dischargeNote)}` : ""}</div>
            </div>
          `;
        })
        .join("");

      const doneHtml = dischargedLogs
        .map((d) => {
          const rb = formatRoomBedCompact({ room: d.room, bed: d.bed });
          return `
            <div class="inout-card inout-done">
              <div class="inout-card-top">
                <div class="inout-card-name">${esc(d.name)} ${rb ? `<span class="bed-pill bed-pill-inline">${esc(rb)}</span>` : ""}</div>
                <div class="inout-card-right">
                  <span class="badge badge-normal">Đã ra viện</span>
                  <button type="button" class="inout-del-btn" data-delete-discharged-log="${esc(d.id)}" title="Xóa lịch sử ra viện này" aria-label="Xóa lịch sử ra viện">×</button>
                </div>
              </div>
              <div class="inout-card-meta">${esc(d.diagnosis || "Đã làm thủ tục ra viện")}${d.dischargedAt ? ` · ${S.formatTimeHM(new Date(d.dischargedAt))}` : ""}</div>
            </div>
          `;
        })
        .join("");

      outEl.innerHTML = doneHtml + plannedHtml;
    }

    // Smart visibility: hide empty half in "all" tab so zero screen area is wasted
    const admBlock = $("dashInOutAdmittedBlock");
    const outBlock = $("dashInOutDischargedBlock");
    const emptyAll = $("dashInOutEmptyAll");
    const showInHeader = activeTab === "all" && admitted.length > 0 && totalOut > 0;
    $("dashAdmittedTitle").classList.toggle("hidden", !showInHeader);
    $("dashDischargedTitle").classList.toggle("hidden", !showInHeader);

    if (activeTab === "all") {
      if (totalAll === 0) {
        if (emptyAll) {
          emptyAll.textContent = `Không có bệnh nhân vào hoặc ra viện ngày ${S.formatDateVN(dateStr)}.`;
          emptyAll.classList.remove("hidden");
        }
        if (admBlock) admBlock.classList.add("hidden");
        if (outBlock) outBlock.classList.add("hidden");
      } else {
        if (emptyAll) emptyAll.classList.add("hidden");
        if (admBlock) admBlock.classList.toggle("hidden", admitted.length === 0);
        if (outBlock) outBlock.classList.toggle("hidden", totalOut === 0);
      }
    } else if (activeTab === "in") {
      if (emptyAll) emptyAll.classList.add("hidden");
      if (admBlock) admBlock.classList.remove("hidden");
      if (outBlock) outBlock.classList.add("hidden");
    } else {
      if (emptyAll) emptyAll.classList.add("hidden");
      if (admBlock) admBlock.classList.add("hidden");
      if (outBlock) outBlock.classList.remove("hidden");
    }
  }

  // VIEW 2: PATIENTS LIST (Grouped by Room, sorted by Bed)
  function renderPatientsList() {
    const today = S.formatDateISO(new Date());
    const q = state.patientSearch.trim().toLowerCase();
    const filter = state.patientFilter;

    // Step 1: Apply search & clinical filters
    const filteredList = state.db.patients.filter((p) => {
      if (q) {
        const hay = `${p.name} ${p.room || ""} ${p.bed || ""} ${p.code || ""} ${p.diagnosis || ""} ${p.secondaryDiagnosis || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (filter === "abnormal") return isPatientAbnormal(p.id);
      if (filter === "nutrition_due") return S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, today).needsAction;
      if (filter === "unmeasured") return !hasVitalOnDate(p.id, today);
      if (filter === "medchanged") return hasMedChangeOnDate(p.id, today);
      return true;
    });

    // Step 2: Group filtered patients by room
    const roomMap = new Map();
    for (const p of filteredList) {
      const rg = normalizeRoomGroup(p.room);
      if (!roomMap.has(rg.key)) {
        roomMap.set(rg.key, {
          key: rg.key,
          label: rg.label,
          rawValue: rg.rawValue,
          isUnassigned: rg.key === "__unassigned__",
          patients: [],
        });
      }
      roomMap.get(rg.key).patients.push(p);
    }

    // Sort rooms naturally (Phòng 201 -> Phòng 202 -> Phòng 210), unassigned last
    const roomGroups = Array.from(roomMap.values()).sort((a, b) => {
      if (a.isUnassigned !== b.isUnassigned) return a.isUnassigned ? 1 : -1;
      return a.key.localeCompare(b.key, "vi", { numeric: true, sensitivity: "base" });
    });

    // Sort patients within each room by Bed naturally (1 -> 1.1 -> 2), then Name
    for (const g of roomGroups) {
      g.patients.sort((a, b) => {
        const bedCmp = comparePatientBeds(a, b);
        if (bedCmp !== 0) return bedCmp;
        return a.name.localeCompare(b.name, "vi");
      });
    }

    // Prune any selected rooms that no longer exist in current filtered list
    for (const rk of Array.from(state.selectedRooms)) {
      if (!roomMap.has(rk)) state.selectedRooms.delete(rk);
    }

    const isAllSelected = state.selectedRooms.size === 0;
    const chkSvg = `<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

    // Render Room Multi-Select Filter Bar when there are >= 2 rooms
    const roomBar = $("roomFilterBar");
    if (roomGroups.length >= 2) {
      roomBar.classList.remove("hidden");
      const selectedPtCount = isAllSelected
        ? filteredList.length
        : roomGroups
            .filter((g) => state.selectedRooms.has(g.key))
            .reduce((sum, g) => sum + g.patients.length, 0);
      const countHint = isAllSelected
        ? ""
        : `<span class="room-selected-summary">Đang chọn ${state.selectedRooms.size} phòng (${selectedPtCount} BN)</span>`;
      roomBar.innerHTML =
        `<span class="room-filter-label">Chọn phòng:</span>` +
        `<button type="button" class="pill ${isAllSelected ? "active" : ""}" data-room-filter="all">Tất cả (${filteredList.length})</button>` +
        roomGroups
          .map((g) => {
            const cfg = getRoomConfig(g.rawValue || g.key);
            const tierPillCls = cfg ? ` pill-tier-${cfg.tier}` : "";
            const tierSuffix = cfg && cfg.tier !== "standard" ? ` · ${cfg.tierLabel}` : "";
            const checked = state.selectedRooms.has(g.key);
            return `<button type="button" class="pill room-multi-pill${tierPillCls}${checked ? " active" : ""}" data-room-filter="${esc(g.key)}" aria-pressed="${checked ? "true" : "false"}"><span class="room-pill-chk" aria-hidden="true">${checked ? chkSvg : ""}</span>${esc(g.label)}${esc(tierSuffix)} (${g.patients.length})</button>`;
          })
          .join("") +
        countHint;
    } else {
      roomBar.classList.add("hidden");
    }

    const visibleGroups = isAllSelected
      ? roomGroups
      : roomGroups.filter((g) => state.selectedRooms.has(g.key));

    const container = $("patientCardsGrid");
    if (visibleGroups.length === 0) {
      container.innerHTML = `<div class="empty-state">Không tìm thấy bệnh nhân phù hợp bộ lọc hiện tại.</div>`;
      return;
    }

    container.innerHTML = visibleGroups
      .map((group) => {
        const abnormalInRoom = group.patients.filter((p) => isPatientAbnormal(p.id)).length;
        const nutDueInRoom = group.patients.filter(
          (p) => S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, today).needsAction
        ).length;

        const rowsHtml = group.patients
          .map((p) => {
            const latest = getLatestVital(p.id);
            const evalRes = latest ? S.evaluateVitals(latest.sys, latest.dia, latest.hr, latest.rr, latest.spo2, latest.temp) : null;
            const latestGl = getLatestGlucose(p.id);
            const evalGl = latestGl ? S.evaluateGlucose(latestGl.value, latestGl.unit) : null;
            const nutStatus = S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, today);
            const meds = S.computePatientMedications(state.db.medEvents, p.id);
            const bedTxt = getPatientEffectiveBed(p) || "—";
            const isSharedBed = bedTxt.includes(".");
            const extVitals = latest ? formatVitalsExtraInline(latest) : "";
            const rowSev =
              (evalRes && evalRes.severity === "danger") || (evalGl && evalGl.severity === "danger")
                ? "row-danger"
                : (evalRes && evalRes.severity === "warning") || (evalGl && evalGl.severity === "warning")
                ? "row-warning"
                : "";
            const rowClasses = [rowSev, hasRealAllergy(p) ? "row-allergy" : ""].filter(Boolean).join(" ");

            const vitalsCell = latest
              ? `<div class="ward-vitals-line">
                   <strong>${latest.sys}/${latest.dia}</strong> · <span>M ${latest.hr}</span>
                   ${evalRes && evalRes.isAbnormal ? severityBadgeHtml(evalRes) : ""}
                 </div>
                 <div class="ward-sub">${extVitals ? `${esc(extVitals)} · ` : ""}${esc(formatCompactDateTime(latest.date, latest.time, today))}</div>`
              : `<span class="badge badge-neutral">Chưa đo</span>`;

            const glColor =
              evalGl && evalGl.severity === "danger"
                ? "var(--danger)"
                : evalGl && evalGl.severity === "warning"
                ? "var(--warning)"
                : "var(--text)";
            const glCell = latestGl
              ? `<span class="mobile-inline-label">ĐM:</span> <strong style="color:${glColor};">${evalGl.mmol}</strong>
                 <div class="ward-sub">${esc(formatCompactDateTime(latestGl.date, latestGl.time, today))}</div>`
              : `<span class="ward-sub">—</span>`;

            return `
              <tr class="${rowClasses}">
                <td class="ward-cell-bed" style="width:46px;"><span class="bed-pill${isSharedBed ? " bed-shared" : ""}"${isSharedBed ? ` title="Nằm ghép giường ${esc(bedTxt.split(".")[0])}"` : ""}>${esc(bedTxt)}</span></td>
                <td class="ward-cell-patient" style="min-width:142px;">
                  <div class="ward-patient-name" data-open-patient="${esc(p.id)}">${patientPrefixBadgesHtml(p)}${esc(p.name)}</div>
                  <div class="ward-sub">${genderBadgeHtml(p.gender, false)}${p.birthYear ? `<span>${esc(getAgeDisplay(p.birthYear))}</span>` : ""}</div>
                  ${patientStayBadgeHtml(p, today)}
                </td>
                <td class="ward-cell-diag" style="min-width:145px;">
                  <div class="ward-diag-line">${p.diagnosis ? `<strong>${esc(p.diagnosis)}</strong>` : `<span class="muted">—</span>`}</div>
                  ${p.secondaryDiagnosis ? `<div class="ward-diag-sub">${esc(p.secondaryDiagnosis)}</div>` : ""}
                </td>
                <td class="ward-cell-vitals${latest ? "" : " ward-vitals-empty"}" style="min-width:165px;">${vitalsCell}</td>
                <td class="ward-cell-glucose${latestGl ? "" : " ward-cell-empty"}" style="width:68px;">${glCell}</td>
                <td class="ward-cell-meta" style="min-width:130px;">
                  <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                    ${meds.active.length > 0 ? `<span class="badge badge-neutral">${meds.active.length} thuốc</span>` : ""}
                    ${nutritionBadgeHtml(nutStatus)}
                    ${p.plannedDischargeDate ? `<span class="badge badge-warning">RV ${formatShortDateVN(p.plannedDischargeDate)}</span>` : ""}
                  </div>
                </td>
                <td class="ward-cell-actions" style="width:330px;">
                  <div class="ward-actions">
                    <div class="ward-action-group">
                      <button class="btn btn-xs btn-act-round" data-start-round="${esc(p.id)}" title="Đi buồng & ghi y lệnh">Đi buồng</button>
                      <button class="btn btn-xs btn-act-detail" data-open-patient="${esc(p.id)}">Chi tiết</button>
                    </div>
                    <div class="ward-action-group">
                      <button class="btn btn-xs btn-act-vitals" data-quick-vitals="${esc(p.id)}" title="Ghi DHST">DHST</button>
                      <button class="btn btn-xs btn-act-glucose" data-quick-glucose="${esc(p.id)}" title="Ghi đường máu">ĐM</button>
                      <button class="btn btn-xs btn-act-nutrition" data-quick-nutrition="${esc(p.id)}" title="Đánh giá dinh dưỡng">DD</button>
                    </div>
                    <span class="ward-action-divider" aria-hidden="true"></span>
                    <button class="btn btn-xs btn-act-discharge" data-discharge-patient="${esc(p.id)}" title="Bệnh nhân ra viện — xóa khỏi buồng">Ra viện</button>
                  </div>
                </td>
              </tr>
            `;
          })
          .join("");

        const roomCfg = getRoomConfig(group.rawValue || group.key);
        const tierCls = group.isUnassigned ? "room-tier-unassigned" : roomCfg ? `room-tier-${roomCfg.tier}` : "room-tier-standard";
        const tierBadgeHtml =
          roomCfg && roomCfg.tier !== "standard"
            ? `<span class="room-tier-badge tier-${roomCfg.tier}">${esc(roomCfg.tierLabel)}</span>`
            : "";
        const capText = roomCfg ? `${group.patients.length}/${roomCfg.beds.length}` : `${group.patients.length} BN`;

        return `
          <div class="room-section ${tierCls}">
            <div class="room-header ${group.isUnassigned ? "room-unassigned" : ""}">
              <div class="room-header-left">
                <span class="room-title">${esc(group.label)}</span>
                ${tierBadgeHtml}
                <span class="pill-count">${capText}</span>
                ${abnormalInRoom > 0 ? `<span class="badge badge-danger">${abnormalInRoom} bất thường</span>` : ""}
                ${nutDueInRoom > 0 ? `<span class="badge badge-warning">${nutDueInRoom} hạn DD</span>` : ""}
              </div>
              ${
                group.isUnassigned
                  ? ""
                  : `<button class="btn btn-xs btn-outline" data-add-patient-room="${esc(roomCfg ? roomCfg.room : group.rawValue || group.label)}">+ Thêm BN</button>`
              }
            </div>
            <div class="room-body">
              <div class="ward-table-wrap">
                <table class="ward-table">
                  <thead>
                    <tr>
                      <th>Giường</th>
                      <th>Bệnh nhân</th>
                      <th>Chẩn đoán</th>
                      <th>DHST</th>
                      <th>ĐM</th>
                      <th>Thuốc / DD</th>
                      <th style="text-align:right;">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>${rowsHtml}</tbody>
                </table>
              </div>
            </div>
          </div>
        `;
      })
      .join("");
  }

  // VIEW 3: PATIENT DETAIL
  function renderPatientDetail() {
    const pt = getPatientById(state.selectedPatientId);
    if (!pt) {
      switchView("patients");
      return;
    }

    const today = S.formatDateISO(new Date());
    const allVitals = getPatientVitals(pt.id);
    const allGlucose = getPatientGlucose(pt.id);
    const latest = allVitals[0] || null;
    const latestEval = latest ? S.evaluateVitals(latest.sys, latest.dia, latest.hr, latest.rr, latest.spo2, latest.temp) : null;
    const latestGl = allGlucose[0] || null;
    const latestGlEval = latestGl ? S.evaluateGlucose(latestGl.value, latestGl.unit) : null;
    const medSummary = S.computePatientMedications(state.db.medEvents, pt.id);
    const nutStatus = S.getPatientNutritionStatus(state.db.nutritionLogs, pt.id, today);

    const rb = formatRoomBed(pt);
    $("pageTitle").textContent = `Hồ sơ: ${pt.name}`;
    const detailSubEl = $("pageSubtitle");
    detailSubEl.textContent = `${rb || "Chưa gán phòng/giường"} · ${pt.diagnosis || "Theo dõi điều trị hằng ngày"}`;
    detailSubEl.classList.remove("hidden", "live-clock");

    // Hero Card
    const hasAllergy = pt.allergy && pt.allergy.trim() && !/^không/i.test(pt.allergy.trim());
    const bpTarget = S.getPatientBpTargetVnha2026(pt, state.db.scoreLogs);
    $("patientHeroCard").innerHTML = `
      <div>
        <div class="hero-title">${patientPrefixBadgesHtml(pt)}${esc(pt.name)} ${severityBadgeHtml(latestEval)}</div>
        <div class="hero-meta-row">
          <span><strong>Giường:</strong> ${esc(getPatientEffectiveBed(pt) || "—")}</span>
          <span><strong>Phòng:</strong> ${esc(pt.room || "—")}</span>
          <span><strong>Giới:</strong> ${genderBadgeHtml(pt.gender, true) || "—"}</span>
          <span><strong>Năm sinh:</strong> ${esc(getAgeDisplay(pt.birthYear) || "—")}</span>
          ${pt.admissionDate ? `<span><strong>Vào viện:</strong> ${S.formatDateVN(pt.admissionDate)} (${esc(formatStayDuration(pt.admissionDate, today))})</span>` : ""}
          ${pt.deptAdmissionDate ? `<span><strong>Vào khoa:</strong> ${S.formatDateVN(pt.deptAdmissionDate)} (${esc(formatStayDuration(pt.deptAdmissionDate, today))})</span>` : ""}
        </div>
        <div class="hero-meta-row" style="margin-top:6px;">
          <span><strong>Chẩn đoán chính:</strong> ${esc(pt.diagnosis || "Chưa ghi")}</span>
        </div>
        ${pt.secondaryDiagnosis ? `<div class="hero-meta-row" style="margin-top:4px;"><span><strong>Chẩn đoán phụ:</strong> ${esc(pt.secondaryDiagnosis)}</span></div>` : ""}
        ${pt.plannedDischargeDate ? `<div class="hero-meta-row" style="margin-top:4px;"><span class="badge badge-warning">Kế hoạch ra viện: ${S.formatDateVN(pt.plannedDischargeDate)}${pt.dischargeNote ? ` — ${esc(pt.dischargeNote)}` : ""}</span></div>` : ""}
        ${pt.notes ? `<div class="hero-meta-row" style="margin-top:4px;"><span><strong>Ghi chú:</strong> ${esc(pt.notes)}</span></div>` : ""}
        ${hasAllergy ? `<div class="hero-allergy">Tiền sử dị ứng: ${esc(pt.allergy)}</div>` : `<div class="hero-meta-row" style="margin-top:4px;"><span><strong>Tiền sử dị ứng:</strong> ${esc(pt.allergy || "Không ghi nhận")}</span></div>`}
        <div class="bp-target-row">
          <span class="bp-target-chip" title="${esc(bpTarget.targetDetail)}">Mục tiêu HA (${esc(bpTarget.contextTag)}): <strong>${esc(bpTarget.targetShort)}</strong></span>
          <button type="button" class="bp-target-link" data-open-score-for="vnha_cv_risk" data-score-pt="${esc(pt.id)}">Phân tầng THA</button>
          <button type="button" class="bp-target-link" data-open-score-for="htn_crisis" data-score-pt="${esc(pt.id)}">Xử trí THA cấp</button>
        </div>
      </div>
      <div class="hero-latest-box">
        <div class="hero-stat">
          <div class="vital-box-label">Sinh hiệu gần nhất</div>
          <div class="vital-box-val">${latest ? `${latest.sys}/${latest.dia} · <small>${latest.hr} l/p</small>` : "--/--"}</div>
          <div class="muted">${latest ? `${formatVitalsExtraInline(latest) || `${S.formatDateVN(latest.date)} ${latest.time || ""}`}` : "Chưa đo"}</div>
        </div>
        <div class="hero-stat">
          <div class="vital-box-label">Đường huyết gần nhất</div>
          <div class="vital-box-val">${latestGl ? `${latestGlEval.mmol} <small style="font-size:12px;">mmol/L</small>` : "—"}</div>
          <div class="muted">${latestGl ? `${S.formatDateVN(latestGl.date)} ${latestGl.time || ""}` : "Chưa thử"}</div>
        </div>
        <div class="hero-stat">
          <div class="vital-box-label">Đơn thuốc hiện tại</div>
          <div class="vital-box-val">${medSummary.active.length} <small style="font-size:12px;">thuốc</small></div>
          <div class="muted">Đã thu hồi: ${medSummary.withdrawn.length}</div>
        </div>
      </div>
    `;

    // Patient Rounding History (Y lệnh đã ghi khi đi buồng)
    const ptRounds = (state.db.roundLogs || [])
      .filter((r) => r.patientId === pt.id)
      .slice()
      .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`));
    const ptRoundsEl = $("patientRoundHistoryList");
    if (ptRounds.length === 0) {
      ptRoundsEl.innerHTML = `<div class="empty-state">Chưa có lượt đi buồng nào cho bệnh nhân này. Bấm <strong>“Khám đi buồng”</strong> để ghi nhận 7 mục y lệnh.</div>`;
    } else {
      ptRoundsEl.innerHTML = ptRounds.map((r) => renderRoundOrderCardHtml(r, false)).join("");
    }

    // Charts filtered by range
    let chartVitals = allVitals;
    let chartGlucose = allGlucose;
    if (state.chartDays !== "all") {
      const cutoff = S.daysAgoISO(Number(state.chartDays) - 1);
      chartVitals = allVitals.filter((v) => v.date >= cutoff);
      chartGlucose = allGlucose.filter((g) => g.date >= cutoff);
    }
    C.renderBloodPressureChart($("bpChartContainer"), chartVitals);
    C.renderHeartRateChart($("hrChartContainer"), chartVitals);
    C.renderGlucoseChart($("glucoseChartContainer"), chartGlucose);

    // Nutrition Summary + History
    const nutBox = $("patientNutritionSummary");
    nutBox.className = `nutrition-summary-box state-${nutStatus.reminderState}`;
    if (!nutStatus.hasAssessment) {
      nutBox.innerHTML = `
        <div>
          <strong>Bệnh nhân chưa có bản ghi đánh giá dinh dưỡng.</strong>
          <div class="muted">Hãy ghi nhận điểm đánh giá (0–6) để hệ thống tự động đặt lịch nhắc sau 7 / 5 / 3 ngày.</div>
        </div>
        <button class="btn btn-sm btn-primary" data-quick-nutrition="${esc(pt.id)}">Đánh giá ngay</button>
      `;
    } else {
      nutBox.innerHTML = `
        <div>
          <div><strong>Lần đánh giá gần nhất (${S.formatDateVN(nutStatus.latest.date)}):</strong> ${nutStatus.latest.score} điểm — <strong>${esc(nutStatus.evalInfo.level)}</strong></div>
          <div class="muted" style="margin-top:3px;">Quy tắc: ${esc(nutStatus.evalInfo.ruleText)} · <strong>${esc(nutStatus.reminderLabel)}</strong></div>
          ${nutStatus.latest.note ? `<div class="muted" style="margin-top:2px;">Nhận xét: ${esc(nutStatus.latest.note)}</div>` : ""}
        </div>
        <div class="btn-group">
          ${nutritionBadgeHtml(nutStatus)}
          <button class="btn btn-sm btn-primary" data-quick-nutrition="${esc(pt.id)}">Đánh giá lại</button>
        </div>
      `;
    }

    const nutHistEl = $("patientNutritionHistory");
    if (nutStatus.history.length === 0) {
      nutHistEl.innerHTML = "";
    } else {
      nutHistEl.innerHTML = nutStatus.history
        .map((n) => {
          const ev = S.evaluateNutritionScore(n.score);
          const badgeCls = ev.severity === "danger" ? "badge-danger" : ev.severity === "warning" ? "badge-warning" : "badge-normal";
          return `
            <div class="timeline-item">
              <div>
                <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                  <strong>${S.formatDateVN(n.date)}</strong>
                  <span class="badge ${badgeCls}">${n.score} điểm — ${esc(ev.shortLevel)}</span>
                  <span class="muted">Hẹn đánh giá lại: <strong>${S.formatDateVN(n.nextDueDate || S.addDaysISO(n.date, ev.intervalDays))}</strong> (sau ${ev.intervalDays} ngày)</span>
                </div>
                ${n.note ? `<div class="med-meta">${esc(n.note)}</div>` : ""}
              </div>
              <button class="icon-btn" title="Xóa bản ghi đánh giá dinh dưỡng này" data-delete-nutrition="${esc(n.id)}">✕</button>
            </div>
          `;
        })
        .join("");
    }

    // Patient Clinical Score History
    const ptScores = (state.db.scoreLogs || [])
      .filter((s) => s.patientId === pt.id)
      .slice()
      .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`));
    const ptScoresEl = $("patientScoreHistoryList");
    if (ptScores.length === 0) {
      ptScoresEl.innerHTML = `<div class="empty-state">Chưa có kết quả thang điểm nào được lưu cho bệnh nhân này.</div>`;
    } else {
      ptScoresEl.innerHTML = ptScores.map((sc) => renderScoreLogItemHtml(sc, false)).join("");
    }

    // Active Medications (auto-synthesized)
    $("activeMedCount").textContent = `${medSummary.active.length} thuốc`;
    const activeEl = $("activeMedsList");
    if (medSummary.active.length === 0) {
      activeEl.innerHTML = `<div class="empty-state">Bệnh nhân hiện chưa có thuốc đang sử dụng. Nhấn <strong>“Thêm thuốc mới”</strong> để bổ sung.</div>`;
    } else {
      activeEl.innerHTML = medSummary.active
        .map(
          (m) => `
          <div class="med-item">
            <div>
              <div class="med-name">${esc(m.medName)} ${m.source ? `<span class="badge badge-info" style="margin-left:4px;">${esc(m.source)}</span>` : ""}</div>
              ${m.dosage ? `<div class="med-dosage">${esc(m.dosage)}</div>` : ""}
              <div class="med-meta">Bắt đầu: ${S.formatDateVN(m.addedDate)}${m.reason ? ` · <strong>Lý do:</strong> ${esc(m.reason)}` : ""}</div>
              ${m.note ? `<div class="med-meta">Ghi chú: ${esc(m.note)}</div>` : ""}
            </div>
            <button class="btn btn-sm btn-danger-outline" data-withdraw-drug="${esc(m.medName)}">− Thu hồi</button>
          </div>
        `
        )
        .join("");
    }

    // Medication History (ADD + WITHDRAW)
    const histEl = $("medEventsList");
    if (medSummary.history.length === 0) {
      histEl.innerHTML = `<div class="empty-state">Chưa có lịch sử thêm hoặc thu hồi thuốc.</div>`;
    } else {
      histEl.innerHTML = medSummary.history
        .map((ev) => {
          const isAdd = ev.action === "ADD";
          return `
            <div class="timeline-item type-${ev.action}">
              <div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                  <span class="badge ${isAdd ? "badge-normal" : "badge-danger"}">${isAdd ? "+ Thêm thuốc" : "− Thu hồi"}</span>
                  <strong>${esc(ev.medName)}</strong>
                  ${ev.source ? `<span class="badge badge-info">${esc(ev.source)}</span>` : ""}
                </div>
                ${ev.dosage ? `<div class="med-dosage">${esc(ev.dosage)}</div>` : ""}
                <div class="med-meta">${S.formatDateVN(ev.date)} ${ev.time || ""}${ev.reason ? ` · <strong>Lý do:</strong> ${esc(ev.reason)}` : ""}</div>
                ${ev.note ? `<div class="med-meta">Ghi chú: ${esc(ev.note)}</div>` : ""}
              </div>
              <div class="row-inline-actions">
                <button type="button" class="btn btn-xs btn-outline" data-edit-med-event="${esc(ev.id)}" title="Sửa bản ghi thuốc này">Sửa</button>
                <button class="icon-btn" title="Xóa bản ghi thuốc này" data-delete-med-event="${esc(ev.id)}">✕</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // Glucose History Table
    const glBody = $("glucoseTableBody");
    if (allGlucose.length === 0) {
      glBody.innerHTML = `<tr><td colspan="7"><div class="empty-state">Chưa có kết quả đường huyết mao mạch nào. Nhấn <strong>“Nhập đường huyết”</strong> để ghi nhận.</div></td></tr>`;
    } else {
      glBody.innerHTML = allGlucose
        .map((g) => {
          const ev = S.evaluateGlucose(g.value, g.unit);
          const valStr = g.unit === "mg/dL" ? `<strong>${g.value} mg/dL</strong> <span class="muted">(${ev.mmol} mmol/L)</span>` : `<strong>${ev.mmol} mmol/L</strong>`;
          return `
            <tr>
              <td><strong>${S.formatDateVN(g.date)}</strong> ${esc(g.time || "")}</td>
              <td><span class="badge badge-neutral">${esc(g.slot || "Bất kỳ")}</span></td>
              <td>${valStr}</td>
              <td>${severityBadgeHtml(ev)}</td>
              <td>${txBadgeHtml(g)}</td>
              <td>${esc(g.note || "—")}</td>
              <td class="col-actions">
                <div class="row-inline-actions">
                  <button type="button" class="btn btn-xs btn-outline" data-edit-glucose="${esc(g.id)}" title="Sửa kết quả đường máu này">Sửa</button>
                  <button class="icon-btn" title="Xóa kết quả đường máu này" data-delete-glucose="${esc(g.id)}">✕</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");
    }

    // Vitals History Table
    const tbody = $("vitalsTableBody");
    if (allVitals.length === 0) {
      tbody.innerHTML = `<tr><td colspan="10"><div class="empty-state">Chưa có lần đo sinh hiệu nào.</div></td></tr>`;
    } else {
      tbody.innerHTML = allVitals
        .map((v) => {
          const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
          return `
            <tr>
              <td><strong>${S.formatDateVN(v.date)}</strong> ${esc(v.time || "")}</td>
              <td>${esc(v.session || S.guessSession(v.time))}</td>
              <td><strong>${v.sys}/${v.dia}</strong> mmHg</td>
              <td><strong>${v.hr}</strong> l/p</td>
              <td>${v.rr != null && v.rr !== "" ? `<strong>${v.rr}</strong> l/p` : "—"}</td>
              <td>${v.spo2 != null && v.spo2 !== "" ? `<strong>${v.spo2}%</strong>` : "—"}</td>
              <td>${v.temp != null && v.temp !== "" ? `<strong>${v.temp}°C</strong>` : "—"}</td>
              <td>${severityBadgeHtml(ev)}</td>
              <td>${esc(v.note || "—")}</td>
              <td class="col-actions">
                <div class="row-inline-actions">
                  <button type="button" class="btn btn-xs btn-outline" data-edit-vital="${esc(v.id)}" title="Sửa lần đo sinh hiệu này">Sửa</button>
                  <button class="icon-btn" title="Xóa lần đo này" data-delete-vital="${esc(v.id)}">✕</button>
                </div>
              </td>
            </tr>
          `;
        })
        .join("");
    }
  }

  // VIEW 3.5: DAILY ROUNDS & HIS ORDERS
  function getPatientsSortedByWard() {
    return state.db.patients.slice().sort((a, b) => {
      const ra = normalizeRoomGroup(a.room);
      const rb = normalizeRoomGroup(b.room);
      if (ra.key === "__unassigned__" && rb.key !== "__unassigned__") return 1;
      if (ra.key !== "__unassigned__" && rb.key === "__unassigned__") return -1;
      const rCmp = ra.key.localeCompare(rb.key, "vi", { numeric: true, sensitivity: "base" });
      if (rCmp !== 0) return rCmp;
      const bCmp = comparePatientBeds(a, b);
      if (bCmp !== 0) return bCmp;
      return a.name.localeCompare(b.name, "vi");
    });
  }

  function splitOrderTokens(str) {
    return String(str || "")
      .split(/[,;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function renderRoundOrderCardHtml(r, showPatientHeader) {
    const pt = getPatientById(r.patientId);
    const rb = pt ? formatRoomBed(pt) : "";
    const blocks = [];
    const headerTags = [];

    const hasNote = roundHasClinicalNote(r);
    const hasVitalsNums = Boolean(
      r.vitals && (r.vitals.sys || r.vitals.dia || r.vitals.hr || r.vitals.rr || r.vitals.spo2 || r.vitals.temp)
    );

    if (hasNote) {
      headerTags.push(`<span class="round-h-tag rtag-note">Diễn biến mới</span>`);
    }

    if (hasVitalsNums || hasNote) {
      const parts = [];
      if (r.vitals.sys && r.vitals.dia) parts.push(`HA ${r.vitals.sys}/${r.vitals.dia} mmHg`);
      if (r.vitals.hr) parts.push(`Mạch ${r.vitals.hr} l/p`);
      if (r.vitals.rr) parts.push(`NT ${r.vitals.rr} l/p`);
      if (r.vitals.spo2) parts.push(`SpO2 ${r.vitals.spo2}%`);
      if (r.vitals.temp) parts.push(`t° ${r.vitals.temp}°C`);
      blocks.push(`
        <div class="round-order-block ${hasNote ? "block-note" : "block-vitals"}">
          <div class="round-order-block-title">DHST${hasNote ? " &amp; Diễn biến" : ""}</div>
          ${parts.length ? `<div class="round-vitals-summary"><strong>${esc(parts.join(" · "))}</strong></div>` : ""}
          ${
            hasNote
              ? `<div class="round-note-callout">
                   <span class="round-note-label">Diễn biến:</span>
                   <div class="round-note-text">${esc(r.vitals.note.trim())}</div>
                 </div>`
              : ""
          }
        </div>
      `);
    }

    if (r.addedDiagnosis && String(r.addedDiagnosis.text || "").trim()) {
      const tgt = r.addedDiagnosis.target === "primary" ? "CĐ chính" : "CĐ phụ";
      headerTags.push(`<span class="round-h-tag rtag-diag">Chẩn đoán</span>`);
      blocks.push(`
        <div class="round-order-block block-diag">
          <div class="round-order-block-title">Chẩn đoán (${tgt})</div>
          <div class="round-order-strong">${esc(r.addedDiagnosis.text)}</div>
        </div>
      `);
    }

    if (Array.isArray(r.addedMeds) && r.addedMeds.length > 0) {
      headerTags.push(`<span class="round-h-tag rtag-add">+ Thuốc (${r.addedMeds.length})</span>`);
      const lines = r.addedMeds
        .map((m) => {
          const dStr = formatShortDatesList(m.dates);
          return `<div class="round-med-line"><span class="round-bullet bullet-add">+</span> <strong class="round-med-name">${esc(m.medName)}</strong>${m.dosage ? ` <span class="round-qty-pill">${esc(m.dosage)}</span>` : ""}${m.source ? ` <span class="badge badge-info">${esc(m.source)}</span>` : ""}${dStr ? ` <span class="badge badge-neutral">${esc(dStr)}</span>` : ""}${m.reason ? ` <span class="round-reason">· ${esc(m.reason)}</span>` : ""}</div>`;
        })
        .join("");
      blocks.push(`
        <div class="round-order-block block-add">
          <div class="round-order-block-title">+ Thêm thuốc (${r.addedMeds.length})</div>
          <div class="round-med-lines">${lines}</div>
        </div>
      `);
    }

    if (Array.isArray(r.removedMeds) && r.removedMeds.length > 0) {
      headerTags.push(`<span class="round-h-tag rtag-remove">− Thu hồi (${r.removedMeds.length})</span>`);
      const lines = r.removedMeds
        .map((m) => {
          const dStr = formatShortDatesList(m.dates);
          return `<div class="round-med-line"><span class="round-bullet bullet-rem">−</span> <strong class="round-med-name">${esc(m.medName)}</strong>${m.quantity ? ` <span class="round-qty-pill qty-rem">${esc(m.quantity)}</span>` : ""}${dStr ? ` <span class="badge badge-neutral">${esc(dStr)}</span>` : ""}${m.reason ? ` <span class="round-reason">· ${esc(m.reason)}</span>` : ""}</div>`;
        })
        .join("");
      blocks.push(`
        <div class="round-order-block block-remove">
          <div class="round-order-block-title">− Thu hồi (${r.removedMeds.length})</div>
          <div class="round-med-lines">${lines}</div>
        </div>
      `);
    }

    const labTokens = Array.isArray(r.labs) ? r.labs : splitOrderTokens(r.labs);
    if (labTokens.length > 0) {
      headerTags.push(`<span class="round-h-tag rtag-lab">XN - CLS (${labTokens.length})</span>`);
      const chipsHtml = labTokens.map((t) => `<span class="round-order-chip chip-lab">${esc(t)}</span>`).join("");
      blocks.push(`
        <div class="round-order-block block-labs">
          <div class="round-order-block-title">XN - CLS${r.labsDate ? ` · <span class="round-date-highlight">${formatShortDateVN(r.labsDate)}</span>` : ""}</div>
          <div class="round-order-chips">${chipsHtml}</div>
        </div>
      `);
    }

    const consultTokens = splitOrderTokens(r.consult);
    if (consultTokens.length > 0) {
      headerTags.push(`<span class="round-h-tag rtag-consult">Hội chẩn</span>`);
      const chipsHtml = consultTokens.map((t) => `<span class="round-order-chip chip-consult">${esc(t)}</span>`).join("");
      blocks.push(`
        <div class="round-order-block block-consult">
          <div class="round-order-block-title">Hội chẩn</div>
          <div class="round-order-chips">${chipsHtml}</div>
        </div>
      `);
    }

    if (r.dischargePlan && r.dischargePlan.planned) {
      headerTags.push(`<span class="round-h-tag rtag-discharge">Kế hoạch RV</span>`);
      blocks.push(`
        <div class="round-order-block block-discharge">
          <div class="round-order-block-title">Kế hoạch ra viện</div>
          <div class="round-order-strong">Dự kiến: ${r.dischargePlan.date ? formatShortDateVN(r.dischargePlan.date) : "Chưa chọn ngày"}</div>
          ${r.dischargePlan.note ? `<div class="round-reason" style="margin-top:3px;">${esc(r.dischargePlan.note)}</div>` : ""}
        </div>
      `);
    }

    const tagsStrip = headerTags.length ? `<div class="round-summary-tags">${headerTags.join("")}</div>` : "";
    const rbCompact = pt ? formatRoomBedCompact(pt) : "";
    const headerLeft = showPatientHeader
      ? `<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
           <strong style="font-size:15px;cursor:pointer;" data-open-patient="${esc(r.patientId)}">${patientPrefixBadgesHtml(pt)}${esc(pt ? pt.name : "Đã xóa")}</strong>
           ${rbCompact ? `<span class="bed-pill">${esc(rbCompact)}</span>` : ""}
           <span class="muted">${esc(r.time || formatShortDateVN(r.date))}</span>
           ${tagsStrip}
         </div>`
      : `<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
           <strong>${formatShortDateVN(r.date)} ${esc(r.time || "")}</strong>
           ${tagsStrip}
         </div>`;

    return `
      <div class="round-order-card${r.hisEntered ? " his-entered" : ""}${hasNote && !r.hisEntered ? " has-clinical-note" : ""}">
        <div class="round-order-head">
          ${headerLeft}
          <div class="btn-group">
            <button type="button" class="task-status-btn ${r.hisEntered ? "is-done" : ""}" data-toggle-round-his="${esc(r.id)}" title="Đánh dấu đã nhập y lệnh lên HIS">${r.hisEntered ? "✓ Đã HIS" : "Chưa HIS"}</button>
            <button type="button" class="btn btn-xs btn-secondary" data-edit-round="${esc(r.id)}">Sửa</button>
            <button type="button" class="btn btn-xs btn-outline" data-copy-round="${esc(r.id)}">Copy</button>
            ${showPatientHeader && pt ? `<button type="button" class="btn btn-xs btn-outline" data-start-round="${esc(pt.id)}">+ Khám</button>` : ""}
            <button type="button" class="icon-btn" title="Xóa" data-delete-round="${esc(r.id)}">✕</button>
          </div>
        </div>
        <div class="round-order-body">
          ${blocks.length ? blocks.join("") : `<div class="muted">Không có nội dung chi tiết.</div>`}
        </div>
      </div>
    `;
  }

  function roundHasClinicalNote(r) {
    return Boolean(r && r.vitals && String(r.vitals.note || "").trim());
  }

  function roundHasAdditionalOrders(r) {
    if (!r) return false;
    const hasDiag = Boolean(r.addedDiagnosis && String(r.addedDiagnosis.text || "").trim());
    const hasAddMeds = Array.isArray(r.addedMeds) && r.addedMeds.length > 0;
    const hasRemMeds = Array.isArray(r.removedMeds) && r.removedMeds.length > 0;
    const hasLabs = Array.isArray(r.labs)
      ? r.labs.length > 0
      : Boolean(r.labs && String(r.labs).trim());
    const hasConsult = Boolean(r.consult && String(r.consult).trim());
    const hasDischarge = Boolean(r.dischargePlan && r.dischargePlan.planned);
    return hasDiag || hasAddMeds || hasRemMeds || hasLabs || hasConsult || hasDischarge;
  }

  function roundIsActionable(r) {
    return roundHasAdditionalOrders(r) || roundHasClinicalNote(r);
  }

  function getRoundSortTier(r) {
    if (r.hisEntered) {
      if (roundHasAdditionalOrders(r)) return 3;
      if (roundHasClinicalNote(r)) return 4;
      return 5;
    }
    if (roundHasAdditionalOrders(r)) return 0;
    if (roundHasClinicalNote(r)) return 1;
    return 2;
  }

  function getRoundsForDate(dateStr, hisFilter) {
    const list = (state.db.roundLogs || []).filter((r) => r.date === dateStr);
    const filtered =
      hisFilter === "actionable"
        ? list.filter((r) => roundIsActionable(r))
        : hisFilter === "pending"
        ? list.filter((r) => !r.hisEntered && roundIsActionable(r))
        : hisFilter === "entered"
        ? list.filter((r) => r.hisEntered && roundIsActionable(r))
        : list;

    return filtered.slice().sort((a, b) => {
      const tierCmp = getRoundSortTier(a) - getRoundSortTier(b);
      if (tierCmp !== 0) return tierCmp;
      const pa = getPatientById(a.patientId);
      const pb = getPatientById(b.patientId);
      const ra = pa ? normalizeRoomGroup(pa.room).key : "zzzz";
      const rb = pb ? normalizeRoomGroup(pb.room).key : "zzzz";
      const rCmp = ra.localeCompare(rb, "vi", { numeric: true, sensitivity: "base" });
      if (rCmp !== 0) return rCmp;
      if (pa && pb) {
        const bCmp = comparePatientBeds(pa, pb);
        if (bCmp !== 0) return bCmp;
      }
      return (b.time || "").localeCompare(a.time || "");
    });
  }

  function renderRoundsView() {
    const dateStr = state.roundsDate;
    $("roundsDateInput").value = dateStr;

    const allDay = getRoundsForDate(dateStr, "all");
    const uniquePts = new Set(allDay.map((r) => r.patientId)).size;
    const actionableAll = allDay.filter((r) => roundIsActionable(r));
    const pendingActionable = actionableAll.filter((r) => !r.hisEntered).length;
    const enteredActionable = actionableAll.filter((r) => r.hisEntered).length;
    const vitalsOnlyCount = allDay.length - actionableAll.length;

    $("roundsSummaryStats").innerHTML = `<strong>${formatShortDateVN(dateStr)}</strong> · Khám <strong>${uniquePts}/${state.db.patients.length}</strong> · Y lệnh: <strong style="color:var(--primary);">${actionableAll.length}</strong> (Chưa HIS: <strong style="color:${pendingActionable > 0 ? "var(--danger)" : "var(--success)"};">${pendingActionable}</strong> · Đã HIS: <strong style="color:var(--success);">${enteredActionable}</strong>)${vitalsOnlyCount > 0 ? ` · <span class="muted">Ẩn ${vitalsOnlyCount} ca chỉ DHST</span>` : ""}`;

    $("roundsHisFilter").querySelectorAll(".pill").forEach((p) => {
      p.classList.toggle("active", p.dataset.hisFilter === state.roundsHisFilter);
    });

    const visible = getRoundsForDate(dateStr, state.roundsHisFilter);
    const listEl = $("roundsOrdersList");
    if (visible.length === 0) {
      const emptyMsg =
        state.roundsHisFilter === "actionable" && vitalsOnlyCount > 0
          ? `Ngày ${S.formatDateVN(dateStr)} chưa có bệnh nhân nào phát sinh y lệnh thêm hoặc diễn biến mới (đã ẩn ${vitalsOnlyCount} ca chỉ ghi DHST — chọn <strong>“Tất cả lượt khám”</strong> nếu muốn xem).`
          : `Chưa có y lệnh đi buồng nào phù hợp cho ngày ${S.formatDateVN(dateStr)}. Bấm <strong>“+ Đi buồng bệnh nhân”</strong> để bắt đầu ghi nhận.`;
      listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
      return;
    }

    const groups = [
      {
        key: "pending_orders",
        title: "Có y lệnh phát sinh — Chưa nhập HIS",
        cls: "group-orders",
        items: visible.filter((r) => !r.hisEntered && roundHasAdditionalOrders(r)),
      },
      {
        key: "pending_notes",
        title: "Có diễn biến / triệu chứng / ghi chú mới",
        cls: "group-notes",
        items: visible.filter((r) => !r.hisEntered && !roundHasAdditionalOrders(r) && roundHasClinicalNote(r)),
      },
      {
        key: "pending_vitals",
        title: "Chỉ ghi DHST — Không có y lệnh phát sinh",
        cls: "group-vitals",
        items: visible.filter((r) => !r.hisEntered && !roundIsActionable(r)),
      },
      {
        key: "entered_his",
        title: "Đã nhập HIS",
        cls: "group-entered",
        items: visible.filter((r) => r.hisEntered),
      },
    ].filter((g) => g.items.length > 0);

    if (groups.length <= 1) {
      listEl.innerHTML = visible.map((r) => renderRoundOrderCardHtml(r, true)).join("");
    } else {
      listEl.innerHTML = groups
        .map(
          (g) => `
            <div class="rounds-group-divider ${g.cls}">
              <span>${g.title}</span>
              <span class="rounds-group-count">${g.items.length}</span>
            </div>
            ${g.items.map((r) => renderRoundOrderCardHtml(r, true)).join("")}
          `
        )
        .join("");
    }
  }

  function formatRoundAsPlainText(r) {
    const pt = getPatientById(r.patientId);
    const rb = pt ? formatRoomBed(pt) : "";
    const lines = [];
    lines.push(`=== ${pt ? pt.name : "Bệnh nhân"}${rb ? ` (${rb})` : ""} — ${S.formatDateVN(r.date)} ${r.time || ""} ===`);
    if (r.vitals && (r.vitals.sys || r.vitals.hr || r.vitals.rr || r.vitals.spo2 || r.vitals.temp || r.vitals.note)) {
      const vp = [];
      if (r.vitals.sys && r.vitals.dia) vp.push(`HA ${r.vitals.sys}/${r.vitals.dia} mmHg`);
      if (r.vitals.hr) vp.push(`Mạch ${r.vitals.hr} l/p`);
      if (r.vitals.rr) vp.push(`NT ${r.vitals.rr} l/p`);
      if (r.vitals.spo2) vp.push(`SpO2 ${r.vitals.spo2}%`);
      if (r.vitals.temp) vp.push(`t° ${r.vitals.temp}°C`);
      lines.push(`1. DHST: ${vp.join(", ")}${r.vitals.note ? ` — ${r.vitals.note}` : ""}`);
    }
    if (r.addedDiagnosis && r.addedDiagnosis.text) {
      const tgt = r.addedDiagnosis.target === "primary" ? "CĐ chính" : "CĐ phụ";
      lines.push(`2. Thêm chẩn đoán (${tgt}): ${r.addedDiagnosis.text}`);
    }
    if (Array.isArray(r.addedMeds) && r.addedMeds.length > 0) {
      lines.push(`3. Thêm thuốc:`);
      for (const m of r.addedMeds) {
        const dStr = formatShortDatesList(m.dates);
        lines.push(`   + ${m.medName}${m.dosage ? ` (${m.dosage})` : ""}${m.source ? ` [${m.source}]` : ""}${dStr ? ` [Ngày: ${dStr}]` : ""}${m.reason ? ` — Lý do: ${m.reason}` : ""}`);
      }
    }
    if (Array.isArray(r.removedMeds) && r.removedMeds.length > 0) {
      lines.push(`4. Thu hồi:`);
      for (const m of r.removedMeds) {
        const dStr = formatShortDatesList(m.dates);
        lines.push(`   - ${m.medName}${m.quantity ? ` (SL: ${m.quantity})` : ""}${dStr ? ` [Ngày: ${dStr}]` : ""}${m.reason ? ` — Lý do: ${m.reason}` : ""}`);
      }
    }
    if (r.labs && r.labs.trim()) lines.push(`5. Thêm Xét nghiệm - CLS${r.labsDate ? ` (Ngày ${S.formatDateVN(r.labsDate)})` : ""}: ${r.labs.trim()}`);
    if (r.consult && r.consult.trim()) lines.push(`6. Hội chẩn: ${r.consult.trim()}`);
    if (r.dischargePlan && r.dischargePlan.planned) {
      lines.push(`7. Kế hoạch ra viện: Ngày ${r.dischargePlan.date ? S.formatDateVN(r.dischargePlan.date) : "Chưa chọn"}${r.dischargePlan.note ? ` — ${r.dischargePlan.note}` : ""}`);
    }
    return lines.join("\n");
  }

  function copyTextToClipboard(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(successMsg),
        () => fallbackCopy(text, successMsg)
      );
    } else {
      fallbackCopy(text, successMsg);
    }
  }

  function fallbackCopy(text, successMsg) {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      showToast(successMsg);
    } catch (_) {
      alert("Không thể copy tự động. Hãy sao chép từ file xuất ra.");
    } finally {
      document.body.removeChild(ta);
    }
  }

  function buildRoundsExportHtml(rounds, forWordDoc) {
    const dateStr = state.roundsDate;
    const shiftAuthor = localStorage.getItem(SHIFT_AUTHOR_KEY) || "Bác sĩ điều trị";
    const rowsHtml = rounds
      .map((r, idx) => {
        const pt = getPatientById(r.patientId);
        const rb = pt ? formatRoomBed(pt) : "—";
        const vp = [];
        if (r.vitals) {
          if (r.vitals.sys && r.vitals.dia) vp.push(`HA ${r.vitals.sys}/${r.vitals.dia}`);
          if (r.vitals.hr) vp.push(`M ${r.vitals.hr}`);
          if (r.vitals.rr) vp.push(`NT ${r.vitals.rr}`);
          if (r.vitals.spo2) vp.push(`SpO2 ${r.vitals.spo2}%`);
          if (r.vitals.temp) vp.push(`${r.vitals.temp}°C`);
        }
        const vitalsStr = `${vp.join(", ")}${r.vitals && r.vitals.note ? `<br/><small>${esc(r.vitals.note)}</small>` : ""}` || "—";
        const diagStr = r.addedDiagnosis && r.addedDiagnosis.text ? esc(r.addedDiagnosis.text) : "—";
        const addStr =
          Array.isArray(r.addedMeds) && r.addedMeds.length
            ? r.addedMeds
                .map((m) => {
                  const dStr = formatShortDatesList(m.dates);
                  return `+ <strong>${esc(m.medName)}</strong>${m.dosage ? ` (${esc(m.dosage)})` : ""}${m.source ? ` [${esc(m.source)}]` : ""}${dStr ? ` [Ngày: ${esc(dStr)}]` : ""}${m.reason ? ` - ${esc(m.reason)}` : ""}`;
                })
                .join("<br/>")
            : "—";
        const remStr =
          Array.isArray(r.removedMeds) && r.removedMeds.length
            ? r.removedMeds
                .map((m) => {
                  const dStr = formatShortDatesList(m.dates);
                  return `− <strong>${esc(m.medName)}</strong>${m.quantity ? ` (${esc(m.quantity)})` : ""}${dStr ? ` [Ngày: ${esc(dStr)}]` : ""}${m.reason ? ` — ${esc(m.reason)}` : ""}`;
                })
                .join("<br/>")
            : "—";
        const labsConsult = [];
        if (r.labs && r.labs.trim()) labsConsult.push(`<strong>XN/CLS${r.labsDate ? ` (${S.formatDateVN(r.labsDate)})` : ""}:</strong> ${esc(r.labs)}`);
        if (r.consult && r.consult.trim()) labsConsult.push(`<strong>Hội chẩn:</strong> ${esc(r.consult)}`);
        const rvStr =
          r.dischargePlan && r.dischargePlan.planned
            ? `<strong>${r.dischargePlan.date ? S.formatDateVN(r.dischargePlan.date) : "Dự kiến"}</strong>${r.dischargePlan.note ? `<br/><small>${esc(r.dischargePlan.note)}</small>` : ""}`
            : "—";

        return `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td><strong>${esc(pt ? pt.name : "—")}</strong><br/><small>${esc(rb)} · ${esc(r.time || "")}</small></td>
          <td>${vitalsStr}</td>
          <td>${diagStr}</td>
          <td>${addStr}</td>
          <td>${remStr}</td>
          <td>${labsConsult.join("<br/>") || "—"}</td>
          <td>${rvStr}</td>
          <td style="text-align:center;">${r.hisEntered ? "☑" : "☐"}</td>
        </tr>`;
      })
      .join("");

    if (forWordDoc) {
      return `
        <h1>Bảng Tổng Hợp Y Lệnh Đi Buồng (Nhập Phần Mềm Bệnh Viện)</h1>
        <div class="meta">Ngày đi buồng: <strong>${S.formatDateVN(dateStr)}</strong> &nbsp;|&nbsp; Bác sĩ: <strong>${esc(shiftAuthor)}</strong> &nbsp;|&nbsp; Tổng số lượt: <strong>${rounds.length}</strong></div>
        <table>
          <thead>
            <tr>
              <th style="width:28px;">STT</th>
              <th style="width:115px;">Bệnh nhân / Phòng</th>
              <th style="width:115px;">1. DHST</th>
              <th style="width:95px;">2. Thêm CĐ</th>
              <th>3. Thêm thuốc</th>
              <th>4. Thu hồi</th>
              <th>5-6. XN/CLS &amp; Hội chẩn</th>
              <th style="width:85px;">7. KH Ra viện</th>
              <th style="width:36px;">HIS</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }

    return `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <div class="print-title">Bảng Tổng Hợp Y Lệnh Đi Buồng</div>
            <div class="print-meta">Ngày: <strong>${S.formatDateVN(dateStr)}</strong> · Tổng cộng: <strong>${rounds.length} lượt khám</strong> · Dùng đối chiếu nhập phần mềm BV (HIS)</div>
          </div>
          <div class="print-meta">In lúc: ${S.formatDateVN(S.formatDateISO(new Date()))} ${S.formatTimeHM(new Date())}</div>
        </div>
        <div class="print-section">
          <table class="print-table">
            <thead>
              <tr>
                <th style="width:26px;">STT</th>
                <th style="width:110px;">Bệnh nhân</th>
                <th style="width:110px;">1. DHST</th>
                <th style="width:90px;">2. Thêm CĐ</th>
                <th>3. Thêm thuốc</th>
                <th>4. Thu hồi</th>
                <th>5-6. XN/CLS &amp; Hội chẩn</th>
                <th style="width:80px;">7. Ra viện</th>
                <th style="width:34px;">HIS</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  function exportRoundsDoc() {
    const rounds = getRoundsForDate(state.roundsDate, state.roundsHisFilter);
    if (rounds.length === 0) {
      showToast("Không có y lệnh đi buồng nào để xuất.");
      return;
    }
    S.downloadDoc(`YLenhDiBuong_${state.roundsDate}.doc`, buildRoundsExportHtml(rounds, true), `Y Lệnh Đi Buồng ${S.formatDateVN(state.roundsDate)}`);
    showToast(`Đã xuất file Y lệnh đi buồng (${rounds.length} lượt) dạng Word (.doc).`);
  }

  function printRoundsSheet() {
    const rounds = getRoundsForDate(state.roundsDate, state.roundsHisFilter);
    if (rounds.length === 0) {
      showToast("Không có y lệnh đi buồng nào để in / lưu PDF.");
      return;
    }
    $("printSheetArea").innerHTML = buildRoundsExportHtml(rounds, false);
    window.print();
  }

  function exportRoundsCsv() {
    const rounds = getRoundsForDate(state.roundsDate, state.roundsHisFilter);
    if (rounds.length === 0) {
      showToast("Không có y lệnh đi buồng nào để xuất CSV.");
      return;
    }
    const headers = ["STT", "Ngày", "Giờ", "Phòng / Giường", "Bệnh nhân", "1. DHST", "2. Thêm chẩn đoán", "3. Thêm thuốc", "4. Thu hồi", "5. Thêm Xét nghiệm - CLS", "6. Hội chẩn", "7. Kế hoạch ra viện", "Đã nhập HIS"];
    const rows = rounds.map((r, idx) => {
      const pt = getPatientById(r.patientId);
      const vp = [];
      if (r.vitals) {
        if (r.vitals.sys && r.vitals.dia) vp.push(`HA ${r.vitals.sys}/${r.vitals.dia}`);
        if (r.vitals.hr) vp.push(`Mạch ${r.vitals.hr}`);
        if (r.vitals.rr) vp.push(`NT ${r.vitals.rr}`);
        if (r.vitals.spo2) vp.push(`SpO2 ${r.vitals.spo2}%`);
        if (r.vitals.temp) vp.push(`${r.vitals.temp}°C`);
        if (r.vitals.note) vp.push(r.vitals.note);
      }
      const addStr = (r.addedMeds || [])
        .map((m) => {
          const dStr = formatShortDatesList(m.dates);
          return `${m.medName}${m.dosage ? ` (${m.dosage})` : ""}${m.source ? ` [${m.source}]` : ""}${dStr ? ` [Ngày: ${dStr}]` : ""}${m.reason ? ` - ${m.reason}` : ""}`;
        })
        .join("; ");
      const remStr = (r.removedMeds || [])
        .map((m) => {
          const dStr = formatShortDatesList(m.dates);
          return `${m.medName}${m.quantity ? ` (SL: ${m.quantity})` : ""}${dStr ? ` [Ngày: ${dStr}]` : ""}${m.reason ? ` - ${m.reason}` : ""}`;
        })
        .join("; ");
      const labsStr = r.labs ? `${r.labsDate ? `[${S.formatDateVN(r.labsDate)}] ` : ""}${r.labs}` : "";
      const rvStr = r.dischargePlan && r.dischargePlan.planned ? `${r.dischargePlan.date || "Dự kiến"}${r.dischargePlan.note ? ` - ${r.dischargePlan.note}` : ""}` : "";
      return [idx + 1, r.date, r.time || "", pt ? formatRoomBed(pt) : "", pt ? pt.name : "—", vp.join(", "), r.addedDiagnosis ? r.addedDiagnosis.text || "" : "", addStr, remStr, labsStr, r.consult || "", rvStr, r.hisEntered ? "Đã nhập" : "Chưa nhập"];
    });
    S.downloadCsv(`YLenhDiBuong_${state.roundsDate}.csv`, headers, rows);
    showToast(`Đã xuất file CSV Y lệnh đi buồng (${rounds.length} lượt).`);
  }

  // ROUNDING MODAL HELPERS
  function buildMultiDateStripHtml(labelText, preselectedDates) {
    const chosen = Array.isArray(preselectedDates) ? preselectedDates.slice().sort() : [];
    const pillsHtml = chosen
      .map((iso) => {
        const parts = String(iso).split("-");
        const shortLbl = parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso;
        return `<button type="button" class="date-pill-btn active" data-remove-med-date="${esc(iso)}" title="Bấm để bỏ ngày này">${esc(shortLbl)} ×</button>`;
      })
      .join("");

    return `
      <div class="round-date-strip">
        <span class="round-date-label">${esc(labelText)}:</span>
        <input type="date" class="round-extra-date-input" title="Chọn ngày (có thể chọn nhiều ngày liên tiếp)" />
        <span class="round-date-pills" style="display:inline-flex;gap:5px;flex-wrap:wrap;">${pillsHtml}</span>
      </div>
    `;
  }

  function getSelectedDatesFromRow(rowEl) {
    const pills = Array.from(rowEl.querySelectorAll("[data-remove-med-date]"))
      .map((b) => b.dataset.removeMedDate)
      .filter(Boolean);
    const inputVal = rowEl.querySelector(".round-extra-date-input") ? rowEl.querySelector(".round-extra-date-input").value : "";
    if (inputVal && !pills.includes(inputVal)) pills.push(inputVal);
    return pills.sort();
  }

  function addRoundAddedMedRow(prefill) {
    const srcStr = prefill && prefill.source ? String(prefill.source) : "";
    const isTuTruc = /tủ trực/i.test(srcStr);
    const isLinh = /lĩnh/i.test(srcStr);
    const row = document.createElement("div");
    row.className = "round-med-row";
    row.innerHTML = `
      <div class="round-med-row-top">
        <input type="text" class="rm-name" placeholder="Tên thuốc (VD: Amlor 5mg)" value="${esc(prefill && prefill.medName ? prefill.medName : "")}" />
        <input type="text" class="rm-dosage" placeholder="Số viên (VD: 1 viên)" value="${esc(prefill && prefill.dosage ? prefill.dosage : "")}" />
        <div class="round-src-checks">
          <label><input type="checkbox" class="rm-tutruc" ${isTuTruc ? "checked" : ""} /> Tủ trực</label>
          <label><input type="checkbox" class="rm-linh" ${isLinh ? "checked" : ""} /> Lĩnh</label>
        </div>
        <input type="text" class="rm-reason" placeholder="Lý do (VD: Phối hợp)" value="${esc(prefill && prefill.reason ? prefill.reason : "")}" />
        <button type="button" class="icon-btn" data-remove-round-row title="Xóa dòng">✕</button>
      </div>
      ${buildMultiDateStripHtml("Ngày chỉ định", prefill && prefill.dates ? prefill.dates : [])}
    `;
    $("roundAddedMedsRows").appendChild(row);
  }

  function addRoundRemovedMedRow(medName, quantity, reason, dates) {
    const row = document.createElement("div");
    row.className = "round-remove-row";
    row.innerHTML = `
      <div class="round-remove-row-top">
        <input type="text" class="rr-name" placeholder="Tên thuốc thu hồi" value="${esc(medName || "")}" />
        <input type="text" class="rr-qty" placeholder="Số lượng (VD: 1 viên)" value="${esc(quantity || "")}" />
        <input type="text" class="rr-reason" placeholder="Lý do thu hồi (VD: Tác dụng phụ, Hết liệu trình)" value="${esc(reason || "")}" />
        <button type="button" class="icon-btn" data-remove-round-row title="Xóa dòng">✕</button>
      </div>
      ${buildMultiDateStripHtml("Ngày thu hồi", dates || [])}
    `;
    $("roundRemovedMedsRows").appendChild(row);
  }

  function refreshRoundPatientContext() {
    const pid = $("roundPatientSelect").value;
    const pt = getPatientById(pid);
    const strip = $("roundPatientSummaryStrip");
    if (!pt) {
      strip.innerHTML =
        state.db.patients.length === 0
          ? `<div class="muted">Chưa có bệnh nhân nào trong khoa. Bấm <strong>+ Thêm bệnh nhân</strong> ở góc trên để bắt đầu đi buồng.</div>`
          : "";
      $("roundCurrentDischargeHint").classList.add("hidden");
      $("btnClearCurrentDischargePlan").classList.add("hidden");
      $("roundHistorySwitchBar").classList.add("hidden");
      return;
    }

    const activeMeds = S.computePatientMedications(state.db.medEvents, pt.id).active;
    const rb = formatRoomBed(pt);
    const hasAllergy = pt.allergy && pt.allergy.trim() && !/^không/i.test(pt.allergy.trim());
    strip.innerHTML = `
      <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;"><strong>${esc(pt.name)}</strong>${rb ? ` (${esc(rb)})` : ""} ${genderBadgeHtml(pt.gender, false)}${pt.birthYear ? ` <span>${esc(getAgeDisplay(pt.birthYear))}</span>` : ""}</div>
      <div><strong>CĐ chính:</strong> ${esc(pt.diagnosis || "—")}${pt.secondaryDiagnosis ? ` · <strong>CĐ phụ:</strong> ${esc(pt.secondaryDiagnosis)}` : ""}</div>
      <div><strong>Đơn hiện tại (${activeMeds.length}):</strong> ${activeMeds.length ? activeMeds.map((m) => esc(m.medName)).join(", ") : "Chưa có"}${hasAllergy ? ` · <strong style="color:var(--danger);">Dị ứng: ${esc(pt.allergy)}</strong>` : ""}</div>
    `;

    const dcHint = $("roundCurrentDischargeHint");
    const clearDcBtn = $("btnClearCurrentDischargePlan");
    if (pt.plannedDischargeDate) {
      dcHint.innerHTML = `Hiện đang dự kiến ra viện ngày <strong>${S.formatDateVN(pt.plannedDischargeDate)}</strong>${pt.dischargeNote ? ` (${esc(pt.dischargeNote)})` : ""}. Nếu tích chọn ngày mới bên dưới, hệ thống sẽ tự động xóa ngày cũ và thay bằng thông tin mới.`;
      dcHint.classList.remove("hidden");
      clearDcBtn.classList.remove("hidden");
    } else {
      dcHint.classList.add("hidden");
      clearDcBtn.classList.add("hidden");
    }
    refreshRoundHistorySwitcher(pt.id, $("roundEditIdInput").value || "");
  }

  function refreshRoundHistorySwitcher(patientId, editingRoundId) {
    const bar = $("roundHistorySwitchBar");
    const sel = $("roundHistorySwitchSelect");
    const newBtn = $("btnRoundSwitchNew");
    if (!bar || !sel) return;

    const ptRounds = (state.db.roundLogs || [])
      .filter((r) => r.patientId === patientId)
      .slice()
      .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`));

    if (ptRounds.length === 0) {
      bar.classList.add("hidden");
      sel.innerHTML = "";
      return;
    }

    bar.classList.remove("hidden");
    const opts = [
      `<option value="">-- Chọn lượt đi buồng trước đây để sửa (${ptRounds.length} lượt) --</option>`,
      ...ptRounds.map((r) => {
        const tags = [];
        if (r.addedMeds && r.addedMeds.length) tags.push(`+${r.addedMeds.length} thuốc`);
        if (r.removedMeds && r.removedMeds.length) tags.push(`-${r.removedMeds.length} thuốc`);
        if (r.labs && String(r.labs).trim()) tags.push("XN-CLS");
        if (r.consult && String(r.consult).trim()) tags.push("Hội chẩn");
        if (roundHasClinicalNote(r)) tags.push("Diễn biến");
        if (r.dischargePlan && r.dischargePlan.planned) tags.push("KH ra viện");
        const desc = tags.length ? tags.join(", ") : "DHST";
        return `<option value="${esc(r.id)}">${S.formatDateVN(r.date)} ${esc(r.time || "")} — ${esc(desc)}${r.hisEntered ? " ✓" : ""}</option>`;
      }),
    ];
    sel.innerHTML = opts.join("");
    sel.value = editingRoundId || "";
    if (newBtn) newBtn.classList.toggle("hidden", !editingRoundId);
  }

  function openEditLatestRoundOrVitals(patientId) {
    const pid = patientId || state.selectedPatientId;
    if (!pid) return;
    const ptRounds = (state.db.roundLogs || [])
      .filter((r) => r.patientId === pid)
      .slice()
      .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`));

    if (ptRounds.length > 0) {
      openRoundModalForEdit(ptRounds[0].id);
      return;
    }
    const latestVital = getLatestVital(pid);
    if (latestVital) {
      openVitalsModalForEdit(latestVital.id);
      showToast("Bệnh nhân chưa có phiếu đi buồng — đang mở sửa lần đo DHST gần nhất.");
      return;
    }
    showToast("Bệnh nhân chưa có dữ liệu đi buồng trước đây — mở phiếu đi buồng mới.");
    openRoundModal(pid);
  }

  function resetRoundFormFields(patientId) {
    const ordered = getPatientsSortedByWard();
    const targetId = patientId || state.selectedPatientId || (ordered[0] ? ordered[0].id : "");
    const sel = $("roundPatientSelect");
    sel.innerHTML = ordered
      .map((p) => `<option value="${esc(p.id)}" ${p.id === targetId ? "selected" : ""}>${esc(formatPatientOptionLabel(p))}</option>`)
      .join("");

    const now = new Date();
    $("roundDateInput").value = S.formatDateISO(now);
    $("roundTimeInput").value = S.formatTimeHM(now);
    $("roundSysInput").value = "";
    $("roundDiaInput").value = "";
    $("roundHrInput").value = "";
    $("roundRrInput").value = "";
    $("roundSpo2Input").value = "";
    $("roundTempInput").value = "";
    $("roundVitalsNoteInput").value = "";
    $("roundDiagTarget").value = "secondary";
    $("roundDiagInput").value = "";
    $("roundAddedMedsRows").innerHTML = "";
    addRoundAddedMedRow();
    $("roundRemovedMedsRows").innerHTML = "";
    $("roundLabsInput").value = "";
    $("roundLabsDateInput").value = S.formatDateISO(now);
    $("roundConsultInput").value = "";
    $("roundDischargeCheck").checked = false;
    $("roundDischargeDetails").classList.add("hidden");
    $("roundDischargeDateInput").value = "";
    $("roundDischargeNoteInput").value = "";

    refreshRoundPatientContext();
    updateRoundVitalsLiveAlert();
  }

  function updateRoundVitalsLiveAlert() {
    const box = $("roundVitalsLiveAlert");
    if (!box) return;
    const sys = Number($("roundSysInput").value);
    const dia = Number($("roundDiaInput").value);
    const hr = Number($("roundHrInput").value);
    const rr = $("roundRrInput").value;
    const spo2 = $("roundSpo2Input").value;
    const temp = $("roundTempInput").value;
    if (!sys || !dia) {
      box.classList.add("hidden");
      return;
    }
    const res = S.evaluateVitals(sys, dia, hr || 75, rr, spo2, temp);
    const pid = $("roundPatientSelect").value;
    const pt = getPatientById(pid);
    const bpTarget = S.getPatientBpTargetVnha2026(pt, state.db.scoreLogs);
    const mapStr = res.bpClass && res.bpClass.map ? ` · MAP ${res.bpClass.map}` : "";
    const bpTag = res.bpClass ? res.bpClass.label : res.label;
    const severeHint = res.bpClass && res.bpClass.code === "severe" ? " — Kiểm tra TTCQĐ cấp (THA cấp cứu vs THA nặng)" : "";

    let dupHint = "";
    const editingRoundId = $("roundEditIdInput").value.trim();
    if (!editingRoundId && pid && hr) {
      const rDate = $("roundDateInput").value || S.formatDateISO(new Date());
      const rTime = $("roundTimeInput").value || S.formatTimeHM(new Date());
      const conf = S.inspectVitalConflict(state.db.vitals, {
        patientId: pid,
        date: rDate,
        time: rTime,
        sys,
        dia,
        hr,
        rr: rr !== "" ? Number(rr) : null,
        spo2: spo2 !== "" ? Number(spo2) : null,
        temp: temp !== "" ? Number(temp) : null,
        note: $("roundVitalsNoteInput").value.trim(),
      });
      if (conf.status === "duplicate" && conf.existing) {
        dupHint = ` · Đã có trùng lúc ${conf.existing.time} (lưu sẽ tự bỏ qua không trùng)`;
      } else if (conf.status === "update" && conf.existing) {
        dupHint = ` · Đã có lúc ${conf.existing.time} (${conf.existing.sys}/${conf.existing.dia}) — lưu sẽ tự cập nhật đè`;
      }
    }

    box.className = `live-alert ${res.severity}`;
    box.textContent = `${bpTag} (${sys}/${dia}${mapStr})${res.severity !== "normal" && res.label !== bpTag ? ` · ${res.label}` : ""}${severeHint} · Mục tiêu VNHA 2026 (${bpTarget.contextTag}): ${bpTarget.targetShort}${dupHint}`;
    box.classList.remove("hidden");
  }

  function renderRoundEntryView() {
    const ordered = getPatientsSortedByWard();
    const sel = $("roundPatientSelect");
    const prevVal = sel ? sel.value : "";

    if (!state.roundFormInitialized) {
      state.roundFormInitialized = true;
      $("roundEditIdInput").value = "";
      $("roundModalTitle").textContent = "Phiếu Đi Buồng và Ghi Y Lệnh";
      $("btnSaveRound").textContent = "Lưu phiếu đi buồng";
      $("btnRoundCancelOrReset").textContent = "Làm mới";
      $("btnSaveRoundAndNext").classList.remove("hidden");
      resetRoundFormFields(prevVal || state.selectedPatientId || "");
      return;
    }

    if (ordered.length === 0) {
      sel.innerHTML = `<option value="">— Chưa có bệnh nhân —</option>`;
      refreshRoundPatientContext();
      updateRoundVitalsLiveAlert();
      return;
    }

    const stillExists = ordered.some((p) => p.id === prevVal);
    const targetId = stillExists ? prevVal : state.selectedPatientId && ordered.some((p) => p.id === state.selectedPatientId) ? state.selectedPatientId : ordered[0].id;
    sel.innerHTML = ordered
      .map((p) => `<option value="${esc(p.id)}" ${p.id === targetId ? "selected" : ""}>${esc(formatPatientOptionLabel(p))}</option>`)
      .join("");
    refreshRoundPatientContext();
    updateRoundVitalsLiveAlert();
  }

  function openRoundModal(patientId) {
    if (state.db.patients.length === 0) {
      showToast("Vui lòng thêm ít nhất 1 bệnh nhân trước khi đi buồng.");
      openPatientModal(null);
      return;
    }
    state.roundReturnView = "";
    state.roundFormInitialized = true;
    $("roundEditIdInput").value = "";
    $("roundModalTitle").textContent = "Phiếu Đi Buồng và Ghi Y Lệnh";
    $("btnSaveRound").textContent = "Lưu phiếu đi buồng";
    $("btnRoundCancelOrReset").textContent = "Làm mới";
    $("btnSaveRoundAndNext").classList.remove("hidden");
    resetRoundFormFields(patientId);
    switchView("round-entry");
    window.scrollTo({ top: 0, behavior: "smooth" });
    setTimeout(() => $("roundSysInput").focus(), 40);
  }

  function openRoundModalForEdit(roundId) {
    const rd = (state.db.roundLogs || []).find((x) => x.id === roundId);
    if (!rd) return;

    if (state.currentView !== "round-entry") {
      state.roundReturnView = state.currentView;
    }
    state.roundFormInitialized = true;
    resetRoundFormFields(rd.patientId);
    $("roundEditIdInput").value = rd.id;
    $("roundModalTitle").textContent = "Chỉnh sửa Phiếu Đi Buồng và Y Lệnh";
    $("btnSaveRound").textContent = "Lưu thay đổi";
    $("btnRoundCancelOrReset").textContent = "Hủy sửa";
    $("btnSaveRoundAndNext").classList.add("hidden");

    $("roundDateInput").value = rd.date || S.formatDateISO(new Date());
    $("roundTimeInput").value = rd.time || "";

    // 1. DHST
    if (rd.vitals) {
      $("roundSysInput").value = rd.vitals.sys != null ? rd.vitals.sys : "";
      $("roundDiaInput").value = rd.vitals.dia != null ? rd.vitals.dia : "";
      $("roundHrInput").value = rd.vitals.hr != null ? rd.vitals.hr : "";
      $("roundRrInput").value = rd.vitals.rr != null ? rd.vitals.rr : "";
      $("roundSpo2Input").value = rd.vitals.spo2 != null ? rd.vitals.spo2 : "";
      $("roundTempInput").value = rd.vitals.temp != null ? rd.vitals.temp : "";
      $("roundVitalsNoteInput").value = rd.vitals.note || "";
    }

    // 2. Thêm chẩn đoán
    if (rd.addedDiagnosis && rd.addedDiagnosis.text) {
      $("roundDiagTarget").value = rd.addedDiagnosis.target || "secondary";
      $("roundDiagInput").value = rd.addedDiagnosis.text;
    }

    // 3. Thêm thuốc
    $("roundAddedMedsRows").innerHTML = "";
    if (Array.isArray(rd.addedMeds) && rd.addedMeds.length > 0) {
      for (const m of rd.addedMeds) addRoundAddedMedRow(m);
    } else {
      addRoundAddedMedRow();
    }

    // 4. Thu hồi
    $("roundRemovedMedsRows").innerHTML = "";
    if (Array.isArray(rd.removedMeds) && rd.removedMeds.length > 0) {
      for (const m of rd.removedMeds) addRoundRemovedMedRow(m.medName, m.quantity || "", m.reason || "", m.dates || []);
    }

    // 5. XN/CLS & 6. Hội chẩn
    $("roundLabsInput").value = rd.labs || "";
    $("roundLabsDateInput").value = rd.labsDate || rd.date || S.formatDateISO(new Date());
    $("roundConsultInput").value = rd.consult || "";

    // 7. Kế hoạch ra viện
    const planned = Boolean(rd.dischargePlan && rd.dischargePlan.planned);
    $("roundDischargeCheck").checked = planned;
    $("roundDischargeDetails").classList.toggle("hidden", !planned);
    $("roundDischargeDateInput").value = planned ? rd.dischargePlan.date || "" : "";
    $("roundDischargeNoteInput").value = planned ? rd.dischargePlan.note || "" : "";
    updateRoundVitalsLiveAlert();

    refreshRoundPatientContext();
    switchView("round-entry");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveCurrentRound(moveToNextPatient) {
    const editingId = $("roundEditIdInput").value.trim();
    const isEdit = Boolean(editingId);
    const pid = $("roundPatientSelect").value;
    const pt = getPatientById(pid);
    if (!pt) return;

    const date = $("roundDateInput").value || S.formatDateISO(new Date());
    const time = $("roundTimeInput").value || S.formatTimeHM(new Date());

    // 1. DHST
    const sys = $("roundSysInput").value ? Number($("roundSysInput").value) : null;
    const dia = $("roundDiaInput").value ? Number($("roundDiaInput").value) : null;
    const hr = $("roundHrInput").value ? Number($("roundHrInput").value) : null;
    const rr = $("roundRrInput").value ? Number($("roundRrInput").value) : null;
    const spo2 = $("roundSpo2Input").value ? Number($("roundSpo2Input").value) : null;
    const temp = $("roundTempInput").value ? Number($("roundTempInput").value) : null;
    const vNote = $("roundVitalsNoteInput").value.trim();
    const hasVitals = Boolean(sys || dia || hr || rr || spo2 || temp || vNote);

    // 2. Thêm chẩn đoán
    const diagTarget = $("roundDiagTarget").value;
    const diagText = $("roundDiagInput").value.trim();

    // 3. Thêm thuốc
    const addedMeds = [];
    $("roundAddedMedsRows")
      .querySelectorAll(".round-med-row")
      .forEach((row) => {
        const medName = row.querySelector(".rm-name").value.trim();
        if (!medName) return;
        const dosage = row.querySelector(".rm-dosage").value.trim();
        const reason = row.querySelector(".rm-reason").value.trim();
        const srcs = [];
        if (row.querySelector(".rm-tutruc").checked) srcs.push("Tủ trực");
        if (row.querySelector(".rm-linh").checked) srcs.push("Lĩnh");
        const dates = getSelectedDatesFromRow(row);
        addedMeds.push({ medName, dosage, source: srcs.join(" + "), reason, dates: dates.length ? dates : [date] });
      });

    // 4. Thu hồi
    const removedMeds = [];
    $("roundRemovedMedsRows")
      .querySelectorAll(".round-remove-row")
      .forEach((row) => {
        const medName = row.querySelector(".rr-name").value.trim();
        if (!medName) return;
        const quantity = row.querySelector(".rr-qty").value.trim();
        const reason = row.querySelector(".rr-reason").value.trim();
        const dates = getSelectedDatesFromRow(row);
        removedMeds.push({ medName, quantity, reason, dates: dates.length ? dates : [date] });
      });

    // 5. XN/CLS & 6. Hội chẩn
    const labs = $("roundLabsInput").value.trim();
    const labsDate = labs ? $("roundLabsDateInput").value || date : "";
    const consult = $("roundConsultInput").value.trim();

    // 7. Kế hoạch ra viện
    const dischargePlanned = $("roundDischargeCheck").checked;
    const dischargeDate = dischargePlanned ? $("roundDischargeDateInput").value : "";
    const dischargeNote = dischargePlanned ? $("roundDischargeNoteInput").value.trim() : "";

    if (!hasVitals && !diagText && addedMeds.length === 0 && removedMeds.length === 0 && !labs && !consult && !dischargePlanned) {
      showToast("Vui lòng nhập ít nhất 1 mục y lệnh trước khi lưu.");
      return;
    }

    state.db.roundLogs = state.db.roundLogs || [];
    const existingRound = isEdit ? state.db.roundLogs.find((x) => x.id === editingId) : null;
    const roundId = existingRound ? existingRound.id : S.generateId("rd");
    const prevDiagText = existingRound && existingRound.addedDiagnosis ? existingRound.addedDiagnosis.text || "" : "";
    const prevPlanned = Boolean(existingRound && existingRound.dischargePlan && existingRound.dischargePlan.planned);

    const updatedPayload = {
      id: roundId,
      patientId: pt.id,
      date,
      time,
      vitals: hasVitals ? { sys, dia, hr, rr, spo2, temp, note: vNote } : null,
      addedDiagnosis: diagText ? { target: diagTarget, text: diagText } : null,
      addedMeds,
      removedMeds,
      labs,
      labsDate,
      consult,
      dischargePlan: { planned: dischargePlanned, date: dischargeDate, note: dischargeNote },
      hisEntered: existingRound ? Boolean(existingRound.hisEntered) : false,
      createdAt: existingRound ? existingRound.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (existingRound) {
      Object.assign(existingRound, updatedPayload);
      // Replace previously auto-synced vitals & medEvents belonging to this roundId so edits never create duplicates
      state.db.vitals = state.db.vitals.filter((v) => v.roundId !== roundId);
      state.db.medEvents = state.db.medEvents.filter((m) => m.roundId !== roundId);
    } else {
      state.db.roundLogs.push(updatedPayload);
    }

    // Auto-sync into patient's core records (tagged with roundId, with smart dedup/merge)
    let vitalSyncAction = "";
    if (sys && dia && hr) {
      const upsertRes = S.upsertVitalInDb(state.db, {
        roundId,
        patientId: pt.id,
        date,
        time,
        session: S.guessSession(time),
        sys,
        dia,
        hr,
        rr,
        spo2,
        temp,
        note: vNote,
      });
      vitalSyncAction = upsertRes.action;
      const vEval = S.evaluateVitals(sys, dia, hr, rr, spo2, temp);
      if (vEval && vEval.isAbnormal) clearPriorityDismissalToday(pt.id);
    }

    if (diagText && diagText !== prevDiagText) {
      const appendUniqueDiag = (existingStr, newStr) => {
        const items = String(existingStr || "")
          .split(";")
          .map((s) => s.trim())
          .filter(Boolean);
        const normSet = new Set(items.map((s) => s.toLowerCase()));
        for (const part of String(newStr).split(";").map((s) => s.trim()).filter(Boolean)) {
          if (!normSet.has(part.toLowerCase())) {
            items.push(part);
            normSet.add(part.toLowerCase());
          }
        }
        return items.join("; ");
      };
      if (diagTarget === "primary") {
        pt.diagnosis = appendUniqueDiag(pt.diagnosis, diagText);
      } else {
        pt.secondaryDiagnosis = appendUniqueDiag(pt.secondaryDiagnosis, diagText);
      }
    }

    for (const m of addedMeds) {
      const dNote = m.dates && m.dates.length ? `Ngày chỉ định: ${formatShortDatesList(m.dates)}` : "";
      state.db.medEvents.push({
        id: S.generateId("md"),
        roundId,
        patientId: pt.id,
        action: "ADD",
        medName: m.medName,
        dosage: m.dosage,
        source: m.source,
        date,
        time,
        reason: m.reason || "Chỉ định khi đi buồng",
        note: dNote,
        createdAt: new Date().toISOString(),
      });
    }

    for (const m of removedMeds) {
      const dNote = m.dates && m.dates.length ? `Ngày thu hồi: ${formatShortDatesList(m.dates)}` : "";
      state.db.medEvents.push({
        id: S.generateId("md"),
        roundId,
        patientId: pt.id,
        action: "WITHDRAW",
        medName: m.medName,
        dosage: m.quantity || "",
        source: "",
        date,
        time,
        reason: m.reason || "Ngưng thuốc khi đi buồng",
        note: dNote,
        createdAt: new Date().toISOString(),
      });
    }

    if (dischargePlanned) {
      // Remove any old planned discharge date from earlier round logs of this patient so only the new plan remains
      for (const r of state.db.roundLogs) {
        if (r.patientId === pt.id && r.id !== roundId && r.dischargePlan && r.dischargePlan.planned) {
          r.dischargePlan = { planned: false, date: "", note: "" };
        }
      }
      pt.plannedDischargeDate = dischargeDate || date;
      pt.dischargeNote = dischargeNote;
    } else if (existingRound && prevPlanned) {
      pt.plannedDischargeDate = "";
      pt.dischargeNote = "";
    }

    state.db.meta.isSampleData = false;
    state.roundsDate = date;
    saveDb();
    renderAll();

    if (!isEdit && moveToNextPatient) {
      const ordered = getPatientsSortedByWard();
      const idx = ordered.findIndex((x) => x.id === pt.id);
      const nextPt = idx >= 0 && idx + 1 < ordered.length ? ordered[idx + 1] : null;
      if (nextPt) {
        showToast(`Đã lưu y lệnh ${pt.name} → chuyển sang ${nextPt.name}`);
        resetRoundFormFields(nextPt.id);
        window.scrollTo({ top: 0, behavior: "smooth" });
        $("roundSysInput").focus();
        return;
      }
      resetRoundFormFields(pt.id);
      showToast(`Đã lưu y lệnh ${pt.name} (đã hết danh sách bệnh nhân).`);
      return;
    }

    const retView = isEdit ? state.roundReturnView : "";
    state.roundReturnView = "";
    $("roundEditIdInput").value = "";
    $("roundModalTitle").textContent = "Phiếu Đi Buồng và Ghi Y Lệnh";
    $("btnSaveRound").textContent = "Lưu phiếu đi buồng";
    $("btnRoundCancelOrReset").textContent = "Làm mới";
    $("btnSaveRoundAndNext").classList.remove("hidden");
    resetRoundFormFields(pt.id);
    if (retView && retView !== "round-entry") {
      switchView(retView);
    }
    const vitalSyncTag =
      !isEdit && vitalSyncAction === "updated"
        ? " (đã cập nhật đè DHST cùng giờ)"
        : !isEdit && vitalSyncAction === "merged"
        ? " (đã gộp bổ sung DHST cùng giờ)"
        : !isEdit && vitalSyncAction === "skipped"
        ? " (DHST trùng đã tự bỏ qua)"
        : "";
    showToast(
      isEdit
        ? `Đã cập nhật y lệnh đi buồng cho ${pt.name}.`
        : `Đã lưu phiếu đi buồng cho ${pt.name}${vitalSyncTag}.`
    );
  }

  // VIEW 4: DAILY HANDOVER & TASKS
  function renderHandover() {
    const dateStr = state.handoverDate;
    $("handoverDateInput").value = dateStr;

    const savedShift = localStorage.getItem(SHIFT_AUTHOR_KEY) || "";
    if (!$("handoverShiftInput").value && savedShift) {
      $("handoverShiftInput").value = savedShift;
    }

    // 0. Nutrition due on handover date
    renderNutritionReminderList($("handoverNutritionDue"), dateStr, true);

    // 1. Tasks for selected date (with category filter & multi-selection for consolidated handover export)
    const allDayTasks = state.db.tasks
      .filter((t) => t.date === dateStr)
      .slice()
      .sort((a, b) => Number(a.done) - Number(b.done) || priorityRank(b.priority) - priorityRank(a.priority));

    // On first visit to a date, pre-select all pending tasks for convenient 1-click export
    if (state.handoverInitDate !== dateStr) {
      state.handoverInitDate = dateStr;
      state.selectedTaskIds = new Set(allDayTasks.filter((t) => !t.done).map((t) => t.id));
    } else {
      // Prune deleted task IDs
      const validIds = new Set(allDayTasks.map((t) => t.id));
      for (const id of Array.from(state.selectedTaskIds)) {
        if (!validIds.has(id)) state.selectedTaskIds.delete(id);
      }
    }

    const getTaskCategories = (t) =>
      Array.isArray(t.categories) && t.categories.length > 0
        ? t.categories
        : t.category
        ? String(t.category).split(",").map((s) => s.trim()).filter(Boolean)
        : ["Công việc"];

    // Build category filter pills
    const catCounts = new Map();
    for (const t of allDayTasks) {
      for (const c of getTaskCategories(t)) {
        catCounts.set(c, (catCounts.get(c) || 0) + 1);
      }
    }
    const catFilterEl = $("handoverCatFilter");
    if (catCounts.size > 0) {
      if (state.handoverCatFilter !== "all" && !catCounts.has(state.handoverCatFilter)) {
        state.handoverCatFilter = "all";
      }
      catFilterEl.innerHTML =
        `<button type="button" class="pill ${state.handoverCatFilter === "all" ? "active" : ""}" data-handover-cat="all">Tất cả (${allDayTasks.length})</button>` +
        Array.from(catCounts.entries())
          .map(
            ([cat, cnt]) =>
              `<button type="button" class="pill ${state.handoverCatFilter === cat ? "active" : ""}" data-handover-cat="${esc(cat)}">${esc(cat)} (${cnt})</button>`
          )
          .join("");
    } else {
      catFilterEl.innerHTML = "";
    }

    const visibleTasks =
      state.handoverCatFilter === "all"
        ? allDayTasks
        : allDayTasks.filter((t) => getTaskCategories(t).includes(state.handoverCatFilter));

    $("selectedHandoverCount").textContent = `${state.selectedTaskIds.size}/${allDayTasks.length}`;

    const tasksEl = $("handoverTasksList");
    if (visibleTasks.length === 0) {
      tasksEl.innerHTML = `<div class="empty-state">Chưa có công việc bàn giao ngày ${formatShortDateVN(dateStr)}.</div>`;
    } else {
      tasksEl.innerHTML = visibleTasks
        .map((t) => {
          const pt = t.patientId ? getPatientById(t.patientId) : null;
          const rb = pt ? formatRoomBed(pt) : "";
          const prioBadge =
            t.priority === "urgent"
              ? `<span class="badge badge-danger">Khẩn</span>`
              : t.priority === "high"
              ? `<span class="badge badge-warning">Ưu tiên cao</span>`
              : "";
          const cats = getTaskCategories(t);
          const catBadgesHtml = cats.map((c) => `<span class="badge badge-info">${esc(c)}</span>`).join("");
          const isSelected = state.selectedTaskIds.has(t.id);
          return `
            <div class="task-item ${t.done ? "done" : ""} ${isSelected ? "selected" : ""}">
              <input type="checkbox" ${isSelected ? "checked" : ""} data-select-task="${esc(t.id)}" title="Chọn đưa vào file bàn giao chung" />
              <div class="task-body">
                <div class="task-text">${esc(t.title)}</div>
                <div class="task-meta">
                  ${catBadgesHtml}
                  ${prioBadge}
                  ${pt ? `<span class="badge badge-neutral" style="cursor:pointer;" data-open-patient="${esc(pt.id)}">${esc(pt.name)}${rb ? ` (${esc(rb)})` : ""}</span>` : ""}
                </div>
              </div>
              <div class="task-actions-col">
                <button type="button" class="task-status-btn ${t.done ? "is-done" : ""}" data-toggle-task-done="${esc(t.id)}" title="Đánh dấu đã hoàn thành / chưa xong">${t.done ? "✓ Đã xong" : "Chưa xong"}</button>
                <button class="icon-btn" title="Xóa công việc" data-delete-task="${esc(t.id)}">✕</button>
              </div>
            </div>
          `;
        })
        .join("");
    }

    // 2. Added & Withdrawn Meds on selected date
    const dayMeds = state.db.medEvents
      .filter((e) => e.date === dateStr)
      .slice()
      .sort(sortMedEventsForDisplay);
    const added = dayMeds.filter((e) => e.action === "ADD");
    const withdrawn = dayMeds.filter((e) => e.action === "WITHDRAW");

    $("handoverAddedMeds").innerHTML =
      added.length === 0
        ? `<div class="muted">Không có thuốc thêm.</div>`
        : added
            .map((e) => {
              const pt = getPatientById(e.patientId);
              const hisDone = isMedEventHisEntered(e);
              const cleanNote = (e.note || "").replace(/^Ngày (chỉ định|thu hồi):\s*/i, "");
              return `
                <div class="timeline-item type-ADD${hisDone ? " med-his-done" : ""}">
                  <div style="flex:1;min-width:0;">
                    <div class="handover-med-title-row">
                      ${hisDone ? `<span class="rv-check-badge" title="Đã nhập lên HIS"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>` : ""}
                      <strong>${esc(pt ? pt.name : "—")}</strong> — <span style="color:var(--success);font-weight:700;">${esc(e.medName)}</span> ${e.dosage ? `(${esc(e.dosage)})` : ""} ${e.source ? `<span class="badge badge-info">${esc(e.source)}</span>` : ""}
                    </div>
                    <div class="med-meta">${esc(e.time || "")}${e.reason ? ` · ${esc(e.reason)}` : ""}${cleanNote ? ` · ${esc(cleanNote)}` : ""}</div>
                  </div>
                  <div class="med-card-actions">
                    ${medHisCheckBadgeHtml(hisDone, e.id)}
                    <button type="button" class="inout-del-btn" data-delete-med-event="${esc(e.id)}" title="Xóa" aria-label="Xóa">×</button>
                  </div>
                </div>
              `;
            })
            .join("");

    $("handoverWithdrawnMeds").innerHTML =
      withdrawn.length === 0
        ? `<div class="muted">Không có thuốc thu hồi.</div>`
        : withdrawn
            .map((e) => {
              const pt = getPatientById(e.patientId);
              const hisDone = isMedEventHisEntered(e);
              const cleanNote = (e.note || "").replace(/^Ngày (chỉ định|thu hồi):\s*/i, "");
              return `
                <div class="timeline-item type-WITHDRAW${hisDone ? " med-his-done" : ""}">
                  <div style="flex:1;min-width:0;">
                    <div class="handover-med-title-row">
                      ${hisDone ? `<span class="rv-check-badge" title="Đã nhập lên HIS"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>` : ""}
                      <strong>${esc(pt ? pt.name : "—")}</strong> — <span style="color:var(--danger);font-weight:700;">${esc(e.medName)}</span>${e.dosage ? ` (${esc(e.dosage)})` : ""}
                    </div>
                    <div class="med-meta">${esc(e.time || "")}${e.reason ? ` · ${esc(e.reason)}` : ""}${cleanNote ? ` · ${esc(cleanNote)}` : ""}</div>
                  </div>
                  <div class="med-card-actions">
                    ${medHisCheckBadgeHtml(hisDone, e.id)}
                    <button type="button" class="inout-del-btn" data-delete-med-event="${esc(e.id)}" title="Xóa" aria-label="Xóa">×</button>
                  </div>
                </div>
              `;
            })
            .join("");

    // 3. Daily Capillary Glucose Summary Table (6h, 11h, 17h, 21h, Bất kỳ)
    const glBody = $("handoverGlucoseBody");
    const dayGlAll = (state.db.glucoseLogs || []).filter((g) => g.date === dateStr);
    const patientsWithGlucose = state.db.patients.filter((p) => dayGlAll.some((g) => g.patientId === p.id));

    if (patientsWithGlucose.length === 0) {
      glBody.innerHTML = `<tr><td colspan="6"><div class="empty-state">Chưa có kết quả đường huyết mao mạch nào được ghi nhận trong ngày ${S.formatDateVN(dateStr)}.</div></td></tr>`;
    } else {
      const renderSlotCell = (logs) => {
        if (logs.length === 0) return `<span class="muted">—</span>`;
        return logs
          .map((g) => {
            const ev = S.evaluateGlucose(g.value, g.unit);
            const color = ev.severity === "danger" ? "var(--danger)" : ev.severity === "warning" ? "var(--warning)" : "var(--text)";
            return `<div class="glucose-cell-item">
              <strong style="color:${color};">${ev.mmol} mmol/L</strong> <span class="muted">(${esc(g.time || "")})</span>
              <div style="margin-top:2px;">${txBadgeHtml(g)}</div>
            </div>`;
          })
          .join("");
      };

      glBody.innerHTML = patientsWithGlucose
        .map((p) => {
          const pLogs = dayGlAll.filter((g) => g.patientId === p.id).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
          const s06 = pLogs.filter((g) => g.slot === "06:00");
          const s11 = pLogs.filter((g) => g.slot === "11:00");
          const s17 = pLogs.filter((g) => g.slot === "17:00");
          const s21 = pLogs.filter((g) => g.slot === "21:00");
          const sAny = pLogs.filter((g) => !["06:00", "11:00", "17:00", "21:00"].includes(g.slot));
          return `
            <tr>
              <td><a href="#" data-open-patient="${esc(p.id)}" style="color:var(--primary);font-weight:700;text-decoration:none;">${esc(p.name)}</a><div class="muted">${esc(formatRoomBed(p))}</div></td>
              <td>${renderSlotCell(s06)}</td>
              <td>${renderSlotCell(s11)}</td>
              <td>${renderSlotCell(s17)}</td>
              <td>${renderSlotCell(s21)}</td>
              <td>${renderSlotCell(sAny)}</td>
            </tr>
          `;
        })
        .join("");
    }

    // 4. Vitals Summary Table for all patients on selected date
    const vitalsBody = $("handoverVitalsBody");
    if (state.db.patients.length === 0) {
      vitalsBody.innerHTML = `<tr><td colspan="5"><div class="empty-state">Chưa có bệnh nhân nào trong hệ thống.</div></td></tr>`;
    } else {
      vitalsBody.innerHTML = state.db.patients
        .map((p) => {
          const dayVitals = state.db.vitals
            .filter((v) => v.patientId === p.id && v.date === dateStr)
            .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
          const medSum = S.computePatientMedications(state.db.medEvents, p.id);

          let worstEval = null;
          const readingsHtml =
            dayVitals.length === 0
              ? `<span class="badge badge-warning">Chưa đo trong ngày</span>`
              : dayVitals
                  .map((v) => {
                    const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
                    if (!worstEval || sevRank(ev.severity) > sevRank(worstEval.severity)) worstEval = ev;
                    const ext = formatVitalsExtraInline(v);
                    return `<div><strong>${esc(v.time || "")} (${esc(v.session || "")}):</strong> HA ${v.sys}/${v.dia} mmHg · Mạch ${v.hr} l/p${ext ? ` · ${esc(ext)}` : ""}${v.note ? ` <span class="muted">— ${esc(v.note)}</span>` : ""}</div>`;
                  })
                  .join("");

          const medsHtml =
            medSum.active.length === 0
              ? `<span class="muted">Chưa có đơn</span>`
              : medSum.active.map((m) => `<div>• <strong>${esc(m.medName)}</strong> ${m.dosage ? `<span class="muted">(${esc(m.dosage)})</span>` : ""}</div>`).join("");

          return `
            <tr>
              <td><a href="#" data-open-patient="${esc(p.id)}" style="color:var(--primary);font-weight:700;text-decoration:none;">${esc(p.name)}</a></td>
              <td>${esc(formatRoomBed(p) || "—")}</td>
              <td>${readingsHtml}</td>
              <td>${dayVitals.length ? severityBadgeHtml(worstEval) : `<span class="badge badge-neutral">Cần đo</span>`}</td>
              <td>${medsHtml}</td>
            </tr>
          `;
        })
        .join("");
    }
  }

  function priorityRank(p) {
    return p === "urgent" ? 3 : p === "high" ? 2 : 1;
  }

  function sevRank(s) {
    return s === "danger" ? 3 : s === "warning" ? 2 : 1;
  }

  // VIEW 4.5: CLINICAL SCORES & CALCULATORS
  function renderScoreLogItemHtml(sc, showPatient) {
    const pt = sc.patientId ? getPatientById(sc.patientId) : null;
    const badgeCls = sc.severity === "danger" ? "badge-danger" : sc.severity === "warning" ? "badge-warning" : "badge-normal";
    return `
      <div class="timeline-item">
        <div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>${esc(sc.scoreName)}</strong>
            <span class="badge ${badgeCls}"><span class="badge-dot"></span>${esc(sc.scoreDisplay)} — ${esc(sc.level)}</span>
            ${showPatient && pt ? `<span class="badge badge-neutral" style="cursor:pointer;" data-open-patient="${esc(pt.id)}">${esc(pt.name)}</span>` : ""}
            <span class="muted">${S.formatDateVN(sc.date)} ${esc(sc.time || "")}</span>
          </div>
          ${sc.summary ? `<div class="med-meta">${esc(sc.summary)}</div>` : ""}
        </div>
        <button class="icon-btn" title="Xóa kết quả thang điểm này" data-delete-score="${esc(sc.id)}">✕</button>
      </div>
    `;
  }

  function getActiveChecklistScore() {
    return SC.CHECKLIST_SCORES.find((s) => s.id === state.activeScoreId) || null;
  }

  function applyPatientDefaultsToScore() {
    const pt = state.scorePatientId ? getPatientById(state.scorePatientId) : null;
    const age = pt && pt.birthYear ? new Date().getFullYear() - Number(pt.birthYear) : null;
    const latestV = pt ? getLatestVital(pt.id) : null;
    const diagText = pt ? `${pt.diagnosis || ""} ${pt.secondaryDiagnosis || ""} ${pt.notes || ""}`.toLowerCase() : "";

    if (state.activeScoreId === "egfr_bmi") {
      if (pt) {
        if (age && age > 0 && age < 130) $("calcAgeInput").value = String(age);
        if (pt.gender === "Nam" || pt.gender === "Nữ") $("calcGenderSelect").value = pt.gender;
        updateEgfrBmiDisplay();
      }
      return;
    }

    if (state.activeScoreId === "htn_crisis") {
      if (latestV && latestV.sys && latestV.dia) {
        $("htnCrisisSysInput").value = String(latestV.sys);
        $("htnCrisisDiaInput").value = String(latestV.dia);
      }
      if (pt) {
        if (/(xuất huyết não|chảy máu não|\bxhn\b)/i.test(diagText)) {
          state.activeHtnCrisisScenario = latestV && latestV.sys > 220 ? "ich_gt220" : "ich_150_220";
        } else if (/(nhồi máu não|\bnmn\b|đột quỵ thiếu máu)/i.test(diagText)) {
          state.activeHtnCrisisScenario = /(rtpa|tnk|tiêu sợi huyết)/i.test(diagText)
            ? "ais_rtpa"
            : /(huyết khối|evt|can thiệp nội mạch)/i.test(diagText)
            ? "ais_evt"
            : "ais_no_reperf";
        } else if (/(phù phổi|suy tim cấp)/i.test(diagText)) {
          state.activeHtnCrisisScenario = "ape_hf";
        } else if (/(vành cấp|nhồi máu cơ tim|\bacs\b)/i.test(diagText)) {
          state.activeHtnCrisisScenario = "acs";
        }
      }
      updateHtnCrisisDisplay();
      return;
    }

    const scoreDef = getActiveChecklistScore();
    if (!scoreDef || !pt) return;

    if (scoreDef.id === "vnha_cv_risk") {
      if (latestV && latestV.sys && latestV.dia) {
        const bp = S.classifyBpVnha2026(latestV.sys, latestV.dia);
        if (bp.code === "grade2" || bp.code === "severe") state.scoreCheckedIds.add("bp_g2");
        else if (bp.code === "grade1") state.scoreCheckedIds.add("bp_g1");
        else if (bp.code === "prehtn") state.scoreCheckedIds.add("bp_pre");
      }
      if (age != null && ((pt.gender === "Nam" && age >= 55) || (pt.gender === "Nữ" && age >= 65))) {
        state.scoreCheckedIds.add("rf_age");
      }
      if (/(rối loạn lipid|mỡ máu|rllm)/i.test(diagText)) state.scoreCheckedIds.add("rf_lipid");
      if (/(đái tháo đường|tiểu đường|\bđtđ\b)/i.test(diagText)) state.scoreCheckedIds.add("cond_dm");
      if (/(đột quỵ|nhồi máu não|\bnmn\b|xuất huyết não|\bxhn\b|\btia\b|mạch vành|nhồi máu cơ tim|suy tim|rung nhĩ|ngoại biên)/i.test(diagText)) {
        state.scoreCheckedIds.add("cond_cvd");
      }
      if (/(bệnh thận mạn|suy thận|\bbtm\b|\bckd\b|albumin niệu)/i.test(diagText)) {
        state.scoreCheckedIds.add("hmod_ckd");
      }
      return;
    }

    for (const c of scoreDef.criteria) {
      if (c.autoAgeMin != null && age != null) {
        const match = age >= c.autoAgeMin && (c.autoAgeMax == null || age <= c.autoAgeMax);
        if (match) {
          if (c.group) {
            scoreDef.criteria.filter((x) => x.group === c.group).forEach((x) => state.scoreCheckedIds.delete(x.id));
          }
          state.scoreCheckedIds.add(c.id);
        }
      }
      if (c.autoGender && pt.gender === c.autoGender) {
        state.scoreCheckedIds.add(c.id);
      }
    }
  }

  function computeActiveChecklistResult() {
    const scoreDef = getActiveChecklistScore();
    if (!scoreDef) return null;
    let total = 0;
    const selectedCriteria = [];
    for (const c of scoreDef.criteria) {
      if (state.scoreCheckedIds.has(c.id)) {
        total += Number(c.points);
        selectedCriteria.push(c);
      }
    }
    total = Math.round(total * 10) / 10;
    const checkedIds = selectedCriteria.map((c) => c.id);
    const interp = scoreDef.interpret(total, checkedIds);
    return { scoreDef, total, selectedCriteria, interp };
  }

  function updateEgfrBmiDisplay() {
    const creat = $("calcCreatInput").value;
    const unit = $("calcCreatUnit").value;
    const age = $("calcAgeInput").value;
    const gender = $("calcGenderSelect").value;
    const egfrBox = $("calcEgfrResult");
    const egfrRes = SC.calculateEgfrCkdEpi2021(creat, unit, age, gender);

    if (egfrRes) {
      egfrBox.className = `live-alert ${egfrRes.severity}`;
      egfrBox.innerHTML = `eGFR: <strong>${egfrRes.egfr} mL/phút/1.73m²</strong> — ${esc(egfrRes.stage)}`;
      egfrBox.classList.remove("hidden");
    } else {
      egfrBox.classList.add("hidden");
    }

    const w = $("calcWeightInput").value;
    const h = $("calcHeightInput").value;
    const bmiBox = $("calcBmiResult");
    const bmiRes = SC.calculateBmi(w, h);

    if (bmiRes) {
      bmiBox.className = `live-alert ${bmiRes.severity}`;
      bmiBox.innerHTML = `BMI: <strong>${bmiRes.bmi} kg/m²</strong> — ${esc(bmiRes.level)}`;
      bmiBox.classList.remove("hidden");
    } else {
      bmiBox.classList.add("hidden");
    }

    // Update top summary box for eGFR/BMI tab
    const parts = [];
    let sev = "normal";
    if (egfrRes) {
      parts.push(`eGFR ${egfrRes.egfr} mL/phút/1.73m² (${egfrRes.stage})`);
      if (egfrRes.severity === "danger") sev = "danger";
      else if (egfrRes.severity === "warning" && sev === "normal") sev = "warning";
    }
    if (bmiRes) {
      parts.push(`BMI ${bmiRes.bmi} kg/m² (${bmiRes.level})`);
      if (bmiRes.severity === "danger") sev = "danger";
      else if (bmiRes.severity === "warning" && sev === "normal") sev = "warning";
    }

    const resBox = $("scoreResultBox");
    resBox.className = `score-result-box ${sev}`;
    $("scoreTotalDisplay").textContent = parts.length ? (egfrRes ? `${egfrRes.egfr} mL/p` : `BMI ${bmiRes.bmi}`) : "Nhập thông số";
    $("scoreLevelDisplay").textContent = parts.length ? "Kết quả tính toán lâm sàng" : "Chưa có dữ liệu tính";
    $("scoreRecDisplay").textContent = parts.length ? parts.join(" · ") : "Nhập Creatinin, tuổi, giới để tính eGFR (CKD-EPI 2021) hoặc cân nặng, chiều cao để tính BMI.";
  }

  function updateHtnCrisisDisplay() {
    const scenariosWrap = $("htnCrisisScenarios");
    const guidanceBox = $("htnCrisisGuidanceBox");
    const mapEl = $("htnCrisisMapBadge");
    if (!scenariosWrap || !guidanceBox) return;

    const groups = [];
    const groupMap = new Map();
    for (const sc of SC.HTN_CRISIS_SCENARIOS) {
      if (!groupMap.has(sc.group)) {
        const arr = [];
        groupMap.set(sc.group, arr);
        groups.push([sc.group, arr]);
      }
      groupMap.get(sc.group).push(sc);
    }

    scenariosWrap.innerHTML = groups
      .map(
        ([gName, list]) => `
        <div class="htn-scenario-group">
          <div class="htn-scenario-group-title">${esc(gName)}</div>
          <div class="htn-scenario-grid">
            ${list
              .map(
                (sc) => `
              <button type="button" class="htn-scenario-btn ${state.activeHtnCrisisScenario === sc.id ? "active" : ""}" data-htn-scenario="${esc(sc.id)}">
                <strong>${esc(sc.name)}</strong>
                <span>${esc(sc.target)}</span>
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      `
      )
      .join("");

    const sysVal = $("htnCrisisSysInput").value;
    const diaVal = $("htnCrisisDiaInput").value;
    const activeSc = SC.HTN_CRISIS_SCENARIOS.find((x) => x.id === state.activeHtnCrisisScenario) || SC.HTN_CRISIS_SCENARIOS[0];
    const calc = SC.calculateHtnCrisisGuidance(sysVal, diaVal, state.activeHtnCrisisScenario);

    const resBox = $("scoreResultBox");
    if (calc) {
      mapEl.textContent = `${calc.map} mmHg`;
      resBox.className = `score-result-box ${calc.severity}`;
      $("scoreTotalDisplay").textContent = `MAP ${calc.map}`;
      $("scoreLevelDisplay").textContent = calc.actionTitle;
      $("scoreRecDisplay").textContent = calc.numericTarget;
    } else {
      mapEl.textContent = "— mmHg";
      resBox.className = "score-result-box normal";
      $("scoreTotalDisplay").textContent = "Nhập HA";
      $("scoreLevelDisplay").textContent = activeSc.name;
      $("scoreRecDisplay").textContent = `Mục tiêu: ${activeSc.target}. Nhập HATT & HATTr để tính MAP và mức hạ cụ thể.`;
    }

    guidanceBox.innerHTML = `
      <div class="htn-guidance-row"><span class="htn-g-label">Ngưỡng can thiệp</span><div class="htn-g-val"><strong>${esc(activeSc.threshold)}</strong></div></div>
      <div class="htn-guidance-row"><span class="htn-g-label">Mục tiêu huyết áp</span><div class="htn-g-val"><strong>${esc(activeSc.target)}</strong></div></div>
      <div class="htn-guidance-row"><span class="htn-g-label">Thuốc ưu tiên (Bảng 16.2)</span><div class="htn-g-val">${esc(activeSc.firstLine)}</div></div>
      <div class="htn-guidance-row"><span class="htn-g-label">Lưu ý an toàn</span><div class="htn-g-val">${esc(activeSc.caution)}</div></div>
    `;
  }

  function renderScoresView() {
    // Populate patient selector sorted by ward
    const ordered = getPatientsSortedByWard();
    const sel = $("scorePatientSelect");
    sel.innerHTML =
      `<option value="">— Không gắn bệnh nhân (tính nhanh độc lập) —</option>` +
      ordered
        .map((p) => `<option value="${esc(p.id)}" ${p.id === state.scorePatientId ? "selected" : ""}>${esc(formatPatientOptionLabel(p))}</option>`)
        .join("");

    const pt = state.scorePatientId ? getPatientById(state.scorePatientId) : null;
    const hintEl = $("scorePatientAutoHint");
    hintEl.innerHTML = pt
      ? `Đang gắn: <strong>${esc(pt.name)}</strong> ${genderBadgeHtml(pt.gender, false)}${pt.birthYear ? ` · ${esc(getAgeDisplay(pt.birthYear))}` : ""}`
      : "";
    hintEl.classList.toggle("hidden", !pt);

    // Render vertical score directory grouped by category
    const menuItems = [
      ...SC.CHECKLIST_SCORES.map((s) => ({ id: s.id, category: s.category || "Khác", name: s.shortName })),
      { id: "htn_crisis", category: "Tăng huyết áp (VNHA 2026)", name: "THA Cấp cứu & Đột quỵ cấp" },
      { id: "egfr_bmi", category: "Tính nhanh", name: "eGFR & BMI" },
    ];
    const catMeta = {
      "Tăng huyết áp (VNHA 2026)": "cat-htn",
      "Huyết khối & Xuất huyết": "cat-vte",
      "Nội khoa & An toàn NB": "cat-gen",
      "Cơ xương khớp": "cat-msk",
      "Tính nhanh": "cat-calc",
    };
    const catOrder = [];
    const catMap = new Map();
    for (const m of menuItems) {
      if (!catMap.has(m.category)) {
        catOrder.push(m.category);
        catMap.set(m.category, []);
      }
      catMap.get(m.category).push(m);
    }
    const chevronSvg = `<svg class="score-menu-chevron" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`;
    $("scoresMenuList").innerHTML = catOrder
      .map((cat) => {
        const cls = catMeta[cat] || "cat-gen";
        const items = catMap.get(cat);
        return `
        <div class="score-cat-group ${cls}">
          <div class="score-cat-header">
            <span class="score-cat-dot"></span>
            <span>${esc(cat)}</span>
            <span class="score-cat-count">${items.length}</span>
          </div>
          <div class="score-cat-items">
            ${items
              .map(
                (m) => `
              <button type="button" class="score-menu-btn ${state.activeScoreId === m.id ? "active" : ""}" data-select-score="${esc(m.id)}">
                <span class="score-menu-name">${esc(m.name)}</span>
                ${chevronSvg}
              </button>
            `
              )
              .join("")}
          </div>
        </div>
      `;
      })
      .join("");

    // Show detail calculator ONLY when a score has been clicked
    const hasActive = Boolean(state.activeScoreId);
    $("scoresLayout").classList.toggle("score-detail-open", hasActive);
    $("scoreCalculatorCard").classList.toggle("hidden", !hasActive);
    $("scoreEmptyPrompt").classList.toggle("hidden", hasActive);

    if (hasActive) {
      const isEgfr = state.activeScoreId === "egfr_bmi";
      const isCrisis = state.activeScoreId === "htn_crisis";
      $("scoreCriteriaList").classList.toggle("hidden", isEgfr || isCrisis);
      $("scoreHtnCrisisBox").classList.toggle("hidden", !isCrisis);
      $("scoreEgfrBmiBox").classList.toggle("hidden", !isEgfr);

      if (isEgfr) {
        $("scoreActiveTitle").textContent = "Tính mức lọc cầu thận (eGFR) & BMI";
        $("scoreActiveSubtitle").textContent = "CKD-EPI 2021 & Phân loại BMI Châu Á – Thái Bình Dương";
        updateEgfrBmiDisplay();
      } else if (isCrisis) {
        $("scoreActiveTitle").textContent = "Xử trí THA Cấp cứu & Đột quỵ cấp (VSH/VNHA 2026)";
        $("scoreActiveSubtitle").textContent = "Tính MAP, mục tiêu hạ HA & thuốc IV ưu tiên (Bảng 12.13 & 16.2)";
        updateHtnCrisisDisplay();
      } else {
        const res = computeActiveChecklistResult();
        if (res) {
          $("scoreActiveTitle").textContent = res.scoreDef.title;
          $("scoreActiveSubtitle").textContent = res.scoreDef.subtitle;
          $("scoreResultBox").className = `score-result-box ${res.interp.severity}`;
          $("scoreTotalDisplay").textContent = res.interp.displayScore || `${res.total} điểm`;
          $("scoreLevelDisplay").textContent = res.interp.level;
          $("scoreRecDisplay").textContent = res.interp.recommendation;

          $("scoreCriteriaList").innerHTML = res.scoreDef.criteria
            .map((c) => {
              const checked = state.scoreCheckedIds.has(c.id);
              const ptsLbl = c.badgeText ? c.badgeText : c.points > 0 ? `+${c.points}` : `${c.points}`;
              const secHtml = c.sectionTitle ? `<div class="score-section-divider">${esc(c.sectionTitle)}</div>` : "";
              return `
                ${secHtml}
                <label class="score-criterion-item ${checked ? "checked" : ""}">
                  <div class="score-criterion-left">
                    <input type="checkbox" ${checked ? "checked" : ""} data-score-criterion="${esc(c.id)}" />
                    <div>
                      <div class="score-criterion-label">${esc(c.label)}</div>
                      ${c.detail ? `<div class="score-criterion-detail">${esc(c.detail)}</div>` : ""}
                    </div>
                  </div>
                  <span class="score-pts-badge">${esc(ptsLbl)}</span>
                </label>
              `;
            })
            .join("");
        }
      }
    }

    // Render saved score history
    const logs = (state.db.scoreLogs || [])
      .filter((x) => (!state.scorePatientId ? true : x.patientId === state.scorePatientId))
      .slice()
      .sort((a, b) => `${b.date}T${b.time || "00:00"}_${b.createdAt || ""}`.localeCompare(`${a.date}T${a.time || "00:00"}_${a.createdAt || ""}`))
      .slice(0, 20);

    const histEl = $("scoresSavedHistoryList");
    if (logs.length === 0) {
      histEl.innerHTML = `<div class="empty-state">Chưa có kết quả thang điểm nào được lưu.</div>`;
    } else {
      histEl.innerHTML = logs.map((sc) => renderScoreLogItemHtml(sc, !state.scorePatientId)).join("");
    }
  }

  function buildActiveScoreSummaryObj() {
    if (state.activeScoreId === "egfr_bmi") {
      const egfrRes = SC.calculateEgfrCkdEpi2021(
        $("calcCreatInput").value,
        $("calcCreatUnit").value,
        $("calcAgeInput").value,
        $("calcGenderSelect").value
      );
      const bmiRes = SC.calculateBmi($("calcWeightInput").value, $("calcHeightInput").value);
      if (!egfrRes && !bmiRes) return null;
      const parts = [];
      let sev = "normal";
      if (egfrRes) {
        parts.push(`eGFR (CKD-EPI 2021): ${egfrRes.egfr} mL/phút/1.73m² (${egfrRes.stage})`);
        if (egfrRes.severity === "danger") sev = "danger";
        else if (egfrRes.severity === "warning" && sev === "normal") sev = "warning";
      }
      if (bmiRes) {
        parts.push(`BMI: ${bmiRes.bmi} kg/m² (${bmiRes.level})`);
        if (bmiRes.severity === "danger") sev = "danger";
        else if (bmiRes.severity === "warning" && sev === "normal") sev = "warning";
      }
      return {
        scoreId: "egfr_bmi",
        scoreName: egfrRes && bmiRes ? "eGFR & BMI" : egfrRes ? "eGFR (CKD-EPI)" : "BMI",
        scoreDisplay: egfrRes ? `${egfrRes.egfr} mL/p` : `BMI ${bmiRes.bmi}`,
        level: egfrRes ? egfrRes.stage : bmiRes.level,
        severity: sev,
        summary: parts.join(" · "),
      };
    }

    if (state.activeScoreId === "htn_crisis") {
      const calc = SC.calculateHtnCrisisGuidance(
        $("htnCrisisSysInput").value,
        $("htnCrisisDiaInput").value,
        state.activeHtnCrisisScenario
      );
      if (!calc) return null;
      return {
        scoreId: "htn_crisis",
        scoreName: `THA cấp cứu (${calc.scenario.name})`,
        scoreDisplay: `${calc.sys}/${calc.dia} · MAP ${calc.map}`,
        level: calc.actionTitle,
        severity: calc.severity,
        summary: `${calc.numericTarget} · Thuốc: ${calc.scenario.firstLine}`,
      };
    }

    const res = computeActiveChecklistResult();
    if (!res) return null;
    const criteriaNames = res.selectedCriteria
      .map((c) => `${c.label} (${c.badgeText ? c.badgeText : c.points > 0 ? `+${c.points}` : `${c.points}`})`)
      .join("; ");
    return {
      scoreId: res.scoreDef.id,
      scoreName: res.scoreDef.shortName,
      scoreDisplay: res.interp.displayScore || `${res.total} điểm`,
      level: res.interp.level,
      severity: res.interp.severity,
      summary: criteriaNames ? `Tiêu chí: ${criteriaNames}` : "Không có yếu tố nguy cơ nào được tích chọn",
    };
  }

  // VIEW 5: REPORTS & CLOUD CONFIG
  function renderReportsConfig() {
    const cfg = S.SupabaseConfig.get();
    const session = S.SupabaseAuth.getSession();
    $("supabaseUrlInput").value = cfg ? cfg.url : "";
    $("supabaseKeyInput").value = cfg ? cfg.anonKey : "";
    if (cfg && cfg.source === "config.js") {
      $("cloudConfigStatus").textContent = session
        ? `Trạng thái: Đang dùng cấu hình từ config.js · Đã đăng nhập (${session.user.email}).`
        : "Trạng thái: Đã cấu hình sẵn trong config.js.";
    } else if (cfg) {
      $("cloudConfigStatus").textContent = session
        ? `Trạng thái: Đã cấu hình Supabase trên trình duyệt · Đã đăng nhập (${session.user.email}).`
        : "Trạng thái: Đã lưu Supabase URL & Key. Đăng nhập để đồng bộ dữ liệu.";
    } else {
      $("cloudConfigStatus").textContent = "Trạng thái: Đang chạy ở chế độ lưu cục bộ (LocalStorage).";
    }
  }

  // MODALS HELPERS
  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  function populatePatientSelect(selectEl, selectedId, includeEmptyOption) {
    const opts = [];
    if (includeEmptyOption) {
      opts.push(`<option value="">— Không gắn bệnh nhân cụ thể —</option>`);
    }
    for (const p of getPatientsSortedByWard()) {
      const sel = p.id === selectedId ? "selected" : "";
      opts.push(`<option value="${esc(p.id)}" ${sel}>${esc(formatPatientOptionLabel(p))}</option>`);
    }
    selectEl.innerHTML = opts.join("");
  }

  function populatePatientRoomSelect(selectedRoomRaw) {
    const sel = $("patientRoomInput");
    if (!sel) return "";
    const normalized = normalizeRoomCode(selectedRoomRaw);
    const floors = [2, 3];
    let html = `<option value="">-- Chọn phòng --</option>`;

    for (const fl of floors) {
      const roomsOnFloor = WARD_ROOMS_CONFIG.filter((r) => r.floor === fl);
      html += `<optgroup label="Tầng ${fl}">`;
      for (const r of roomsOnFloor) {
        const firstBed = formatBedDisplayCode(r.beds[0]);
        const lastBed = formatBedDisplayCode(r.beds[r.beds.length - 1]);
        const tierSuffix = r.tier === "standard" ? "" : ` — ${r.tierLabel}`;
        const label = `Phòng ${r.room}${tierSuffix} (G${firstBed}–G${lastBed})`;
        html += `<option value="${esc(r.room)}">${esc(label)}</option>`;
      }
      html += `</optgroup>`;
    }

    // Preserve legacy/custom room value if editing an old patient not in standard map
    if (normalized && !getRoomConfig(normalized)) {
      html += `<optgroup label="Phòng khác"><option value="${esc(normalized)}">${esc(normalized)}</option></optgroup>`;
    }

    sel.innerHTML = html;
    sel.value = normalized || "";
    updatePatientRoomTierHint(sel.value);
    return sel.value;
  }

  function updatePatientRoomTierHint(roomVal) {
    const hint = $("patientRoomTierHint");
    if (!hint) return;
    const cfg = getRoomConfig(roomVal);
    if (!cfg) {
      hint.textContent = "";
      hint.className = "room-tier-hint";
      return;
    }
    hint.textContent = `${cfg.tierLabel} · Tầng ${cfg.floor}`;
    hint.className = `room-tier-hint tier-${cfg.tier}`;
  }

  function populatePatientBedSelect(roomVal, selectedBedRaw, editingPatientId) {
    const bedSel = $("patientBedInput");
    if (!bedSel) return;
    const cfg = getRoomConfig(roomVal);
    const cleanedSelected = formatBedNumber(selectedBedRaw);
    const selectedNum = getBaseBedNumber(selectedBedRaw);

    if (!roomVal) {
      bedSel.innerHTML = `<option value="">-- Chọn phòng trước --</option>`;
      bedSel.disabled = true;
      bedSel.value = "";
      return;
    }

    bedSel.disabled = false;

    if (!cfg) {
      let html = `<option value="">-- Chọn giường --</option>`;
      for (let i = 1; i <= 66; i++) {
        const code = formatBedDisplayCode(i);
        html += `<option value="${code}">${code}</option>`;
      }
      if (cleanedSelected && selectedNum == null) {
        html += `<option value="${esc(cleanedSelected)}">${esc(cleanedSelected)}</option>`;
      }
      bedSel.innerHTML = html;
      bedSel.value = selectedNum != null ? formatBedDisplayCode(selectedNum) : cleanedSelected || "";
      return;
    }

    // Map occupied beds in this room (excluding the patient currently being edited)
    const occupiedMap = new Map();
    for (const pt of state.db.patients) {
      if (editingPatientId && pt.id === editingPatientId) continue;
      if (normalizeRoomCode(pt.room) !== cfg.room) continue;
      const bNum = getBaseBedNumber(pt.bed);
      if (bNum != null) {
        if (!occupiedMap.has(bNum)) occupiedMap.set(bNum, []);
        occupiedMap.get(bNum).push(pt.name);
      }
    }

    let html = `<option value="">-- Chọn giường --</option>`;
    let matchedVal = "";
    for (const b of cfg.beds) {
      const code = formatBedDisplayCode(b);
      const occupants = occupiedMap.get(b);
      const label = occupants && occupants.length ? `${code} (ghép: ${occupants.join(", ")})` : code;
      html += `<option value="${code}">${esc(label)}</option>`;
      if (selectedNum === b) matchedVal = code;
    }

    if (cleanedSelected && !matchedVal) {
      const fallbackVal = selectedNum != null ? formatBedDisplayCode(selectedNum) : cleanedSelected;
      html += `<option value="${esc(fallbackVal)}">${esc(fallbackVal)}</option>`;
      matchedVal = fallbackVal;
    }

    bedSel.innerHTML = html;
    bedSel.value = matchedVal;
  }

  function openPatientModal(patientObj, prefillRoom) {
    const isEdit = Boolean(patientObj);
    $("patientModalTitle").textContent = isEdit ? "Cập nhật thông tin bệnh nhân" : "Thêm bệnh nhân mới";
    $("patientIdInput").value = isEdit ? patientObj.id : "";
    $("patientNameInput").value = isEdit ? patientObj.name : "";
    const chosenRoom = populatePatientRoomSelect(isEdit ? patientObj.room || "" : prefillRoom || "");
    populatePatientBedSelect(chosenRoom, isEdit ? patientObj.bed || "" : "", isEdit ? patientObj.id : null);
    $("patientYearInput").value = isEdit ? patientObj.birthYear || "" : "";
    $("patientGenderInput").value = isEdit ? patientObj.gender || "Nam" : "Nam";
    $("patientAdmissionDateInput").value = isEdit ? patientObj.admissionDate || "" : "";
    $("patientDeptDateInput").value = isEdit ? patientObj.deptAdmissionDate || "" : "";
    $("patientDiagnosisInput").value = isEdit ? patientObj.diagnosis || "" : "";
    $("patientSecondaryDiagnosisInput").value = isEdit ? patientObj.secondaryDiagnosis || "" : "";
    $("patientAllergyInput").value = isEdit ? patientObj.allergy || "" : "";
    $("patientNotesInput").value = isEdit ? patientObj.notes || "" : "";
    openModal("patientModal");
    $("patientNameInput").focus();
  }

  function openVitalsModal(patientId) {
    if (state.db.patients.length === 0) {
      showToast("Vui lòng thêm ít nhất 1 bệnh nhân trước khi ghi chỉ số.");
      openPatientModal(null);
      return;
    }
    $("vitalsEditIdInput").value = "";
    $("vitalsModalTitle").textContent = "Ghi nhận Sinh hiệu";
    $("vitalsSubmitBtn").textContent = "Lưu chỉ số";
    const targetId = patientId || state.selectedPatientId || state.db.patients[0].id;
    populatePatientSelect($("vitalsPatientSelect"), targetId, false);
    const now = new Date();
    const timeStr = S.formatTimeHM(now);
    $("vitalsDateInput").value = S.formatDateISO(now);
    $("vitalsTimeInput").value = timeStr;
    $("vitalsSessionSelect").value = S.guessSession(timeStr);
    $("vitalsSysInput").value = "";
    $("vitalsDiaInput").value = "";
    $("vitalsHrInput").value = "";
    $("vitalsRrInput").value = "";
    $("vitalsSpo2Input").value = "";
    $("vitalsTempInput").value = "";
    $("vitalsNoteInput").value = "";
    $("vitalsLiveAlert").classList.add("hidden");
    openModal("vitalsModal");
    $("vitalsSysInput").focus();
  }

  function openVitalsModalForEdit(vitalId) {
    const v = (state.db.vitals || []).find((x) => x.id === vitalId);
    if (!v) return;
    $("vitalsEditIdInput").value = v.id;
    $("vitalsModalTitle").textContent = "Chỉnh sửa Sinh hiệu (DHST)";
    $("vitalsSubmitBtn").textContent = "Lưu thay đổi";
    populatePatientSelect($("vitalsPatientSelect"), v.patientId, false);
    $("vitalsDateInput").value = v.date || S.formatDateISO(new Date());
    $("vitalsTimeInput").value = v.time || "";
    $("vitalsSessionSelect").value = v.session || S.guessSession(v.time);
    $("vitalsSysInput").value = v.sys != null ? v.sys : "";
    $("vitalsDiaInput").value = v.dia != null ? v.dia : "";
    $("vitalsHrInput").value = v.hr != null ? v.hr : "";
    $("vitalsRrInput").value = v.rr != null ? v.rr : "";
    $("vitalsSpo2Input").value = v.spo2 != null ? v.spo2 : "";
    $("vitalsTempInput").value = v.temp != null ? v.temp : "";
    $("vitalsNoteInput").value = v.note || "";
    updateVitalsLiveAlert();
    openModal("vitalsModal");
    $("vitalsSysInput").focus();
  }

  function updateVitalsLiveAlert() {
    const sys = Number($("vitalsSysInput").value);
    const dia = Number($("vitalsDiaInput").value);
    const hr = Number($("vitalsHrInput").value);
    const rr = $("vitalsRrInput").value;
    const spo2 = $("vitalsSpo2Input").value;
    const temp = $("vitalsTempInput").value;
    const box = $("vitalsLiveAlert");
    if (!sys || !dia || !hr) {
      box.classList.add("hidden");
      return;
    }
    const res = S.evaluateVitals(sys, dia, hr, rr, spo2, temp);
    const ext = formatVitalsExtraInline({ rr, spo2, temp });
    const mapStr = res.bpClass && res.bpClass.map ? ` · MAP ${res.bpClass.map}` : "";
    const summary = `${sys}/${dia} mmHg${mapStr} · Mạch ${hr} l/p${ext ? ` · ${ext}` : ""}`;
    const pid = $("vitalsPatientSelect").value;
    const pt = getPatientById(pid);
    const bpTarget = S.getPatientBpTargetVnha2026(pt, state.db.scoreLogs);
    const bpTag = res.bpClass ? res.bpClass.label : res.label;
    const severeHint = res.bpClass && res.bpClass.code === "severe" ? " — Kiểm tra TTCQĐ cấp (THA cấp cứu vs THA nặng)" : "";

    let dupHint = "";
    const editVitalId = $("vitalsEditIdInput").value;
    if (!editVitalId && pid) {
      const conf = S.inspectVitalConflict(state.db.vitals, {
        patientId: pid,
        date: $("vitalsDateInput").value || S.formatDateISO(new Date()),
        time: $("vitalsTimeInput").value || S.formatTimeHM(new Date()),
        sys,
        dia,
        hr,
        rr: rr !== "" ? Number(rr) : null,
        spo2: spo2 !== "" ? Number(spo2) : null,
        temp: temp !== "" ? Number(temp) : null,
        note: $("vitalsNoteInput").value.trim(),
      });
      if (conf.status === "duplicate" && conf.existing) {
        dupHint = ` · Trùng lần đo lúc ${conf.existing.time} — lưu sẽ tự bỏ qua`;
      } else if (conf.status === "update" && conf.existing) {
        dupHint = ` · Đã có lúc ${conf.existing.time} (${conf.existing.sys}/${conf.existing.dia} · M ${conf.existing.hr}) — lưu sẽ tự cập nhật đè`;
      }
    }

    box.className = `live-alert ${res.severity}`;
    box.textContent =
      res.severity === "normal"
        ? `${bpTag} (${summary}) · Mục tiêu VNHA 2026 (${bpTarget.contextTag}): ${bpTarget.targetShort}${dupHint}`
        : `Cảnh báo: ${res.label} (${summary})${severeHint} · Mục tiêu (${bpTarget.contextTag}): ${bpTarget.targetShort}${dupHint}`;
    box.classList.remove("hidden");
  }

  // Glucose Modal Helpers
  function setGlucoseSlot(slot) {
    $("glucoseSlotInput").value = slot;
    $("glucoseSlotChips").querySelectorAll(".chip").forEach((c) => c.classList.toggle("active", c.dataset.slot === slot));
    if (["06:00", "11:00", "17:00", "21:00"].includes(slot)) {
      $("glucoseTimeInput").value = slot;
    } else {
      $("glucoseTimeInput").value = S.formatTimeHM(new Date());
    }
  }

  function setGlucoseTxType(txType) {
    $("glucoseTxTypeInput").value = txType;
    $("glucoseTxTypeGroup").querySelectorAll(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.tx === txType));
    const detailGroup = $("glucoseTxDetailGroup");
    const detailInput = $("glucoseTxDetailInput");
    const detailLabel = $("glucoseTxDetailLabel");

    if (txType === "none") {
      detailGroup.classList.add("hidden");
      detailInput.required = false;
      detailInput.value = "";
    } else {
      detailGroup.classList.remove("hidden");
      detailInput.required = true;
      if (txType === "injection") {
        detailLabel.textContent = "Loại & Liều tiêm (UI) *";
        detailInput.placeholder = "VD: Actrapid 6 UI tiêm dưới da, hoặc Lantus 12 UI";
      } else if (txType === "oral") {
        detailLabel.textContent = "Tên thuốc viên & Liều dùng *";
        detailInput.placeholder = "VD: Metformin 850mg x 1 viên, Gliclazid 30mg";
      } else {
        detailLabel.textContent = "Thuốc viên + Liều tiêm *";
        detailInput.placeholder = "VD: Metformin 850mg x 1 viên + Lantus 12 UI";
      }
    }
  }

  function updateGlucoseLiveAlert() {
    const val = Number($("glucoseValueInput").value);
    const unit = $("glucoseUnitSelect").value;
    const box = $("glucoseLiveAlert");
    if (!val || val <= 0) {
      box.classList.add("hidden");
      return;
    }
    const res = S.evaluateGlucose(val, "mmol/L");
    box.className = `live-alert ${res.severity}`;
    box.textContent =
      res.severity === "normal"
        ? `${res.label} — ${val} mmol/L`
        : `Cảnh báo: ${res.label} — ${val} mmol/L`;
    box.classList.remove("hidden");
  }

  function openGlucoseModal(patientId) {
    if (state.db.patients.length === 0) {
      showToast("Vui lòng thêm ít nhất 1 bệnh nhân trước khi ghi đường huyết.");
      openPatientModal(null);
      return;
    }
    $("glucoseEditIdInput").value = "";
    $("glucoseModalTitle").textContent = "Đường máu mao mạch";
    $("glucoseSubmitBtn").textContent = "Lưu kết quả đường huyết";
    const targetId = patientId || state.selectedPatientId || state.db.patients[0].id;
    populatePatientSelect($("glucosePatientSelect"), targetId, false);
    const now = new Date();
    $("glucoseDateInput").value = S.formatDateISO(now);
    $("glucoseValueInput").value = "";
    $("glucoseUnitSelect").value = "mmol/L";
    $("glucoseNoteInput").value = "";
    $("glucoseLiveAlert").classList.add("hidden");

    // Pick closest standard slot by current hour
    const h = now.getHours();
    const defaultSlot = h < 9 ? "06:00" : h < 14 ? "11:00" : h < 19 ? "17:00" : "21:00";
    setGlucoseSlot(defaultSlot);
    setGlucoseTxType("none");

    openModal("glucoseModal");
    $("glucoseValueInput").focus();
  }

  function openGlucoseModalForEdit(glucoseId) {
    const g = (state.db.glucoseLogs || []).find((x) => x.id === glucoseId);
    if (!g) return;
    $("glucoseEditIdInput").value = g.id;
    $("glucoseModalTitle").textContent = "Chỉnh sửa Đường máu mao mạch";
    $("glucoseSubmitBtn").textContent = "Lưu thay đổi";
    populatePatientSelect($("glucosePatientSelect"), g.patientId, false);
    $("glucoseDateInput").value = g.date || S.formatDateISO(new Date());
    setGlucoseSlot(g.slot || "Bất kỳ");
    $("glucoseTimeInput").value = g.time || "";
    const mmolVal = S.toMmolL(g.value, g.unit || "mmol/L");
    $("glucoseValueInput").value = mmolVal;
    $("glucoseUnitSelect").value = "mmol/L";
    setGlucoseTxType(g.treatmentType || "none");
    $("glucoseTxDetailInput").value = g.treatmentDetail || "";
    $("glucoseNoteInput").value = g.note || "";
    updateGlucoseLiveAlert();
    openModal("glucoseModal");
    $("glucoseValueInput").focus();
  }

  // Nutrition Modal Helpers
  function updateNutritionPreview() {
    const score = Number($("nutritionScoreInput").value);
    const dateVal = $("nutritionDateInput").value || S.formatDateISO(new Date());
    const ev = S.evaluateNutritionScore(score);
    const nextDue = S.addDaysISO(dateVal, ev.intervalDays);

    $("nutritionScoreSelector").querySelectorAll(".score-btn").forEach((btn) => {
      btn.classList.toggle("active", Number(btn.dataset.score) === score);
    });

    const box = $("nutritionLivePreview");
    box.className = `live-alert ${ev.severity}`;
    box.innerHTML = `<strong>${esc(ev.level)}</strong> → ${esc(ev.ruleText)}.<br/>Ngày hẹn đánh giá lại tiếp theo: <strong>${S.formatDateVN(nextDue)}</strong>`;
  }

  function refreshNutritionModalHint() {
    const pid = $("nutritionPatientSelect").value;
    const hint = $("nutritionCurrentHint");
    if (!pid) {
      hint.classList.add("hidden");
      return;
    }
    const st = S.getPatientNutritionStatus(state.db.nutritionLogs, pid);
    if (st.hasAssessment && st.latest) {
      hint.innerHTML = `Đánh giá hiện tại: <strong>${st.latest.score} điểm</strong> (ngày ${S.formatDateVN(st.latest.date)}, hẹn lại ${S.formatDateVN(st.nextDueDate)}). Khi lưu mới, hệ thống sẽ tự động xóa đánh giá cũ và thay bằng kết quả mới.`;
      hint.classList.remove("hidden");
    } else {
      hint.classList.add("hidden");
    }
  }

  function openNutritionModal(patientId) {
    if (state.db.patients.length === 0) {
      showToast("Vui lòng thêm ít nhất 1 bệnh nhân trước khi đánh giá dinh dưỡng.");
      openPatientModal(null);
      return;
    }
    const targetId = patientId || state.selectedPatientId || state.db.patients[0].id;
    populatePatientSelect($("nutritionPatientSelect"), targetId, false);
    $("nutritionDateInput").value = S.formatDateISO(new Date());
    $("nutritionScoreInput").value = "0";
    $("nutritionNoteInput").value = "";
    refreshNutritionModalHint();
    updateNutritionPreview();
    openModal("nutritionModal");
  }

  // Medication Modal Helpers (with explicit Reason chips)
  function renderMedReasonChips(mode) {
    const chips = mode === "ADD" ? ADD_MED_REASON_CHIPS : WITHDRAW_MED_REASON_CHIPS;
    $("medReasonChips").innerHTML = chips
      .map((label) => `<button type="button" class="chip" data-reason-chip="${esc(label)}">+ ${esc(label)}</button>`)
      .join("");
  }

  function setMedModalMode(mode, prefillDrugName) {
    $("medActionTypeInput").value = mode;
    const isAdd = mode === "ADD";
    $("btnModeAddMed").classList.toggle("active", isAdd);
    $("btnModeWithdrawMed").classList.toggle("active", !isAdd);
    $("medModalTitle").textContent = isAdd ? "Thêm thuốc" : "Thu hồi";
    $("medSubmitBtn").textContent = isAdd ? "Lưu thuốc thêm" : "Xác nhận thu hồi";
    $("medSubmitBtn").className = isAdd ? "btn btn-success" : "btn btn-warning";
    $("medDosageGroup").classList.toggle("hidden", !isAdd);
    $("medSourceGroup").classList.toggle("hidden", !isAdd);
    $("medReasonLabel").textContent = "Lý do *";
    $("medReasonInput").placeholder = isAdd
      ? "VD: HA sáng còn cao, phối hợp thêm thuốc..."
      : "VD: Tác dụng phụ ho khan, đổi phác đồ...";

    renderMedReasonChips(mode);
    refreshWithdrawDropdown(prefillDrugName);
  }

  function refreshWithdrawDropdown(prefillDrugName) {
    const mode = $("medActionTypeInput").value;
    const group = $("withdrawActiveMedGroup");
    const sel = $("withdrawActiveMedSelect");
    const patientId = $("medPatientSelect").value;

    if (mode !== "WITHDRAW" || !patientId) {
      group.classList.add("hidden");
      return;
    }

    const activeMeds = S.computePatientMedications(state.db.medEvents, patientId).active;
    if (activeMeds.length === 0) {
      group.classList.add("hidden");
      return;
    }

    group.classList.remove("hidden");
    sel.innerHTML =
      `<option value="">— Chọn thuốc đang dùng (hoặc tự nhập bên dưới) —</option>` +
      activeMeds
        .map((m) => `<option value="${esc(m.medName)}">${esc(m.medName)}${m.dosage ? ` (${esc(m.dosage)})` : ""}</option>`)
        .join("");

    if (prefillDrugName) {
      sel.value = prefillDrugName;
      $("medNameInput").value = prefillDrugName;
    }
  }

  function openMedModal(mode, patientId, prefillDrugName) {
    if (state.db.patients.length === 0) {
      showToast("Vui lòng thêm ít nhất 1 bệnh nhân trước.");
      openPatientModal(null);
      return;
    }
    $("medEditIdInput").value = "";
    const targetId = patientId || state.selectedPatientId || state.db.patients[0].id;
    populatePatientSelect($("medPatientSelect"), targetId, false);
    const now = new Date();
    $("medDateInput").value = S.formatDateISO(now);
    $("medTimeInput").value = S.formatTimeHM(now);
    $("medNameInput").value = prefillDrugName || "";
    $("medDosageInput").value = "";
    $("medSourceTuTruc").checked = false;
    $("medSourceLinh").checked = false;
    $("medReasonInput").value = "";
    $("medNoteInput").value = "";
    $("medAutoHandoverCheck").checked = true;
    setMedModalMode(mode || "ADD", prefillDrugName);
    openModal("medModal");
    if (!prefillDrugName) $("medNameInput").focus();
    else $("medReasonInput").focus();
  }

  function openMedModalForEdit(medEventId) {
    const ev = (state.db.medEvents || []).find((m) => m.id === medEventId);
    if (!ev) return;
    $("medEditIdInput").value = ev.id;
    populatePatientSelect($("medPatientSelect"), ev.patientId, false);
    setMedModalMode(ev.action || "ADD", ev.medName);
    $("medModalTitle").textContent = ev.action === "WITHDRAW" ? "Chỉnh sửa Thu hồi thuốc" : "Chỉnh sửa Thêm thuốc";
    $("medSubmitBtn").textContent = "Lưu thay đổi";
    $("medNameInput").value = ev.medName || "";
    $("medDosageInput").value = ev.dosage || "";
    const srcStr = String(ev.source || "");
    $("medSourceTuTruc").checked = /tủ trực/i.test(srcStr);
    $("medSourceLinh").checked = /lĩnh/i.test(srcStr);
    $("medDateInput").value = ev.date || S.formatDateISO(new Date());
    $("medTimeInput").value = ev.time || "";
    $("medReasonInput").value = ev.reason || "";
    $("medNoteInput").value = ev.note || "";
    $("medAutoHandoverCheck").checked = false;
    openModal("medModal");
    $("medNameInput").focus();
  }

  function openDischargeModal(patientId) {
    const pt = getPatientById(patientId);
    if (!pt) return;
    const rb = formatRoomBed(pt);
    $("dischargePatientIdInput").value = pt.id;
    $("dischargePatientInfo").innerHTML = `Xác nhận bệnh nhân <strong>${esc(pt.name)}</strong>${rb ? ` (<strong>${esc(rb)}</strong>)` : ""} ra viện và xóa khỏi buồng?`;
    openModal("dischargeModal");
  }

  function dischargeAndRemovePatient(patientId) {
    const pt = getPatientById(patientId);
    if (!pt) return;
    state.db.dischargedLogs = state.db.dischargedLogs || [];
    state.db.dischargedLogs.push({
      id: S.generateId("dc"),
      date: S.formatDateISO(new Date()),
      name: pt.name,
      room: pt.room || "",
      bed: getPatientEffectiveBed(pt) || pt.bed || "",
      diagnosis: pt.diagnosis || "",
      dischargedAt: new Date().toISOString(),
    });
    state.db.patients = state.db.patients.filter((p) => p.id !== pt.id);
    state.db.vitals = state.db.vitals.filter((v) => v.patientId !== pt.id);
    state.db.glucoseLogs = (state.db.glucoseLogs || []).filter((g) => g.patientId !== pt.id);
    state.db.nutritionLogs = (state.db.nutritionLogs || []).filter((n) => n.patientId !== pt.id);
    state.db.medEvents = state.db.medEvents.filter((m) => m.patientId !== pt.id);
    state.db.tasks = state.db.tasks.filter((t) => t.patientId !== pt.id);
    state.db.roundLogs = (state.db.roundLogs || []).filter((r) => r.patientId !== pt.id);
    state.db.scoreLogs = (state.db.scoreLogs || []).filter((s) => s.patientId !== pt.id);
    saveDb();
    closeModal("dischargeModal");
    showToast(`Đã cho bệnh nhân ${pt.name} ra viện và xóa khỏi buồng.`);
    if (state.currentView === "patient-detail" && state.selectedPatientId === pt.id) {
      state.selectedPatientId = null;
      switchView("patients");
    } else {
      renderAll();
    }
  }

  function openTaskModal(patientId, dateStr) {
    populatePatientSelect($("taskPatientSelect"), patientId || "", true);
    $("taskDateInput").value = dateStr || state.handoverDate || S.formatDateISO(new Date());
    $("taskCategoryGroup")
      .querySelectorAll('input[type="checkbox"]')
      .forEach((chk, idx) => {
        chk.checked = idx === 0;
      });
    $("taskPrioritySelect").value = "normal";
    $("taskTitleInput").value = "";
    openModal("taskModal");
    $("taskTitleInput").focus();
  }

  // CONSOLIDATED HANDOVER FILE EXPORTERS (Selected Tasks -> Word .doc / PDF / CSV)
  function getSelectedHandoverTasks() {
    const dateStr = state.handoverDate;
    const selected = state.db.tasks
      .filter((t) => t.date === dateStr && state.selectedTaskIds.has(t.id))
      .slice();

    // Sort cleanly by Room -> Bed -> Priority so rounding handover follows ward order
    selected.sort((a, b) => {
      const pa = a.patientId ? getPatientById(a.patientId) : null;
      const pb = b.patientId ? getPatientById(b.patientId) : null;
      const ra = pa ? normalizeRoomGroup(pa.room).key : "zzzz";
      const rb = pb ? normalizeRoomGroup(pb.room).key : "zzzz";
      const rCmp = ra.localeCompare(rb, "vi", { numeric: true, sensitivity: "base" });
      if (rCmp !== 0) return rCmp;
      const ba = pa ? String(pa.bed || "") : "";
      const bb = pb ? String(pb.bed || "") : "";
      const bCmp = ba.localeCompare(bb, "vi", { numeric: true, sensitivity: "base" });
      if (bCmp !== 0) return bCmp;
      return priorityRank(b.priority) - priorityRank(a.priority);
    });
    return selected;
  }

  function buildConsolidatedHandoverHtml(selectedTasks, forWordDoc) {
    const dateStr = state.handoverDate;
    const shiftAuthor = $("handoverShiftInput").value.trim() || "Chưa ghi";

    const catSummary = new Map();
    for (const t of selectedTasks) {
      const cats =
        Array.isArray(t.categories) && t.categories.length > 0
          ? t.categories
          : t.category
          ? String(t.category).split(",").map((s) => s.trim()).filter(Boolean)
          : ["Công việc"];
      for (const c of cats) catSummary.set(c, (catSummary.get(c) || 0) + 1);
    }
    const summaryText = Array.from(catSummary.entries())
      .map(([k, v]) => `${esc(k)}: <strong>${v}</strong>`)
      .join(" · ");

    const prioLabel = (p) => (p === "urgent" ? "Khẩn" : p === "high" ? "Ưu tiên cao" : "Bình thường");

    const rowsHtml = selectedTasks
      .map((t, idx) => {
        const pt = t.patientId ? getPatientById(t.patientId) : null;
        const rb = pt ? formatRoomBed(pt) : "—";
        const catStr =
          Array.isArray(t.categories) && t.categories.length > 0
            ? t.categories.join(", ")
            : t.category || "Công việc";
        return `<tr>
          <td style="text-align:center;">${idx + 1}</td>
          <td>${esc(rb || "—")}</td>
          <td><strong>${esc(pt ? pt.name : "Chung")}</strong></td>
          <td>${esc(catStr)}</td>
          <td>${esc(prioLabel(t.priority))}</td>
          <td>${esc(t.title)}</td>
          <td style="text-align:center;">${t.done ? "☑ Đã xong" : "☐"}</td>
        </tr>`;
      })
      .join("");

    if (forWordDoc) {
      return `
        <h1>Phiếu Bàn Giao Chung</h1>
        <div class="meta">
          Ngày: <strong>${S.formatDateVN(dateStr)}</strong> &nbsp;|&nbsp;
          Ca trực / Người bàn giao: <strong>${esc(shiftAuthor)}</strong> &nbsp;|&nbsp;
          Xuất lúc: ${S.formatDateVN(S.formatDateISO(new Date()))} ${S.formatTimeHM(new Date())}
        </div>
        <div class="summary">
          <strong>Tổng số mục bàn giao: ${selectedTasks.length}</strong>${summaryText ? ` &nbsp;—&nbsp; ${summaryText}` : ""}
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:36px;text-align:center;">STT</th>
              <th style="width:95px;">Phòng / Giường</th>
              <th style="width:130px;">Bệnh nhân</th>
              <th style="width:135px;">Loại công việc</th>
              <th style="width:75px;">Ưu tiên</th>
              <th>Nội dung bàn giao</th>
              <th style="width:65px;text-align:center;">Ký nhận</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <table class="sig-table">
          <tr>
            <td>
              <strong>Người bàn giao</strong>
              <div class="sig-space"></div>
              <div>${esc(shiftAuthor)}</div>
            </td>
            <td>
              <strong>Người nhận bàn giao</strong>
              <div class="sig-space"></div>
              <div>(Ký và ghi rõ họ tên)</div>
            </td>
          </tr>
        </table>
      `;
    }

    return `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <div class="print-title">Phiếu Bàn Giao Chung</div>
            <div class="print-meta">Ngày: <strong>${S.formatDateVN(dateStr)}</strong> · Ca trực / Người bàn giao: <strong>${esc(shiftAuthor)}</strong></div>
            <div class="print-meta">Tổng cộng: <strong>${selectedTasks.length} mục</strong>${summaryText ? ` (${summaryText})` : ""}</div>
          </div>
          <div class="print-meta">In lúc: ${S.formatDateVN(S.formatDateISO(new Date()))} ${S.formatTimeHM(new Date())}</div>
        </div>
        <div class="print-section">
          <table class="print-table">
            <thead>
              <tr>
                <th style="width:32px;text-align:center;">STT</th>
                <th style="width:95px;">Phòng / Giường</th>
                <th style="width:130px;">Bệnh nhân</th>
                <th style="width:140px;">Loại công việc</th>
                <th style="width:75px;">Ưu tiên</th>
                <th>Nội dung bàn giao</th>
                <th style="width:68px;text-align:center;">Trạng thái</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
        <div class="print-signatures">
          <div class="print-sign-box">
            <strong>Người bàn giao</strong>
            <div class="print-sign-space"></div>
            <div>${esc(shiftAuthor)}</div>
          </div>
          <div class="print-sign-box">
            <strong>Người nhận bàn giao</strong>
            <div class="print-sign-space"></div>
            <div>(Ký và ghi rõ họ tên)</div>
          </div>
        </div>
      </div>
    `;
  }

  function exportSelectedHandoverDoc() {
    const selected = getSelectedHandoverTasks();
    if (selected.length === 0) {
      showToast("Vui lòng tích chọn ít nhất 1 mục bàn giao để xuất file.");
      return;
    }
    const html = buildConsolidatedHandoverHtml(selected, true);
    S.downloadDoc(`PhieuBanGiaoChung_${state.handoverDate}.doc`, html, `Phiếu Bàn Giao Chung - ${S.formatDateVN(state.handoverDate)}`);
    showToast(`Đã xuất file bàn giao chung (${selected.length} mục) dạng Word (.doc).`);
  }

  function printSelectedHandoverSheet() {
    const selected = getSelectedHandoverTasks();
    if (selected.length === 0) {
      showToast("Vui lòng tích chọn ít nhất 1 mục bàn giao để in / lưu PDF.");
      return;
    }
    $("printSheetArea").innerHTML = buildConsolidatedHandoverHtml(selected, false);
    window.print();
  }

  function exportSelectedHandoverCsv() {
    const selected = getSelectedHandoverTasks();
    if (selected.length === 0) {
      showToast("Vui lòng tích chọn ít nhất 1 mục bàn giao để xuất CSV.");
      return;
    }
    const headers = ["STT", "Ngày", "Phòng / Giường", "Bệnh nhân", "Loại công việc", "Mức độ ưu tiên", "Nội dung bàn giao", "Trạng thái"];
    const rows = selected.map((t, idx) => {
      const pt = t.patientId ? getPatientById(t.patientId) : null;
      const catStr =
        Array.isArray(t.categories) && t.categories.length > 0 ? t.categories.join(", ") : t.category || "";
      const prio = t.priority === "urgent" ? "Khẩn" : t.priority === "high" ? "Ưu tiên cao" : "Bình thường";
      return [idx + 1, t.date, pt ? formatRoomBed(pt) : "", pt ? pt.name : "Chung", catStr, prio, t.title, t.done ? "Đã xong" : "Chưa xong"];
    });
    S.downloadCsv(`BanGiaoChung_${state.handoverDate}.csv`, headers, rows);
    showToast(`Đã xuất file CSV bàn giao chung (${selected.length} mục).`);
  }

  // EXPORT / COPY DHST FOR NURSING HANDOVER
  function getExportVitalsRows() {
    const dateStr = $("exportVitalsDateInput").value || S.formatDateISO(new Date());
    const sessionFilter = state.exportVitalsSession;
    const roomFilter = $("exportVitalsRoomSelect").value || "all";
    const onlyMeasured = $("exportVitalsOnlyMeasured").checked;

    const orderedPts = getPatientsSortedByWard().filter((p) => {
      if (roomFilter === "all") return true;
      return normalizeRoomGroup(p.room).key === roomFilter;
    });

    const results = [];
    for (const p of orderedPts) {
      const readings = state.db.vitals
        .filter((v) => {
          if (v.patientId !== p.id || v.date !== dateStr) return false;
          if (sessionFilter === "all") return true;
          const sess = v.session || S.guessSession(v.time);
          return sess === sessionFilter;
        })
        .sort((a, b) => (a.time || "").localeCompare(b.time || ""));

      if (onlyMeasured && readings.length === 0) continue;
      results.push({ patient: p, roomGroup: normalizeRoomGroup(p.room), readings });
    }
    return { dateStr, sessionFilter, results };
  }

  function formatSingleVitalLine(v) {
    const parts = [`HA ${v.sys}/${v.dia} mmHg`, `Mạch ${v.hr} l/p`];
    if (v.rr != null && v.rr !== "") parts.push(`NT ${v.rr} l/p`);
    if (v.spo2 != null && v.spo2 !== "") parts.push(`SpO2 ${v.spo2}%`);
    if (v.temp != null && v.temp !== "") parts.push(`t° ${v.temp}°C`);
    return parts.join(" | ");
  }

  function buildExportVitalsPlainText() {
    const { dateStr, sessionFilter, results } = getExportVitalsRows();
    const sessLabel = sessionFilter === "all" ? "Cả ngày" : `Buổi ${sessionFilter}`;
    const lines = [`DHST BỆNH NHÂN — ${sessLabel} ngày ${S.formatDateVN(dateStr)}`];
    lines.push("----------------------------------------");

    if (results.length === 0) {
      lines.push("(Chưa có dữ liệu DHST trong khung giờ đã chọn)");
      return { text: lines.join("\n"), count: 0, results, dateStr, sessLabel };
    }

    let currentRoomKey = null;
    for (const item of results) {
      if (item.roomGroup.key !== currentRoomKey) {
        currentRoomKey = item.roomGroup.key;
        lines.push("");
        lines.push(`[${item.roomGroup.label}]`);
      }
      const bedStr = formatBedLabel(getPatientEffectiveBed(item.patient));
      const prefix = bedStr ? `${bedStr} - ${item.patient.name}` : item.patient.name;
      if (item.readings.length === 0) {
        lines.push(`• ${prefix}: Chưa đo`);
      } else if (item.readings.length === 1) {
        const v = item.readings[0];
        lines.push(`• ${prefix}${v.time ? ` (${v.time})` : ""}: ${formatSingleVitalLine(v)}`);
      } else {
        lines.push(`• ${prefix}:`);
        for (const v of item.readings) {
          lines.push(`   - ${v.time || "--:--"} (${v.session || S.guessSession(v.time)}): ${formatSingleVitalLine(v)}`);
        }
      }
    }

    return { text: lines.join("\n"), count: results.length, results, dateStr, sessLabel };
  }

  function refreshExportVitalsModal() {
    const { text, count, dateStr, sessLabel } = buildExportVitalsPlainText();
    $("exportVitalsPreviewBox").value = text;
    $("exportVitalsCountLabel").textContent = `Bản xem trước (${count} bệnh nhân — ${sessLabel} ${S.formatDateVN(dateStr)})`;
    $("exportVitalsSessionPills")
      .querySelectorAll("[data-ev-session]")
      .forEach((btn) => btn.classList.toggle("active", btn.dataset.evSession === state.exportVitalsSession));
  }

  // =========================================================================
  // WORD (.doc / .docx) CLINICAL IMPORTER & LIVE TEMPLATE GENERATOR
  // =========================================================================
  function downloadWordImportTemplate(mode) {
    if (!WI) return;
    const dateISO = ($("wordImportDateInput") && $("wordImportDateInput").value) || S.formatDateISO(new Date());
    const fixedPt = state.wordImport.fixedPatientId ? getPatientById(state.wordImport.fixedPatientId) : null;

    if (mode === "blank") {
      const inner = WI.buildWordTemplateInnerHtml(null, { dateISO, getEffectiveBedFn: getPatientEffectiveBed });
      S.downloadDoc(`Mau_Nhap_DHST_DuongMau_Trong.doc`, "Mẫu nhập DHST & Đường máu", inner);
      showToast("Đã tải file mẫu .doc trống.");
      return;
    }

    if (fixedPt) {
      const inner = WI.buildWordTemplateInnerHtml([fixedPt], {
        dateISO,
        singlePatient: true,
        getEffectiveBedFn: getPatientEffectiveBed,
      });
      const safeName = fixedPt.name.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 32);
      S.downloadDoc(`Mau_Nhap_${safeName}_${dateISO}.doc`, `Mẫu nhập — ${fixedPt.name}`, inner);
      showToast(`Đã tải mẫu .doc cho ${fixedPt.name}.`);
      return;
    }

    const ordered = getPatientsSortedByWard();
    const inner = WI.buildWordTemplateInnerHtml(ordered, {
      dateISO,
      singlePatient: false,
      getEffectiveBedFn: getPatientEffectiveBed,
    });
    S.downloadDoc(`Mau_Nhap_DHST_DuongMau_${dateISO}.doc`, `Mẫu nhập DHST & Đường máu (${S.formatDateVN(dateISO)})`, inner);
    showToast(ordered.length ? `Đã tải mẫu .doc có sẵn ${ordered.length} bệnh nhân hiện tại.` : "Đã tải file mẫu .doc.");
  }

  function showWordImportAlert(msg, severity) {
    const el = $("wordImportAlert");
    if (!el) return;
    if (!msg) {
      el.classList.add("hidden");
      return;
    }
    el.className = `live-alert ${severity || "warning"}`;
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function openWordImportModal(fixedPatientId) {
    const targetId = fixedPatientId || "";
    state.wordImport.fixedPatientId = targetId;
    state.wordImport.records = [];
    state.wordImport.lastTables = null;
    state.wordImport.lastSourceLabel = "";

    $("wordImportDateInput").value = S.formatDateISO(new Date());
    $("wordImportFileInput").value = "";
    $("wordImportFileStatus").textContent = "Hỗ trợ file .doc mẫu, .docx, Word 97–2003 (.doc) — tự tách bảng DHST & Đường máu";
    $("wordImportPasteBox").innerHTML = "";
    $("wordImportPasteDetails").open = false;
    $("wordImportPreviewWrap").classList.add("hidden");
    $("wordImportPreviewBody").innerHTML = "";
    $("btnConfirmWordImport").disabled = true;
    $("btnConfirmWordImport").textContent = "Nhập bản ghi đã chọn";
    showWordImportAlert("", "");

    const banner = $("wordImportTargetBanner");
    const fixedPt = targetId ? getPatientById(targetId) : null;
    if (fixedPt) {
      const rb = formatRoomBedCompact(fixedPt);
      banner.innerHTML = `Đang nhập cho bệnh nhân: <strong>${esc(fixedPt.name)}</strong>${rb ? ` (${esc(rb)})` : ""} — các dòng không ghi tên/giường sẽ tự gắn vào hồ sơ này.`;
      banner.classList.remove("hidden");
      $("btnDownloadWordTplWard").textContent = "Tải mẫu .doc (BN này)";
    } else {
      banner.classList.add("hidden");
      $("btnDownloadWordTplWard").textContent = "Tải mẫu .doc (BN hiện tại)";
    }

    openModal("wordImportModal");
  }

  function processWordImportTables(tables, sourceLabel) {
    if (!WI) return;
    state.wordImport.lastTables = tables;
    state.wordImport.lastSourceLabel = sourceLabel || "";

    if (!tables || tables.length === 0) {
      state.wordImport.records = [];
      $("wordImportPreviewWrap").classList.add("hidden");
      $("btnConfirmWordImport").disabled = true;
      showWordImportAlert("Không tìm thấy bảng dữ liệu nào trong file/nội dung vừa chọn. Hãy dùng file mẫu .doc quy ước hoặc kiểm tra lại tiêu đề cột (Huyết áp, Mạch, Đường máu, 06:00...).", "danger");
      return;
    }

    const defaultDate = $("wordImportDateInput").value || S.formatDateISO(new Date());
    const parsed = WI.parseClinicalTables(tables, state.db, {
      defaultDate,
      fixedPatientId: state.wordImport.fixedPatientId,
      getEffectiveBedFn: getPatientEffectiveBed,
    });

    state.wordImport.records = parsed.records;

    if (parsed.records.length === 0) {
      $("wordImportPreviewWrap").classList.add("hidden");
      $("btnConfirmWordImport").disabled = true;
      showWordImportAlert(
        parsed.recognizedTables === 0
          ? `Tìm thấy ${parsed.totalTables} bảng nhưng chưa khớp cột chuẩn (Huyết áp / Mạch / Đường máu / 06:00–21:00).`
          : `Đã nhận diện ${parsed.recognizedTables} bảng mẫu nhưng chưa có dòng chỉ số hợp lệ nào được điền.`,
        "warning"
      );
      return;
    }

    const unmatched = parsed.records.filter((r) => !r.patientId).length;
    if (unmatched > 0) {
      showWordImportAlert(`Có ${unmatched} dòng chưa tự khớp bệnh nhân (tô nền vàng) — bác sĩ chọn nhanh bệnh nhân ở cột Bệnh nhân để nhập hoặc bỏ tích để bỏ qua.`, "warning");
    } else {
      showWordImportAlert("", "");
    }

    renderWordImportPreview();
  }

  async function handleWordImportFile(file) {
    if (!file || !WI) return;
    $("wordImportFileStatus").textContent = `Đang đọc: ${file.name}...`;
    showWordImportAlert("", "");
    try {
      const res = await WI.extractTablesFromFile(file);
      const fmtLabels = {
        docx: ".docx",
        "doc-html": ".doc (HTML)",
        "doc-binary": ".doc (Word 97–2003)",
        "word-xml": ".doc (Word XML)",
        text: "Văn bản bảng",
      };
      $("wordImportFileStatus").textContent = `Đã quét: ${file.name} (${fmtLabels[res.format] || res.format} · ${res.tables.length} bảng)`;
      processWordImportTables(res.tables, file.name);
    } catch (err) {
      console.error("Word import error:", err);
      $("wordImportFileStatus").textContent = `Lỗi đọc file: ${file.name}`;
      state.wordImport.records = [];
      $("wordImportPreviewWrap").classList.add("hidden");
      $("btnConfirmWordImport").disabled = true;
      showWordImportAlert(err && err.message ? err.message : "Không thể đọc file Word này. Thử lưu lại dưới dạng .docx hoặc dán trực tiếp bảng từ Word.", "danger");
    }
  }

  function renderWordImportPreview() {
    const recs = state.wordImport.records || [];
    const wrap = $("wordImportPreviewWrap");
    const body = $("wordImportPreviewBody");
    const btnConfirm = $("btnConfirmWordImport");

    if (recs.length === 0) {
      wrap.classList.add("hidden");
      btnConfirm.disabled = true;
      btnConfirm.textContent = "Nhập bản ghi đã chọn";
      return;
    }

    wrap.classList.remove("hidden");
    const orderedPts = getPatientsSortedByWard();
    const ptOptionsBase = orderedPts.map((p) => ({
      id: p.id,
      label: formatPatientOptionLabel(p),
    }));

    let vitalCount = 0;
    let glCount = 0;
    let dupCount = 0;
    let updateCount = 0;
    let unmatchedCount = 0;
    let selectedValid = 0;

    body.innerHTML = recs
      .map((rec) => {
        const status = rec.dupStatus || (rec.isDuplicate ? "duplicate" : "new");
        if (rec.kind === "vital") vitalCount++;
        else glCount++;
        if (status === "duplicate") dupCount++;
        if (status === "update") updateCount++;
        if (!rec.patientId) unmatchedCount++;
        if (rec.selected && rec.patientId) selectedValid++;

        const rowCls = !rec.patientId
          ? "word-imp-row-unmatched"
          : status === "duplicate"
          ? "word-imp-row-dup"
          : "";

        const statusBadge =
          status === "duplicate"
            ? `<span class="badge badge-neutral" title="${esc(rec.conflictNote || "Trùng dữ liệu đã có")}">Trùng</span>`
            : status === "update"
            ? `<span class="badge badge-warning" title="${esc(rec.conflictNote || "Cùng mốc giờ — sẽ tự cập nhật đè")}">Cập nhật</span>`
            : "";

        const ptOpts =
          `<option value="">— Chọn bệnh nhân —</option>` +
          ptOptionsBase
            .map((o) => `<option value="${esc(o.id)}" ${o.id === rec.patientId ? "selected" : ""}>${esc(o.label)}</option>`)
            .join("");

        let metricHtml = "";
        let extraHtml = "";
        if (rec.kind === "vital") {
          const d = rec.data;
          const ev = S.evaluateVitals(d.sys, d.dia, d.hr, d.rr, d.spo2, d.temp);
          const ext = formatVitalsExtraInline(d);
          metricHtml = `
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${d.sys}/${d.dia}</strong> · M ${d.hr}${rec.hrMissing ? ` <span class="muted">(mặc định)</span>` : ""}${ext ? ` · ${esc(ext)}` : ""}
              ${severityBadgeHtml(ev)}
              ${statusBadge}
            </div>
            ${status === "update" && rec.conflictNote ? `<div class="muted" style="font-size:11px;margin-top:2px;">${esc(rec.conflictNote)}</div>` : ""}`;
          extraHtml = esc(d.note || "—");
        } else {
          const d = rec.data;
          const ev = S.evaluateGlucose(d.value, d.unit);
          metricHtml = `
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${d.value} mmol/L</strong>
              ${severityBadgeHtml(ev)}
              ${statusBadge}
            </div>
            ${status === "update" && rec.conflictNote ? `<div class="muted" style="font-size:11px;margin-top:2px;">${esc(rec.conflictNote)}</div>` : ""}`;
          const notePart = d.note ? `<div class="muted" style="margin-top:2px;">${esc(d.note)}</div>` : "";
          extraHtml = `${txBadgeHtml(d)}${notePart}`;
        }

        const timeLabel = `${formatShortDateVN(rec.data.date)} · ${esc(rec.data.time)}`;
        const subTime = rec.kind === "vital" ? rec.data.session : rec.data.slot;

        return `
          <tr class="${rowCls}">
            <td style="text-align:center;">
              <input type="checkbox" ${rec.selected && rec.patientId ? "checked" : ""} ${!rec.patientId ? "disabled" : ""} data-wi-toggle="${esc(rec.id)}" />
            </td>
            <td>
              <select class="word-imp-pt-select ${!rec.patientId ? "needs-match" : ""}" data-wi-pt="${esc(rec.id)}">${ptOpts}</select>
              ${!rec.patientId ? `<div class="muted" style="font-size:11px;margin-top:2px;">File: ${esc(rec.rawLabel)}</div>` : ""}
            </td>
            <td><span class="badge ${rec.kind === "vital" ? "badge-info" : "badge-purple"}">${rec.kind === "vital" ? "DHST" : "ĐM"}</span></td>
            <td><strong>${timeLabel}</strong><div class="muted" style="font-size:11px;">${esc(subTime || "")}</div></td>
            <td>${metricHtml}</td>
            <td>${extraHtml}</td>
          </tr>
        `;
      })
      .join("");

    const parts = [];
    if (vitalCount) parts.push(`${vitalCount} DHST`);
    if (glCount) parts.push(`${glCount} Đường máu`);
    if (updateCount) parts.push(`${updateCount} cập nhật đè`);
    if (unmatchedCount) parts.push(`${unmatchedCount} chưa khớp BN`);
    if (dupCount) parts.push(`${dupCount} trùng (đã bỏ chọn)`);
    $("wordImportSummary").textContent = `Quét được ${recs.length} dòng (${parts.join(" · ")}) · Đang chọn: ${selectedValid}`;

    btnConfirm.disabled = selectedValid === 0;
    btnConfirm.textContent = selectedValid > 0 ? `Nhập ${selectedValid} bản ghi đã chọn` : "Nhập bản ghi đã chọn";
    applyResponsiveTableLabels();
  }

  function confirmWordImport() {
    const recs = (state.wordImport.records || []).filter((r) => r.selected && r.patientId);
    if (recs.length === 0) return;

    let insertedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const touchedPatients = new Set();

    state.db.vitals = state.db.vitals || [];
    state.db.glucoseLogs = state.db.glucoseLogs || [];

    for (const rec of recs) {
      if (rec.kind === "vital") {
        const d = rec.data;
        const res = S.upsertVitalInDb(state.db, {
          patientId: rec.patientId,
          date: d.date,
          time: d.time,
          session: d.session || S.guessSession(d.time),
          sys: d.sys,
          dia: d.dia,
          hr: d.hr,
          rr: d.rr,
          spo2: d.spo2,
          temp: d.temp,
          note: d.note || "",
        });
        if (res.action === "inserted") {
          insertedCount++;
          touchedPatients.add(rec.patientId);
        } else if (res.action === "updated" || res.action === "merged") {
          updatedCount++;
          touchedPatients.add(rec.patientId);
        } else {
          skippedCount++;
        }
        if (res.action !== "skipped" && S.evaluateVitals(d.sys, d.dia, d.hr, d.rr, d.spo2, d.temp).isAbnormal) {
          clearPriorityDismissalToday(rec.patientId);
        }
      } else {
        const d = rec.data;
        const res = S.upsertGlucoseInDb(state.db, {
          patientId: rec.patientId,
          date: d.date,
          time: d.time,
          slot: d.slot || "Bất kỳ",
          value: d.value,
          unit: "mmol/L",
          treatmentType: d.treatmentType || "none",
          treatmentDetail: d.treatmentDetail || "",
          note: d.note || "",
        });
        if (res.action === "inserted") {
          insertedCount++;
          touchedPatients.add(rec.patientId);
        } else if (res.action === "updated" || res.action === "merged") {
          updatedCount++;
          touchedPatients.add(rec.patientId);
        } else {
          skippedCount++;
        }
        if (res.action !== "skipped" && S.evaluateGlucose(d.value, "mmol/L").isAbnormal) {
          clearPriorityDismissalToday(rec.patientId);
        }
      }
    }

    state.db.meta.isSampleData = false;
    saveDb();
    closeModal("wordImportModal");
    renderAll();

    const msgParts = [];
    if (insertedCount) msgParts.push(`${insertedCount} thêm mới`);
    if (updatedCount) msgParts.push(`${updatedCount} cập nhật/gộp`);
    if (skippedCount) msgParts.push(`${skippedCount} bỏ qua trùng`);
    showToast(`Kết quả nhập Word: ${msgParts.join(" · ")}${touchedPatients.size ? ` (${touchedPatients.size} BN)` : ""}.`);
  }

  function openExportVitalsModal(defaultDate) {
    const targetDate = defaultDate || S.formatDateISO(new Date());
    $("exportVitalsDateInput").value = targetDate;

    // Populate rooms dropdown
    const roomMap = new Map();
    for (const p of getPatientsSortedByWard()) {
      const rg = normalizeRoomGroup(p.room);
      if (!roomMap.has(rg.key)) roomMap.set(rg.key, rg.label);
    }
    $("exportVitalsRoomSelect").innerHTML =
      `<option value="all">Tất cả phòng</option>` +
      Array.from(roomMap.entries())
        .map(([k, lbl]) => `<option value="${esc(k)}">${esc(lbl)}</option>`)
        .join("");

    // Default to "Sáng" if morning readings exist on that date, otherwise "all"
    const hasMorning = state.db.vitals.some(
      (v) => v.date === targetDate && (v.session || S.guessSession(v.time)) === "Sáng"
    );
    state.exportVitalsSession = hasMorning ? "Sáng" : "all";
    $("exportVitalsOnlyMeasured").checked = true;

    refreshExportVitalsModal();
    openModal("exportVitalsModal");
  }

  function buildExportVitalsTableHtml(forWordDoc) {
    const { results, dateStr, sessLabel } = buildExportVitalsPlainText();
    const rowsHtml =
      results.length === 0
        ? `<tr><td colspan="9" style="text-align:center;">Không có dữ liệu DHST trong khung giờ đã chọn.</td></tr>`
        : results
            .flatMap((item, pIdx) => {
              const rb = formatRoomBed(item.patient) || "—";
              if (item.readings.length === 0) {
                return `<tr>
                  <td style="text-align:center;">${pIdx + 1}</td>
                  <td>${esc(rb)}</td>
                  <td><strong>${esc(item.patient.name)}</strong></td>
                  <td colspan="6" style="color:#666;">Chưa đo</td>
                </tr>`;
              }
              return item.readings.map((v, rIdx) => {
                const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
                return `<tr>
                  <td style="text-align:center;">${rIdx === 0 ? pIdx + 1 : ""}</td>
                  <td>${rIdx === 0 ? esc(rb) : ""}</td>
                  <td><strong>${rIdx === 0 ? esc(item.patient.name) : ""}</strong></td>
                  <td>${esc(v.time || "")}</td>
                  <td><strong>${v.sys}/${v.dia}</strong></td>
                  <td><strong>${v.hr}</strong></td>
                  <td>${v.rr != null && v.rr !== "" ? v.rr : "—"}</td>
                  <td>${v.spo2 != null && v.spo2 !== "" ? `${v.spo2}%` : "—"}</td>
                  <td>${v.temp != null && v.temp !== "" ? `${v.temp}°C` : "—"}</td>
                </tr>`;
              });
            })
            .join("");

    if (forWordDoc) {
      return `
        <h1>Bảng Tổng Hợp Dấu Hiệu Sinh Tồn (DHST)</h1>
        <div class="meta">${esc(sessLabel)} ngày <strong>${S.formatDateVN(dateStr)}</strong> &nbsp;|&nbsp; Số bệnh nhân: <strong>${results.length}</strong></div>
        <table>
          <thead>
            <tr>
              <th style="width:30px;text-align:center;">STT</th>
              <th style="width:105px;">Phòng / Giường</th>
              <th style="width:155px;">Họ và tên</th>
              <th style="width:55px;">Giờ</th>
              <th style="width:82px;">HA (mmHg)</th>
              <th style="width:65px;">Mạch (l/p)</th>
              <th style="width:60px;">NT (l/p)</th>
              <th style="width:65px;">SpO2 (%)</th>
              <th style="width:65px;">t° (°C)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;
    }

    return `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <div class="print-title">Bảng Tổng Hợp Dấu Hiệu Sinh Tồn (DHST)</div>
            <div class="print-meta">${esc(sessLabel)} ngày <strong>${S.formatDateVN(dateStr)}</strong> · Tổng số: <strong>${results.length} bệnh nhân</strong></div>
          </div>
          <div class="print-meta">In lúc: ${S.formatDateVN(S.formatDateISO(new Date()))} ${S.formatTimeHM(new Date())}</div>
        </div>
        <div class="print-section">
          <table class="print-table">
            <thead>
              <tr>
                <th style="width:30px;text-align:center;">STT</th>
                <th style="width:105px;">Phòng / Giường</th>
                <th style="width:155px;">Họ và tên</th>
                <th style="width:55px;">Giờ</th>
                <th style="width:82px;">HA (mmHg)</th>
                <th style="width:65px;">Mạch (l/p)</th>
                <th style="width:60px;">NT (l/p)</th>
                <th style="width:65px;">SpO2 (%)</th>
                <th style="width:65px;">t° (°C)</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      </div>
    `;
  }

  // PRINT / PDF GENERATORS
  function printDailyHandoverSheet() {
    const dateStr = state.handoverDate;
    const shiftAuthor = $("handoverShiftInput").value.trim() || "Chưa ghi";
    const dayMeds = state.db.medEvents.filter((e) => e.date === dateStr);
    const added = dayMeds.filter((e) => e.action === "ADD");
    const withdrawn = dayMeds.filter((e) => e.action === "WITHDRAW");
    const tasks = state.db.tasks.filter((t) => t.date === dateStr);
    const dayGl = (state.db.glucoseLogs || []).filter((g) => g.date === dateStr);
    const nutDueList = state.db.patients
      .map((p) => ({ p, st: S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, dateStr) }))
      .filter((x) => x.st.needsAction);

    const addedRows =
      added.length === 0
        ? `<tr><td colspan="5" style="text-align:center;">Không có thuốc mới thêm trong ngày.</td></tr>`
        : added
            .map((e, idx) => {
              const pt = getPatientById(e.patientId);
              return `<tr>
                <td>${idx + 1}</td>
                <td><strong>${esc(pt ? pt.name : "—")}</strong><br/><small>${esc(formatRoomBed(pt))}</small></td>
                <td><strong>${esc(e.medName)}</strong>${e.source ? ` <small>[${esc(e.source)}]</small>` : ""}</td>
                <td>${esc(e.dosage || "—")}</td>
                <td>${esc(e.reason || "—")}${e.note ? `<br/><small>Ghi chú: ${esc(e.note)}</small>` : ""}</td>
              </tr>`;
            })
            .join("");

    const withdrawnRows =
      withdrawn.length === 0
        ? `<tr><td colspan="4" style="text-align:center;">Không có thuốc thu hồi trong ngày.</td></tr>`
        : withdrawn
            .map((e, idx) => {
              const pt = getPatientById(e.patientId);
              return `<tr>
                <td>${idx + 1}</td>
                <td><strong>${esc(pt ? pt.name : "—")}</strong><br/><small>${esc(formatRoomBed(pt))}</small></td>
                <td><strong>${esc(e.medName)}</strong></td>
                <td>${esc(e.reason || "—")}${e.note ? `<br/><small>Ghi chú: ${esc(e.note)}</small>` : ""}</td>
              </tr>`;
            })
            .join("");

    const nutDueRows =
      nutDueList.length === 0
        ? `<tr><td colspan="4" style="text-align:center;">Không có bệnh nhân đến hạn đánh giá dinh dưỡng trong ngày này.</td></tr>`
        : nutDueList
            .map(({ p, st }, idx) => {
              const lastStr = st.hasAssessment ? `${S.formatDateVN(st.latest.date)} (${st.latest.score} điểm - chu kỳ ${st.evalInfo.intervalDays} ngày)` : "Chưa đánh giá";
              return `<tr>
                <td>${idx + 1}</td>
                <td><strong>${esc(p.name)}</strong><br/><small>${esc(formatRoomBed(p))}</small></td>
                <td>${esc(lastStr)}</td>
                <td><strong>${esc(st.reminderLabel)}</strong></td>
              </tr>`;
            })
            .join("");

    const glPatients = state.db.patients.filter((p) => dayGl.some((g) => g.patientId === p.id));
    const fmtGlCell = (logs) =>
      logs.length === 0
        ? "—"
        : logs
            .map((g) => {
              const ev = S.evaluateGlucose(g.value, g.unit);
              return `<strong>${ev.mmol}</strong> (${esc(g.time || "")}) — ${esc(S.formatGlucoseTreatment(g))}`;
            })
            .join("<br/>");
    const glRows =
      glPatients.length === 0
        ? `<tr><td colspan="6" style="text-align:center;">Không có kết quả đường huyết mao mạch trong ngày.</td></tr>`
        : glPatients
            .map((p) => {
              const pLogs = dayGl.filter((g) => g.patientId === p.id).sort((a, b) => (a.time || "").localeCompare(b.time || ""));
              return `<tr>
                <td><strong>${esc(p.name)}</strong><br/><small>${esc(formatRoomBed(p))}</small></td>
                <td>${fmtGlCell(pLogs.filter((g) => g.slot === "06:00"))}</td>
                <td>${fmtGlCell(pLogs.filter((g) => g.slot === "11:00"))}</td>
                <td>${fmtGlCell(pLogs.filter((g) => g.slot === "17:00"))}</td>
                <td>${fmtGlCell(pLogs.filter((g) => g.slot === "21:00"))}</td>
                <td>${fmtGlCell(pLogs.filter((g) => !["06:00", "11:00", "17:00", "21:00"].includes(g.slot)))}</td>
              </tr>`;
            })
            .join("");

    const taskRows =
      tasks.length === 0
        ? `<tr><td colspan="5" style="text-align:center;">Không có công việc bàn giao thêm.</td></tr>`
        : tasks
            .map((t, idx) => {
              const pt = t.patientId ? getPatientById(t.patientId) : null;
              return `<tr>
                <td>${idx + 1}</td>
                <td>${t.done ? "☑ Đã xong" : "☐ Cần thực hiện"}</td>
                <td>${esc(t.category || "")}</td>
                <td>${pt ? esc(pt.name) : "Chung"}</td>
                <td>${esc(t.title)}</td>
              </tr>`;
            })
            .join("");

    const vitalsRows =
      state.db.patients.length === 0
        ? `<tr><td colspan="4" style="text-align:center;">Chưa có bệnh nhân nào trong hệ thống.</td></tr>`
        : state.db.patients
            .map((p, idx) => {
              const dvs = state.db.vitals
                .filter((v) => v.patientId === p.id && v.date === dateStr)
                .sort((a, b) => (a.time || "").localeCompare(b.time || ""));
              const activeMeds = S.computePatientMedications(state.db.medEvents, p.id).active;
              const vitalsTxt =
                dvs.length === 0
                  ? "Chưa đo trong ngày"
                  : dvs
                      .map((v) => {
                        const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
                        const ext = formatVitalsExtraInline(v);
                        return `${esc(v.time || "")} (${esc(v.session || "")}): HA ${v.sys}/${v.dia}, Mạch ${v.hr}${ext ? `, ${esc(ext)}` : ""} [${esc(ev.label)}]${v.note ? ` - ${esc(v.note)}` : ""}`;
                      })
                      .join("<br/>");
              const medsTxt =
                activeMeds.length === 0
                  ? "—"
                  : activeMeds.map((m) => `${esc(m.medName)}${m.dosage ? ` (${esc(m.dosage)})` : ""}`).join("; ");

              return `<tr>
                <td>${idx + 1}</td>
                <td><strong>${esc(p.name)}</strong><br/><small>${esc(formatRoomBed(p))}</small></td>
                <td>${vitalsTxt}</td>
                <td>${medsTxt}</td>
              </tr>`;
            })
            .join("");

    $("printSheetArea").innerHTML = `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <div class="print-title">Phiếu Theo Dõi Điều Trị &amp; Bàn Giao Trong Ngày</div>
            <div class="print-meta">Ngày: <strong>${S.formatDateVN(dateStr)}</strong> · Ca trực / Người lập: <strong>${esc(shiftAuthor)}</strong></div>
          </div>
          <div class="print-meta">In lúc: ${S.formatDateVN(S.formatDateISO(new Date()))} ${S.formatTimeHM(new Date())}</div>
        </div>

        <div class="print-section">
          <h3>1. Thuốc mới thêm &amp; bàn giao trong ngày (${added.length})</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th>Bệnh nhân</th><th>Tên thuốc</th><th>Liều dùng</th><th>Lý do thêm / Ghi chú</th></tr></thead>
            <tbody>${addedRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>2. Thuốc thu hồi / ngưng dùng trong ngày (${withdrawn.length})</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th>Bệnh nhân</th><th>Tên thuốc thu hồi</th><th>Lý do thu hồi / Ghi chú</th></tr></thead>
            <tbody>${withdrawnRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>3. Nhắc đánh giá dinh dưỡng đến hạn / quá hạn (${nutDueList.length})</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th>Bệnh nhân</th><th>Đánh giá gần nhất</th><th>Trạng thái nhắc lịch</th></tr></thead>
            <tbody>${nutDueRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>4. Theo dõi Đường huyết mao mạch &amp; Liều tiêm / Thuốc viên ngày ${S.formatDateVN(dateStr)} (mmol/L)</h3>
          <table class="print-table">
            <thead><tr><th>Bệnh nhân</th><th>06:00</th><th>11:00</th><th>17:00</th><th>21:00</th><th>Bất kỳ</th></tr></thead>
            <tbody>${glRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>5. Công việc &amp; Dặn dò bàn giao (${tasks.length})</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th style="width:105px;">Trạng thái</th><th style="width:125px;">Phân loại</th><th style="width:125px;">Bệnh nhân</th><th>Nội dung bàn giao</th></tr></thead>
            <tbody>${taskRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>6. Tổng hợp theo dõi Huyết áp, Nhịp tim &amp; Đơn thuốc hiện tại</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th style="width:140px;">Bệnh nhân</th><th>Kết quả đo sinh hiệu ngày ${S.formatDateVN(dateStr)}</th><th>Đơn thuốc đang dùng</th></tr></thead>
            <tbody>${vitalsRows}</tbody>
          </table>
        </div>

        <div class="print-signatures">
          <div class="print-sign-box">
            <strong>Người lập phiếu / Bàn giao</strong>
            <div class="print-sign-space"></div>
            <div>${esc(shiftAuthor)}</div>
          </div>
          <div class="print-sign-box">
            <strong>Người nhận bàn giao / Xác nhận</strong>
            <div class="print-sign-space"></div>
            <div>(Ký và ghi rõ họ tên)</div>
          </div>
        </div>
      </div>
    `;

    window.print();
  }

  function printPatientTrackingSheet(patientId) {
    const pt = getPatientById(patientId);
    if (!pt) return;
    const vitals = getPatientVitals(pt.id);
    const glucoses = getPatientGlucose(pt.id);
    const medSum = S.computePatientMedications(state.db.medEvents, pt.id);
    const nutStatus = S.getPatientNutritionStatus(state.db.nutritionLogs, pt.id);

    const activeRows =
      medSum.active.length === 0
        ? `<tr><td colspan="4" style="text-align:center;">Không có thuốc đang sử dụng.</td></tr>`
        : medSum.active
            .map(
              (m, i) => `<tr>
                <td>${i + 1}</td>
                <td><strong>${esc(m.medName)}</strong>${m.source ? ` <small>[${esc(m.source)}]</small>` : ""}</td>
                <td>${esc(m.dosage || "—")}</td>
                <td>Từ ${S.formatDateVN(m.addedDate)}${m.reason ? ` · Lý do: ${esc(m.reason)}` : ""}</td>
              </tr>`
            )
            .join("");

    const medHistRows =
      medSum.history.length === 0
        ? `<tr><td colspan="5" style="text-align:center;">Chưa có lịch sử điều chỉnh thuốc.</td></tr>`
        : medSum.history
            .map(
              (e) => `<tr>
                <td>${S.formatDateVN(e.date)} ${esc(e.time || "")}</td>
                <td><strong>${e.action === "ADD" ? "+ Thuốc thêm" : "− Thuốc thu hồi"}</strong></td>
                <td>${esc(e.medName)}</td>
                <td>${esc(e.dosage || "—")}</td>
                <td>${esc(e.reason || "—")}${e.note ? ` (${esc(e.note)})` : ""}</td>
              </tr>`
            )
            .join("");

    const glRows =
      glucoses.length === 0
        ? `<tr><td colspan="6" style="text-align:center;">Chưa có dữ liệu đường huyết mao mạch.</td></tr>`
        : glucoses
            .map((g) => {
              const ev = S.evaluateGlucose(g.value, g.unit);
              return `<tr>
                <td>${S.formatDateVN(g.date)} ${esc(g.time || "")}</td>
                <td>${esc(g.slot || "Bất kỳ")}</td>
                <td><strong>${ev.mmol} mmol/L</strong>${g.unit === "mg/dL" ? ` (${g.value} mg/dL)` : ""}</td>
                <td>${esc(ev.label)}</td>
                <td>${esc(S.formatGlucoseTreatment(g))}</td>
                <td>${esc(g.note || "—")}</td>
              </tr>`;
            })
            .join("");

    const nutRows =
      nutStatus.history.length === 0
        ? `<tr><td colspan="5" style="text-align:center;">Chưa đánh giá dinh dưỡng.</td></tr>`
        : nutStatus.history
            .map((n) => {
              const ev = S.evaluateNutritionScore(n.score);
              return `<tr>
                <td>${S.formatDateVN(n.date)}</td>
                <td><strong>${n.score} điểm</strong></td>
                <td>${esc(ev.shortLevel)} (nhắc sau ${ev.intervalDays} ngày)</td>
                <td>${S.formatDateVN(n.nextDueDate || S.addDaysISO(n.date, ev.intervalDays))}</td>
                <td>${esc(n.note || "—")}</td>
              </tr>`;
            })
            .join("");

    const vitalsRows =
      vitals.length === 0
        ? `<tr><td colspan="9" style="text-align:center;">Chưa có chỉ số sinh hiệu.</td></tr>`
        : vitals
            .map((v) => {
              const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
              return `<tr>
                <td>${S.formatDateVN(v.date)} ${esc(v.time || "")}</td>
                <td>${esc(v.session || "")}</td>
                <td><strong>${v.sys}/${v.dia}</strong></td>
                <td><strong>${v.hr}</strong></td>
                <td>${v.rr != null && v.rr !== "" ? v.rr : "—"}</td>
                <td>${v.spo2 != null && v.spo2 !== "" ? `${v.spo2}%` : "—"}</td>
                <td>${v.temp != null && v.temp !== "" ? `${v.temp}°C` : "—"}</td>
                <td>${esc(ev.label)}</td>
                <td>${esc(v.note || "—")}</td>
              </tr>`;
            })
            .join("");

    $("printSheetArea").innerHTML = `
      <div class="print-sheet">
        <div class="print-header">
          <div>
            <div class="print-title">Phiếu Theo Dõi Điều Trị Bệnh Nhân</div>
            <div class="print-meta">Họ tên: <strong>${esc(pt.name)}</strong> · Phòng: <strong>${esc(pt.room || "—")}</strong> · Giường: <strong>${esc(getPatientEffectiveBed(pt) || "—")}</strong> · Giới: ${esc(pt.gender || "—")} · Năm sinh: ${esc(getAgeDisplay(pt.birthYear) || "—")}${pt.admissionDate ? ` · Vào viện: <strong>${S.formatDateVN(pt.admissionDate)}</strong>` : ""}${pt.deptAdmissionDate ? ` · Vào khoa: <strong>${S.formatDateVN(pt.deptAdmissionDate)}</strong>` : ""}</div>
            <div class="print-meta">Chẩn đoán chính: <strong>${esc(pt.diagnosis || "—")}</strong>${pt.secondaryDiagnosis ? ` · Chẩn đoán phụ: <strong>${esc(pt.secondaryDiagnosis)}</strong>` : ""} · Tiền sử dị ứng: ${esc(pt.allergy || "Không ghi nhận")}</div>
          </div>
          <div class="print-meta">Ngày in: ${S.formatDateVN(S.formatDateISO(new Date()))}</div>
        </div>

        <div class="print-section">
          <h3>1. Đơn thuốc hiện tại (${medSum.active.length} thuốc)</h3>
          <table class="print-table">
            <thead><tr><th style="width:32px;">STT</th><th>Tên thuốc</th><th>Liều dùng / Cách dùng</th><th>Lý do &amp; Thời gian</th></tr></thead>
            <tbody>${activeRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>2. Lịch sử Thêm &amp; Thu hồi thuốc (kèm lý do)</h3>
          <table class="print-table">
            <thead><tr><th style="width:110px;">Ngày giờ</th><th style="width:105px;">Loại</th><th>Tên thuốc</th><th>Liều dùng</th><th>Lý do / Ghi chú</th></tr></thead>
            <tbody>${medHistRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>3. Nhật ký Đường huyết mao mạch &amp; Liều tiêm / Thuốc viên</h3>
          <table class="print-table">
            <thead><tr><th style="width:110px;">Ngày giờ</th><th style="width:65px;">Khung giờ</th><th style="width:105px;">Đường huyết</th><th style="width:120px;">Đánh giá</th><th>Xử trí</th><th>Ghi chú</th></tr></thead>
            <tbody>${glRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>4. Đánh giá dinh dưỡng &amp; Lịch nhắc đánh giá lại</h3>
          <table class="print-table">
            <thead><tr><th style="width:95px;">Ngày</th><th style="width:70px;">Điểm</th><th style="width:165px;">Phân loại &amp; Chu kỳ</th><th style="width:105px;">Hẹn đánh giá lại</th><th>Nhận xét / Can thiệp</th></tr></thead>
            <tbody>${nutRows}</tbody>
          </table>
        </div>

        <div class="print-section">
          <h3>5. Nhật ký theo dõi Sinh hiệu</h3>
          <table class="print-table">
            <thead><tr><th style="width:95px;">Ngày giờ</th><th style="width:52px;">Buổi</th><th style="width:72px;">HA</th><th style="width:48px;">Mạch</th><th style="width:45px;">NT</th><th style="width:48px;">SpO2</th><th style="width:48px;">t°</th><th style="width:120px;">Đánh giá</th><th>Ghi chú</th></tr></thead>
            <tbody>${vitalsRows}</tbody>
          </table>
        </div>

        <div class="print-signatures">
          <div class="print-sign-box"></div>
          <div class="print-sign-box">
            <strong>Bác sĩ / Người theo dõi điều trị</strong>
            <div class="print-sign-space"></div>
            <div>(Ký và ghi rõ họ tên)</div>
          </div>
        </div>
      </div>
    `;

    window.print();
  }

  // CSV EXPORTERS
  function exportPatientCsv(patientId) {
    const pt = getPatientById(patientId);
    if (!pt) return;
    const vitals = getPatientVitals(pt.id);
    const glucoses = getPatientGlucose(pt.id);
    const rb = formatRoomBed(pt);
    const headers = ["Loại dữ liệu", "Họ tên", "Phòng / Giường", "Ngày", "Giờ", "Buổi / Khung giờ", "Chỉ số", "Đánh giá", "Xử trí / Ghi chú"];
    const rows = [];
    for (const v of vitals) {
      const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
      const ext = formatVitalsExtraInline(v);
      rows.push(["Sinh hiệu", pt.name, rb, v.date, v.time || "", v.session || "", `HA ${v.sys}/${v.dia} mmHg; Mạch ${v.hr} l/p${ext ? `; ${ext}` : ""}`, ev.label, v.note || ""]);
    }
    for (const g of glucoses) {
      const ev = S.evaluateGlucose(g.value, g.unit);
      rows.push(["Đường huyết mao mạch", pt.name, rb, g.date, g.time || "", g.slot || "Bất kỳ", `${ev.mmol} mmol/L`, ev.label, `${S.formatGlucoseTreatment(g)}${g.note ? ` | ${g.note}` : ""}`]);
    }
    const safeName = pt.name.replace(/\s+/g, "_");
    S.downloadCsv(`TheoDoi_${safeName}_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất file CSV theo dõi của bệnh nhân.");
  }

  function exportAllVitalsCsv() {
    const headers = ["Bệnh nhân", "Phòng / Giường", "Chẩn đoán chính", "Chẩn đoán phụ", "Ngày", "Giờ", "Buổi", "HA Tâm thu", "HA Tâm trương", "Nhịp tim", "Nhịp thở", "SpO2 (%)", "Nhiệt độ (°C)", "Đánh giá", "Ghi chú"];
    const rows = state.db.vitals
      .slice()
      .sort((a, b) => `${b.date}T${b.time || ""}`.localeCompare(`${a.date}T${a.time || ""}`))
      .map((v) => {
        const pt = getPatientById(v.patientId);
        const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
        return [pt ? pt.name : "—", formatRoomBed(pt), pt ? pt.diagnosis || "" : "", pt ? pt.secondaryDiagnosis || "" : "", v.date, v.time || "", v.session || "", v.sys, v.dia, v.hr, v.rr != null ? v.rr : "", v.spo2 != null ? v.spo2 : "", v.temp != null ? v.temp : "", ev.label, v.note || ""];
      });
    S.downloadCsv(`BaoCao_SinhHieu_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất báo cáo Sinh hiệu (CSV).");
  }

  function exportAllGlucoseCsv() {
    const headers = ["Bệnh nhân", "Phòng / Giường", "Ngày", "Giờ", "Khung giờ", "Giá trị gốc", "Đơn vị", "Quy đổi (mmol/L)", "Đánh giá", "Xử trí (Tiêm/Thuốc viên/Không tiêm)", "Ghi chú"];
    const rows = (state.db.glucoseLogs || [])
      .slice()
      .sort((a, b) => `${b.date}T${b.time || ""}`.localeCompare(`${a.date}T${a.time || ""}`))
      .map((g) => {
        const pt = getPatientById(g.patientId);
        const ev = S.evaluateGlucose(g.value, g.unit);
        return [pt ? pt.name : "—", formatRoomBed(pt), g.date, g.time || "", g.slot || "Bất kỳ", g.value, g.unit || "mmol/L", ev.mmol, ev.label, S.formatGlucoseTreatment(g), g.note || ""];
      });
    S.downloadCsv(`BaoCao_DuongHuyetMaoMach_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất báo cáo Đường huyết mao mạch (CSV).");
  }

  function exportAllMedsCsv() {
    const headers = ["Bệnh nhân", "Phòng / Giường", "Ngày", "Giờ", "Hành động", "Tên thuốc", "Số viên", "Nguồn (Tủ trực/Lĩnh)", "Lý do", "Ghi chú bổ sung"];
    const rows = state.db.medEvents
      .slice()
      .sort((a, b) => `${b.date}T${b.time || ""}`.localeCompare(`${a.date}T${a.time || ""}`))
      .map((e) => {
        const pt = getPatientById(e.patientId);
        return [pt ? pt.name : "—", formatRoomBed(pt), e.date, e.time || "", e.action === "ADD" ? "Thuốc thêm" : "Thuốc thu hồi", e.medName, e.dosage || "", e.source || "", e.reason || "", e.note || ""];
      });
    S.downloadCsv(`BaoCao_ThuocThem_ThuHoi_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất báo cáo Thêm & Thu hồi thuốc (CSV).");
  }

  function exportActiveMedsCsv() {
    const headers = ["Bệnh nhân", "Phòng / Giường", "Chẩn đoán chính", "Chẩn đoán phụ", "Thuốc đang dùng", "Liều dùng", "Ngày bắt đầu", "Lý do chỉ định"];
    const rows = [];
    for (const p of state.db.patients) {
      const rb = formatRoomBed(p);
      const active = S.computePatientMedications(state.db.medEvents, p.id).active;
      if (active.length === 0) {
        rows.push([p.name, rb, p.diagnosis || "", p.secondaryDiagnosis || "", "(Không có thuốc đang dùng)", "", "", ""]);
      } else {
        for (const m of active) {
          rows.push([p.name, rb, p.diagnosis || "", p.secondaryDiagnosis || "", m.medName, m.dosage || "", m.addedDate || "", m.reason || ""]);
        }
      }
    }
    S.downloadCsv(`DonThuocHienTai_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất tổng hợp đơn thuốc hiện tại (CSV).");
  }

  function exportAllNutritionCsv() {
    const headers = ["Bệnh nhân", "Phòng / Giường", "Ngày đánh giá", "Điểm dinh dưỡng", "Phân loại", "Chu kỳ nhắc (ngày)", "Ngày hẹn đánh giá lại", "Nhận xét / Can thiệp"];
    const rows = (state.db.nutritionLogs || [])
      .slice()
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
      .map((n) => {
        const pt = getPatientById(n.patientId);
        const ev = S.evaluateNutritionScore(n.score);
        return [pt ? pt.name : "—", formatRoomBed(pt), n.date, n.score, ev.level, ev.intervalDays, n.nextDueDate || S.addDaysISO(n.date, ev.intervalDays), n.note || ""];
      });
    S.downloadCsv(`BaoCao_DanhGiaDinhDuong_${S.formatDateISO(new Date())}.csv`, headers, rows);
    showToast("Đã xuất báo cáo Đánh giá dinh dưỡng (CSV).");
  }

  function exportHandoverDayCsv() {
    const d = state.handoverDate;
    const headers = ["Ngày", "Mục", "Bệnh nhân", "Chi tiết", "Trạng thái / Đánh giá"];
    const rows = [];

    for (const e of state.db.medEvents.filter((x) => x.date === d)) {
      const pt = getPatientById(e.patientId);
      rows.push([
        d,
        e.action === "ADD" ? "Thuốc thêm" : "Thuốc thu hồi",
        pt ? pt.name : "—",
        `${e.medName}${e.dosage ? ` (${e.dosage})` : ""}${e.reason ? ` — Lý do: ${e.reason}` : ""}`,
        e.time || "",
      ]);
    }
    for (const g of (state.db.glucoseLogs || []).filter((x) => x.date === d)) {
      const pt = getPatientById(g.patientId);
      const ev = S.evaluateGlucose(g.value, g.unit);
      rows.push([
        d,
        `Đường huyết (${g.slot || g.time || ""})`,
        pt ? pt.name : "—",
        `${ev.mmol} mmol/L · ${S.formatGlucoseTreatment(g)}${g.note ? ` · ${g.note}` : ""}`,
        ev.label,
      ]);
    }
    for (const p of state.db.patients) {
      const st = S.getPatientNutritionStatus(state.db.nutritionLogs, p.id, d);
      if (st.needsAction) {
        rows.push([d, "Nhắc đánh giá dinh dưỡng", p.name, st.hasAssessment ? `Lần trước ${st.latest.score} điểm (${st.latest.date})` : "Chưa đánh giá", st.reminderLabel]);
      }
    }
    for (const t of state.db.tasks.filter((x) => x.date === d)) {
      const pt = t.patientId ? getPatientById(t.patientId) : null;
      rows.push([d, `Bàn giao: ${t.category}`, pt ? pt.name : "Chung", t.title, t.done ? "Đã xong" : "Chưa xong"]);
    }
    for (const p of state.db.patients) {
      const dvs = state.db.vitals.filter((v) => v.patientId === p.id && v.date === d);
      if (dvs.length === 0) {
        rows.push([d, "Sinh hiệu", p.name, "Chưa đo trong ngày", "Cần đo"]);
      } else {
        for (const v of dvs) {
          const ev = S.evaluateVitals(v.sys, v.dia, v.hr, v.rr, v.spo2, v.temp);
          const ext = formatVitalsExtraInline(v);
          rows.push([d, `Sinh hiệu (${v.time || ""})`, p.name, `HA ${v.sys}/${v.dia} mmHg · Mạch ${v.hr} l/p${ext ? ` · ${ext}` : ""}${v.note ? ` · ${v.note}` : ""}`, ev.label]);
        }
      }
    }

    S.downloadCsv(`BanGiaoNgay_${d}.csv`, headers, rows);
    showToast(`Đã xuất báo cáo bàn giao ngày ${S.formatDateVN(d)} (CSV).`);
  }

  // EVENT BINDINGS
  function bindEvents() {
    // Mở ngay bảng chọn ngày/giờ khi bấm vào bất kỳ chỗ nào trong ô input[type="date|time"]
    document.addEventListener("click", (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      if (target.type !== "date" && target.type !== "time" && target.type !== "datetime-local") return;
      if (target.disabled || target.readOnly) return;
      if (typeof target.showPicker === "function") {
        try {
          target.showPicker();
        } catch (_) {}
      }
    });

    // Sidebar & Mobile Bottom navigation
    document.querySelectorAll(".nav-item, .mbn-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.view === "scores") state.activeScoreId = "";
        switchView(btn.dataset.view);
      });
    });
    document.querySelectorAll("[data-goto]").forEach((btn) => {
      btn.addEventListener("click", () => switchView(btn.dataset.goto));
    });

    $("btnOpenSidebar").addEventListener("click", openMobileSidebar);
    $("btnCloseSidebar").addEventListener("click", closeMobileSidebar);
    $("sidebarBackdrop").addEventListener("click", closeMobileSidebar);
    $("btnToggleSidebar").addEventListener("click", () => {
      const next = !$("sidebar").classList.contains("collapsed");
      setSidebarCollapsed(next);
    });

    // Topbar actions
    $("btnStartRound").addEventListener("click", () => openRoundModal(state.selectedPatientId));
    $("btnAddPatient").addEventListener("click", () => openPatientModal(null));
    $("btnQuickRecord").addEventListener("click", () => openModal("quickRecordModal"));
    $("btnDashAddNutrition").addEventListener("click", () => openNutritionModal(null));
    $("dashInOutDateInput").addEventListener("change", (e) => {
      state.dashInOutDate = e.target.value || S.formatDateISO(new Date());
      renderDashboardInOutLists();
    });
    $("btnDashInOutToday").addEventListener("click", () => {
      state.dashInOutDate = S.formatDateISO(new Date());
      renderDashboardInOutLists();
    });
    $("btnDashClearInOutHistory").addEventListener("click", () => {
      const dateStr = state.dashInOutDate || S.formatDateISO(new Date());
      const count = (state.db.dischargedLogs || []).filter((d) => d.date === dateStr).length;
      if (count === 0) return;
      if (!confirm(`Xóa toàn bộ ${count} lịch sử bệnh nhân đã ra viện trong ngày ${S.formatDateVN(dateStr)}?`)) return;
      state.db.dischargedLogs = (state.db.dischargedLogs || []).filter((d) => d.date !== dateStr);
      saveDb();
      renderAll();
      showToast(`Đã xóa ${count} mục lịch sử ra viện ngày ${S.formatDateVN(dateStr)}.`);
    });

    // Quick record modal choices
    $("quickChoiceVitals").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openVitalsModal(state.selectedPatientId);
    });
    $("quickChoiceGlucose").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openGlucoseModal(state.selectedPatientId);
    });
    $("quickChoiceAddMed").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openMedModal("ADD", state.selectedPatientId);
    });
    $("quickChoiceWithdrawMed").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openMedModal("WITHDRAW", state.selectedPatientId);
    });
    $("quickChoiceNutrition").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openNutritionModal(state.selectedPatientId);
    });
    $("quickChoiceTask").addEventListener("click", () => {
      closeModal("quickRecordModal");
      openTaskModal(state.selectedPatientId);
    });

    // Close modals
    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bg) => {
      bg.addEventListener("click", (e) => {
        if (e.target === bg) bg.classList.add("hidden");
      });
    });

    // Clear sample banner
    $("btnClearSampleData").addEventListener("click", () => {
      if (confirm("Xóa 3 bệnh nhân mẫu để bắt đầu nhập dữ liệu bệnh nhân thật của bạn?")) {
        state.db = S.createEmptyDatabase();
        state.roundFormInitialized = false;
        saveDb();
        switchView("round-entry");
        showToast("Đã xóa dữ liệu mẫu. Bạn có thể thêm bệnh nhân thật ngay bây giờ.");
      }
    });

    // Patient search & filters
    $("patientSearchInput").addEventListener("input", (e) => {
      state.patientSearch = e.target.value;
      renderPatientsList();
    });
    $("patientFilterPills").addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.patientFilter = btn.dataset.filter;
      $("patientFilterPills").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderPatientsList();
    });
    $("roomFilterBar").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-room-filter]");
      if (!btn) return;
      const key = btn.dataset.roomFilter;
      if (key === "all") {
        state.selectedRooms.clear();
      } else if (state.selectedRooms.has(key)) {
        state.selectedRooms.delete(key);
      } else {
        state.selectedRooms.add(key);
      }
      renderPatientsList();
    });

    // Patient detail buttons
    $("btnBackToPatients").addEventListener("click", () => switchView("patients"));
    $("btnEditCurrentPatient").addEventListener("click", () => openPatientModal(getPatientById(state.selectedPatientId)));
    $("btnPrintPatientSheet").addEventListener("click", () => printPatientTrackingSheet(state.selectedPatientId));
    $("btnExportPatientCsv").addEventListener("click", () => exportPatientCsv(state.selectedPatientId));
    $("btnDeleteCurrentPatient").addEventListener("click", () => {
      openDischargeModal(state.selectedPatientId);
    });

    // Discharge modal actions
    $("btnDischargePrintPdf").addEventListener("click", () => {
      const pid = $("dischargePatientIdInput").value;
      if (pid) printPatientTrackingSheet(pid);
    });
    $("btnDischargeExportCsv").addEventListener("click", () => {
      const pid = $("dischargePatientIdInput").value;
      if (pid) exportPatientCsv(pid);
    });
    $("btnConfirmDischarge").addEventListener("click", () => {
      const pid = $("dischargePatientIdInput").value;
      if (pid) dischargeAndRemovePatient(pid);
    });

    $("btnDetailStartRound").addEventListener("click", () => openRoundModal(state.selectedPatientId));
    $("btnDetailEditRound").addEventListener("click", () => openEditLatestRoundOrVitals(state.selectedPatientId));
    $("btnPatientHistoryNewRound").addEventListener("click", () => openRoundModal(state.selectedPatientId));
    $("btnDetailAddVitals").addEventListener("click", () => openVitalsModal(state.selectedPatientId));
    $("btnDetailAddGlucose").addEventListener("click", () => openGlucoseModal(state.selectedPatientId));
    $("btnGlucoseTableAdd").addEventListener("click", () => openGlucoseModal(state.selectedPatientId));
    $("btnDetailAddMed").addEventListener("click", () => openMedModal("ADD", state.selectedPatientId));
    $("btnDetailWithdrawMed").addEventListener("click", () => openMedModal("WITHDRAW", state.selectedPatientId));
    $("btnDetailAddNutrition").addEventListener("click", () => openNutritionModal(state.selectedPatientId));
    $("btnNutritionCardAdd").addEventListener("click", () => openNutritionModal(state.selectedPatientId));
    $("btnDetailOpenScores").addEventListener("click", () => {
      state.scorePatientId = state.selectedPatientId || "";
      state.activeScoreId = "";
      state.scoreCheckedIds.clear();
      switchView("scores");
    });
    $("btnDetailAddTask").addEventListener("click", () => openTaskModal(state.selectedPatientId));

    // Clinical Scores view bindings
    $("scorePatientSelect").addEventListener("change", (e) => {
      state.scorePatientId = e.target.value;
      state.scoreCheckedIds.clear();
      applyPatientDefaultsToScore();
      renderScoresView();
    });
    $("scoresMenuList").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-select-score]");
      if (!btn) return;
      state.activeScoreId = btn.dataset.selectScore;
      state.scoreCheckedIds.clear();
      applyPatientDefaultsToScore();
      renderScoresView();
      if (window.innerWidth <= 1024) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
    $("btnScoreBackToList").addEventListener("click", () => {
      state.activeScoreId = "";
      renderScoresView();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("scoreCriteriaList").addEventListener("change", (e) => {
      const chk = e.target.closest("[data-score-criterion]");
      if (!chk) return;
      const cid = chk.dataset.scoreCriterion;
      const scoreDef = getActiveChecklistScore();
      if (!scoreDef) return;
      const item = scoreDef.criteria.find((c) => c.id === cid);
      if (chk.checked) {
        if (item && item.group) {
          scoreDef.criteria.filter((c) => c.group === item.group).forEach((c) => state.scoreCheckedIds.delete(c.id));
        }
        state.scoreCheckedIds.add(cid);
      } else {
        state.scoreCheckedIds.delete(cid);
      }
      renderScoresView();
    });
    ["calcCreatInput", "calcCreatUnit", "calcAgeInput", "calcGenderSelect", "calcWeightInput", "calcHeightInput"].forEach((id) => {
      $(id).addEventListener("input", updateEgfrBmiDisplay);
      $(id).addEventListener("change", updateEgfrBmiDisplay);
    });
    ["htnCrisisSysInput", "htnCrisisDiaInput"].forEach((id) => {
      $(id).addEventListener("input", updateHtnCrisisDisplay);
    });
    $("htnCrisisScenarios").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-htn-scenario]");
      if (!btn) return;
      state.activeHtnCrisisScenario = btn.dataset.htnScenario;
      updateHtnCrisisDisplay();
    });
    $("btnResetScore").addEventListener("click", () => {
      if (state.activeScoreId === "egfr_bmi") {
        $("calcCreatInput").value = "";
        $("calcWeightInput").value = "";
        $("calcHeightInput").value = "";
        updateEgfrBmiDisplay();
      } else if (state.activeScoreId === "htn_crisis") {
        $("htnCrisisSysInput").value = "";
        $("htnCrisisDiaInput").value = "";
        updateHtnCrisisDisplay();
      } else {
        state.scoreCheckedIds.clear();
        renderScoresView();
      }
    });
    $("btnCopyScore").addEventListener("click", () => {
      const obj = buildActiveScoreSummaryObj();
      if (!obj) {
        showToast("Vui lòng nhập thông số trước khi copy.");
        return;
      }
      const pt = state.scorePatientId ? getPatientById(state.scorePatientId) : null;
      const prefix = pt ? `${pt.name} — ` : "";
      copyTextToClipboard(`${prefix}${obj.scoreName}: ${obj.scoreDisplay} (${obj.level}). ${obj.summary}`, "Đã copy kết quả thang điểm.");
    });
    $("btnSaveScoreToPatient").addEventListener("click", () => {
      if (!state.scorePatientId) {
        showToast("Vui lòng chọn bệnh nhân ở ô phía trên trước khi lưu vào hồ sơ.");
        $("scorePatientSelect").focus();
        return;
      }
      const obj = buildActiveScoreSummaryObj();
      if (!obj) {
        showToast("Vui lòng nhập đầy đủ thông số trước khi lưu.");
        return;
      }
      const now = new Date();
      state.db.scoreLogs = state.db.scoreLogs || [];
      state.db.scoreLogs.push(
        Object.assign(
          {
            id: S.generateId("sc"),
            patientId: state.scorePatientId,
            date: S.formatDateISO(now),
            time: S.formatTimeHM(now),
            createdAt: now.toISOString(),
          },
          obj
        )
      );
      state.db.meta.isSampleData = false;
      saveDb();
      renderScoresView();
      const pt = getPatientById(state.scorePatientId);
      showToast(`Đã lưu kết quả ${obj.scoreName} (${obj.scoreDisplay}) vào hồ sơ ${pt ? pt.name : ""}.`);
    });

    // Chart range tabs
    $("chartRangeTabs").addEventListener("click", (e) => {
      const btn = e.target.closest(".pill");
      if (!btn) return;
      state.chartDays = btn.dataset.days === "all" ? "all" : Number(btn.dataset.days);
      $("chartRangeTabs").querySelectorAll(".pill").forEach((p) => p.classList.toggle("active", p === btn));
      renderPatientDetail();
    });

    $("btnRoundsExportVitals").addEventListener("click", () => openExportVitalsModal(state.roundsDate));
    $("btnPatientsExportVitals").addEventListener("click", () => openExportVitalsModal(S.formatDateISO(new Date())));
    $("btnPatientsImportWord").addEventListener("click", () => openWordImportModal(""));
    $("btnDetailImportWord").addEventListener("click", () => openWordImportModal(state.selectedPatientId));
    $("btnReportsImportWord").addEventListener("click", () => openWordImportModal(""));
    $("btnReportsDownloadWordTpl").addEventListener("click", () => {
      state.wordImport.fixedPatientId = "";
      downloadWordImportTemplate("ward");
    });

    // Word (.doc / .docx) import modal bindings
    $("btnDownloadWordTplWard").addEventListener("click", () => downloadWordImportTemplate("ward"));
    $("btnDownloadWordTplBlank").addEventListener("click", () => downloadWordImportTemplate("blank"));
    $("btnPickWordFile").addEventListener("click", (e) => {
      e.stopPropagation();
      $("wordImportFileInput").click();
    });
    $("wordImportDropzone").addEventListener("click", () => $("wordImportFileInput").click());
    $("wordImportDropzone").addEventListener("dragover", (e) => {
      e.preventDefault();
      $("wordImportDropzone").classList.add("is-dragover");
    });
    $("wordImportDropzone").addEventListener("dragleave", () => {
      $("wordImportDropzone").classList.remove("is-dragover");
    });
    $("wordImportDropzone").addEventListener("drop", (e) => {
      e.preventDefault();
      $("wordImportDropzone").classList.remove("is-dragover");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (file) handleWordImportFile(file);
    });
    $("wordImportFileInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) handleWordImportFile(file);
    });
    $("wordImportDateInput").addEventListener("change", () => {
      if (state.wordImport.lastTables) {
        processWordImportTables(state.wordImport.lastTables, state.wordImport.lastSourceLabel);
      }
    });
    $("wordImportPasteBox").addEventListener("paste", (e) => {
      if (!WI) return;
      const htmlData = e.clipboardData ? e.clipboardData.getData("text/html") : "";
      const textData = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
      const tables = WI.extractTablesFromPaste(htmlData, textData);
      if (tables.length > 0) {
        setTimeout(() => {
          $("wordImportFileStatus").textContent = `Đã dán trực tiếp từ Clipboard (${tables.length} bảng)`;
          processWordImportTables(tables, "Clipboard");
        }, 30);
      }
    });
    $("btnParseWordPaste").addEventListener("click", () => {
      if (!WI) return;
      const box = $("wordImportPasteBox");
      const tables = WI.extractTablesFromPaste(box.innerHTML, box.innerText);
      $("wordImportFileStatus").textContent = `Quét từ ô dán (${tables.length} bảng)`;
      processWordImportTables(tables, "Ô dán");
    });
    $("btnClearWordPaste").addEventListener("click", () => {
      $("wordImportPasteBox").innerHTML = "";
    });
    $("wordImportPreviewBody").addEventListener("change", (e) => {
      const chk = e.target.closest("[data-wi-toggle]");
      if (chk) {
        const rec = state.wordImport.records.find((r) => r.id === chk.dataset.wiToggle);
        if (rec) {
          rec.selected = chk.checked;
          renderWordImportPreview();
        }
        return;
      }
      const sel = e.target.closest("[data-wi-pt]");
      if (sel) {
        const rec = state.wordImport.records.find((r) => r.id === sel.dataset.wiPt);
        if (rec) {
          rec.patientId = sel.value;
          if (!rec.patientId) {
            rec.dupStatus = "new";
            rec.isDuplicate = false;
            rec.conflictNote = "";
            rec.selected = false;
          } else if (rec.kind === "vital") {
            const conf = S.inspectVitalConflict(state.db.vitals, Object.assign({ patientId: rec.patientId }, rec.data));
            rec.dupStatus = conf.status;
            rec.isDuplicate = conf.status === "duplicate";
            rec.conflictNote = conf.existing ? `Đã có lúc ${conf.existing.time || ""}: ${conf.existing.sys}/${conf.existing.dia} · M ${conf.existing.hr}` : "";
            rec.selected = conf.status !== "duplicate";
          } else {
            const conf = S.inspectGlucoseConflict(state.db.glucoseLogs, Object.assign({ patientId: rec.patientId }, rec.data));
            rec.dupStatus = conf.status;
            rec.isDuplicate = conf.status === "duplicate";
            rec.conflictNote = conf.existing ? `Đã có lúc ${conf.existing.time || ""}: ${S.toMmolL(conf.existing.value, conf.existing.unit)} mmol/L` : "";
            rec.selected = conf.status !== "duplicate";
          }
          renderWordImportPreview();
        }
      }
    });
    $("btnWordImportSelectAll").addEventListener("click", () => {
      for (const r of state.wordImport.records) {
        if (r.patientId && r.dupStatus !== "duplicate" && !r.isDuplicate) r.selected = true;
      }
      renderWordImportPreview();
    });
    $("btnWordImportDeselectAll").addEventListener("click", () => {
      for (const r of state.wordImport.records) r.selected = false;
      renderWordImportPreview();
    });
    $("btnConfirmWordImport").addEventListener("click", confirmWordImport);

    // Export / Copy DHST modal bindings
    $("exportVitalsDateInput").addEventListener("change", refreshExportVitalsModal);
    $("exportVitalsRoomSelect").addEventListener("change", refreshExportVitalsModal);
    $("exportVitalsOnlyMeasured").addEventListener("change", refreshExportVitalsModal);
    $("exportVitalsSessionPills").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-ev-session]");
      if (!btn) return;
      state.exportVitalsSession = btn.dataset.evSession;
      refreshExportVitalsModal();
    });
    $("btnCopyVitalsText").addEventListener("click", () => {
      const { text, count } = buildExportVitalsPlainText();
      if (count === 0) {
        showToast("Chưa có dữ liệu DHST trong khung giờ này để copy.");
        return;
      }
      copyTextToClipboard(text, `Đã copy DHST của ${count} bệnh nhân — sẵn sàng gửi điều dưỡng!`);
    });
    $("btnExportVitalsDoc").addEventListener("click", () => {
      const { count, dateStr, sessLabel } = buildExportVitalsPlainText();
      if (count === 0) {
        showToast("Chưa có dữ liệu DHST trong khung giờ này.");
        return;
      }
      S.downloadDoc(`DHST_${dateStr}.doc`, buildExportVitalsTableHtml(true), `DHST ${sessLabel} ${S.formatDateVN(dateStr)}`);
      showToast(`Đã tải file Word DHST (${count} bệnh nhân).`);
    });
    $("btnExportVitalsPrint").addEventListener("click", () => {
      const { count } = buildExportVitalsPlainText();
      if (count === 0) {
        showToast("Chưa có dữ liệu DHST trong khung giờ này.");
        return;
      }
      $("printSheetArea").innerHTML = buildExportVitalsTableHtml(false);
      window.print();
    });
    $("btnExportVitalsCsv").addEventListener("click", () => {
      const { results, dateStr } = getExportVitalsRows();
      if (results.length === 0) {
        showToast("Chưa có dữ liệu DHST trong khung giờ này.");
        return;
      }
      const headers = ["Phòng / Giường", "Họ và tên", "Ngày", "Giờ", "Buổi", "HA Tâm thu", "HA Tâm trương", "Mạch (l/p)", "Nhịp thở (l/p)", "SpO2 (%)", "Nhiệt độ (°C)"];
      const rows = [];
      for (const item of results) {
        const rb = formatRoomBed(item.patient);
        if (item.readings.length === 0) {
          rows.push([rb, item.patient.name, dateStr, "", "", "", "", "", "", "", ""]);
        } else {
          for (const v of item.readings) {
            rows.push([rb, item.patient.name, v.date, v.time || "", v.session || S.guessSession(v.time), v.sys, v.dia, v.hr, v.rr != null ? v.rr : "", v.spo2 != null ? v.spo2 : "", v.temp != null ? v.temp : ""]);
          }
        }
      }
      S.downloadCsv(`DHST_${dateStr}.csv`, headers, rows);
      showToast(`Đã tải file CSV DHST (${results.length} bệnh nhân).`);
    });

    // Daily Rounds view controls
    $("roundsDateInput").addEventListener("change", (e) => {
      state.roundsDate = e.target.value || S.formatDateISO(new Date());
      renderRoundsView();
    });
    $("btnRoundsToday").addEventListener("click", () => {
      state.roundsDate = S.formatDateISO(new Date());
      renderRoundsView();
    });
    $("btnRoundsNewEntry").addEventListener("click", () => openRoundModal(null));
    $("roundsHisFilter").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-his-filter]");
      if (!btn) return;
      state.roundsHisFilter = btn.dataset.hisFilter;
      renderRoundsView();
    });
    $("btnCopyAllRounds").addEventListener("click", () => {
      const rounds = getRoundsForDate(state.roundsDate, state.roundsHisFilter);
      if (rounds.length === 0) {
        showToast("Không có y lệnh nào để copy.");
        return;
      }
      const text = rounds.map((r) => formatRoundAsPlainText(r)).join("\n\n");
      copyTextToClipboard(text, `Đã copy toàn bộ ${rounds.length} y lệnh đi buồng để dán vào phần mềm BV!`);
    });
    $("btnExportRoundsDoc").addEventListener("click", exportRoundsDoc);
    $("btnPrintRounds").addEventListener("click", printRoundsSheet);
    $("btnExportRoundsCsv").addEventListener("click", exportRoundsCsv);

    // Embedded Rounding Entry bindings
    $("roundPatientSelect").addEventListener("change", refreshRoundPatientContext);
    $("roundHistorySwitchSelect").addEventListener("change", (e) => {
      const targetId = e.target.value;
      if (targetId) {
        openRoundModalForEdit(targetId);
      } else {
        openRoundModal($("roundPatientSelect").value);
      }
    });
    $("btnRoundSwitchNew").addEventListener("click", () => {
      openRoundModal($("roundPatientSelect").value);
    });
    $("btnRoundCancelOrReset").addEventListener("click", () => {
      const isEditing = Boolean($("roundEditIdInput").value.trim());
      const retView = state.roundReturnView;
      state.roundReturnView = "";
      $("roundEditIdInput").value = "";
      $("roundModalTitle").textContent = "Phiếu Đi Buồng và Ghi Y Lệnh";
      $("btnSaveRound").textContent = "Lưu phiếu đi buồng";
      $("btnRoundCancelOrReset").textContent = "Làm mới";
      $("btnSaveRoundAndNext").classList.remove("hidden");
      resetRoundFormFields($("roundPatientSelect").value);
      if (isEditing && retView && retView !== "round-entry") {
        switchView(retView);
      } else {
        showToast(isEditing ? "Đã hủy chỉnh sửa." : "Đã làm mới phiếu đi buồng.");
      }
    });
    $("btnRoundAddMedRow").addEventListener("click", () => addRoundAddedMedRow());
    $("btnRoundAddRemoveRow").addEventListener("click", () => addRoundRemovedMedRow());
    $("roundForm").addEventListener("click", (e) => {
      const remBtn = e.target.closest("[data-remove-round-row]");
      if (remBtn) {
        const row = remBtn.closest(".round-med-row, .round-remove-row");
        if (row) row.remove();
        return;
      }
      const remDate = e.target.closest("[data-remove-med-date]");
      if (remDate) {
        remDate.remove();
      }
    });
    $("roundForm").addEventListener("change", (e) => {
      const extraDate = e.target.closest(".round-extra-date-input");
      if (!extraDate || !extraDate.value) return;
      const iso = extraDate.value;
      const strip = extraDate.closest(".round-date-strip");
      const pillsWrap = strip && strip.querySelector(".round-date-pills");
      if (!pillsWrap) return;
      if (!pillsWrap.querySelector(`[data-remove-med-date="${iso}"]`)) {
        const parts = iso.split("-");
        const shortLbl = parts.length === 3 ? `${parts[2]}/${parts[1]}` : iso;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "date-pill-btn active";
        btn.dataset.removeMedDate = iso;
        btn.title = "Bấm để bỏ ngày này";
        btn.textContent = `${shortLbl} ×`;
        pillsWrap.appendChild(btn);
      }
      extraDate.value = "";
    });
    $("roundLabChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-lab-chip]");
      if (!chip) return;
      const val = chip.dataset.labChip;
      const box = $("roundLabsInput");
      const cur = box.value.trim();
      if (!cur) box.value = val;
      else if (!cur.toLowerCase().includes(val.toLowerCase())) box.value = `${cur}, ${val}`;
      box.focus();
    });
    $("roundConsultChips").addEventListener("click", (e) => {
      const chip = e.target.closest("[data-consult-chip]");
      if (!chip) return;
      const val = chip.dataset.consultChip;
      const box = $("roundConsultInput");
      const cur = box.value.trim();
      if (!cur) box.value = val;
      else if (!cur.toLowerCase().includes(val.toLowerCase())) box.value = `${cur}; ${val}`;
      box.focus();
    });
    $("roundDischargeCheck").addEventListener("change", (e) => {
      $("roundDischargeDetails").classList.toggle("hidden", !e.target.checked);
      if (e.target.checked && !$("roundDischargeDateInput").value) {
        $("roundDischargeDateInput").value = S.addDaysISO(S.formatDateISO(new Date()), 2);
      }
    });
    $("btnClearCurrentDischargePlan").addEventListener("click", () => {
      const pid = $("roundPatientSelect").value;
      const pt = getPatientById(pid);
      if (!pt) return;
      pt.plannedDischargeDate = "";
      pt.dischargeNote = "";
      for (const r of state.db.roundLogs || []) {
        if (r.patientId === pt.id && r.dischargePlan && r.dischargePlan.planned) {
          r.dischargePlan = { planned: false, date: "", note: "" };
        }
      }
      $("roundDischargeCheck").checked = false;
      $("roundDischargeDetails").classList.add("hidden");
      $("roundDischargeDateInput").value = "";
      $("roundDischargeNoteInput").value = "";
      saveDb();
      refreshRoundPatientContext();
      renderAll();
      showToast(`Đã xóa kế hoạch ra viện của ${pt.name}.`);
    });
    $("roundForm").addEventListener("submit", (e) => {
      e.preventDefault();
      saveCurrentRound(false);
    });
    $("btnSaveRoundAndNext").addEventListener("click", () => saveCurrentRound(true));

    // Handover view controls
    $("handoverDateInput").addEventListener("change", (e) => {
      state.handoverDate = e.target.value || S.formatDateISO(new Date());
      renderHandover();
    });
    $("btnHandoverToday").addEventListener("click", () => {
      state.handoverDate = S.formatDateISO(new Date());
      renderHandover();
    });
    $("handoverShiftInput").addEventListener("input", (e) => {
      localStorage.setItem(SHIFT_AUTHOR_KEY, e.target.value);
    });
    $("btnAddHandoverTask").addEventListener("click", () => openTaskModal("", state.handoverDate));
    $("btnPrintHandover").addEventListener("click", printDailyHandoverSheet);
    $("btnExportHandoverCsv").addEventListener("click", exportHandoverDayCsv);

    // Consolidated handover selection & export controls
    $("handoverCatFilter").addEventListener("click", (e) => {
      const btn = e.target.closest("[data-handover-cat]");
      if (!btn) return;
      state.handoverCatFilter = btn.dataset.handoverCat;
      renderHandover();
    });
    $("btnSelectAllTasks").addEventListener("click", () => {
      const d = state.handoverDate;
      state.db.tasks.filter((t) => t.date === d).forEach((t) => state.selectedTaskIds.add(t.id));
      renderHandover();
    });
    $("btnSelectPendingTasks").addEventListener("click", () => {
      const d = state.handoverDate;
      state.selectedTaskIds = new Set(state.db.tasks.filter((t) => t.date === d && !t.done).map((t) => t.id));
      renderHandover();
    });
    $("btnClearSelectedTasks").addEventListener("click", () => {
      state.selectedTaskIds.clear();
      renderHandover();
    });
    $("btnExportSelectedDoc").addEventListener("click", exportSelectedHandoverDoc);
    $("btnPrintSelectedHandover").addEventListener("click", printSelectedHandoverSheet);
    $("btnExportSelectedCsv").addEventListener("click", exportSelectedHandoverCsv);

    // Reports & Backup buttons
    $("btnQuickExportJson").addEventListener("click", () => {
      S.downloadJson(`DiBuong_Backup_${S.formatDateISO(new Date())}.json`, state.db);
      showToast("Đã tải file sao lưu JSON.");
    });
    $("btnExportBackupJson").addEventListener("click", () => {
      S.downloadJson(`DiBuong_Backup_${S.formatDateISO(new Date())}.json`, state.db);
      showToast("Đã tải file sao lưu JSON.");
    });
    $("btnExportAllVitalsCsv").addEventListener("click", exportAllVitalsCsv);
    $("btnExportAllGlucoseCsv").addEventListener("click", exportAllGlucoseCsv);
    $("btnExportAllMedsCsv").addEventListener("click", exportAllMedsCsv);
    $("btnExportActiveMedsCsv").addEventListener("click", exportActiveMedsCsv);
    $("btnExportAllNutritionCsv").addEventListener("click", exportAllNutritionCsv);

    $("importJsonInput").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.patients)) {
            throw new Error("Cấu trúc file JSON không hợp lệ.");
          }
          if (!confirm(`Khôi phục ${parsed.patients.length} bệnh nhân từ file "${file.name}"? Dữ liệu hiện tại trên trình duyệt sẽ được thay thế.`)) {
            return;
          }
          state.db = S.normalizeDatabase(parsed);
          state.db.meta.isSampleData = false;
          state.roundFormInitialized = false;
          saveDb();
          switchView("round-entry");
          showToast("Khôi phục dữ liệu thành công!");
        } catch (err) {
          alert("Không thể đọc file JSON: " + err.message);
        } finally {
          e.target.value = "";
        }
      };
      reader.readAsText(file);
    });

    $("btnLoadSampleData").addEventListener("click", () => {
      if (!confirm("Nạp lại 3 bệnh nhân mẫu để thử nghiệm? Dữ liệu hiện tại sẽ bị thay thế.")) return;
      state.db = S.createSampleDatabase();
      state.roundFormInitialized = false;
      saveDb();
      switchView("round-entry");
      showToast("Đã nạp dữ liệu mẫu.");
    });

    $("btnResetAllData").addEventListener("click", () => {
      if (!confirm("Xóa TOÀN BỘ bệnh nhân, sinh hiệu, đường huyết, dinh dưỡng, thuốc và bàn giao trên trình duyệt này?")) return;
      state.db = S.createEmptyDatabase();
      state.roundFormInitialized = false;
      saveDb();
      switchView("round-entry");
      showToast("Đã xóa toàn bộ dữ liệu.");
    });

    // Auth Login & Cloud Sync events
    $("authLoginForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = $("authEmailInput").value.trim();
      const password = $("authPasswordInput").value;
      const btn = $("btnLoginSubmit");
      const errBox = $("authErrorBox");
      errBox.classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "Đang đăng nhập...";

      const res = await S.SupabaseAuth.signIn(email, password);
      btn.disabled = false;
      btn.textContent = "Đăng nhập";

      if (!res.ok) {
        errBox.textContent = res.error;
        errBox.classList.remove("hidden");
        return;
      }

      hideAuthGate();
      updateStorageIndicator(false);
      await syncWithCloudNow(true);
      state.roundFormInitialized = false;
      switchView("round-entry");
      showToast(`Chào mừng ${res.session.user.email}! Dữ liệu đã sẵn sàng.`);
    });

    $("btnSyncNow").addEventListener("click", async () => {
      const btn = $("btnSyncNow");
      btn.disabled = true;
      btn.textContent = "Đang đồng bộ...";
      await syncWithCloudNow(false);
      btn.disabled = false;
      btn.textContent = "Đồng bộ";
    });

    $("btnLogout").addEventListener("click", async () => {
      if (!confirm("Đăng xuất khỏi tài khoản và xóa bộ nhớ tạm bệnh nhân trên trình duyệt này?")) return;
      await S.SupabaseAuth.signOut(true);
      state.db = S.createEmptyDatabase();
      updateStorageIndicator(false);
      if (S.SupabaseConfig.isConfigured()) {
        showAuthGate();
      } else {
        switchView("dashboard");
      }
      showToast("Đã đăng xuất an toàn.");
    });

    // Cloud config buttons
    $("btnSaveCloudConfig").addEventListener("click", async () => {
      const url = $("supabaseUrlInput").value.trim();
      const key = $("supabaseKeyInput").value.trim();
      if (!url || !key) {
        showToast("Vui lòng nhập đầy đủ Supabase URL và Anon Key.");
        return;
      }
      S.SupabaseConfig.set(url, key);
      const session = await S.SupabaseAuth.ensureValidSession();
      if (!session) {
        renderReportsConfig();
        showAuthGate("Đã lưu cấu hình Supabase. Hãy đăng nhập bằng tài khoản bạn đã tạo trên Supabase để đồng bộ dữ liệu.");
        return;
      }
      const res = await S.syncToSupabaseIfConfigured(state.db);
      updateStorageIndicator(res.synced, res.syncedAt);
      renderReportsConfig();
      showToast(res.synced ? "Kết nối và đồng bộ Supabase thành công!" : "Đã lưu cấu hình Cloud (chưa kết nối được ngay — kiểm tra bảng SQL hoặc mạng).");
    });

    $("btnClearCloudConfig").addEventListener("click", async () => {
      await S.SupabaseAuth.signOut(false);
      S.SupabaseConfig.clear();
      updateStorageIndicator(false);
      renderReportsConfig();
      showToast("Đã chuyển về chế độ lưu cục bộ.");
    });

    // FORM SUBMISSIONS
    // 1. Patient form
    $("patientAdmissionDateInput").addEventListener("change", (e) => {
      if (e.target.value && !$("patientDeptDateInput").value) {
        $("patientDeptDateInput").value = e.target.value;
      }
    });

    $("patientRoomInput").addEventListener("change", (e) => {
      const roomVal = e.target.value;
      updatePatientRoomTierHint(roomVal);
      populatePatientBedSelect(roomVal, "", $("patientIdInput").value || null);
    });

    $("patientForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const id = $("patientIdInput").value;
      const payload = {
        name: $("patientNameInput").value.trim(),
        bed: $("patientBedInput").value.trim(),
        room: $("patientRoomInput").value.trim(),
        birthYear: $("patientYearInput").value ? Number($("patientYearInput").value) : null,
        gender: $("patientGenderInput").value,
        admissionDate: $("patientAdmissionDateInput").value || "",
        deptAdmissionDate: $("patientDeptDateInput").value || "",
        diagnosis: $("patientDiagnosisInput").value.trim(),
        secondaryDiagnosis: $("patientSecondaryDiagnosisInput").value.trim(),
        allergy: $("patientAllergyInput").value.trim(),
        notes: $("patientNotesInput").value.trim(),
      };
      if (!payload.name) return;

      if (id) {
        const existing = getPatientById(id);
        if (existing) Object.assign(existing, payload);
        showToast(`Đã cập nhật hồ sơ ${payload.name}.`);
      } else {
        const newPt = Object.assign({ id: S.generateId("pt"), createdAt: new Date().toISOString() }, payload);
        state.db.patients.push(newPt);
        state.selectedPatientId = newPt.id;
        showToast(`Đã thêm bệnh nhân ${payload.name}.`);
      }
      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("patientModal");
      renderAll();
    });

    // 2. Vitals form
    ["vitalsSysInput", "vitalsDiaInput", "vitalsHrInput", "vitalsRrInput", "vitalsSpo2Input", "vitalsTempInput", "vitalsDateInput", "vitalsTimeInput"].forEach((id) => {
      $(id).addEventListener("input", updateVitalsLiveAlert);
      $(id).addEventListener("change", updateVitalsLiveAlert);
    });
    $("vitalsPatientSelect").addEventListener("change", updateVitalsLiveAlert);
    ["roundSysInput", "roundDiaInput", "roundHrInput", "roundRrInput", "roundSpo2Input", "roundTempInput", "roundDateInput", "roundTimeInput"].forEach((id) => {
      $(id).addEventListener("input", updateRoundVitalsLiveAlert);
      $(id).addEventListener("change", updateRoundVitalsLiveAlert);
    });
    $("roundPatientSelect").addEventListener("change", updateRoundVitalsLiveAlert);
    $("vitalsTimeInput").addEventListener("change", (e) => {
      $("vitalsSessionSelect").value = S.guessSession(e.target.value);
    });

    $("vitalsForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const editVitalId = $("vitalsEditIdInput").value;
      const rrVal = $("vitalsRrInput").value;
      const spo2Val = $("vitalsSpo2Input").value;
      const tempVal = $("vitalsTempInput").value;
      const fields = {
        patientId: $("vitalsPatientSelect").value,
        date: $("vitalsDateInput").value,
        time: $("vitalsTimeInput").value,
        session: $("vitalsSessionSelect").value,
        sys: Number($("vitalsSysInput").value),
        dia: Number($("vitalsDiaInput").value),
        hr: Number($("vitalsHrInput").value),
        rr: rrVal !== "" ? Number(rrVal) : null,
        spo2: spo2Val !== "" ? Number(spo2Val) : null,
        temp: tempVal !== "" ? Number(tempVal) : null,
        note: $("vitalsNoteInput").value.trim(),
      };
      const nowIso = new Date().toISOString();
      let toastMsg = "";
      if (editVitalId) {
        const existing = (state.db.vitals || []).find((v) => v.id === editVitalId);
        if (existing) {
          Object.assign(existing, fields, { updatedAt: nowIso });
          if (existing.roundId) {
            const linkedRd = (state.db.roundLogs || []).find((r) => r.id === existing.roundId);
            if (linkedRd) {
              linkedRd.vitals = {
                sys: fields.sys,
                dia: fields.dia,
                hr: fields.hr,
                rr: fields.rr,
                spo2: fields.spo2,
                temp: fields.temp,
                note: fields.note,
              };
            }
          }
        }
        const ext = formatVitalsExtraInline(fields);
        toastMsg = `Đã cập nhật sinh hiệu: HA ${fields.sys}/${fields.dia} · Mạch ${fields.hr}${ext ? ` · ${ext}` : ""}.`;
      } else {
        const upsertRes = S.upsertVitalInDb(state.db, fields);
        const ext = formatVitalsExtraInline(fields);
        const tDisp = S.normalizeTimeHM(fields.time);
        if (upsertRes.action === "skipped") {
          toastMsg = `Chỉ số trùng với lần đo lúc ${upsertRes.record.time || tDisp} — đã tự bỏ qua không tạo trùng.`;
        } else if (upsertRes.action === "updated") {
          toastMsg = `Đã tự cập nhật đè mốc ${tDisp} (cũ ${upsertRes.prevSummary} → mới ${fields.sys}/${fields.dia} · M ${fields.hr}).`;
        } else if (upsertRes.action === "merged") {
          toastMsg = `Đã gộp bổ sung thông số vào mốc ${upsertRes.record.time || tDisp} (không tạo trùng).`;
        } else {
          toastMsg = `Đã lưu sinh hiệu: HA ${fields.sys}/${fields.dia} · Mạch ${fields.hr}${ext ? ` · ${ext}` : ""}.`;
        }
      }
      const vEval = S.evaluateVitals(fields.sys, fields.dia, fields.hr, fields.rr, fields.spo2, fields.temp);
      if (vEval && vEval.isAbnormal) clearPriorityDismissalToday(fields.patientId);
      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("vitalsModal");
      showToast(toastMsg);
      renderAll();
    });

    // 3. Capillary Glucose form
    $("glucoseSlotChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      setGlucoseSlot(chip.dataset.slot);
    });
    $("glucoseTxTypeGroup").addEventListener("click", (e) => {
      const btn = e.target.closest(".mode-btn");
      if (!btn) return;
      setGlucoseTxType(btn.dataset.tx);
    });
    $("glucoseValueInput").addEventListener("input", updateGlucoseLiveAlert);
    $("glucoseUnitSelect").addEventListener("change", updateGlucoseLiveAlert);

    $("glucoseForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const editGlId = $("glucoseEditIdInput").value;
      const value = Number($("glucoseValueInput").value);
      if (!value || value <= 0) return;
      const fields = {
        patientId: $("glucosePatientSelect").value,
        date: $("glucoseDateInput").value,
        time: $("glucoseTimeInput").value,
        slot: $("glucoseSlotInput").value || "Bất kỳ",
        value,
        unit: $("glucoseUnitSelect").value || "mmol/L",
        treatmentType: $("glucoseTxTypeInput").value || "none",
        treatmentDetail: $("glucoseTxDetailInput").value.trim(),
        note: $("glucoseNoteInput").value.trim(),
      };
      state.db.glucoseLogs = state.db.glucoseLogs || [];
      const nowIso = new Date().toISOString();
      const ev = S.evaluateGlucose(fields.value, fields.unit);
      let glToastMsg = "";
      if (editGlId) {
        const existing = state.db.glucoseLogs.find((g) => g.id === editGlId);
        if (existing) Object.assign(existing, fields, { updatedAt: nowIso });
        glToastMsg = `Đã cập nhật đường huyết ${ev.mmol} mmol/L (${fields.slot}).`;
      } else {
        const upsertRes = S.upsertGlucoseInDb(state.db, Object.assign({}, fields, { explicitTx: true }));
        const tDisp = S.normalizeTimeHM(fields.time);
        if (upsertRes.action === "skipped") {
          glToastMsg = `Đường huyết ${ev.mmol} mmol/L trùng mốc ${upsertRes.record.time || tDisp} — đã tự bỏ qua.`;
        } else if (upsertRes.action === "updated") {
          glToastMsg = `Đã tự cập nhật đè ĐM lúc ${tDisp} (cũ ${upsertRes.prevSummary} → mới ${ev.mmol} mmol/L).`;
        } else if (upsertRes.action === "merged") {
          glToastMsg = `Đã gộp bổ sung xử trí/ghi chú ĐM lúc ${upsertRes.record.time || tDisp} (không tạo trùng).`;
        } else {
          glToastMsg = `Đã lưu đường huyết ${ev.mmol} mmol/L (${fields.slot}).`;
        }
      }
      const glEval = S.evaluateGlucose(fields.value, fields.unit);
      if (glEval && glEval.isAbnormal) clearPriorityDismissalToday(fields.patientId);
      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("glucoseModal");
      showToast(glToastMsg);
      renderAll();
    });

    // 4. Nutrition Assessment form
    $("nutritionScoreSelector").addEventListener("click", (e) => {
      const btn = e.target.closest(".score-btn");
      if (!btn) return;
      $("nutritionScoreInput").value = btn.dataset.score;
      updateNutritionPreview();
    });
    $("nutritionDateInput").addEventListener("change", updateNutritionPreview);
    $("nutritionPatientSelect").addEventListener("change", refreshNutritionModalHint);

    $("nutritionForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const targetPatientId = $("nutritionPatientSelect").value;
      const score = Number($("nutritionScoreInput").value);
      const dateVal = $("nutritionDateInput").value;
      const ev = S.evaluateNutritionScore(score);
      const nextDueDate = S.addDaysISO(dateVal, ev.intervalDays);

      // Replace previous nutrition assessment(s) for this patient with the new one
      state.db.nutritionLogs = (state.db.nutritionLogs || []).filter((n) => n.patientId !== targetPatientId);
      state.db.nutritionLogs.push({
        id: S.generateId("nt"),
        patientId: targetPatientId,
        date: dateVal,
        score,
        intervalDays: ev.intervalDays,
        nextDueDate,
        note: $("nutritionNoteInput").value.trim(),
        createdAt: new Date().toISOString(),
      });
      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("nutritionModal");
      showToast(`Đã cập nhật đánh giá dinh dưỡng (${score} điểm). Nhắc đánh giá lại vào ${S.formatDateVN(nextDueDate)}.`);
      renderAll();
    });

    // 5. Medication form (ADD / WITHDRAW + explicit Reason chips)
    $("btnModeAddMed").addEventListener("click", () => setMedModalMode("ADD"));
    $("btnModeWithdrawMed").addEventListener("click", () => setMedModalMode("WITHDRAW"));
    $("medPatientSelect").addEventListener("change", () => refreshWithdrawDropdown());
    $("withdrawActiveMedSelect").addEventListener("change", (e) => {
      if (e.target.value) $("medNameInput").value = e.target.value;
    });
    $("medReasonChips").addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (!chip) return;
      const text = chip.dataset.reasonChip;
      const input = $("medReasonInput");
      const current = input.value.trim();
      if (!current) {
        input.value = text;
      } else if (!current.toLowerCase().includes(text.toLowerCase())) {
        input.value = `${current}; ${text}`;
      }
      input.focus();
    });

    $("medForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const action = $("medActionTypeInput").value;
      const patientId = $("medPatientSelect").value;
      const medName = $("medNameInput").value.trim();
      const dosage = action === "ADD" ? $("medDosageInput").value.trim() : "";
      const sources = [];
      if (action === "ADD") {
        if ($("medSourceTuTruc").checked) sources.push("Tủ trực");
        if ($("medSourceLinh").checked) sources.push("Lĩnh");
      }
      const source = sources.join(" + ");
      const date = $("medDateInput").value;
      const time = $("medTimeInput").value;
      const reason = $("medReasonInput").value.trim();
      const note = $("medNoteInput").value.trim();
      if (!medName || !patientId || !reason) return;

      const editMedId = $("medEditIdInput").value;
      const fields = {
        patientId,
        action,
        medName,
        dosage,
        source,
        date,
        time,
        reason,
        note,
      };
      if (editMedId) {
        const existing = (state.db.medEvents || []).find((m) => m.id === editMedId);
        if (existing) Object.assign(existing, fields);
      } else {
        state.db.medEvents.push(Object.assign({ id: S.generateId("md"), createdAt: new Date().toISOString() }, fields));
      }

      if (!editMedId && $("medAutoHandoverCheck").checked) {
        const srcTag = source ? ` [${source}]` : "";
        const taskTitle =
          action === "ADD"
            ? `Bàn giao thuốc mới thêm: ${medName}${dosage ? ` (${dosage})` : ""}${srcTag} — Lý do: ${reason}`
            : `Thu hồi thuốc: ${medName} — Lý do: ${reason}`;
        const newTaskId = S.generateId("tk");
        state.db.tasks.push({
          id: newTaskId,
          date,
          patientId,
          categories: [action === "ADD" ? "Thuốc mới bàn giao" : "Thu hồi thuốc"],
          category: action === "ADD" ? "Thuốc mới bàn giao" : "Thu hồi thuốc",
          priority: "high",
          title: taskTitle,
          done: false,
          createdAt: new Date().toISOString(),
        });
        if (date === state.handoverDate) state.selectedTaskIds.add(newTaskId);
      }

      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("medModal");
      showToast(
        editMedId
          ? `Đã cập nhật thông tin thuốc ${medName}.`
          : action === "ADD"
          ? `Đã thêm thuốc ${medName} vào đơn hiện tại.`
          : `Đã thu hồi thuốc ${medName} khỏi đơn hiện tại.`
      );
      renderAll();
    });

    // 6. Handover task form
    $("taskForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const title = $("taskTitleInput").value.trim();
      if (!title) return;
      const selectedCats = Array.from(
        $("taskCategoryGroup").querySelectorAll('input[type="checkbox"]:checked')
      ).map((chk) => chk.value);
      const categories = selectedCats.length > 0 ? selectedCats : ["Theo dõi bệnh nhân"];
      const newTaskId = S.generateId("tk");
      const taskDate = $("taskDateInput").value;
      state.db.tasks.push({
        id: newTaskId,
        date: taskDate,
        patientId: $("taskPatientSelect").value || "",
        categories,
        category: categories.join(", "),
        priority: $("taskPrioritySelect").value,
        title,
        done: false,
        createdAt: new Date().toISOString(),
      });
      if (taskDate === state.handoverDate) state.selectedTaskIds.add(newTaskId);
      state.db.meta.isSampleData = false;
      saveDb();
      closeModal("taskModal");
      showToast("Đã thêm công việc bàn giao.");
      renderAll();
    });

    // Delegated clicks inside mainContent
    $("mainContent").addEventListener("click", (e) => {
      const dismissPriorityBtn = e.target.closest("[data-dismiss-priority]");
      if (dismissPriorityBtn) {
        e.stopPropagation();
        const pid = dismissPriorityBtn.dataset.dismissPriority;
        const pt = getPatientById(pid);
        const today = S.formatDateISO(new Date());
        if (!state.db.dismissedPriorityByDate || typeof state.db.dismissedPriorityByDate !== "object") {
          state.db.dismissedPriorityByDate = {};
        }
        // Keep only recent 7 days to avoid bloating db
        const list = Array.isArray(state.db.dismissedPriorityByDate[today]) ? state.db.dismissedPriorityByDate[today] : [];
        if (!list.includes(pid)) list.push(pid);
        state.db.dismissedPriorityByDate = { [today]: list };
        saveDb();
        renderDashboard();
        showToast(`Đã bỏ ${pt ? pt.name : "bệnh nhân"} khỏi danh sách cần lưu ý hôm nay.`);
        return;
      }

      if (e.target.closest("[data-restore-priority-today]")) {
        e.stopPropagation();
        const today = S.formatDateISO(new Date());
        if (state.db.dismissedPriorityByDate) {
          delete state.db.dismissedPriorityByDate[today];
        }
        saveDb();
        renderDashboard();
        showToast("Đã hiện lại danh sách bệnh nhân cần lưu ý hôm nay.");
        return;
      }

      const delDischargedBtn = e.target.closest("[data-delete-discharged-log]");
      if (delDischargedBtn) {
        e.stopPropagation();
        const logId = delDischargedBtn.dataset.deleteDischargedLog;
        const targetLog = (state.db.dischargedLogs || []).find((d) => d.id === logId);
        if (!targetLog) return;
        if (!confirm(`Xóa lịch sử ra viện của "${targetLog.name}"?`)) return;
        state.db.dischargedLogs = (state.db.dischargedLogs || []).filter((d) => d.id !== logId);
        saveDb();
        renderAll();
        showToast(`Đã xóa lịch sử ra viện của ${targetLog.name}.`);
        return;
      }

      const clearPlannedBtn = e.target.closest("[data-clear-planned-discharge]");
      if (clearPlannedBtn) {
        e.stopPropagation();
        const pt = getPatientById(clearPlannedBtn.dataset.clearPlannedDischarge);
        if (!pt) return;
        if (!confirm(`Xóa kế hoạch ra viện của "${pt.name}" khỏi danh sách ra? (Hồ sơ bệnh nhân vẫn giữ nguyên)`)) return;
        pt.plannedDischargeDate = "";
        pt.dischargeNote = "";
        saveDb();
        renderAll();
        showToast(`Đã xóa kế hoạch ra viện của ${pt.name}.`);
        return;
      }

      const clearAdmittedBtn = e.target.closest("[data-clear-admitted-date]");
      if (clearAdmittedBtn) {
        e.stopPropagation();
        const pt = getPatientById(clearAdmittedBtn.dataset.clearAdmittedDate);
        if (!pt) return;
        const dateStr = state.dashInOutDate || S.formatDateISO(new Date());
        if (!confirm(`Xóa "${pt.name}" khỏi lịch sử bệnh nhân vào ngày ${S.formatDateVN(dateStr)}? (Hồ sơ bệnh nhân trong buồng vẫn giữ nguyên)`)) return;
        if (pt.deptAdmissionDate === dateStr) pt.deptAdmissionDate = "";
        if (pt.admissionDate === dateStr) pt.admissionDate = "";
        saveDb();
        renderAll();
        showToast(`Đã xóa ${pt.name} khỏi danh sách vào ngày ${S.formatDateVN(dateStr)}.`);
        return;
      }

      const inOutTabBtn = e.target.closest("[data-inout-tab]");
      if (inOutTabBtn) {
        state.dashInOutTab = inOutTabBtn.dataset.inoutTab || "all";
        renderDashboardInOutLists();
        return;
      }

      const scrollInOut = e.target.closest("[data-scroll-inout]");
      if (scrollInOut) {
        const targetTab = scrollInOut.dataset.scrollInout;
        if (targetTab === "in" || targetTab === "out") {
          state.dashInOutTab = targetTab;
          renderDashboardInOutLists();
        }
        const card = $("dashboardInOutCard");
        if (card) card.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }

      const editRoundBtn = e.target.closest("[data-edit-round]");
      if (editRoundBtn) {
        e.stopPropagation();
        openRoundModalForEdit(editRoundBtn.dataset.editRound);
        return;
      }

      const startRoundBtn = e.target.closest("[data-start-round]");
      if (startRoundBtn) {
        e.stopPropagation();
        openRoundModal(startRoundBtn.dataset.startRound);
        return;
      }

      const toggleHisBtn = e.target.closest("[data-toggle-round-his]");
      if (toggleHisBtn) {
        e.stopPropagation();
        const rd = (state.db.roundLogs || []).find((x) => x.id === toggleHisBtn.dataset.toggleRoundHis);
        if (rd) {
          rd.hisEntered = !rd.hisEntered;
          for (const m of state.db.medEvents || []) {
            if (m.roundId === rd.id) m.hisEntered = rd.hisEntered;
          }
          saveDb();
          renderAll();
        }
        return;
      }

      const toggleMedHisBtn = e.target.closest("[data-toggle-med-his]");
      if (toggleMedHisBtn) {
        e.stopPropagation();
        const ev = (state.db.medEvents || []).find((m) => m.id === toggleMedHisBtn.dataset.toggleMedHis);
        if (ev) {
          ev.hisEntered = !isMedEventHisEntered(ev);
          saveDb();
          renderAll();
        }
        return;
      }

      const copyRoundBtn = e.target.closest("[data-copy-round]");
      if (copyRoundBtn) {
        const rd = (state.db.roundLogs || []).find((x) => x.id === copyRoundBtn.dataset.copyRound);
        if (rd) copyTextToClipboard(formatRoundAsPlainText(rd), "Đã copy y lệnh bệnh nhân — sẵn sàng dán (Ctrl+V) vào phần mềm BV!");
        return;
      }

      const delRoundBtn = e.target.closest("[data-delete-round]");
      if (delRoundBtn) {
        if (!confirm("Xóa lượt đi buồng này khỏi sổ y lệnh? (Các dữ liệu DHST/thuốc đã lưu trong hồ sơ vẫn giữ nguyên.)")) return;
        state.db.roundLogs = (state.db.roundLogs || []).filter((x) => x.id !== delRoundBtn.dataset.deleteRound);
        saveDb();
        showToast("Đã xóa lượt đi buồng.");
        renderAll();
        return;
      }

      const addInRoom = e.target.closest("[data-add-patient-room]");
      if (addInRoom) {
        openPatientModal(null, addInRoom.dataset.addPatientRoom);
        return;
      }

      const dischargeBtn = e.target.closest("[data-discharge-patient]");
      if (dischargeBtn) {
        e.stopPropagation();
        openDischargeModal(dischargeBtn.dataset.dischargePatient);
        return;
      }

      const quickNut = e.target.closest("[data-quick-nutrition]");
      if (quickNut) {
        e.stopPropagation();
        openNutritionModal(quickNut.dataset.quickNutrition);
        return;
      }

      const quickVitals = e.target.closest("[data-quick-vitals]");
      if (quickVitals) {
        e.stopPropagation();
        openVitalsModal(quickVitals.dataset.quickVitals);
        return;
      }

      const quickGl = e.target.closest("[data-quick-glucose]");
      if (quickGl) {
        e.stopPropagation();
        openGlucoseModal(quickGl.dataset.quickGlucose);
        return;
      }

      const withdrawBtn = e.target.closest("[data-withdraw-drug]");
      if (withdrawBtn) {
        openMedModal("WITHDRAW", state.selectedPatientId, withdrawBtn.dataset.withdrawDrug);
        return;
      }

      const editVital = e.target.closest("[data-edit-vital]");
      if (editVital) {
        e.stopPropagation();
        openVitalsModalForEdit(editVital.dataset.editVital);
        return;
      }

      const editGlucose = e.target.closest("[data-edit-glucose]");
      if (editGlucose) {
        e.stopPropagation();
        openGlucoseModalForEdit(editGlucose.dataset.editGlucose);
        return;
      }

      const editMed = e.target.closest("[data-edit-med-event]");
      if (editMed) {
        e.stopPropagation();
        openMedModalForEdit(editMed.dataset.editMedEvent);
        return;
      }

      const delVital = e.target.closest("[data-delete-vital]");
      if (delVital) {
        if (!confirm("Xóa lần đo huyết áp/nhịp tim này?")) return;
        state.db.vitals = state.db.vitals.filter((v) => v.id !== delVital.dataset.deleteVital);
        saveDb();
        showToast("Đã xóa bản ghi sinh hiệu.");
        renderAll();
        return;
      }

      const delGl = e.target.closest("[data-delete-glucose]");
      if (delGl) {
        if (!confirm("Xóa kết quả đường huyết mao mạch này?")) return;
        state.db.glucoseLogs = (state.db.glucoseLogs || []).filter((g) => g.id !== delGl.dataset.deleteGlucose);
        saveDb();
        showToast("Đã xóa kết quả đường huyết.");
        renderAll();
        return;
      }

      const delScore = e.target.closest("[data-delete-score]");
      if (delScore) {
        if (!confirm("Xóa kết quả thang điểm này?")) return;
        state.db.scoreLogs = (state.db.scoreLogs || []).filter((s) => s.id !== delScore.dataset.deleteScore);
        saveDb();
        showToast("Đã xóa kết quả thang điểm.");
        renderAll();
        return;
      }

      const delNut = e.target.closest("[data-delete-nutrition]");
      if (delNut) {
        if (!confirm("Xóa lần đánh giá dinh dưỡng này? Lịch nhắc sẽ tự động cập nhật lại.")) return;
        state.db.nutritionLogs = (state.db.nutritionLogs || []).filter((n) => n.id !== delNut.dataset.deleteNutrition);
        saveDb();
        showToast("Đã xóa bản ghi đánh giá dinh dưỡng.");
        renderAll();
        return;
      }

      const delMed = e.target.closest("[data-delete-med-event]");
      if (delMed) {
        e.stopPropagation();
        if (!confirm("Xóa sự kiện thuốc này? Đơn thuốc hiện tại sẽ tự động tính toán lại.")) return;
        state.db.medEvents = state.db.medEvents.filter((m) => m.id !== delMed.dataset.deleteMedEvent);
        saveDb();
        showToast("Đã xóa bản ghi thuốc và cập nhật lại đơn hiện tại.");
        renderAll();
        return;
      }

      const toggleDoneBtn = e.target.closest("[data-toggle-task-done]");
      if (toggleDoneBtn) {
        const task = state.db.tasks.find((t) => t.id === toggleDoneBtn.dataset.toggleTaskDone);
        if (task) {
          task.done = !task.done;
          saveDb();
          renderAll();
        }
        return;
      }

      const delTask = e.target.closest("[data-delete-task]");
      if (delTask) {
        if (!confirm("Xóa công việc?")) return;
        state.selectedTaskIds.delete(delTask.dataset.deleteTask);
        state.db.tasks = state.db.tasks.filter((t) => t.id !== delTask.dataset.deleteTask);
        saveDb();
        showToast("Đã xóa công việc.");
        renderAll();
        return;
      }

      const openScoreBtn = e.target.closest("[data-open-score-for]");
      if (openScoreBtn) {
        e.preventDefault();
        state.activeScoreId = openScoreBtn.dataset.openScoreFor || "vnha_cv_risk";
        state.scorePatientId = openScoreBtn.dataset.scorePt || state.selectedPatientId || "";
        state.scoreCheckedIds.clear();
        applyPatientDefaultsToScore();
        switchView("scores");
        return;
      }

      const openPt = e.target.closest("[data-open-patient]");
      if (openPt) {
        e.preventDefault();
        switchView("patient-detail", openPt.dataset.openPatient);
      }
    });

    // Checkbox delegation for selecting handover tasks to include in consolidated file
    $("mainContent").addEventListener("change", (e) => {
      const selChk = e.target.closest("[data-select-task]");
      if (!selChk) return;
      const tid = selChk.dataset.selectTask;
      if (selChk.checked) state.selectedTaskIds.add(tid);
      else state.selectedTaskIds.delete(tid);
      renderHandover();
    });
  }

  function syncTopbarHeightVar() {
    const topbar = document.querySelector(".topbar");
    if (!topbar) return;
    document.documentElement.style.setProperty("--topbar-h", `${topbar.offsetHeight}px`);
  }

  // Initialization
  async function init() {
    bindEvents();
    // Tự gắn nhãn cột cho bảng mỗi khi nội dung được vẽ lại (hiển thị thẻ dọc trên Android)
    let tableLabelTimer = null;
    const mainEl = $("mainContent");
    if (mainEl && typeof MutationObserver !== "undefined") {
      new MutationObserver(() => {
        clearTimeout(tableLabelTimer);
        tableLabelTimer = setTimeout(applyResponsiveTableLabels, 30);
      }).observe(mainEl, { childList: true, subtree: true });
    }
    syncTopbarHeightVar();
    if (!liveClockTimer) {
      liveClockTimer = setInterval(updateDashboardLiveClock, 1000);
    }
    window.addEventListener("resize", syncTopbarHeightVar);
    if (typeof ResizeObserver !== "undefined") {
      const topbarEl = document.querySelector(".topbar");
      if (topbarEl) {
        new ResizeObserver(syncTopbarHeightVar).observe(topbarEl);
      }
    }
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1") {
        setSidebarCollapsed(true);
      }
    } catch (_) {}
    const cfg = S.SupabaseConfig.get();

    if (cfg && cfg.requireLogin) {
      const session = await S.SupabaseAuth.ensureValidSession();
      if (!session) {
        updateStorageIndicator(false);
        showAuthGate();
        return;
      }
      hideAuthGate();
      updateStorageIndicator(false);
      await syncWithCloudNow(true);
      state.roundFormInitialized = false;
      switchView("round-entry");
      return;
    }

    hideAuthGate();
    updateStorageIndicator(false);
    state.roundFormInitialized = false;
    switchView("round-entry");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
