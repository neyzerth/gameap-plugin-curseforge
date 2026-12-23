<template>
    <GModal :show="show" :title="trans('versions_title', { name: displayName })" style="width: 900px; max-width: 92vw" @update:show="(v) => emit('update:show', v)">
        <n-spin :show="loading">
            <div v-if="!loading && versions.length === 0" class="py-10">
                <n-empty :description="trans('no_versions')" />
            </div>

            <div v-else class="flex flex-col gap-3 max-h-[65vh] overflow-y-auto pr-1">
                <div
                    v-for="v in versions"
                    :key="v.id"
                    class="border rounded-lg p-3"
                    style="border-color: var(--gameap-border)"
                >
                    <div class="flex items-start justify-between gap-3 flex-wrap">
                        <div class="min-w-0">
                            <div class="flex items-center gap-2 flex-wrap">
                                <n-tag :type="tagType(v.version_type)" size="small" round>{{ typeLabel(v.version_type) }}</n-tag>
                                <span class="font-medium" style="color: var(--gameap-text)">{{ v.version_number }}</span>
                            </div>
                            <div class="text-xs mt-1 flex items-center gap-3 flex-wrap" style="color: var(--gameap-text-muted)">
                                <span>{{ (v.game_versions || []).join(', ') }}</span>
                                <span class="inline-flex items-center gap-1">
                                    <GIcon name="download" size="sm" />{{ formatNumber(v.downloads) }}
                                </span>
                                <span>{{ timeAgo(v.date_published) }}</span>
                            </div>
                        </div>
                        <GButton
                            v-if="v.id === installedVersionId"
                            color="white"
                            size="small"
                            disabled
                        >
                            <GIcon name="check" class="mr-1" />{{ trans('action_installed') }}
                        </GButton>
                        <GButton v-else color="green" size="small" @click="emit('install', project, v.id)">
                            <GIcon name="download" class="mr-1" />{{ trans('action_install') }}
                        </GButton>
                    </div>

                    <div v-if="requiredDeps(v).length || optionalDeps(v).length" class="mt-2 text-xs">
                        <span style="color: var(--gameap-text-muted)">{{ trans('dependencies') }}:</span>
                        <span
                            v-for="(d, i) in requiredDeps(v)"
                            :key="'r' + i"
                            class="ml-1 px-1.5 py-0.5 rounded"
                            style="background: var(--gameap-surface-hover); color: var(--gameap-text-secondary)"
                        >
                            {{ depLabel(d) }} · {{ trans('dep_required') }}
                        </span>
                        <span
                            v-for="(d, i) in optionalDeps(v)"
                            :key="'o' + i"
                            class="ml-1 px-1.5 py-0.5 rounded"
                            style="background: var(--gameap-surface-hover); color: var(--gameap-text-faint)"
                        >
                            {{ depLabel(d) }} · {{ trans('dep_optional') }}
                        </span>
                    </div>

                    <div
                        v-if="v.changelog"
                        class="mt-2 text-xs whitespace-pre-wrap max-h-32 overflow-y-auto pt-2"
                        style="color: var(--gameap-text-muted); border-top: 1px solid var(--gameap-border)"
                    >
                        {{ v.changelog }}
                    </div>
                </div>
            </div>
        </n-spin>
    </GModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { NSpin, NTag, NEmpty } from "naive-ui";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { getVersions, apiErrorMessage } from "../api/plugin";
import { formatNumber, timeAgo } from "../lib/format";
import type { CatalogVersion, CatalogDependency } from "../types";

const props = defineProps<{
    show: boolean;
    pluginId: string;
    serverId: number;
    loader: string;
    gameVersion: string;
    project: string;
    installedVersionId: string;
    name?: string;
}>();

const emit = defineEmits<{
    (e: "update:show", v: boolean): void;
    (e: "install", projectId: string, versionId: string): void;
}>();

const { trans } = usePluginTrans();
const loading = ref(false);
const versions = ref<CatalogVersion[]>([]);

const displayName = computed(() => props.name || props.project);

function tagType(t: string): string {
    if (t === "release") return "success";
    if (t === "beta") return "warning";
    if (t === "alpha") return "error";
    return "default";
}
function typeLabel(t: string): string {
    if (t === "release") return trans("version_type_release");
    if (t === "beta") return trans("version_type_beta");
    if (t === "alpha") return trans("version_type_alpha");
    return t;
}
function requiredDeps(v: CatalogVersion): CatalogDependency[] {
    return (v.dependencies || []).filter((d) => d.dependency_type === "required");
}
function optionalDeps(v: CatalogVersion): CatalogDependency[] {
    return (v.dependencies || []).filter((d) => d.dependency_type === "optional");
}
function depLabel(d: CatalogDependency): string {
    return d.project_id || d.file_name || "?";
}

async function load(): Promise<void> {
    loading.value = true;
    versions.value = [];
    try {
        versions.value = await getVersions(props.pluginId, props.serverId, props.project, props.loader, props.gameVersion);
    } catch (error) {
        (window as unknown as { $message?: { error: (m: string) => void } }).$message?.error(
            apiErrorMessage(error, trans("load_failed"))
        );
    } finally {
        loading.value = false;
    }
}

watch(
    () => [props.show, props.project],
    () => {
        if (props.show && props.project) {
            void load();
        }
    }
);
</script>
