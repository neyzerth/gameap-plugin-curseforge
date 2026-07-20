<template>
    <div class="mt-2">
        <n-card v-if="!isMinecraft" size="small">
            <div class="py-10">
                <n-empty :description="trans('not_minecraft')" size="small" />
            </div>
        </n-card>

        <template v-else>
            <Loading v-if="loading && !state" />

            <n-card v-else-if="loadError" size="small">
                <div class="py-8 text-center">
                    <div class="text-sm text-red-500 dark:text-red-400 mb-3">{{ loadError }}</div>
                    <GButton color="white" size="small" @click="redetect">
                        <GIcon name="refresh" /><span class="ml-1">{{ trans('retry') }}</span>
                    </GButton>
                </div>
            </n-card>

            <n-card v-else-if="isVanilla" size="small">
                <div class="py-10 text-center max-w-lg mx-auto">
                    <i class="fa-solid fa-cube fa-2x text-stone-300 dark:text-stone-600"></i>
                    <div class="mt-3 font-medium text-stone-700 dark:text-stone-200">
                        {{ trans('vanilla_title') }}
                    </div>
                    <div class="mt-1 text-sm text-stone-500 dark:text-stone-400">
                        {{ trans('vanilla_text') }}
                    </div>
                    <GButton class="mt-4" color="white" size="small" :disabled="loading" @click="redetect">
                        <GIcon name="refresh" :class="loading ? 'fa-spin' : ''" /><span class="ml-1">{{ trans('refresh') }}</span>
                    </GButton>
                </div>
            </n-card>

            <template v-else-if="state && state.loader">
                <HeaderStrip
                    :loader="state.loader"
                    :mc-version="effectiveVersion"
                    :installed-count="installedCount"
                    :refreshing="loading"
                    @open-folder="openFolder"
                    @refresh="redetect"
                />

                <n-tabs v-model:value="activeTab" type="line" animated class="mt-3">
                    <n-tab-pane name="catalog" :tab="trans('tab_catalog')">
                        <CatalogList
                            :plugin-id="pluginId"
                            :server-id="serverId"
                            :loader="loaderValue"
                            :game-version="effectiveVersion"
                            :installed-ids="installedIds"
                            @install="onRequestInstall"
                            @open-versions="onOpenVersions"
                            @open-details="onOpenDetailsFromCatalog"
                        />
                    </n-tab-pane>
                    <n-tab-pane name="installed">
                        <template #tab>
                            {{ trans('tab_installed') }}
                            <span class="ml-1 text-stone-400">{{ installedCount }}</span>
                        </template>
                        <InstalledList
                            ref="installedRef"
                            :plugin-id="pluginId"
                            :server-id="serverId"
                            :loader="loaderValue"
                            :game-version="effectiveVersion"
                            @open-versions="onOpenVersions"
                            @open-details="onOpenDetailsFromInstalled"
                            @updated="onInstalledUpdated"
                        />
                    </n-tab-pane>
                </n-tabs>

                <VersionsModal
                    v-model:show="versionsOpen"
                    :plugin-id="pluginId"
                    :server-id="serverId"
                    :loader="loaderValue"
                    :game-version="effectiveVersion"
                    :project="versionsProject"
                    :name="versionsName"
                    :installed-version-id="versionsInstalledId"
                    @install="onInstallVersion"
                />

                <DepsConfirmModal
                    v-model:show="depsOpen"
                    :plugin-id="pluginId"
                    :server-id="serverId"
                    :request="pendingRequest"
                    @installed="onInstalled"
                />

                <ProjectDetailsModal
                    v-model:show="detailsOpen"
                    :plugin-id="pluginId"
                    :server-id="serverId"
                    :loader="loaderValue"
                    :game-version="effectiveVersion"
                    :project-id="detailsCtx.projectId"
                    :title="detailsCtx.title"
                    :author="detailsCtx.author"
                    :icon-url="detailsCtx.iconUrl"
                    :project-type="detailsCtx.projectType"
                    :slug="detailsCtx.slug"
                    :installed="detailsCtx.installed"
                    :installed-version-id="detailsCtx.installedVersionId"
                    @install="onInstallFromDetails"
                    @open-versions="onOpenVersionsFromDetails"
                    @uninstall="onUninstallFromDetails"
                />
            </template>
        </template>
    </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from "vue";
import { NCard, NEmpty, NTabs, NTabPane } from "naive-ui";
import { providePluginTrans } from "@gameap/plugin-sdk";

import HeaderStrip from "./HeaderStrip.vue";
import CatalogList from "./CatalogList.vue";
import InstalledList from "./InstalledList.vue";
import VersionsModal from "./VersionsModal.vue";
import DepsConfirmModal from "./DepsConfirmModal.vue";
import ProjectDetailsModal from "./ProjectDetailsModal.vue";
import { getState, getServerDetails, uninstall, apiErrorMessage, type InstallBody } from "../api/plugin";
import type { ServerTabProps, StateResponse, ModrinthHit, InstalledMod } from "../types";

interface DetailsCtx {
    projectId: string;
    title: string;
    author: string;
    iconUrl: string;
    projectType: string;
    slug: string;
    installed: boolean;
    installedVersionId: string;
}

const EMPTY_DETAILS: DetailsCtx = {
    projectId: "",
    title: "",
    author: "",
    iconUrl: "",
    projectType: "",
    slug: "",
    installed: false,
    installedVersionId: "",
};

const props = defineProps<ServerTabProps>();
const { trans } = providePluginTrans(props.pluginId);

const state = ref<StateResponse | null>(null);
const loading = ref(false);
const loadError = ref<string | null>(null);
const activeTab = ref("catalog");
const installedRef = ref<InstanceType<typeof InstalledList> | null>(null);
const installedIds = ref<string[]>([]);

const versionsOpen = ref(false);
const versionsProject = ref("");
const versionsInstalledId = ref("");
const versionsName = ref("");

const depsOpen = ref(false);
const pendingRequest = ref<InstallBody | null>(null);

const detailsOpen = ref(false);
const detailsCtx = ref<DetailsCtx>({ ...EMPTY_DETAILS });

const engine = ref<string>((props.server?.game?.engine || "").toLowerCase());
const isMinecraft = computed(() => {
    if (!engine.value) {
        return true; // trust the tab-level checkGame gate while the server loads
    }
    return engine.value === "minecraft";
});

// `mod`/`version` live in the server's merged `aliases` map (game-mod defaults +
// overrides), not in the raw `vars`. Seed from the prop, then refresh from the API
// so settings changes are reflected without a full page reload.
function readSetting(source: { aliases?: Record<string, unknown> | null; vars?: Record<string, string> | null } | undefined, key: string): string {
    if (!source) {
        return "";
    }
    const fromAliases = source.aliases ? source.aliases[key] : undefined;
    if (typeof fromAliases === "string" && fromAliases.length > 0) {
        return fromAliases;
    }
    const fromVars = source.vars ? source.vars[key] : undefined;
    return typeof fromVars === "string" ? fromVars : "";
}

const detectedMod = ref<string>(readSetting(props.server, "mod"));
const detectedVersion = ref<string>(readSetting(props.server, "version"));

const loaderValue = computed(() => (detectedMod.value || "vanilla").toLowerCase());
const effectiveVersion = computed(() => {
    const v = detectedVersion.value;
    return !v || v.toLowerCase() === "latest" ? "" : v;
});

const isVanilla = computed(() => state.value !== null && (state.value.loader === null || !state.value.loader.supported));
const installedCount = computed(() => (installedIds.value.length > 0 ? installedIds.value.length : state.value ? state.value.installed_count : 0));

// Refresh loader/version/engine from the panel API (authoritative, always current).
async function detect(): Promise<void> {
    try {
        const details = await getServerDetails(props.serverId);
        detectedMod.value = readSetting(details, "mod");
        detectedVersion.value = readSetting(details, "version");
        if (details.game && details.game.engine) {
            engine.value = details.game.engine.toLowerCase();
        }
    } catch (_error) {
        // Fall back to the prop-derived values already in place.
    }
}

async function loadState(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
        state.value = await getState(props.pluginId, props.serverId, loaderValue.value, effectiveVersion.value);
    } catch (error) {
        loadError.value = apiErrorMessage(error, trans("load_failed"));
    } finally {
        loading.value = false;
    }
}

// Re-read the server settings and reload everything (used by the refresh controls).
async function redetect(): Promise<void> {
    await detect();
    await loadState();
    if (installedRef.value) {
        installedRef.value.refresh();
    }
}

function onOpenVersions(projectId: string, installedVersionId: string, name: string): void {
    versionsProject.value = projectId;
    versionsInstalledId.value = installedVersionId || "";
    versionsName.value = name || "";
    versionsOpen.value = true;
}

function onOpenDetailsFromCatalog(hit: ModrinthHit): void {
    detailsCtx.value = {
        projectId: hit.project_id,
        title: hit.title,
        author: hit.author || "",
        iconUrl: hit.icon_url || "",
        projectType: hit.project_type || "",
        slug: hit.slug || "",
        installed: installedIds.value.indexOf(hit.project_id) >= 0,
        installedVersionId: "",
    };
    detailsOpen.value = true;
}

function onOpenDetailsFromInstalled(mod: InstalledMod): void {
    detailsCtx.value = {
        projectId: mod.project_id,
        title: mod.name || mod.filename,
        author: "",
        iconUrl: mod.icon_url || "",
        projectType: mod.project_type || "",
        slug: mod.slug || "",
        installed: true,
        installedVersionId: mod.version_id || "",
    };
    detailsOpen.value = true;
}

function onInstallFromDetails(projectId: string): void {
    detailsOpen.value = false;
    onRequestInstall(projectId);
}

function onOpenVersionsFromDetails(projectId: string, installedVersionId: string, name: string): void {
    detailsOpen.value = false;
    onOpenVersions(projectId, installedVersionId, name);
}

function onUninstallFromDetails(projectId: string, name: string): void {
    const dialog = (window as unknown as { $dialog?: { warning: (o: unknown) => void } }).$dialog;
    dialog?.warning({
        title: trans("confirm_uninstall_title", { name }),
        content: trans("confirm_uninstall_text"),
        positiveText: trans("yes"),
        negativeText: trans("no"),
        closable: false,
        onPositiveClick: async () => {
            try {
                await uninstall(props.pluginId, props.serverId, projectId);
                (window as unknown as { $message?: { success: (m: string) => void } }).$message?.success(
                    trans("uninstall_success", { name })
                );
                detailsOpen.value = false;
                refreshAll();
            } catch (error) {
                (window as unknown as { $message?: { error: (m: string) => void } }).$message?.error(
                    apiErrorMessage(error, trans("op_failed"))
                );
            }
        },
    });
}

function onRequestInstall(projectId: string, versionId?: string): void {
    pendingRequest.value = {
        loader: loaderValue.value,
        game_version: effectiveVersion.value,
        project_id: projectId,
        version_id: versionId,
    };
    depsOpen.value = true;
}

function onInstallVersion(projectId: string, versionId: string): void {
    versionsOpen.value = false;
    onRequestInstall(projectId, versionId);
}

function onInstalled(): void {
    depsOpen.value = false;
    refreshAll();
}

function onInstalledUpdated(ids: string[]): void {
    installedIds.value = ids;
}

function refreshAll(): void {
    loadState();
    if (installedRef.value) {
        installedRef.value.refresh();
    }
}

function openFolder(): void {
    window.location.hash = "#files";
}

onMounted(async () => {
    await detect();
    await loadState();
});
</script>
