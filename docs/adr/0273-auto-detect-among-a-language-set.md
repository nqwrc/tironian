# ADR-0273: Auto-detect restricted to a set of spoken languages

- Status: Accepted
- Date: 2026-12-09, accepted 2026-12-09 on the owner's direct decision
- Related: ADR-0050, ADR-0056 and ADR-0060 (the one OpenAI-compatible
  transcription wire), ADR-0245 (a transcription request never names a model).

## Context

With the spoken language on Auto, Whisper's detection chooses among every
language it knows. On the owner's recordings that occasionally lands outside
the two languages actually spoken: a short Italian "Brava." came back as
Icelandic (Groq `whisper-large-v3-turbo`, 1 of 27 recent clips, 2026-12-09).
The owner asked for Auto to choose only between Italian and English.

No transcription API takes a list of allowed languages. A single forced
language is not the answer either: it turns every English dictation into an
Italian translation, or the reverse.

## Decision

1. A setting, `transcriptionAutoLanguages`, holds the languages Auto may choose
   among. Null or empty means any language, so the default changes nothing.
   It is read only while the spoken language is Auto, and it lives under
   Settings, Transcription, beside the spoken-language select, as "Detect only
   among".
2. The restriction is enforced around the call (`operations/auto-language.ts`):
   transcribe with no hint and read the reported language. If it is in the set,
   that transcript stands, one call. If it is outside, transcribe again once per
   allowed language, forced, in parallel, and keep the run with the highest
   score. A single allowed language is simply forced.
3. The score is the duration-weighted mean of Whisper's segment `avg_logprob`
   from `response_format=verbose_json`. A forced wrong language makes Whisper
   translate fluently rather than fail, so the text cannot tell the runs apart;
   the score can. On 9 of the owner's clips of known language, forcing Italian
   and English, the higher score chose the spoken language 9 times, with wide
   margins when the wrong one translated (-0.249 against -1.128).
4. Tie-break: when no forced run has a finite score, or scores tie, the
   language listed first in the setting wins.
5. When the recognizer reports no language, the transcript passes through and
   the log says the restriction was not enforced. When every forced run fails
   (a 429, say), the unhinted transcript is kept rather than failing the
   dictation, and the log says so.

## Scope

Enforced on the OpenAI-compatible wire for Whisper models only: OpenAI
`whisper-1`, Groq `whisper-large-v3` and `whisper-large-v3-turbo`, and a
Speaches Whisper. The gpt-4o transcribe models refuse `verbose_json`, so they
keep plain Auto. Not enforced yet on the on-device route (transcribe.cpp
reports a detected language and per-token probabilities, so the same policy
applies once the host returns them), Deepgram, ElevenLabs or Mistral.

## Consequences

- A clip heard outside the set is sent to the provider three times: one
  unhinted pass, then one forced pass per allowed language. On the measured
  sample that is about 1 clip in 27. Groq's on-demand tier allows 20 requests
  a minute for `whisper-large-v3-turbo`, which ordinary dictation does not
  approach; a re-run that hits the limit falls back to the unhinted text.
- Dictation latency on such a clip is one more round trip; the forced passes
  run in parallel.
