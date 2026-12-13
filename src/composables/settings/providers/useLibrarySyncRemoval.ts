import type { MediaType } from "@/plugins/api/interfaces";
import { api } from "@/plugins/api";
import { eventbus } from "@/plugins/eventbus";
import { $t as t } from "@/plugins/i18n";
import { toast } from "vue-sonner";

/**
 * Asks what happens to the library items of a music source whose library sync
 * is turned off, and removes them when asked to. Turning a sync off stops future
 * syncs, but what earlier syncs added stays unless it is removed. It uses the
 * app's global translations, so a component that is mounted outside a page,
 * such as a dialog of the setup wizard, can use it as well.
 */
export const useLibrarySyncRemoval = function () {
  /**
   * Asks to keep or remove what the source added for the given media types.
   * Cancel calls neither choice.
   */
  const askLibrarySyncRemoval = function (
    name: string,
    mediaTypes: MediaType[],
    onChoice: (removeItems: boolean) => void,
  ): void {
    eventbus.emit("deleteConfirmationDialog", {
      title: t("settings.library_sync_off.title", [name]),
      message: t("settings.library_sync_off.message", [name]),
      items: mediaTypes.map((mediaType) => t(`${mediaType}s`)),
      confirmLabel: t("settings.library_sync_off.remove"),
      alternative: {
        label: t("settings.library_sync_off.keep"),
        onConfirm: () => onChoice(false),
      },
      onConfirm: () => onChoice(true),
    });
  };

  /** Removes what the source added for media types it no longer syncs, and reports how it went. */
  const removeLibraryItems = async function (
    instanceId: string,
    name: string,
    mediaTypes: MediaType[],
  ): Promise<void> {
    try {
      const result = await api.removeProviderLibraryItems(
        instanceId,
        mediaTypes,
      );
      const counts = Object.values(result);
      toast.success(
        t("settings.library_sync_off.removed", {
          name,
          removed: counts.reduce((sum, count) => sum + count.removed, 0),
          kept: counts.reduce((sum, count) => sum + count.kept, 0),
        }),
      );
    } catch (err) {
      toast.error(t("settings.library_sync_off.remove_failed", [name]), {
        description: String(err),
      });
    }
  };

  return { askLibrarySyncRemoval, removeLibraryItems };
};
