import {
  type ConfigEntry,
  type ConfigValueType,
  MediaType,
} from "@/plugins/api/interfaces";

// media types a music source can sync into the library, in the order its settings list them
export const LIBRARY_SYNC_MEDIA_TYPES: readonly MediaType[] = [
  MediaType.ARTIST,
  MediaType.ALBUM,
  MediaType.TRACK,
  MediaType.PLAYLIST,
  MediaType.PODCAST,
  MediaType.RADIO,
  MediaType.AUDIOBOOK,
];

/** The config key of the option that syncs a media type into the library. */
export const librarySyncKey = function (mediaType: MediaType): string {
  return `library_sync_${mediaType}s`;
};

/**
 * The media types whose library sync a save turns off: on in the stored config,
 * off in the values about to be saved. A reset value (null) counts as the default.
 */
export const librarySyncTurnedOff = function (
  stored: Record<string, ConfigEntry>,
  submitted: Record<string, ConfigValueType>,
): MediaType[] {
  return LIBRARY_SYNC_MEDIA_TYPES.filter((mediaType) => {
    const key = librarySyncKey(mediaType);
    const entry = stored[key];
    if (!entry || !(key in submitted)) return false;
    const wasOn = Boolean(entry.value ?? entry.default_value);
    const staysOn = Boolean(submitted[key] ?? entry.default_value);
    return wasOn && !staysOn;
  });
};
