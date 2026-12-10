import { describe, expect, test } from 'bun:test';
import { Err, Ok, type Result } from 'wellcrafted/result';
import {
	type LanguageRun,
	restrictedLanguages,
	type SpokenLanguage,
	transcribeAmong,
} from './auto-language';

type Calls = (SpokenLanguage | undefined)[];

/** A recognizer stub: one answer per hint, recording every call. */
function recognizer(
	answers: Partial<
		Record<SpokenLanguage | 'auto', Result<LanguageRun, string>>
	>,
) {
	const calls: Calls = [];
	const run = async (language: SpokenLanguage | undefined) => {
		calls.push(language);
		const answer = answers[language ?? 'auto'];
		if (!answer) throw new Error(`no answer for ${language ?? 'auto'}`);
		return answer;
	};
	return { calls, run };
}

const heard = (text: string, language: string | null, score: number | null) =>
	Ok({ text, language, score });

describe('transcribeAmong', () => {
	test('a language inside the set stands after one call', async () => {
		const { calls, run } = recognizer({
			auto: heard('Ci vediamo.', 'Italian', -0.2),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data).toEqual({
			text: 'Ci vediamo.',
			heard: 'Italian',
			chosen: null,
			unenforced: null,
		});
		expect(calls).toEqual([undefined]);
	});

	test('a code report counts the same as a name', async () => {
		const { calls, run } = recognizer({
			auto: heard('Thank you.', 'en', -0.3),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.text).toBe('Thank you.');
		expect(calls).toEqual([undefined]);
	});

	test('a language outside the set re-runs forced and keeps the higher score', async () => {
		// Real scores from 2026-12-09: "Brava." heard as Icelandic.
		const { calls, run } = recognizer({
			auto: heard('Brava.', 'Icelandic', -0.567),
			it: heard('Bravo!', 'Italian', -0.407),
			en: heard('Bravo!', 'English', -0.441),
		});
		const { data } = await transcribeAmong(['en', 'it'], run);
		expect(data).toEqual({
			text: 'Bravo!',
			heard: 'Icelandic',
			chosen: 'it',
			unenforced: null,
		});
		expect(calls).toEqual([undefined, 'en', 'it']);
	});

	test('an unknown report is outside the set, not missing', async () => {
		const { calls, run } = recognizer({
			auto: heard('?', 'klingon', -1),
			it: heard('italiano', 'Italian', -0.2),
			en: heard('english', 'English', -0.9),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.chosen).toBe('it');
		expect(calls).toHaveLength(3);
	});

	test('no language report passes the transcript through, marked unenforced', async () => {
		const { calls, run } = recognizer({ auto: heard('hola', null, null) });
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data).toEqual({
			text: 'hola',
			heard: null,
			chosen: null,
			unenforced: 'unreported',
		});
		expect(calls).toEqual([undefined]);
	});

	test('missing or NaN scores fall to the first language listed', async () => {
		const { run } = recognizer({
			auto: heard('x', 'Spanish', null),
			it: heard('it text', 'Italian', Number.NaN),
			en: heard('en text', 'English', null),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.chosen).toBe('it');
		expect(data?.text).toBe('it text');
	});

	test('a scored run beats an unscored one listed earlier', async () => {
		const { run } = recognizer({
			auto: heard('x', 'Spanish', null),
			it: heard('it text', 'Italian', null),
			en: heard('en text', 'English', -2),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.chosen).toBe('en');
	});

	test('one failed forced run leaves the other', async () => {
		const { run } = recognizer({
			auto: heard('x', 'Spanish', -1),
			it: Err('429'),
			en: heard('english', 'English', -0.5),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.chosen).toBe('en');
	});

	test('every forced run failing keeps the unhinted transcript, marked', async () => {
		const { run } = recognizer({
			auto: heard('hola', 'Spanish', -1),
			it: Err('429'),
			en: Err('429'),
		});
		const { data, error } = await transcribeAmong(['it', 'en'], run);
		expect(error).toBeNull();
		expect(data).toEqual({
			text: 'hola',
			heard: 'Spanish',
			chosen: null,
			unenforced: 'reruns-failed',
		});
	});

	test('the unhinted call failing is the error', async () => {
		const { calls, run } = recognizer({ auto: Err('401') });
		const { error } = await transcribeAmong(['it', 'en'], run);
		expect(error).toBe('401');
		expect(calls).toEqual([undefined]);
	});

	test('an empty set is no restriction: one unhinted call', async () => {
		const { calls, run } = recognizer({ auto: heard('hola', 'Spanish', -0.3) });
		const { data } = await transcribeAmong([], run);
		expect(data).toEqual({
			text: 'hola',
			heard: 'Spanish',
			chosen: null,
			unenforced: null,
		});
		expect(calls).toEqual([undefined]);
	});

	test('a single allowed language is forced in one call', async () => {
		const { calls, run } = recognizer({ it: heard('ciao', 'Italian', -0.1) });
		const { data } = await transcribeAmong(['it'], run);
		expect(data).toEqual({
			text: 'ciao',
			heard: 'Italian',
			chosen: 'it',
			unenforced: null,
		});
		expect(calls).toEqual(['it']);
	});

	test('an ISO 639-3 report (ElevenLabs) counts as its language', async () => {
		const { calls, run } = recognizer({
			auto: heard('Ci vediamo.', 'ita', -0.01),
		});
		const { data } = await transcribeAmong(['it', 'en'], run);
		expect(data?.chosen).toBeNull();
		expect(calls).toEqual([undefined]);
	});

	test('unscored: forced runs go in list order and stop at the first success', async () => {
		const { calls, run } = recognizer({
			auto: heard('Brava.', 'is', null),
			it: heard('Brava.', 'it', null),
			en: heard('Brava.', 'en', null),
		});
		const { data } = await transcribeAmong(['it', 'en'], run, {
			scored: false,
		});
		expect(data).toEqual({
			text: 'Brava.',
			heard: 'is',
			chosen: 'it',
			unenforced: null,
		});
		expect(calls).toEqual([undefined, 'it']);
	});

	test('unscored: a failed forced run falls through to the next language', async () => {
		const { calls, run } = recognizer({
			auto: heard('Brava.', 'is', null),
			it: Err('rate limited'),
			en: heard('Brava.', 'en', null),
		});
		const { data } = await transcribeAmong(['it', 'en'], run, {
			scored: false,
		});
		expect(data?.chosen).toBe('en');
		expect(calls).toEqual([undefined, 'it', 'en']);
	});

	test('unscored: every forced run failing keeps the unhinted text', async () => {
		const { run } = recognizer({
			auto: heard('Brava.', 'is', null),
			it: Err('down'),
			en: Err('down'),
		});
		const { data } = await transcribeAmong(['it', 'en'], run, {
			scored: false,
		});
		expect(data).toEqual({
			text: 'Brava.',
			heard: 'is',
			chosen: null,
			unenforced: 'reruns-failed',
		});
	});
});

describe('restrictedLanguages', () => {
	test('keeps order, drops auto, unknown codes and repeats', () => {
		expect(restrictedLanguages(['it', 'auto', 'xx', 'en', 'it'])).toEqual([
			'it',
			'en',
		]);
	});

	test('null and empty mean no restriction', () => {
		expect(restrictedLanguages(null)).toEqual([]);
		expect(restrictedLanguages([])).toEqual([]);
	});
});
