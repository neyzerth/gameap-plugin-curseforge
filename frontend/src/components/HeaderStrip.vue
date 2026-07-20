<template>
    <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-stone-100 dark:bg-stone-700 text-sm">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-stone-400 shrink-0" aria-hidden="true">
                <path d="m19 5 3-3" />
                <path d="m2 22 3-3" />
                <path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" />
                <path d="M7.5 13.5 10 11" />
                <path d="M10.5 16.5 13 14" />
                <path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" />
            </svg>
            <span class="text-stone-500 dark:text-stone-400">{{ trans('header_loader') }}:</span>
            <span class="font-medium text-stone-700 dark:text-stone-200 capitalize">{{ loader.value }}</span>
        </span>

        <span
            v-if="mcVersion"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-stone-100 dark:bg-stone-700 text-sm"
        >
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="text-stone-400 shrink-0" aria-hidden="true">
                <path d="m14 13-8.381 8.38a1 1 0 0 1-3.001-3L11 9.999" />
                <path d="M15.973 4.027A13 13 0 0 0 5.902 2.373c-1.398.342-1.092 2.158.277 2.601a19.9 19.9 0 0 1 5.822 3.024" />
                <path d="M16.001 11.999a19.9 19.9 0 0 1 3.024 5.824c.444 1.369 2.26 1.676 2.603.278A13 13 0 0 0 20 8.069" />
                <path d="M18.352 3.352a1.205 1.205 0 0 0-1.704 0l-5.296 5.296a1.205 1.205 0 0 0 0 1.704l2.296 2.296a1.205 1.205 0 0 0 1.704 0l5.296-5.296a1.205 1.205 0 0 0 0-1.704z" />
            </svg>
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
