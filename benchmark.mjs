// Paired synthetic study. Run node benchmark.mjs with Node 24.
import { strict as assert } from 'node:assert'
import { performance } from 'node:perf_hooks'
import { prepare } from './core.mjs'

const seed = 0xf147f04b
let state = seed
function draw(lo, hi) {
  state ^= state << 13
  state ^= state >>> 17
  state ^= state << 5
  return lo + Math.floor((state >>> 0) * (hi - lo + 1) / 2 ** 32)
}
function sum(values) { return values.reduce((s, v) => s + v, 0) }
function received(tender) { return Array.isArray(tender) ? tender : [tender] }
function value(denoms, counts) { return sum(counts.map((q, i) => q * denoms[i])) }
function compare(a, b) {
  const pieces = sum(a) - sum(b)
  if (pieces) return pieces
  for (let i = 0; i < a.length; ++i) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}

// Independent ascending payout enumeration for the reference policies.
function catalogue({ denoms, sales }) {
  return sales.map(([price, tender]) => {
    const choices = []
    function visit(owed, counts) {
      if (counts.length === denoms.length) {
        if (!owed) choices.push(counts)
        return
      }
      const d = denoms[counts.length]
      for (let q = 0; q * d <= owed; ++q) visit(owed - q * d, [...counts, q])
    }
    visit(sum(received(tender)) - price, [])
    return choices.sort(compare)
  })
}
function reserve(job) {
  const payouts = catalogue(job)
  const stock = job.denoms.map((_, j) =>
    sum(job.sales.map(([,, n], t) => payouts[t][0][j] * n)))
  return { stock, payouts }
}

// Branch on the next sale type, memoising identical states. One failing
// prefix disproves a guarantee. Even if a policy fails, visit every branch
// where that policy can continue so surviving paths are checked as well.
function audit({ denoms, sales }, opening, choose) {
  const visited = new Set()
  let witness = null
  function visit(stock, left, path) {
    if (!sum(left)) return
    const key = left + '/' + stock
    if (visited.has(key)) return
    visited.add(key)
    for (let t = 0; t < left.length; ++t) {
      if (!left[t]) continue
      const [price, tender] = sales[t]
      const pay = choose(stock, left, t)
      const prefix = [...path, t]
      if (!pay) {
        if (!witness || witness.order.length > prefix.length)
          witness = { order: prefix, failedStock: stock, change: sum(received(tender)) - price }
        continue
      }
      assert.equal(pay.length, denoms.length)
      assert.ok(pay.every((v, i) => Number.isSafeInteger(v) && v >= 0 && v <= stock[i]))
      assert.equal(value(denoms, pay), sum(received(tender)) - price)
      const next = stock.map((v, j) => v - pay[j] + received(tender).filter(d => d === denoms[j]).length)
      assert.equal(value(denoms, next), value(denoms, stock) + price)
      visit(next, left.map((n, j) => n - Number(j === t)), prefix)
    }
  }
  visit(opening, sales.map(s => s[2]), [])
  return { states: visited.size, witness }
}
function cashier(payouts) {
  return (stock, _, t) => payouts[t].find(p => p.every((q, j) => q <= stock[j]))
}

const groups = ['single', 'largeOnly', 'mixed', 'smallAndNote', 'split', 'irregular']
const sizes = [3, 4, 5]
function generate(group, n) {
  const denoms = group === 'irregular' ? [1, 3, 4, 10, 20] : [1, 2, 5, 10, 20]
  const sales = []
  for (let i = 0; i < n; ++i) {
    const random = (a, b) => denoms[draw(a, b)]
    let faces
    if (group === 'single' || group === 'mixed' && i % 2) faces = [random(1, 4)]
    else if (group === 'largeOnly') faces = [random(3, 4), random(3, 4)]
    else if (group === 'smallAndNote') faces = [random(0, 1), random(3, 4)]
    else faces = Array.from({ length: draw(2, 4) }, () => random(0, 3))
    faces.sort((a, b) => a - b)
    const price = sum(faces) - draw(0, Math.min(9, sum(faces) - 1))
    const tender = faces.length === 1 ? faces[0] : faces
    const index = sales.findIndex(([p, t]) => p === price && String(t) === String(tender))
    if (index < 0) sales.push([price, tender, 1])
    else sales[index][2]++
  }
  return { denoms, sales }
}
// Exact static comparator. Choose a fixed payout vector for each type,
// including repeat sales. A component needs all positive net outflows
// plus the largest within-sale amount covered by the corresponding tender.
// Put the type attaining that extra requirement immediately after the
// positive outflows (omit its own last copy from the preceding sales).
function fixed(job) {
  const choices = catalogue(job)
  const incoming = job.sales.map(([, tender]) =>
    job.denoms.map(d => received(tender).filter(v => v === d).length))
  const assigned = []
  let best
  function visit(t) {
    if (t < choices.length) {
      for (const payout of choices[t]) {
        assigned[t] = payout
        visit(t + 1)
      }
      return
    }
    const stock = job.denoms.map((_, j) => {
      let deficit = 0, buffer = 0
      for (let i = 0; i < assigned.length; ++i) {
        deficit += Math.max(0, assigned[i][j] - incoming[i][j]) * job.sales[i][2]
        buffer = Math.max(buffer, Math.min(assigned[i][j], incoming[i][j]))
      }
      return deficit + buffer
    })
    const amount = value(job.denoms, stock)
    if (!best || amount < best.amount || amount === best.amount && compare(stock, best.stock) < 0)
      best = { amount, stock, payouts: assigned.slice() }
  }
  visit(0)
  return best
}
const orders = [['reserve', 'fixed', 'adaptive'], ['reserve', 'adaptive', 'fixed'],
  ['fixed', 'reserve', 'adaptive'], ['fixed', 'adaptive', 'reserve'],
  ['adaptive', 'reserve', 'fixed'], ['adaptive', 'fixed', 'reserve']]
function run({ group, job, order }) {
  const ms = {}
  let optimal, separate, committed
  for (const key of orders[order]) {
    const start = performance.now()
    if (key === 'reserve') separate = reserve(job)
    else if (key === 'fixed') committed = fixed(job)
    else optimal = prepare(job)
    ms[key] = performance.now() - start
  }
  assert.deepEqual(optimal.payouts, separate.payouts)
  const opening = optimal.front[0], baseline = separate.stock
  const savings = value(job.denoms, baseline) - value(job.denoms, opening)
  const gainOverFixed = committed.amount - value(job.denoms, opening)
  assert.ok(savings >= gainOverFixed && gainOverFixed >= 0)
  const fixedAudit = audit(job, committed.stock, (_, __, t) => committed.payouts[t])
  assert.equal(fixedAudit.witness, null)
  // Check each positive component is necessary under that payout rule.
  for (let j = 0; j < committed.stock.length; ++j) if (committed.stock[j]) {
    const less = committed.stock.slice()
    less[j]--
    const retry = audit(job, less, (stock, _, t) =>
      committed.payouts[t].every((q, k) => q <= stock[k]) ? committed.payouts[t] : null)
    assert.ok(retry.witness)
  }
  // In these controls, an order exists in which no tender can be reused.
  if (group === 'single' || group === 'largeOnly') assert.deepEqual(opening, baseline)

  const myopic = cashier(separate.payouts)
  const visits = {}
  for (const key of order % 2 ? ['adaptive', 'myopic'] : ['myopic', 'adaptive']) {
    const start = performance.now()
    visits[key] = audit(job, opening, key === 'myopic' ? myopic : optimal.choose)
    ms[key + 'Audit'] = performance.now() - start
  }
  assert.equal(visits.adaptive.witness, null)
  if (group === 'single' || group === 'largeOnly') assert.equal(visits.myopic.witness, null)
  return { job, group, opening, baseline, savings, committed, gainOverFixed, visits, ms }
}

const cases = []
for (let i = 0; i < 30; ++i) for (const n of sizes) for (const group of groups) {
  cases.push({ group, job: generate(group, n), order: i % 6 })
}
const warmups = cases.slice(0, 36)
for (const job of warmups) run(job)
const rows = cases.map(run)
function summarize(rs) {
  const count = f => rs.filter(f).length
  return {
    cases: rs.length,
    lowerOpeningValue: count(r => r.savings > 0),
    equalValue: count(r => r.savings === 0),
    fewerOpeningPieces: count(r => sum(r.opening) < sum(r.baseline)),
    moreOpeningPieces: count(r => sum(r.opening) > sum(r.baseline)),
    maxValueSaved: Math.max(...rs.map(r => r.savings)),
    lowerThanFixed: count(r => r.gainOverFixed > 0),
    maxGainOverFixed: Math.max(...rs.map(r => r.gainOverFixed)),
    myopicFails: count(r => r.visits.myopic.witness),
    adaptiveStates: sum(rs.map(r => r.visits.adaptive.states)),
    myopicStates: sum(rs.map(r => r.visits.myopic.states))
  }
}
function timing(key) {
  const times = rows.map(r => r.ms[key]).sort((a, b) => a - b)
  const at = p => +times[Math.ceil(times.length * p) - 1].toFixed(5)
  return { p50: at(.5), p95: at(.95), max: at(1) }
}
const ms = Object.fromEntries(Object.keys(rows[0].ms).map(k => [k, timing(k)]))
const refused = { denoms: [1, 2, 5, 10, 20, 50],
  sales: [[9,[1,10],2],[9,[2,10],2],[11,[5,10],2],[15,20,2],[15,[1,20],2],[45,[2,50],2]] }
assert.throws(() => prepare(refused), /budget/)
const job = { denoms: [1, 2, 5, 10, 20, 50],
  sales: [[9,[1,10],2],[9,[2,10],2],[11,[5,10],2],[15,20,2],[19,[1,20],2],[48,[2,50],2]] }
const start = performance.now()
const result = prepare(job)
ms.stress = +(performance.now() - start).toFixed(5)
const stress = { job, opening: result.front[0], frontLength: result.front.length, stats: result.stats,
  audit: audit(job, result.front[0], result.choose) }
assert.equal(stress.audit.witness, null)
const rssKiB = process.resourceUsage().maxRSS
const example = ({ms, ...rest} = {}) => Object.keys(rest).length ? rest : null
const examples = {
  biggestAdaptiveGain: example(rows.reduce((a,b) => a.gainOverFixed >= b.gainOverFixed ? a : b)),
  biggestSaving: example(rows.reduce((a,b) => a.savings >= b.savings ? a : b)),
  noGain: example(rows.find(r => !r.savings)),
  failure: example(rows.find(r => r.visits.myopic.witness)),
  morePieces: example(rows.find(r => sum(r.opening) > sum(r.baseline)))
}
console.log(JSON.stringify({
  seed, groups, sizes, warmups: warmups.length,
  design: 'Balanced paired synthetic jobs, 30 per group and size. Six planner orders and both audit orders equally represented. Single thread, no time cutoffs.',
  measures: 'Adaptive vs separate unrestricted minimum-piece reserves and optimal fixed per-type payouts for opening stock. Adaptive and myopic audits both start with the adaptive minimum. Count states once per audit. Failure orders use zero-based type indices.',
  timing: 'Planning includes enumeration. Audits count all reachable nonterminal states until a failed payout ends its branch. Stress times prepare only. Peak RSS includes the whole run.',
  all: summarize(rows), byGroup: Object.fromEntries(groups.map(g => [g, summarize(rows.filter(r => r.group === g))])),
  examples, stress, refused, ms, rssKiB
}, null, 2))
if (ms.stress >= 5000 || rssKiB >= 384 * 1024) process.exitCode = 1
