import js from "@eslint/js";
import parser from "@babel/eslint-parser";
import globals from "globals";
export default [
  {
    ignores: [
      "node_modules/**",
      "plugin/**",
      ".local/**",
      "dist/**",
      "test-results/**",
    ],
  },
  {
    files: ["**/*.{js,mjs,ts,tsx}"],
    languageOptions: {
      parser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { parserOpts: { plugins: ["typescript", "jsx"] } },
      },
      globals: { ...globals.browser, ...globals.worker, ...globals.node },
    },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": "off",
      "no-undef": "off",
      "no-redeclare": "off",
      "no-useless-assignment": "off",
      "no-control-regex": "off",
    },
  },
];
