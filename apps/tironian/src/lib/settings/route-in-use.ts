/**
 * What the transcription settings say about a provider that is shown but not in
 * use.
 *
 * Settings shows one provider's setup at a time, and browsing never switches
 * the route (`TranscriptionRuntimeConfig.svelte`). That leaves one trap: on the
 * Local setup a model can be made active while dictation still goes to a cloud
 * provider, and nothing on the page said the model would not run. A person who
 * picked Parakeet and then got a cloud transcription had every reason to blame
 * Parakeet. So the notice names the route actually in use, with its model, and
 * on Local says outright that the model below does not run until they switch.
 *
 * Pure: the component reads settings and the host's active model and passes
 * plain values in.
 */
import { m } from '../paraglide/messages';
import {
	type KeyProviderId,
	PROVIDERS,
	type TranscriptionServiceId,
} from '../services/transcription/providers';

/** The settings keys that hold a key provider's model choice. */
type ModelSettingKey = (typeof PROVIDERS)[KeyProviderId]['modelSettingKey'];

/**
 * The model the route in use will run, or null when the app does not know it:
 * a key provider's model setting, Speaches' model id, or the host's active
 * local model.
 */
export function routeModel(
	service: TranscriptionServiceId,
	read: {
		setting: (key: ModelSettingKey) => string;
		deviceConfig: (key: 'providers.speaches.modelId') => string;
		localModelName: string | null;
	},
): string | null {
	const provider = PROVIDERS[service];
	switch (provider.access) {
		case 'key':
			return read.setting(provider.modelSettingKey) || null;
		case 'endpoint':
			return read.deviceConfig(provider.modelIdConfigKey) || null;
		case 'onDevice':
			return read.localModelName;
	}
}

/** "Groq (whisper-large-v3)", or the label alone when the model is unknown. */
export function routeLabel(
	service: TranscriptionServiceId,
	model: string | null,
): string {
	const { label } = PROVIDERS[service];
	return model ? `${label} (${model})` : label;
}

/**
 * The notice above a shown provider's setup: null when it is the route in use,
 * otherwise a sentence naming the route that is, and whether the "Use" button
 * can switch to the shown one yet.
 */
export function shownRouteNotice({
	shown,
	active,
	activeModel,
	shownConfigured,
}: {
	shown: TranscriptionServiceId;
	active: TranscriptionServiceId;
	activeModel: string | null;
	shownConfigured: boolean;
}): { message: string; canSwitch: boolean } | null {
	if (shown === active) return null;
	const route = routeLabel(active, activeModel);
	if (!shownConfigured) {
		return {
			message: m.transcription_runtime_config_finish_setup_to_use({ route }),
			canSwitch: false,
		};
	}
	return {
		message:
			PROVIDERS[shown].access === 'onDevice'
				? m.transcription_runtime_config_local_not_in_use({ route })
				: m.transcription_runtime_config_not_in_use({ route }),
		canSwitch: true,
	};
}
