/**
 * Supported languages for transcription
 * Pulled from OpenAI Website: https://platform.openai.com/docs/guides/speech-to-text/supported-languages
 */

import { Ok, trySync } from 'wellcrafted/result';

export const SUPPORTED_LANGUAGES = [
	'auto',
	'af',
	'ar',
	'hy',
	'az',
	'be',
	'bs',
	'bg',
	'ca',
	'zh',
	'hr',
	'cs',
	'da',
	'nl',
	'en',
	'et',
	'fi',
	'fr',
	'gl',
	'de',
	'el',
	'he',
	'hi',
	'hu',
	'is',
	'id',
	'it',
	'ja',
	'kn',
	'kk',
	'ko',
	'lv',
	'lt',
	'mk',
	'ms',
	'mr',
	'mi',
	'ne',
	'no',
	'fa',
	'pl',
	'pt',
	'ro',
	'ru',
	'sr',
	'sk',
	'sl',
	'es',
	'sw',
	'sv',
	'tl',
	'ta',
	'th',
	'tr',
	'uk',
	'ur',
	'vi',
	'cy',
] as const;

export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

/**
 * Narrow a stored language code to one this release supports.
 *
 * The workspace stores `transcriptionLanguage` as a plain string on purpose: a
 * hand-written union of 58 languages there would drift from this const, and
 * drift means the workspace refusing a write the UI offered. So the check lives
 * here, at the one boundary where a stored code becomes a provider argument.
 */
export function isSupportedLanguage(value: string): value is SupportedLanguage {
	return (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

/**
 * The supported code a recognizer's language report names, or null.
 *
 * Recognizers disagree on the spelling. Whisper servers send an English name in
 * any case (`italian`, `Italian`), ElevenLabs an ISO 639-3 code (`ita`),
 * Deepgram a BCP-47 tag (`en-US`), others the ISO 639-1 code. All of them
 * resolve here: a name matches a label, and a code is canonicalized
 * (`ita` to `it`, `en-US` to `en`) before its language subtag is compared. A
 * report this release does not know (a language outside the list, or a
 * spelling nothing matches) is null, which a caller must read as "some
 * language other than the ones I can name", not as "no report".
 */
export function languageFromReport(
	report: string,
): Exclude<SupportedLanguage, 'auto'> | null {
	const wanted = report.trim().toLowerCase();
	const wantedSubtag = languageSubtag(wanted);
	for (const code of SUPPORTED_LANGUAGES) {
		if (code === 'auto') continue;
		if (
			code === wanted ||
			SUPPORTED_LANGUAGES_TO_LABEL[code].toLowerCase() === wanted ||
			(wantedSubtag !== null && wantedSubtag === languageSubtag(code))
		)
			return code;
	}
	return null;
}

/**
 * The canonical language subtag of a code or tag, or null when it is not a
 * well-formed language tag (a name such as `italian` is one, and canonicalizes
 * to itself, which then matches no supported code).
 */
function languageSubtag(tag: string): string | null {
	const { data } = trySync({
		try: () =>
			Intl.getCanonicalLocales(tag.replaceAll('_', '-'))[0]?.split('-')[0] ??
			null,
		catch: () => Ok(null),
	});
	return data;
}

const SUPPORTED_LANGUAGES_TO_LABEL = {
	auto: 'Auto',
	af: 'Afrikaans',
	ar: 'Arabic',
	hy: 'Armenian',
	az: 'Azerbaijani',
	be: 'Belarusian',
	bs: 'Bosnian',
	bg: 'Bulgarian',
	ca: 'Catalan',
	zh: 'Chinese',
	hr: 'Croatian',
	cs: 'Czech',
	da: 'Danish',
	nl: 'Dutch',
	en: 'English',
	et: 'Estonian',
	fi: 'Finnish',
	fr: 'French',
	gl: 'Galician',
	de: 'German',
	el: 'Greek',
	he: 'Hebrew',
	hi: 'Hindi',
	hu: 'Hungarian',
	is: 'Icelandic',
	id: 'Indonesian',
	it: 'Italian',
	ja: 'Japanese',
	kn: 'Kannada',
	kk: 'Kazakh',
	ko: 'Korean',
	lv: 'Latvian',
	lt: 'Lithuanian',
	mk: 'Macedonian',
	ms: 'Malay',
	mr: 'Marathi',
	mi: 'Maori',
	ne: 'Nepali',
	no: 'Norwegian',
	fa: 'Persian',
	pl: 'Polish',
	pt: 'Portuguese',
	ro: 'Romanian',
	ru: 'Russian',
	sr: 'Serbian',
	sk: 'Slovak',
	sl: 'Slovenian',
	es: 'Spanish',
	sw: 'Swahili',
	sv: 'Swedish',
	tl: 'Tagalog',
	ta: 'Tamil',
	th: 'Thai',
	tr: 'Turkish',
	uk: 'Ukrainian',
	ur: 'Urdu',
	vi: 'Vietnamese',
	cy: 'Welsh',
} as const satisfies Record<SupportedLanguage, string>;

export const SUPPORTED_LANGUAGES_OPTIONS = SUPPORTED_LANGUAGES.map(
	(lang) =>
		({ label: SUPPORTED_LANGUAGES_TO_LABEL[lang], value: lang }) as const,
);
