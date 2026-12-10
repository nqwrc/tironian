/**
 * What a recognizer's text must pass before it enters the app.
 *
 * `transcribeAudio` is the one place recognizer text arrives, from every route
 * (on-device, the OpenAI-compatible wire, the bespoke cloud clients), so this
 * check runs once there and every caller inherits it: the dictation pipeline,
 * a retry from Recordings, a file import.
 *
 * Two failures reach the app as plausible text unless they are caught here:
 *
 * - Whisper-family special tokens (`<|it|>`, `<|en|>`, `<|endoftext|>`,
 *   `<|0.00|>`) leaking into the text. A recognizer that emits one stray token
 *   before a sentence is still useful; one that emits a hundred and a handful
 *   of word fragments has broken.
 * - A decoder loop: one phrase repeated until the segment ends.
 *
 * Polish cannot tell either from speech. Asked to "fix grammar and
 * punctuation" on fragments, it writes a fluent sentence nobody said, and that
 * sentence is what gets pasted. So a degenerate result is refused here, as a
 * failed transcription the person can retry, and never reaches Polish or the
 * cursor.
 *
 * The verdict is detected on the raw text, before the tokens are stripped:
 * stripped, a token flood looks like a short ordinary transcript.
 *
 * Pure and synchronous. The thresholds are conservative on purpose: a false
 * refusal costs a dictation that was fine, so ordinary repetition ("no no no",
 * "grazie grazie grazie") and a single stray token both pass.
 */

/**
 * A special token as Whisper-family decoders spell them: `<|`, a short run of
 * non-space characters with no bar or angle bracket, `|>`. Only that form is
 * matched; plain angle brackets in speech ("a <b> tag") are left alone.
 */
const SPECIAL_TOKEN = /<\|[^\s|<>]{1,40}\|>/g;

/** Spaces and tabs around a removed token, so `a <|it|> b` becomes `a b`. */
const SPECIAL_TOKEN_WITH_PADDING = /[ \t]*<\|[^\s|<>]{1,40}\|>[ \t]*/g;

/**
 * Below this many tokens, leaked tokens are stripped and never refused. Well
 * above a decoder's own wrapper (`<|startoftranscript|><|it|><|transcribe|>
 * <|notimestamps|>` ... `<|endoftext|>`, or a pair of timestamps), so a short
 * utterance that leaks the wrapper is still delivered.
 */
const MIN_TOKENS_FOR_FLOOD = 10;

/** The longest phrase, in words, a loop is looked for in. */
const MAX_LOOP_PHRASE_WORDS = 8;

/**
 * How many back-to-back copies make a loop. A single word needs many more,
 * because people do say "no no no no".
 */
const MIN_LOOP_REPEATS_ONE_WORD = 10;
const MIN_LOOP_REPEATS_PHRASE = 4;

/** A loop must cover at least this share of the transcript's words. */
const MIN_LOOP_SHARE = 0.5;

export type RecognizerOutput =
	| { kind: 'text'; text: string }
	| {
			kind: 'degenerate';
			reason: 'special-tokens' | 'repetition';
			/** Counts only: the text itself must never reach a log line. */
			specialTokens: number;
			words: number;
	  };

/**
 * Remove special tokens from recognizer text. Text with no token in it is
 * returned unchanged, so ordinary output is never reformatted.
 */
export function stripSpecialTokens(raw: string): string {
	if (!raw.includes('<|')) return raw;
	return raw.replace(SPECIAL_TOKEN_WITH_PADDING, ' ').trim();
}

/**
 * Read a recognizer's raw text: the cleaned text, or a degenerate verdict.
 *
 * - Only tokens, no words: empty text, the same honest "nothing was said"
 *   answer silence gets.
 * - At least {@link MIN_TOKENS_FOR_FLOOD} tokens and no more words than tokens:
 *   degenerate (`special-tokens`).
 * - One phrase repeated back to back over at least half the words: degenerate
 *   (`repetition`).
 * - Anything else: the text with its tokens stripped.
 */
export function readRecognizerOutput(raw: string): RecognizerOutput {
	const specialTokens = raw.match(SPECIAL_TOKEN)?.length ?? 0;
	const text = stripSpecialTokens(raw);
	const words = wordsOf(text);

	if (words.length === 0) return { kind: 'text', text: '' };

	if (specialTokens >= MIN_TOKENS_FOR_FLOOD && specialTokens >= words.length) {
		return {
			kind: 'degenerate',
			reason: 'special-tokens',
			specialTokens,
			words: words.length,
		};
	}

	if (longestLoopShare(words) >= MIN_LOOP_SHARE) {
		return {
			kind: 'degenerate',
			reason: 'repetition',
			specialTokens,
			words: words.length,
		};
	}

	return { kind: 'text', text };
}

/**
 * The words of `text`, lowercased, punctuation dropped. Uses the platform word
 * segmenter, so Chinese or Japanese without spaces counts as many words rather
 * than one, and a CJK sentence with a stray token is not mistaken for a flood.
 */
function wordsOf(text: string): string[] {
	const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' });
	const words: string[] = [];
	for (const { segment, isWordLike } of segmenter.segment(text)) {
		if (isWordLike) words.push(segment.toLocaleLowerCase());
	}
	return words;
}

/**
 * The largest share of `words` covered by one phrase repeated back to back
 * often enough to count as a loop; 0 when there is none.
 */
function longestLoopShare(words: readonly string[]): number {
	let longest = 0;
	for (let size = 1; size <= MAX_LOOP_PHRASE_WORDS; size++) {
		const minRepeats =
			size === 1 ? MIN_LOOP_REPEATS_ONE_WORD : MIN_LOOP_REPEATS_PHRASE;
		let start = 0;
		while (start + size * minRepeats <= words.length) {
			// A multi-word "phrase" of one word repeated is a one-word run,
			// judged at size 1 against its own, higher bar.
			if (size > 1 && isOneWordRepeated(words, start, size)) {
				start += 1;
				continue;
			}
			const repeats = repeatsAt(words, start, size);
			if (repeats >= minRepeats) {
				longest = Math.max(longest, repeats * size);
				start += repeats * size;
			} else {
				start += 1;
			}
		}
	}
	return longest / words.length;
}

/** Whether the `size`-word phrase at `start` is one word repeated. */
function isOneWordRepeated(
	words: readonly string[],
	start: number,
	size: number,
): boolean {
	for (let offset = 1; offset < size; offset++) {
		if (words[start + offset] !== words[start]) return false;
	}
	return true;
}

/** How many back-to-back copies of the `size`-word phrase at `start` there are. */
function repeatsAt(
	words: readonly string[],
	start: number,
	size: number,
): number {
	let repeats = 1;
	for (
		let next = start + size;
		next + size <= words.length;
		next += size, repeats++
	) {
		for (let offset = 0; offset < size; offset++) {
			if (words[next + offset] !== words[start + offset]) return repeats;
		}
	}
	return repeats;
}
