"""Reproducible event-level validation on the synthetic simulator."""
import argparse
import json
from dataclasses import replace
from pathlib import Path
from time import perf_counter_ns

import numpy as np
import pandas as pd
import torch

from sentinel.analytical_network import SANN
from sentinel.model_explainability import export
from sentinel.physics import DT, Machine, RATE
from sentinel.physics_features import FeatureExtractor, TEMPORAL
from sentinel.profiles import PROFILES
from sentinel.simulation import WarningState, compare, fixed_threshold

ROOT = Path(__file__).resolve().parents[1]
METHODS = ("Пороги", "Z-score", "EWMA", "Тепловой остаток", "SANN без времени", "SANN")
CASES = (
    ("healthy", "", 1., 1.), ("normal_load", "load", 1., 1.),
    ("healthy_variation", "", 1., 1.20), ("bearing", "bearing", 1., 1.),
    ("slow_bearing", "bearing", .58, 1.), ("fast_bearing", "bearing", 2., 1.),
    ("imbalance", "imbalance", 1., 1.), ("friction", "friction", 1., 1.),
    ("overheat", "overheat", 1., 1.), ("overload", "overload", 1., 1.),
    ("cooling", "cooling", 1., 1.22), ("fan", "fan", 1., .83),
    ("drive", "drive", 1., 1.), ("multiple", "multiple", 1., 1.),
    ("noise", "noise", 1.6, 1.), ("missing", "missing", 1., 1.),
    ("sensor", "sensor", 1., 1.), ("unseen", "supply", 1., 1.),
)
DEVICES = ("MX-02", "OV-01", "FM-01", "MT-01", "CL-01")


def evaluate(model, profile, seed, case):
    label, scenario, intensity, capacity = case
    # Nominal profile stays unchanged for the detector. The plant receives
    # off-nominal effective capacity and armature power in variation cases.
    m = Machine(profile, seed, variation=capacity)
    if capacity != 1:
        m.profile = replace(profile, watts=profile.watts * (1 + .10 * (capacity - 1)))
    extractor = FeatureExtractor(profile)
    m.inject(scenario, intensity, 20.)
    scores = []
    failure = None
    for time in np.arange(0, 221, DT):
        sample = m.step(time)
        if m.failed:
            failure = float(time)
            break
        z, _ = extractor.extract(sample)
        scores.append((time, sample, z))

    source = torch.tensor(np.array([row[2] for row in scores]), dtype=torch.float32)
    ablation = source.clone()
    ablation[:, sorted(TEMPORAL)] = 0.
    predictions = model(torch.cat((source, ablation)))[0].flatten().tolist()
    half = len(scores)
    first = [None] * len(METHODS)
    persistence = [WarningState() for _ in METHODS]
    smooth = np.zeros(source.shape[1])
    for i, (time, sample, z) in enumerate(scores):
        smooth = .72 * smooth + .28 * np.asarray(z)
        indices = (fixed_threshold(sample, profile), 60. if max(map(abs, z)) >= 3 else 0.,
                   60. if np.max(np.abs(smooth)) >= 2.6 else 0., 60. if abs(z[10]) >= 3 else 0.,
                   predictions[i + half], predictions[i])
        for j, index in enumerate(indices):
            if persistence[j].update(index) in {"warning", "critical"} and first[j] is None:
                first[j] = float(time)
    rows = []
    for method, alert in zip(METHODS, first):
        positive = scenario in RATE and failure is not None
        early = bool(positive and alert is not None and 20 <= alert < failure)
        rows.append(dict(seed=seed, device=profile.id, case=label, method=method, scenario=scenario,
                         failure=failure, alert=alert, positive=positive, early=early,
                         latency=alert - 20 if early else None, lead=failure - alert if early else None,
                         false_alarm=alert is not None and (not positive or alert < 20)))
    return rows


def quantiles(series):
    return {key: round(float(series.quantile(value)), 2) if not series.dropna().empty else None
            for key, value in (("median", .5), ("p10", .1), ("p90", .9))}


def summarize(frame):
    positive = int(frame.positive.sum())
    negative = len(frame) - positive
    tp = int(frame.early.sum())
    fp = int(frame.false_alarm.sum())
    fp_negative = int((frame.false_alarm & ~frame.positive).sum())
    missed = positive - tp
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / positive if positive else None
    f1_denominator = 2 * tp + fp + missed
    return dict(runs=len(frame), failures=positive, early=tp, missed=missed, false_alerts=fp,
                false_alerts_no_failure=fp_negative, precision=precision, recall=recall,
                detection_rate=recall, missed_failure_rate=missed / positive if positive else None,
                false_negative_rate=missed / positive if positive else None,
                f1=2 * tp / f1_denominator if f1_denominator else None,
                false_positive_rate=fp_negative / negative if negative else None,
                lead=quantiles(frame.lead), latency=quantiles(frame.latency))


def run(seeds):
    torch.set_num_threads(1)
    model = SANN()
    rows = []
    for seed in range(seeds):
        for identifier in DEVICES:
            for case in CASES:
                rows.extend(evaluate(model, PROFILES[identifier], 10_000 + seed, case))
    data = pd.DataFrame(rows)
    methods = {method: summarize(data[data.method == method]) for method in METHODS}
    cases = {name: summarize(block) for name, block in data[data.method == "SANN"].groupby("case")}
    devices = {name: summarize(block) for name, block in data[data.method == "SANN"].groupby("device")}
    sample = torch.zeros(12)
    for _ in range(150):
        model(sample)
    durations = []
    for _ in range(2000):
        t0 = perf_counter_ns()
        model(sample)
        durations.append((perf_counter_ns() - t0) / 1000)
    paired = []
    for case in ("bearing", "cooling", "load", "missing", "sensor"):
        for policy in ("reactive", "threshold"):
            for seed in range(seeds):
                for side, result in zip((policy, "SANN"), compare(model, case, policy, 20_000 + seed)):
                    paired.append({"case": case, "baseline": policy, "side": side, "seed": 20_000 + seed,
                                   **{key: result[key] for key in ("planned", "unplanned", "failures", "maintenance_cost", "cost", "lost", "output")}})
    economics = pd.DataFrame(paired)
    output = ROOT / "results"
    export(model, output)
    data.to_csv(output / "episodes.csv", index=False)
    economics.to_csv(output / "maintenance.csv", index=False)
    result = dict(version=model.version, runs=len(data) // len(METHODS), seeds=seeds,
                  methods=methods, devices=devices, cases=cases,
                  inference_us=dict(mean=float(np.mean(durations)), **quantiles(pd.Series(durations))),
                  maintenance=economics.drop(columns="seed").groupby(["case", "baseline", "side"]).mean().reset_index().to_dict("records"))
    (output / "experiments.json").write_text(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
    for method, metrics in methods.items():
        print(method, metrics["early"], metrics["missed"], metrics["false_alerts"], metrics["lead"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--seeds", type=int, default=30)
    run(parser.parse_args().seeds)
