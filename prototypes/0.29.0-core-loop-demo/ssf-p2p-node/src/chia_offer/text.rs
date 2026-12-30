//! The text form of an offer, `offer1…`, as every Chia wallet writes it: the
//! transaction, deflated against a dictionary of Chia's own puzzles, since
//! those make up most of it, and then in letters with a check of their own
//! (bech32m). An offer is as short as that everywhere, so one made here can
//! be taken in another wallet, and the other way round. One that can be taken
//! in parts is written the same way, as `partial1…`.

use std::sync::LazyLock;

use anyhow::{anyhow, ensure, Result};
use chia_protocol::SpendBundle;
use chia_puzzles::{
    CAT_PUZZLE, NFT_METADATA_UPDATER_DEFAULT, NFT_OWNERSHIP_LAYER, NFT_OWNERSHIP_TRANSFER_PROGRAM_ONE_WAY_CLAIM_WITH_ROYALTIES, NFT_STATE_LAYER,
    P2_DELEGATED_PUZZLE_OR_HIDDEN_PUZZLE, SETTLEMENT_PAYMENT, SINGLETON_TOP_LAYER_V1_1,
};
use chia_sdk_utils::Bech32;
use chia_traits::Streamable;
use flate2::{Compress, Compression, Decompress, FlushCompress, FlushDecompress, Status};

/// What an offer begins with that is taken whole…
pub(super) const WHOLE: &str = "offer";
/// …and one that can be taken in parts (Chia's CHIP-0052).
pub(super) const PARTS: &str = "partial";

/// The version of the dictionary, which goes before the deflated bytes. The
/// ones before it belong to puzzles that Chia has given up, and no offer of
/// theirs can be taken any more.
const VERSION: u16 = 6;

/// The longest text that is looked at, twice what the longest offer of this
/// node comes to (`the_longest_offer_fits_well_and_every_fee_is_enough`)…
pub(super) const MAX_TEXT: usize = 4_500;
/// …and the most that it may unfold into.
const MAX_BUNDLE: usize = 60_000;

/// Chia's first puzzle for units, retired in 2022, and its first settlement
/// puzzle. Neither is used for anything but the dictionary, which was put
/// together with them (chia-blockchain, `chia/wallet/util/puzzle_compression.py`).
const OLD_UNITS: &str = "ff02ffff01ff02ff5effff04ff02ffff04ffff04ff05ffff04ffff0bff2cff0580ffff04ff0bff80808080ffff04ffff02ff17ff2f80ffff04ff5fffff04ffff02ff2effff04\
     ff02ffff04ff17ff80808080ffff04ffff0bff82027fff82057fff820b7f80ffff04ff81bfffff04ff82017fffff04ff8202ffffff04ff8205ffffff04ff820bffff80808080\
     808080808080808080ffff04ffff01ffffffff81ca3dff46ff0233ffff3c04ff01ff0181cbffffff02ff02ffff03ff05ffff01ff02ff32ffff04ff02ffff04ff0dffff04ffff\
     0bff22ffff0bff2cff3480ffff0bff22ffff0bff22ffff0bff2cff5c80ff0980ffff0bff22ff0bffff0bff2cff8080808080ff8080808080ffff010b80ff0180ffff02ffff03\
     ff0bffff01ff02ffff03ffff09ffff02ff2effff04ff02ffff04ff13ff80808080ff820b9f80ffff01ff02ff26ffff04ff02ffff04ffff02ff13ffff04ff5fffff04ff17ffff\
     04ff2fffff04ff81bfffff04ff82017fffff04ff1bff8080808080808080ffff04ff82017fff8080808080ffff01ff088080ff0180ffff01ff02ffff03ff17ffff01ff02ffff\
     03ffff20ff81bf80ffff0182017fffff01ff088080ff0180ffff01ff088080ff018080ff0180ffff04ffff04ff05ff2780ffff04ffff10ff0bff5780ff778080ff02ffff03ff\
     05ffff01ff02ffff03ffff09ffff02ffff03ffff09ff11ff7880ffff0159ff8080ff0180ffff01818f80ffff01ff02ff7affff04ff02ffff04ff0dffff04ff0bffff04ffff04\
     ff81b9ff82017980ff808080808080ffff01ff02ff5affff04ff02ffff04ffff02ffff03ffff09ff11ff7880ffff01ff04ff78ffff04ffff02ff36ffff04ff02ffff04ff13ff\
     ff04ff29ffff04ffff0bff2cff5b80ffff04ff2bff80808080808080ff398080ffff01ff02ffff03ffff09ff11ff2480ffff01ff04ff24ffff04ffff0bff20ff2980ff398080\
     ffff010980ff018080ff0180ffff04ffff02ffff03ffff09ff11ff7880ffff0159ff8080ff0180ffff04ffff02ff7affff04ff02ffff04ff0dffff04ff0bffff04ff17ff8080\
     80808080ff80808080808080ff0180ffff01ff04ff80ffff04ff80ff17808080ff0180ffffff02ffff03ff05ffff01ff04ff09ffff02ff26ffff04ff02ffff04ff0dffff04ff\
     0bff808080808080ffff010b80ff0180ff0bff22ffff0bff2cff5880ffff0bff22ffff0bff22ffff0bff2cff5c80ff0580ffff0bff22ffff02ff32ffff04ff02ffff04ff07ff\
     ff04ffff0bff2cff2c80ff8080808080ffff0bff2cff8080808080ffff02ffff03ffff07ff0580ffff01ff0bffff0102ffff02ff2effff04ff02ffff04ff09ff80808080ffff\
     02ff2effff04ff02ffff04ff0dff8080808080ffff01ff0bff2cff058080ff0180ffff04ffff04ff28ffff04ff5fff808080ffff02ff7effff04ff02ffff04ffff04ffff04ff\
     2fff0580ffff04ff5fff82017f8080ffff04ffff02ff7affff04ff02ffff04ff0bffff04ff05ffff01ff808080808080ffff04ff17ffff04ff81bfffff04ff82017fffff04ff\
     ff0bff8204ffffff02ff36ffff04ff02ffff04ff09ffff04ff820affffff04ffff0bff2cff2d80ffff04ff15ff80808080808080ff8216ff80ffff04ff8205ffffff04ff820b\
     ffff808080808080808080808080ff02ff2affff04ff02ffff04ff5fffff04ff3bffff04ffff02ffff03ff17ffff01ff09ff2dffff0bff27ffff02ff36ffff04ff02ffff04ff\
     29ffff04ff57ffff04ffff0bff2cff81b980ffff04ff59ff80808080808080ff81b78080ff8080ff0180ffff04ff17ffff04ff05ffff04ff8202ffffff04ffff04ffff04ff24\
     ffff04ffff0bff7cff2fff82017f80ff808080ffff04ffff04ff30ffff04ffff0bff81bfffff0bff7cff15ffff10ff82017fffff11ff8202dfff2b80ff8202ff808080ff8080\
     80ff138080ff80808080808080808080ff018080";
const OLD_SETTLEMENT: &str = "ff02ffff01ff02ff0affff04ff02ffff04ff03ff80808080ffff04ffff01ffff333effff02ffff03ff05ffff01ff04ffff04ff0cffff04ffff02ff1effff04ff02ffff04ff09\
     ff80808080ff808080ffff02ff16ffff04ff02ffff04ff19ffff04ffff02ff0affff04ff02ffff04ff0dff80808080ff808080808080ff8080ff0180ffff02ffff03ff05ffff\
     01ff04ffff04ff08ff0980ffff02ff16ffff04ff02ffff04ff0dffff04ff0bff808080808080ffff010b80ff0180ff02ffff03ffff07ff0580ffff01ff0bffff0102ffff02ff\
     1effff04ff02ffff04ff09ff80808080ffff02ff1effff04ff02ffff04ff0dff8080808080ffff01ff0bffff0101ff058080ff0180ff018080";

/// What the offers are deflated against, the same in every wallet.
static DICTIONARY: LazyLock<Vec<u8>> = LazyLock::new(|| {
    let old = |puzzle: &str| hex::decode(puzzle).expect("written out above");
    [
        &P2_DELEGATED_PUZZLE_OR_HIDDEN_PUZZLE[..],
        &old(OLD_UNITS),
        &old(OLD_SETTLEMENT),
        &SINGLETON_TOP_LAYER_V1_1,
        &NFT_STATE_LAYER,
        &NFT_OWNERSHIP_LAYER,
        &NFT_METADATA_UPDATER_DEFAULT,
        &NFT_OWNERSHIP_TRANSFER_PROGRAM_ONE_WAY_CLAIM_WITH_ROYALTIES,
        &CAT_PUZZLE,
        &SETTLEMENT_PAYMENT,
    ]
    .concat()
});

/// Whether a text says of itself that it is an offer in parts.
pub(super) fn is_in_parts(text: &str) -> bool {
    text.trim_start().strip_prefix(PARTS).is_some_and(|rest| rest.starts_with('1'))
}

/// The text of an offer of the kind `kind`.
pub(super) fn written(offer: &SpendBundle, kind: &str) -> Result<String> {
    let bytes = offer.to_bytes()?;
    let mut deflate = Compress::new(Compression::new(6), true);
    deflate.set_dictionary(&DICTIONARY)?;
    let mut out = VERSION.to_be_bytes().to_vec();
    // (Deflate never adds more than a few bytes to what it is given.)
    out.reserve(bytes.len() + bytes.len() / 100 + 1_000);
    ensure!(deflate.compress_vec(&bytes, &mut out, FlushCompress::Finish)? == Status::StreamEnd, "the offer could not be written");
    Ok(Bech32::new(out.into(), kind.to_string()).encode()?)
}

/// The offer of a text of the kind `kind`, which may come from anybody.
pub(super) fn read(text: &str, kind: &str) -> Result<SpendBundle> {
    ensure!(text.len() <= MAX_TEXT, "it is too long");
    let no_offer = || anyhow!("that is no offer");
    let packed = Bech32::decode(text).and_then(|text| text.expect_prefix(kind)).map_err(|_| no_offer())?;
    let (version, packed) = packed.split_first_chunk::<2>().ok_or_else(no_offer)?;
    ensure!(u16::from_be_bytes(*version) == VERSION, "it is an offer of a version that this game does not read");
    let mut inflate = Decompress::new(true);
    // It names its dictionary first, and stops there until it has it.
    let asks = inflate.decompress(packed, &mut [], FlushDecompress::None).err().and_then(|e| e.needs_dictionary());
    ensure!(asks.is_some(), no_offer());
    ensure!(Some(inflate.set_dictionary(&DICTIONARY).map_err(|_| no_offer())?) == asks, no_offer());
    let mut bytes = vec![0; MAX_BUNDLE];
    let rest = usize::try_from(inflate.total_in())?;
    let ended = inflate.decompress(&packed[rest..], &mut bytes, FlushDecompress::Finish).map_err(|_| no_offer())?;
    ensure!(ended == Status::StreamEnd && inflate.total_in() == packed.len() as u64, "it is no whole offer, or too much of one");
    bytes.truncate(usize::try_from(inflate.total_out())?);
    SpendBundle::from_bytes(&bytes).map_err(|_| no_offer())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// An offer out of Chia's own wallet, from the tests of chia-sdk-driver.
    const THEIRS: &str = "offer1qqr83wcuu2rykcmqvpsxygqq56eremxsa8we6g4ugyhn0jpgj97kalnjedvh9aewljx2a23m0gklq8jvrk7f6wj6lw8adl4rkhlk3mflttacl4h7qdt0hqmtlyz7d7e7y77xkm\
        f5mcmrwvn2gthfzkxx75q7vu7hqmrw6r8vmfwj82c9acxlce6ukpxw8c9pvdlmd7cxjujgv0a30ry0z6hts8whvvgdlan5kznv0mf2cz0wq5sw4dk3zczmam3lydzxvsv7fzj7demu2a\
        fmj4a0tqd8uxffnueakakrjlmudapr94vkv0a42ellnlmlsx5x9p5teh8tnvhu3auz6au6c3naf8wk9eteh4n3ddx7mf0v2hy457hltwvxf4elyppzrjz2plxlwy7khl2252d2mrmhf6\
        ayfalj8ue6p20qgm4mzlw93dhvn3r7drp0d7npu0a6v027ksmtu7c6dlx006652nhpe03jjwhxlum6eukg0jwdrskqcrcw9jjjq82xdnrst64qwdnccwapn6u2xl9ddnk62pa5y0p0w0\
        lfm7e8wahvstq5d4ud4yyalh90tzrecc27tl5warsg9g3k6ygfatzl2lq44sgxlcmla0lqlnl8kmmr0stdmvl9l64tpua57lmpy27nmxteut0vhquw070a879f08lld7psg6krlllndl\
        chnzc3ht956y5hkfv5ya38qgdr6yu9jc99ues4dd5m5uvukhjgfu2alh0sl7llmlc9d8822p04gtzaxykdz0auyr9mhu7atw4v042xdmv4v5aah9ny0lwpuqsw5kj45fj2kyx4jsfx8d\
        0p6m8fhrcys0luh0ptlj8dzmu48ecm5uukhag5ajmas08auh0ecl68ff8j0znk93jzl5qhpxdhncjrldcm6k7ewlm9v806jmmugmles5t5056m97ct92nwl6lm4u7wvlkmpwl86kh8qh\
        pwdt3qvqxhkdea6fe99jx";

    #[test]
    fn an_offer_of_another_wallet_reads_and_ours_reads_back() {
        let theirs = read(THEIRS, WHOLE).unwrap();
        assert_eq!(theirs.coin_spends.len(), 2);
        let ours = written(&theirs, WHOLE).unwrap();
        assert_eq!(read(&ours, WHOLE).unwrap(), theirs);
        assert!(ours.len() < THEIRS.len() + 50, "as short as theirs: {} and {}", ours.len(), THEIRS.len());
        // The game takes none without an end.
        let no = super::super::form::Offered::read(THEIRS).unwrap_err();
        assert_eq!(no.to_string(), "it has no end");
    }

    #[test]
    fn what_is_no_offer_is_refused() {
        let packed = |bytes: Vec<u8>, prefix: &str| Bech32::new(bytes.into(), prefix.to_string()).encode().unwrap();
        let whole = Bech32::decode(THEIRS).unwrap().expect_prefix(WHOLE).unwrap().to_vec();
        let deflated = |bytes: &[u8], with_the_dictionary: bool| {
            let mut deflate = Compress::new(Compression::new(6), true);
            if with_the_dictionary {
                deflate.set_dictionary(&DICTIONARY).unwrap();
            }
            let mut out = VERSION.to_be_bytes().to_vec();
            out.reserve(bytes.len() + 1_000);
            assert_eq!(deflate.compress_vec(bytes, &mut out, FlushCompress::Finish).unwrap(), Status::StreamEnd);
            out
        };
        assert!(read(&packed(whole.clone(), WHOLE), WHOLE).is_ok());
        for (what, text) in [
            ("nothing", String::new()),
            ("words", "an offer you can't refuse".into()),
            ("a letter changed", THEIRS.replacen('q', "p", 1)),
            ("an address", "txch1v6eqmn39yfszsxv6v34cuhmqaw4cu4nnskkr4lhgec846nw5t20q0h2wya".into()),
            ("another kind of thing", packed(whole.clone(), PARTS)),
            ("an empty one", packed(Vec::new(), WHOLE)),
            ("only a version", packed(whole[..2].to_vec(), WHOLE)),
            ("half of one", packed(whole[..whole.len() / 2].to_vec(), WHOLE)),
            ("all but its check sum", packed(whole[..whole.len() - 2].to_vec(), WHOLE)),
            ("one and more", packed([whole.clone(), vec![0]].concat(), WHOLE)),
            ("an old version", packed([&[0, 5], &whole[2..]].concat(), WHOLE)),
            ("a later version", packed([&[0, 7], &whole[2..]].concat(), WHOLE)),
            ("without the dictionary", packed(deflated(&[0; 500], false), WHOLE)),
            ("no transaction", packed(deflated(&[0xff; 500], true), WHOLE)),
            // A thousand times what it seems.
            ("one that unfolds without end", packed(deflated(&vec![0; 4_000_000], true), WHOLE)),
            ("a book", "offer1".repeat(MAX_TEXT)),
        ] {
            assert!(read(&text, WHOLE).is_err(), "{what}");
        }
        assert_eq!(read(&"offer1".repeat(MAX_TEXT), WHOLE).unwrap_err().to_string(), "it is too long", "not even unpacked");
    }
}
