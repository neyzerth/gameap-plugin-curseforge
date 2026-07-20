<template>
    <GModal :show="show" :title="trans('deps_title', { name: rootName })" style="width: 600px; max-width: 92vw" @update:show="(v) => emit('update:show', v)">
        <n-spin :show="previewing">
            <div v-if="preview">
                <template v-if="pendingDeps.length > 0">
                    <p class="text-sm text-stone-600 dark:text-stone-300 mb-3">{{ trans('deps_intro') }}</p>
                    <div class="flex flex-col gap-2">
                        <div
                            v-for="d in pendingDeps"
                            :key="d.version_id"
                            class="flex items-center gap-3 p-2 rounded border border-stone-200 dark:border-stone-700"
                        >
                            <img
                                v-if="d.icon_url"
                                :src="icon(d.icon_url)"
                                width="32"
                                height="32"
                                style="width: 32px; height: 32px; min-width: 32px; object-fit: cover; border-radius: 6px; background: rgba(120, 120, 120, 0.12)"
                                loading="lazy"
                            />
                            <div class="min-w-0 flex-1">
                                <div class="text-sm font-medium text-stone-800 dark:text-stone-100 truncate">{{ d.name }}</div>
                                <div class="text-xs text-stone-400 font-mono truncate">{{ d.version_number }}</div>
                            </div>
                            <div class="text-xs text-stone-400">{{ formatBytes(d.size) }}</div>
                        </div>
                    </div>
                    <div class="mt-3 text-sm text-stone-500 dark:text-stone-400">
                        {{ trans('deps_total') }}: <span class="font-medium">{{ formatBytes(preview.total_download_size) }}</span>
                    </div>
                </template>
                <p v-else class="text-sm text-stone-600 dark:text-stone-300">{{ trans('deps_none') }}</p>

                <n-alert v-if="preview.warnings.length > 0" type="warning" class="mt-3" :show-icon="true">
                    <div class="text-xs">
                        <div>{{ trans('deps_warnings') }}</div>
                        <ul class="list-disc ml-4 mt-1">
                            <li v-for="(w, i) in preview.warnings" :key="i">{{ w.message }}</li>
                        </ul>
                    </div>
                </n-alert>
            </div>
        </n-spin>

        <template #footer>
            <div class="flex justify-end gap-2">
                <GButton color="white" :disabled="installing" @click="emit('update:show', false)">
                    {{ trans('cancel') }}
                </GButton>
                <GButton color="green" :disabled="previewing || installing" @click="confirm">
                    <GIcon :name="installing ? 'spinner' : 'download'" :class="installing ? 'fa-spin mr-1' : 'mr-1'" />
                    {{ installing ? trans('installing') : trans('confirm_install') }}
                </GButton>
            </div>
        </template>
    </GModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { NSpin, NAlert } from "naive-ui";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { previewInstall, install, iconProxyUrl, apiErrorMessage, type InstallBody } from "../api/plugin";
import { formatBytes } from "../lib/format";
import type { PreviewResponse } from "../types";

const props = defineProps<{
    show: boolean;
    pluginId: string;
    serverId: number;
    request: InstallBody | null;
}>();

const emit = defineEmits<{
    (e: "update:show", v: boolean): void;
    (e: "installed"): void;
}>();

const { trans } = usePluginTrans();
const previewing = ref(false);
const installing = ref(false);
const preview = ref<PreviewResponse | null>(null);

const rootName = computed(() => preview.value?.root.name || "");
const pendingDeps = computed(() => (preview.value ? preview.value.dependencies.filter((d) => !d.already_installed) : []));

function icon(url: string): string {
    return iconProxyUrl(props.pluginId, props.serverId, url);
}

function toast(type: "success" | "error", text: string): void {
    (window as unknown as { $message?: Record<string, (m: string) => void> }).$message?.[type]?.(text);
}

async function runPreview(): Promise<void> {
    if (!props.request) {
        return;
    }
    previewing.value = true;
    preview.value = null;
    try {
        preview.value = await previewInstall(props.pluginId, props.serverId, props.request);
    } catch (error) {
        toast("error", apiErrorMessage(error, trans("op_failed")));
        emit("update:show", false);
    } finally {
        previewing.value = false;
    }
}

async function confirm(): Promise<void> {
    if (!props.request || !preview.value) {
        return;
    }
    installing.value = true;
    const depIds = pendingDeps.value.map((d) => d.version_id).filter((v) => v.length > 0);
    const body: InstallBody = {
        ...props.request,
        install_dependencies: depIds.length > 0,
        dependency_version_ids: depIds.length > 0 ? depIds : undefined,
    };
    try {
        await install(props.pluginId, props.serverId, body);
        toast("success", trans("install_success", { name: rootName.value }));
        emit("installed");
    } catch (error) {
        toast("error", apiErrorMessage(error, trans("op_failed")));
    } finally {
        installing.value = false;
    }
}

watch(
    () => [props.show, props.request],
    () => {
        if (props.show && props.request) {
            void runPreview();
        }
    }
);
</script>
