// Mirrors the shared GameAP plugin build (see plugin-tickets/frontend):
// panel-provided libraries are externalized and rewritten to window.* globals.

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { resolve } from 'path';

function globalExternalsPlugin() {
    const globals = {
        'vue': 'window.Vue',
        'vue-router': 'window.VueRouter',
        'pinia': 'window.Pinia',
        'axios': 'window.axios',
        'naive-ui': 'window.NaiveUI',
    };

    return {
        name: 'global-externals',
        renderChunk(code) {
            let result = code;
            for (const [moduleId, globalVar] of Object.entries(globals)) {
                const importRegex = new RegExp(
                    `import\\s*\\{([^}]+)\\}\\s*from\\s*["']${moduleId}["'];?`,
                    'g'
                );
                result = result.replace(importRegex, (_, imports) => {
                    const importList = imports.split(',').map(i => i.trim());
                    const assignments = importList.map(i => {
                        const parts = i.split(/\s+as\s+/);
                        const original = parts[0].trim();
                        const alias = parts.length === 2 ? parts[1].trim() : original;
                        return `${alias} = ${globalVar}?.${original}`;
                    }).join(', ');
                    return `const ${assignments};`;
                });

                const importStarRegex = new RegExp(
                    `import\\s*\\*\\s*as\\s*(\\w+)\\s*from\\s*["']${moduleId}["'];?`,
                    'g'
                );
                result = result.replace(importStarRegex, (_, name) => {
                    return `const ${name} = ${globalVar};`;
                });

                const importDefaultRegex = new RegExp(
                    `import\\s+(\\w+)\\s*from\\s*["']${moduleId}["'];?`,
                    'g'
                );
                result = result.replace(importDefaultRegex, (_, name) => {
                    return `const ${name} = ${globalVar};`;
                });
            }
            return { code: result, map: null };
        }
    };
}

function wrapInIIFEPlugin() {
    return {
        name: 'wrap-iife',
        generateBundle(options, bundle) {
            for (const fileName of Object.keys(bundle)) {
                const chunk = bundle[fileName];
                if (chunk.type === 'chunk' && chunk.code) {
                    // The bundle ends with a multi-line re-export block
                    // (`export {\n  $0 as curseForgePlugin\n};`). `\w+` would
                    // match `$0` only if `$` counted (\w excludes it), so the
                    // original pattern silently never matched and the IIFE
                    // wrap never ran — every top-level name then collided
                    // with the other plugins' when the panel concatenated
                    // the bundles ("Identifier 'o' has already been declared").
                    const exportMatch = chunk.code.match(/export\s*\{\s*([A-Za-z_$][\w$]*)\s+as\s+([A-Za-z_$][\w$]*)\s*\};?\s*$/s);
                    if (exportMatch) {
                        const [fullExport, internalName, exportedName] = exportMatch;
                        const codeWithoutExport = chunk.code.replace(fullExport, '').trim();
                        chunk.code = `const ${exportedName} = (function() {\n${codeWithoutExport}\nreturn ${internalName};\n})();\nexport { ${exportedName} };`;
                    }
                }
            }
        }
    };
}

export default defineConfig({
    plugins: [vue()],
    build: {
        lib: {
            entry: resolve(process.cwd(), 'src/index.ts'),
            formats: ['es'],
            fileName: () => 'plugin.js',
        },
        outDir: 'dist',
        emptyOutDir: true,
        // Inline imported images (the tutorial screenshot) as data: URIs so the
        // panel's single-file bundle stays self-contained (it only embeds
        // plugin.js / plugin.css).
        assetsInlineLimit: 100000000,
        rollupOptions: {
            external: ['vue', 'vue-router', 'pinia', 'axios', 'naive-ui'],
            output: {
                globals: {
                    vue: 'Vue',
                    'vue-router': 'VueRouter',
                    pinia: 'Pinia',
                    axios: 'axios',
                    'naive-ui': 'NaiveUI',
                },
            },
            plugins: [globalExternalsPlugin(), wrapInIIFEPlugin()],
        },
    },
    resolve: {
        alias: {
            '@': resolve(process.cwd(), 'src'),
        },
    },
});
