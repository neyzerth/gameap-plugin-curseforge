<template>
    <div class="mt-2">
        <n-card v-if="!isSupported" size="small">
            <div class="py-10">
                <n-empty :description="trans('not_supported')" size="small" />
            </div>
        </n-card>

        <template v-else>
            <Loading v-if="loading && !state" />

            <n-card v-else-if="loadError" size="small">
                <div class="py-8 text-center">
                    <div class="text-sm mb-3" style="color: var(--gameap-danger)">{{ loadError }}</div>
                    <GButton color="white" size="small" @click="redetect">
                        <GIcon name="refresh" /><span class="ml-1">{{ trans('retry') }}</span>
                    </GButton>
                </div>
            </n-card>

            <n-card v-else-if="isVanilla" size="small">
                <div class="py-10 text-center max-w-lg mx-auto">
                    <GIcon name="puzzle-piece" size="xl" style="color: var(--gameap-text-faint)" />
                    <div class="mt-3 font-medium" style="color: var(--gameap-text-secondary)">
                        {{ trans('vanilla_title') }}
                    </div>
                    <div class="mt-1 text-sm" style="color: var(--gameap-text-muted)">
                        {{ trans('vanilla_text') }}
                    </div>
                    <GButton class="mt-4" color="white" size="small" :disabled="loading" @click="redetect">
                        <GIcon name="refresh" :class="loading ? 'fa-spin' : ''" /><span class="ml-1">{{ trans('refresh') }}</span>
                    </GButton>
                </div>
            </n-card>

            <template v-else-if="state && state.loader">
                <n-card v-if="!state.api_key_configured" size="small" class="mb-3" style="border-color: var(--gameap-warning)">
                    <div class="py-2 text-center">
                        <div class="font-medium" style="color: var(--gameap-text-secondary)">
                            <GIcon name="exclamation-triangle" /> {{ trans('setup_title') }}
                        </div>
                        <div class="mt-1 text-sm" style="color: var(--gameap-text-muted)">
                            {{ trans('setup_text') }}
                        </div>
                    </div>
                </n-card>
                <HeaderStrip
                    :loader="state.loader"
                    :mc-version="effectiveVersion"
                    :installed-count="installedCount"
                />

                <n-tabs v-model:value="activeTab" type="line" animated class="mt-3">
                    <n-tab-pane name="catalog" :tab="trans('tab_catalog')">
                        <CatalogList
                            :plugin-id="pluginId"
                            :server-id="serverId"
                            :loader="effectiveLoader"
                            :game-version="effectiveGameVersion"
                            :installed-ids="installedIds"
                            @install="onRequestInstall"
                            @open-versions="onOpenVersions"
                            @open-details="onOpenDetailsFromCatalog"
                        />
                    </n-tab-pane>
                    <n-tab-pane name="installed">
                        <template #tab>
                            {{ trans('tab_installed') }}
                            <span class="ml-1" style="color: var(--gameap-text-faint)">{{ installedCount }}</span>
                        </template>
                        <InstalledList
                            ref="installedRef"
                            :plugin-id="pluginId"
                            :server-id="serverId"
                            :loader="effectiveLoader"
                            :game-version="effectiveGameVersion"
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
                    :loader="effectiveLoader"
                    :game-version="effectiveGameVersion"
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
                    :loader="effectiveLoader"
                    :game-version="effectiveGameVersion"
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
import { getState, getServerDetails, getInstalled, uninstall, apiErrorMessage, type InstallBody } from "../api/plugin";
import type { ServerTabProps, StateResponse, CatalogHit, InstalledMod } from "../types";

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
// Installed mods tracked with their version ids so the catalogue can mark installed
// projects AND surface which version is installed (in details and the versions modal).
const installedMods = ref<Array<{ project_id: string; version_id: string }>>([]);
const installedIds = computed(() => installedMods.value.map((m) => m.project_id));

function installedVersionOf(projectId: string): string {
    const m = installedMods.value.find((x) => x.project_id === projectId);
    return m ? m.version_id : "";
}

const versionsOpen = ref(false);
const versionsProject = ref("");
const versionsInstalledId = ref("");
const versionsName = ref("");

const depsOpen = ref(false);
const pendingRequest = ref<InstallBody | null>(null);

const detailsOpen = ref(false);
const detailsCtx = ref<DetailsCtx>({ ...EMPTY_DETAILS });

const engine = ref<string>((props.server?.game?.engine || "").toLowerCase());
const gameCode = ref<string>((props.server?.game?.code || "").toLowerCase());
function isSupportedEngine(e: string): boolean {
    // The tab is gated by checkGame codes [minecraft, hytale]; engine is a
    // second signal only (Hytale's engine is not named "minecraft").
    return e === "minecraft" || e === "hytale";
}
const isSupported = computed(() => {
    if (!engine.value && !gameCode.value) {
        return true; // trust the tab-level checkGame gate while the server loads
    }
    return isSupportedEngine(engine.value) || gameCode.value === "minecraft" || gameCode.value === "hytale";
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
        if (details.game && details.game.code) {
            gameCode.value = details.game.code.toLowerCase();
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

// The effective loader/game version for child components: Hytale has no `mod`
// var, so once /state answers, prefer its implicit values.
const effectiveLoader = computed(() => state.value?.loader?.value || loaderValue.value);
const effectiveGameVersion = computed(() => state.value?.game_version || effectiveVersion.value);

// Fetch the installed project ids at the tab level so the catalogue shows "Installed"
// markers immediately — without waiting for the Installed pane to be opened (naive-ui
// only mounts that pane, and thus its refresh, when it becomes active). Safe to call
// whenever a supported loader is known; failures are non-fatal for the catalogue.
async function loadInstalledIds(): Promise<void> {
    if (!state.value || state.value.loader === null || !state.value.loader.supported) {
        installedMods.value = [];
        return;
    }
    try {
        const res = await getInstalled(props.pluginId, props.serverId, effectiveLoader.value);
        installedMods.value = (res.mods || []).map((m) => ({ project_id: m.project_id, version_id: m.version_id }));
    } catch (_error) {
        // The catalogue still works without installed markers; ignore load errors.
    }
}

// Re-read the server settings and reload everything (used by the refresh controls).
async function redetect(): Promise<void> {
    await detect();
    await loadState();
    await refreshInstalled();
}

function onOpenVersions(projectId: string, installedVersionId: string, name: string): void {
    versionsProject.value = projectId;
    // Resolve the installed version from the tracked set when the caller could not
    // supply it (e.g. the catalogue's versions button knows only the project id).
    versionsInstalledId.value = installedVersionId || installedVersionOf(projectId);
    versionsName.value = name || "";
    versionsOpen.value = true;
}

function onOpenDetailsFromCatalog(hit: CatalogHit): void {
    detailsCtx.value = {
        projectId: hit.project_id,
        title: hit.title,
        author: hit.author || "",
        iconUrl: hit.icon_url || "",
        projectType: hit.project_type || "",
        slug: hit.slug || "",
        installed: installedIds.value.indexOf(hit.project_id) >= 0,
        installedVersionId: installedVersionOf(hit.project_id),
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
        loader: effectiveLoader.value,
        game_version: effectiveGameVersion.value,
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

function onInstalledUpdated(mods: InstalledMod[]): void {
    installedMods.value = mods.map((m) => ({ project_id: m.project_id, version_id: m.version_id }));
}

// Refresh the installed set from whichever source is live: the Installed pane when it
// is mounted (its refresh emits "updated"), otherwise a direct tab-level fetch so the
// catalogue markers update even while the Installed pane has never been opened.
async function refreshInstalled(): Promise<void> {
    if (installedRef.value) {
        await installedRef.value.refresh();
    } else {
        await loadInstalledIds();
    }
}

function refreshAll(): void {
    void loadState();
    void refreshInstalled();
}

onMounted(async () => {
    await detect();
    await loadState();
    await loadInstalledIds();
});
</script>
