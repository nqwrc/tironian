/**
 * The check recognizer text passes before it enters the app: special tokens
 * are stripped, and a token flood or a decoder loop is refused rather than
 * handed to Polish. The negatives matter as much as the positives: a refused
 * dictation that was fine is a real cost.
 */
import { describe, expect, test } from 'bun:test';
import { readRecognizerOutput, stripSpecialTokens } from './recognizer-output';

describe('stripSpecialTokens', () => {
	test('removes language and control tokens and the space around them', () => {
		expect(stripSpecialTokens('<|it|> Ciao, come stai?')).toBe(
			'Ciao, come stai?',
		);
		expect(stripSpecialTokens('Hello <|en|> world<|endoftext|>')).toBe(
			'Hello world',
		);
		expect(stripSpecialTokens('<|0.00|>Testo<|2.40|>')).toBe('Testo');
	});

	test('returns text with no token unchanged, newlines and spacing included', () => {
		const text = 'Prima riga.\n\n  Seconda   riga.';
		expect(stripSpecialTokens(text)).toBe(text);
	});

	test('leaves ordinary angle brackets alone', () => {
		expect(stripSpecialTokens('Use a <b> tag, or a | pipe.')).toBe(
			'Use a <b> tag, or a | pipe.',
		);
		expect(stripSpecialTokens('x <| y |> z')).toBe('x <| y |> z');
	});
});

describe('readRecognizerOutput', () => {
	test('ordinary text passes through unchanged', () => {
		expect(readRecognizerOutput('Run the tests, then press enter.')).toEqual({
			kind: 'text',
			text: 'Run the tests, then press enter.',
		});
	});

	test('a single stray token is stripped, not refused', () => {
		expect(readRecognizerOutput('<|it|> Mi interessa il dissipatore.')).toEqual(
			{ kind: 'text', text: 'Mi interessa il dissipatore.' },
		);
	});

	test("a short utterance that leaks the decoder's wrapper or timestamps is delivered", () => {
		expect(
			readRecognizerOutput(
				'<|startoftranscript|><|it|><|transcribe|><|notimestamps|> Sì, va bene.<|endoftext|>',
			),
		).toEqual({ kind: 'text', text: 'Sì, va bene.' });
		expect(
			readRecognizerOutput('<|0.00|> Va bene.<|1.20|><|endoftext|>'),
		).toEqual({ kind: 'text', text: 'Va bene.' });
	});

	test('tokens between segments of real speech are stripped, not refused', () => {
		expect(
			readRecognizerOutput(
				'<|it|> Domani porto il pacco in posta. <|it|> Poi passo in banca. <|it|> Ci vediamo alle sei.',
			),
		).toEqual({
			kind: 'text',
			text: 'Domani porto il pacco in posta. Poi passo in banca. Ci vediamo alle sei.',
		});
	});

	test('only tokens and no words is empty text, the "nothing said" answer', () => {
		expect(readRecognizerOutput('<|it|><|it|>')).toEqual({
			kind: 'text',
			text: '',
		});
		expect(readRecognizerOutput('<|it|>'.repeat(40))).toEqual({
			kind: 'text',
			text: '',
		});
	});

	test('a token flood with a few word fragments is refused', () => {
		// Shape of the stored failure: many language tokens, mixed languages,
		// and a dozen fragments between them.
		const fragments = [
			'la',
			'di',
			'mi',
			'to',
			'so',
			'il',
			'no',
			'un',
			'do',
			'and',
			'ma',
			'ok',
		];
		const raw =
			'<|it|>'.repeat(140) +
			fragments.map((word) => `<|it|> ${word}`).join(' ') +
			'<|zh|><|ja|><|en|>';
		const result = readRecognizerOutput(raw);
		expect(result).toEqual({
			kind: 'degenerate',
			reason: 'special-tokens',
			specialTokens: 155,
			words: 12,
		});
	});

	test('a phrase loop is refused', () => {
		const raw = Array(8).fill('Sposta la riunione a domani.').join(' ');
		expect(readRecognizerOutput(raw)).toMatchObject({
			kind: 'degenerate',
			reason: 'repetition',
			words: 40,
		});
	});

	test('a loop after a short real opening is still refused', () => {
		const raw = `Allora, dicevo. ${Array(6).fill('grazie per la visione').join(' ')}`;
		expect(readRecognizerOutput(raw)).toMatchObject({
			kind: 'degenerate',
			reason: 'repetition',
		});
	});

	test('ordinary repetition passes', () => {
		for (const raw of [
			'Grazie grazie grazie!',
			'No no no no no, non così.',
			'Va bene, va bene, va bene.',
			'Molto molto molto molto bello.',
		]) {
			expect(readRecognizerOutput(raw)).toEqual({ kind: 'text', text: raw });
		}
	});

	test('a short loop at the tail of a long dictation passes', () => {
		const opening =
			'Ho guardato il preventivo che mi hai mandato ieri sera e direi che i numeri tornano, ' +
			'ma vorrei capire meglio la voce sulla manodopera, perché mi sembra alta rispetto ' +
			'al lavoro dell anno scorso e non vedo il dettaglio delle ore.';
		const raw = `${opening} ${Array(4).fill('fammi sapere').join(' ')}`;
		expect(readRecognizerOutput(raw)).toEqual({ kind: 'text', text: raw });
	});

	test('CJK without spaces counts as many words, so a stray token is not a flood', () => {
		const raw =
			'<|zh|>我们明天早上九点在公司门口见面<|zh|>然后一起去开会<|zh|>';
		expect(readRecognizerOutput(raw)).toEqual({
			kind: 'text',
			text: '我们明天早上九点在公司门口见面 然后一起去开会',
		});
	});

	test('one word repeated nine times passes; its bar is ten', () => {
		const raw = Array(9).fill('okay').join(' ');
		expect(readRecognizerOutput(raw)).toEqual({ kind: 'text', text: raw });
	});

	test('a single word repeated many times is refused', () => {
		expect(
			readRecognizerOutput(Array(12).fill('Okay.').join(' ')),
		).toMatchObject({ kind: 'degenerate', reason: 'repetition' });
	});
});
