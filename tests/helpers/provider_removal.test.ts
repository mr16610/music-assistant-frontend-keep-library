import { confirmProviderRemoval } from "@/helpers/provider_removal";
import { EventType, ProviderType } from "@/plugins/api/interfaces";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { providerConfig } from "../fixtures/providerConfig";

const { eventbusMock, apiMock } = vi.hoisted(() => ({
  eventbusMock: {
    emit: vi.fn(),
  },
  apiMock: {
    subscribe: vi.fn(),
  },
}));

vi.mock("@/plugins/api", () => ({
  default: apiMock,
}));

vi.mock("@/plugins/eventbus", () => ({
  eventbus: eventbusMock,
}));

// returns the key and its arguments, so both are assertable from the payload
vi.mock("@/plugins/i18n", () => ({
  $t: (key: string, args?: string[]) =>
    args ? `${key}:${args.join(",")}` : key,
}));

function emittedPayload() {
  const call = eventbusMock.emit.mock.calls.find(
    ([event]) => event === "deleteConfirmationDialog",
  );
  if (!call) throw new Error("deleteConfirmationDialog was not emitted");
  return call[1];
}

describe("confirmProviderRemoval", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiMock.subscribe.mockReturnValue(vi.fn());
  });

  it("offers to keep the library and supplies a separate removal confirmation", () => {
    const onConfirm = vi.fn();
    confirmProviderRemoval(
      providerConfig({ type: ProviderType.MUSIC }),
      "My Spotify",
      onConfirm,
    );

    expect(emittedPayload()).toMatchObject({
      title: "settings.remove_music_source_title:My Spotify",
      message: "settings.remove_music_source_with_album_retention:My Spotify",
      confirmLabel: "settings.remove_associated_library",
      finalConfirmation: {
        title: "settings.remove_music_source_and_library_title:My Spotify",
        message:
          "settings.remove_music_source_and_library_description:My Spotify",
        confirmLabel: "settings.remove_music_source_and_library:My Spotify",
      },
    });
    const payload = emittedPayload();
    expect(payload.acknowledgement).toBeUndefined();
    payload.alternative?.onConfirm();
    expect(onConfirm).toHaveBeenLastCalledWith(true);
    payload.onConfirm();
    expect(onConfirm).toHaveBeenLastCalledWith(false);
  });

  it("warns that a player provider takes its players along", () => {
    confirmProviderRemoval(
      providerConfig({ type: ProviderType.PLAYER }),
      "Sonos",
      vi.fn(),
    );

    const payload = emittedPayload();
    expect(payload.message).toBe(
      "settings.remove_provider_confirm_player:Sonos",
    );
    expect(payload.acknowledgement).toBeUndefined();
  });

  it.each([ProviderType.METADATA, ProviderType.PLUGIN])(
    "uses the generic message for a %s provider",
    (type) => {
      confirmProviderRemoval(providerConfig({ type }), "Other", vi.fn());

      const payload = emittedPayload();
      expect(payload.message).toBe("settings.remove_provider_confirm:Other");
      expect(payload.acknowledgement).toBeUndefined();
    },
  );

  it("hands the confirm callback to the dialog", () => {
    const onConfirm = vi.fn();

    confirmProviderRemoval(
      providerConfig({ type: ProviderType.PLAYER }),
      "Sonos",
      onConfirm,
    );

    emittedPayload().onConfirm();
    expect(onConfirm).toHaveBeenCalledWith(undefined);
  });

  it("reports the playlists being copied while the library is kept", async () => {
    const unsubscribe = vi.fn();
    let report: ((evt: { data: unknown }) => void) | undefined;
    apiMock.subscribe.mockImplementation((_event, callback) => {
      report = callback;
      return unsubscribe;
    });
    let finishRemoval: () => void = () => {};
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => (finishRemoval = resolve)),
    );
    confirmProviderRemoval(
      providerConfig({ type: ProviderType.MUSIC, instance_id: "spotify--abc" }),
      "Spotify",
      onConfirm,
    );
    const payload = emittedPayload();
    expect(payload.progress.value).toBe("settings.removing_provider:Spotify");

    const removal = payload.alternative?.onConfirm();
    expect(apiMock.subscribe).toHaveBeenCalledWith(
      EventType.PROVIDER_EVENT,
      expect.any(Function),
      "spotify--abc/keep_library",
    );
    report?.({ data: { playlists_copied: 2, playlists_total: 23 } });
    expect(payload.progress.value).toBe(
      "settings.keep_library_copying_playlists:Spotify,3,23",
    );
    report?.({ data: { playlists_copied: 23, playlists_total: 23 } });
    expect(payload.progress.value).toBe("settings.removing_provider:Spotify");

    expect(unsubscribe).not.toHaveBeenCalled();
    finishRemoval();
    await removal;
    expect(unsubscribe).toHaveBeenCalledOnce();
  });

  it("stops listening when the removal fails", async () => {
    const unsubscribe = vi.fn();
    apiMock.subscribe.mockReturnValue(unsubscribe);
    confirmProviderRemoval(
      providerConfig({ type: ProviderType.MUSIC }),
      "Spotify",
      vi.fn().mockRejectedValue(new Error("rate limited")),
    );

    await expect(emittedPayload().alternative?.onConfirm()).rejects.toThrow(
      "rate limited",
    );
    expect(unsubscribe).toHaveBeenCalledOnce();
  });
});
