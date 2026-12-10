import { type ProviderConfig, ProviderType } from "@/plugins/api/interfaces";
import { eventbus } from "@/plugins/eventbus";
import { $t } from "@/plugins/i18n";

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
            onConfirm: () => onConfirm(true),
          }
        : undefined,
    onConfirm: async () => {
      await onConfirm(config.type === ProviderType.MUSIC ? false : undefined);
    },
  });
};
