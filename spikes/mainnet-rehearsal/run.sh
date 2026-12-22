#!/usr/bin/env bash
# 🎭 The mainnet rehearsal (probe branch, never to merge).
#
# Two throwaway players on one of GitHub's machines, each a node built as a
# release build is built and started as the desktop app starts it, each with a
# page of its own in a browser:
#
#   A, the host:  holds a private room and writes an invite that carries its
#                 node's contact card.
#   B, the guest: opens the invite. The direct path between the two nodes is
#                 closed (iptables), so its dial fails as it does between two
#                 homes that cannot reach each other, and the Phone Book's part
#                 begins.
#
# REH_WRITES=no (every push): nothing is written to the chain. Each node gets a
#   wallet (made on this machine, no coin moves) and LIST ME stays off, as a
#   player's does on mainnet until they turn it on. The run passes when the
#   guest's node says it would knock but may not, and the lobby dish holds the
#   same coins before and after.
# REH_WRITES=yes (only "Re-run all jobs" by the owner of the coins): LIST ME is
#   turned on for A, then for B. A writes its listing; B writes its listing and
#   then its knock on A; A reads the knock. Each write takes 1 mojo and the
#   farmers' fee (0.0002 XCH) out of the mainnet lobby dish: three writes are
#   expected. LIST ME is turned off again for both at six writes (0.0012 XCH),
#   and 90 minutes after the first switch at the latest; the dish pays one
#   write every 32 blocks at most, so a seventh cannot slip in meanwhile.
#
# The log of a run is public. Every line of a node, a page or the dev server
# passes `mask` before it is printed: addresses of computers are blanked, long
# hex is cut to 8 digits, Chia addresses and long tokens are cut. The invite
# and the wallets' files stay in $RUNNER_TEMP and are never printed or uploaded.
set -uo pipefail

APP="$GITHUB_WORKSPACE/prototypes/0.29.0-core-loop-demo"
HERE="$GITHUB_WORKSPACE/spikes/mainnet-rehearsal"
BIN="$GITHUB_WORKSPACE/bins/ssf-p2p-node"
LOOK="$GITHUB_WORKSPACE/bins/look"
OUT="$RUNNER_TEMP/reh"
WRITES="${REH_WRITES:-no}"
ORIGIN="http://localhost:5173"
A_PORT=8080
B_PORT=8081
A_UDP=44451
B_UDP=44452
RUN_MINUTES=90
# Twice the three writes expected: at this many, LIST ME is turned off for both.
MAX_WRITES=6
# For a try away from GitHub's machines: a shorter look, another browser.
LOOK_MINUTES="${REH_LOOK_MINUTES:-12}"
BROWSER="${REH_BROWSER:---channel chrome}"
mkdir -p "$OUT/a" "$OUT/b"
FAILS=0
DEADLINE=0
CLOSED=no
# Set when the writing part cannot go on: no later step of it is waited for.
GAVE_UP=

say() { echo "[$(date -u +%H:%M:%S)Z] $*"; }
ok() { say "PASS  $*"; }
bad() { say "FAIL  $*"; FAILS=$((FAILS + 1)); }

mask() {
  sed -u -E \
    -e 's/([0-9]{1,3}\.){3}[0-9]{1,3}/<v4>/g' \
    -e 's/([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}/<v6>/g' \
    -e 's/(^|[^0-9A-Za-z_:])([0-9a-fA-F]{1,4}:){1,6}:([0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4}){0,5})?/\1<v6>/g' \
    -e 's/(^|[^0-9A-Za-z_:])::[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4}){0,6}/\1<v6>/g' \
    -e 's/([0-9a-fA-F]{8})[0-9a-fA-F]{8,}/\1…/g' \
    -e 's/(t?xch1[a-z0-9]{6})[a-z0-9]{20,}/\1…/g' \
    -e 's/[A-Za-z0-9+\/_=-]{40,}/<long>/g'
}

fp() { curl -s -m 10 "http://127.0.0.1:$1/api/fingerprint"; }
post() { curl -s -m 90 -X POST -H "Origin: $ORIGIN" "http://127.0.0.1:$1$2"; }
has() { grep -qE -- "$2" "$1" 2>/dev/null; }
count() { grep -cE -- "$2" "$1" 2>/dev/null || true; }
alive() { kill -0 "$A_DRIVER" 2>/dev/null && kill -0 "$B_DRIVER" 2>/dev/null; }
any_alive() { kill -0 "$A_DRIVER" 2>/dev/null || kill -0 "$B_DRIVER" 2>/dev/null; }

# wait_until <seconds> <what> <command...>
wait_until() {
  local limit=$1 what=$2 began=$SECONDS
  shift 2
  if [ -n "$GAVE_UP" ]; then say "not waited for ($GAVE_UP): $what"; return 1; fi
  while ! "$@"; do
    if [ "$DEADLINE" -gt 0 ] && [ "$(writes_made)" -ge "$MAX_WRITES" ]; then
      GAVE_UP="$MAX_WRITES writes were made"
      post $A_PORT '/api/chia/listing?on=0' > /dev/null
      post $B_PORT '/api/chia/listing?on=0' > /dev/null
      bad "the nodes made $MAX_WRITES writes, twice what is expected, so LIST ME was turned off for both"
      say "not waited for ($GAVE_UP): $what"
      return 1
    fi
    if [ $((SECONDS - began)) -ge "$limit" ]; then say "not within $limit s: $what"; return 1; fi
    if [ "$DEADLINE" -gt 0 ] && [ "$SECONDS" -ge "$DEADLINE" ]; then say "the run's $RUN_MINUTES minutes are over before: $what"; return 1; fi
    alive || { say "a node stopped before: $what"; return 1; }
    sleep 5
  done
  say "after $((SECONDS - began)) s: $what"
}

close_path() {
  for t in iptables ip6tables; do
    for p in $A_UDP $B_UDP; do sudo "$t" -I OUTPUT -p udp --dport "$p" -j DROP || return 1; done
  done
  CLOSED=yes
}
open_path() {
  [ "$CLOSED" = yes ] || return 0
  for t in iptables ip6tables; do
    for p in $A_UDP $B_UDP; do sudo "$t" -D OUTPUT -p udp --dport "$p" -j DROP 2>/dev/null || true; done
  done
  CLOSED=no
}

story() { # name log
  say "--- $1: its node on Chia, the Phone Book and the wallet (every line cut short) ---"
  grep -E '⛓️|📖|🏦|🖥️|🔎|\[driver\]' "$2" | mask | cut -c1-420 | tail -n 220
  say "--- $1: its dials and its knocks through the DHT (the last 25 of $(count "$2" '🚪|[Dd]ial') lines) ---"
  grep -E '🚪|[Dd]ial' "$2" | grep -vE '⛓️' | mask | cut -c1-300 | tail -n 25
  say "--- end of $1 ---"
}

cleanup() {
  open_path
  for pid in "${GUEST_PID:-}" "${HOST_PID:-}" "${VITE_PID:-}"; do [ -n "$pid" ] && kill "$pid" 2>/dev/null; done
  for pid in "${A_DRIVER:-}" "${B_DRIVER:-}"; do [ -n "$pid" ] && kill -TERM "$pid" 2>/dev/null; done
  sleep 3
  rm -f "$OUT/invite.txt"
}
trap cleanup EXIT

# probe <test> <PREFIX> <label> [minutes]: one of the node's own live tests
# (they only read). Prints its lines that begin with PREFIX, with the full
# nodes' addresses cut to two numbers and long hex cut to 8 digits, and keeps
# them in $OUT/<label>.log.
probe() {
  local test=$1 prefix=$2 label=$3 minutes=${4:-10}
  SSF_LIVE_MINUTES="$minutes" "$LOOK" "$test" --nocapture > "$OUT/$label.raw" 2>&1
  local code=$?
  grep -E "^$prefix " "$OUT/$label.raw" | sed -u -E \
    -e 's/\b([0-9]{1,3}\.[0-9]{1,3})\.[0-9]{1,3}\.[0-9]{1,3}\b/\1.x.x/g' \
    -e 's/([0-9a-fA-F]{1,4}:){7}[0-9a-fA-F]{1,4}/v6/g' \
    -e 's/(^|[^0-9A-Za-z_:])([0-9a-fA-F]{1,4}:){1,6}:([0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4}){0,5})?/\1v6/g' \
    -e 's/(^|[^0-9A-Za-z_:])::[0-9a-fA-F]{1,4}(:[0-9a-fA-F]{1,4}){0,6}/\1v6/g' \
    -e 's/([0-9a-fA-F]{8})[0-9a-fA-F]{8,}/\1…/g' | cut -c1-900 | tee "$OUT/$label.log"
  [ "$code" -eq 0 ] || { grep -vE "^$prefix " "$OUT/$label.raw" | mask | tail -n 25; }
  return "$code"
}
look() { SSF_REH_LOOK=1 probe live_rehearsal_look LOOK "look-$1" "${2:-10}"; }
dish_coins() { grep -E '^LOOK the dish, every coin' "$OUT/look-$1.log" | head -n 1; }

if [ "$WRITES" = yes ]; then
  say "THIS ATTEMPT WRITES on Chia mainnet: three writes expected (0.0006 XCH and 3 mojos out of the lobby dish). At $MAX_WRITES writes LIST ME is turned off for both, so 0.0012 XCH is the most it can spend."
else
  say "This attempt only reads. Nothing is written to the chain, and no coin moves."
fi

# --- 1. mainnet, the dish, and whether full nodes leave small coins out ------
say "=== 1. A look at mainnet and the lobby dish (reads only) ==="
if look before "$LOOK_MINUTES"; then ok "the lane reads mainnet, and full nodes leave out the coins below the number asked"; else bad "the look at mainnet"; fi
if [ "$WRITES" = yes ] && ! grep -qE 'dish_unspent: [1-9][0-9]* coin\(s\) that can pay.* [1-9][0-9]* ready now' "$OUT/look-before.log"; then
  bad "the dish has no coin ready to pay, so nothing can be written now"
  exit 1
fi

# --- 2. two nodes, started as the app starts them ----------------------------
say "=== 2. Two nodes, each started as the desktop app starts its node ==="
close_path || { bad "the direct path between the nodes could not be closed"; exit 1; }
export SSF_CHIA_AUDIT=1 SSF_NO_PORTMAP=1
unset SSF_CHIA_NETWORK SSF_CHIA_LANE SSF_CHIA_FINDABLE SSF_CHIA_BEACON SSF_EXTERNAL_ADDRS SSF_NO_CHIA_LANE
SSF_IROH_PORT=$A_UDP python3 "$HERE/node_driver.py" "$BIN" "$OUT/a" "$OUT/a.log" "$OUT/a.hello" &
A_DRIVER=$!
B_DRIVER=$A_DRIVER
wait_until 120 "A's node answers its page's port" curl -sf -o /dev/null -m 5 "http://127.0.0.1:$A_PORT/api/fingerprint" || { bad "A's node did not start"; story A "$OUT/a.log"; exit 1; }
SSF_IROH_PORT=$B_UDP SSF_WT_PORT=4444 python3 "$HERE/node_driver.py" "$BIN" "$OUT/b" "$OUT/b.log" "$OUT/b.hello" &
B_DRIVER=$!
wait_until 120 "B's node answers its page's port" curl -sf -o /dev/null -m 5 "http://127.0.0.1:$B_PORT/api/fingerprint" || { bad "B's node did not start"; story B "$OUT/b.log"; exit 1; }
wait_until 60 "both nodes answered the app channel's hello" test -s "$OUT/a.hello" -a -s "$OUT/b.hello" || bad "the app channel"
A_ID=$(fp $A_PORT | jq -r '.iroh_node_id // empty')
B_ID=$(fp $B_PORT | jq -r '.iroh_node_id // empty')
[ -n "$A_ID" ] && [ -n "$B_ID" ] && [ "$A_ID" != "$B_ID" ] || { bad "the nodes' ids could not be read"; exit 1; }
for side in "A $A_PORT" "B $B_PORT"; do
  set -- $side
  view=$(fp "$2" | jq -c '{network: .chia_network.id, source: .chia_network.source, chia_off: .chia_lane.off, wallet: .chia_wallet.state, list_me: .chia_listing.on, list_me_chosen: .chia_listing.chosen, beacon: .chia_beacon.on}')
  say "$1 at start: $view"
  if echo "$view" | jq -e '(.network|tostring|ascii_downcase) == "mainnet" and .list_me == false and (.wallet|tostring|ascii_downcase) != "on"' > /dev/null; then
    ok "$1 runs on mainnet with no network named, with no wallet and LIST ME off"
  else
    bad "$1 did not start as a release build should on mainnet"
  fi
done

say "=== 3. A wallet for each, made through the app's channel (no coin moves) ==="
for side in "A $A_PORT a" "B $B_PORT b"; do
  set -- $side
  answer=$(post "$2" '/api/chia/wallet?on=1')
  echo "$answer" | jq -c '{ok, error, state: .wallet.state}' 2>/dev/null | mask | sed "s/^/[$1 wallet] /"
  : > "$OUT/$3.hello.ask"
  sleep 3
  state=$(fp "$2" | jq -r '(.chia_wallet.state|tostring|ascii_downcase) + " " + (if .chia_address then "address" else "no-address" end) + " list_me=" + (.chia_listing.on|tostring)')
  if [ "$state" = "on address list_me=false" ]; then ok "$1 has a wallet, and LIST ME is still off"; else bad "$1's wallet: $state"; fi
done
# For the review, and never printed: each wallet's address.
A_ADDR=$(fp $A_PORT | jq -r '.chia_address // empty')
B_ADDR=$(fp $B_PORT | jq -r '.chia_address // empty')

# --- 4. the pages -------------------------------------------------------------
say "=== 4. The pages: A makes its room private and writes an invite ==="
( cd "$APP" && exec node node_modules/vite/bin/vite.js --port 5173 --strictPort ) > "$OUT/vite.log" 2>&1 &
VITE_PID=$!
wait_until 180 "the dev server answers" curl -sf -o /dev/null -m 5 http://localhost:5173/ || { bad "the dev server"; mask < "$OUT/vite.log" | tail -n 20; exit 1; }
# start_drill <log> <the page script's arguments>: DRILL_PID is the page script itself.
start_drill() {
  local log=$1
  shift
  ( cd "$APP" && exec node scripts/drill-link.mjs $BROWSER --status-every 20 --minutes 150 "$@" ) > >(mask > "$log") 2>&1 &
  DRILL_PID=$!
}
start_drill "$OUT/host.log" --role host --node-port $A_PORT --profile "$OUT/profile-a" --invite-out "$OUT/invite.txt"
HOST_PID=$DRILL_PID
# The wait ends early when the page script has ended without an invite.
invite_or_over() { test -s "$OUT/invite.txt" || ! kill -0 "$HOST_PID" 2>/dev/null; }
wait_until 420 "A's page wrote an invite, or its script ended" invite_or_over
test -s "$OUT/invite.txt" || { bad "no invite"; tail -n 30 "$OUT/host.log"; story A "$OUT/a.log"; exit 1; }
grep -E 'INVITE WRITTEN|doors set|contact card' "$OUT/host.log" | cut -c1-300
ok "A holds a private room, and its invite carries a contact card"

WROTE='ChiaHub presence: .* for era [0-9]+ \(write [0-9]+\)'
# The node's own lookup found its listing's coin on the chain.
READ_BACK='ChiaHub presence: the era [0-9]+ listing is confirmed on chain at height [0-9]+'
# The Phone Book's readout for the page's icon (numbers and words only).
readout() { fp "$1" | jq -c '.chia_presence | {state, era, listed_era, confirmed, current, public_addrs}' 2>/dev/null; }
list_me() { fp "$1" | jq -r '.chia_listing.on | tostring' 2>/dev/null; }
# turn_on <name> <port> <node id>: LIST ME on, as the page asks after CONFIRM.
turn_on() {
  if [ -n "$GAVE_UP" ]; then say "LIST ME is not asked for $1 ($GAVE_UP)"; return 1; fi
  post "$2" "/api/chia/listing?on=1&net=mainnet&node=$3" | jq -c '{ok, error, on: .listing.on}' 2>/dev/null | mask | sed "s/^/[$1 LIST ME] /"
  if [ "$(list_me "$2")" = true ]; then ok "LIST ME is on for $1"; else bad "LIST ME did not turn on for $1"; GAVE_UP="LIST ME is not on for $1"; fi
}
KNOCKED='ChiaHub knock: (knocked|knock pushed, unanswered[^)]*\)) on '
# Every listing and knock the two nodes have pushed so far, by their logs.
writes_made() { echo $(( $(count "$OUT/a.log" "$WROTE") + $(count "$OUT/a.log" "$KNOCKED") + $(count "$OUT/b.log" "$WROTE") + $(count "$OUT/b.log" "$KNOCKED") )); }
FOUND='rung-6: .* found by contact key|ChiaHub watcher: presence of [0-9a-f]+ read .* era record at height [0-9]+'

if [ "$WRITES" = yes ]; then
  # --- 5w. A lists -------------------------------------------------------------
  say "=== 5. LIST ME on for A: its listing is written and read back ==="
  DEADLINE=$((SECONDS + RUN_MINUTES * 60))
  turn_on A $A_PORT "$A_ID"
  if wait_until 900 "A's node wrote its listing" has "$OUT/a.log" "$WROTE"; then ok "A's listing went out"; else bad "A's listing was not written"; fi
  if wait_until 1200 "A's node read its listing back from the chain" has "$OUT/a.log" "$READ_BACK"; then ok "A's listing is on the chain"; else bad "A's listing was not read back"; fi
  sleep 5; say "A's Phone Book readout: $(readout $A_PORT)"

  # --- 6w. B lists, opens the invite, knocks -----------------------------------
  say "=== 6. LIST ME on for B, and B opens the invite ==="
  turn_on B $B_PORT "$B_ID"
  start_drill "$OUT/guest.log" --role guest --node-port $B_PORT --profile "$OUT/profile-b" --invite "@$OUT/invite.txt"
  GUEST_PID=$DRILL_PID
  # By its dial's last rung, or by its watcher, which reads the cards it holds.
  if wait_until 1500 "B's node read A's listing from the chain by its contact card" has "$OUT/b.log" "$FOUND"; then ok "B found A in the Phone Book"; else bad "B did not find A's listing"; fi
  grep -E "$FOUND" "$OUT/b.log" | mask | cut -c1-200 | head -n 3
  if wait_until 900 "B's node queued a knock on A" has "$OUT/b.log" 'a knock is queued'; then ok "B's dial failed and a knock was queued"; else bad "no knock was queued"; fi
  if wait_until 2400 "B's node wrote its own listing" has "$OUT/b.log" "$WROTE"; then ok "B's listing went out"; else bad "B's listing was not written"; fi
  if wait_until 1200 "B's node read its listing back from the chain" has "$OUT/b.log" "$READ_BACK"; then ok "B's listing is on the chain"; else bad "B's listing was not read back"; fi
  say "B's Phone Book readout: $(readout $B_PORT)"
  if wait_until 3000 "B's node wrote its knock" has "$OUT/b.log" "$KNOCKED"; then ok "B's knock went out"; else bad "B's knock was not written"; fi
  if wait_until 1200 "B's node read its knock back from the chain" has "$OUT/b.log" 'our knock confirmed at height'; then ok "B's knock is on the chain"; else bad "B's knock was not read back"; fi
  if wait_until 1200 "A's node read the knock" has "$OUT/a.log" 'ChiaHub inbox: .* knocked for room'; then ok "A heard B's knock and dials it back"; else bad "A did not read the knock"; fi

  # --- 7w. no more writes; then let the two reach each other --------------------
  say "=== 7. LIST ME off for both (nothing more is written), then the direct path is opened ==="
  post $A_PORT '/api/chia/listing?on=0' | jq -c '{ok, on: .listing.on}' 2>/dev/null | sed 's/^/[A LIST ME] /'
  post $B_PORT '/api/chia/listing?on=0' | jq -c '{ok, on: .listing.on}' 2>/dev/null | sed 's/^/[B LIST ME] /'
  if [ "$(list_me $A_PORT)" = false ] && [ "$(list_me $B_PORT)" = false ]; then ok "LIST ME is off for both again"; else bad "LIST ME did not turn off for both"; fi
  say "the two nodes pushed $(writes_made) write(s) while LIST ME was on"
  GAVE_UP=
  DEADLINE=0
  open_path
  if wait_until 600 "B's page is in A's room (told apart from the knock: the path was opened by hand)" has "$OUT/guest.log" 'LINKED to the host|"linked":true'; then
    say "NOTE  with the path open, B's page joined A's room"
  else
    say "NOTE  B's page did not join A's room in ten minutes with the path open (not counted: the rehearsal is about the chain)"
  fi
else
  # --- 5r. B opens the invite; its node may not knock ---------------------------
  say "=== 5. B opens the invite; with LIST ME off its node may not knock ==="
  start_drill "$OUT/guest.log" --role guest --node-port $B_PORT --profile "$OUT/profile-b" --invite "@$OUT/invite.txt"
  GUEST_PID=$DRILL_PID
  if wait_until 1200 "B's node gave up dialing A and said why it writes no knock" has "$OUT/b.log" 'a knock through the chain would reach it, but this node cannot write one'; then
    grep -E 'rung-6' "$OUT/b.log" | mask | cut -c1-420 | tail -n 6
    if has "$OUT/b.log" 'cannot write one: LIST ME is off for Chia mainnet'; then ok "B's dial failed, and no knock was queued because LIST ME is off"; else bad "B gave another reason than LIST ME for writing no knock"; fi
  else
    bad "B's node never reached the Phone Book's part of its dial"
  fi
fi

# --- 8. stop everything, then what was written --------------------------------
say "=== 8. Both nodes stop ==="
# For the review, and never printed: every address each node knows of itself.
A_ADDRS=$(fp $A_PORT | jq -c '.iroh_direct_addrs // []' 2>/dev/null); A_ADDRS=${A_ADDRS:-[]}
B_ADDRS=$(fp $B_PORT | jq -c '.iroh_direct_addrs // []' 2>/dev/null); B_ADDRS=${B_ADDRS:-[]}
say "the nodes know $(echo "$A_ADDRS" | jq length) and $(echo "$B_ADDRS" | jq length) address(es) of their own, which no body on the chain may hold"
kill "${GUEST_PID:-}" "${HOST_PID:-}" 2>/dev/null
kill -TERM "$A_DRIVER" "$B_DRIVER" 2>/dev/null
for _ in $(seq 1 25); do any_alive || break; sleep 1; done
sleep 2
for side in "A $OUT/a.log $OUT/a" "B $OUT/b.log $OUT/b"; do
  set -- $side
  wrote=$(count "$2" "$WROTE"); knocked=$(count "$2" "$KNOCKED")
  files=$(cd "$3" && find . -maxdepth 2 -type f -not -path './rooms/*' -not -path './blob-cache/*' | sort | tr '\n' ' ')
  say "$1 wrote $wrote listing(s) and $knocked knock(s). Its files: $files"
  sent=$(jq '.sent | length' "$3/chia-mainnet/knocks.json" 2>/dev/null || echo 0)
  if [ "$WRITES" != yes ] && { [ "$wrote" != 0 ] || [ "$knocked" != 0 ] || [ "${sent:-0}" != 0 ] || [ -e "$3/chia-mainnet/publish_marks.json" ]; }; then
    bad "$1 wrote, or kept a record of a write, in an attempt that only reads"
  fi
done

say "=== 9. What the chain shows, read back through full nodes (reads only) ==="
SINCE=$(grep -oE '^LOOK peak [0-9]+' "$OUT/look-before.log" 2>/dev/null | grep -oE '[0-9]+$' | head -n 1)
jq -n --argjson since "${SINCE:-0}" --argjson writes "$([ "$WRITES" = yes ] && echo true || echo false)" \
  --arg a_dir "$OUT/a" --arg b_dir "$OUT/b" --arg a_id "$A_ID" --arg b_id "$B_ID" \
  --arg a_addr "${A_ADDR:-}" --arg b_addr "${B_ADDR:-}" --argjson a_addrs "$A_ADDRS" --argjson b_addrs "$B_ADDRS" \
  '{since: $since, writes: $writes, nodes: [
     {name: "A", dir: $a_dir, node_id: $a_id, address: $a_addr, addrs: $a_addrs},
     {name: "B", dir: $b_dir, node_id: $b_id, address: $b_addr, addrs: $b_addrs}]}' > "$OUT/facts.json"
if SSF_REH_REVIEW=1 SSF_REH_FACTS="$OUT/facts.json" probe live_rehearsal_review REVIEW review "$LOOK_MINUTES"; then
  ok "the review of what the chain shows"
else
  bad "the review of what the chain shows"
fi

say "=== 10. The lobby dish afterwards (reads only) ==="
if look after "$LOOK_MINUTES"; then :; else bad "the second look at mainnet"; fi
if [ "$WRITES" = yes ]; then
  say "before: $(dish_coins before)"
  say "after:  $(dish_coins after)"
else
  if [ -n "$(dish_coins before)" ] && [ "$(dish_coins before)" = "$(dish_coins after)" ]; then ok "the dish holds the same coins as before: nothing was taken from it"; else bad "the dish's coins changed during an attempt that only reads"; fi
fi

story A "$OUT/a.log"
story B "$OUT/b.log"
say "--- A's page ---"; tail -n 25 "$OUT/host.log" | cut -c1-300
say "--- B's page ---"; tail -n 25 "$OUT/guest.log" | cut -c1-300

if [ "$FAILS" -eq 0 ]; then
  say "REHEARSAL $([ "$WRITES" = yes ] && echo 'WITH WRITES' || echo 'READ-ONLY PASS'): every check passed"
else
  say "REHEARSAL: $FAILS check(s) FAILED"
  exit 1
fi
