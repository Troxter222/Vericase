"""Apply a machine failure to the initial equipment availability."""

from phoenix.simulation.events import MachineFailure


def initial_availability(machines, failure: MachineFailure):
    return [
        failure["repair"] if machine["id"] == failure["machine"] else 0
        for machine in machines
    ]
