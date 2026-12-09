"""遥测投喂、沙箱试解、正式吊次册写入。"""

from __future__ import annotations

import threading
from typing import Any

from cobsquay import db
from cobsquay.berth.service import BerthService
from cobsquay.hoist.pipeline import build_stuffed_frame, parse_payload_input, verify_roundtrip
from cobsquay.stuffing.cobs import cobs_decode
from cobsquay.stuffing.slip import slip_decode

# 正式吊次册提交临界区：刀11 争用演练中两路并发/交错提交时，
# 序号分配 + 唯一性写入必须串行，杜绝两路都宣布入册或 UNIQUE 冲突。
_FORMAL_COMMIT_LOCK = threading.RLock()


class HoistService:
    def feed_telemetry(
        self,
        *,
        berth_id: int,
        hoist_label: str,
        payload_raw: str,
        actor: str,
    ) -> dict[str, Any]:
        payload, perr = parse_payload_input(payload_raw)
        if perr:
            return {"ok": False, "error": perr}
        berth = BerthService().get(berth_id)
        if not berth:
            return {"ok": False, "error": "unknown_berth"}
        built = build_stuffed_frame(payload)
        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO telemetry_feeds
                (berth_id, hoist_label, raw_hex, payload_preview, stuffed_hex, created_by)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    berth_id,
                    hoist_label,
                    payload.hex(),
                    built["payload_preview"],
                    built["stuffed_hex"],
                    actor,
                ),
            )
            feed_id = cur.lastrowid
            BerthService(conn).audit(
                "feed",
                f"泊位{berth['code']} 吊具{hoist_label} 投喂 feed={feed_id}",
                actor,
            )
        return {"ok": True, "feed_id": feed_id, **built, "berth": berth}

    def insert_feed_row(
        self,
        *,
        berth_id: int,
        hoist_label: str,
        raw_hex: str,
        stuffed_hex: str,
        actor: str,
    ) -> int:
        """刀11 演练用：显式给定已解码载荷与成帧 hex 落一条投喂记录。"""
        from cobsquay.stuffing.slip import hex_preview

        payload = bytes.fromhex(raw_hex)
        with db.transaction() as conn:
            cur = conn.execute(
                """
                INSERT INTO telemetry_feeds
                (berth_id, hoist_label, raw_hex, payload_preview, stuffed_hex, created_by)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    berth_id,
                    hoist_label,
                    raw_hex,
                    hex_preview(payload, 32),
                    stuffed_hex,
                    actor,
                ),
            )
            feed_id = cur.lastrowid
            BerthService(conn).audit(
                "feed",
                f"刀11演练 泊位{berth_id} 吊具{hoist_label} 投喂 feed={feed_id}",
                actor,
            )
        return int(feed_id)

    def sandbox_decode(self, *, frame_hex: str, feed_id: int | None = None) -> dict[str, Any]:
        rt = verify_roundtrip(frame_hex)
        slip_err = None
        cobs_err = None
        try:
            frame = bytes.fromhex(frame_hex.replace(" ", ""))
            inner, slip_err = slip_decode(frame, require_boundaries=True)
            if slip_err is None and inner:
                _, cobs_err = cobs_decode(inner)
        except ValueError:
            slip_err = "bad_hex"
        with db.transaction() as conn:
            conn.execute(
                """
                INSERT INTO sandbox_runs (feed_id, frame_hex, decode_ok, slip_error, cobs_error, notes)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    feed_id,
                    frame_hex.replace(" ", ""),
                    1 if rt.get("ok") else 0,
                    slip_err,
                    cobs_err,
                    "sandbox_probe",
                ),
            )
        return {
            "decode_ok": bool(rt.get("ok")),
            "roundtrip": rt,
            "slip_error": slip_err,
            "cobs_error": cobs_err,
        }

    def commit_formal(
        self,
        *,
        feed_id: int,
        frame_version_id: int,
        actor: str,
    ) -> dict[str, Any]:
        # 整个"复验 → 分配序号 → 插入正式册 → 审计"在同一把提交锁与
        # 同一个 SQLite 事务内完成，保证并发两路只各成一序、不双写。
        with _FORMAL_COMMIT_LOCK:
            return self._commit_formal_locked(
                feed_id=feed_id,
                frame_version_id=frame_version_id,
                actor=actor,
            )

    def _commit_formal_locked(
        self,
        *,
        feed_id: int,
        frame_version_id: int,
        actor: str,
    ) -> dict[str, Any]:
        with db.transaction() as conn:
            feed = conn.execute(
                "SELECT * FROM telemetry_feeds WHERE id = ?", (feed_id,)
            ).fetchone()
            if not feed:
                return {"ok": False, "error": "unknown_feed"}
            ver = conn.execute(
                "SELECT * FROM frame_versions WHERE id = ? AND registered = 1",
                (frame_version_id,),
            ).fetchone()
            if not ver:
                return {"ok": False, "error": "version_unregistered"}
            rt = verify_roundtrip(feed["stuffed_hex"])
            if not rt.get("ok"):
                conn.execute(
                    """
                    INSERT INTO refuse_frames (source, frame_hex, reason_code, reason_text)
                    VALUES (?, ?, ?, ?)
                    """,
                    (
                        f"feed:{feed_id}",
                        feed["stuffed_hex"],
                        "decode_fail",
                        str(rt.get("error")),
                    ),
                )
                return {"ok": False, "error": "frame_decode_fail", "refused": True}
            seq = BerthService(conn).next_sequence(feed["berth_id"])
            cur = conn.execute(
                """
                INSERT INTO formal_hoist_entries
                (feed_id, berth_id, hoist_label, sequence_no, payload_hex, frame_version_id)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    feed_id,
                    feed["berth_id"],
                    feed["hoist_label"],
                    seq,
                    feed["raw_hex"],
                    frame_version_id,
                ),
            )
            entry_id = int(cur.lastrowid)
            BerthService(conn).audit(
                "formal_commit",
                f"feed={feed_id} entry={entry_id} seq={seq} ver={ver['label']} cut11-gate",
                actor,
            )
        return {
            "ok": True,
            "sequence_no": seq,
            "entry_id": entry_id,
            "feed_id": feed_id,
            "version": ver["label"],
        }

    def list_formal(self, berth_id: int | None = None) -> list[dict[str, Any]]:
        q = """
        SELECT f.id, f.sequence_no, f.hoist_label, f.payload_hex, f.committed_at,
               f.feed_id,
               b.code AS berth_code, v.label AS version_label
        FROM formal_hoist_entries f
        JOIN berths b ON b.id = f.berth_id
        LEFT JOIN frame_versions v ON v.id = f.frame_version_id
        """
        args: tuple = ()
        if berth_id is not None:
            q += " WHERE f.berth_id = ?"
            args = (berth_id,)
        q += " ORDER BY f.id DESC LIMIT 200"
        with db.transaction() as conn:
            rows = conn.execute(q, args).fetchall()
        return [dict(r) for r in rows]

    def list_feeds(self, limit: int = 50) -> list[dict[str, Any]]:
        with db.transaction() as conn:
            rows = conn.execute(
                """
                SELECT t.id, t.hoist_label, t.payload_preview, t.stuffed_hex, t.created_at,
                       b.code AS berth_code
                FROM telemetry_feeds t
                JOIN berths b ON b.id = t.berth_id
                ORDER BY t.id DESC LIMIT ?
                """,
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]
