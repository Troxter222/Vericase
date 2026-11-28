"""Inspect normalized SAFIA scenario exchanges before persistence."""

import csv
import io
import json

from pydantic import ValidationError

from app.domain.model import Scenario

ENTITIES = {
    "machine": "machines",
    "worker": "workers",
    "material": "materials",
    "job": "jobs",
    "event": "events",
}


def report(source: str, format_: str):
    findings = []

    def issue(code, location, message, severity="error"):
        findings.append(
            {
                "severity": severity,
                "code": code,
                "location": location,
                "message": message,
            }
        )

    def distinct_keys(pairs):
        data = {}
        for key, value in pairs:
            if key in data:
                raise ValueError(f"Duplicate JSON field {key!r}")
            data[key] = value
        return data

    def unpack_json():
        payload = json.loads(source, object_pairs_hook=distinct_keys)
        if not isinstance(payload, dict):
            raise ValueError("Scenario must be a JSON object")
        if "scenario" in payload:
            return payload["scenario"], payload.get("units")
        return payload, payload.get("units")

    def unpack_csv():
        reader = csv.DictReader(io.StringIO(source.lstrip("\ufeff")))
        if set(reader.fieldnames or ()) != {"entity", "owner", "id", "payload"}:
            raise ValueError("Expected CSV columns entity,owner,id,payload")
        data = {plural: [] for plural in ENTITIES.values()}
        header = None
        ids = set()
        operation_rows = []
        for row in reader:
            location = f"row {reader.line_num}"
            try:
                payload = json.loads(row["payload"], object_pairs_hook=distinct_keys)
                if not isinstance(payload, dict):
                    raise ValueError("payload must be a JSON object")
                kind, owner, key = row["entity"], row["owner"], row["id"]
                identity = kind, owner, key
                if identity in ids:
                    issue("duplicate", location, f"Duplicate entity key {identity}")
                    continue
                ids.add(identity)
                if kind == "scenario":
                    if header is not None:
                        issue(
                            "duplicate",
                            location,
                            "Only one scenario record is permitted",
                        )
                    else:
                        header = payload
                elif kind == "operation":
                    operation_rows.append((owner, key, payload, location))
                elif kind in ENTITIES:
                    if kind != "event":
                        if payload.get("id", key) != key:
                            issue(
                                "id_mismatch",
                                location,
                                "Record ID conflicts with payload",
                            )
                        payload = {**payload, "id": key}
                    data[ENTITIES[kind]].append(payload)
                else:
                    issue("unknown_entity", location, f"Unknown entity {kind!r}")
            except (TypeError, ValueError) as error:
                issue("malformed_row", location, str(error))
        if header is None:
            issue("missing_header", "scenario", "Missing scenario record")
            header = {}
        jobs = {job.get("id"): job for job in data["jobs"]}
        for owner, key, payload, location in operation_rows:
            if owner not in jobs:
                issue(
                    "unknown_job",
                    location,
                    f"Operation references missing job {owner!r}",
                )
                continue
            ops = jobs[owner].setdefault("operations", [])
            if not isinstance(ops, list):
                issue("invalid_route", location, "Job operations must be a list")
                continue
            if payload.get("id", key) != key:
                issue("id_mismatch", location, "Operation ID conflicts with payload")
            ops.append({**payload, "id": key})
        return {**header, **data}, header.pop("units", None)

    parsed = None
    try:
        payload, units = unpack_csv() if format_ == "csv" else unpack_json()
        if isinstance(payload, dict):
            payload.pop("units", None)
        if units is None:
            issue(
                "units_assumed",
                "units",
                "Assumed integer minutes, units of product and UZS.",
                "warning",
            )
        elif units != {"time": "minute", "quantity": "unit", "currency": "UZS"}:
            issue(
                "units",
                "units",
                "Expected minute, unit and UZS. Convert values before import.",
            )
        parsed = Scenario.model_validate(payload)
        for job in parsed.jobs:
            if job.release > parsed.horizon:
                issue(
                    "release_after_horizon",
                    job.id,
                    "Batch is released after the shift horizon.",
                    "warning",
                )
            if job.deadline < job.release:
                issue(
                    "deadline_before_release",
                    job.id,
                    "Deadline precedes release.",
                    "warning",
                )
        if not parsed.synthetic:
            issue(
                "data_provenance",
                "synthetic",
                "Imported data is labeled non-synthetic by the operator.",
                "warning",
            )
    except ValidationError as error:
        for entry in error.errors(include_input=False):
            issue(
                entry["type"],
                ".".join(map(str, entry["loc"])) or "scenario",
                entry["msg"],
            )
    except (ValueError, csv.Error, RecursionError) as error:
        issue("invalid_document", format_, str(error))
    errors = sum(item["severity"] == "error" for item in findings)
    return {
        "valid": parsed is not None and errors == 0,
        "errors": errors,
        "warnings": len(findings) - errors,
        "issues": findings,
        "scenario": parsed.model_dump(mode="json")
        if parsed is not None and not errors
        else None,
    }
