/**
 * Auto-detect restricted to a set of languages (ADR-0273).
 *
 * Whisper's own detection chooses among every language it knows, so a short
 * Italian "Brava." can come back as Icelandic. Deepgram takes the allowed list
 * itself (`detect_language` repeated, see `services/transcription/cloud/
 * deepgram.ts`); the Whisper wire, ElevenLabs and Mistral take no such list, so
 * for them the restriction is enforced around the call:
 *
 * 1. Transcribe with no language hint and read which language was heard.
 * 2. Heard a language in the set: that transcript stands. One call.
 * 3. Heard one outside it: transcribe again once per allowed language, forced,
 *    in parallel, and keep the transcript the recognizer was most confident in.
 *
 * Forcing the wrong language makes Whisper translate rather than fail, so the
 * text alone cannot tell the runs apart; their scores can. On 9 real clips of
 * known language, forced Italian and forced English, the higher score picked
 * the spoken one every time (2026-12-09, Groq Whisper). ElevenLabs Scribe keeps
 * Italian text even when English is forced, so its runs differ little; its
 * mean word logprob still favoured Italian on the one clip it misheard as
 * Serbo-Croatian (2026-12-10).
 *
 * The module is pure: the caller supplies one `run` per provider route.
 */

import { Err, Ok, type Result } from 'wellcrafted/result';
import {
	isSupportedLanguage,
	languageFromReport,
	type SupportedLanguage,
} from '../constants/languages';

export type SpokenLanguage = Exclude<SupportedLanguage, 'auto'>;

/** One recognizer pass, with what it says it heard and how sure it was. */
export type LanguageRun = {
	text: string;
	/** The recognizer's language report, verbatim; null when it gave none. */
	language: string | null;
	/** Higher is more confident; null when the recognizer gave no score. */
	score: number | null;
};

export type RestrictedTranscript = {
	text: string;
	/** What the unhinted pass reported. */
	heard: string | null;
	/** The forced language whose run was kept; null when no re-run happened. */
	chosen: SpokenLanguage | null;
	/**
	 * Why the unhinted transcript was kept despite a restriction:
	 * - `unreported` the recognizer named no language, so nothing could be checked
	 * - `reruns-failed` every forced run failed, and an answer beats none
	 */
	unenforced: 'unreported' | 'reruns-failed' | null;
};

/**
 * Narrow the stored setting to an ordered, de-duplicated list of spoken
 * languages. An empty list means no restriction. Order is the tie-break.
 */
export function restrictedLanguages(
	stored: readonly string[] | null,
): SpokenLanguage[] {
	const seen = new Set<SpokenLanguage>();
	for (const code of stored ?? []) {
		if (isSupportedLanguage(code) && code !== 'auto') seen.add(code);
	}
	return [...seen];
}

/**
 * Transcribe so the result is in one of `allowed`.
 *
 * Tie-break: when no forced run has a finite score, or scores tie, the
 * language listed first wins. A single allowed language is simply forced; an
 * empty list is no restriction, one unhinted call.
 *
 * `scored: false` names a route whose runs never carry a score (Mistral). The
 * tie-break would then always keep the first language listed, so the forced
 * runs go one at a time in list order and stop at the first that succeeds,
 * rather than paying for parallel runs whose answer is already decided.
 */
export async function transcribeAmong<E>(
	allowed: readonly SpokenLanguage[],
	run: (
		language: SpokenLanguage | undefined,
	) => Promise<Result<LanguageRun, E>>,
	{ scored = true }: { scored?: boolean } = {},
): Promise<Result<RestrictedTranscript, E>> {
	const [only] = allowed;
	if (only === undefined) {
		const result = await run(undefined);
		if (result.data === null) return Err(result.error);
		const { text, language } = result.data;
		return Ok({ text, heard: language, chosen: null, unenforced: null });
	}
	if (allowed.length === 1) {
		const result = await run(only);
		if (result.data === null) return Err(result.error);
		const { text, language } = result.data;
		return Ok({ text, heard: language, chosen: only, unenforced: null });
	}

	const unhinted = await run(undefined);
	if (unhinted.data === null) return Err(unhinted.error);
	const first = unhinted.data;
	if (first.language === null) {
		return Ok({
			text: first.text,
			heard: null,
			chosen: null,
			unenforced: 'unreported',
		});
	}
	const heard = languageFromReport(first.language);
	if (heard !== null && allowed.includes(heard)) {
		return Ok({
			text: first.text,
			heard: first.language,
			chosen: null,
			unenforced: null,
		});
	}

	const best = scored
		? await bestScored(allowed, run)
		: await firstSucceeding(allowed, run);
	if (best === null) {
		return Ok({
			text: first.text,
			heard: first.language,
			chosen: null,
			unenforced: 'reruns-failed',
		});
	}
	return Ok({
		text: best.run.text,
		heard: first.language,
		chosen: best.language,
		unenforced: null,
	});
}

type Kept = { language: SpokenLanguage; run: LanguageRun };

/** Force every allowed language at once and keep the most confident run. */
async function bestScored<E>(
	allowed: readonly SpokenLanguage[],
	run: (language: SpokenLanguage) => Promise<Result<LanguageRun, E>>,
): Promise<Kept | null> {
	const forced = await Promise.all(
		allowed.map(async (language) => ({
			language,
			result: await run(language),
		})),
	);
	let best: Kept | null = null;
	for (const { language, result } of forced) {
		if (result.data === null) continue;
		if (best === null || outscores(result.data.score, best.run.score)) {
			best = { language, run: result.data };
		}
	}
	return best;
}

/** Force the allowed languages in list order and keep the first that succeeds. */
async function firstSucceeding<E>(
	allowed: readonly SpokenLanguage[],
	run: (language: SpokenLanguage) => Promise<Result<LanguageRun, E>>,
): Promise<Kept | null> {
	for (const language of allowed) {
		const result = await run(language);
		if (result.data !== null) return { language, run: result.data };
	}
	return null;
}

/** Strictly better: a finite score beats a missing one, ties keep the earlier. */
function outscores(
	candidate: number | null,
	incumbent: number | null,
): boolean {
	const finite = (score: number | null): score is number =>
		score !== null && Number.isFinite(score);
	if (!finite(candidate)) return false;
	if (!finite(incumbent)) return true;
	return candidate > incumbent;
}
