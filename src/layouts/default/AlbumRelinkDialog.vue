<template>
  <Dialog :key="dialogKey" :open="open" @update:open="setOpen">
    <DialogContent :show-close-button="!saving">
      <DialogHeader>
        <DialogTitle>
          {{ $t(reviewing ? "album_relink.review" : "album_relink.undo") }}
        </DialogTitle>
        <DialogDescription>
          {{
            $t(
              reviewing
                ? "album_relink.review_description"
                : "album_relink.undo_description",
              { album: request?.albumName },
            )
          }}
        </DialogDescription>
      </DialogHeader>
      <div class="max-h-[55dvh] space-y-3 overflow-y-auto">
        <p v-if="loading" role="status">{{ $t("album_relink.loading") }}</p>
        <div v-else-if="loadFailed" class="space-y-2">
          <p role="alert">{{ $t("album_relink.load_failed") }}</p>
          <Button variant="outline" @click="load">
            {{ $t("album_relink.retry") }}
          </Button>
        </div>
        <template v-else-if="reviewing">
          <ul v-if="candidates.length" class="space-y-2">
            <li
              v-for="candidate in candidates"
              :key="
                JSON.stringify([candidate.provider_instance, candidate.item_id])
              "
              class="space-y-2 rounded-md border p-3 break-words"
            >
              <div>
                <p class="font-medium">{{ candidate.name }}</p>
                <p class="text-sm text-muted-foreground">
                  {{
                    [
                      candidate.artists.join(", "),
                      candidate.version,
                      candidate.year,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  }}
                </p>
                <p class="text-sm">
                  {{ candidate.provider_name }} ·
                  {{ $t(`album_relink.${candidate.evidence}`) }}
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  :disabled="saving"
                  @click="review(candidate, true)"
                >
                  {{ $t("album_relink.confirm") }}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  :disabled="saving"
                  @click="review(candidate, false)"
                >
                  {{ $t("album_relink.reject") }}
                </Button>
              </div>
            </li>
          </ul>
          <p v-if="searching.length" role="status">
            {{
              $t("album_relink.searching", {
                providers: providerNames(searching),
              })
            }}
          </p>
          <p v-else-if="!candidates.length && !failed.length" role="status">
            {{ $t("album_relink.no_candidates") }}
          </p>
          <div v-if="failed.length && !searching.length" class="space-y-2">
            <p role="alert">
              {{
                $t("album_relink.provider_failed", {
                  providers: providerNames(failed),
                })
              }}
            </p>
            <Button variant="outline" :disabled="saving" @click="retryFailed">
              {{ $t("album_relink.retry") }}
            </Button>
          </div>
        </template>
        <template v-else>
          <p v-if="!operations.length" role="status">
            {{ $t("album_relink.no_history") }}
          </p>
          <ul v-else class="space-y-2">
            <li
              v-for="operation in operations"
              :key="operation.id"
              class="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
            >
              <div class="min-w-0 break-words">
                <p class="font-medium">{{ providerName(operation) }}</p>
                <p class="text-sm text-muted-foreground">
                  {{
                    dateTime.format(
                      new Date(operation.timestamp_created * 1000),
                    )
                  }}
                  · {{ operation.provider_item_id }}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                :disabled="saving"
                @click="undo(operation.id)"
              >
                {{ $t("album_relink.undo") }}
              </Button>
            </li>
          </ul>
        </template>
      </div>
      <DialogFooter>
        <Button variant="outline" :disabled="saving" @click="setOpen(false)">
          {{ $t("close") }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  api,
  type AlbumMatchCandidate,
  type AlbumMatchCandidateProvider,
  type AlbumRelinkOperation,
} from "@/plugins/api";
import { eventbus, type AlbumRelinkDialogEvent } from "@/plugins/eventbus";
import { computed, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { toast } from "vue-sonner";

const { locale, t } = useI18n();
const open = ref(false);
const dialogKey = ref(0);
const request = shallowRef<AlbumRelinkDialogEvent>();
const reviewing = computed(() => request.value?.mode === "candidates");
const loading = ref(false);
const loadFailed = ref(false);
const saving = ref(false);
const candidates = ref<AlbumMatchCandidate[]>([]);
// providers still being searched, and those whose search failed
const searching = ref<AlbumMatchCandidateProvider[]>([]);
const failed = ref<AlbumMatchCandidateProvider[]>([]);
const operations = ref<AlbumRelinkOperation[]>([]);
const dateTime = computed(
  () =>
    new Intl.DateTimeFormat(locale.value, {
      dateStyle: "medium",
      timeStyle: "short",
    }),
);

function providerName(operation: AlbumRelinkOperation) {
  return (
    api.getProvider(operation.provider_instance)?.name ??
    operation.provider_instance
  );
}

function providerNames(providers: AlbumMatchCandidateProvider[]) {
  return providers.map((provider) => provider.provider_name).join(", ");
}

function addCandidates(results: AlbumMatchCandidate[]) {
  const known = new Set(
    candidates.value.map((entry) =>
      JSON.stringify([entry.provider_instance, entry.item_id]),
    ),
  );
  const added = results.filter(
    (entry) =>
      !known.has(JSON.stringify([entry.provider_instance, entry.item_id])),
  );
  // matching releases stay ahead of releases to check, in arrival order
  candidates.value = [...candidates.value, ...added].sort(
    (a, b) => Number(a.evidence !== "match") - Number(b.evidence !== "match"),
  );
}

// Search each provider on its own, so a fast provider's releases show while a slow or
// rate limited one is still searching
async function searchProviders(
  current: AlbumRelinkDialogEvent,
  providers: AlbumMatchCandidateProvider[],
) {
  searching.value = [...searching.value, ...providers];
  await Promise.all(
    providers.map(async (provider) => {
      try {
        const results = await api.getAlbumMatchCandidates(
          current.albumId,
          provider.provider_instance,
        );
        if (request.value === current) addCandidates(results);
      } catch {
        if (request.value === current)
          failed.value = [...failed.value, provider];
      } finally {
        if (request.value === current)
          searching.value = searching.value.filter(
            // the ref holds reactive copies, so compare by instance id
            (entry) => entry.provider_instance !== provider.provider_instance,
          );
      }
    }),
  );
  if (request.value !== current || !failed.value.length) return;
  if (!candidates.value.length) {
    loadFailed.value = true;
    toast.error(t("album_relink.load_failed"));
    return;
  }
  toast.error(
    t("album_relink.provider_failed", {
      providers: providerNames(failed.value),
    }),
  );
}

async function loadCandidates(current: AlbumRelinkDialogEvent) {
  const providers = await api.getAlbumMatchCandidateProviders(current.albumId);
  if (request.value !== current) return;
  loading.value = false;
  await searchProviders(current, providers);
}

function retryFailed() {
  const current = request.value;
  if (!current) return;
  const providers = failed.value;
  failed.value = [];
  loadFailed.value = false;
  void searchProviders(current, providers);
}

function setOpen(value: boolean) {
  if (saving.value) return;
  if (value) open.value = true;
  else close();
}

// the request is forgotten once the close animation is over: until then the
// dialog still shows it, and without it would show its "undo match" view
const CLOSE_ANIMATION_MS = 200;
function close() {
  open.value = false;
  const closing = request.value;
  setTimeout(() => {
    if (!open.value && request.value === closing) request.value = undefined;
  }, CLOSE_ANIMATION_MS);
}

async function load() {
  const current = request.value;
  if (!current) return;
  loading.value = true;
  loadFailed.value = false;
  candidates.value = [];
  searching.value = [];
  failed.value = [];
  try {
    if (current.mode === "candidates") {
      await loadCandidates(current);
    } else {
      const history = await api.getAlbumRelinkHistory(current.albumId);
      if (request.value === current)
        operations.value = history.filter((entry) => !entry.undone);
    }
  } catch {
    if (request.value !== current) return;
    loadFailed.value = true;
    toast.error(t("album_relink.load_failed"));
  } finally {
    if (request.value === current) loading.value = false;
  }
}

function showDialog(payload: AlbumRelinkDialogEvent) {
  if (saving.value) return;
  request.value = { ...payload };
  dialogKey.value += 1;
  open.value = true;
  void load();
}

async function review(candidate: AlbumMatchCandidate, confirm: boolean) {
  if (!request.value || saving.value) return;
  const albumId = request.value.albumId;
  saving.value = true;
  try {
    if (confirm) {
      await api.confirmAlbumMatch(
        albumId,
        candidate.provider_instance,
        candidate.item_id,
      );
      toast.success(t("album_relink.confirmed"));
      close();
    } else {
      await api.rejectAlbumMatchCandidate(
        albumId,
        candidate.provider_instance,
        candidate.item_id,
      );
      candidates.value = candidates.value.filter(
        (entry) => entry !== candidate,
      );
      toast.success(t("album_relink.rejected"));
    }
  } catch {
    toast.error(t("album_relink.update_failed"));
  } finally {
    saving.value = false;
  }
}

async function undo(operationId: number) {
  if (!request.value || saving.value) return;
  saving.value = true;
  try {
    await api.undoAlbumMatch(request.value.albumId, operationId);
    operations.value = operations.value.filter(
      (entry) => entry.id !== operationId,
    );
    toast.success(t("album_relink.undone"));
  } catch {
    toast.error(t("album_relink.update_failed"));
  } finally {
    saving.value = false;
  }
}

onMounted(() => eventbus.on("albumRelinkDialog", showDialog));
onUnmounted(() => eventbus.off("albumRelinkDialog", showDialog));
</script>
