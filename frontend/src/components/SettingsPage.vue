<!-- Admin page (slot `admin-pages`): the CurseForge API key. Stored encrypted
     in gameap-secrets server-side; the browser only ever sends it once on save
     and afterwards sees a masked hint. -->
<template>
    <n-card class="mt-4" :title="trans('settings_title')">
        <div class="max-w-xl">
            <div class="text-sm text-stone-500 dark:text-stone-400 mb-3">
                {{ trans('settings_intro') }}
            </div>

            <div v-if="loading" class="text-sm text-stone-400">{{ trans('loading') }}</div>

            <template v-else>
                <div v-if="settings && settings.api_key_set" class="mb-3 text-sm">
                    <span class="text-stone-500 dark:text-stone-400">{{ trans('settings_current') }}</span>
                    <span class="font-mono ml-1 text-stone-800 dark:text-stone-100 bg-stone-100 dark:bg-stone-800 rounded px-1.5 py-0.5">{{ settings.api_key_hint }}</span>
                </div>
                <div v-else class="mb-3 text-sm text-amber-600 dark:text-amber-400">
                    {{ trans('settings_unset') }}
                </div>

                <div v-if="settings && !settings.secrets_grant" class="mb-3 text-sm text-red-500 dark:text-red-400" role="alert">
                    {{ trans('settings_no_grant') }}
                </div>

                <n-input
                    v-model:value="newKey"
                    type="password"
                    show-password-on="click"
                    clearable
                    :placeholder="trans('settings_placeholder')"
                    @keyup.enter="save"
                />
                <div class="text-xs text-stone-400 mt-1">
                    {{ trans('settings_hint') }}
                    <a class="text-blue-500 hover:underline" href="https://console.curseforge.com" target="_blank" rel="noopener noreferrer">
                        console.curseforge.com
                    </a>
                </div>

                <div class="flex gap-2 mt-4">
                    <GButton color="blue" size="small" :disabled="busy || !newKey.trim()" @click="save">
                        <GIcon name="save" /><span class="ml-1">{{ trans('settings_save') }}</span>
                    </GButton>
                    <GButton color="white" size="small" :disabled="busy || !settings?.api_key_set" @click="verify">
                        <GIcon name="check" /><span class="ml-1">{{ trans('settings_verify') }}</span>
                    </GButton>
                    <GButton color="white" size="small" :disabled="busy || !settings?.api_key_set" @click="remove">
                        <GIcon name="trash" /><span class="ml-1">{{ trans('settings_delete') }}</span>
                    </GButton>
                </div>

                <div v-if="verifyStatus" class="mt-3 text-sm" :class="verifyOk ? 'text-green-600 dark:text-green-400' : 'text-red-500 dark:text-red-400'">
                    {{ verifyStatus }}
                </div>
                <div v-if="error" class="mt-3 text-sm text-red-500 dark:text-red-400">{{ error }}</div>

                <div class="mt-8 border-t border-stone-200 dark:border-stone-700 pt-4">
                    <div class="font-medium text-stone-700 dark:text-stone-200 mb-2">
                        <GIcon name="circle-question" /> {{ trans('tutorial_title') }}
                    </div>
                    <ol class="list-none space-y-1.5 text-sm text-stone-600 dark:text-stone-300">
                        <li>
                            1. <strong>{{ trans('tutorial_step1_strong') }}</strong>
                            <a class="text-blue-500 hover:underline" href="https://console.curseforge.com" target="_blank" rel="noopener noreferrer">{{ trans('tutorial_step1_link') }}</a>.
                        </li>
                        <li>
                            2. <strong>{{ trans('tutorial_step2_strong') }}</strong>
                            {{ trans('tutorial_step2_text') }}.
                        </li>
                        <li>
                            3. <strong>{{ trans('tutorial_step3_strong') }}</strong>
                            {{ trans('tutorial_step3_text') }}
                            <em>{{ trans('tutorial_step3_em') }}</em>
                            <code class="font-mono text-xs bg-stone-100 dark:bg-stone-800 rounded px-1 py-0.5">$2a$10$…</code>
                        </li>
                        <li>
                            4. <strong>{{ trans('tutorial_step4_strong') }}</strong>
                            {{ trans('tutorial_step4_text') }}
                            <a class="text-blue-500 hover:underline" href="https://legacy.curseforge.com/account/api-tokens" target="_blank" rel="noopener noreferrer">{{ trans('tutorial_step4_link') }}</a>
                            {{ trans('tutorial_step4_warn') }}.
                        </li>
                    </ol>
                    <img
                        :src="consoleScreenshot"
                        :alt="trans('tutorial_image_alt')"
                        class="mt-3 rounded border border-stone-200 dark:border-stone-700"
                        style="width: 380px; max-width: 100%; height: auto; display: block;"
                        loading="lazy"
                    />
                </div>
            </template>
        </div>
    </n-card>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { usePluginTrans } from "@gameap/plugin-sdk";
import { NInput } from "naive-ui";
import { getSettings, saveApiKey, deleteApiKey, verifyApiKey, apiErrorMessage } from "../api/plugin";
import type { SettingsResponse } from "../types";
import consoleScreenshot from "../assets/tutorial/console-api-keys.jpg";

// A routed plugin page gets no `pluginId` prop: PluginRouteWrapper only
// forwards $attrs (route params), and the panel's plugin context exposes the
// id via route.meta.pluginId. The provided i18n context does the lookup
// itself; providePluginTrans(PLUGIN_ID) with an empty prop would find no
// translations and render raw keys.
const { trans } = usePluginTrans();
const PLUGIN_ID = "curseforge";

const loading = ref(true);
const busy = ref(false);
const settings = ref<SettingsResponse | null>(null);
const newKey = ref("");
const verifyStatus = ref("");
const verifyOk = ref(false);
const error = ref("");

async function load(): Promise<void> {
    loading.value = true;
    error.value = "";
    try {
        settings.value = await getSettings(PLUGIN_ID);
    } catch (e) {
        error.value = apiErrorMessage(e, trans("load_failed"));
    } finally {
        loading.value = false;
    }
}

async function save(): Promise<void> {
    busy.value = true;
    error.value = "";
    verifyStatus.value = "";
    try {
        settings.value = await saveApiKey(PLUGIN_ID, newKey.value.trim());
        newKey.value = "";
    } catch (e) {
        error.value = apiErrorMessage(e, trans("op_failed"));
    } finally {
        busy.value = false;
    }
}

async function remove(): Promise<void> {
    busy.value = true;
    error.value = "";
    verifyStatus.value = "";
    try {
        settings.value = await deleteApiKey(PLUGIN_ID);
    } catch (e) {
        error.value = apiErrorMessage(e, trans("op_failed"));
    } finally {
        busy.value = false;
    }
}

async function verify(): Promise<void> {
    busy.value = true;
    error.value = "";
    try {
        const res = await verifyApiKey(PLUGIN_ID);
        verifyOk.value = res.ok;
        verifyStatus.value = trans(res.ok ? "settings_verify_ok" : `settings_verify_${res.status}`) || res.status;
    } catch (e) {
        verifyOk.value = false;
        verifyStatus.value = apiErrorMessage(e, trans("op_failed"));
    } finally {
        busy.value = false;
    }
}

onMounted(load);
</script>
