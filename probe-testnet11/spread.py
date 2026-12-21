"""Third read-only look (probe branch, never to merge): how long does a waiting
transaction take from one full node to the others? Several nodes at the tip are
asked to tell of the same busy addresses, and the moments they tell of the same
transaction are compared. Nothing is written to any chain. Addresses are cut to
their first two numbers.
"""
import asyncio, collections, os, socket, struct, sys, time

src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "probe.py")).read()
exec(compile(src.split("\nasync def main():")[0], "probe.py", "exec"))   # its helpers alone, not its run

LISTEN = 1200


async def main():
    nodes = set()
    for _ in range(5):
        for r in await asyncio.get_event_loop().getaddrinfo(DNS, PORT, family=socket.AF_INET, type=socket.SOCK_STREAM):
            nodes.add(r[4][0])
        await asyncio.sleep(3)
    got = await asyncio.gather(*[hold((a, PORT), "dns", WITH_FORK, 12, keep=True) for a in sorted(nodes)])
    held = [p for p, _ in got if p and p.peak and p.closed is None]
    best = max(p.peak[0] for p in held)
    tip = [p for p in held if p.peak[0] >= best - 2]
    say(f"{len(nodes)} addresses named, {len(held)} hold us, {len(tip)} stand at the tip {best}")

    p = tip[0]
    moving, farm, blocks, stamps = collections.Counter(), set(), 0, []
    for k in range(10):
        for h in await headers(p, best - k * 32 - 31, best - k * 32) or []:
            farm.add(bytes(h.foliage.foliage_block_data.farmer_reward_puzzle_hash))
            farm.add(bytes(h.foliage.foliage_block_data.pool_target.puzzle_hash))
            if h.foliage_transaction_block:
                stamps.append((h.height, int(h.foliage_transaction_block.timestamp)))
            if h.transactions_info and int(h.transactions_info.cost) > 0:
                blocks += 1
                t, d = await p.ask(57, bytes(RequestAdditions(h.height, h.header_hash, None)), 40)
                if t == 58:
                    for ph in {bytes(x) for x, _ in RespondAdditions.from_bytes(d).coins}:
                        moving[ph] += 1
    stamps.sort()
    if len(stamps) > 2:
        a, b = stamps[0], stamps[-1]
        say(f"blocks {a[0]} to {b[0]}: {(b[1] - a[1]) / max(1, b[0] - a[0]):.0f} s a block; the newest one with a time is {time.time() - b[1]:.0f} s old")
    pick = [ph for ph, _ in moving.most_common(400) if ph not in farm][:60]
    say(f"{blocks} blocks with spends looked at; the {len(pick)} busiest addresses are watched on every node")

    told = collections.defaultdict(dict)   # transaction -> node -> when

    async def one(q):
        name = short(q.addr)
        ok = 0
        for ph in pick:
            try:
                t, d = await q.ask(98, bytes(RequestPuzzleState([ph], q.peak[0], q.peak[1], CoinStateFilters(True, True, True, 0), True)), 12)
                ok += t == 99
            except Exception:
                if q.closed is not None:
                    say(f"  {name}: link closed while subscribing: {q.closed}")
                    return
            await asyncio.sleep(0.1)
        i, start, blocks_told = len(q.pushed), time.time(), 0
        say(f"  {name} v{q.hello['ver']}: watching {ok} addresses")
        while time.time() - start < LISTEN and q.closed is None:
            await asyncio.sleep(0.02)
            while i < len(q.pushed):
                at, ty, val = q.pushed[i]
                i += 1
                blocks_told += ty == 50
                if ty == 104:
                    for tid in MempoolItemsAdded.from_bytes(val).transaction_ids:
                        told[bytes(tid)].setdefault(name, at)
        say(f"  {name}: {blocks_told} new blocks in {time.time() - start:.0f} s, link {'still open' if q.closed is None else 'closed ' + str(q.closed)}")

    await asyncio.gather(*[one(q) for q in tip[:6]])
    say(f"{len(told)} waiting transactions told of")
    for tid, by in sorted(told.items(), key=lambda kv: min(kv[1].values())):
        first = min(by.values())
        say(f"  one, told by {len(by)} nodes, seconds after the first: {sorted(round(v - first, 2) for v in by.values())}")
    for q in held:
        await q.shut()


asyncio.run(asyncio.wait_for(main(), 2100))
