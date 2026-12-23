/// <reference types="vitest/config" />
import {defineConfig, type Plugin} from 'vite';
import jahiaFederationPlugin from '@jahia/vite-federation-plugin';
import sbom from 'rollup-plugin-sbom';

// Vitest reuses this file: the federation plugin rewrites the shared imports for the
// app-shell runtime, so it is only used for the production build.
const isVitest = Boolean(process.env.VITEST);

// pom.xml leaves the source maps out of the jar: keep them for debugging a build, but do not reference them
// from the bundles (the federation plugin turns `build.sourcemap` on).
const hiddenSourceMaps = (): Plugin => ({
    name: 'hidden-source-maps',
    config: () => ({build: {sourcemap: 'hidden'}})
});

export default defineConfig({
    build: {
        outDir: 'src/main/resources/javascript/apps'
    },
    plugins: isVitest ? [] : [
        jahiaFederationPlugin({
            exposes: {
                './init': './src/javascript/init.jsx'
            }
        }),
        sbom({specVersion: '1.4', rootComponentType: 'library', outDir: 'bom'}),
        hiddenSourceMaps()
    ],
    test: {
        environment: 'jsdom',
        setupFiles: ['./vitest.setup.js'],
        include: ['src/javascript/**/*.{spec,test}.{js,jsx}'],
        css: false,
        // Moonstone imports its stylesheet: let Vite process it instead of Node
        server: {deps: {inline: ['@jahia/moonstone']}},
        coverage: {
            provider: 'v8',
            include: ['src/javascript/**/*.{js,jsx}'],
            exclude: ['src/javascript/**/*.gql-*.js', 'src/javascript/**/*.{spec,test}.{js,jsx}'],
            reporter: ['lcov', 'text-summary']
        }
    }
});
