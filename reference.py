"""Small-instance forward game oracle. Run python3 -I -B reference.py."""

from itertools import product
import json
from math import prod
from pathlib import Path
from random import Random
import subprocess


def _value(denoms, counts):
    return sum(d * n for d, n in zip(denoms, counts, strict=True))


def _pieces(tender):
    return [tender] if isinstance(tender, int) else tender


def _bounds(job):
    # In any complete play, at most floor(change / d) of denomination d
    # leave per sale. Opening pieces above the total can never be necessary.
    return tuple(sum(n * ((sum(_pieces(t)) - p) // d) for p, t, n in job['sales'])
                 for d in job['denoms'])


def _box(bounds):
    return product(*(range(b + 1) for b in bounds))


def _one_less(stock):
    for i, v in enumerate(stock):
        if v:
            yield stock[:i] + (v - 1,) + stock[i+1:]


class Game:
    """Given an actual drawer, try all possible arrivals and all exact payouts."""

    def __init__(self, job):
        self.denoms = job['denoms']
        self.start = tuple(n for _, _, n in job['sales'])
        self.bounds = _bounds(job)
        if prod(b + 1 for b in self.bounds) > 10000:
            raise ValueError('Exhaustive reference is for small cases only')
        self.actions = []
        self.receipts = []
        for price, tender, _ in job['sales']:
            due = sum(_pieces(tender)) - price
            payouts = _box(due // d for d in self.denoms)
            exact = [p for p in payouts if _value(self.denoms, p) == due]
            self.actions.append(sorted(exact, key=lambda p: (sum(p), p)))
            self.receipts.append([self.denoms.index(v) for v in _pieces(tender)])
        self.memo = {}

    def play(self, stock, left, sale, pay):
        after = [n - v for n, v in zip(stock, pay, strict=True)]
        if min(after) < 0:
            return None
        for i in self.receipts[sale]:
            after[i] += 1
        remaining = list(left)
        remaining[sale] -= 1
        return tuple(after), tuple(remaining)

    def choose(self, stock, left, sale):
        if left[sale] <= 0:
            raise ValueError('No such arrival left')
        for pay in self.actions[sale]:
            child = self.play(stock, left, sale, pay)
            if child is not None and self.win(*child):
                return pay
        return None

    def win(self, stock, left):
        key = stock, left
        if key not in self.memo:
            self.memo[key] = all(self.choose(stock, left, i) is not None
                                 for i, n in enumerate(left) if n)
        return self.memo[key]

    def frontier(self):
        winners = {s for s in _box(self.bounds) if self.win(s, self.start)}
        # A strategy remains feasible with extra pieces. Therefore a winner
        # is minimal iff every drawer one piece smaller is outside winners.
        minimal = [s for s in winners if winners.isdisjoint(_one_less(s))]
        return sorted(minimal, key=lambda s: (_value(self.denoms, s), sum(s), s))


def oracle(job):
    return [list(s) for s in Game(job).frontier()]


def choose(job, stock, remaining, sale):
    pay = Game(job).choose(tuple(stock), tuple(remaining), sale)
    return list(pay) if pay is not None else None


# Including a single tender, mixed tenders and giving the same denomination
# back. The last case also checks count vectors at the numeric endpoints.
FIXTURES = [
    ([1, 2], [[2, 2, 3]], [[0, 0]]),
    ([2, 3, 5], [[4, 5, 1]], []),
    ([1, 2, 3, 5], [[1, 5, 1]], [[0, 2, 0, 0], [1, 0, 1, 0],
                                [2, 1, 0, 0], [4, 0, 0, 0]]),
    ([1, 2, 5, 10], [[1, 2, 1], [3, 5, 1], [7, 10, 1]],
     [[2, 2, 0, 0], [4, 1, 0, 0], [6, 0, 0, 0]]),
    ([1, 2, 5, 10], [[4, [1, 5], 1], [7, [2, 10], 1]],
     [[1, 2, 0, 0], [3, 1, 0, 0], [5, 0, 0, 0], [0, 1, 1, 0], [2, 0, 1, 0]]),
    ([1, 2, 5, 10], [[4, [1, 5], 3]], [[0, 2, 0, 0], [2, 1, 0, 0], [4, 0, 0, 0]]),
    ([1, 5], [[5, [1, 5], 12]], [[1, 0]]),
    ([1, 10], [[10, [1, 1, 1, 1, 1, 10], 2]], [[5, 0]]),
    ([2, 5], [[6, [2, 5], 1]], []),
    ([1, 10000], [[9998, [10000], 2]], [[4, 0]]),
]


def _seeded(count=480):
    rng = Random(20261229)
    for i in range(count):
        while True:
            n = rng.randint(2, 5)
            denoms = sorted(rng.sample(range(2, 11), n - 1) + [1]) if i % 4 else (
                sorted(rng.sample(range(2, 11), n)))
            sales = []
            for _ in range(1 + i % 3):
                tender = [rng.choice(denoms)]
                if (i // 3) % 2:
                    tender = sorted(tender + rng.choices(denoms, k=rng.randint(1, 2)))
                due = rng.randint(0, min(sum(tender)-1, 7))
                price = sum(tender) - due
                sales.append([price, tender[0] if len(tender) == 1 else tender, rng.randint(1, 2)])
            if len({(p, tuple(_pieces(t))) for p, t, _ in sales}) != len(sales):
                continue
            job = dict(denoms=denoms, sales=sales)
            if prod(b + 1 for b in _bounds(job)) <= 450:
                yield job
                break


def _expect(game, front, extra=()):
    seen = set()
    probes, answers = [], []

    def visit(stock, left):
        if (stock, left) in seen:
            return
        seen.add((stock, left))
        for i, n in enumerate(left):
            if not n:
                continue
            probes.append((stock, left, i))
            pay = game.choose(stock, left, i)
            immediate = next((p for p in game.actions[i] if game.play(stock, left, i, p)), None)
            answers.append([pay, immediate])
            if pay is not None:
                visit(*game.play(stock, left, i, pay))

    for stock in front:
        visit(stock, game.start)
        for short in _one_less(stock):
            visit(short, game.start)
    for stock in extra:
        visit(stock, game.start)
    return probes, answers


NODE = """
import {readFileSync} from 'node:fs'
import {prepare} from './core.mjs'
const jobs=JSON.parse(readFileSync(0,'utf8'))
console.log(JSON.stringify(jobs.map(([job,probes])=>{
  const {front,inspect,choose}=prepare(job)
  return [front,probes.map(p=>[choose(...p),inspect(...p).immediate])]
})))
"""


def _compare(expected, actual):
    if json.dumps(actual) != json.dumps(expected):
        raise AssertionError((expected, actual))


def _negative():
    right = [[[0, 1], [2, 0]], [[[0, 1], [0, 1]], [None, [2, 0]]]]
    wrong = [
        [right[0][1:], right[1]],
        [right[0][::-1], right[1]],
        [right[0] + [[3, 0]], right[1]],
        [right[0], right[1][:1]],
        [right[0], [[None, [0, 1]], right[1][1]]],
        [right[0], [right[1][0], [[2, 0], [2, 0]]]],
        [right[0], [right[1][0], [None, None]]],
    ]
    for sample in wrong:
        try:
            _compare(right, sample)
        except AssertionError:
            continue
        raise AssertionError('Corruption survived')
    return len(wrong)


def main():
    jobs = [dict(denoms=d, sales=s) for d, s, _ in FIXTURES]
    extras = {}
    # Fewest pieces for six is 5+1, leaving no way to pay five.
    # Three twos instead leave the five available.
    extras[len(jobs)] = [(1, 3, 1, 0)]
    jobs.append(dict(denoms=[1, 2, 5, 10], sales=[[4, 10, 1], [5, 10, 1]]))
    # Two equally short payouts for four, resolved by the count vector.
    extras[len(jobs)] = [(1, 2, 1, 0)]
    jobs.append(dict(denoms=[1, 2, 3, 5], sales=[[1, 5, 1]]))
    seeded = list(_seeded())
    jobs.extend(seeded)
    queries, expected = [], []
    drawers = decisions = refusals = departures = 0
    for i, job in enumerate(jobs):
        g = Game(job)
        front = g.frontier()
        if i < len(FIXTURES):
            _compare(FIXTURES[i][2], front)
        if all(len(_pieces(t)) == 1 for _, t, _ in job['sales']):
            # Highest tenders first preclude any reuse. Every minimal
            # drawer must therefore fund the entire change bill.
            bill = sum((sum(_pieces(t))-p)*n for p, t, n in job['sales'])
            for stock in front:
                _compare(bill, _value(g.denoms, stock))
        probes, answers = _expect(g, front, extras.get(i, ()))
        drawers += len(front)
        decisions += len(probes)
        refusals += sum(p is None for p, _ in answers)
        departures += sum(p is not None and p != m for p, m in answers)
        queries.append((job, probes))
        expected.append([front, answers])
    out = subprocess.check_output(['node', '--input-type=module', '-e', NODE],
                                  cwd=Path(__file__).resolve().parent,
                                  input=json.dumps(queries), text=True)
    for i, (ref, got) in enumerate(zip(expected, json.loads(out), strict=True)):
        try:
            _compare(ref, got)
        except AssertionError as exc:
            raise AssertionError((i, jobs[i])) from exc
    if not (refusals and departures):
        raise AssertionError('Missing refusal or non-myopic payout')
    print(f'PASS: {len(jobs)-len(seeded)} fixtures, {len(seeded)} seeded jobs, '
          f'{drawers} minimal drawers, {decisions} action probes, {refusals} refusals, '
          f'{departures} payouts differing from immediate, {_negative()} corruptions caught.')


if __name__ == '__main__':
    main()
