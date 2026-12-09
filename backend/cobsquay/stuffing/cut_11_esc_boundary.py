"""刀11 · 流式断在 ESC 边界禁半转义入册（cobsquay-11 / QY-ESC-EDGE-11）。

当班口径锁定为乙路径 ``B_sandbox_draft``，完整复现与三面同源判定见
:mod:`cobsquay.stuffing.cut11`。本模块只做注册表适配：``POST /api/cuts/11/probe``
调用后返回整次演练的结构化报告（green/red），不再返回 pending 空桩。
"""

from __future__ import annotations

from typing import Any

from cobsquay.stuffing.cut11 import CALIBER_ID, CUT_ID, CUT_TITLE, SAMPLE_ID, run_cut11_drill

__all__ = ["CUT_ID", "TITLE", "CALIBER", "handle"]

TITLE = CUT_TITLE
CALIBER = CALIBER_ID


def handle(payload: dict | None = None) -> dict[str, Any]:
    body = payload or {}
    try:
        return run_cut11_drill(body)
    except Exception as exc:  # noqa: BLE001 - 探针端点须把异常收敛为红面报告
        return {
            "status": "red",
            "verdict": "error",
            "cut_id": CUT_ID,
            "cut_title": TITLE,
            "task_id": "cobsquay-11",
            "sample_id": body.get("sample_id") or SAMPLE_ID,
            "caliber": CALIBER_ID,
            "caliber_locked": True,
            "writes_formal": False,
            "error": f"{type(exc).__name__}: {exc}",
        }
