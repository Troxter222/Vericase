"""Explicit financial assumptions in UZS, distinct from schedule metrics."""

from pydantic import Field

from app.domain.model import Model


class Assumptions(Model):
    capex: int = Field(default=25_000_000, ge=0, le=1_000_000_000_000)
    monthly_opex: int = Field(default=1_000_000, ge=0, le=1_000_000_000_000)
    failures_per_month: float = Field(default=8, ge=0, le=10000, allow_inf_nan=False)
    idle_minute_cost: int = Field(default=0, ge=0, le=1_000_000_000)
    realization: float = Field(default=1, ge=0, le=2, allow_inf_nan=False)
    calibrated_avoidable_loss: float | None = Field(
        default=None, ge=0, le=1_000_000_000_000, allow_inf_nan=False
    )
    repair_minutes: float = Field(default=0, ge=0, le=100_000, allow_inf_nan=False)
    calibrated_effect_per_repair_minute: float = Field(
        default=0, ge=-1_000_000_000, le=1_000_000_000, allow_inf_nan=False
    )
    extra_maintenance_per_failure: float = Field(
        default=0, ge=0, le=1_000_000_000, allow_inf_nan=False
    )
    margin_multiplier: float = Field(default=1, ge=0, le=10, allow_inf_nan=False)


def impact(baseline, phoenix, assumptions, idle_delta=0, lost_margin_delta=0):
    simulated_delta = baseline - phoenix
    if assumptions.calibrated_avoidable_loss is None:
        adjusted_case = (
            simulated_delta + (assumptions.margin_multiplier - 1) * lost_margin_delta
        )
        basis = "scenario_delta"
    else:
        adjusted_case = assumptions.calibrated_avoidable_loss
        basis = "calibrated_assumption"
    saved = adjusted_case + assumptions.idle_minute_cost * idle_delta
    saved += (
        assumptions.repair_minutes * assumptions.calibrated_effect_per_repair_minute
    )
    realized = (
        saved * assumptions.realization - assumptions.extra_maintenance_per_failure
    )
    monthly = realized * assumptions.failures_per_month - assumptions.monthly_opex

    def roi(years):
        return (
            (12 * years * monthly - assumptions.capex) / assumptions.capex
            if assumptions.capex
            else None
        )

    return {
        "basis": basis,
        "scenario_delta": simulated_delta,
        "saved_loss": saved,
        "monthly_benefit": monthly,
        "payback_months": assumptions.capex / monthly if monthly > 0 else None,
        "break_even_events_per_month": assumptions.monthly_opex / realized
        if realized > 0
        else None,
        "annual_roi": roi(1),
        "roi_3_years": roi(3),
        "roi_5_years": roi(5),
        "cumulative_effect": [
            {"months": period, "effect": period * monthly - assumptions.capex}
            for period in (0, 12, 24, 36, 48, 60)
        ],
    }


def sensitivity(baseline, phoenix, assumptions, idle_delta=0, lost_margin_delta=0):
    expected = impact(baseline, phoenix, assumptions, idle_delta, lost_margin_delta)
    direction = 1 if expected["saved_loss"] >= 0 else -1

    def change(**updates):
        return impact(
            baseline,
            phoenix,
            assumptions.model_copy(update=updates),
            idle_delta,
            lost_margin_delta,
        )

    def scenario(optimistic):
        sign = 1 if optimistic else -1
        realization = assumptions.realization * (1 + sign * direction * 0.25)
        per_failure = (
            expected["saved_loss"] * realization
            - assumptions.extra_maintenance_per_failure
        )
        frequency_direction = 1 if per_failure >= 0 else -1
        return change(
            realization=realization,
            failures_per_month=assumptions.failures_per_month
            * (1 + sign * frequency_direction * 0.25),
        )

    return {
        "expected": expected,
        "conservative": scenario(False),
        "optimistic": scenario(True),
        "sensitivity": [
            {
                "factor": field,
                "multiplier": factor,
                **change(**{field: getattr(assumptions, field) * factor}),
            }
            for field in (
                "capex",
                "monthly_opex",
                "failures_per_month",
                "realization",
                "idle_minute_cost",
                "repair_minutes",
                "margin_multiplier",
                "extra_maintenance_per_failure",
            )
            for factor in (0.75, 1.0, 1.25)
        ],
    }
