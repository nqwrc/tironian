import { describe, expect, test } from 'bun:test';
import { languageFromReport } from './languages';

describe('languageFromReport', () => {
	test.each([
		['Italian', 'it'],
		['english', 'en'],
		['it', 'it'],
		['EN', 'en'],
		['ita', 'it'],
		['eng', 'en'],
		['spa', 'es'],
		['en-US', 'en'],
		['en_GB', 'en'],
		['pt-BR', 'pt'],
		['iw', 'he'],
	])('%s names %s', (report, code) => {
		expect<string | null>(languageFromReport(report)).toBe(code);
	});

	test.each([
		'',
		'klingon',
		'xx',
		'not a tag',
		'yue',
	])('%p names no supported language', (report) => {
		expect(languageFromReport(report)).toBeNull();
	});

	test('Serbo-Croatian (ElevenLabs "sh") is outside an Italian and English set', () => {
		const code = languageFromReport('sh');
		expect(code === 'it' || code === 'en').toBe(false);
	});
});
