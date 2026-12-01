// Configuration du second passage de la porte d'analyse statique (#138) : la
// même que eslint.config.js, avec `noInlineConfig` posé dans la
// configuration. Les commentaires de configuration du candidat restent sans
// effet, et ESLint signale chacun (« '…' has no effect because you have
// 'noInlineConfig' setting in your config. ») : c'est ainsi que la porte les
// compte, par ESLint lui-même. L'option `--no-inline-config` du premier
// passage les ignore sans les signaler (essai sur ESLint 9.39.5).
import config from "./eslint.config.js";

export default [{ linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: "off" } }, ...config];
