#!/usr/bin/env python3
"""Compare empty history and the same saved example with/without Pi hints."""
from run_cases import main

if __name__ == '__main__':
    main('09-label-batch,10-stock-stream', 'baseline,reactrell,passive,seeded')
