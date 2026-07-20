<template>
    <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-stone-100 dark:bg-stone-700 text-sm">
            <GIcon name="cube" size="sm" class="text-stone-400" />
            <span class="text-stone-500 dark:text-stone-400">{{ trans('header_loader') }}:</span>
            <span class="font-medium text-stone-700 dark:text-stone-200 capitalize">{{ loader.value }}</span>
        </span>

        <span
            v-if="mcVersion"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-stone-100 dark:bg-stone-700 text-sm"
        >
            <span class="text-stone-500 dark:text-stone-400">{{ trans('header_mc_version') }}:</span>
            <span class="font-medium text-stone-700 dark:text-stone-200">{{ mcVersion }}</span>
        </span>

        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-lime-100 dark:bg-lime-900 text-sm text-lime-800 dark:text-lime-300">
            <GIcon name="check" size="sm" />
            <span>{{ trans('header_installed') }}: {{ installedCount }}</span>
        </span>
    </div>
</template>

<script setup lang="ts">
import { usePluginTrans } from "@gameap/plugin-sdk";
import type { LoaderInfo } from "../types";

defineProps<{
    loader: LoaderInfo;
    mcVersion: string;
    installedCount: number;
}>();

const { trans } = usePluginTrans();
</script>
