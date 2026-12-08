# Evaluation

`pnpm evaluate` streams 29 short clips of human speech to Sarvam at speaking speed, using the app's own
provider code, and writes `results/sarvam.json`. It needs `SARVAM_API_KEY` in `.env` and uses about 13
minutes of credit (₹6).

## Dataset

| Group      | Clips | Source                                                                          |
| ---------- | ----- | ------------------------------------------------------------------------------- |
| code-mixed | 17    | [MUCS 2021](https://www.openslr.org/104/), software tutorials by Indian speakers |
| english    | 7     | 2 from MUCS 2021 (Indian accent), 5 from [FLEURS](https://huggingface.co/datasets/google/fleurs) `en_us` |
| hindi      | 5     | FLEURS `hi_in`                                                                  |

Two more conditions are built from the code-mixed clips: white noise at 10 dB below speech, and two
sentences separated by eight seconds of silence.

Code-mixed clips were chosen by rule, not by result: one per tutorial, at least four language switches, no digits, and
silence at both cut points. MUCS timestamps are rounded to whole seconds, so without the last rule many clips
start or end in the middle of a word.

The reference texts are the ones published with the datasets. They have not been checked again by ear. In MUCS
references, English words spelled in Devanagari were changed to Latin (`टैब` to `tab`), because the original
mixes both, and two typos were corrected. This was done before any engine output was seen.

## Scoring

- **Word and character error rate**: edits divided by reference length, added up over all clips in a group.
- **Switch error rate**: share of the words next to a language switch that were wrong.
- Case, punctuation, the nukta (`फ़ोन` / `फोन`) and chandrabindu versus anusvara (`पाँच` / `पांच`) are ignored.
- **Script is not ignored.** `phir se` for `फिर से` is an error, because code-mixed output promises Devanagari for Hindi.
- **First text**: speech detected to first interim text. **Final text**: end of speech detected to final text. The
  engine waits for one second of silence before it calls a sentence finished, and that second is not included.

## Limits

This is a small sample. One recognition error in the code-mixed group moves its rate by 0.4 points, so differences of a
point or so between settings are not meaningful on their own. One English clip runs into the next sentence,
which accounts for most of that group's errors. Different speaking speeds were not tested, and there is no real-time
factor, since audio is sent no faster than it would be spoken.

## Licences

MUCS 2021 is CC BY-SA 4.0 and FLEURS is CC BY 4.0. `manifest.json` names the source of every clip. The MUCS clips
here are excerpts and stay under CC BY-SA 4.0.
