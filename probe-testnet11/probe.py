"""Read-only look at Chia's testnet11 after its 3.0 fork (probe branch, never to merge).

It asks full nodes the questions a light wallet may ask and writes nothing to
any chain. Two ways of saying hello are compared: the one this project's node
ships with (capabilities 1, 2, 3) and one that adds 5 and 6. Addresses are cut
to their first two numbers and hashes to eight digits in everything printed.
"""
import asyncio, collections, datetime, os, random, re, socket, ssl, struct, subprocess, sys, time

import websockets
import chia_rs
from chia_rs import (CoinStateFilters, CoinStateUpdate, HeaderBlock, MempoolItemsAdded, RequestAdditions,
                     RequestBlockHeaders, RequestPuzzleState, RequestTransaction, RespondAdditions,
                     RespondBlockHeaders, RespondPuzzleState)

NET, PORT = "testnet11", 58444
DNS = "dns-introducer-testnet11.chia.net"
GENESIS = bytes.fromhex(os.environ["T11_GENESIS"])
DISH = bytes.fromhex(os.environ["T11_DISH_PH"])
FORK, PHASE_OUT_END = 5_086_000, 5_086_000 + 32 * 768
OLD_PY = os.environ["OLD_PY"]
AS_SHIPPED, WITH_FORK = [1, 2, 3], [1, 2, 3, 5, 6]
T0 = time.time()


def say(*a):
    print(f"[{time.time() - T0:6.1f}s]", *a, flush=True)


def short(addr):
    h = addr[0]
    return "v6" if ":" in h else ".".join(h.split(".")[:2]) + ".*.*"


def when(ts):
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).strftime("%m-%d %H:%M:%SZ")


def s_(x):
    b = x.encode()
    return struct.pack(">I", len(b)) + b


def hello(caps):
    out = s_(NET) + s_("0.0.37") + s_("0.0.0") + struct.pack(">H", 0) + bytes([6]) + struct.pack(">I", len(caps))
    for c in caps:
        out += struct.pack(">H", c) + s_("1")
    return out


def frame(t, data, mid=None):
    return bytes([t]) + (b"\0" if mid is None else b"\1" + struct.pack(">H", mid)) + struct.pack(">I", len(data)) + data


def unframe(raw):
    t, i, mid = raw[0], 2, None
    if raw[1] == 1:
        mid, i = struct.unpack(">H", raw[2:4])[0], 4
    n = struct.unpack(">I", raw[i:i + 4])[0]
    return t, mid, raw[i + 4:i + 4 + n]


def read_hello(d):
    def st(i):
        n = struct.unpack(">I", d[i:i + 4])[0]
        return d[i + 4:i + 4 + n].decode(errors="replace"), i + 4 + n
    net, i = st(0)
    proto, i = st(i)
    ver, i = st(i)
    port, kind = struct.unpack(">HB", d[i:i + 3])
    i += 3
    n = struct.unpack(">I", d[i:i + 4])[0]
    i += 4
    caps = []
    for _ in range(min(n, 64)):
        c = struct.unpack(">H", d[i:i + 2])[0]
        v, i = st(i + 2)
        if v == "1":
            caps.append(c)
    return dict(net=net, proto=proto, ver=ver, kind=kind, caps=caps)


CTX = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE
CTX.load_cert_chain("probe.crt", "probe.key")


class Peer:
    def __init__(self, addr, src):
        self.addr, self.src = addr, src
        self.ws = None
        self.hello = None
        self.peak = None
        self.peak_at = None
        self.waiting = {}
        self.closed = None
        self.opened_at = None
        self.next = 1
        self.pushed = []
        self.hs = asyncio.get_event_loop().create_future()

    async def open(self, caps):
        h = self.addr[0]
        uri = f"wss://[{h}]:{self.addr[1]}/ws" if ":" in h else f"wss://{h}:{self.addr[1]}/ws"
        self.ws = await asyncio.wait_for(websockets.connect(uri, ssl=CTX, max_size=100 * 2**20, open_timeout=12, ping_interval=None, compression=None, user_agent_header=None), 14)
        self.opened_at = time.time()
        await self.ws.send(frame(1, hello(caps)))
        self.task = asyncio.create_task(self.read())
        self.hello = await asyncio.wait_for(asyncio.shield(self.hs), 10)

    async def read(self):
        try:
            async for raw in self.ws:
                t, mid, d = unframe(raw)
                if t == 1 and not self.hs.done():
                    self.hs.set_result(read_hello(d))
                elif t == 50:
                    self.peak = (struct.unpack(">I", d[32:36])[0], bytes(d[:32]))
                    self.peak_at = time.time()
                    self.pushed.append((time.time(), 50, self.peak[0]))
                elif t in (69, 104, 105):
                    self.pushed.append((time.time(), t, bytes(d)))
                elif mid in self.waiting and not self.waiting[mid].done():
                    self.waiting[mid].set_result((t, bytes(d)))
        except Exception:
            pass
        code = getattr(self.ws, "close_code", None)
        self.closed = (time.time() - self.opened_at, code, str(getattr(self.ws, "close_reason", "") or "")[:60])
        if not self.hs.done():
            self.hs.set_exception(ConnectionError(f"closed before its handshake ({code})"))
        for f in self.waiting.values():
            if not f.done():
                f.set_exception(ConnectionError("closed"))

    async def ask(self, t, data, timeout=25):
        mid, self.next = self.next, self.next + 1
        f = asyncio.get_event_loop().create_future()
        self.waiting[mid] = f
        await self.ws.send(frame(t, data, mid))
        try:
            return await asyncio.wait_for(f, timeout)
        finally:
            self.waiting.pop(mid, None)

    async def shut(self):
        try:
            await asyncio.wait_for(self.ws.close(), 3)
        except Exception:
            pass


async def hold(addr, src, caps, secs, keep=False):
    """Say hello, ask for block 0 as the node does, then see whether the link lasts."""
    p, out = Peer(addr, src), {}
    try:
        await p.open(caps)
    except Exception as e:
        p.hs.cancelled() or p.hs.done() or p.hs.cancel()
        out["dial"] = f"{type(e).__name__}: {str(e)[:70]}"
        if p.ws:
            await p.shut()
        return None, out
    out["hello"] = p.hello
    try:
        t, d = await p.ask(51, struct.pack(">I", 0), 20)
        out["block0"] = {52: "served", 53: "refused"}.get(t, f"type {t}")
    except Exception as e:
        out["block0"] = f"{type(e).__name__}"
    end = time.time() + secs
    while time.time() < end and p.closed is None:
        await asyncio.sleep(0.25)
    out["held"] = p.closed is None
    out["closed"] = p.closed
    out["peak"] = p.peak
    if not keep or p.closed is not None:
        await p.shut()
        return None, out
    return p, out


async def gossip(p):
    try:
        t, d = await p.ask(43, b"", 20)
        if t != 44:
            return []
        n, i, res = struct.unpack(">I", d[:4])[0], 4, []
        for _ in range(n):
            ln = struct.unpack(">I", d[i:i + 4])[0]
            host = d[i + 4:i + 4 + ln].decode(errors="replace")
            i += 4 + ln
            port, ts = struct.unpack(">HQ", d[i:i + 10])
            i += 10
            res.append((host, port, ts))
        return res
    except Exception as e:
        say("  asking for addresses:", type(e).__name__)
        return []


def old_reader(blobs):
    """Can the chia-protocol version this project ships (0.36.1) read these headers?"""
    code = ("import sys,chia_rs\n"
            "for l in sys.stdin:\n"
            "    b=bytes.fromhex(l.strip())\n"
            "    try:\n        chia_rs.HeaderBlock.from_bytes(b); print('ok')\n"
            "    except Exception as e: print(type(e).__name__+': '+str(e)[:60])\n")
    r = subprocess.run([OLD_PY, "-c", code], input="\n".join(b.hex() for b in blobs), text=True, capture_output=True, timeout=60)
    return r.stdout.split("\n")[:len(blobs)]


async def headers(p, a, b):
    t, d = await p.ask(86, bytes(RequestBlockHeaders(a, b, False)), 40)
    if t != 88:
        return None
    # RespondBlockHeaders: start, end, list of header blocks. Read each block with its own length by re-serialising.
    r = RespondBlockHeaders.from_bytes(d)
    return list(r.header_blocks)


def row(h):
    ti, ft = h.transactions_info, h.foliage_transaction_block
    return h.height, (ft.timestamp if ft else None), (int(ti.cost) if ti else None), (int(ti.fees) if ti else None), int(h.reward_chain_block.proof_of_space.version)


async def main():
    say("chia_rs", chia_rs.__version__ if hasattr(chia_rs, "__version__") else "?")
    # ---- names
    names = collections.OrderedDict()
    for name in [DNS, "dns-introducer.chia.net", "chia.ctrlaltdel.ch", "seeder.dexie.space", "chia.hoffmang.com", "seeder.xchpool.org", "seeder.xchseeder.com"]:
        v4, v6 = set(), set()
        for _ in range(4 if name == DNS else 1):
            for fam, box in ((socket.AF_INET, v4), (socket.AF_INET6, v6)):
                try:
                    for r in await asyncio.get_event_loop().getaddrinfo(name, PORT, family=fam, type=socket.SOCK_STREAM):
                        box.add(r[4][0])
                except socket.gaierror:
                    pass
            if name == DNS:
                await asyncio.sleep(4)
        names[name] = (v4, v6)
        say(f"DNS {name}: {len(v4)} IPv4, {len(v6)} IPv6")
    dns = [(a, PORT) for a in sorted(names[DNS][0])]

    # ---- the introducer's own nodes, both ways of saying hello
    def line(tag, addr, o):
        if "dial" in o:
            return f"{tag} {short(addr)}: no link ({o['dial']})"
        h = o["hello"]
        end = "held 25 s" if o["held"] else f"closed after {o['closed'][0]:.1f} s (code {o['closed'][1]})"
        pk = o["peak"][0] if o["peak"] else None
        return f"{tag} {short(addr)}: version {h['ver']}, capabilities {h['caps']}, peak {pk}, block 0 {o['block0']}, {end}"

    say("==== nodes the introducer names, hello as this project ships it (1, 2, 3)")
    first = await asyncio.gather(*[hold(a, "dns", AS_SHIPPED, 25) for a in dns])
    for a, (_, o) in zip(dns, first):
        say(line("  as shipped ", a, o))
    await asyncio.sleep(16)
    say("==== the same nodes, hello with 5 and 6 added")
    second = await asyncio.gather(*[hold(a, "dns", WITH_FORK, 25, keep=True) for a in dns])
    held = []
    for a, (p, o) in zip(dns, second):
        say(line("  with 5 and 6", a, o))
        if p:
            held.append(p)

    # ---- a wider look, through the addresses those nodes pass on
    seen, pool = set(a for a, _ in dns), []
    for p in held:
        g = await gossip(p)
        fresh = [(h, prt, ts) for h, prt, ts in g if h not in seen]
        say(f"  {short(p.addr)} passes on {len(g)} addresses ({sum(1 for x in g if ':' in x[0])} IPv6)")
        for h, prt, ts in fresh:
            seen.add(h)
            if ":" not in h and prt == PORT:
                pool.append((ts, (h, prt)))
    pool.sort(reverse=True)
    pick = [a for _, a in pool[:900]]
    random.Random(11).shuffle(pick)
    say(f"==== dialing {len(pick)} passed-on IPv4 addresses (hello with 5 and 6)")
    sem = asyncio.Semaphore(150)

    async def tcp(a):
        async with sem:
            try:
                r, w = await asyncio.wait_for(asyncio.open_connection(*a), 5)
                w.close()
                return a
            except Exception:
                return None
    live = [a for a in await asyncio.gather(*[tcp(a) for a in pick]) if a]
    say(f"  {len(live)} of {len(pick)} take a TCP connection")
    wide = await asyncio.gather(*[hold(a, "gossip", WITH_FORK, 25) for a in live])
    for a, (_, o) in zip(live, wide):
        say(line("  with 5 and 6", a, o))
    await asyncio.sleep(16)
    say("==== the same passed-on nodes, hello as shipped")
    wide1 = await asyncio.gather(*[hold(a, "gossip", AS_SHIPPED, 25) for a in live])
    for a, (_, o) in zip(live, wide1):
        say(line("  as shipped ", a, o))

    # ---- counts
    table = collections.Counter()
    allp = [(a, o1, o2) for a, (_, o1), (_, o2) in zip(dns, first, second)] + [(a, o1, o2) for a, (_, o2), (_, o1) in zip(live, wide, wide1)]
    for a, o1, o2 in allp:
        h = o2.get("hello") or o1.get("hello")
        if not h:
            continue
        table[(h["ver"], 6 in h["caps"], "shipped hello " + ("held" if o1.get("held") else "refused"), "hello with 6 " + ("held" if o2.get("held") else "refused"))] += 1
    say("==== SUMMARY by version (version, node announces 6, our shipped hello, hello with 6): nodes")
    for k, n in sorted(table.items()):
        say("  ", k, n)
    peaks = collections.Counter((o2.get("peak") or o1.get("peak") or (None,))[0] for _, o1, o2 in allp)
    say("  peaks seen:", sorted(((k, v) for k, v in peaks.items() if k), reverse=True)[:25])

    # ---- which chain, how fast, and what farmers take
    held = [p for p in held if p.closed is None and p.peak]
    held.sort(key=lambda p: -p.peak[0])
    if not held:
        say("no node with a peak is held; the chain questions are skipped")
        return
    p = held[0]
    top = p.peak[0]
    say(f"==== the chain as {short(p.addr)} (version {p.hello['ver']}) serves it, peak {top}")
    for q in held:
        marks = []
        for h in (FORK - 1, FORK, FORK + 100, PHASE_OUT_END + 100):
            try:
                t, d = await q.ask(51, struct.pack(">I", h), 20)
                hb = HeaderBlock.from_bytes(d) if t == 52 else None
                marks.append(f"{h}: " + (hb.header_hash.hex()[:8] + f" proof v{int(hb.reward_chain_block.proof_of_space.version)}" if hb else "none"))
            except Exception as e:
                marks.append(f"{h}: {type(e).__name__}")
        say(f"  {short(q.addr)} v{q.hello['ver']} peak {q.peak[0]}: " + "; ".join(marks))
    try:
        t, d = await p.ask(51, struct.pack(">I", top), 20)
        raw = d
        say("  newest header read by the version this project ships (0.36.1):", old_reader([raw])[0], "| by 0.56.1:", "ok" if HeaderBlock.from_bytes(raw) else "?")
    except Exception as e:
        say("  newest header:", type(e).__name__, str(e)[:80])

    async def window(a, b, label):
        try:
            hs = await headers(p, a, b)
        except Exception as e:
            say(f"  {label}: {type(e).__name__} {str(e)[:80]}")
            return []
        if not hs:
            say(f"  {label}: no answer")
            return []
        rows = [row(h) for h in hs]
        tx = [r for r in rows if r[1] is not None]
        used = [r for r in tx if r[2]]
        free = [r for r in used if r[3] == 0]
        low = [r for r in used if 0 < r[3] < 4 * r[2]]
        vers = collections.Counter(r[4] for r in rows)
        say(f"  {label}: blocks {a}-{b}, {when(tx[0][1])} to {when(tx[-1][1])}, {len(tx)} transaction blocks, {len(used)} with spends, {len(free)} of those with no fee at all, {len(low)} paying under 4 per cost; proof versions {dict(vers)}")
        return rows
    await window(FORK - 24, FORK + 7, "at the fork")
    await window(PHASE_OUT_END - 16, PHASE_OUT_END + 15, "end of old plots")
    first_rows, last_rows = None, None
    every = []
    for k in range(12):
        b = top - k * 400
        rows = await window(b - 31, b, f"recent {k + 1:2}")
        every += rows
    used = sorted((r for r in every if r[2]), key=lambda r: r[0])
    for r in used[-14:]:
        say(f"    block {r[0]} {when(r[1])}: cost {r[2]:,}, fees {r[3]:,}, {r[3] / r[2]:.2f} per cost")
    ts = sorted((r[1], r[0]) for r in every if r[1])
    if len(ts) > 1:
        say(f"  speed over the last {ts[-1][1] - ts[0][1]} blocks: {(ts[-1][0] - ts[0][0]) / (ts[-1][1] - ts[0][1]):.2f} s a block; the newest block's clock is {time.time() - ts[-1][0]:.0f} s behind this machine's")

    # ---- the lobby dish: every coin that ever sat at its address
    try:
        prev, hh, coins, pages = None, GENESIS, {}, 0
        while pages < 30:
            t, d = await p.ask(98, bytes(RequestPuzzleState([DISH], prev, hh, CoinStateFilters(True, True, False, 0), False)), 40)
            if t != 99:
                say("  dish: answer type", t)
                break
            r = RespondPuzzleState.from_bytes(d)
            pages += 1
            for c in r.coin_states:
                coins[c.coin.name()] = c
            if r.is_finished:
                break
            prev, hh = r.height, r.header_hash
        cs = sorted(coins.values(), key=lambda c: (c.created_height or 0))
        say(f"==== the lobby dish: {len(cs)} coins ever, {sum(1 for c in cs if c.spent_height is None)} unspent")
        for c in cs[-10:]:
            say(f"    created {c.created_height}, spent {c.spent_height}, {c.coin.amount:,} mojos")
        say(f"    claims before the fork: {sum(1 for c in cs if c.spent_height and c.spent_height < FORK)}, after it: {sum(1 for c in cs if c.spent_height and c.spent_height >= FORK)}")
    except Exception as e:
        say("  dish:", type(e).__name__, str(e)[:100])

    # ---- can a light wallet be told at once? (a subscription, and notices from the mempool)
    try:
        t, d = await p.ask(51, struct.pack(">I", top), 20)
        tip = HeaderBlock.from_bytes(d)
        busy = collections.Counter()
        hs = []
        for k in range(6):
            hs += await headers(p, top - k * 32 - 31, top - k * 32) or []
        for h in hs:
            busy[bytes(h.foliage.foliage_block_data.farmer_reward_puzzle_hash)] += 1
        txs = [h for h in hs if h.transactions_info and int(h.transactions_info.cost) > 0][-12:]
        moving = collections.Counter()
        for h in txs:
            t, d = await p.ask(57, bytes(RequestAdditions(h.height, h.header_hash, None)), 40)
            if t == 58:
                for ph, cl in RespondAdditions.from_bytes(d).coins:
                    moving[bytes(ph)] += len(cl)
        watch = [ph for ph, _ in busy.most_common(20)] + [ph for ph, _ in moving.most_common(150)]
        say(f"==== subscribing to {len(watch)} busy addresses at once ({len(busy)} farmers, {len(moving)} addresses in recent spends)")
        mark = len(p.pushed)
        t, d = await p.ask(98, bytes(RequestPuzzleState(watch, top, tip.header_hash, CoinStateFilters(True, True, True, 0), True)), 60)
        say("  answer:", {99: "accepted", 100: "refused"}.get(t, t))
        start, asked = time.time(), False
        while time.time() - start < 240 and p.closed is None:
            await asyncio.sleep(0.5)
            if not asked:
                for at, ty, val in p.pushed[mark:]:
                    if ty == 104:
                        ids = MempoolItemsAdded.from_bytes(val).transaction_ids
                        if ids:
                            asked = True
                            t1 = time.time()
                            try:
                                tt, dd = await p.ask(22, bytes(RequestTransaction(ids[0])), 15)
                                say(f"  asked for the whole waiting transaction as a wallet: answer type {tt} ({len(dd)} bytes) after {time.time() - t1:.2f} s, {time.time() - at:.1f} s after the notice")
                            except Exception as e:
                                say("  asked for the whole waiting transaction as a wallet:", type(e).__name__)
                            break
        c = collections.Counter(ty for _, ty, _ in p.pushed[mark:])
        say(f"  in {time.time() - start:.0f} s: {c[50]} new-block notices, {c[69]} coin updates, {c[104]} mempool-added notices, {c[105]} mempool-removed notices; link {'still open' if p.closed is None else 'closed ' + str(p.closed)}")
        lag, last = [], None
        for at, ty, val in p.pushed[mark:]:
            if ty == 69:
                last = (at, CoinStateUpdate.from_bytes(val).height)
            elif ty == 50 and last and last[1] == val:
                lag.append(at - last[0])
        if lag:
            say(f"  the new-block notice came {min(lag):.2f} to {max(lag):.2f} s after the coin update of the same block ({len(lag)} blocks)")
        # how long after a block is served does its notice come? (the 1 s grace in our lane)
        late = []
        for _ in range(12):
            if p.closed is not None or not p.peak:
                break
            nxt, at0 = p.peak[0] + 1, time.time()
            while time.time() - at0 < 70 and p.closed is None:
                t, d = await p.ask(51, struct.pack(">I", nxt), 20)
                if t == 52:
                    served = time.time()
                    while p.peak[0] < nxt and time.time() - served < 30:
                        await asyncio.sleep(0.02)
                    late.append(max(0.0, (p.peak_at if p.peak[0] >= nxt else time.time()) - served))
                    break
                await asyncio.sleep(0.15)
        if late:
            say("  seconds from 'block served' to 'block announced':", ", ".join(f"{x:.2f}" for x in late))
    except Exception as e:
        say("  subscription check:", type(e).__name__, str(e)[:120])
    for q in held:
        await q.shut()


def dht_names():
    """One BitTorrent DHT question to each well-known start name (reads only)."""
    say("==== DHT start names: one find_node each, three tries")
    for name, port in [("router.bittorrent.com", 6881), ("dht.transmissionbt.com", 6881), ("dht.libtorrent.org", 25401), ("relay.pkarr.org", 6881), ("router.bt.ouinet.work", 6881), ("router.utorrent.com", 6881), ("dht.aelitis.com", 6881)]:
        try:
            ips = sorted({r[4][0] for r in socket.getaddrinfo(name, port, family=socket.AF_INET, type=socket.SOCK_DGRAM)})
        except socket.gaierror:
            say(f"  {name}: no address")
            continue
        got = None
        for ip in ips[:3]:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.settimeout(3)
            me, target = os.urandom(20), os.urandom(20)
            q = b"d1:ad2:id20:" + me + b"6:target20:" + target + b"e1:q9:find_node1:t2:aa1:y1:qe"
            for n in range(3):
                try:
                    t = time.time()
                    s.sendto(q, (ip, port))
                    d, _ = s.recvfrom(4096)
                    got = (time.time() - t, d.count(b"5:nodes") and len(d))
                    break
                except (socket.timeout, OSError):
                    pass
            s.close()
            if got:
                break
        say(f"  {name}: {len(ips)} IPv4 address(es), " + (f"answers in {got[0]:.2f} s with {got[1]} bytes" if got else "NO ANSWER"))


dht_names()
asyncio.run(asyncio.wait_for(main(), 1500))
