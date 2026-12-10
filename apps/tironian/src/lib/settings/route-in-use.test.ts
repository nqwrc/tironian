/**
 * The notice above a shown provider that is not the route in use. The case it
 * exists for: Local browsed with a model made active while dictation goes to
 * Groq, where the page used to say only "Set up, not in use." beside a model
 * badged "Active".
 */
import { describe, expect, test } from 'bun:test';
import { routeLabel, routeModel, shownRouteNotice } from './route-in-use';

describe('shownRouteNotice', () => {
	test('says nothing about the route in use', () => {
		expect(
			shownRouteNotice({
				shown: 'local',
				active: 'local',
				activeModel: 'Parakeet TDT 0.6B v3',
				shownConfigured: true,
			}),
		).toBeNull();
	});

	test('on Local, names the cloud route in use and says the model does not run', () => {
		const notice = shownRouteNotice({
			shown: 'local',
			active: 'Groq',
			activeModel: 'whisper-large-v3',
			shownConfigured: true,
		});
		expect(notice).toEqual({
			message:
				'Not in use. Dictation goes to Groq (whisper-large-v3), so the local model below does not run until you switch.',
			canSwitch: true,
		});
	});

	test('on another cloud provider, names the route in use', () => {
		expect(
			shownRouteNotice({
				shown: 'OpenAI',
				active: 'local',
				activeModel: 'Whisper Small',
				shownConfigured: true,
			}),
		).toEqual({
			message: 'Not in use. Dictation goes to Local (Whisper Small).',
			canSwitch: true,
		});
	});

	test('an unconfigured provider names the route in use and cannot be switched to', () => {
		expect(
			shownRouteNotice({
				shown: 'Deepgram',
				active: 'Groq',
				activeModel: null,
				shownConfigured: false,
			}),
		).toEqual({
			message:
				'Not in use. Dictation goes to Groq. Finish the setup below to switch.',
			canSwitch: false,
		});
	});
});

describe('routeModel', () => {
	const read = {
		setting: (key: string) =>
			key === 'transcriptionGroqModel' ? 'whisper-large-v3' : '',
		deviceConfig: () => 'Systran/faster-distil-whisper-small.en',
		localModelName: 'Parakeet TDT 0.6B v3',
	};

	test('reads each kind of route from where it keeps its model', () => {
		expect(routeModel('Groq', read)).toBe('whisper-large-v3');
		expect(routeModel('speaches', read)).toBe(
			'Systran/faster-distil-whisper-small.en',
		);
		expect(routeModel('local', read)).toBe('Parakeet TDT 0.6B v3');
	});

	test('an unset model is unknown, not an empty name', () => {
		expect(routeModel('OpenAI', read)).toBeNull();
		expect(routeModel('local', { ...read, localModelName: null })).toBeNull();
	});
});

test('routeLabel names the model only when it is known', () => {
	expect(routeLabel('Groq', 'whisper-large-v3')).toBe(
		'Groq (whisper-large-v3)',
	);
	expect(routeLabel('Mistral', null)).toBe('Mistral AI');
});
