"""Batch SQLite mutations for Phrasebook entries."""

import sqlite3
from typing import Any, List, Optional


def normalize_positive_ids(raw_ids: Any) -> List[int]:
    """Deduplicate raw phrase IDs while preserving order and rejecting booleans."""
    seen: set[int] = set()
    normalized_ids: List[int] = []
    for candidate in raw_ids or []:
        if isinstance(candidate, int) and not isinstance(candidate, bool) and candidate > 0 and candidate not in seen:
            seen.add(candidate)
            normalized_ids.append(candidate)
    return normalized_ids


def batch_delete_phrase_rows(conn: sqlite3.Connection, raw_ids: Any) -> int:
    """Delete matching phrase rows in 500-item SQLite parameter batches."""
    valid_ids = normalize_positive_ids(raw_ids)
    if not valid_ids:
        return 0
    total_deleted = 0
    for offset in range(0, len(valid_ids), 500):
        id_chunk = valid_ids[offset:offset + 500]
        placeholders = ",".join("?" for _ in id_chunk)
        cursor = conn.execute(f"DELETE FROM phrases WHERE id IN ({placeholders})", id_chunk)
        total_deleted += cursor.rowcount
    conn.commit()
    return total_deleted


def batch_update_phrase_rows(
    conn: sqlite3.Connection,
    raw_ids: Any,
    *,
    update_category: bool,
    category_id: Optional[int],
    favorite: Optional[bool],
) -> int:
    """Apply category or favorite updates across selected phrase IDs in chunks."""
    assignments: List[str] = []
    field_params: List[Any] = []
    if update_category:
        assignments.append("category_id = ?")
        field_params.append(category_id)
    if favorite is not None:
        assignments.append("favorite = ?")
        field_params.append(1 if favorite else 0)
    if not assignments:
        raise ValueError("No phrase fields specified for batch update.")

    valid_ids = normalize_positive_ids(raw_ids)
    if not valid_ids:
        return 0

    assignments.append("updated_at = datetime('now','localtime')")
    set_clause = ", ".join(assignments)
    total_updated = 0
    for offset in range(0, len(valid_ids), 500):
        id_chunk = valid_ids[offset:offset + 500]
        placeholders = ",".join("?" for _ in id_chunk)
        cursor = conn.execute(
            f"UPDATE phrases SET {set_clause} WHERE id IN ({placeholders})",
            [*field_params, *id_chunk],
        )
        total_updated += cursor.rowcount
    conn.commit()
    return total_updated
