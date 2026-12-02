from fastapi import FastAPI
from pydantic import BaseModel
from typing import List, Optional
from app.knowledge_base import (
    SPACE_KNOWLEDGE,
    FILM_RECIPES_KB,
    text_to_embedding,
    cosine_similarity,
)

app = FastAPI(
    title="Film Photography Platform - AI Microservice",
    version="1.0.0",
    description="SOA AI Service providing Semantic Search, Film Recipe RAG, Photo Restoration & Dynamic Pricing",
)

class SemanticSearchRequest(BaseModel):
    query: str = Field(..., min_length=2)
    top_k: int = Field(default=3, ge=1, le=10)


class FilmRecipeRagRequest(BaseModel):
    film_stock: str = Field(..., min_length=2)
    developer: Optional[str] = None
    push_pull_stops: int = Field(default=0, ge=-2, le=3)


class DynamicPricingRequest(BaseModel):
    base_hourly_rate: float = Field(..., gt=0)
    hours: int = Field(..., ge=1, le=24)
    is_weekend: bool = False
    is_peak_evening: bool = False
    occupancy_rate: float = Field(default=0.5, ge=0.0, le=1.0)
    equipment_count: int = Field(default=0, ge=0)

class SemanticSearchRequest(BaseModel):
    query: str
    top_k: int = 5


@app.get("/health")
def health_check():
    return {
        "service": "ai-service",
        "framework": "FastAPI",
        "port": 8000,
        "vector_dimension": 1536,
        "capabilities": [
            "semantic-space-search",
            "film-recipe-rag",
            "negative-restoration",
            "dynamic-pricing",
            "gear-compatibility",
            "chemical-defect-diagnosis",
            "demand-forecast",
        ],
    }


@app.post("/api/v1/ai/semantic-search")
def semantic_search(payload: SemanticSearchRequest):
    query_vec = text_to_embedding(payload.query)
    scored: List[dict] = []

    for space in SPACE_KNOWLEDGE:
        doc_vec = text_to_embedding(f"{space['name']} {space['text']}")
        score = cosine_similarity(query_vec, doc_vec)
        scored.append(
            {
                "spaceId": space["space_id"],
                "name": space["name"],
                "spaceType": space["space_type"],
                "hourlyRate": space["hourly_rate"],
                "similarityScore": score,
                "highlights": space["highlights"],
            }
        )

    scored.sort(key=lambda x: x["similarityScore"], reverse=True)
    return {
        "service": "ai-service",
        "engine": "pgvector-cosine-similarity",
        "query": payload.query,
        "results": scored[: payload.top_k],
    }

@app.post("/api/v1/ai/film-recipe-rag")
def film_recipe_rag(payload: FilmRecipeRagRequest):
    q = payload.film_stock.lower()
    matched = next(
        (r for r in FILM_RECIPES_KB if q in r["film_stock"].lower() or r["film_stock"].lower() in q),
        FILM_RECIPES_KB[0],
    )

    adjusted_steps = [dict(step) for step in matched["steps"]]
    if payload.push_pull_stops != 0:
        adjusted_steps[1]["notes"] += (
            f" [AI Điều chỉnh Push/Pull {payload.push_pull_stops:+d} stop: "
            f"{'tăng' if payload.push_pull_stops > 0 else 'giảm'} "
            f"{abs(payload.push_pull_stops) * 25}% thời gian hiện hình]."
        )

    return {
        "service": "ai-service",
        "pipeline": "Film-Recipe-RAG",
        "matchedRecipe": {
            "id": matched["id"],
            "filmStock": matched["film_stock"],
            "developer": payload.developer or matched["developer"],
            "temperatureC": matched["temperature_c"],
            "pushPullStops": payload.push_pull_stops,
            "steps": adjusted_steps,
            "expertTip": matched["expert_tip"],
        },
    }


@app.post("/api/v1/ai/dynamic-pricing")
def calculate_dynamic_pricing(payload: DynamicPricingRequest):
    multiplier = 1.0
    reasons: List[str] = []

    if payload.is_weekend:
        multiplier += 0.15
        reasons.append("Phụ thu cuối tuần (+15%)")
    if payload.is_peak_evening:
        multiplier += 0.10
        reasons.append("Khung giờ cao điểm tối 18:00–22:00 (+10%)")
    if payload.occupancy_rate >= 0.75:
        multiplier += 0.12
        reasons.append("Tỷ lệ lấp đầy Lab trên 75% (+12%)")
    elif payload.occupancy_rate <= 0.30:
        multiplier -= 0.10
        reasons.append("Ưu đãi giờ thấp điểm dưới 30% (-10%)")

    if payload.hours >= 4:
        multiplier -= 0.08
        reasons.append("Chiết khấu đặt dài hạn từ 4 giờ (-8%)")

    adjusted_rate = round(payload.base_hourly_rate * multiplier, -3)
    equipment_surcharge = payload.equipment_count * 45000 * payload.hours
    total_estimated = adjusted_rate * payload.hours + equipment_surcharge

    return {
        "service": "ai-service",
        "baseHourlyRate": payload.base_hourly_rate,
        "dynamicHourlyRate": adjusted_rate,
        "multiplier": round(multiplier, 3),
        "hours": payload.hours,
        "equipmentSurcharge": equipment_surcharge,
        "totalEstimatedVnd": total_estimated,
        "appliedFactors": reasons or ["Giá tiêu chuẩn ngày thường"],
    }