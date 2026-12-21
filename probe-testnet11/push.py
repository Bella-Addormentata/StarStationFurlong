"""Second read-only look (probe branch, never to merge): does a full node tell a
light wallet of new coins and of waiting transactions by itself, and how long
after a block can be fetched is the block announced? Nothing is written to any
chain. Addresses are cut to their first two numbers.
"""
import asyncio, collections, os, socket, struct, sys, time

src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "probe.py")).read()
exec(compile(src.split("\nasync def main():")[0], "probe.py", "exec"))   # its helpers alone, not its run


async def lag_watch(p, secs, out):
    """Ask for the next block four times a second; note how long after it is served its notice comes."""
    end = time.time() + secs
    while time.time() < end and p.closed is None and p.peak:
        nxt = p.peak[0] + 1
        try:
            t, _ = await p.ask(51, struct.pack(">I", nxt), 20)
        except Exception:
            return
        if t == 52:
            served = time.time()
            while p.peak[0] < nxt and time.time() - served < 40 and p.closed is None:
                await asyncio.sleep(0.02)
            out.append((nxt, short(p.addr), round(max(0.0, (p.peak_at if p.peak[0] >= nxt else time.time()) - served), 2)))
        await asyncio.sleep(0.25)


async def main():
    nodes = set()
    for _ in range(4):
        for r in await asyncio.get_event_loop().getaddrinfo(DNS, PORT, family=socket.AF_INET, type=socket.SOCK_STREAM):
            nodes.add(r[4][0])
        await asyncio.sleep(3)
    got = await asyncio.gather(*[hold((a, PORT), "dns", WITH_FORK, 12, keep=True) for a in sorted(nodes)])
    held = [p for p, _ in got if p and p.peak and p.closed is None]
    best = max(p.peak[0] for p in held)
    tip = [p for p in held if p.peak[0] >= best - 2]
    say(f"{len(nodes)} addresses named, {len(held)} hold us, {len(tip)} stand at the tip {best}: versions {[p.hello['ver'] for p in tip]}")

    # addresses that moved in recent blocks, the ones that moved in several blocks first
    p = tip[0]
    moving, blocks = collections.Counter(), 0
    farm = set()
    for k in range(8):
        hs = await headers(p, best - k * 32 - 31, best - k * 32) or []
        for h in hs:
            farm.add(bytes(h.foliage.foliage_block_data.farmer_reward_puzzle_hash))
            farm.add(bytes(h.foliage.foliage_block_data.pool_target.puzzle_hash))
        for h in hs:
            if h.transactions_info and int(h.transactions_info.cost) > 0:
                blocks += 1
                t, d = await p.ask(57, bytes(RequestAdditions(h.height, h.header_hash, None)), 40)
                if t == 58:
                    for ph in {bytes(x) for x, _ in RespondAdditions.from_bytes(d).coins}:
                        moving[ph] += 1
    pick = [(ph, n) for ph, n in moving.most_common(400) if ph not in farm]
    say(f"{blocks} blocks with spends looked at, {len(moving)} addresses, seen in most blocks: {[n for _, n in pick[:12]]}")

    lags = []
    async def one(q, share):
        name = f"{short(q.addr)} v{q.hello['ver']}"
        ok = no = 0
        cost = []
        for ph, _ in share:
            top = q.peak
            t0 = time.time()
            try:
                t, d = await q.ask(98, bytes(RequestPuzzleState([ph], top[0], top[1], CoinStateFilters(True, True, True, 0), True)), 12)
            except Exception as e:
                no += 1
                if q.closed is not None:
                    say(f"  {name}: link closed while subscribing: {q.closed}")
                    return
                continue
            cost.append(time.time() - t0)
            if t == 99 and RespondPuzzleState.from_bytes(d).is_finished:
                ok += 1
            else:
                no += 1
            await asyncio.sleep(0.12)
        say(f"  {name}: subscribed to {ok} addresses ({no} not answered in time), an answer takes {sorted(cost)[len(cost) // 2]:.2f} s in the middle")
        mark, start, asked = len(q.pushed), time.time(), 0
        lagger = asyncio.create_task(lag_watch(q, 780, lags))
        seen_tx, tx_at = set(), {}
        upd = []
        i = mark
        while time.time() - start < 780 and q.closed is None:
            await asyncio.sleep(0.2)
            while i < len(q.pushed):
                at, ty, val = q.pushed[i]
                i += 1
                if ty == 69:
                    u = CoinStateUpdate.from_bytes(val)
                    upd.append((at, u.height, len(u.items)))
                elif ty == 104:
                    for tid in MempoolItemsAdded.from_bytes(val).transaction_ids:
                        if tid in seen_tx:
                            continue
                        seen_tx.add(tid)
                        tx_at[bytes(tid)] = at
                        if asked < 5:
                            asked += 1
                            t1 = time.time()
                            try:
                                tt, dd = await q.ask(22, bytes(RequestTransaction(tid)), 15)
                                say(f"  {name}: a waiting transaction told at {at - start:.0f} s; asked for it as a wallet: answer type {tt}, {len(dd)} bytes, after {time.time() - t1:.2f} s")
                            except Exception as e:
                                say(f"  {name}: asked for a waiting transaction as a wallet: {type(e).__name__}, link {'open' if q.closed is None else 'closed ' + str(q.closed)}")
        c = collections.Counter(ty for _, ty, _ in q.pushed[mark:])
        say(f"  {name}: in {time.time() - start:.0f} s: {c[50]} new-block notices, {c[69]} coin updates {[(h, n) for _, h, n in upd][:8]}, {c[104]} notices of waiting transactions ({len(seen_tx)} different), {c[105]} of ones gone; link {'still open' if q.closed is None else 'closed ' + str(q.closed)}")
        gap = []
        for at, h, _ in upd:
            nb = [x for x, ty, val in q.pushed[mark:] if ty == 50 and val == h]
            if nb:
                gap.append(round(nb[0] - at, 2))
        if gap:
            say(f"  {name}: the new-block notice came this many seconds after the coin update of the same block: {gap[:12]}")
        lagger.cancel()

    n = min(len(tip), 4)
    await asyncio.gather(*[one(q, pick[i::n][:45]) for i, q in enumerate(tip[:n])])
    say("seconds from 'block can be fetched' to 'block announced', per block and node:", lags[:60])
    for q in held:
        await q.shut()


asyncio.run(asyncio.wait_for(main(), 1500))
