<template>
    <GModal :show="show" :title="displayName" style="width: 900px; max-width: 92vw" @update:show="(v) => emit('update:show', v)">
        <n-spin :show="loading">
            <div class="flex items-start gap-4 mb-4">
                <img
                    v-if="iconSrc && !iconFailed"
                    :src="iconSrc"
                    :style="ICON_STYLE"
                    :alt="displayName"
                    @error="iconFailed = true"
                />
                <div v-else :style="ICON_FALLBACK_STYLE">
                    <GIcon name="puzzle-piece" class="text-4xl text-stone-400" />
                </div>

                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap">
                        <h2 class="text-xl font-bold text-stone-800 dark:text-stone-100">{{ displayName }}</h2>
                        <a
                            v-if="websiteUrl || modrinthUrl"
                            :href="websiteUrl || modrinthUrl"
                            target="_blank"
                            rel="noopener"
                            class="text-blue-500 hover:text-blue-600"
                        >
                            <GIcon name="external-link" />
                        </a>
                        <span
                            v-if="installed"
                            class="px-2 py-0.5 text-xs font-medium rounded-full bg-lime-100 text-lime-800 dark:bg-lime-900 dark:text-lime-300 whitespace-nowrap"
                        >
                            {{ trans('action_installed') }}
                        </span>
                    </div>

                    <div v-if="summary" class="mt-1 text-stone-600 dark:text-stone-400">
                        {{ summary }}
                    </div>

                    <div v-if="categories.length" class="flex gap-1 mt-2 flex-wrap">
                        <span
                            v-for="cat in categories"
                            :key="cat"
                            class="px-2 py-0.5 text-xs font-medium rounded-full bg-stone-100 text-stone-700 dark:bg-stone-700 dark:text-stone-300"
                        >
                            {{ categoryLabel(cat, trans) }}
                        </span>
                    </div>
                </div>

                <div class="flex flex-col items-end gap-2">
                    <GButton v-if="!installed" color="green" size="small" @click="emit('install', projectId)">
                        <GIcon name="download" class="mr-1" />{{ trans('action_install') }}
                    </GButton>
                    <GButton color="white" size="small" @click="emit('open-versions', projectId, installedVersionId || '', displayName)">
                        <GIcon name="list" class="mr-1" />{{ trans('action_versions') }}
                    </GButton>
                    <GButton v-if="installed" color="red" size="small" @click="emit('uninstall', projectId, displayName)">
                        <GIcon name="close" class="mr-1" />{{ trans('action_uninstall') }}
                    </GButton>
                </div>
            </div>

            <div
                v-if="hasStats"
                class="flex flex-wrap justify-around gap-y-3 py-4 border-t border-b border-stone-200 dark:border-stone-700 mb-4"
            >
                <div v-if="authorName" class="flex flex-col items-center text-center px-4">
                    <GIcon name="user" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ authorName }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_author') }}</span>
                </div>

                <div v-if="typeLabel" class="flex flex-col items-center text-center px-4">
                    <GIcon name="folder" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ typeLabel }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_type') }}</span>
                </div>

                <div v-if="licenseName" class="flex flex-col items-center text-center px-4">
                    <GIcon name="scale-balanced" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ licenseName }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_license') }}</span>
                </div>

                <div v-if="project" class="flex flex-col items-center text-center px-4">
                    <GIcon name="download" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ formatNumber(project.downloads) }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_downloads') }}</span>
                </div>

                <div v-if="project" class="flex flex-col items-center text-center px-4">
                    <GIcon name="heart" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ formatNumber(project.followers) }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_followers') }}</span>
                </div>

                <div v-if="updatedDate" class="flex flex-col items-center text-center px-4">
                    <GIcon name="calendar" class="text-xl text-stone-500 dark:text-stone-400 mb-1" />
                    <span class="text-sm font-medium whitespace-nowrap">{{ updatedDate }}</span>
                    <span class="text-xs text-stone-500">{{ trans('details_updated') }}</span>
                </div>

                <a
                    v-if="websiteUrl || modrinthUrl"
                    :href="websiteUrl || modrinthUrl"
                    target="_blank"
                    rel="noopener"
                    class="flex flex-col items-center text-center px-4 hover:text-blue-500 transition-colors"
                >
                    <GIcon name="external-link" class="text-xl text-blue-500 mb-1" />
                    <span class="text-sm font-medium text-blue-500">{{ trans('plugin_page') }}</span>
                </a>
            </div>

            <div v-if="gallery.length">
                <h3 class="font-semibold mb-2 text-sm text-stone-700 dark:text-stone-200">{{ trans('details_gallery') }}</h3>
                <div class="flex gap-2 flex-wrap">
                    <a
                        v-for="(img, i) in gallery"
                        :key="i"
                        :href="img.url"
                        target="_blank"
                        rel="noopener"
                        :title="img.title || ''"
                    >
                        <img :src="galleryThumb(img)" :style="GALLERY_STYLE" :alt="img.title || ''" loading="lazy" />
                    </a>
                </div>
            </div>
        </n-spin>
    </GModal>
</template>

<script setup lang="ts">
import { ref, computed, watch } from "vue";
import { NSpin } from "naive-ui";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { getProject, iconProxyUrl, apiErrorMessage } from "../api/plugin";
import { formatNumber, formatDate, categoryLabel } from "../lib/format";
import type { ModrinthProject, ModrinthGalleryImage } from "../types";

const props = defineProps<{
    show: boolean;
    pluginId: string;
    serverId: number;
    loader: string;
    gameVersion: string;
    projectId: string;
    title?: string;
    author?: string;
    iconUrl?: string;
    projectType?: string;
    slug?: string;
    installed?: boolean;
    installedVersionId?: string;
}>();

const emit = defineEmits<{
    (e: "update:show", v: boolean): void;
    (e: "install", projectId: string): void;
    (e: "open-versions", projectId: string, installedVersionId: string, name: string): void;
    (e: "uninstall", projectId: string, name: string): void;
}>();

const { trans } = usePluginTrans();

// Inline styles, not Tailwind: the panel purges object-cover / fixed-size utilities,
// so without explicit dimensions the images stretch. CSP allows inline styles.
const ICON_STYLE =
    "width:64px;height:64px;min-width:64px;object-fit:cover;border-radius:8px;background:rgba(120,120,120,0.12)";
const ICON_FALLBACK_STYLE =
    "width:64px;height:64px;min-width:64px;display:flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(120,120,120,0.12)";
const GALLERY_STYLE =
    "width:160px;height:90px;object-fit:cover;border-radius:6px;background:rgba(120,120,120,0.12)";

const KNOWN_TYPES = ["mod", "plugin", "datapack", "shader", "resourcepack", "modpack"];

const loading = ref(false);
const project = ref<ModrinthProject | null>(null);
const iconFailed = ref(false);

const displayName = computed(() => project.value?.title || props.title || props.projectId);
const summary = computed(() => project.value?.description || "");
const authorName = computed(() => props.author || "");
const categories = computed(() => project.value?.categories || []);
const gallery = computed<ModrinthGalleryImage[]>(() => project.value?.gallery || []);
const installed = computed(() => props.installed === true);

const effectiveType = computed(() => project.value?.project_type || props.projectType || "");
const typeLabel = computed(() => {
    const t = effectiveType.value;
    if (!t) {
        return "";
    }
    return KNOWN_TYPES.indexOf(t) >= 0 ? trans(`type_${t}`) : t;
});

const licenseName = computed(() => {
    const lic = project.value?.license;
    if (!lic) {
        return "";
    }
    return lic.id || lic.name || "";
});

const updatedDate = computed(() => formatDate(project.value?.updated));

const modrinthUrl = computed(() => {
    const type = effectiveType.value;
    const slug = project.value?.slug || props.slug || props.projectId;
    if (!type || !slug) {
        return "";
    }
    return `https://modrinth.com/${type}/${slug}`;
});

const websiteUrl = computed(() => project.value?.website_url || "");

const iconSrc = computed(() => iconProxyUrl(props.pluginId, props.serverId, project.value?.icon_url || props.iconUrl));

const hasStats = computed(
    () => !!(authorName.value || typeLabel.value || licenseName.value || project.value || updatedDate.value || modrinthUrl.value)
);

function galleryThumb(img: ModrinthGalleryImage): string {
    return iconProxyUrl(props.pluginId, props.serverId, img.url);
}

async function load(): Promise<void> {
    loading.value = true;
    project.value = null;
    iconFailed.value = false;
    try {
        project.value = await getProject(props.pluginId, props.serverId, props.projectId);
    } catch (error) {
        (window as unknown as { $message?: { error: (m: string) => void } }).$message?.error(
            apiErrorMessage(error, trans("load_failed"))
        );
    } finally {
        loading.value = false;
    }
}

watch(
    () => [props.show, props.projectId],
    () => {
        if (props.show && props.projectId) {
            void load();
        }
    }
);
</script>
