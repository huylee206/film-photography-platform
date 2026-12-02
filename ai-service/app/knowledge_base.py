import hashlib
import math
from typing import List, Dict, Any

EMBEDDING_DIM = 1536

SPACE_KNOWLEDGE: List[Dict[str, Any]] = [
    {
        "space_id": "sp-01",
        "name": "Saigon Silver Halide Darkroom #1",
        "space_type": "DARKROOM",
        "hourly_rate": 180000,
        "text": "phòng tối đen trắng rọi ảnh giấy bạc ilford beseler 23ciii đèn đỏ safelight quận 1",
        "highlights": ["2 máy rọi Beseler 23CIII", "Đèn đỏ Ilford SL1", "Quạt hút mùi D-76/Fixer"],
    },
    {
        "space_id": "sp-02",
        "name": "ChoLon Medium Format Analog Studio",
        "space_type": "ANALOG_STUDIO",
        "hourly_rate": 320000,
        "text": "studio chụp chân dung máy phim medium format large format đèn profoto d2 phông vô cực quận 5",
        "highlights": ["Profoto D2 500Ws", "Trần cao 3.8m", "Ánh sáng tự nhiên hướng Bắc"],
    },
    {
        "space_id": "sp-03",
        "name": "Kodak C-41 & ECN-2 Hybrid Processing Lab",
        "space_type": "HYBRID_LAB",
        "hourly_rate": 250000,
        "text": "tráng phim màu tự động jobo cpp3 c41 ecn2 máy scan noritsu hs1800 bàn soi cri 98 quận 3",
        "highlights": ["Tráng C-41 & ECN-2", "Máy scan Noritsu HS-1800", "Tủ hút khí độc hóa chất màu"],
    },
]

FILM_RECIPES_KB: List[Dict[str, Any]] = [
    {
        "id": "rec-hp5-d76",
        "film_stock": "Ilford HP5 Plus 400",
        "developer": "Kodak D-76 (1+1)",
        "iso_shot": 400,
        "temperature_c": 20.0,
        "steps": [
            {"stage": "1. Pre-soak (Ngâm nước sơ bộ)", "duration": "1 phút", "notes": "Nước lọc 20°C giúp thuốc ngấm đều nhũ tương."},
            {"stage": "2. Developer (Hiện hình D-76 1+1)", "duration": "11 phút", "notes": "Đảo nhẹ 30 giây đầu, sau đó đảo 4 lần mỗi phút."},
            {"stage": "3. Stop Bath (Hãm thuốc)", "duration": "1 phút", "notes": "Ilfostop 1+19 ở 20°C."},
            {"stage": "4. Fixer (Định hình)", "duration": "5 phút", "notes": "Ilford Rapid Fixer 1+4, đảo liên tục phút đầu."},
            {"stage": "5. Final Wash (Rửa sạch)", "duration": "10 phút", "notes": "Rửa dưới vòi nước chảy nhẹ 20°C và tráng Photo-Flo."},
        ],
        "expert_tip": "Nếu chụp push lên ISO 1600 (+2 stops), tăng thời gian Developer lên 16 phút 30 giây.",
    },
    {
        "id": "rec-portra400-c41",
        "film_stock": "Kodak Portra 400",
        "developer": "Kodak Flexicolor C-41",
        "iso_shot": 400,
        "temperature_c": 38.0,
        "steps": [
            {"stage": "1. Color Developer (Hiện màu C-41)", "duration": "3 phút 15 giây", "notes": "Duy trì chính xác 38.0°C ± 0.2°C bằng bể ổn nhiệt Jobo."},
            {"stage": "2. Bleach (Tẩy bạc)", "duration": "4 phút 20 giây", "notes": "Sục khí nhẹ trước khi đổ thuốc vào tank."},
            {"stage": "3. Wash (Rửa trung gian)", "duration": "3 phút", "notes": "Nước ấm 35–38°C."},
            {"stage": "4. Fixer (Định hình màu)", "duration": "4 phút 20 giây", "notes": "Đảm bảo phim trong hoàn toàn."},
            {"stage": "5. Final Rinse & Stabilizer", "duration": "1 phút 30 giây", "notes": "Không rửa lại bằng nước thường sau bước Stabilizer."},
        ],
        "expert_tip": "Portra 400 chịu dư sáng (overexpose) rất tốt +1 đến +2 stops cho tông da pastel mịn.",
    },
    {
        "id": "rec-cinestill800t-c41",
        "film_stock": "Cinestill 800T",
        "developer": "C-41 Standard Process",
        "iso_shot": 800,
        "temperature_c": 38.0,
        "steps": [
            {"stage": "1. Color Developer (C-41)", "duration": "3 phút 15 giây", "notes": "Không cần bước tẩy Remjet vì lớp phủ đã được loại bỏ sẵn."},
            {"stage": "2. Bleach & Fix (Blix)", "duration": "6 phút 30 giây", "notes": "Giữ ổn định 38°C, đảo đều mỗi 30 giây."},
            {"stage": "3. Wash & Stabilizer", "duration": "4 phút", "notes": "Treo khô nơi ít bụi, tránh vuốt tay lên mặt nhũ tương."},
        ],
        "expert_tip": "Chụp ban đêm dưới đèn neon tạo hiệu ứng quầng sáng đỏ (halation) đặc trưng.",
    },
]


def text_to_embedding(text: str) -> List[float]:
    """Generate deterministic normalized 1536-dim semantic vector for pgvector cosine search."""
    vec = [0.0] * EMBEDDING_DIM
    tokens = [t.strip(".,!?()[]{}:;\"'").lower() for t in text.split() if t.strip()]
    if not tokens:
        return vec

    for tok in tokens:
        digest = hashlib.sha256(tok.encode("utf-8")).digest()
        for i in range(8):
            idx = int.from_bytes(digest[i * 2 : i * 2 + 2], "big") % EMBEDDING_DIM
            sign = 1.0 if digest[16 + i] % 2 == 0 else -1.0
            vec[idx] += sign

    norm = math.sqrt(sum(v * v for v in vec)) or 1.0
    return [round(v / norm, 6) for v in vec]


def cosine_similarity(v1: List[float], v2: List[float]) -> float:
    dot = sum(a * b for a, b in zip(v1, v2))
    return max(0.0, min(1.0, round(dot, 4)))