# FloatFork

[Open FloatFork](https://loaff123.github.io/floatfork/) · [简体中文](#简体中文)

A customer buys a $4 item and hands over $10. Give them $5 and $1 and the next customer could be stuck. In this example three $2 coins keep every order possible.

FloatFork helps a stallholder plan a small cash float and practise a shift. Enter a **fixed batch** of prices, payment pieces and quantities. Only the arrival order is unknown. It finds the cheapest top-up for the cash already on hand, then shows a safe payout as each customer arrives. Keep the incoming payment separate until you give change. It becomes available for the next customer.

## Try it

Run `node cli.mjs demo` with Node 24. No install or network required. To use the bilingual browser app locally, run `python3 -m http.server 3000 --bind 127.0.0.1` in this directory and visit [localhost](http://127.0.0.1:3000/). The app calculates on your device and sends no transaction data.

The [sample](examples/stall.json) starts with $14. Add one $2 coin. The resulting $16 covers all 120 orders, compared with $19 if you set aside change for each sale separately. Choose A, press **Serve A**, then B. Undo and try a different order. The orange note shows one failure sequence for the local fewest-piece rule. If every customer pays with a single piece, there is **no worst-case opening value saving** over separate reserves from empty.

- In **Edit batch**, use one whole unit throughout, e.g. cents. List 2–6 increasing denominations from 1 to 10000, then optional counts from 0 to 10000 in the same order. Extra cash stays in the till.
- Enter one row per distinct price and payment combination. For example, `7, 2+10, 1` means one $7 sale paid with $2 and $10. Up to six types, six pieces per payment and twelve sales in total. Prices must be positive and fully covered.
- **Opening mix** ranks minimal drawers by extra value, then extra piece count. Two requirements can lead to the same opening mix after using existing stock. Changing plans restarts the rehearsal.
- Download **Report JSON** before refreshing. **Restore report** recomputes and checks an unchanged report before replacing the batch and replaying served sales. This checks consistency only. Keep the original input for comparison. **Next sales CSV** lists mutually exclusive choices for the very next sale. Regenerate it after each step.

## Command line

Use UTF-8 JSON files up to 1 MiB, unique keys and plain unsigned decimal integers. Each sales row contains price, payment (one denomination or a sorted list of denomination values) and quantity. Omit stock to start empty.

```json
{"denoms":[1,2,5,10],"stock":[1,4,1,0],"sales":[[4,10,1],[7,[2,10],1],[6,[1,10],1],[3,5,1],[4,5,1]]}
```

```sh
node cli.mjs plan examples/stall.json 1 AC > ../plan.json
node cli.mjs verify examples/stall.json ../plan.json
node cli.mjs csv examples/stall.json 1 AC > ../change.csv
```

The CLI numbers plans from 1. AC means serve the first then third row. Omit both arguments for the first plan at opening. Reports use zero-based plan and sale indices. Keep the compact JSON unchanged. Counts follow denomination order. For the sample, the demo begins with

```text
Minimum 16 Separate 19 Add 2 Opening 1,5,1,0
A 0,3,0,0 risk after myopic B
```

## Checks and limits

```sh
node --test test.mjs
python3 -I -B reference.py
node benchmark.mjs > ../benchmark.json
python3 -I -B release.py ../source.zip
python3 -I -B release.py --site ../site.zip
```

Browser checks use Chromium on PATH and the pinned QA tools. Use fresh output paths.

```sh
python3 -m venv ../env
../env/bin/python -m pip install -r requirements.txt
npm ci --prefix qa --ignore-scripts
../env/bin/python -I -B browser.py ../shots
../env/bin/python -I -B a11y.py
```

All examples and comparisons are synthetic. The guarantee requires the specified payments, counts and procedure, with no rounding, exchanges, credit or restocking. Replan if they change. An impossible change amount and an exhausted search budget produce distinct errors. Some valid batches exceed the limits. See the [technical report](REPORT.md) for the algorithm, comparisons and trade-offs. [MIT licence](LICENSE).

## 简体中文

顾客买 4 元的东西，付 10 元。样例里如果找一张 5 元和一枚 1 元，下一位顾客可能就找不开。改找三枚 2 元，就能应对剩余顾客的任意到达顺序。

FloatFork 适合演练一小批**已知售价、付款面额组合和笔数**的交易，只有到达顺序未知。先从钱箱找零，再把顾客付款入箱供后续交易使用。样例已有 14 元，补一枚 2 元即可覆盖 120 种到达顺序。逐笔单独预留需要 19 元。若每笔只付一件现金，从空箱开始就不能在最坏顺序下节省备款金额。

用 Node 24 运行 `node cli.mjs demo`，无需联网。网页可在项目目录运行 `python3 -m http.server 3000 --bind 127.0.0.1` 后访问 [本机页面](http://127.0.0.1:3000/)，点击“简体中文”。计算在浏览器中完成。选 A、完成交易，再选 B。撤销可以尝试其他顺序。

“编辑交易”中统一用整数单位。按升序输入 2 至 6 个面额，范围 1 至 10000。按相同顺序填写已有件数，每种 0 至 10000，留空表示空箱。每行按售价、实付组合、笔数填写，例如 `7, 2+10, 1`。售价为正且付款须足额。相同行合并。最多 6 种交易、每笔付款最多 6 件、合计最多 12 笔。备款先按补款金额、再按补款件数排序。不同最低需求在同一库存下可能对应相同补款。

刷新前下载报告 JSON。恢复时会复算并核对文件，再替换当前进度。CSV 只列下一笔的不同选择，每次交易后须重新计算。上方命令可导出第 1 种方案完成 A 和 C 后的报告并校验。报告内部序号从 0 开始。使用 `node --test test.mjs`、`python3 -I -B reference.py` 和 `node benchmark.mjs` 复现实验。

交易和对照均为合成案例。实际付款或批次变化须重新规划。模型不含舍入、换钱、赊账和中途补款。合法输入也可能超过搜索预算，超限不代表无解。详见[技术报告](REPORT.md)与 [MIT 许可](LICENSE)。
