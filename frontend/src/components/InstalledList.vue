<template>
    <div>
        <GDataTable :columns="columns" :data="mods" :loading="loading" :pagination="pagination" :scroll-x="820">
            <template #loading>
                <Loading />
            </template>
            <template #empty>
                <GEmpty :description="trans('empty_installed')" />
            </template>
        </GDataTable>

        <div v-if="unmanaged.length > 0" class="mt-3 text-xs text-stone-400 dark:text-stone-500 flex items-center gap-1">
            <GIcon name="info" size="sm" />
            <span>{{ trans('unmanaged_note', { count: unmanaged.length }) }}</span>
        </div>
    </div>
</template>

<script setup lang="ts">
import { h, ref, resolveComponent, onMounted } from "vue";
import { NSwitch } from "naive-ui";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { getInstalled, getVersions, toggle, update, uninstall, iconProxyUrl, apiErrorMessage } from "../api/plugin";
import { formatBytes, timeAgo } from "../lib/format";
import type { InstalledMod } from "../types";

const props = defineProps<{
    pluginId: string;
    serverId: number;
    loader: string;
    gameVersion: string;
}>();

const emit = defineEmits<{
    (e: "open-versions", projectId: string, installedVersionId: string, name: string): void;
    (e: "open-details", mod: InstalledMod): void;
    (e: "updated", ids: string[]): void;
}>();

const { trans } = usePluginTrans();
const GButton = resolveComponent("GButton");
const GIcon = resolveComponent("GIcon");

// Inline style, not Tailwind: the panel purges object-cover/w-10/h-10, so without
// fixed dimensions the table row height stretches the icon. CSP allows inline styles.
const ICON_STYLE =
    "width:40px;height:40px;min-width:40px;object-fit:cover;border-radius:6px;background:rgba(120,120,120,0.12)";

const loading = ref(false);
const mods = ref<InstalledMod[]>([]);
const unmanaged = ref<Array<{ filename: string; enabled: boolean }>>([]);
const busy = ref(false);
// projectId -> { hasUpdate, latestNumber }
const updates = ref<Map<string, { hasUpdate: boolean; latestNumber: string }>>(new Map());

const pagination = { pageSize: 20 };

function toast(type: "success" | "error", text: string): void {
    (window as unknown as { $message?: Record<string, (m: string) => void> }).$message?.[type]?.(text);
}

function nameBadges(row: InstalledMod) {
    const badges = [];
    if (row.missing) {
        badges.push(pill("bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300", trans("badge_missing")));
    }
    if (!row.enabled && !row.missing) {
        badges.push(pill("bg-stone-100 text-stone-700 dark:bg-stone-700 dark:text-stone-300", trans("badge_disabled")));
    }
    if (updates.value.get(row.project_id)?.hasUpdate) {
        badges.push(pill("bg-orange-100 text-orange-800 dark:bg-orange-900 dark:text-orange-300", trans("badge_update")));
    }
    if (row.installed_as_dependency) {
        badges.push(pill("bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300", trans("badge_dependency")));
    }
    return badges;
}

function pill(cls: string, text: string) {
    return h("span", { class: `px-2 py-0.5 text-xs font-medium rounded-full ${cls}` }, text);
}

const columns = [
    {
        title: "",
        key: "icon",
        width: 56,
        render(row: InstalledMod) {
            return h("img", {
                src: iconProxyUrl(props.pluginId, props.serverId, row.icon_url),
                width: 40,
                height: 40,
                style: ICON_STYLE,
                loading: "lazy",
                onError: (e: Event) => {
                    (e.target as HTMLImageElement).style.visibility = "hidden";
                },
            });
        },
    },
    {
        title: trans("col_name"),
        key: "name",
        render(row: InstalledMod) {
            return h("div", { class: "flex flex-col min-w-0" }, [
                h(
                    "a",
                    {
                        href: "#",
                        class: "font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer",
                        onClick: (e: Event) => {
                            e.preventDefault();
                            emit("open-details", row);
                        },
                    },
                    row.name || row.filename
                ),
                h("div", { class: "text-xs text-stone-400 font-mono truncate" }, row.filename),
                nameBadges(row).length ? h("div", { class: "flex gap-1 mt-1 flex-wrap" }, nameBadges(row)) : null,
            ]);
        },
    },
    {
        title: trans("col_version"),
        key: "version_number",
        width: 160,
        render(row: InstalledMod) {
            const upd = updates.value.get(row.project_id);
            if (upd?.hasUpdate) {
                return h("span", {}, [
                    row.version_number,
                    h("span", { class: "text-stone-400 mx-1" }, "→"),
                    h("span", { class: "text-orange-500 font-medium" }, upd.latestNumber),
                ]);
            }
            return h("span", { class: "text-stone-600 dark:text-stone-300" }, row.version_number);
        },
    },
    {
        title: trans("col_status"),
        key: "enabled",
        width: 90,
        render(row: InstalledMod) {
            return h(NSwitch, {
                value: row.enabled,
                disabled: row.missing || busy.value,
                size: "small",
                "onUpdate:value": (v: boolean) => onToggle(row, v),
            });
        },
    },
    {
        title: trans("col_actions"),
        key: "actions",
        width: 230,
        render(row: InstalledMod) {
            const buttons = [];
            if (updates.value.get(row.project_id)?.hasUpdate) {
                buttons.push(
                    h(
                        GButton,
                        { color: "blue", size: "small", disabled: busy.value, onClick: () => onUpdate(row) },
                        () => [h(GIcon, { name: "sync", class: "mr-1" }), trans("action_update")]
                    )
                );
            }
            buttons.push(
                h(
                    GButton,
                    { color: "white", size: "small", onClick: () => emit("open-versions", row.project_id, row.version_id, row.name || row.filename) },
                    () => [h(GIcon, { name: "list" })]
                )
            );
            buttons.push(
                h(
                    GButton,
                    { color: "red", size: "small", disabled: busy.value, onClick: () => onUninstall(row) },
                    () => [h(GIcon, { name: "delete" })]
                )
            );
            return h("div", { class: "flex gap-1 justify-end" }, buttons);
        },
    },
];

async function refresh(): Promise<void> {
    loading.value = true;
    try {
        const res = await getInstalled(props.pluginId, props.serverId, props.loader);
        mods.value = res.mods || [];
        unmanaged.value = res.unmanaged || [];
        emit("updated", mods.value.map((m) => m.project_id));
        void checkUpdates();
    } catch (error) {
        toast("error", apiErrorMessage(error, trans("load_failed")));
    } finally {
        loading.value = false;
    }
}

async function checkUpdates(): Promise<void> {
    const next = new Map<string, { hasUpdate: boolean; latestNumber: string }>();
    await Promise.all(
        mods.value.map(async (m) => {
            try {
                const versions = await getVersions(props.pluginId, props.serverId, m.project_id, props.loader, props.gameVersion);
                if (versions.length > 0 && versions[0].id !== m.version_id) {
                    next.set(m.project_id, { hasUpdate: true, latestNumber: versions[0].version_number });
                }
            } catch (_e) {
                // Update detection is best-effort; ignore failures per mod.
            }
        })
    );
    updates.value = next;
}

async function onToggle(row: InstalledMod, value: boolean): Promise<void> {
    busy.value = true;
    try {
        await toggle(props.pluginId, props.serverId, row.project_id, value);
        toast("success", trans(value ? "toggled_on" : "toggled_off", { name: row.name || row.filename }));
        await refresh();
    } catch (error) {
        toast("error", apiErrorMessage(error, trans("op_failed")));
        await refresh();
    } finally {
        busy.value = false;
    }
}

async function onUpdate(row: InstalledMod): Promise<void> {
    busy.value = true;
    try {
        await update(props.pluginId, props.serverId, {
            loader: props.loader,
            game_version: props.gameVersion,
            project_id: row.project_id,
        });
        toast("success", trans("update_success", { name: row.name || row.filename }));
        await refresh();
    } catch (error) {
        toast("error", apiErrorMessage(error, trans("op_failed")));
    } finally {
        busy.value = false;
    }
}

function onUninstall(row: InstalledMod): void {
    const dialog = (window as unknown as { $dialog?: { warning: (o: unknown) => void } }).$dialog;
    dialog?.warning({
        title: trans("confirm_uninstall_title", { name: row.name || row.filename }),
        content: trans("confirm_uninstall_text"),
        positiveText: trans("yes"),
        negativeText: trans("no"),
        closable: false,
        onPositiveClick: async () => {
            busy.value = true;
            try {
                await uninstall(props.pluginId, props.serverId, row.project_id);
                toast("success", trans("uninstall_success", { name: row.name || row.filename }));
                await refresh();
            } catch (error) {
                toast("error", apiErrorMessage(error, trans("op_failed")));
            } finally {
                busy.value = false;
            }
        },
    });
}

defineExpose({ refresh });
onMounted(refresh);
</script>
