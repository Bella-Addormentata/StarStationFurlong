/**
 * 🏦 The SSF wallet switch in the Bank: what RECEIVE says and offers from the
 * node's fingerprint, and how the page asks the node to turn the wallet.
 */
import { describe, expect, it, vi } from 'vitest';
import { BANK_LISTING_LINE, BANK_LISTING_LINE_TEST, ON_BY_ITSELF, UNKNOWN_NETWORK_TEXT, bankWalletView, chiaOffBankText, createInAppText, listsWhen, mintsOnlyInApp, olderNodeText, olderThanFees, receiveNote, registryChiaLine, turnSsfWallet, type BankWalletUi } from './bankWallet';
import { chiaOffWhy } from './chiaLane';
import { MAINNET, TESTNET11, addressOn, type ChiaNetwork } from './chiaNetwork';
import { listMeOlderNote, listMeRow } from './listMe';
import { parseNodeFingerprint, type ChiaLane, type ChiaListing, type ChiaWalletSwitch, type LocalFingerprint } from './nodeFingerprint';

const BASE: LocalFingerprint = { hex: '00'.repeat(32), base64: 'A'.repeat(43) + '=', port: 4443, chia_net: TESTNET11 };
const ADDR = 'txch1' + 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.repeat(2).slice(0, 58);
const IDLE: BankWalletUi = { armed: false, turning: false, error: null };
const node = (chia_wallet?: ChiaWalletSwitch, chia_address?: string): LocalFingerprint => ({
  ...BASE,
  ...(chia_wallet ? { chia_wallet } : {}),
  ...(chia_address ? { chia_address } : {}),
});

describe('bankWalletView', () => {
  it('offers CREATE, then CONFIRM with what turning on means, then shows it turning', () => {
    const ready = node({ state: 'ready', mnemonic: true });
    const fresh = bankWalletView(ready, IDLE);
    expect(fresh).toMatchObject({ showsAddress: false, warning: null, button: { act: 'arm', label: 'CREATE SSF WALLET', danger: false, busy: false } });
    expect(fresh.text).toContain('no SSF wallet yet');
    const armed = bankWalletView(ready, { ...IDLE, armed: true });
    expect(armed.button).toEqual({ act: 'confirm', label: '⚠ CONFIRM', danger: true, busy: false });
    expect(armed.warning).toContain('new testnet11 key');
    expect(armed.warning).toContain('Phone Book');
    // The key is made from 24 words, and the Bank shows them to write down.
    expect(armed.warning).toContain('24 words');
    expect(armed.warning).toContain('write down');
    expect(armed.warning).not.toContain('retires');
    const turning = bankWalletView(ready, { ...IDLE, armed: true, turning: true });
    expect(turning.button).toMatchObject({ label: 'TURNING ON…', busy: true });
    expect(turning.warning).toBeNull();
  });

  it('promises no 24 words on CREATE for a node older than them, and says to update first', () => {
    const older = node({ state: 'ready' });
    expect(bankWalletView(older, IDLE).button).toMatchObject({ act: 'arm', label: 'CREATE SSF WALLET' });
    const armed = bankWalletView(older, { ...IDLE, armed: true });
    expect(armed.button).toEqual({ act: 'confirm', label: '⚠ CONFIRM', danger: true, busy: false });
    for (const said of ['older than', 'cannot write down', 'new address', 'Update Star Station first']) {
      expect(armed.warning).toContain(said);
    }
    expect(armed.warning).not.toContain('shows you the words');
    // TURN ON of the wallet an older node kept loads that wallet, as before.
    expect(bankWalletView(node({ state: 'ready', seed: true }), { ...IDLE, armed: true }).warning).toContain('same address');
  });

  it('says TURN ON, not CREATE, when the node kept a wallet from before', () => {
    const v = bankWalletView(node({ state: 'ready', seed: true }), IDLE);
    expect(v.button?.label).toBe('TURN ON SSF WALLET');
    expect(v.text).toContain('wallet from before');
    expect(bankWalletView(node({ state: 'ready', seed: true }), { ...IDLE, armed: true }).warning).toContain('same address');
  });

  it('says CREATE, not TURN ON, for a raw-seed wallet from before the 24 words, and what happens to it', () => {
    const v = bankWalletView(node({ state: 'ready', legacy: true }), IDLE);
    expect(v).toMatchObject({ showsAddress: false, warning: null, notice: null, button: { act: 'arm', label: 'CREATE SSF WALLET', danger: false, busy: false } });
    expect(v.text).toContain('from before the 24 words');
    expect(v.text).toContain('replaces it with a new one');
    expect(v.text).not.toContain('same address');
    const armed = bankWalletView(node({ state: 'ready', legacy: true }), { ...IDLE, armed: true });
    expect(armed.button).toEqual({ act: 'confirm', label: '⚠ CONFIRM', danger: true, busy: false });
    for (const said of ['not made from 24 words', 'retires it', 'old address', 'new address', 'new testnet11 key from 24 words', 'write down', 'Phone Book']) {
      expect(armed.warning).toContain(said);
    }
    expect(armed.warning).not.toContain('same address');
    // A node that has the 24-word identity loads it: the raw seed beside it changes nothing.
    expect(bankWalletView(node({ state: 'ready', seed: true, legacy: true }), { ...IDLE, armed: true }).warning).toContain('same address');
  });

  it('says once, above the address, that a re-minted wallet is new', () => {
    for (const w of [{ state: 'on', stays: true, mnemonic: true, reminted: true }, { state: 'on', mnemonic: true, reminted: true }, { state: 'on', stays: true, held: true, reminted: true }] as ChiaWalletSwitch[]) {
      const v = bankWalletView(node(w, ADDR), IDLE);
      expect(v.showsAddress).toBe(true);
      expect(v.notice).toContain('new one made from 24 words, at a new address');
      expect(v.notice).toContain('old address');
    }
    expect(bankWalletView(node({ state: 'on', stays: true, mnemonic: true }, ADDR), IDLE).notice).toBeNull();
    // Only an on wallet with an address has one: a ready node is not re-minted yet.
    expect(bankWalletView(node({ state: 'ready', reminted: true }), IDLE).notice).toBeNull();
  });

  it('says above the address that the node turned the wallet on by itself, until its words are saved (🆕)', () => {
    const auto = bankWalletView(node({ state: 'on', stays: true, auto: true, mnemonic: true }, ADDR), IDLE);
    expect(auto.notice).toBe(ON_BY_ITSELF(TESTNET11));
    for (const said of ['turned this SSF wallet on by itself', 'on testnet11', 'unless you turn it off here', 'cannot list itself or knock', 'TURN OFF holds from its next start']) {
      expect(auto.notice).toContain(said);
    }
    // It promises no listing and names no payer: LIST ME and the dish line say those.
    expect(auto.notice).not.toMatch(/is listed|lobby dish|coin/);
    // The switch under it is the ordinary one: TURN OFF, as for any wallet that stays on.
    expect(auto).toMatchObject({ showsAddress: true, text: 'SSF wallet on — it comes back on whenever your node starts.', button: { act: 'off', label: 'TURN OFF' } });
    // Not once the words are saved, not while the environment holds the wallet on, and not from an older node.
    expect(bankWalletView(node({ state: 'on', stays: true, auto: true, mnemonic: true, backed_up: true }, ADDR), IDLE).notice).toBeNull();
    expect(bankWalletView(node({ state: 'on', stays: true, held: true, auto: true, mnemonic: true }, ADDR), IDLE).notice).toBeNull();
    expect(bankWalletView(node({ state: 'on', stays: true, mnemonic: true }, ADDR), IDLE).notice).toBeNull();
    // Only a wallet that is on: a ready node offers its switch with no notice.
    expect(bankWalletView(node({ state: 'ready', auto: true, mnemonic: true }), IDLE).notice).toBeNull();
    // Only on a test network: no node turns a wallet on by itself where coins are real money.
    const mainAddr = addressOn(MAINNET, ADDR.slice('txch1'.length));
    const main = bankWalletView({ ...node({ state: 'on', stays: true, auto: true, mnemonic: true }), chia_net: MAINNET, chia_address: mainAddr }, IDLE);
    expect(main.showsAddress).toBe(true);
    expect(main.notice).toBeNull();
    // With a wallet this run also re-minted, both are said, this one first.
    const both = bankWalletView(node({ state: 'on', stays: true, auto: true, mnemonic: true, reminted: true }, ADDR), IDLE).notice ?? '';
    expect(both.startsWith(ON_BY_ITSELF(TESTNET11))).toBe(true);
    expect(both).toContain('at a new address');
  });

  it('shows the address once the wallet is on, with the switch that fits how it stays on', () => {
    const stays = bankWalletView(node({ state: 'on', stays: true }, ADDR), IDLE);
    expect(stays).toMatchObject({ showsAddress: true, button: { act: 'off', label: 'TURN OFF' } });
    expect(stays.text).toContain('whenever your node starts');
    const leaving = bankWalletView(node({ state: 'on' }, ADDR), IDLE);
    expect(leaving).toMatchObject({ showsAddress: true, button: { act: 'keep', label: 'KEEP IT ON' } });
    expect(leaving.text).toContain('does not come back at the next start');
    expect(bankWalletView(node({ state: 'on' }, ADDR), { ...IDLE, turning: true }).button).toMatchObject({ label: 'KEEPING ON…', busy: true });
    const held = bankWalletView(node({ state: 'on', stays: true, held: true }, ADDR), IDLE);
    expect(held).toMatchObject({ showsAddress: true, button: null });
    expect(held.text).toContain('SSF_CHIA_LANE=1');
  });

  it('offers nothing a node would refuse: no node, an older node, a read-only build, a hard off', () => {
    for (const fp of [null, undefined]) {
      const v = bankWalletView(fp, IDLE);
      expect(v).toMatchObject({ button: null, showsAddress: false });
      expect(v.text).toContain('not answering');
    }
    const older = bankWalletView(node(), IDLE);
    expect(older).toMatchObject({ button: null, showsAddress: false });
    expect(older.text).toContain('older than the Bank');
    // An older node with a wallet (started with SSF_CHIA_LANE=1) shows its address as before.
    expect(bankWalletView(node(undefined, ADDR), IDLE)).toMatchObject({ showsAddress: true, button: null, text: '' });
    const unbuilt = bankWalletView(node({ state: 'unbuilt' }), { ...IDLE, armed: true });
    expect(unbuilt).toMatchObject({ button: null, showsAddress: false });
    expect(unbuilt.text).toContain('only reads the chain');
    const off = bankWalletView(node({ state: 'off' }), { ...IDLE, armed: true });
    expect(off).toMatchObject({ button: null, showsAddress: false });
    expect(off.text).toContain('SSF_CHIA_LANE');
    // On, but an address that did not parse: nothing to pay, and it says so.
    expect(bankWalletView(node({ state: 'on' }), IDLE)).toMatchObject({ button: null, showsAddress: false });
  });

  it('says why the last turn failed, the page\'s words over the node\'s', () => {
    expect(bankWalletView(node({ state: 'ready', error: 'disk full' }), IDLE).error).toBe('disk full');
    expect(bankWalletView(node({ state: 'ready', error: 'disk full' }), { ...IDLE, error: 'no answer' }).error).toBe('no answer');
    expect(bankWalletView(node({ state: 'on', error: 'not saved' }, ADDR), IDLE).error).toBe('not saved');
    expect(bankWalletView(node({ state: 'off' }), { ...IDLE, error: 'x' }).error).toBeNull();
  });
});

const BODY = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l'.repeat(2).slice(0, 58);

describe.each([TESTNET11, MAINNET])('bankWalletView on $name', (net) => {
  const on = (chia_wallet?: ChiaWalletSwitch, chia_address?: string, chia_net: ChiaNetwork | null = net): LocalFingerprint => ({
    ...node(chia_wallet, chia_address),
    chia_net,
  });
  const addr = addressOn(net, BODY);

  it('says which network the node is on, amber only where the coins are real money', () => {
    for (const fp of [on({ state: 'ready', mnemonic: true }), on({ state: 'on', stays: true }, addr), on({ state: 'unbuilt' }), on()]) {
      const v = bankWalletView(fp, IDLE);
      expect(v.network?.warn).toBe(!net.test);
      expect(v.network?.text).toContain(`Network: ${net.name}.`);
      expect(v.network?.text).toContain(`(${net.ticker})`);
    }
    if (!net.test) expect(bankWalletView(on(), IDLE).network?.text).toBe('Network: Chia mainnet. Its coins (XCH) are real money.');
    // No node: no network to name.
    expect(bankWalletView(null, IDLE).network).toBeNull();
  });

  it('names the network in what turning on means', () => {
    // A node the desktop app started (`backup: native`): the one that may
    // make a new wallet on mainnet. On testnet11 `backup` changes nothing here.
    const armed = (w: ChiaWalletSwitch) => bankWalletView(on({ ...w, backup: 'native' }), { ...IDLE, armed: true }).warning ?? '';
    expect(armed({ state: 'ready', mnemonic: true })).toContain(`new ${net.name} key from 24 words`);
    expect(armed({ state: 'ready' })).toContain(`a ${net.name} key you cannot write down`);
    expect(armed({ state: 'ready', legacy: true })).toContain(`its ${net.coins} stay at its old address`);
    // From a node older than LIST ME: on a test network its writes paid the
    // farmers nothing, so none lands any more; off one it wrote nothing.
    for (const w of [{ state: 'ready', mnemonic: true }, { state: 'ready', seed: true }, { state: 'ready', legacy: true }] as ChiaWalletSwitch[]) {
      if (net.test) expect(armed(w)).toContain(`${olderThanFees(net)} Tap CONFIRM.`);
      else expect(armed(w)).toMatch(/On Chia mainnet the (new )?wallet pays for no Phone Book write\. Tap CONFIRM\.$/);
    }
    expect(bankWalletView(on({ state: 'on', reminted: true }, addr), IDLE).notice).toContain(`old wallet's ${net.coins}`);
    expect(bankWalletView(on({ state: 'on' }), IDLE).text).toContain(`did not read as a ${net.name} address`);
  });

  // 💸 What the nodes of the releases send: from stage 4 PR 12 to v0.56.0
  // every one says that the lobby dish pays, though it pays the farmers
  // nothing. The fee beside it is what tells this version's node from those.
  it('reads the fee off the wire, and tells the node of an older release to update though it says the lobby dish pays', () => {
    const wire = (chia_listing: unknown): LocalFingerprint => {
      const { chia_net: _, ...node } = on({ state: 'on', stays: true }, addr);
      return parseNodeFingerprint({ ...node, chia_network: { id: net.id, genesis: net.genesis }, chia_listing })!;
    };
    const now = wire({ on: true, chosen: true, dish: true, fee: 200_000_000 });
    const older = wire({ on: true, chosen: true, dish: true });
    for (const fp of [now, older]) expect(fp).toMatchObject({ chia_net: net, chia_address: addr });
    const said = (fp: LocalFingerprint): string[] => [
      bankWalletView(fp, IDLE).listing ?? '',
      listsWhen(net, fp.chia_listing),
      receiveNote(net, fp.chia_listing?.dish === true).text,
      listMeRow(fp, { armed: false, turning: null, error: null }).note ?? '',
    ];
    if (net.test) {
      expect(said(now).join(' ')).not.toContain('older than');
      expect(said(now)[0]).toBe(BANK_LISTING_LINE_TEST);
      expect(said(older)).toEqual(['', olderThanFees(net), expect.stringContaining(olderThanFees(net)), listMeOlderNote(net)]);
    } else {
      // Off a test network the lobby dish pays whether the node says so or not.
      expect(said(older)).toEqual(said(now));
      expect(said(older)[0]).toBe(BANK_LISTING_LINE);
    }
  });

  it('shows the address of an on wallet with its own prefix', () => {
    expect(bankWalletView(on({ state: 'on', stays: true }, addr), IDLE)).toMatchObject({ showsAddress: true, button: { act: 'off' } });
  });

  it('offers CREATE where the node may make a new wallet: on a test network, or for the desktop app that started it', () => {
    for (const backup of ['native', 'page', 'none', undefined] as const) {
      const w: ChiaWalletSwitch = { state: 'ready', mnemonic: true, ...(backup ? { backup } : {}) };
      const mints = net.test || backup === 'native';
      for (const ui of [IDLE, { ...IDLE, armed: true }]) {
        const v = bankWalletView(on(w), ui);
        if (mints) {
          expect(v.button?.act).toBe(ui.armed ? 'confirm' : 'arm');
        } else {
          // Mainnet, the app's channel off: the node would refuse the mint.
          expect(v).toMatchObject({ button: null, showsAddress: false, warning: null, text: createInAppText(net) });
          expect(v.network?.warn).toBe(true);
        }
      }
      // A wallet already on disk loads on any network, whoever started the node.
      expect(bankWalletView(on({ state: 'ready', mnemonic: true, seed: true, ...(backup ? { backup } : {}) }), IDLE).button).toMatchObject({ act: 'arm', label: 'TURN ON SSF WALLET' });
    }
    expect(createInAppText(MAINNET)).toBe('On Chia mainnet your station node makes a new SSF wallet only when the Star Station desktop app started it, so the app can show its 24 words.');
    // The node's own refusal of a turn still shows under the line.
    if (!net.test) expect(bankWalletView(on({ state: 'ready', mnemonic: true, backup: 'none', error: 'x' }), IDLE).error).toBe('x');
  });

  it('promises no listing for a coin in the wallet, says who pays for one, and tells a node older than the fee to update', () => {
    const listMeOn: ChiaListing = { on: true, chosen: !net.test };
    const listMeOff: ChiaListing = { on: false, chosen: net.test };
    const armed = (w: ChiaWalletSwitch, chia_listing?: ChiaListing) =>
      bankWalletView({ ...on({ ...w, backup: 'native' }), ...(chia_listing ? { chia_listing } : {}) }, { ...IDLE, armed: true }).warning ?? '';
    // TURN ON, CREATE and the CREATE that retires a raw-seed wallet, each
    // with its own name for the wallet.
    const cases: [ChiaWalletSwitch, string][] = [
      [{ state: 'ready', seed: true, mnemonic: true }, 'the wallet'],
      [{ state: 'ready', mnemonic: true }, 'the wallet'],
      [{ state: 'ready', legacy: true, mnemonic: true }, 'the new wallet'],
    ];
    for (const [w, wallet] of cases) {
      for (const listing of [undefined, listMeOn, listMeOff, { ...listMeOff, damaged: true as const }]) {
        const warning = armed(w, listing);
        expect(warning.endsWith(`${listsWhen(net, listing, wallet)} Tap CONFIRM.`)).toBe(true);
        expect(warning.includes('update Star Station')).toBe(net.test && (!listing || listing.on));
        expect(warning).not.toContain('holds a coin');
        expect(warning).not.toContain('—');
      }
    }
    const where = '⚙️ SETTINGS → 🌐 NETWORK';
    if (net.test) {
      // 💸 A node that does not say the lobby dish pays, or names no fee
      // with it, paid the farmers nothing: no block takes that any more, so
      // no coin is asked for and the player is told to update.
      const older = "Your station node is older than Chia's newest rules, so it can write nothing to testnet11, whatever its wallet holds: update Star Station to be listed in the Phone Book there.";
      expect(olderThanFees(net)).toBe(older);
      expect(listsWhen(net, undefined)).toBe(older);
      expect(listsWhen(net, listMeOn, 'the new wallet')).toBe(older);
      // LIST ME off: no listing is promised.
      expect(listsWhen(net, listMeOff)).toBe(`LIST ME is off for testnet11 (${where}), so your node writes no Phone Book listing there until you turn it on.`);
      // A node that says the lobby dish pays (`dish`, its default on a test
      // network): no listing for a coin, no mojo asked for, and nothing said
      // of "never", since an older version paid from this wallet there.
      const dishPays = `On testnet11 the wallet pays for no Phone Book write: your station is listed there while LIST ME is on (${where}), paid by the lobby dish.`;
      expect(listsWhen(net, { ...listMeOn, dish: true })).toBe(dishPays);
      expect(listsWhen(net, { ...listMeOn, dish: true }, 'the new wallet')).toBe(dishPays.replace('the wallet', 'the new wallet'));
      expect(listsWhen(net, { ...listMeOff, dish: true })).toBe(listsWhen(net, listMeOff));
      for (const [w] of cases) {
        const warning = armed(w, { ...listMeOn, dish: true });
        expect(warning).toContain('pays for no Phone Book write');
        expect(warning).not.toContain('holds a coin');
        expect(warning).not.toContain('faucet');
        expect(warning).not.toContain('never');
      }
    } else {
      // Off a test network the wallet never pays, whatever LIST ME says.
      expect(listsWhen(net, undefined)).toBe('On Chia mainnet the wallet pays for no Phone Book write.');
      // The same whether or not the node says `dish`: off a test network
      // the lobby dish pays either way.
      for (const listing of [listMeOn, listMeOff, { ...listMeOn, dish: true as const }, { ...listMeOff, dish: true as const }]) {
        expect(listsWhen(net, listing)).toBe(
          `On Chia mainnet the wallet pays for no Phone Book write, and its address is never in the book: your station is listed there only while LIST ME is on (${where}), paid by the lobby dish.`,
        );
      }
    }
    // The notice over a replaced wallet's new address: an empty one holds
    // no listing back, whatever the node says.
    const notice = (chia_listing?: ChiaListing) =>
      bankWalletView({ ...on({ state: 'on', stays: true, reminted: true }, addr), ...(chia_listing ? { chia_listing } : {}) }, IDLE).notice ?? '';
    for (const listing of [undefined, listMeOn, listMeOff, { ...listMeOn, dish: true as const }, { ...listMeOff, dish: true as const }]) {
      expect(notice(listing)).toContain('at a new address');
      expect(notice(listing)).not.toContain('Phone Book');
    }
  });

  it('says the lobby dish pays for the listing off a test network, and on one only when the node says so, for a node with a LIST ME and a wallet to speak of', () => {
    expect(BANK_LISTING_LINE).toBe("Your Phone Book listing is paid by the lobby dish, never by this wallet. This wallet's address is never in the book.");
    // A test network's line promises no "never": an older version paid for
    // its listings from this wallet there.
    expect(BANK_LISTING_LINE_TEST).toBe('Your Phone Book listing is paid by the lobby dish, not by this wallet: it needs no coin to be listed.');
    const withListMe = (fp: LocalFingerprint, chia_listing: ChiaListing = { on: false, chosen: false }): LocalFingerprint => ({ ...fp, chia_listing });
    const shown = net.test ? null : BANK_LISTING_LINE;
    const shownDish = net.test ? BANK_LISTING_LINE_TEST : BANK_LISTING_LINE;
    const wallets: LocalFingerprint[] = [
      on({ state: 'ready', mnemonic: true, backup: 'native' }),
      on({ state: 'ready', seed: true, mnemonic: true }),
      on({ state: 'on', stays: true }, addr),
      on({ state: 'on' }, addr),
      on({ state: 'on', held: true }, addr),
      on({ state: 'on' }),
    ];
    for (const fp of wallets) {
      // The line is the same whatever LIST ME says: it is about who pays.
      for (const listing of [{ on: false, chosen: false }, { on: true, chosen: true }, { on: true, chosen: true, held: true as const }] as ChiaListing[]) {
        for (const ui of [IDLE, { ...IDLE, armed: true }, { ...IDLE, turning: true }]) {
          expect(bankWalletView(withListMe(fp, listing), ui).listing).toBe(shown);
          // The node says the lobby dish pays: the line shows on a test
          // network too, in that network's words.
          expect(bankWalletView(withListMe(fp, { ...listing, dish: true }), ui).listing).toBe(shownDish);
        }
      }
      // A node older than LIST ME writes no listing off a test network: no line.
      expect(bankWalletView(fp, IDLE).listing).toBeNull();
    }
    // No wallet to speak of: a build with none, one the environment holds
    // off, no CREATE on this page, an older node, Chia off, no node.
    const none: (LocalFingerprint | null)[] = [
      withListMe(on({ state: 'unbuilt' })),
      withListMe(on({ state: 'off' })),
      withListMe(on()),
      withListMe({ ...on({ state: 'on', stays: true }, addr), chia_lane: { off: true, source: 'setting', setting: 'off' } }),
      withListMe(on({ state: 'ready', mnemonic: true }, undefined, null)),
      null,
    ];
    for (const fp of none) expect(bankWalletView(fp, IDLE).listing).toBeNull();
    for (const fp of none) {
      if (fp?.chia_listing) expect(bankWalletView({ ...fp, chia_listing: { ...fp.chia_listing, dish: true } }, IDLE).listing).toBeNull();
    }
    const noCreate = bankWalletView(withListMe(on({ state: 'ready', mnemonic: true, backup: 'none' })), IDLE);
    expect(noCreate.listing).toBeNull();
    if (!net.test) expect(noCreate.text).toBe(createInAppText(net));
  });

  it('promises no mojo from the faucet dish with a new wallet', () => {
    const warning = bankWalletView(on({ state: 'ready', mnemonic: true, backup: 'native' }), { ...IDLE, armed: true }).warning ?? '';
    expect(warning).not.toContain('faucet');
    expect(warning).not.toContain('mojo');
  });

  it('reads an older mainnet node, which sent `gated`, as an older node with no switch', () => {
    // The fingerprint parse drops `gated` (nodeFingerprint.ts), so the Bank
    // sees no switch at all.
    const v = bankWalletView(on(), IDLE);
    expect(v).toMatchObject({ button: null, showsAddress: false, warning: null });
    if (net.test) {
      expect(v.text).toContain('SSF_CHIA_LANE=1');
    } else {
      expect(v.text).toBe(olderNodeText(net));
      expect(v.text).toBe('Your station node is older than this page and makes no SSF wallet on Chia mainnet: update Star Station.');
      expect(v.text).not.toContain('SSF_CHIA_LANE');
    }
  });

  it('shows a mainnet wallet that is on, with its address, as on testnet11', () => {
    for (const backup of ['native', 'none'] as const) {
      const v = bankWalletView(on({ state: 'on', stays: true, mnemonic: true, backup }, addr), IDLE);
      expect(v).toMatchObject({ showsAddress: true, button: { act: 'off', label: 'TURN OFF' } });
      expect(v.text).toBe('SSF wallet on — it comes back on whenever your node starts.');
    }
  });

  it('shows no address and no switch on a network the page does not know', () => {
    for (const w of [{ state: 'on', stays: true }, { state: 'ready', mnemonic: true }, undefined] as (ChiaWalletSwitch | undefined)[]) {
      const v = bankWalletView(on(w, addr, null), { ...IDLE, armed: true });
      expect(v).toMatchObject({ button: null, showsAddress: false, warning: null, network: null, text: UNKNOWN_NETWORK_TEXT });
    }
    expect(UNKNOWN_NETWORK_TEXT).toBe('Your node runs on a Chia network this page does not know, so the Bank shows no address.');
  });

  it('writes the note under the address for this network, with no em-dash', () => {
    const note = receiveNote(net);
    expect(`${note.lead} ${note.text}`).not.toContain('—');
    const dish = receiveNote(net, true);
    expect(`${dish.lead} ${dish.text}`).not.toContain('—');
    expect(dish.lead).toBe(note.lead);
    if (net.test) {
      expect(note.lead).toBe('testnet11 only.');
      expect(note.text).toContain('a testnet faucet gives TXCH for free');
      // 💸 A node older than the fee: nothing it writes lands, so the note
      // promises nothing for a coin.
      expect(note.text).toContain(olderThanFees(net));
      expect(note.text).not.toContain('for good');
      expect(note.text).not.toContain('zero-fee');
      // A node that says the lobby dish pays for its listing and knocks:
      // the wallet's coin is for GIVE at the faucet dish, and the note
      // promises no chain write of the node's for it.
      expect(dish.text).toBe('Scan the code or paste the address in a testnet11 wallet (a testnet faucet gives TXCH for free). The lobby dish pays for this node\'s Phone Book listing and its knocks, so this wallet needs a coin only to GIVE at the faucet dish. A mainnet wallet refuses a txch address, so real XCH cannot land here by mistake.');
      expect(dish.text).not.toContain('presence');
      expect(dish.text).not.toContain('for good');
    } else {
      // Off a test network the note is the same whatever the node says.
      expect(dish).toEqual(note);
      expect(note.lead).toBe('Real XCH.');
      expect(note.text).toContain('real XCH');
      // The lobby dish pays for the listing and the knocks there, so the
      // wallet needs no coin and the note asks for none.
      expect(note.text).toContain('Your node pays for no chain write from it, so it needs no coin');
      expect(note.text).toContain('send only a little');
      expect(note.text).not.toContain('spends from it');
      expect(note.text).not.toContain('for good');
      expect(note.text).not.toContain('faucet');
    }
  });

  it("names the wallet's network under THE REGISTRY, never a test one on mainnet", () => {
    const line = registryChiaLine(net);
    expect(line).toContain('under RECEIVE');
    if (net.test) {
      expect(line).toBe('Chia account: your SSF wallet, kept by your station node on this computer (testnet11, a test network); turn it on, and see its address and balance, under RECEIVE.');
    } else {
      expect(line).toBe('Chia account: your SSF wallet, kept by your station node on this computer (Chia mainnet: real XCH); turn it on, and see its address and balance, under RECEIVE.');
      expect(line).not.toContain('test');
    }
  });

  it('says the Bank can bring no wallet on only off a test network, with no app channel and none on disk', () => {
    for (const backup of ['native', 'page', 'none', undefined] as const) {
      for (const seed of [true, false]) {
        const w: ChiaWalletSwitch = { state: 'ready', mnemonic: true, seed, ...(backup ? { backup } : {}) };
        expect(mintsOnlyInApp(net, w)).toBe(!net.test && !seed && backup !== 'native');
        // The Bank's own CREATE rule is this one.
        if (!seed) expect(bankWalletView(on(w), IDLE).text === createInAppText(net)).toBe(mintsOnlyInApp(net, w));
      }
    }
  });

  describe('⛓️ while Chia is off on this computer', () => {
    const lanes: [string, ChiaLane][] = [
      ['the environment', { off: true, source: 'env', setting: 'on' }],
      ['the environment, saved off too', { off: true, source: 'env', setting: 'off' }],
      ['the switch', { off: true, source: 'setting', setting: 'off' }],
      ['a switch that cannot be read', { off: true, source: 'setting', setting: 'off', damaged: true }],
      ['the switch, on for the next start', { off: true, source: 'setting', setting: 'on' }],
      ['an older node', { off: true, source: 'env' }],
      ['a folder the switch cannot remove', { off: true, source: 'setting', setting: 'off', damaged: true, stuck: true }],
    ];
    const offOn = (chia_lane: ChiaLane, chia_wallet?: ChiaWalletSwitch, chia_address?: string): LocalFingerprint => ({ ...on(chia_wallet, chia_address), chia_lane });

    it.each(lanes)('offers no CREATE or TURN ON, armed or not, when %s holds it off', (_label, lane) => {
      const ready: ChiaWalletSwitch[] = [
        { state: 'ready', mnemonic: true, backup: 'native' },
        { state: 'ready', seed: true, mnemonic: true },
        { state: 'ready', legacy: true },
        { state: 'ready' },
      ];
      for (const w of ready) {
        // A wallet from before on disk (the 24 words, or a raw seed) stays there.
        const kept = w.seed === true || w.legacy === true;
        for (const ui of [IDLE, { ...IDLE, armed: true }]) {
          const v = bankWalletView(offOn(lane, w), ui);
          expect(v).toMatchObject({ button: null, warning: null, notice: null, showsAddress: false });
          expect(v.text).toBe(chiaOffBankText(lane, false, kept));
          expect(v.text).toContain('so your node loads no SSF wallet and the Bank shows no address.');
          expect(v.text).not.toContain('holds no SSF wallet');
          expect(v.text.includes('The SSF wallet it kept from before stays on this computer.')).toBe(kept);
          // The network line stays, amber where the coins are real money.
          expect(v.network).toEqual({ text: expect.stringContaining(`Network: ${net.name}.`), warn: !net.test });
        }
      }
      // Every other state the node may send reads the same way.
      for (const w of [{ state: 'unbuilt' }, { state: 'off' }, undefined] as (ChiaWalletSwitch | undefined)[]) {
        expect(bankWalletView(offOn(lane, w), IDLE).text).toBe(chiaOffBankText(lane, false));
      }
    });

    it.each(lanes)('shows no address and no TURN OFF or KEEP IT ON for a wallet loaded before %s turned it off', (_label, lane) => {
      for (const w of [{ state: 'on', stays: true }, { state: 'on', held: true }, { state: 'on' }, { state: 'on', reminted: true }] as ChiaWalletSwitch[]) {
        const v = bankWalletView(offOn(lane, w, addr), IDLE);
        expect(v).toMatchObject({ button: null, warning: null, notice: null, showsAddress: false });
        expect(v.text).toBe(chiaOffBankText(lane, true));
        expect(v.text).toContain('keeps its SSF wallet loaded until it stops, but writes nothing to the chain with it');
      }
      // An address without a switch (a node older than the Bank's) is a loaded wallet too.
      expect(bankWalletView(offOn(lane, undefined, addr), IDLE)).toMatchObject({ showsAddress: false, text: chiaOffBankText(lane, true) });
      // On a network this page does not know: no network line, the same words.
      expect(bankWalletView({ ...offOn(lane, { state: 'ready' }), chia_net: null }, IDLE)).toMatchObject({ network: null, text: chiaOffBankText(lane, false) });
    });

    it('says why, and how Chia comes back when the switch holds it off', () => {
      expect(bankWalletView(offOn(lanes[0][1], { state: 'ready', mnemonic: true }), IDLE).text).toBe(
        "Chia is off on this computer (SSF_NO_CHIA_LANE in your node's environment), so your node loads no SSF wallet and the Bank shows no address.",
      );
      expect(bankWalletView(offOn(lanes[2][1], { state: 'ready', mnemonic: true }), IDLE).text).toBe(
        "Chia is off on this computer (turned off in the SpacePhone's ⚙️ SETTINGS → 🌐 NETWORK), so your node loads no SSF wallet and the Bank shows no address. Turning it back on there brings Chia back at your node's next start.",
      );
      // The 24-word file from before is on disk: the node does not load it, and keeps it.
      expect(bankWalletView(offOn(lanes[0][1], { state: 'ready', seed: true, mnemonic: true }), IDLE).text).toBe(
        "Chia is off on this computer (SSF_NO_CHIA_LANE in your node's environment), so your node loads no SSF wallet and the Bank shows no address. The SSF wallet it kept from before stays on this computer.",
      );
      expect(bankWalletView(offOn(lanes[2][1], { state: 'on', stays: true }, addr), IDLE).text).toBe(
        "Chia is off on this computer (turned off in the SpacePhone's ⚙️ SETTINGS → 🌐 NETWORK): your node keeps its SSF wallet loaded until it stops, but writes nothing to the chain with it, so the Bank shows no address or balance. Turning it back on there brings Chia back at your node's next start.",
      );
      expect(bankWalletView(offOn(lanes[4][1], { state: 'on', stays: true }, addr), IDLE).text).toBe(
        "Chia is off on this computer for the rest of this run (its switch in the SpacePhone's ⚙️ SETTINGS → 🌐 NETWORK is on for your node's next start): your node keeps its SSF wallet loaded until it stops, but writes nothing to the chain with it, so the Bank shows no address or balance.",
      );
      expect(chiaOffBankText(lanes[3][1], false)).toContain('could not be read');
      // A folder the switch cannot remove: no promise that turning it back on there brings Chia back.
      expect(chiaOffBankText(lanes[6][1], false)).toBe(
        "Chia is off on this computer (its saved switch in the SpacePhone's ⚙️ SETTINGS → 🌐 NETWORK could not be read, and a switch that cannot be read counts as off), so your node loads no SSF wallet and the Bank shows no address.",
      );
    });

    it('shows the page\'s own failure, never the node\'s old one', () => {
      const lane = lanes[2][1];
      expect(bankWalletView(offOn(lane, { state: 'ready', error: 'Chia is off on this computer' }), IDLE).error).toBeNull();
      expect(bankWalletView(offOn(lane, { state: 'ready' }), { ...IDLE, error: 'your station node could not be reached' }).error).toBe('your station node could not be reached');
    });

    it('changes nothing while Chia is on', () => {
      for (const lane of [{ off: false, setting: 'on' }, { off: false }] as ChiaLane[]) {
        expect(bankWalletView(offOn(lane, { state: 'ready', mnemonic: true, backup: 'native' }), IDLE)).toEqual(bankWalletView(on({ state: 'ready', mnemonic: true, backup: 'native' }), IDLE));
        expect(bankWalletView(offOn(lane, { state: 'on', stays: true }, addr), IDLE)).toEqual(bankWalletView(on({ state: 'on', stays: true }, addr), IDLE));
      }
    });
  });
});

describe('registryChiaLine', () => {
  it('names no network without a node, or on one this page does not know', () => {
    for (const none of [null, undefined]) {
      expect(registryChiaLine(none)).toBe('Chia account: your SSF wallet, kept by your station node on this computer; turn it on, and see its address and balance, under RECEIVE.');
    }
  });

  it('⛓️ says Chia is off, and why, instead of sending the player to RECEIVE while it is', () => {
    const lanes: ChiaLane[] = [
      { off: true, source: 'env', setting: 'on' },
      { off: true, source: 'setting', setting: 'off' },
      { off: true, source: 'setting', setting: 'on' },
      { off: true, source: 'setting', setting: 'off', damaged: true },
      { off: true, source: 'setting', setting: 'off', damaged: true, stuck: true },
      { off: true },
    ];
    for (const net of [TESTNET11, MAINNET, null]) {
      for (const lane of lanes) {
        const line = registryChiaLine(net, lane);
        expect(line).toContain(chiaOffWhy(lane));
        expect(line).not.toContain('turn it on');
        expect(line).toContain('so the Bank turns no wallet on and shows no address or balance under RECEIVE.');
        if (net) expect(line).toContain(`(${net.name}`);
      }
      // Chia on, or a node without the lane: the line as before.
      for (const lane of [{ off: false, setting: 'on' }, { off: false }, null, undefined] as (ChiaLane | null | undefined)[]) {
        expect(registryChiaLine(net, lane)).toBe(registryChiaLine(net));
      }
    }
    expect(registryChiaLine(TESTNET11, lanes[0])).toBe(
      "Chia account: your SSF wallet, kept by your station node on this computer (testnet11, a test network); Chia is off on this computer (SSF_NO_CHIA_LANE in your node's environment), so the Bank turns no wallet on and shows no address or balance under RECEIVE.",
    );
  });
});

const answer = (status: number, body: unknown): Response =>
  new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });

describe('turnSsfWallet', () => {
  it('POSTs a simple request to the node\'s own origin, refusing redirects', async () => {
    const fetchImpl = vi.fn(async () => answer(200, { ok: true, wallet: { state: 'on' } }));
    await expect(turnSsfWallet('http://127.0.0.1:8081', true, null, fetchImpl as unknown as typeof fetch)).resolves.toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8081/api/chia/wallet?on=1');
    expect(init).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
    await turnSsfWallet('http://127.0.0.1:8080', false, null, fetchImpl as unknown as typeof fetch);
    expect((fetchImpl.mock.calls[1] as unknown as [string])[0]).toBe('http://127.0.0.1:8080/api/chia/wallet?on=0');
  });

  it('names the network and the node an on was confirmed for, where its page says them', async () => {
    const asked: string[] = [];
    const fetchImpl = (async (url: string) => { asked.push(url); return answer(200, { ok: true }); }) as unknown as typeof fetch;
    const target = { net: 'mainnet', node: 'node a&b' };
    expect(await turnSsfWallet('http://127.0.0.1:8080', true, target, fetchImpl)).toEqual({ ok: true });
    // An off is taken by whichever node answers: it names neither.
    expect(await turnSsfWallet('http://127.0.0.1:8080', false, target, fetchImpl)).toEqual({ ok: true });
    expect(asked).toEqual(['http://127.0.0.1:8080/api/chia/wallet?on=1&net=mainnet&node=node%20a%26b', 'http://127.0.0.1:8080/api/chia/wallet?on=0']);
  });

  it('brings back the node\'s own refusal, or words what the page saw', async () => {
    const said = async (res: Response) => turnSsfWallet('http://127.0.0.1:8080', true, null, (async () => res) as unknown as typeof fetch);
    expect(await said(answer(409, { ok: false, error: '  the SSF wallet is switched off  ' }))).toEqual({ ok: false, error: 'the SSF wallet is switched off' });
    expect(await said(answer(403, { ok: false }))).toEqual({ ok: false, error: 'your station node answered 403' });
    expect(await said(answer(500, 'not json'))).toEqual({ ok: false, error: 'your station node answered 500' });
    expect(await said(answer(200, { ok: 'yes' }))).toEqual({ ok: false, error: 'your station node answered 200' });
    expect((await said(answer(409, { ok: false, error: 'x'.repeat(900) })) as { error: string }).error).toHaveLength(400);
    const older = await said(new Response('', { status: 404 }));
    expect(older).toEqual({ ok: false, error: "your station node is older than the Bank's wallet switch: update Star Station" });
  });

  it('never throws: no origin, an unreachable node, or no answer in time', async () => {
    const never = vi.fn();
    expect(await turnSsfWallet('', true, null, never as unknown as typeof fetch)).toEqual({ ok: false, error: 'your station node is not answering' });
    expect(never).not.toHaveBeenCalled();
    const unreachable = async () => { throw new TypeError('Failed to fetch'); };
    expect(await turnSsfWallet('http://127.0.0.1:8080', true, null, unreachable as unknown as typeof fetch)).toEqual({ ok: false, error: 'your station node could not be reached' });
    const hangs = (_url: string, init?: RequestInit) => new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    });
    const late = await turnSsfWallet('http://127.0.0.1:8080', true, null, hangs as unknown as typeof fetch, 20);
    expect(late).toMatchObject({ ok: false, late: true });
    expect((late as { error: string }).error).toContain('did not answer in time');
    // Headers in time, the body not: still a timeout, not "answered 200".
    const trickles = async (_url: string, init?: RequestInit) => ({
      ok: true,
      status: 200,
      json: () => new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      }),
    }) as unknown as Response;
    const slowBody = await turnSsfWallet('http://127.0.0.1:8080', true, null, trickles as unknown as typeof fetch, 20);
    expect(slowBody).toMatchObject({ ok: false, late: true });
    expect((slowBody as { error: string }).error).toContain('did not answer in time');
  });
});
