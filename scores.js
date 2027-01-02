/**
 * Đi buồng — Clinical Scoring & Bedside Calculators Module
 * Includes:
 *   [Tăng huyết áp — VSH/VNHA 2026]
 *   1. Phân tầng Nguy cơ Tim mạch THA (VSH/VNHA 2026 — Hình 7.2 & Bảng 10.2)
 *   2. Thang điểm Suy yếu Lâm sàng — Clinical Frailty Scale (CFS 1–9 — Hình 15.1)
 *   3. Bảng câu hỏi FRAIL — Sàng lọc suy yếu nhanh (Bảng 15.5)
 *   4. Công cụ Xử trí THA Cấp cứu & Đột quỵ cấp (Bảng 12.13 & Bảng 16.1–16.2)
 *   [Nội khoa, Huyết khối & Lão khoa]
 *   5. PADUA Prediction Score (VTE risk)
 *   6. IMPROVE Bleeding Risk Score
 *   7. CHA2DS2-VASc & 8. HAS-BLED
 *   9. CURB-65 & 10. qSOFA & 11. Đánh giá nguy cơ ngã (PL.75.HT.01 / PL.75.HT.04)
 *   [Cơ xương khớp]
 *   12. Bệnh Gút (ACR/EULAR 2015) & 13. Bệnh Gút (Bennet & Wood)
 *   14. Viêm khớp dạng thấp (ACR/EULAR 2010)
 *   [Tính nhanh]
 *   15. eGFR (CKD-EPI 2021) & BMI Calculator
 */

(function (global) {
  "use strict";

  const CHECKLIST_SCORES = [
    // =========================================================================
    // NHÓM 1: TĂNG HUYẾT ÁP — KHUYẾN CÁO VSH/VNHA 2026
    // =========================================================================
    {
      id: "vnha_cv_risk",
      category: "Tăng huyết áp (VNHA 2026)",
      shortName: "Nguy cơ tim mạch THA (VNHA 2026)",
      title: "Phân tầng nguy cơ tim mạch THA (VSH/VNHA 2026)",
      subtitle: "Bảng kiểm phân tầng nguy cơ tim mạch (Hình 7.2, Bảng 7.1 & Bảng 10.2)",
      criteria: [
        {
          id: "bp_pre",
          sectionTitle: "1. Mức huyết áp tại phòng khám (chọn 1 mức — Bảng 3.2)",
          label: "Tiền tăng huyết áp (130 – 139 / 80 – 89 mmHg)",
          detail: "Đo đúng kỹ thuật ≥ 2 lần khám",
          points: 0,
          group: "vnha_bp",
          badgeText: "Tiền THA",
        },
        {
          id: "bp_g1",
          label: "Tăng huyết áp độ 1 (140 – 159 / 90 – 99 mmHg)",
          detail: "Bao gồm THA tâm thu đơn độc 140–159 / <90 mmHg",
          points: 0,
          group: "vnha_bp",
          badgeText: "Độ 1",
        },
        {
          id: "bp_g2",
          label: "Tăng huyết áp độ 2 (≥ 160 / ≥ 100 mmHg)",
          detail: "Mọi bệnh nhân THA độ 2 đều thuộc tầng Nguy cơ cao",
          points: 0,
          group: "vnha_bp",
          badgeText: "Độ 2",
        },
        {
          id: "rf_age",
          sectionTitle: "2. Yếu tố nguy cơ chuẩn & Hội chứng CKM GĐ 1–2 (Bảng 7.1)",
          label: "Tuổi cao (Nam ≥ 55 tuổi hoặc Nữ ≥ 65 tuổi)",
          detail: "",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_smoke",
          label: "Hút thuốc lá (hiện tại hoặc mới bỏ)",
          detail: "",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_lipid",
          label: "Rối loạn lipid máu",
          detail: "Cholesterol TP >4,9; LDL-C >3,0; HDL-C <1,0 (nam)/<1,2 (nữ); TG >1,7 mmol/L",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_predm",
          label: "Tiền đái tháo đường / Đường huyết đói 5,6 – 6,9 mmol/L",
          detail: "Hoặc rối loạn dung nạp glucose / HbA1c 5,7 – 6,4%",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_obese",
          label: "Thừa cân / Béo phì hoặc Béo bụng (CKM GĐ 1)",
          detail: "BMI ≥ 25 kg/m² (Châu Á) hoặc vòng eo ≥ 90 cm (nam) / ≥ 80 cm (nữ)",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_fam",
          label: "Tiền sử gia đình bệnh tim mạch sớm",
          detail: "Nam < 55 tuổi, Nữ < 65 tuổi",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "rf_hr_ua",
          label: "Nhịp tim lúc nghỉ > 80 lần/phút hoặc Tăng acid uric máu",
          detail: "",
          points: 1,
          badgeText: "YTNC",
        },
        {
          id: "ckm_2",
          label: "Hội chứng chuyển hóa (≥ 3/5 tiêu chí) hoặc CKM GĐ 2",
          detail: "Tăng TG, béo bụng, HDL thấp, tiền ĐTĐ, hoặc BTM nguy cơ TB–cao KDIGO",
          points: 0,
          badgeText: "CKM 2",
        },
        {
          id: "hmod_lvh",
          sectionTitle: "3. Tổn thương cơ quan đích (HMOD), CKM ≥ 3, ĐTĐ & Bệnh TM xác định",
          label: "Phì đại thất trái (ECG / Siêu âm tim) hoặc Xơ vữa ĐM cảnh / ABI < 0,9",
          detail: "Tổn thương cơ quan đích chưa triệu chứng (HMOD)",
          points: 0,
          badgeText: "HMOD",
        },
        {
          id: "hmod_ckd",
          label: "Bệnh thận mạn (eGFR < 60) hoặc Albumin niệu (UACR ≥ 30 mg/g)",
          detail: "BTM GĐ 3–5 hoặc có tiểu đạm vi thể/đại thể",
          points: 0,
          badgeText: "HMOD/CKM",
        },
        {
          id: "hmod_ckm3",
          label: "Bệnh võng mạc THA độ III–IV hoặc CKM giai đoạn 3",
          detail: "Xơ vữa dưới lâm sàng (CAC ≥300), suy tim tiền lâm sàng, hoặc SCORE2-AP/PREVENT nguy cơ cao",
          points: 0,
          badgeText: "CKM 3",
        },
        {
          id: "cond_dm",
          label: "Đái tháo đường (có hoặc chưa có biến chứng)",
          detail: "Khởi trị thuốc hạ áp từ ≥ 130/80 mmHg (Bảng 12.2)",
          points: 0,
          badgeText: "Nguy cơ cao",
        },
        {
          id: "cond_cvd",
          label: "Bệnh tim mạch xác định (CKM GĐ 4)",
          detail: "Đột quỵ / TIA, Bệnh mạch vành (NMCT, ĐTN, tái thông), Suy tim, Rung nhĩ, Bệnh ĐM ngoại biên",
          points: 0,
          badgeText: "Nguy cơ cao",
        },
      ],
      interpret(score, checkedIds) {
        const hasBp2 = checkedIds.includes("bp_g2");
        const hasBp1 = checkedIds.includes("bp_g1");
        const hasBpPre = checkedIds.includes("bp_pre");
        const bpLevel = hasBp2 ? 2 : hasBp1 ? 1 : hasBpPre ? 0 : -1;

        const rfCount = checkedIds.filter((id) => id.startsWith("rf_")).length;
        const hasCkm2 = checkedIds.includes("ckm_2");
        const hasHmodOrCkm3 = checkedIds.some((id) => id.startsWith("hmod_"));
        const hasDmOrCvd = checkedIds.includes("cond_dm") || checkedIds.includes("cond_cvd");

        if (bpLevel === -1) {
          return {
            severity: "normal",
            displayScore: "Chọn mức HA",
            level: "Chưa chọn mức huyết áp",
            recommendation: "Chọn mức huyết áp ở mục 1 (Tiền THA / THA độ 1 / THA độ 2) cùng các yếu tố nguy cơ để phân tầng theo Hình 7.2 VSH/VNHA 2026.",
          };
        }

        const isHigh = bpLevel === 2 || rfCount >= 3 || hasHmodOrCkm3 || hasDmOrCvd;
        if (isHigh) {
          const triggerNote = bpLevel === 0
            ? "Tiền THA (≥130/80) kèm nguy cơ cao: Khởi trị thuốc hạ áp ngay (nếu ĐTĐ/BTM/BMV/Đột quỵ/HMOD/CKM ≥3) cùng thay đổi lối sống."
            : "Khởi trị thuốc hạ áp NGAY bằng viên phối hợp đôi liều thấp (ACEi/ARB + CCB hoặc Thiazide-like) kết hợp thay đổi lối sống.";
          return {
            severity: "danger",
            displayScore: "Nguy cơ CAO",
            level: `Nguy cơ tim mạch CAO (${bpLevel === 2 ? "THA độ 2" : bpLevel === 1 ? "THA độ 1" : "Tiền THA"} · ${rfCount} YTNC)`,
            recommendation: `${triggerNote} Mục tiêu HA: < 130/80 mmHg (có thể < 120/80 nếu dung nạp; người ≥80t hoặc suy yếu đánh giá thêm CFS). Xem xét Statin & kiểm soát đa yếu tố.`,
          };
        }

        const isModerate = bpLevel === 1 || (bpLevel === 0 && (rfCount >= 1 || hasCkm2));
        if (isModerate) {
          if (bpLevel === 1) {
            return {
              severity: "warning",
              displayScore: "Nguy cơ TB",
              level: `Nguy cơ tim mạch TRUNG BÌNH (THA độ 1 · ${rfCount} YTNC)`,
              recommendation: "Khởi trị thuốc hạ áp ngay (ưu tiên phối hợp đôi liều thấp; đơn trị nếu người cao tuổi suy yếu) + thay đổi lối sống tích cực. Mục tiêu HA: < 130/80 mmHg nếu dung nạp.",
            };
          }
          return {
            severity: "warning",
            displayScore: "Nguy cơ TB",
            level: `Nguy cơ tim mạch TRUNG BÌNH (Tiền THA · ${rfCount} YTNC${hasCkm2 ? " · CKM 2" : ""})`,
            recommendation: "Thay đổi lối sống tích cực; cân nhắc khởi trị thuốc hạ áp ngay khi HA ≥130/80 nếu có tiền ĐTĐ, béo phì hoặc CKM GĐ 2 (Bảng 12.2). Đánh giá lại sau 3 tháng.",
          };
        }

        return {
          severity: "normal",
          displayScore: "Nguy cơ THẤP",
          level: "Nguy cơ tim mạch THẤP (Tiền THA · 0 YTNC)",
          recommendation: "Can thiệp thay đổi lối sống tích cực (ăn nhạt <5g muối/ngày, vận động ≥150 phút/tuần, kiểm soát cân nặng); chưa cần thuốc hạ áp ngay, theo dõi lại sau 3–6 tháng.",
        };
      },
    },
    {
      id: "cfs_2026",
      category: "Tăng huyết áp (VNHA 2026)",
      shortName: "Suy yếu lâm sàng CFS (VNHA 2026)",
      title: "Thang điểm Suy yếu Lâm sàng (Clinical Frailty Scale 1–9)",
      subtitle: "Xác định mục tiêu huyết áp ở người cao tuổi theo mức độ suy yếu (Hình 15.1 — VSH/VNHA 2026)",
      criteria: [
        { id: "cfs_1", label: "CFS 1 — Rất khỏe mạnh (Very Fit)", detail: "Khỏe mạnh, năng động, tập thể dục thường xuyên, thuộc nhóm khỏe nhất cùng độ tuổi", points: 1, group: "cfs_lvl", badgeText: "CFS 1" },
        { id: "cfs_2", label: "CFS 2 — Khỏe mạnh (Fit)", detail: "Không có triệu chứng bệnh đang hoạt động, ít khỏe hơn mức 1 nhưng vẫn vận động đều", points: 2, group: "cfs_lvl", badgeText: "CFS 2" },
        { id: "cfs_3", label: "CFS 3 — Quản lý tốt (Managing Well)", detail: "Các bệnh mạn tính được kiểm soát tốt, ít tập luyện ngoài đi bộ sinh hoạt", points: 3, group: "cfs_lvl", badgeText: "CFS 3" },
        { id: "cfs_4", label: "CFS 4 — Suy yếu rất nhẹ (Very Mild Frailty)", detail: "Không phụ thuộc người khác, nhưng triệu chứng làm chậm hoạt động hoặc dễ mệt ban ngày", points: 4, group: "cfs_lvl", badgeText: "CFS 4" },
        { id: "cfs_5", label: "CFS 5 — Suy yếu nhẹ (Mild Frailty)", detail: "Chậm chạp rõ hơn, cần hỗ trợ một số hoạt động phức tạp (tài chính, uống thuốc, đi lại xa)", points: 5, group: "cfs_lvl", badgeText: "CFS 5" },
        { id: "cfs_6", label: "CFS 6 — Suy yếu trung bình (Moderate Frailty)", detail: "Cần hỗ trợ mọi hoạt động ngoài trời, việc nhà, leo cầu thang, tắm rửa", points: 6, group: "cfs_lvl", badgeText: "CFS 6" },
        { id: "cfs_7", label: "CFS 7 — Suy yếu nghiêm trọng (Severe Frailty)", detail: "Phụ thuộc hoàn toàn về chăm sóc cá nhân (thể chất hoặc nhận thức), chưa có nguy cơ tử vong trong 6 tháng", points: 7, group: "cfs_lvl", badgeText: "CFS 7" },
        { id: "cfs_8", label: "CFS 8 — Suy yếu rất nghiêm trọng (Very Severe Frailty)", detail: "Phụ thuộc hoàn toàn, gần cuối đời, thường không hồi phục ngay cả khi mắc bệnh nhẹ", points: 8, group: "cfs_lvl", badgeText: "CFS 8" },
        { id: "cfs_9", label: "CFS 9 — Mắc bệnh giai đoạn cuối (Terminally Ill)", detail: "Tiên lượng sống < 6 tháng (dù mức độ suy yếu thể chất không rõ rệt)", points: 9, group: "cfs_lvl", badgeText: "CFS 9" },
      ],
      interpret(score) {
        if (!score) {
          return {
            severity: "normal",
            displayScore: "Chọn mức CFS",
            level: "Chưa chọn mức suy yếu (1–9)",
            recommendation: "Chọn 1 mức từ CFS 1 đến CFS 9 để xác định mục tiêu huyết áp cá thể hóa theo Hình 15.1 (VSH/VNHA 2026). Lưu vào hồ sơ để tự cập nhật mục tiêu HA của bệnh nhân.",
          };
        }
        if (score >= 7) {
          return {
            severity: "danger",
            displayScore: `CFS ${score}`,
            level: `Suy yếu nghiêm trọng / Giai đoạn cuối (CFS ${score})`,
            recommendation: "Mục tiêu HA: CÁ THỂ HÓA (cân nhắc mục tiêu ít nghiêm ngặt hơn, VD < 150/90 mmHg). Ưu tiên an toàn, tránh hạ áp quá mức, theo dõi hạ HA tư thế và xem xét giảm bớt thuốc nếu có tác dụng phụ.",
          };
        }
        if (score >= 5) {
          return {
            severity: "warning",
            displayScore: `CFS ${score}`,
            level: `Suy yếu nhẹ – trung bình (CFS ${score})`,
            recommendation: "Mục tiêu HA: < 140/90 mmHg tùy khả năng dung nạp. Khởi trị liều thấp, chỉnh liều thận trọng và theo dõi sát hạ huyết áp tư thế đứng, nguy cơ trượt ngã.",
          };
        }
        return {
          severity: "normal",
          displayScore: `CFS ${score}`,
          level: `Không suy yếu / Suy yếu rất nhẹ (CFS ${score})`,
          recommendation: "Mục tiêu HA: < 130/80 mmHg nếu dung nạp tốt (ở người ≥80 tuổi: < 140/90, có thể < 130/80 nếu dung nạp). Áp dụng chiến lược điều trị chuẩn VSH/VNHA 2026.",
        };
      },
    },
    {
      id: "frail_2026",
      category: "Tăng huyết áp (VNHA 2026)",
      shortName: "Sàng lọc suy yếu FRAIL (VNHA 2026)",
      title: "Bảng câu hỏi FRAIL đánh giá suy yếu (Bảng 15.5 — VNHA 2026)",
      subtitle: "Sàng lọc nhanh tình trạng suy yếu ở người cao tuổi tăng huyết áp (5 tiêu chí, 0–5 điểm)",
      criteria: [
        { id: "frail_f", label: "F — Mệt mỏi (Fatigue)", detail: "Cảm thấy mệt mỏi trong phần lớn hoặc toàn bộ thời gian suốt 4 tuần qua", points: 1 },
        { id: "frail_r", label: "R — Sức bền (Resistance)", detail: "Khó khăn khi tự đi lên 10 bậc cầu thang mà không nghỉ và không cần dụng cụ hỗ trợ", points: 1 },
        { id: "frail_a", label: "A — Đi lại (Ambulation)", detail: "Khó khăn khi tự đi bộ vài trăm mét không cần trợ giúp", points: 1 },
        { id: "frail_i", label: "I — Đa bệnh lý (Illnesses ≥ 5)", detail: "Mắc từ 5 bệnh đồng mắc trở lên (THA, ĐTĐ, ung thư, COPD, BMV, suy tim, đột quỵ, viêm khớp, BTM...)", points: 1 },
        { id: "frail_l", label: "L — Sụt cân (Loss of weight)", detail: "Sụt cân > 5% trọng lượng cơ thể trong vòng 1 năm qua", points: 1 },
      ],
      interpret(score) {
        if (score >= 3) {
          return {
            severity: "danger",
            level: `Suy yếu — Frail (${score}/5 điểm)`,
            recommendation: "Bệnh nhân có hội chứng suy yếu. Nên chấm thêm CFS (1–9) để cá thể hóa mục tiêu HA (<140/90 hoặc ít nghiêm ngặt hơn), chỉnh liều chậm và đánh giá hạ HA tư thế.",
          };
        }
        if (score >= 1) {
          return {
            severity: "warning",
            level: `Tiền suy yếu — Pre-frail (${score}/5 điểm)`,
            recommendation: "Giai đoạn tiền suy yếu. Can thiệp dinh dưỡng & vận động, theo dõi dung nạp thuốc hạ áp và hạ huyết áp tư thế đứng.",
          };
        }
        return {
          severity: "normal",
          level: "Khỏe mạnh — Không suy yếu (0/5 điểm)",
          recommendation: "Không có dấu hiệu suy yếu. Áp dụng mục tiêu huyết áp tiêu chuẩn theo độ tuổi (<130/80 mmHg nếu dung nạp tốt).",
        };
      },
    },

    // =========================================================================
    // NHÓM 2: HUYẾT KHỐI & XUẤT HUYẾT
    // =========================================================================
    {
      id: "padua",
      category: "Huyết khối & Xuất huyết",
      shortName: "PADUA",
      title: "Thang điểm PADUA",
      subtitle: "Đánh giá nguy cơ huyết khối tĩnh mạch (VTE) ở bệnh nhân nội khoa nằm viện",
      criteria: [
        { id: "cancer", label: "Ung thư đang tiến triển", detail: "Di căn tại chỗ/xa và/hoặc đã hóa trị, xạ trị trong vòng 6 tháng", points: 3 },
        { id: "prev_vte", label: "Tiền sử huyết khối tĩnh mạch (VTE)", detail: "Loại trừ huyết khối tĩnh mạch nông", points: 3 },
        { id: "mobility", label: "Giảm vận động", detail: "Nghỉ tại giường (có/không đi vệ sinh được) dự kiến ≥ 3 ngày", points: 3 },
        { id: "thrombophilia", label: "Tình trạng tăng đông đã biết", detail: "Thiếu antithrombin, protein C/S, yếu tố V Leiden, hội chứng kháng phospholipid...", points: 3 },
        { id: "trauma", label: "Chấn thương và/hoặc phẫu thuật gần đây", detail: "Trong vòng ≤ 1 tháng", points: 2 },
        { id: "age70", label: "Tuổi ≥ 70", detail: "", points: 1, autoAgeMin: 70 },
        { id: "hf_rf", label: "Suy tim và/hoặc suy hô hấp", detail: "", points: 1 },
        { id: "mi_stroke", label: "Nhồi máu cơ tim cấp hoặc đột quỵ thiếu máu não cấp", detail: "", points: 1 },
        { id: "infection", label: "Nhiễm trùng cấp và/hoặc bệnh lý thấp khớp", detail: "", points: 1 },
        { id: "obesity", label: "Béo phì (BMI ≥ 30 kg/m²)", detail: "", points: 1 },
        { id: "hormone", label: "Đang điều trị nội tiết tố (Hormone)", detail: "", points: 1 },
      ],
      interpret(score) {
        if (score >= 4) {
          return {
            severity: "danger",
            level: "Nguy cơ VTE cao (≥ 4 điểm)",
            recommendation: "Nguy cơ VTE ~11%. Khuyến cáo dự phòng huyết khối. Nên đánh giá thêm thang điểm IMPROVE để chọn dự phòng thuốc chống đông hay biện pháp cơ học.",
          };
        }
        return {
          severity: "normal",
          level: "Nguy cơ VTE thấp (< 4 điểm)",
          recommendation: "Nguy cơ VTE thấp (~0.3%). Không khuyến cáo dự phòng chống đông thường quy; khuyến khích vận động sớm.",
        };
      },
    },
    {
      id: "improve",
      category: "Huyết khối & Xuất huyết",
      shortName: "IMPROVE",
      title: "Thang điểm IMPROVE Bleeding",
      subtitle: "Đánh giá nguy cơ xuất huyết ở bệnh nhân nội khoa nằm viện (kết hợp cùng PADUA)",
      criteria: [
        { id: "ulcer", label: "Loét dạ dày – tá tràng đang tiến triển", detail: "", points: 4.5 },
        { id: "bleed3m", label: "Tiền sử xuất huyết trong vòng 3 tháng trước nhập viện", detail: "", points: 4.0 },
        { id: "plt50", label: "Tiểu cầu < 50 G/L (< 50 × 10⁹/L)", detail: "", points: 4.0 },
        { id: "age85", label: "Tuổi ≥ 85", detail: "", points: 3.5, group: "imp_age", autoAgeMin: 85 },
        { id: "age40_84", label: "Tuổi 40 – 84", detail: "", points: 1.5, group: "imp_age", autoAgeMin: 40, autoAgeMax: 84 },
        { id: "liver", label: "Suy gan (INR > 1.5)", detail: "", points: 2.5 },
        { id: "egfr30", label: "Suy thận nặng (eGFR < 30 mL/phút/1.73m²)", detail: "", points: 2.5, group: "imp_renal" },
        { id: "egfr30_59", label: "Suy thận trung bình (eGFR 30 – 59 mL/phút/1.73m²)", detail: "", points: 1.0, group: "imp_renal" },
        { id: "icu", label: "Nhập khoa Hồi sức tích cực (ICU / CCU)", detail: "", points: 2.5 },
        { id: "cvc", label: "Đặt catheter tĩnh mạch trung tâm (CVC)", detail: "", points: 2.0 },
        { id: "rheum", label: "Bệnh lý thấp khớp", detail: "", points: 2.0 },
        { id: "cancer", label: "Ung thư đang tiến triển", detail: "", points: 2.0 },
        { id: "male", label: "Giới tính Nam", detail: "", points: 1.0, autoGender: "Nam" },
      ],
      interpret(score) {
        if (score >= 7) {
          return {
            severity: "danger",
            level: "Nguy cơ xuất huyết cao (≥ 7.0 điểm)",
            recommendation: "Tỷ lệ chảy máu lớn/có ý nghĩa lâm sàng ~4.1–7.9%. Thận trọng hoặc tránh dự phòng bằng chống đông; ưu tiên dự phòng cơ học (tất áp lực, bơm hơi ngắt quãng).",
          };
        }
        return {
          severity: "normal",
          level: "Nguy cơ xuất huyết thấp (< 7.0 điểm)",
          recommendation: "Nguy cơ chảy máu thấp (~1.5%). Có thể cân nhắc dự phòng thuốc chống đông nếu PADUA ≥ 4 điểm và không có chống chỉ định khác.",
        };
      },
    },
    {
      id: "cha2ds2vasc",
      category: "Huyết khối & Xuất huyết",
      shortName: "CHA₂DS₂-VASc",
      title: "Thang điểm CHA₂DS₂-VASc",
      subtitle: "Đánh giá nguy cơ đột quỵ ở bệnh nhân rung nhĩ không do bệnh van tim",
      criteria: [
        { id: "chf", label: "C — Suy tim sung huyết / Rối loạn chức năng thất trái", detail: "", points: 1 },
        { id: "htn", label: "H — Tăng huyết áp", detail: "Đang điều trị hoặc HA ≥ 140/90 mmHg", points: 1 },
        { id: "age75", label: "A₂ — Tuổi ≥ 75", detail: "", points: 2, group: "ch_age", autoAgeMin: 75 },
        { id: "age65_74", label: "A — Tuổi 65 – 74", detail: "", points: 1, group: "ch_age", autoAgeMin: 65, autoAgeMax: 74 },
        { id: "dm", label: "D — Đái tháo đường", detail: "", points: 1 },
        { id: "stroke", label: "S₂ — Tiền sử Đột quỵ / TIA / Thuyên tắc huyết khối", detail: "", points: 2 },
        { id: "vasc", label: "V — Bệnh mạch máu", detail: "NMCT cũ, bệnh động mạch ngoại biên, mảng xơ vữa động mạch chủ", points: 1 },
        { id: "female", label: "Sc — Giới tính Nữ", detail: "", points: 1, autoGender: "Nữ" },
      ],
      interpret(score, checkedIds) {
        const isFemale = checkedIds.includes("female");
        const nonSexScore = isFemale ? score - 1 : score;
        if (nonSexScore >= 2) {
          return {
            severity: "danger",
            level: "Nguy cơ đột quỵ cao",
            recommendation: "Khuyến cáo chỉ định thuốc chống đông đường uống (NOAC hoặc VKA). Đánh giá thêm HAS-BLED để kiểm soát yếu tố nguy cơ chảy máu.",
          };
        }
        if (nonSexScore === 1) {
          return {
            severity: "warning",
            level: "Nguy cơ đột quỵ trung bình",
            recommendation: "Cân nhắc điều trị chống đông đường uống dựa trên đánh giá lợi ích – nguy cơ xuất huyết và đặc điểm bệnh nhân.",
          };
        }
        return {
          severity: "normal",
          level: "Nguy cơ đột quỵ thấp",
          recommendation: "Không khuyến cáo điều trị chống đông thường quy (ở nữ giới, 1 điểm đơn thuần do giới tính vẫn thuộc nhóm nguy cơ thấp).",
        };
      },
    },
    {
      id: "hasbled",
      category: "Huyết khối & Xuất huyết",
      shortName: "HAS-BLED",
      title: "Thang điểm HAS-BLED",
      subtitle: "Đánh giá nguy cơ xuất huyết nặng ở bệnh nhân rung nhĩ dùng thuốc chống đông",
      criteria: [
        { id: "htn", label: "H — Tăng huyết áp chưa kiểm soát", detail: "Huyết áp tâm thu > 160 mmHg", points: 1 },
        { id: "renal", label: "A — Bất thường chức năng thận", detail: "Lọc máu, ghép thận hoặc Creatinin > 200 µmol/L", points: 1 },
        { id: "liver", label: "A — Bất thường chức năng gan", detail: "Xơ gan hoặc Bilirubin > 2× ULN kèm AST/ALT/ALP > 3× ULN", points: 1 },
        { id: "stroke", label: "S — Tiền sử đột quỵ", detail: "", points: 1 },
        { id: "bleed", label: "B — Tiền sử chảy máu hoặc khuynh hướng xuất huyết", detail: "", points: 1 },
        { id: "labile", label: "L — INR dao động không ổn định", detail: "TTR < 60% nếu đang dùng kháng vitamin K", points: 1 },
        { id: "elderly", label: "E — Tuổi > 65", detail: "", points: 1, autoAgeMin: 66 },
        { id: "drugs", label: "D — Dùng kèm thuốc tăng nguy cơ chảy máu", detail: "Thuốc chống kết tập tiểu cầu (Aspirin, Clopidogrel) hoặc NSAID", points: 1 },
        { id: "alcohol", label: "D — Uống nhiều rượu (≥ 8 đơn vị/tuần)", detail: "", points: 1 },
      ],
      interpret(score) {
        if (score >= 3) {
          return {
            severity: "danger",
            level: "Nguy cơ xuất huyết cao (≥ 3 điểm)",
            recommendation: "Cần theo dõi sát và tích cực điều chỉnh các yếu tố nguy cơ có thể thay đổi (HA, thuốc NSAID, rượu, kiểm soát INR). Điểm cao không phải chống chỉ định tuyệt đối của chống đông.",
          };
        }
        return {
          severity: "normal",
          level: "Nguy cơ xuất huyết thấp – trung bình (< 3 điểm)",
          recommendation: "Có thể sử dụng chống đông theo chỉ định và tái đánh giá định kỳ.",
        };
      },
    },

    // =========================================================================
    // NHÓM 3: NỘI KHOA & AN TOÀN NGƯỜI BỆNH
    // =========================================================================
    {
      id: "curb65",
      category: "Nội khoa & An toàn NB",
      shortName: "CURB-65",
      title: "Thang điểm CURB-65",
      subtitle: "Đánh giá mức độ nặng viêm phổi mắc phải cộng đồng (CAP)",
      criteria: [
        { id: "confusion", label: "C — Lú lẫn mới xuất hiện", detail: "Rối loạn định hướng không gian, thời gian hoặc bản thân", points: 1 },
        { id: "urea", label: "U — Ure máu > 7 mmol/L (BUN > 19 mg/dL)", detail: "", points: 1 },
        { id: "rr", label: "R — Nhịp thở ≥ 30 lần/phút", detail: "", points: 1 },
        { id: "bp", label: "B — Huyết áp thấp", detail: "HA tâm thu < 90 mmHg hoặc HA tâm trương ≤ 60 mmHg", points: 1 },
        { id: "age65", label: "65 — Tuổi ≥ 65", detail: "", points: 1, autoAgeMin: 65 },
      ],
      interpret(score) {
        if (score >= 3) {
          return {
            severity: "danger",
            level: `Viêm phổi nặng (${score} điểm)`,
            recommendation: "Nhập viện điều trị tích cực; cân nhắc chuyển ICU nếu đạt 4 – 5 điểm.",
          };
        }
        if (score === 2) {
          return {
            severity: "warning",
            level: "Viêm phổi mức độ trung bình (2 điểm)",
            recommendation: "Cân nhắc nhập viện điều trị nội trú ngắn ngày hoặc theo dõi ngoại trú rất sát.",
          };
        }
        return {
          severity: "normal",
          level: `Viêm phổi nhẹ (${score} điểm)`,
          recommendation: "Nguy cơ tử vong thấp (< 3%). Có thể cân nhắc điều trị ngoại trú nếu không có yếu tố xã hội/bệnh nền nặng.",
        };
      },
    },
    {
      id: "qsofa",
      category: "Nội khoa & An toàn NB",
      shortName: "qSOFA",
      title: "Thang điểm qSOFA",
      subtitle: "Sàng lọc nhanh nguy cơ tiên lượng xấu / nhiễm khuẩn huyết tại giường",
      criteria: [
        { id: "rr22", label: "Nhịp thở ≥ 22 lần/phút", detail: "", points: 1 },
        { id: "gcs", label: "Rối loạn ý thức (GCS < 15)", detail: "", points: 1 },
        { id: "sbp100", label: "Huyết áp tâm thu ≤ 100 mmHg", detail: "", points: 1 },
      ],
      interpret(score) {
        if (score >= 2) {
          return {
            severity: "danger",
            level: `qSOFA dương tính (${score}/3 điểm)`,
            recommendation: "Nguy cơ cao diễn tiến nặng / nhiễm khuẩn huyết. Cần đánh giá ngay suy tạng (SOFA), xét nghiệm Lactate, cấy máu và xử trí sớm.",
          };
        }
        return {
          severity: "normal",
          level: `Nguy cơ thấp (${score}/3 điểm)`,
          recommendation: "Chưa đủ tiêu chuẩn qSOFA dương tính, nhưng vẫn cần tiếp tục theo dõi sát lâm sàng nếu nghi ngờ nhiễm khuẩn.",
        };
      },
    },
    {
      id: "fall_risk_pl75",
      category: "Nội khoa & An toàn NB",
      shortName: "Nguy cơ ngã (PL.75.HT.01)",
      title: "Hướng dẫn đánh giá nguy cơ ngã cho người bệnh (PL.75.HT.01)",
      subtitle: "Quy trình quản lý ngã — Nguy cơ trung bình/cao khi tổng điểm ≥ 6 điểm (Phân tầng & can thiệp theo PL.75.HT.04)",
      criteria: [
        // 1. Tuổi
        { id: "fall_age_u60", sectionTitle: "1. Tuổi (chọn 1 mức)", label: "Dưới 60 tuổi", detail: "", points: 0, group: "fall_age", badgeText: "0", autoAgeMin: 0, autoAgeMax: 59 },
        { id: "fall_age_60_69", label: "60 – 69 tuổi", detail: "", points: 1, group: "fall_age", autoAgeMin: 60, autoAgeMax: 69 },
        { id: "fall_age_70_79", label: "70 – 79 tuổi", detail: "", points: 2, group: "fall_age", autoAgeMin: 70, autoAgeMax: 79 },
        { id: "fall_age_80p", label: "≥ 80 tuổi", detail: "", points: 3, group: "fall_age", autoAgeMin: 80 },

        // 2. Tiền sử ngã
        { id: "fall_hx_none", sectionTitle: "2. Tiền sử ngã (chọn 1 mức)", label: "Không có tiền sử ngã", detail: "", points: 0, group: "fall_hx", badgeText: "0" },
        { id: "fall_hx_6m", label: "Ngã trong vòng 6 tháng trước khi nhập viện", detail: "", points: 5, group: "fall_hx" },

        // 3. Bài tiết (đại tiện/ tiểu tiện)
        { id: "fall_elim_none", sectionTitle: "3. Bài tiết (đại tiện / tiểu tiện — chọn 1 mức)", label: "Không có vấn đề", detail: "", points: 0, group: "fall_elim", badgeText: "0" },
        { id: "fall_elim_inc", label: "Không kiểm soát", detail: "", points: 2, group: "fall_elim" },
        { id: "fall_elim_freq", label: "Thường xuyên không kiểm soát", detail: "", points: 4, group: "fall_elim" },

        // 4. Thuốc
        { id: "fall_med_0", sectionTitle: "4. Thuốc: Giảm đau gây nghiện, chống co giật, hạ huyết áp, lợi tiểu, an thần, nhuận tràng (chọn 1 mức)", label: "Không sử dụng", detail: "", points: 0, group: "fall_meds", badgeText: "0" },
        { id: "fall_med_1", label: "Sử dụng 1 loại thuốc", detail: "", points: 3, group: "fall_meds" },
        { id: "fall_med_2", label: "Sử dụng ≥ 2 loại thuốc", detail: "", points: 5, group: "fall_meds" },
        { id: "fall_med_sed24", label: "Sử dụng thuốc an thần trong 24 giờ", detail: "", points: 7, group: "fall_meds" },

        // 5. Người bệnh có
        { id: "fall_eq_0", sectionTitle: "5. Người bệnh có: Truyền tĩnh mạch, dẫn lưu màng phổi, sonde tiểu, sonde dạ dày... (chọn 1 mức)", label: "Không sử dụng", detail: "", points: 0, group: "fall_equip", badgeText: "0" },
        { id: "fall_eq_1", label: "Có 1", detail: "", points: 1, group: "fall_equip" },
        { id: "fall_eq_2", label: "Có 2", detail: "", points: 2, group: "fall_equip" },
        { id: "fall_eq_3", label: "Có 3 hoặc nhiều hơn", detail: "", points: 3, group: "fall_equip" },

        // 6. Vận động (nhiều lựa chọn)
        { id: "fall_mob_hold", sectionTitle: "6. Vận động — Nhiều lựa chọn (chọn tất cả mục phù hợp và cộng điểm lại)", label: "Phải vịn bàn ghế, tường xung quanh để di chuyển", detail: "", points: 2 },
        { id: "fall_mob_aid", label: "Sử dụng thiết bị trợ giúp như khung tập đi, nạng, xe lăn, người hỗ trợ để di chuyển", detail: "", points: 2 },
        { id: "fall_mob_sense", label: "Giảm thị lực hoặc thính lực ảnh hưởng đến việc di chuyển", detail: "", points: 2 },

        // 7. Tình trạng tâm thần
        { id: "fall_mental_alert", sectionTitle: "7. Tình trạng tâm thần (chọn 1 mức)", label: "Người bệnh tỉnh táo", detail: "", points: 1, group: "fall_mental" },
        { id: "fall_mental_coma", label: "Hôn mê", detail: "", points: 2, group: "fall_mental" },
        { id: "fall_mental_agitated", label: "Lơ mơ, kích động", detail: "", points: 4, group: "fall_mental" },
      ],
      interpret(score, checkedIds) {
        const hasMental = checkedIds.some((id) => id.startsWith("fall_mental_"));
        const mentalNote = hasMental ? "" : "Lưu ý: chưa chọn mục 7 (Tình trạng tâm thần — Tỉnh táo = +1 điểm).\n";

        if (score >= 14) {
          return {
            severity: "danger",
            level: `Nguy cơ cao (≥ 14 điểm) — Nguy cơ cao hoặc có nhiều yếu tố tích lũy`,
            recommendation:
              mentalNote +
              "Biện pháp can thiệp (PL.75.HT.04 — Áp dụng toàn bộ biện pháp nhóm thấp & trung bình + bổ sung):\n" +
              "• Giám sát tăng cường: kiểm tra mỗi 1–2 giờ; ưu tiên sắp xếp NB gần khu vực theo dõi của điều dưỡng nhất.\n" +
              "• Sử dụng chuông báo khi NB di chuyển / chuông đầu giường nếu có.\n" +
              "• Dựng thanh chắn 2 bên giường (không khóa cứng, vẫn đảm bảo thoát hiểm).\n" +
              "• Yêu cầu không tự rời giường; cần nhân viên hỗ trợ hoàn toàn khi đi lại.\n" +
              "• Phải sử dụng đai hỗ trợ khi vận động và chỉ đi lại khi có nhân viên đi kèm.\n" +
              "• Đánh giá mê sảng (CAM), rối loạn nhận thức; theo dõi sát trong và sau dùng thuốc an thần.\n" +
              "• Kiểm soát tiểu đêm; hỗ trợ vào nhà vệ sinh kịp thời.\n" +
              "• Báo bác sĩ xem xét giảm liều/dừng các thuốc nguy cơ cao; bàn giao giữa các ca về nguy cơ ngã.",
          };
        }
        if (score >= 6) {
          return {
            severity: "warning",
            level: `Nguy cơ trung bình (6 – 13 điểm) — Có yếu tố nguy cơ, cần can thiệp tăng cường`,
            recommendation:
              mentalNote +
              "Biện pháp can thiệp (PL.75.HT.04 — Bổ sung tất cả biện pháp nhóm nguy cơ thấp và thêm):\n" +
              "• Đeo vòng cảnh báo ngã (vòng vàng).\n" +
              "• Bố trí giường gần phòng trực điều dưỡng (đối với đơn vị ngoài Hồi sức cấp cứu).\n" +
              "• Hỗ trợ lần đầu hoặc các lần sau (nếu cần) khi NB ra khỏi giường, đi vệ sinh hoặc đi lại.\n" +
              "• Theo dõi huyết áp tư thế nếu nghi hạ huyết áp tư thế đứng.\n" +
              "• Đánh giá cơ lực, thăng bằng; hướng dẫn kỹ thuật đứng dậy an toàn.\n" +
              "• Rà soát thuốc gây chóng mặt, an thần, hạ áp – báo bác sĩ điều chỉnh nếu cần.\n" +
              "• Bàn giao giữa các ca làm việc về nguy cơ ngã của NB.",
          };
        }
        return {
          severity: "normal",
          level: `Nguy cơ thấp (< 6 điểm) — Nguy cơ tối thiểu`,
          recommendation:
            mentalNote +
            "Biện pháp can thiệp (PL.75.HT.04):\n" +
            "• Đảm bảo môi trường an toàn cơ bản: giường thấp, phanh bánh xe, ánh sáng đủ.\n" +
            "• Chuông gọi đặt trong tầm với của NB; giải thích, hướng dẫn cách gọi nhân viên y tế.\n" +
            "• Sử dụng dép chống trượt, gậy/khung nếu có.\n" +
            "• Khuyến khích NB tập vận động phù hợp; theo dõi diễn biến để phát hiện sớm thay đổi.\n" +
            "• Đánh giá lại khi có thay đổi lâm sàng hoặc sau thủ thuật.",
        };
      },
    },

    // =========================================================================
    // NHÓM 4: CƠ XƯƠNG KHỚP
    // =========================================================================
    {
      id: "gout_2015",
      category: "Cơ xương khớp",
      shortName: "Bệnh Gút (ACR/EULAR 2015)",
      title: "Tiêu chuẩn phân loại Bệnh Gút (ACR/EULAR 2015)",
      subtitle: "Áp dụng khi có ≥ 1 đợt sưng/đau khớp ngoại vi hoặc bao thanh dịch (ngưỡng chẩn đoán ≥ 8 điểm)",
      criteria: [
        { id: "msu_pos", label: "Tiêu chuẩn vàng: Tìm thấy tinh thể MSU trong dịch khớp / hạt tophi", detail: "Nếu dương tính → Đủ tiêu chuẩn xác định Bệnh Gút ngay không cần cộng điểm", points: 0, badgeText: "Đủ TC" },
        { id: "joint_mtp1", label: "Vị trí khớp: Có tổn thương khớp bàn – ngón chân cái (MTP1)", detail: "Chọn 1 mức cao nhất ở mục vị trí khớp", points: 2, group: "gout_joint" },
        { id: "joint_ankle", label: "Vị trí khớp: Cổ chân hoặc giữa bàn chân (không có MTP1)", detail: "", points: 1, group: "gout_joint" },
        { id: "char_3", label: "Đặc điểm đợt viêm: Có đủ cả 3 đặc điểm", detail: "(1) Đỏ da vùng khớp; (2) Không chịu được chạm/ấn nhẹ; (3) Khó đi lại/hạn chế vận động", points: 3, group: "gout_char" },
        { id: "char_2", label: "Đặc điểm đợt viêm: Có 2 trong 3 đặc điểm trên", detail: "", points: 2, group: "gout_char" },
        { id: "char_1", label: "Đặc điểm đợt viêm: Có 1 trong 3 đặc điểm trên", detail: "", points: 1, group: "gout_char" },
        { id: "time_recur", label: "Diễn biến thời gian: ≥ 2 đợt điển hình tái phát", detail: "Đau tối đa < 24h, khỏi hoàn toàn ≤ 14 ngày, hết triệu chứng giữa các đợt", points: 2, group: "gout_time" },
        { id: "time_one", label: "Diễn biến thời gian: 1 đợt điển hình", detail: "", points: 1, group: "gout_time" },
        { id: "tophi", label: "Hạt Tophi rõ trên lâm sàng", detail: "Nốt dưới da ở khớp, vành tai, mỏm khuỷu, gân Achilles...", points: 4 },
        { id: "ua_600", label: "Acid uric máu ≥ 600 µmol/L (≥ 10 mg/dL)", detail: "Chọn 1 mức acid uric máu", points: 4, group: "gout_ua" },
        { id: "ua_480", label: "Acid uric máu 480 – < 600 µmol/L (8 – < 10 mg/dL)", detail: "", points: 3, group: "gout_ua" },
        { id: "ua_360", label: "Acid uric máu 360 – < 480 µmol/L (6 – < 8 mg/dL)", detail: "", points: 2, group: "gout_ua" },
        { id: "ua_low", label: "Acid uric máu < 240 µmol/L (< 4 mg/dL)", detail: "Điểm trừ (làm giảm khả năng Gút)", points: -4, group: "gout_ua" },
        { id: "msu_neg", label: "Chọc hút dịch khớp (đã làm) âm tính với tinh thể MSU", detail: "Điểm trừ", points: -2 },
        { id: "img_urate", label: "Siêu âm có dấu hiệu đường đôi hoặc DECT có lắng đọng urat", detail: "", points: 4 },
        { id: "img_xray", label: "X-quang có bào mòn xương đặc hiệu Gút (viền xơ, bờ treo)", detail: "Tại bàn tay và/hoặc bàn chân", points: 4 },
      ],
      interpret(score, checkedIds) {
        if (checkedIds.includes("msu_pos")) {
          return {
            severity: "danger",
            level: "Chẩn đoán xác định Bệnh Gút (có tinh thể MSU)",
            recommendation: "Đạt tiêu chuẩn vàng (tìm thấy tinh thể urat đơn natri MSU). Xử trí đợt cấp (Colchicin / NSAID / Corticoid tùy bệnh nền) và lập kế hoạch hạ acid uric máu.",
          };
        }
        if (score >= 8) {
          return {
            severity: "danger",
            level: `Đủ tiêu chuẩn phân loại Bệnh Gút (${score} điểm ≥ 8)`,
            recommendation: "Đủ tiêu chuẩn ACR/EULAR 2015 cho Bệnh Gút. Điều trị kháng viêm đợt cấp phù hợp chức năng thận/dạ dày và cân nhắc điều trị hạ acid uric duy trì.",
          };
        }
        return {
          severity: "normal",
          level: `Chưa đủ tiêu chuẩn phân loại Gút (${score} điểm < 8)`,
          recommendation: "Chưa đạt ngưỡng 8 điểm. Cân nhắc đánh giá các nguyên nhân viêm khớp khác, xét nghiệm lại acid uric ngoài đợt cấp hoặc siêu âm khớp / chọc dịch khớp tìm tinh thể MSU.",
        };
      },
    },
    {
      id: "gout_bennet_wood",
      category: "Cơ xương khớp",
      shortName: "Bệnh Gút (Bennet & Wood)",
      title: "Tiêu chuẩn chẩn đoán Bệnh Gút (Bennet & Wood 1968)",
      subtitle: "Tiêu chuẩn lâm sàng kinh điển: Chẩn đoán xác định khi có tiêu chuẩn A hoặc ≥ 2/4 tiêu chuẩn B",
      criteria: [
        { id: "bw_a", label: "Tiêu chuẩn A: Tìm thấy tinh thể natri urat trong dịch khớp hoặc hạt Tophi", detail: "Tiêu chuẩn vàng — chỉ cần có tiêu chuẩn A là đủ chẩn đoán xác định", points: 0, badgeText: "Đủ TC" },
        { id: "bw_b1", label: "B1. Có ≥ 2 đợt sưng đau cấp tính 1 khớp, khởi phát đột ngột, đau dữ dội và khỏi hoàn toàn trong ≤ 2 tuần", detail: "Trong tiền sử hoặc hiện tại", points: 1 },
        { id: "bw_b2", label: "B2. Có đợt sưng đau cấp khớp bàn – ngón chân cái (MTP1) với tính chất tương tự", detail: "Khởi phát đột ngột, đau dữ dội và khỏi hoàn toàn trong ≤ 2 tuần", points: 1 },
        { id: "bw_b3", label: "B3. Có hạt Tophi trên lâm sàng", detail: "Nốt dưới da ở vành tai, quanh khớp, mỏm khuỷu, gân gót...", points: 1 },
        { id: "bw_b4", label: "B4. Đáp ứng tốt với Colchicin (giảm đau, giảm viêm rõ trong vòng 48 giờ)", detail: "Trong tiền sử hoặc hiện tại", points: 1 },
      ],
      interpret(score, checkedIds) {
        if (checkedIds.includes("bw_a")) {
          return {
            severity: "danger",
            level: "Chẩn đoán xác định Bệnh Gút (Đạt tiêu chuẩn A)",
            recommendation: "Đạt tiêu chuẩn vàng Bennet & Wood (tìm thấy tinh thể natri urat). Tiến hành điều trị đợt cấp và lên kế hoạch kiểm soát acid uric máu.",
          };
        }
        if (score >= 2) {
          return {
            severity: "danger",
            level: `Chẩn đoán xác định Bệnh Gút (${score}/4 tiêu chuẩn B)`,
            recommendation: "Đạt ≥ 2/4 tiêu chuẩn B theo Bennet & Wood (1968). Đủ cơ sở lâm sàng chẩn đoán Bệnh Gút; kết hợp theo dõi acid uric máu, chức năng thận và chỉ định điều trị phù hợp.",
          };
        }
        return {
          severity: "normal",
          level: `Chưa đủ tiêu chuẩn Bennet & Wood (${score}/4 tiêu chuẩn B)`,
          recommendation: "Cần có tiêu chuẩn A hoặc tối thiểu 2/4 tiêu chuẩn B. Có thể đối chiếu thêm tiêu chuẩn ACR/EULAR 2015 (kết hợp acid uric máu, siêu âm khớp, X-quang) để hỗ trợ chẩn đoán.",
        };
      },
    },
    {
      id: "ra_2010",
      category: "Cơ xương khớp",
      shortName: "Viêm khớp dạng thấp (ACR/EULAR 2010)",
      title: "Tiêu chuẩn phân loại Viêm khớp dạng thấp (ACR/EULAR 2010)",
      subtitle: "Áp dụng khi có ≥ 1 khớp viêm màng hoạt dịch lâm sàng không do bệnh khác (ngưỡng chẩn đoán ≥ 6/10 điểm)",
      criteria: [
        { id: "ra_gt10", label: "A. Tổn thương > 10 khớp (có ít nhất 1 khớp nhỏ)", detail: "Chọn 1 mức cao nhất ở mục A (1 khớp lớn = 0 điểm)", points: 5, group: "ra_joints" },
        { id: "ra_4_10s", label: "A. Tổn thương 4 – 10 khớp nhỏ (có hoặc không kèm khớp lớn)", detail: "Khớp nhỏ: MCP, PIP, cổ tay, MTP 2–5, IP ngón cái", points: 3, group: "ra_joints" },
        { id: "ra_1_3s", label: "A. Tổn thương 1 – 3 khớp nhỏ (có hoặc không kèm khớp lớn)", detail: "", points: 2, group: "ra_joints" },
        { id: "ra_2_10l", label: "A. Tổn thương 2 – 10 khớp lớn", detail: "Khớp lớn: vai, khuỷu, háng, gối, cổ chân", points: 1, group: "ra_joints" },
        { id: "ra_sero_high", label: "B. Huyết thanh: RF và/hoặc Anti-CCP dương tính cao (> 3× ULN)", detail: "Chọn 1 mức cao nhất ở mục B (cả hai âm tính = 0 điểm)", points: 3, group: "ra_sero" },
        { id: "ra_sero_low", label: "B. Huyết thanh: RF và/hoặc Anti-CCP dương tính thấp (> 1 – 3× ULN)", detail: "", points: 2, group: "ra_sero" },
        { id: "ra_apr", label: "C. Yếu tố viêm pha cấp: CRP tăng và/hoặc Máu lắng (ESR) tăng", detail: "", points: 1 },
        { id: "ra_dur", label: "D. Thời gian kéo dài triệu chứng ≥ 6 tuần", detail: "", points: 1 },
      ],
      interpret(score) {
        if (score >= 6) {
          return {
            severity: "danger",
            level: `Đủ tiêu chuẩn Viêm khớp dạng thấp (${score}/10 điểm ≥ 6)`,
            recommendation: "Đạt tiêu chuẩn phân loại ACR/EULAR 2010 cho Viêm khớp dạng thấp. Cân nhắc hội chẩn Cơ xương khớp khởi trị DMARD sớm và theo dõi hoạt độ bệnh (DAS28).",
          };
        }
        return {
          severity: "normal",
          level: `Chưa đủ tiêu chuẩn Viêm khớp dạng thấp (${score}/10 điểm < 6)`,
          recommendation: "Chưa đạt ngưỡng 6 điểm tại thời điểm đánh giá. Tiếp tục theo dõi diễn biến khớp, các chỉ số viêm và tái đánh giá nếu triệu chứng tiến triển.",
        };
      },
    },
  ];

  // ===========================================================================
  // CÔNG CỤ XỬ TRÍ THA CẤP CỨU & ĐỘT QUỴ CẤP (VSH/VNHA 2026 — Bảng 12.13 & 16.1–16.2)
  // ===========================================================================
  const HTN_CRISIS_SCENARIOS = [
    {
      id: "ich_150_220",
      group: "Đột quỵ cấp (Bảng 12.13)",
      name: "Xuất huyết não (XHN) cấp — HATT 150–220",
      threshold: "HATT 150 – 220 mmHg",
      target: "HATT 130 – < 140 mmHg (duy trì ≥ 7 ngày)",
      firstLine: "Nicardipine IV (5 mg/giờ, tăng 2,5 mg/giờ mỗi 5p, tối đa 15 mg/giờ) hoặc Labetalol IV",
      caution: "Hạ HA sớm, êm dịu, tránh dao động mạnh và KHÔNG hạ HATT < 130 mmHg.",
      evaluate(sys, dia, map) {
        if (sys >= 150 && sys <= 220) {
          return {
            severity: "danger",
            actionTitle: "Cần hạ HA sớm & êm dịu về 130 – < 140 mmHg",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Đưa HATT về 130 – < 140 mmHg (giảm ~${Math.max(0, sys - 139)}–${Math.max(0, sys - 130)} mmHg), tránh < 130 mmHg.`,
          };
        }
        if (sys > 220) {
          return {
            severity: "danger",
            actionTitle: "HATT > 220 mmHg — Chuyển mục tiêu thận trọng 160–180 mmHg",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Hạ thận trọng về 160 – 180 mmHg, KHÔNG hạ < 130 mmHg.`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "Đang trong ngưỡng mục tiêu / dưới ngưỡng can thiệp XHN cấp",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Theo dõi sát, duy trì ổn định 130 – < 140 mmHg, tránh tụt HA.`,
        };
      },
    },
    {
      id: "ich_gt220",
      group: "Đột quỵ cấp (Bảng 12.13)",
      name: "Xuất huyết não (XHN) cấp — HATT > 220",
      threshold: "HATT > 220 mmHg",
      target: "HATT 160 – 180 mmHg (tránh < 130 mmHg)",
      firstLine: "Nicardipine IV (5 → 15 mg/giờ) hoặc Labetalol IV (truyền liên tục)",
      caution: "Hạ thận trọng, theo dõi sát tri giác & tưới máu não; tuyệt đối không hạ quá sâu < 130 mmHg.",
      evaluate(sys, dia, map) {
        if (sys > 220) {
          return {
            severity: "danger",
            actionTitle: "Cần truyền IV hạ thận trọng về 160 – 180 mmHg",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Đưa HATT về 160 – 180 mmHg (giảm ~${sys - 180}–${sys - 160} mmHg), không hạ < 130 mmHg.`,
          };
        }
        return {
          severity: "warning",
          actionTitle: "HATT ≤ 220 mmHg — Xem xét mục tiêu 130 – < 140 mmHg",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Nếu 150–220 mmHg, hạ êm dịu về 130 – < 140 mmHg.`,
        };
      },
    },
    {
      id: "ais_no_reperf",
      group: "Đột quỵ cấp (Bảng 12.13)",
      name: "Nhồi máu não (NMN) cấp — KHÔNG tái tưới máu",
      threshold: "HATT ≥ 220 hoặc HATTr ≥ 120 mmHg",
      target: "Giảm ≈ 15% trong 24 giờ đầu (nếu ≥ 220/120)",
      firstLine: "Nicardipine IV hoặc Labetalol IV (chỉ khi ≥ 220/120 mmHg)",
      caution: "Nếu HA < 220/120 mmHg: KHÔNG hạ áp chủ động trong 48–72 giờ đầu (Class III — không có lợi). Khởi/tái trị thuốc uống sau ≥ 3 ngày khi ổn định & HA ≥ 140/90.",
      evaluate(sys, dia, map) {
        if (sys >= 220 || dia >= 120) {
          const tgtSys = Math.round(sys * 0.85);
          const tgtDia = Math.round(dia * 0.85);
          const tgtMap = Math.round(map * 0.85);
          return {
            severity: "danger",
            actionTitle: "Vượt ngưỡng 220/120 — Giảm khoảng 15% trong 24 giờ đầu",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Mục tiêu sau giảm 15%: khoảng ${tgtSys}/${tgtDia} mmHg (MAP ~${tgtMap}).`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "KHÔNG hạ huyết áp chủ động trong 48–72 giờ đầu",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) < 220/120 → Duy trì tưới máu não (Class III: không khởi/tái trị thuốc hạ áp trong 48–72h trừ khi có bệnh đồng mắc cấp cứu khác).`,
        };
      },
    },
    {
      id: "ais_rtpa",
      group: "Đột quỵ cấp (Bảng 12.13)",
      name: "NMN cấp — Tiêu sợi huyết (rtPA / TNK)",
      threshold: "Trước tiêm > 185/110 · Trong/sau 24h ≥ 180/105",
      target: "Trước tiêm < 185/110 · Duy trì < 180/105 mmHg trong 24 giờ",
      firstLine: "Labetalol IV (10–20 mg IV 1–2p) hoặc Nicardipine IV (5 → 15 mg/giờ)",
      caution: "Không truyền thuốc tiêu sợi huyết nếu chưa kiểm soát HA < 185/110 mmHg; theo dõi HA mỗi 15 phút trong 2 giờ đầu.",
      evaluate(sys, dia, map) {
        if (sys >= 185 || dia >= 110) {
          return {
            severity: "danger",
            actionTitle: "Chưa đạt ngưỡng tiêm rtPA/TNK — Cần hạ ngay < 185/110 mmHg",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Hạ xuống < 185/110 trước tiêm, sau đó giữ < 180/105 trong 24 giờ.`,
          };
        }
        if (sys >= 180 || dia >= 105) {
          return {
            severity: "warning",
            actionTitle: "Vượt ngưỡng duy trì 24h sau rtPA/TNK (< 180/105 mmHg)",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Nếu đã truyền rtPA/TNK, cần hạ xuống < 180/105 mmHg.`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "Đạt ngưỡng an toàn cho tiêu sợi huyết (< 180/105 mmHg)",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Tiếp tục theo dõi sát, tránh tụt HA.`,
        };
      },
    },
    {
      id: "ais_evt",
      group: "Đột quỵ cấp (Bảng 12.13)",
      name: "NMN cấp — Sau lấy huyết khối cơ học (EVT)",
      threshold: "Trong/sau 24h > 180/105 · Tái thông thành công: TRÁNH < 140",
      target: "Duy trì ≤ 180/105 mmHg và KHÔNG hạ HATT < 140 mmHg (24–72h)",
      firstLine: "Nicardipine IV hoặc Labetalol IV (khi > 180/105)",
      caution: "Class III (Có hại — Mức A): Sau tái tưới máu thành công tắc mạch lớn, hạ HATT < 140 mmHg trong 24–72 giờ đầu làm xấu kết cục chức năng.",
      evaluate(sys, dia, map) {
        if (sys > 180 || dia > 105) {
          return {
            severity: "danger",
            actionTitle: "Vượt ngưỡng sau EVT — Hạ thận trọng về 140 – 180 / < 105",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Hạ về ≤ 180/105 mmHg nhưng KHÔNG để HATT < 140 mmHg.`,
          };
        }
        if (sys < 140) {
          return {
            severity: "warning",
            actionTitle: "CẢNH BÁO: HATT < 140 mmHg sau tái tưới máu thành công!",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Tránh hạ áp thêm; xem xét nâng/duy trì tưới máu não (Class III: <140 có hại trong 24–72h).`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "Đang trong vùng an toàn sau lấy huyết khối (140 – 180 mmHg)",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Tiếp tục duy trì 140 – 180 / ≤ 105 mmHg.`,
        };
      },
    },
    {
      id: "aortic_dissection",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "Lóc tách động mạch chủ cấp",
      threshold: "Mọi mức HATT ≥ 120 mmHg",
      target: "HATT < 120 mmHg (100–120) & Nhịp tim < 60 l/p ngay lập tức",
      firstLine: "Esmolol IV (hoặc Labetalol IV) TRƯỚC để kiểm soát nhịp tim, phối hợp Nicardipine IV nếu cần",
      caution: "Kiểm soát nhịp tim trước khi dùng thuốc giãn mạch; tránh Hydralazine.",
      evaluate(sys, dia, map) {
        if (sys >= 120) {
          return {
            severity: "danger",
            actionTitle: "Hạ khẩn cấp HATT < 120 mmHg & Mạch < 60 l/p",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Giảm ngay xuống HATT 100 – 120 mmHg (giảm ~${sys - 120} mmHg).`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "HATT đạt mục tiêu < 120 mmHg — Kiểm tra mạch < 60 l/p",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Duy trì HATT 100–120 mmHg và kiểm soát đau, nhịp tim < 60 l/p.`,
        };
      },
    },
    {
      id: "ape_hf",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "Phù phổi cấp / Suy tim cấp mất bù",
      threshold: "HATT ≥ 140 mmHg kèm phù phổi cấp",
      target: "Hạ ngay HATT < 140 mmHg",
      firstLine: "Nitroglycerine IV (5 µg/phút, tăng 5 µg/phút mỗi 3–5p, tối đa 200 µg/phút) + Lợi tiểu quai IV",
      caution: "Không dùng chẹn beta (Esmolol/Labetalol) trong suy tim cấp mất bù.",
      evaluate(sys, dia, map) {
        if (sys >= 140) {
          return {
            severity: "danger",
            actionTitle: "Hạ ngay HATT < 140 mmHg bằng Nitroglycerine + Lợi tiểu quai",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Đưa HATT xuống < 140 mmHg (giảm ít nhất ${sys - 139} mmHg).`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "HATT < 140 mmHg — Theo dõi sát huyết động & đáp ứng lợi tiểu",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Tránh tụt HA gây giảm tưới máu thận/vành.`,
        };
      },
    },
    {
      id: "acs",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "Hội chứng mạch vành cấp (ACS)",
      threshold: "HATT ≥ 140 mmHg kèm đau ngực / NMCT",
      target: "HATT < 140 mmHg (tránh HATTr < 60 mmHg)",
      firstLine: "Nitroglycerine IV hoặc Labetalol / Esmolol IV (nếu không suy tim mất bù/nhịp chậm)",
      caution: "Tránh Hydralazine (nguy cơ cướp máu mạch vành) và tránh hạ HATTr < 60 mmHg.",
      evaluate(sys, dia, map) {
        if (sys >= 140) {
          return {
            severity: "danger",
            actionTitle: "Hạ ngay HATT < 140 mmHg (giữ HATTr ≥ 60 mmHg)",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Đưa HATT < 140 mmHg bằng Nitroglycerine / Chẹn beta IV.`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "HATT < 140 mmHg — Chú ý không để HATTr < 60 mmHg",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Duy trì tưới máu mạch vành tối ưu.`,
        };
      },
    },
    {
      id: "htn_enceph",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "Bệnh não THA / THA ác tính / PRES",
      threshold: "HA > 180/120 mmHg kèm tổn thương cơ quan đích cấp",
      target: "Giảm MAP 20 – 25% trong giờ đầu (không quá 25%)",
      firstLine: "Labetalol IV hoặc Nicardipine IV (5 → 15 mg/giờ)",
      caution: "Hạ quá nhanh > 25% MAP trong giờ đầu gây thiếu máu não, mạch vành hoặc thận cấp. Sau giờ đầu đưa dần về ~160/100 trong 2–6 giờ.",
      evaluate(sys, dia, map) {
        const map20 = Math.round(map * 0.8);
        const map25 = Math.round(map * 0.75);
        return {
          severity: sys > 180 || dia > 120 ? "danger" : "warning",
          actionTitle: "Hạ MAP 20–25% trong giờ đầu (KHÔNG quá 25%)",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Mục tiêu giờ đầu: MAP ${map25} – ${map20} mmHg (tránh thấp hơn ${map25} mmHg).`,
        };
      },
    },
    {
      id: "preeclampsia",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "Tiền sản giật nặng / Sản giật",
      threshold: "HA ≥ 160/110 mmHg ở thai phụ",
      target: "HATT < 160 và HATTr < 105 mmHg ngay lập tức",
      firstLine: "Labetalol IV, Hydralazine IV (10–20 mg chậm) hoặc Nicardipine IV (+ MgSO4)",
      caution: "Chống chỉ định tuyệt đối ACEi, ARB, Nitroprusside trong thai kỳ.",
      evaluate(sys, dia, map) {
        if (sys >= 160 || dia >= 110) {
          return {
            severity: "danger",
            actionTitle: "Cần hạ HA ngay < 160/105 mmHg + dự phòng co giật MgSO4",
            numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Đưa nhanh về < 160/105 mmHg, duy trì tưới máu rau thai.`,
          };
        }
        return {
          severity: "normal",
          actionTitle: "Đạt mục tiêu < 160/105 mmHg — Tiếp tục theo dõi sát mẹ & thai",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Theo dõi protein niệu, tiểu cầu, men gan và dấu hiệu tiền sản giật.`,
        };
      },
    },
    {
      id: "severe_asymptomatic",
      group: "THA Cấp cứu (Bảng 16.1–16.2)",
      name: "THA nặng (>180/120) KHÔNG tổn thương cơ quan đích cấp",
      threshold: "HA > 180/120 mmHg, KHÔNG có triệu chứng/TTCQĐ cấp",
      target: "KHÔNG hạ áp cấp cứu bằng thuốc IV; hạ từ từ bằng thuốc uống trong 24–48 giờ",
      firstLine: "Thuốc hạ áp ĐƯỜNG UỐNG (tái sử dụng / tăng liều / phối hợp phác đồ nền)",
      caution: "Cho BN nghỉ ngơi yên tĩnh 30 phút rồi đo lại HA. Hạ áp quá nhanh bằng thuốc IV hoặc Nifedipine nhỏ dưới lưỡi có thể gây thiếu máu não/tim cấp.",
      evaluate(sys, dia, map) {
        const safeMapMin = Math.round(map * 0.75);
        return {
          severity: sys > 180 || dia > 120 ? "warning" : "normal",
          actionTitle: "KHÔNG dùng thuốc tĩnh mạch hạ áp nhanh!",
          numericTarget: `Hiện tại ${sys}/${dia} (MAP ${map}) → Nghỉ 30p đo lại, chỉnh phác đồ uống hạ dần trong 24–48h (không hạ MAP đột ngột dưới ${safeMapMin} mmHg).`,
        };
      },
    },
  ];

  function calculateHtnCrisisGuidance(sysVal, diaVal, scenarioId) {
    const s = Number(sysVal);
    const d = Number(diaVal);
    const scenario = HTN_CRISIS_SCENARIOS.find((x) => x.id === scenarioId) || HTN_CRISIS_SCENARIOS[0];
    if (!s || !d || s < 40 || d < 20) return null;
    const map = Math.round((s + 2 * d) / 3);
    const evalOut = scenario.evaluate(s, d, map);
    return {
      sys: s,
      dia: d,
      map,
      scenario,
      severity: evalOut.severity,
      actionTitle: evalOut.actionTitle,
      numericTarget: evalOut.numericTarget,
    };
  }

  /**
   * CKD-EPI 2021 (Race-free) eGFR calculation
   * @param {number} creatVal - Serum Creatinine value
   * @param {string} unit - "umol/L" | "mg/dL"
   * @param {number} age - Age in years
   * @param {string} gender - "Nam" | "Nữ"
   */
  function calculateEgfrCkdEpi2021(creatVal, unit, age, gender) {
    const cr = Number(creatVal);
    const a = Number(age);
    if (!cr || cr <= 0 || !a || a <= 0) return null;
    const scrMgDl = unit === "umol/L" ? cr / 88.4 : cr;
    const isFemale = gender === "Nữ";
    const kappa = isFemale ? 0.7 : 0.9;
    const alpha = isFemale ? -0.241 : -0.302;
    const ratio = scrMgDl / kappa;
    const minPart = Math.pow(Math.min(ratio, 1), alpha);
    const maxPart = Math.pow(Math.max(ratio, 1), -1.2);
    const sexMult = isFemale ? 1.012 : 1.0;
    const egfr = 142 * minPart * maxPart * Math.pow(0.9938, a) * sexMult;
    const rounded = Math.round(egfr * 10) / 10;

    let stage = "G1 — Bình thường / cao (≥ 90)";
    let severity = "normal";
    if (rounded < 15) {
      stage = "G5 — Suy thận giai đoạn cuối (< 15)";
      severity = "danger";
    } else if (rounded < 30) {
      stage = "G4 — Giảm nặng (15 – 29)";
      severity = "danger";
    } else if (rounded < 45) {
      stage = "G3b — Giảm trung bình – nặng (30 – 44)";
      severity = "warning";
    } else if (rounded < 60) {
      stage = "G3a — Giảm nhẹ – trung bình (45 – 59)";
      severity = "warning";
    } else if (rounded < 90) {
      stage = "G2 — Giảm nhẹ (60 – 89)";
      severity = "normal";
    }
    return { egfr: rounded, stage, severity };
  }

  /**
   * BMI calculation (Asian-Pacific WHO classification commonly used in Vietnam)
   */
  function calculateBmi(weightKg, heightCm) {
    const w = Number(weightKg);
    const hCm = Number(heightCm);
    if (!w || w <= 0 || !hCm || hCm <= 0) return null;
    const hM = hCm / 100;
    const bmi = Math.round((w / (hM * hM)) * 10) / 10;
    let level = "Bình thường (18.5 – 22.9)";
    let severity = "normal";
    if (bmi < 18.5) {
      level = "Thiếu cân (< 18.5)";
      severity = "warning";
    } else if (bmi >= 30) {
      level = "Béo phì độ II (≥ 30)";
      severity = "danger";
    } else if (bmi >= 25) {
      level = "Béo phì độ I (25 – 29.9)";
      severity = "warning";
    } else if (bmi >= 23) {
      level = "Thừa cân (23 – 24.9)";
      severity = "warning";
    }
    return { bmi, level, severity };
  }

  global.DiBuongScores = {
    CHECKLIST_SCORES,
    HTN_CRISIS_SCENARIOS,
    calculateHtnCrisisGuidance,
    calculateEgfrCkdEpi2021,
    calculateBmi,
  };
})(window);
