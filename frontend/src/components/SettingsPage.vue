<!-- Admin page (slot `admin-pages`): the CurseForge API key. Stored encrypted
     in gameap-secrets server-side; the browser only ever sends it once on save
     and afterwards sees a masked hint. -->
<template>
    <n-card class="mt-4" :title="trans('settings_title')">
        <div class="max-w-xl">
            <div class="text-sm mb-3" style="color: var(--gameap-text-muted)">
                {{ trans('settings_intro') }}
            </div>

            <div v-if="loading" class="text-sm" style="color: var(--gameap-text-faint)">{{ trans('loading') }}</div>

            <template v-else>
                <div v-if="settings && settings.api_key_set" class="mb-3 text-sm">
                    <span style="color: var(--gameap-text-muted)">{{ trans('settings_current') }}</span>
                    <span class="font-mono ml-1 rounded px-1.5 py-0.5" style="color: var(--gameap-text); background: var(--gameap-surface-hover)">{{ settings.api_key_hint }}</span>
                </div>
                <div v-else class="mb-3 text-sm" style="color: var(--gameap-warning-soft-text)">
                    {{ trans('settings_unset') }}
                </div>

                <div v-if="settings && !settings.secrets_grant" class="mb-3 text-sm" style="color: var(--gameap-danger)" role="alert">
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
                <div class="text-xs mt-1" style="color: var(--gameap-text-faint)">
                    {{ trans('settings_hint') }}
                    <a style="color: var(--gameap-info-soft-text); text-decoration: underline;" href="https://console.curseforge.com" target="_blank" rel="noopener noreferrer">
                        console.curseforge.com
                    </a>
                </div>

                <div class="flex gap-2 mt-4">
                    <GButton color="green" size="small" :loading="busy" :disabled="busy || !newKey.trim()" @click="save">
                        <GIcon name="save" /><span class="ml-1">{{ trans('settings_save') }}</span>
                    </GButton>
                    <GButton color="white" size="small" :loading="busy" :disabled="busy || !settings?.api_key_set" @click="verify">
                        <GIcon name="check" /><span class="ml-1">{{ trans('settings_verify') }}</span>
                    </GButton>
                    <GButton color="red" size="small" :loading="busy" :disabled="busy || !settings?.api_key_set" @click="remove">
                        <GIcon name="trash" /><span class="ml-1">{{ trans('settings_delete') }}</span>
                    </GButton>
                </div>

                <div v-if="verifyStatus" class="mt-3 text-sm" :style="verifyOk ? 'color: var(--gameap-success-soft-text)' : 'color: var(--gameap-danger)'">
                    {{ verifyStatus }}
                </div>
                <div v-if="error" class="mt-3 text-sm" style="color: var(--gameap-danger)">{{ error }}</div>

                <div class="mt-8 pt-4" style="border-top: 1px solid var(--gameap-border)">
                    <div class="font-medium mb-2" style="color: var(--gameap-text-secondary)">
                        <GIcon name="circle-question" /> {{ trans('tutorial_title') }}
                    </div>
                    <ol class="list-none space-y-1.5 text-sm" style="color: var(--gameap-text-secondary)">
                        <li>
                            1. <strong>{{ trans('tutorial_step1_strong') }}</strong> <a style="color: var(--gameap-info-soft-text); text-decoration: underline;" href="https://console.curseforge.com" target="_blank" rel="noopener noreferrer">{{ trans('tutorial_step1_link') }}</a>.
                        </li>
                        <li>
                            2. <strong>{{ trans('tutorial_step2_strong') }}</strong> {{ trans('tutorial_step2_text') }}.
                        </li>
                        <li>
                            3. <strong>{{ trans('tutorial_step3_strong') }}</strong> {{ trans('tutorial_step3_text') }} <em>{{ trans('tutorial_step3_em') }}</em> <code class="font-mono text-xs rounded px-1 py-0.5" style="background: var(--gameap-surface-hover)">$2a$10$…</code>
                        </li>
                        <li>
                            4. <strong>{{ trans('tutorial_step4_strong') }}</strong> {{ trans('tutorial_step4_text') }} <a style="color: var(--gameap-info-soft-text); text-decoration: underline;" href="https://legacy.curseforge.com/account/api-tokens" target="_blank" rel="noopener noreferrer">{{ trans('tutorial_step4_link') }}</a> {{ trans('tutorial_step4_warn') }}.
                        </li>
                    </ol>
                    <img
                        :src="consoleScreenshot"
                        :alt="trans('tutorial_image_alt')"
                        class="mt-3 rounded border"
                        style="border-color: var(--gameap-border); width: 640px; max-width: 100%; height: auto; display: block;"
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
