"""Command-line entry point for planning and reproducible experiments."""

import sys

from phoenix.core import main as core


def main():
    if len(sys.argv) > 1 and sys.argv[1] == "benchmark":
        del sys.argv[1]
        from experiments.run_benchmark import main as benchmark

        benchmark()
    else:
        core()


if __name__ == "__main__":
    main()
