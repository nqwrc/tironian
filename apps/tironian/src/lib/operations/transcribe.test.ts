/**
 * `transcribeAudio` is the one boundary where recognizer text enters the app.
 * These lock down that every route's text passes the recognizer-output guard
 * there: special tokens are stripped, and a degenerate answer comes back as a
 * failed transcription (so the row is marked failed and retryable, and Polish
 * and delivery never run), on the upload route and the on-device route alike.
 */
import { beforeEach, expect, mock, test } from 'bun:test';
import { generateBlobId } from '@tironian/blobs';
import { Ok } from 'wellcrafted/result';

// `$lib` has no runtime resolution under `bun test`, so each runtime import of
// the module under test is mapped to its real module or a fake.
for (const [specifier, path] of [
	['$lib/constants/languages', '../constants/languages.js'],
	['$lib/operations/auto-language', './auto-language.js'],
	['$lib/operations/cursor-context-core', './cursor-context-core.js'],
	['$lib/operations/recognizer-output', './recognizer-output.js'],
	['$lib/operations/recognizer-prompt', './recognizer-prompt.js'],
	['$lib/operations/transcription-deadline', './transcription-deadline.js'],
	['$lib/operations/transcription-history', './transcription-history.js'],
	[
		'$lib/services/transcription/providers',
		'../services/transcription/providers.js',
	],
] as const) {
	const real = await import(path);
	mock.module(specifier, () => real);
}
for (const cloud of ['deepgram', 'elevenlabs', 'mistral']) {
	mock.module(`$lib/services/transcription/cloud/${cloud}`, () => ({
		DeepgramTranscriptionServiceLive: {},
		ElevenLabsTranscriptionServiceLive: {},
		MistralTranscriptionServiceLive: {},
	}));
}
mock.module('#platform/base-path', () => ({ DICTATION_BASE_PATHNAME: '' }));

let recognized = '';
const settings: Record<string, unknown> = {};

const wireTranscribe = mock(async (..._args: unknown[]) => Ok(recognized));
// `mock.module` is process-global, so a fake of a resolvable module that drops
// an export breaks every later test file importing it. These two start from
// the real module and replace only what this file controls.
const realClient = await import('@tironian/client');
mock.module('@tironian/client', () => ({
	...realClient,
	resolveConnection: () => ({}),
	transcribe: wireTranscribe,
	transcribeWithLanguage: mock(),
}));
mock.module('@tironian/recorder', () => ({
	containsSpeech: async () => true,
}));
const realHttp = await import('#platform/http');
mock.module('#platform/http', () => ({ ...realHttp, customFetch: fetch }));
const transcribeRecording = mock(async (..._args: unknown[]) =>
	Ok({
		outcome: 'transcribed',
		text: recognized,
		modelId: 'parakeet-tdt-0.6b-v3',
		applied: {},
	}),
);
mock.module('#platform/tauri', () => ({
	tauri: {
		transcription: {
			encodeRecordingForUpload: async () =>
				Ok(new Uint8Array([0x4f, 0x67, 0x67, 0x53])),
			transcribeRecording,
			prewarmModel: () => {},
		},
	},
}));
mock.module('$lib/operations/analytics', () => ({
	logAnalyticsEvent: async () => {},
}));
mock.module('$lib/services', () => ({
	services: {
		blobs: {
			local: { get: async () => Ok(new Blob([new Uint8Array(16)])) },
		},
	},
}));
mock.module('$lib/settings/transcription-validation', () => ({
	getTranscriptionPreflightBlocker: () => null,
}));
mock.module('$lib/state/device-config.svelte', () => ({
	deviceConfig: { get: () => '' },
}));
mock.module('$lib/state/secrets.svelte', () => ({
	secrets: { get: () => ({ status: 'available', value: 'test-key' }) },
}));
mock.module('$lib/operations/effective-dictionary', () => ({
	effectiveDictionary: () => [],
}));
mock.module('$lib/report', () => ({
	report: { info: mock(), warning: mock(), error: mock() },
}));

const { transcribeAudio } = await import('./transcribe');

const app = {
	settings: { get: (key: string) => settings[key] },
} as unknown as Parameters<typeof transcribeAudio>[0];

const FLOOD = `${'<|it|>'.repeat(60)} la di <|zh|> mi <|ja|> to <|en|>`;

beforeEach(() => {
	Object.assign(settings, {
		transcriptionService: 'Groq',
		transcriptionGroqModel: 'whisper-large-v3',
		transcriptionLanguage: 'auto',
		transcriptionAutoLanguages: null,
		transcriptionPrompt: '',
	});
	wireTranscribe.mockClear();
	transcribeRecording.mockClear();
});

function run() {
	return transcribeAudio(app, generateBlobId(), { deadline: 'batch' });
}

test('the upload route strips special tokens from the text it returns', async () => {
	recognized = '<|it|> Mi interessa che torni il dissipatore.';
	const { data, error } = await run();
	expect(error).toBeNull();
	expect(data).toBe('Mi interessa che torni il dissipatore.');
	expect(wireTranscribe).toHaveBeenCalledTimes(1);
});

test('the upload route refuses a token flood as a failed transcription', async () => {
	recognized = FLOOD;
	const { data, error } = await run();
	expect(data).toBeNull();
	expect(error).toMatchObject({
		name: 'RecognizerOutputWasNoise',
		service: 'Groq',
		reason: 'special-tokens',
	});
	// Fixed copy: none of the recognized text reaches the message.
	expect(error?.message).not.toContain('<|');
	expect(error?.message).not.toContain(' mi ');
});

test('the upload route refuses a phrase loop', async () => {
	recognized = Array(8).fill('Sposta la riunione a domani.').join(' ');
	const { error } = await run();
	expect(error).toMatchObject({
		name: 'RecognizerOutputWasNoise',
		reason: 'repetition',
	});
});

test('the on-device route passes the same guard', async () => {
	settings.transcriptionService = 'local';
	recognized = FLOOD;
	const refused = await run();
	expect(transcribeRecording).toHaveBeenCalledTimes(1);
	expect(refused.error).toMatchObject({
		name: 'RecognizerOutputWasNoise',
		service: 'local',
	});

	recognized = 'Ciao<|endoftext|>';
	const clean = await run();
	expect(clean.data).toBe('Ciao');
});
