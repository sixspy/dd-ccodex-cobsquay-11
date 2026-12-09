import pytest
from fastapi.testclient import TestClient

from cobsquay.app import create_app
from cobsquay.cut_registry import CUT_HANDLERS, run_cut

# 刀11（cobsquay-11）已落地为真实复现演练，不再是 pending 空桩；
# 其余十四刀仍为预埋空桩。
PENDING_CUTS = [cut_id for cut_id in range(1, 16) if cut_id != 11]


@pytest.mark.parametrize("cut_id", PENDING_CUTS)
def test_cut_handler_pending(cut_id):
    assert cut_id in CUT_HANDLERS
    res = run_cut(cut_id, {"probe": True})
    assert res["status"] == "pending"
    assert res["writes_formal"] is False


def test_cut_11_handler_is_real_green_drill():
    assert 11 in CUT_HANDLERS
    res = run_cut(11, {"sample_id": "QY-ESC-EDGE-11"})
    assert res["status"] == "green"
    assert res["caliber"] == "B_sandbox_draft"
    assert res["caliber_locked"] is True
    assert res["same_source"]["consistent"] is True


def test_cut_api():
    client = TestClient(create_app())
    login = client.post("/api/auth/login", json={"username": "quay01", "password": "quay01"})
    headers = {"Authorization": "Bearer " + login.json()["token"]}
    res = client.post("/api/cuts/7/probe", headers=headers, json={})
    assert res.json()["status"] == "pending"
