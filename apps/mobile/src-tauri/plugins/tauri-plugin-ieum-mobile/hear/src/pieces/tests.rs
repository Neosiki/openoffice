use super::*;

/// Loud sound, silent in `quiet` (seconds).
fn sound(seconds: usize, quiet: &[(f64, f64)]) -> Vec<f32> {
    let rate = RATE as f64;
    (0..seconds * RATE)
        .map(|i| {
            let still = quiet
                .iter()
                .any(|(a, b)| i as f64 >= a * rate && (i as f64) < b * rate);
            if still {
                0.0
            } else {
                ((i as f64 / 5.0).sin() / 2.0) as f32
            }
        })
        .collect()
}

fn talk(turns: &[(i32, u64, u64)]) -> Vec<Stretch> {
    let turn = |&(voice, start_ms, end_ms): &(i32, u64, u64)| Stretch {
        voice,
        start_ms,
        end_ms,
    };
    turns.iter().map(turn).collect()
}

fn token(text: &str, from_ms: u64, to_ms: u64, joined: bool) -> Token {
    Token {
        text: text.into(),
        from_ms,
        to_ms,
        joined,
    }
}

/// Hears every part as one word, in its first tenth of a second: how many there were.
#[derive(Default)]
struct Counts {
    lengths: Vec<usize>,
}

impl Ear for Counts {
    fn hear(&mut self, pcm: &[f32]) -> Result<Vec<Token>, Trouble> {
        self.lengths.push(pcm.len() / PER_MS);
        Ok(vec![token(&self.lengths.len().to_string(), 0, 100, false)])
    }
}

fn run(
    pcm: &[f32],
    turns: &[Stretch],
    from_ms: u64,
    gaps: &[u64],
    ear: &mut dyn Ear,
) -> Vec<Piece> {
    let duration_ms = (pcm.len() / PER_MS) as u64;
    let note = Note {
        duration_ms,
        gaps,
        turns,
    };
    let mut read = |a: u64, b: u64| Ok(pcm[a as usize * PER_MS..b as usize * PER_MS].to_vec());
    let (mut at, mut out) = (from_ms, Vec::new());
    while at < duration_ms {
        out.push(next_piece(&note, at, &mut read, ear).unwrap());
        at = out.last().unwrap().end_ms;
    }
    out
}

fn ends(pieces: &[Piece]) -> Vec<u64> {
    pieces.iter().map(|p| p.end_ms).collect()
}

#[test]
fn a_piece_ends_where_it_is_quiet() {
    let at = quiet_end(&sound(30, &[(21.0, 21.5)]), LOOK) as f64 / RATE as f64;
    assert!(at > 21.0 && at < 21.5, "{at}");
}

#[test]
fn pieces_leave_no_hole_and_the_last_ends_with_the_note() {
    let pcm = sound(100, &[(25.0123, 25.4), (50.0, 50.4)]);
    let one = talk(&[(1, 0, 100_000)]);
    let whole = run(&pcm, &one, 0, &[], &mut Counts::default());
    assert_eq!(whole[0].start_ms, 0);
    assert!(whole.windows(2).all(|two| two[0].end_ms == two[1].start_ms));
    assert_eq!(whole.last().unwrap().end_ms, 100_000);
    assert!(whole[0].end_ms > 25_000 && whole[0].end_ms < 25_400);
    assert!(whole.iter().all(|p| p.end_ms - p.start_ms <= PIECE_MS));

    // The same for whoever begins at the end of an earlier one.
    for (i, piece) in whole.iter().enumerate().take(whole.len() - 1) {
        let rest = run(&pcm, &one, piece.end_ms, &[], &mut Counts::default());
        assert_eq!(ends(&rest), ends(&whole[i + 1..]));
    }
}

#[test]
fn a_piece_ends_between_two_turns_when_people_take_them() {
    let turns = talk(&[(1, 0, 14_000), (2, 15_000, 24_000), (1, 24_800, 80_000)]);
    let pieces = run(&sound(80, &[]), &turns, 0, &[], &mut Counts::default());
    assert_eq!(pieces[0].end_ms, 24_400);
    // The one turn that is left is longer than a piece.
    assert!(pieces[1].end_ms > 45_000);
    // Not in a turn that another one only interrupts.
    let turns = talk(&[(1, 0, 26_000), (2, 12_000, 13_000), (2, 26_600, 40_000)]);
    let pieces = run(&sound(40, &[]), &turns, 0, &[], &mut Counts::default());
    assert_eq!(pieces[0].end_ms, 26_300);
    // Where nobody was found for longer somebody may speak: there it ends where it is quiet.
    let turns = talk(&[(1, 0, 20_000), (2, 28_000, 60_000)]);
    let pcm = sound(60, &[(21.0, 21.5)]);
    let end = run(&pcm, &turns, 0, &[], &mut Counts::default())[0].end_ms;
    assert!(end > 21_000 && end < 21_500, "{end}");
}

#[test]
fn no_piece_goes_across_a_break() {
    let gaps = [0, 20_000, 20_040, 45_000, 60_000];
    let one = talk(&[(1, 0, 60_000)]);
    let pieces = run(&sound(60, &[]), &one, 0, &gaps, &mut Counts::default());
    assert_eq!(ends(&pieces), [20_000, 20_040, 45_000, 60_000]);
    assert_eq!(pieces[1].text, "");
}

#[test]
fn every_voice_is_heard_by_itself_and_nothing_where_nobody_speaks() {
    let turns = talk(&[(1, 1000, 3000), (2, 3500, 5000), (1, 9000, 9500)]);
    let mut ear = Counts::default();
    let pcm = &sound(20, &[(5.0, 9.0)])[..19 * RATE / 2];
    let pieces = run(pcm, &turns, 0, &[], &mut ear);
    assert_eq!(ear.lengths, [2300, 1800, 650]);
    assert_eq!((pieces.len(), pieces[0].text.as_str()), (1, "1 2 3"));
    let places: Vec<_> = pieces[0].words.iter().map(|w| w.start_ms).collect();
    assert_eq!(places, [850, 3350, 8850]);

    let mut ear = Counts::default();
    let pieces = run(&sound(70, &[]), &[], 0, &[], &mut ear);
    assert!(ear.lengths.is_empty() && pieces.iter().all(|p| p.text.is_empty()));
    assert_eq!(pieces.last().unwrap().end_ms, 70_000);
}

#[test]
fn a_voice_goes_on_over_its_pauses_but_not_over_another() {
    let turns = talk(&[
        (1, 0, 1000),
        (1, 2000, 3000),
        (2, 3100, 3200),
        (1, 3300, 4000),
        (1, 6000, 7000),
    ]);
    let joined = talk(&[
        (1, 0, 3000),
        (2, 3100, 3200),
        (1, 3300, 4000),
        (1, 6000, 7000),
    ]);
    assert_eq!(turns_of(&turns), joined);
}

#[test]
fn one_voice_is_not_heard_twice_where_another_is_found_for_a_few_flashes() {
    let flash = |i: u64| (2, 1000 + i * 400, 1060 + i * 400);
    let found: Vec<_> = [(1, 0, 5000)]
        .into_iter()
        .chain((0..9).map(flash))
        .collect();
    assert_eq!(turns_of(&talk(&found)), talk(&[(1, 0, 5000)]));
    // A short word alone is one.
    let word = talk(&[(1, 0, 1000), (2, 1500, 1580)]);
    assert_eq!(turns_of(&word), word);
}

#[test]
fn what_nobody_was_given_is_heard_when_it_is_long_enough_and_as_loud_as_speech() {
    let heard = |pcm: &[f32], turns: &[(i32, u64, u64)], from_ms| {
        let mut ear = Counts::default();
        let pieces = run(pcm, &talk(turns), from_ms, &[], &mut ear);
        (ear.lengths, pieces[0].text.clone())
    };
    let two = [(1, 0, 3000), (2, 9000, 12_000)];
    let mut pcm = sound(12, &[(3.0, 5.0), (7.0, 9.0)]);
    assert_eq!(
        heard(&pcm, &two, 0),
        (vec![3150, 3150, 5700], "1 3 2".into())
    );
    // Softly, somebody else is meant; for a moment, it is no speech.
    pcm[4 * RATE..8 * RATE].iter_mut().for_each(|x| *x /= 5.0);
    assert_eq!(heard(&pcm, &two, 0).0, [3150, 3150]);
    let pcm = sound(12, &[(3.0, 5.0), (5.3, 9.0)]);
    assert_eq!(heard(&pcm, &two, 0).0, [3150, 3150]);
    assert_eq!(heard(&sound(5, &[]), &[(1, 0, 4000)], 0).0, [4150]);

    // A piece without a turn goes by the one before.
    let one = [(1, 0, 20_000)];
    let mut pcm: Vec<f32> = sound(50, &[]).iter().map(|x| x / 100.0).collect();
    assert!(!heard(&pcm, &one, 30_000).0.is_empty());
    pcm[..20 * RATE].iter_mut().for_each(|x| *x *= 100.0);
    assert!(heard(&pcm, &one, 30_000).0.is_empty());
}

struct Says<F>(F);
impl<F: FnMut(&[f32]) -> Result<Vec<Token>, Trouble>> Ear for Says<F> {
    fn hear(&mut self, pcm: &[f32]) -> Result<Vec<Token>, Trouble> {
        self.0(pcm)
    }
}

#[test]
fn what_two_say_at_once_is_told_in_the_order_it_was_said() {
    let mut ear = Says(|pcm: &[f32]| {
        Ok(if pcm.len() > 5 * RATE {
            vec![token("a", 0, 100, false), token("c", 5000, 5100, false)]
        } else {
            vec![token("b", 200, 300, false)]
        })
    });
    let turns = talk(&[(1, 0, 9000), (2, 2000, 3000)]);
    assert_eq!(
        run(&sound(10, &[]), &turns, 0, &[], &mut ear)[0].text,
        "a b c"
    );
}

#[test]
fn an_engine_that_fails_or_is_stopped_ends_the_piece() {
    let note = Note {
        duration_ms: 1000,
        gaps: &[],
        turns: &talk(&[(1, 0, 1000)]),
    };
    let mut read = |_, _| Ok(sound(1, &[]));
    let mut stopped = Says(|_: &[f32]| Err(Trouble::Stopped));
    assert!(matches!(
        next_piece(&note, 0, &mut read, &mut stopped),
        Err(Trouble::Stopped)
    ));
}

#[test]
fn words_are_put_together_from_syllables_but_not_where_there_are_no_spaces() {
    let korean = vec![
        token("합", 0, 100, false),
        token("계", 100, 200, true),
        token("줄", 300, 400, false),
        token(".", 400, 400, true),
    ];
    assert_eq!(
        words_of(korean),
        [token("합계", 0, 200, false), token("줄.", 300, 400, false)]
    );
    let chinese = vec![
        token("合", 0, 100, true),
        token("计", 100, 200, true),
        token("。", 200, 200, true),
    ];
    assert_eq!(
        words_of(chinese),
        [token("合", 0, 100, false), token("计。", 100, 200, true)]
    );
}

#[test]
fn somebody_far_away_is_brought_up_and_a_knock_does_not_count() {
    let loudest = |pcm: &[f32]| pcm.iter().fold(0f32, |most, x| most.max(x.abs()));
    let near = sound(2, &[]);
    let even_out = |pcm: &[f32]| evened(pcm, loudness_of(pcm));
    assert_eq!(even_out(&near), near);
    let mut far: Vec<f32> = near.iter().map(|x| x / 50.0).collect();
    assert!(loudest(&even_out(&far)) > 5.0 * loudest(&far));
    let hardly: Vec<f32> = near.iter().map(|x| x / 1e6).collect();
    assert!(loudest(&even_out(&hardly)) < 0.001);
    far[1000..1200].fill(0.9);
    let even = even_out(&far);
    assert!(even[20_000].abs() > far[20_000].abs() && loudest(&even) <= 1.0);
    assert_eq!(even_out(&[0.1; 5]), [0.1; 5]);
}
