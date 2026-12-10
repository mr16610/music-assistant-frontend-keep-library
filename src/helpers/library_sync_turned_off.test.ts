import { describe, expect, it } from "vitest";
import {
  type ConfigEntry,
  ConfigEntryType,
  MediaType,
} from "@/plugins/api/interfaces";
import {
  librarySyncKey,
  librarySyncTurnedOff,
} from "./library_sync_turned_off";

const entry = function (
  key: string,
  value: boolean | null | undefined,
  defaultValue = true,
): ConfigEntry {
  return {
    key,
    type: ConfigEntryType.BOOLEAN,
    label: key,
    default_value: defaultValue,
    required: false,
    options: [],
    category: "sync_options",
    value,
  } as ConfigEntry;
};

describe("librarySyncKey", () => {
  it("uses the plural config key, also for radio", () => {
    expect(librarySyncKey(MediaType.ARTIST)).toBe("library_sync_artists");
    expect(librarySyncKey(MediaType.RADIO)).toBe("library_sync_radios");
  });
});

describe("librarySyncTurnedOff", () => {
  const stored = {
    library_sync_artists: entry("library_sync_artists", true),
    library_sync_albums: entry("library_sync_albums", null),
    library_sync_tracks: entry("library_sync_tracks", false),
    library_sync_playlists: entry("library_sync_playlists", true),
  };

  it("lists the media types that go from on to off, in settings order", () => {
    expect(
      librarySyncTurnedOff(stored, {
        library_sync_playlists: false,
        library_sync_artists: false,
        library_sync_albums: false,
        library_sync_tracks: false,
      }),
    ).toEqual([MediaType.ARTIST, MediaType.ALBUM, MediaType.PLAYLIST]);
  });

  it("ignores options that stay on, were already off, or are not saved", () => {
    expect(
      librarySyncTurnedOff(stored, {
        library_sync_artists: true,
        library_sync_tracks: false,
      }),
    ).toEqual([]);
  });

  it("treats a reset value as the default", () => {
    expect(
      librarySyncTurnedOff(
        {
          library_sync_artists: entry("library_sync_artists", true, false),
          library_sync_albums: entry("library_sync_albums", true, true),
        },
        { library_sync_artists: null, library_sync_albums: null },
      ),
    ).toEqual([MediaType.ARTIST]);
  });
});
