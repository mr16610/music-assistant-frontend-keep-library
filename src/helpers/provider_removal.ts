import api from "@/plugins/api";
import {
  type EventMessage,
  EventType,
  type ProviderConfig,
  ProviderType,
} from "@/plugins/api/interfaces";
import { eventbus } from "@/plugins/eventbus";
import { $t } from "@/plugins/i18n";
import { ref } from "vue";

// what the server reports while it copies the playlists of a source whose
// library is kept
type KeepLibraryProgress = {
  playlists_copied: number;
  playlists_total: number;
};

// provider types whose removal takes more with it than the provider itself
const REMOVAL_MESSAGE_KEYS: Partial<Record<ProviderType, string>> = {
  [ProviderType.MUSIC]: "settings.remove_music_source_with_album_retention",
  [ProviderType.PLAYER]: "settings.remove_provider_confirm_player",
};

/**
 * Asks for confirmation before removing a provider, stating what is removed
 * along with it. Removing the associated library requires a second confirmation.
 */
export const confirmProviderRemoval = function (
  config: ProviderConfig,
  name: string,
  onConfirm: (keepLibrary?: boolean) => void | false | Promise<void | false>,
): void {
  const removingText = $t("settings.removing_provider", [name]);
  const progress = ref(removingText);
  // keeping the library first copies the source's saved playlists, which the
  // server reports one by one
  const removeWithProgress = async (keepLibrary?: boolean) => {
    progress.value = removingText;
    const unsubscribe = api.subscribe(
      EventType.PROVIDER_EVENT,
      (evt: EventMessage) => {
        const data = evt.data as KeepLibraryProgress;
        progress.value =
          data.playlists_copied < data.playlists_total
            ? $t("settings.keep_library_copying_playlists", [
                name,
                data.playlists_copied + 1,
                data.playlists_total,
              ])
            : removingText;
      },
      `${config.instance_id}/keep_library`,
    );
    try {
      return await onConfirm(keepLibrary);
    } finally {
      unsubscribe();
    }
  };
  const messageKey =
    REMOVAL_MESSAGE_KEYS[config.type] ?? "settings.remove_provider_confirm";
  eventbus.emit("deleteConfirmationDialog", {
    title:
      config.type === ProviderType.MUSIC
        ? $t("settings.remove_music_source_title", [name])
        : $t("settings.remove_provider"),
    message: $t(messageKey, [name]),
    confirmLabel:
      config.type === ProviderType.MUSIC
        ? $t("settings.remove_associated_library")
        : $t("settings.remove_provider"),
    finalConfirmation:
      config.type === ProviderType.MUSIC
        ? {
            title: $t("settings.remove_music_source_and_library_title", [name]),
            message: $t(
              "settings.remove_music_source_and_library_description",
              [name],
            ),
            confirmLabel: $t("settings.remove_music_source_and_library", [
              name,
            ]),
          }
        : undefined,
    alternative:
      config.type === ProviderType.MUSIC
        ? {
            label: $t("settings.keep_library"),
            onConfirm: () => removeWithProgress(true),
          }
        : undefined,
    progress,
    onConfirm: async () => {
      await removeWithProgress(
        config.type === ProviderType.MUSIC ? false : undefined,
      );
    },
  });
};
