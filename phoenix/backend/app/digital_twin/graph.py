"""Production asset topology derived from the modeled operation routes."""

import networkx as nx


def topology(scenario):
    graph = nx.DiGraph()
    stages = {machine.id: machine.stage for machine in scenario.machines}
    graph.add_nodes_from(sorted(set(stages.values()) | {"warehouse", "shipping"}))
    for job in scenario.jobs:
        routes = {
            op.id: sorted({stages[mode.machine] for mode in op.modes})
            for op in job.operations
        }
        outgoing = {pred for op in job.operations for pred in op.predecessors}
        for op in job.operations:
            previous = [
                stage for pred in op.predecessors for stage in routes[pred]
            ] or ["warehouse"]
            graph.add_edges_from(
                (left, right)
                for left in previous
                for right in routes[op.id]
                if left != right
            )
            if op.id not in outgoing:
                graph.add_edges_from(
                    (stage, "shipping")
                    for stage in routes[op.id]
                    if stage != "shipping"
                )
    criticality = nx.betweenness_centrality(graph)
    return {
        "nodes": [
            {
                "id": node,
                "centrality": criticality[node],
                "machines": [
                    machine.id for machine in scenario.machines if machine.stage == node
                ],
            }
            for node in graph.nodes
        ],
        "edges": [{"source": left, "target": right} for left, right in graph.edges],
        "alternatives": {
            f"{job.id}/{op.id}": [mode.machine for mode in op.modes]
            for job in scenario.jobs
            for op in job.operations
            if len(op.modes) > 1
        },
    }
