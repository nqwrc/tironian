# ADR-0273: Auto-detect restricted to a set of spoken languages

- Status: Accepted
- Date: 2026-12-09, accepted 2026-12-09 on the owner's direct decision;
  amended 2026-12-10 to cover Deepgram and ElevenLabs
- Related: ADR-0050, ADR-0056 and ADR-0060 (the one OpenAI-compatible
  transcription wire), ADR-0245 (a transcription request never names a model).

## Context

With the spoken language on Auto, Whisper's detection chooses among every
language it knows. On the owner's recordings that occasionally lands outside
the two languages actually spoken: a short Italian "Brava." came back as
Icelandic (Groq `whisper-large-v3-turbo`, 1 of 27 recent clips, 2026-12-09).
The owner asked for Auto to choose only between Italian and English.

Of the routes Tironian offers, only Deepgram takes a list of allowed
languages; the Whisper wire, ElevenLabs and Mistral do not. A single forced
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
6. A language report is matched in any spelling a route uses: an English name
   (Whisper), an ISO 639-1 code, an ISO 639-3 code (ElevenLabs `ita`), or a
   BCP-47 tag (Deepgram `en-US`), canonicalized with `Intl.getCanonicalLocales`
   before its language subtag is compared.
7. Per route:
   - Deepgram takes the set natively: `detect_language=it&detect_language=en`,
     one request, no re-runs. Its `language` defaults to English, so Auto with
     no set now sends `detect_language=true`; before, Auto on Deepgram meant
     English.
   - ElevenLabs Scribe reports the language and a logprob per word; the score
     is the mean logprob over recognized words.
   - Mistral is not covered. Voxtral's `language` is always null unless the
     request sets `return_language=true`, and `@mistralai/mistralai` 1.15.1
     has no such field and strips unknown ones, so Tironian cannot learn which
     language was heard. Covering it needs that flag sent (a newer SDK or a
     plain request), and Voxtral reports no score, so its forced runs would go
     in list order and stop at the first success.
8. The settings field is shown only where the set takes effect
   (`enforcesAutoLanguageSet` in `operations/transcribe.ts`), so a route that
   would ignore it does not offer it.

## Scope

Enforced on Deepgram and ElevenLabs, and on the OpenAI-compatible
wire for Whisper models: OpenAI `whisper-1`, Groq `whisper-large-v3` and
`whisper-large-v3-turbo`, and a Speaches Whisper. The gpt-4o transcribe models
refuse `verbose_json`, so they keep plain Auto and the field is not offered.
Not enforced on Mistral (above) or on the on-device route, whose host
command reports no language; the field is not offered on either.
transcribe.cpp detects one and exposes per-token probabilities, so the same
policy applies once the Tauri command returns them; that is a change to the
command, its bindings and the host.

Verified live: Groq Whisper (2026-12-09) and ElevenLabs `scribe_v2`
(2026-12-10): a short Italian clip Scribe heard as Polish drew one unhinted and
two forced runs and the Italian transcript was kept, while an Italian clip
reported as `ita` stood after one call. Scribe mostly keeps the spoken words
whatever language is forced, so the choice rarely changes the text. Where it
did matter the score chose right, on small margins: the Italian clip heard as
Polish (Italian -1.647 against English -1.653) and a synthesized English
"Okay" heard as Japanese ("OK。"), where forced English scored -0.01 against
-0.07. Deepgram is checked only by unit tests of the request: no key was
available.

## Consequences

- A clip heard outside the set is sent to the provider three times: one
  unhinted pass, then one forced pass per allowed language. On the measured
  sample that is about 1 clip in 27. Groq's on-demand tier allows 20 requests
  a minute for `whisper-large-v3-turbo`, which ordinary dictation does not
  approach; a re-run that hits the limit falls back to the unhinted text.
- Dictation latency on such a clip is one more round trip; the forced passes
  run in parallel.
- Deepgram users on Auto with no set now get detection instead of English.
