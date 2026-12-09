from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from cobsquay import cut_registry
from cobsquay.routes_auth import require_user

router = APIRouter(prefix="/api/cuts", tags=["cuts"])


class CutProbeBody(BaseModel):
    note: str | None = None
    frame_hex: str | None = None
    # 刀11 复现参数（其余刀忽略这些字段）
    sample_id: str | None = None
    cut_at: int | None = None
    caliber: str | None = None
    replay_budget_ms: float | None = None


@router.get("/")
def list_all(_user=Depends(require_user)):
    return {"items": cut_registry.list_cuts()}


@router.get("/11/state")
def cut11_state(_user=Depends(require_user)):
    """刀11 最近一次同源演练报告 + 沙箱未齐草稿 + 首段闸门。"""
    from cobsquay.stuffing.cut11 import latest_state

    return latest_state()


@router.get("/11/drafts")
def cut11_drafts(sample_id: str | None = None, _user=Depends(require_user)):
    """填充帧沙箱中的半截 ESC 未齐草稿清单（乙口径存身地）。"""
    from cobsquay.stuffing.cut11 import list_drafts

    return {"items": list_drafts(sample_id=sample_id)}


@router.post("/{cut_id}/probe")
def probe_cut(cut_id: int, body: CutProbeBody | None = None, user=Depends(require_user)):
    payload = body.model_dump(exclude_none=True) if body else {}
    # 把当班操作人注入演练上下文（审计/投喂 created_by）。
    payload["actor"] = user["username"]
    return cut_registry.run_cut(cut_id, payload)
