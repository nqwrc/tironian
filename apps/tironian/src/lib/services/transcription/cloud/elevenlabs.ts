import { ElevenLabsClient } from 'elevenlabs';
import {
	defineErrors,
	extractErrorMessage,
	type InferErrors,
} from 'wellcrafted/error';
import { type Result, tryAsync } from 'wellcrafted/result';
import { m } from '../../../paraglide/messages';

const MAX_FILE_SIZE_MB = 1000 as const;

export const ElevenLabsError = defineErrors({
	MissingApiKey: () => ({
		message: m.elevenlabs_elevenlabs_api_key_is_required(),
	}),
	FileTooLarge: ({ sizeMb, maxMb }: { sizeMb: number; maxMb: number }) => ({
		message: `File size ${sizeMb.toFixed(1)}MB exceeds ${maxMb}MB limit`,
		sizeMb,
		maxMb,
	}),
	Unexpected: ({ cause }: { cause: unknown }) => ({
		message: extractErrorMessage(cause),
		cause,
	}),
});
export type ElevenLabsError = InferErrors<typeof ElevenLabsError>;

/** A transcript with the language Scribe reports and a confidence score. */
export type ElevenLabsTranscript = {
	text: string;
	/** ISO 639-3 as Scribe sends it (`ita`, `eng`); null when absent. */
	language: string | null;
	/** Mean logprob of the recognized words; null when no word was recognized. */
	score: number | null;
};

/**
 * The mean logprob over recognized words, skipping the spacing and audio-event
 * entries Scribe interleaves with them. Higher is more confident, so two runs
 * of one clip forced to different languages can be compared on it.
 */
export function meanWordLogprob(
	words: readonly { type: string; logprob: number }[],
): number | null {
	const spoken = words.filter((word) => word.type === 'word');
	if (spoken.length === 0) return null;
	return spoken.reduce((sum, word) => sum + word.logprob, 0) / spoken.length;
}

export const ElevenLabsTranscriptionServiceLive = {
	transcribe: async (
		audioBlob: Blob,
		options: {
			prompt: string;
			spokenLanguage: string;
			apiKey: string;
			modelName: string;
		},
	): Promise<Result<ElevenLabsTranscript, ElevenLabsError>> => {
		if (!options.apiKey) return ElevenLabsError.MissingApiKey();

		const sizeMb = audioBlob.size / (1024 * 1024);
		if (sizeMb > MAX_FILE_SIZE_MB) {
			return ElevenLabsError.FileTooLarge({
				sizeMb,
				maxMb: MAX_FILE_SIZE_MB,
			});
		}

		const client = new ElevenLabsClient({ apiKey: options.apiKey });

		return tryAsync({
			try: async () => {
				const transcription = await client.speechToText.convert({
					file: audioBlob,
					model_id: options.modelName,
					language_code:
						options.spokenLanguage !== 'auto'
							? options.spokenLanguage
							: undefined,
					tag_audio_events: false,
					diarize: true,
				});
				return {
					text: transcription.text.trim(),
					language: transcription.language_code || null,
					score: meanWordLogprob(transcription.words ?? []),
				};
			},
			catch: (error) => ElevenLabsError.Unexpected({ cause: error }),
		});
	},
};
