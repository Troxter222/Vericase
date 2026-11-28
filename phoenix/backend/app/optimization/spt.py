"""spt dispatch strategy."""

from app.optimization.dispatch import dispatch


def optimize(problem, config, deadline):
    return dispatch(problem, config, "spt", deadline)
