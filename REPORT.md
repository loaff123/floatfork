# FloatFork technical report

A stall may need several denominations even for a single price. A customer can hand over 12 in two pieces to receive 5 back for a 7 purchase. The scenario model assumes a short price and tender mix supplied by the operator. Use it to test an opening float or train a cashier. There is no estimate of how often that mix occurs.

## Model and correctness

The state is an inventory of pieces and remaining sale counts. An adversary selects any remaining type, then the cashier sees the payment and chooses exact change from the current inventory. Only then can the cashier deposit the tender. The guarantee quantifies over **every** next type but lets the payout depend on that arrival and current drawer.

In [core.mjs](core.mjs), each remaining count vector has an upward-closed set of winning inventories. Extra pieces cannot hurt. Store only the componentwise minimal vectors. At the terminal state the zero vector suffices. Given a next type t, payout p, receipt b and winning child minimum y, the current drawer must cover p and leave at least y after the deposit. The smallest such drawer is

    p + max(0, y − b)

with componentwise arithmetic. Take the union over payouts and child minima, then intersect across all possible next types by taking pairwise componentwise maxima. Remove dominated vectors and duplicates after each merge. Induction on unserved sales proves necessity and sufficiency. Sorting by piece count first permits dominance tests against strictly shorter vectors only.

For existing stock s and minimum m, the cheapest addition covering m is max(0, m − s). Every winner covers some minimum, so sorting these additions gives a global optimum. Sort by added value, added piece count, then original frontier rank (value, pieces, lexicographic counts from low denomination to high). Each step chooses a payable vector preserving the guarantee, with fewest pieces and the same lexicographic tie rule. This does not minimise total handling across the shift.

[formats.mjs](formats.mjs) owns validation, ranking, checkpoints and CSV for the CLI and web app. Treat analysis objects as read-only. Reports are detached copies. When the first immediately payable choice loses the guarantee, a losing child must admit a next type with no safe payout. Repeating this selection against the same local cashier produces a concrete failing branch. This is one example, not a probability or necessarily the shortest failure. Two payouts with equal piece counts can differ in safety. The CSV risk letters follow the immediate choice, while the give and after columns describe the safe one.

## What can actually be saved?

If each piece received exceeds the change due on its own sale, sort sales by nonincreasing change. No piece received earlier can pay any subsequent change. Thus the total change is a lower bound and separate reserves attain it. This covers every single-piece tender with positive price. The mixed payment extension permits a small received piece to help even in a bad order. With existing stock, compare top-ups separately from these empty-drawer figures.

The stronger static comparator picks one fixed payout per type, including repeated copies. For each denomination its requirement equals

    sum over types of quantity × max(paid out − received, 0)
      + max over types of min(paid out, received)

Here the first term covers all positive net deficits. To maximise the pre-deposit requirement for a particular last sale, precede it with every positive deficit except that copy. This attains the first term plus that sale's smaller of payout and receipt. Different denominations can reach their worst cases in different orders, all of which must be covered. Enumerate every assignment and select the cheapest. The benchmark also checks each positive component by removing one piece and seeking a failure.

## Paired experiment

[benchmark.mjs](benchmark.mjs) uses seed 0xf147f04b, 36 warmups and 30 synthetic batches at each size 3, 4 and 5 for each group. Each planner gets the same input, one thread and a complete run, with six execution orders balanced and both audit orders balanced. Timings include payout enumeration. Every generated comparison completed. Counts below are jobs out of 90 per row. The last column measures a local cashier using the fewest available pieces on the adaptive opening inventory.

| Payment group | Lower value vs separate | Lower vs best fixed | Local failures |
|---|---:|---:|---:|
| Single piece | 0 | 0 | 0 |
| Two large pieces | 0 | 0 | 0 |
| Alternating single and mixed | 62 | 32 | 0 |
| Small piece and note | 87 | 53 | 4 |
| Split tender | 80 | 32 | 0 |
| Irregular denominations | 84 | 41 | 0 |

Against separate reserves, 313 wins and 227 ties by value. Opening piece count was lower 206 times and **higher 24 times**. Against the best fixed payout assignment, 158 wins and 382 ties with a maximum gain of 7 units. The adaptive policy had zero failures across 10,363 reachable nonterminal states summed across jobs. Only four jobs defeated the local cashier. These are deliberately constructed distributions with small change amounts up to 9, unsuitable for predicting field savings.

On Linux AMD EPYC 9V74 with [these versions](runtime.lock), median / p95 planning times in ms were 0.011 / 0.029 separate, 0.027 / 0.353 fixed and 0.702 / 9.308 adaptive. The adaptive calculation costs more time and returns the full frontier. A 12-sale, six-type, six-denomination stress case took 424.41 ms for planning, with 729 count states, 828,202 pairs and 36 opening minima. Peak RSS for the whole benchmark was 80,808 KiB. Gates were 5 s on that case and 384 MiB overall. [Measured results](evidence/benchmark.json) include counterexamples and a second 12-sale case refused for excessive work.

Memoisation limits count states to the product of (quantity + 1), at most 729 here. Frontier width and exact payout enumeration can still grow rapidly. There are hard limits of 100,000 enumeration visits and 500 payouts per type, 1,500,000 candidate pairs and 30 million dominance checks per job, 50,000 unique candidates and 3,000 retained vectors per merge. Exceeding any bound aborts with no partial plan. Browser computation is synchronous and can briefly pause input. A budget refusal leaves feasibility unknown.

## Independent checks and review

- [reference.py](reference.py) searches forward from concrete inventories, independently enumerating exact payouts and trying every arrival. Its inventory bound sums the maximum possible outgoing pieces per denomination across all sales. Additional opening pieces cannot be needed. It compares full minimal sets and action choices, including positions one piece short. Seed 20261229, 480 generated jobs restricted to at most 450 opening candidates and 12 fixtures. [Results](evidence/reference.txt) cover 845 minima, 19,173 decisions including 1,952 refusals, and seven caught mutations.
- [Tests](test.mjs) exercise all 2,400 plan/order pairs for the example. The [damaged report](evidence/damaged.json) still gives the correct amount but changes the payout for A, breaking the guarantee. Both verification and browser restore reject it. Review also found output aliasing and ambiguous top-up labels. Detached snapshots, mutation tests and explicit mix counts address these issues.
- [Chromium checks](evidence/browser.txt) exercise four widths, EN and 简中, touch simulation, keyboard, refresh, local computation, invalid edits and downloads on the project subpath. [Twelve axe scans](evidence/axe.txt) reported no violations for the selected WCAG 2.0/2.1 A and AA rules. Dialog contrast marked incomplete was checked with computed colours. These are scoped automated checks. No physical phones, screen readers or live stall trials were tested.
- No runtime packages or external assets. Test-only dependencies are pinned separately. Playwright uses Apache-2.0, greenlet MIT and PSF terms, pyee MIT, typing_extensions PSF terms and axe-core MPL-2.0. No copies ship in the site.
