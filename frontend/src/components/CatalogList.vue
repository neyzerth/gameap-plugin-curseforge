<template>
    <div>
        <div class="flex flex-wrap items-center gap-2 mb-4">
            <div style="flex:1 1 260px;min-width:200px;max-width:28rem">
                <n-input
                    v-model:value="query"
                    :placeholder="trans('search_placeholder')"
                    clearable
                    @update:value="onSearchInput"
                >
                    <template #prefix>
                        <GIcon name="search" size="sm" class="text-stone-400" />
                    </template>
                </n-input>
            </div>
            <div v-if="categoryOptions.length" style="flex:0 1 320px;min-width:200px;max-width:100%">
                <n-select
                    v-model:value="selectedCategories"
                    :options="categoryOptions"
                    :render-label="renderCategoryLabel"
                    :render-tag="renderCategoryTag"
                    multiple
                    filterable
                    clearable
                    max-tag-count="responsive"
                    :placeholder="trans('filter_categories')"
                    @update:value="onCategoryChange"
                />
            </div>
        </div>

        <GDataTable :columns="columns" :data="hits" :loading="loading" :pagination="false" :scroll-x="930">
            <template #loading>
                <Loading />
            </template>
            <template #empty>
                <GEmpty :description="trans('empty_catalog')" />
            </template>
        </GDataTable>

        <div v-if="pageCount > 1" class="flex justify-center mt-4">
            <n-pagination v-model:page="page" :page-count="pageCount" @update:page="reload" />
        </div>
    </div>
</template>

<script setup lang="ts">
import { h, ref, computed, resolveComponent, onMounted } from "vue";
import { NInput, NSelect, NPagination, NTag } from "naive-ui";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { search, getCategories, iconProxyUrl, apiErrorMessage } from "../api/plugin";
import { formatNumber, timeAgo, categoryLabel } from "../lib/format";
import { categoryIconSvg } from "../lib/categoryIcons";
import type { ModrinthHit } from "../types";

const props = defineProps<{
    pluginId: string;
    serverId: number;
    loader: string;
    gameVersion: string;
    installedIds: string[];
}>();

const emit = defineEmits<{
    (e: "install", projectId: string, versionId?: string): void;
    (e: "open-versions", projectId: string, installedVersionId: string, name: string): void;
    (e: "open-details", hit: ModrinthHit): void;
}>();

const { trans } = usePluginTrans();
const GButton = resolveComponent("GButton");
const GIcon = resolveComponent("GIcon");

const ICON_STYLE =
    "width:40px;height:40px;min-width:40px;object-fit:cover;border-radius:6px;background:rgba(120,120,120,0.12)";

const LIMIT = 20;
const query = ref("");
const sortIndex = ref("relevance");
const page = ref(1);
const loading = ref(false);
const hits = ref<ModrinthHit[]>([]);
const totalHits = ref(0);
const selectedCategories = ref<string[]>([]);
const categoryOptions = ref<{ label: string; value: string }[]>([]);
let debounce = 0;

// Category select rendering: show each category's Modrinth icon before its label, both in the
// dropdown rows (render-label) and on the selected chips (render-tag). Icons are static SVG
// strings injected via innerHTML; the wrapping span fixes the pixel size and shrink-0 keeps it
// from squishing in the flex row.
type CategoryOption = { label?: string; value?: string | number };

const categoryIcon = (slug: string, px = 16) =>
    h("span", {
        class: "inline-flex items-center justify-center shrink-0",
        style: `width:${px}px;height:${px}px`,
        innerHTML: categoryIconSvg(slug),
    });

const renderCategoryLabel = (option: CategoryOption) =>
    h("div", { class: "flex items-center gap-2" }, [
        categoryIcon(String(option.value)),
        h("span", { class: "truncate" }, option.label as string),
    ]);

const renderCategoryTag = ({ option, handleClose }: { option: CategoryOption; handleClose: () => void }) =>
    h(
        NTag,
        {
            size: "small",
            closable: true,
            // preventDefault keeps the close click from toggling the select popover / stealing focus
            onMousedown: (e: MouseEvent) => e.preventDefault(),
            onClose: (e: MouseEvent) => {
                e.stopPropagation();
                handleClose();
            },
        },
        {
            default: () =>
                h("span", { class: "inline-flex items-center gap-1" }, [
                    categoryIcon(String(option.value), 14),
                    h("span", option.label as string),
                ]),
        }
    );

const pageCount = computed(() => Math.min(Math.ceil(totalHits.value / LIMIT), 500));
const installedSet = computed(() => new Set(props.installedIds));

function setSort(index: string): void {
    sortIndex.value = sortIndex.value === index ? "relevance" : index;
    page.value = 1;
    reload();
}

// Sortable column header. Modrinth sorts one direction per index, so a click just activates
// that index (descending); clicking the active column again clears back to relevance.
// naive-ui accepts a function `title`, used here to mark the active column with a caret.
function sortableHeader(labelKey: string, index: string) {
    return () =>
        h(
            "span",
            {
                class: "inline-flex items-center gap-1 cursor-pointer select-none hover:text-blue-500",
                onClick: () => setSort(index),
            },
            [
                trans(labelKey),
                sortIndex.value === index ? h("span", { class: "text-blue-500 text-xs" }, "▾") : null,
            ]
        );
}

const columns = computed(() => [
    {
        title: "",
        key: "icon",
        width: 56,
        render(row: ModrinthHit) {
            return h("img", {
                src: iconProxyUrl(props.pluginId, props.serverId, row.icon_url),
                width: 40,
                height: 40,
                // Inline style, not Tailwind: the panel purges utilities it doesn't
                // use (object-cover/w-10/h-10 are absent), which would let the row
                // height stretch the icon. CSP style-src allows 'unsafe-inline'.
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
        key: "title",
        render(row: ModrinthHit) {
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
                    row.title
                ),
                h(
                    "div",
                    {
                        class: "text-xs text-stone-500 dark:text-stone-400",
                        // line-clamp-2 is purged from the panel CSS; clamp inline instead.
                        style: "display:-webkit-box;-webkit-line-clamp:2;line-clamp:2;-webkit-box-orient:vertical;overflow:hidden",
                    },
                    row.description
                ),
                h("div", { class: "text-xs text-stone-400 mt-0.5" }, trans("by_author", { author: row.author || "—" })),
            ]);
        },
    },
    {
        title: sortableHeader("col_downloads", "downloads"),
        key: "downloads",
        width: 110,
        render(row: ModrinthHit) {
            return h("span", { class: "inline-flex items-center gap-1 text-stone-600 dark:text-stone-300" }, [
                h(GIcon, { name: "download", size: "sm", class: "text-stone-400" }),
                formatNumber(row.downloads),
            ]);
        },
    },
    {
        title: sortableHeader("col_followers", "follows"),
        key: "follows",
        width: 110,
        render(row: ModrinthHit) {
            return h("span", { class: "inline-flex items-center gap-1 text-stone-600 dark:text-stone-300" }, [
                h(GIcon, { name: "heart", size: "sm", class: "text-stone-400" }),
                formatNumber(row.follows),
            ]);
        },
    },
    {
        title: sortableHeader("col_updated", "updated"),
        key: "date_modified",
        width: 130,
        render(row: ModrinthHit) {
            return h("span", { class: "text-stone-500 dark:text-stone-400 text-sm" }, timeAgo(row.date_modified));
        },
    },
    {
        title: trans("col_actions"),
        key: "actions",
        width: 210,
        render(row: ModrinthHit) {
            if (installedSet.value.has(row.project_id)) {
                return h(
                    GButton,
                    { color: "gray", size: "small", disabled: true },
                    () => [h(GIcon, { name: "check", class: "mr-1" }), trans("action_installed")]
                );
            }
            return h("div", { class: "flex gap-1" }, [
                h(
                    GButton,
                    { color: "blue", size: "small", onClick: () => emit("install", row.project_id, undefined) },
                    () => [h(GIcon, { name: "download", class: "mr-1" }), trans("action_install")]
                ),
                h(
                    GButton,
                    { color: "white", size: "small", onClick: () => emit("open-versions", row.project_id, "", row.title) },
                    () => [h(GIcon, { name: "list" })]
                ),
            ]);
        },
    },
]);

function onSearchInput(): void {
    window.clearTimeout(debounce);
    debounce = window.setTimeout(() => {
        page.value = 1;
        reload();
    }, 400);
}

function onCategoryChange(): void {
    page.value = 1;
    reload();
}

async function reload(): Promise<void> {
    loading.value = true;
    try {
        const res = await search(props.pluginId, props.serverId, {
            loader: props.loader,
            q: query.value || undefined,
            game_version: props.gameVersion || undefined,
            offset: (page.value - 1) * LIMIT,
            limit: LIMIT,
            index: sortIndex.value,
            categories: selectedCategories.value.length ? selectedCategories.value : undefined,
        });
        hits.value = res.hits || [];
        totalHits.value = res.total_hits || 0;
    } catch (error) {
        (window as unknown as { $message?: { error: (m: string) => void } }).$message?.error(
            apiErrorMessage(error, trans("load_failed"))
        );
        hits.value = [];
        totalHits.value = 0;
    } finally {
        loading.value = false;
    }
}

async function loadCategories(): Promise<void> {
    try {
        const cats = await getCategories(props.pluginId, props.serverId);
        categoryOptions.value = cats
            .filter((c) => c.header === "categories" && c.project_type === "mod")
            .map((c) => ({ value: c.name, label: categoryLabel(c.name, trans) }))
            .sort((a, b) => a.label.localeCompare(b.label));
    } catch {
        // The catalogue still works without the category filter; ignore load errors.
    }
}

onMounted(() => {
    void loadCategories();
    void reload();
});
</script>
