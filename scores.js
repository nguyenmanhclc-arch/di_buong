/**
 * Đi buồng — Clinical Scoring & Bedside Calculators Module
 * Includes:
 *   1. PADUA Prediction Score (VTE risk in hospitalized medical patients)
 *   2. IMPROVE Bleeding Risk Score (Bleeding risk in hospitalized medical patients)
 *   3. CHA2DS2-VASc (Stroke risk in atrial fibrillation)
 *   4. HAS-BLED (Major bleeding risk on anticoagulation)
 *   5. CURB-65 (Community-acquired pneumonia severity)
 *   6. qSOFA (Quick bedside sepsis screening)
 *   7. eGFR (CKD-EPI 2021) & BMI Calculator
 */

(function (global) {
  "use strict";

  const CHECKLIST_SCORES = [
    {
      id: "padua",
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
      shortName: "CHA₂DS₂-VASc",
      title: "Thang điểm CHA₂DS₂-VASc",
      subtitle: "Đánh giá nguy cơ đột quỵ ở bệnh nhân rung nhĩ không do bệnh van tim",
      criteria: [
        { id: "chf", label: "C — Suy tim sung huyết / Rối loạn chức năng thất trái", detail: "", points: 1 },
        { id: "htn", label: "H — Tăng huyết áp", detail: "Đang điều trị hoặc HA > 140/90 mmHg", points: 1 },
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
    {
      id: "curb65",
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
      id: "morse",
      shortName: "Nguy cơ trượt ngã (Morse)",
      title: "Thang điểm đánh giá nguy cơ trượt ngã (Morse Fall Scale)",
      subtitle: "Sàng lọc và phân tầng nguy cơ té ngã ở bệnh nhân nội trú (chuẩn Bộ Y tế)",
      criteria: [
        { id: "fall_hx", label: "1. Tiền sử ngã trong 3 tháng gần đây", detail: "Hoặc nhập viện do té ngã", points: 25 },
        { id: "sec_diag", label: "2. Có bệnh lý đi kèm (≥ 2 chẩn đoán)", detail: "Có từ 2 chẩn đoán bệnh trở lên trong hồ sơ bệnh án", points: 15 },
        { id: "aid_furniture", label: "3. Dụng cụ hỗ trợ: Vịn vào đồ đạc khi đi lại", detail: "Phải bám tường, bàn, ghế... để di chuyển (chọn 1 mức ở mục 3)", points: 30, group: "morse_aid" },
        { id: "aid_crutch", label: "3. Dụng cụ hỗ trợ: Dùng nạng / gậy / khung tập đi", detail: "Không dùng hoặc nằm tại giường = 0 điểm", points: 15, group: "morse_aid" },
        { id: "iv_line", label: "4. Đang truyền tĩnh mạch / đặt khóa Heparin", detail: "", points: 20 },
        { id: "gait_impaired", label: "5. Dáng đi: Khiếm khuyết / Loạng choạng", detail: "Khó đứng dậy, mất thăng bằng, phải bám víu (chọn 1 mức ở mục 5)", points: 20, group: "morse_gait" },
        { id: "gait_weak", label: "5. Dáng đi: Yếu", detail: "Bước ngắn, khom người hoặc kéo lê chân nhưng còn giữ được thăng bằng", points: 10, group: "morse_gait" },
        { id: "mental", label: "6. Tình trạng tâm thần: Quên / Đánh giá quá cao khả năng bản thân", detail: "Không tuân thủ hướng dẫn hạn chế vận động", points: 15 },
      ],
      interpret(score) {
        if (score >= 45) {
          return {
            severity: "danger",
            level: "Nguy cơ trượt ngã cao (≥ 45 điểm)",
            recommendation: "Áp dụng can thiệp phòng ngừa té ngã tích cực: đánh dấu nguy cơ ngã cao, hạ thấp giường, nâng thanh chắn, luôn có người hỗ trợ khi đi lại/vệ sinh, rà soát thuốc an thần hoặc gây hạ huyết áp tư thế.",
          };
        }
        if (score >= 25) {
          return {
            severity: "warning",
            level: "Nguy cơ trượt ngã trung bình (25 – 44 điểm)",
            recommendation: "Áp dụng các biện pháp phòng ngừa chuẩn: hướng dẫn dùng chuông gọi, mang dép chống trượt, đảm bảo đủ ánh sáng, lối đi thông thoáng và sàn nhà khô ráo.",
          };
        }
        return {
          severity: "normal",
          level: "Nguy cơ trượt ngã thấp (0 – 24 điểm)",
          recommendation: "Thực hiện chăm sóc điều dưỡng cơ bản và đánh giá lại khi thay đổi tình trạng lâm sàng hoặc sau dùng thuốc ảnh hưởng thăng bằng.",
        };
      },
    },
    {
      id: "gout_2015",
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
    calculateEgfrCkdEpi2021,
    calculateBmi,
  };
})(window);
