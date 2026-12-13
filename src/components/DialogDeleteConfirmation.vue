<template>
  <Dialog :open="open" @update:open="setOpen">
    <DialogContent class="sm:max-w-[520px]" :show-close-button="!loading">
      <DialogHeader>
        <DialogTitle>{{ title }}</DialogTitle>
      </DialogHeader>
      <div class="py-4">
        <p class="text-sm text-muted-foreground">
          {{ message }}
        </p>
        <ul
          v-if="items.length"
          tabindex="0"
          class="mt-3 max-h-60 list-disc overflow-y-auto rounded-md border py-2 pr-3 pl-8 text-sm break-words outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
          data-testid="delete-confirmation-items"
        >
          <li v-for="(item, index) in items" :key="index">{{ item }}</li>
        </ul>
        <p
          v-if="progressText"
          class="mt-4 flex items-center gap-2 text-sm"
          aria-live="polite"
          data-testid="delete-confirmation-progress"
        >
          <Spinner class="size-4 shrink-0" />
          {{ progressText }}
        </p>
        <div v-if="acknowledgement" class="mt-4 flex items-start gap-2">
          <Checkbox
            :id="acknowledgementId"
            v-model="acknowledged"
            data-testid="delete-confirmation-acknowledge"
          />
          <Label :for="acknowledgementId" class="leading-snug">
            {{ acknowledgement }}
          </Label>
        </div>
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          :disabled="loading"
          @click="open = false"
        >
          {{ $t("cancel") }}
        </Button>
        <Button
          :key="confirmLabel"
          type="button"
          :variant="
            finalConfirmation
              ? 'outline'
              : destructive
                ? 'destructive'
                : 'default'
          "
          :disabled="loading || (!!acknowledgement && acknowledged !== true)"
          data-testid="delete-confirmation-confirm"
          @click="handleConfirm"
        >
          {{ confirmLabel }}
        </Button>
        <Button
          v-if="alternative"
          type="button"
          :disabled="loading"
          @click="handleAlternative"
        >
          {{ alternative.label }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  eventbus,
  type DeleteConfirmationDialogEvent,
} from "@/plugins/eventbus";
import { store } from "@/plugins/store";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  useId,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

const open = ref(false);
const loading = ref(false);
const title = ref("");
const message = ref("");
const items = ref<string[]>([]);
const confirmLabel = ref("");
const destructive = ref(true);
const acknowledgement = ref("");
const acknowledged = ref<boolean | "indeterminate">(false);
const acknowledgementId = useId();
const alternative = ref<DeleteConfirmationDialogEvent["alternative"]>();
const finalConfirmation =
  ref<DeleteConfirmationDialogEvent["finalConfirmation"]>();
// shallow, so the caller's ref is kept as it is and stays reactive
const progress = shallowRef<DeleteConfirmationDialogEvent["progress"]>();
// only while the confirmation runs: before that there is nothing to report
const progressText = computed(() =>
  loading.value ? (progress.value?.value ?? "") : "",
);
let onConfirm: DeleteConfirmationDialogEvent["onConfirm"] | undefined;
// a click this soon after the final confirmation replaced the first one is the
// second half of a double click, not a decision
const FINAL_CONFIRMATION_GRACE_MS = 400;
let finalConfirmationShownAt = 0;
// each question gets its own number, so an action that finishes after another
// question was asked leaves that question alone
let question = 0;

// while an action runs the dialog stays open: it shows the action's progress,
// and closing it would let the same action be started a second time
const setOpen = (value: boolean) => {
  if (!value && loading.value) return;
  open.value = value;
};

// runs the chosen action; the dialog closes unless the action reports failure
// by returning false, so the user can try again or cancel
const runAction = async (
  action: () => void | false | Promise<void | false>,
) => {
  const asked = question;
  loading.value = true;
  let result: void | false = undefined;
  try {
    result = await action();
  } finally {
    if (asked === question) {
      loading.value = false;
      if (result !== false) open.value = false;
    }
  }
};

const handleConfirm = async () => {
  if (loading.value) return;
  if (finalConfirmation.value) {
    ({
      title: title.value,
      message: message.value,
      confirmLabel: confirmLabel.value,
    } = finalConfirmation.value);
    finalConfirmation.value = undefined;
    alternative.value = undefined;
    finalConfirmationShownAt = Date.now();
    return;
  }
  if (Date.now() - finalConfirmationShownAt < FINAL_CONFIRMATION_GRACE_MS) {
    return;
  }
  if (!onConfirm) {
    open.value = false;
    return;
  }
  await runAction(onConfirm);
};

const handleAlternative = async () => {
  if (!alternative.value || loading.value) return;
  await runAction(alternative.value.onConfirm);
};

const reset = () => {
  title.value = "";
  message.value = "";
  items.value = [];
  confirmLabel.value = "";
  destructive.value = true;
  acknowledgement.value = "";
  acknowledged.value = false;
  loading.value = false;
  onConfirm = undefined;
  alternative.value = undefined;
  finalConfirmation.value = undefined;
  progress.value = undefined;
  finalConfirmationShownAt = 0;
};

// the confirmation can be asked on top of another dialog that stays open
// behind it (such as the search popup), so closing it restores the flag
// rather than clearing it for the dialog underneath
let dialogActiveBeforeOpen = false;

watch(open, (v) => {
  store.dialogActive = v || (dialogActiveBeforeOpen && store.dialogActive);
  if (!v) {
    // Reset after close animation
    setTimeout(reset, 200);
  }
});

onMounted(() => {
  eventbus.on(
    "deleteConfirmationDialog",
    (evt: DeleteConfirmationDialogEvent) => {
      reset();
      question += 1;
      if (!open.value) dialogActiveBeforeOpen = store.dialogActive;
      title.value = evt.title ?? t("delete");
      message.value = evt.message;
      items.value = evt.items ?? [];
      confirmLabel.value = evt.confirmLabel ?? t("delete");
      destructive.value = evt.destructive ?? true;
      acknowledgement.value = evt.acknowledgement ?? "";
      onConfirm = evt.onConfirm;
      alternative.value = evt.alternative;
      finalConfirmation.value = evt.finalConfirmation;
      progress.value = evt.progress;
      open.value = true;
    },
  );
});

onBeforeUnmount(() => {
  eventbus.off("deleteConfirmationDialog");
});
</script>
