import { describe, expect, test } from 'bun:test';
import { deepgramListenParams } from './deepgram';
import { meanWordLogprob } from './elevenlabs';

const base = { prompt: '', modelName: 'nova-3' };

describe('deepgramListenParams', () => {
	test('a chosen language is sent as language, and the set is ignored', () => {
		const params = deepgramListenParams({
			...base,
			spokenLanguage: 'it',
			detectAmong: [],
		});
		expect(params.getAll('language')).toEqual(['it']);
		expect(params.has('detect_language')).toBe(false);
	});

	test('auto with no set asks Deepgram to detect, since its default is English', () => {
		const params = deepgramListenParams({
			...base,
			spokenLanguage: 'auto',
			detectAmong: [],
		});
		expect(params.getAll('detect_language')).toEqual(['true']);
		expect(params.has('language')).toBe(false);
	});

	test('auto with a set restricts detection to it in one request', () => {
		const params = deepgramListenParams({
			...base,
			spokenLanguage: 'auto',
			detectAmong: ['it', 'en'],
		});
		expect(params.getAll('detect_language')).toEqual(['it', 'en']);
		expect(params.has('language')).toBe(false);
		expect(params.toString()).toContain(
			'detect_language=it&detect_language=en',
		);
	});

	test('auto with one language is that language', () => {
		const params = deepgramListenParams({
			...base,
			spokenLanguage: 'auto',
			detectAmong: ['it'],
		});
		expect(params.getAll('language')).toEqual(['it']);
		expect(params.has('detect_language')).toBe(false);
	});

	test('the prompt stays a keyterm on Nova-3 alongside detection', () => {
		const params = deepgramListenParams({
			prompt: 'Tironian',
			modelName: 'nova-3',
			spokenLanguage: 'auto',
			detectAmong: ['it', 'en'],
		});
		expect(params.getAll('keyterm')).toEqual(['Tironian']);
	});
});

describe('meanWordLogprob', () => {
	test('averages recognized words only', () => {
		expect(
			meanWordLogprob([
				{ type: 'word', logprob: -0.2 },
				{ type: 'spacing', logprob: -5 },
				{ type: 'word', logprob: -0.4 },
				{ type: 'audio_event', logprob: -9 },
			]),
		).toBeCloseTo(-0.3);
	});

	test('no recognized word is no score', () => {
		expect(meanWordLogprob([])).toBeNull();
		expect(meanWordLogprob([{ type: 'spacing', logprob: 0 }])).toBeNull();
	});
});
