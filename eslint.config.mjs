// ============================================================
//  NovaChat: правила линтера (ESLint, flat-конфиг).
//  Серверный код (server.js, lib, scripts) — CommonJS и Node.js.
//  Клиентский код (public/) — обычные скрипты в браузере.
//  Когда появляется новый глобальный объект из public/,
//  добавь его в NOVA_GLOBALS, иначе линтер сообщит no-undef.
// ============================================================

import js from "@eslint/js";
import globals from "globals";

const NOVA_GLOBALS = {
  NovaI18n: "readonly",
  NovaDB: "readonly",
  NovaAuth: "readonly",
  NovaAccount: "readonly",
  NovaReports: "readonly",
  NovaSecurity: "readonly",
  NovaMedia: "readonly",
  NovaChats: "readonly",
  NovaUserView: "readonly",
  NovaGroups: "readonly",
  NovaSupport: "readonly",
  NovaPrivacy: "readonly",
  NovaAnimations: "readonly",
  NovaChatSettings: "readonly",
  qrcode: "readonly",
};

export default [
  {
    ignores: ["node_modules/", "data/", "coverage/**"],
  },

  js.configs.recommended,

  // Правила, общие для всех файлов
  {
    rules: {
      "no-unused-vars": [
        "warn",
        { argsIgnorePattern: "^_", caughtErrors: "none" },
      ],
      "prefer-const": "warn",
      "no-var": "error",
      eqeqeq: ["error", "always"],
    },
  },

  // Сервер и вспомогательный код на Node.js
  {
    files: ["server.js", "lib//*.js", "scripts//*.js", "test/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: globals.node,
    },
    rules: {
      // В серверных регулярках намеренно ищутся управляющие символы
      "no-control-regex": "off",
    },
  },

  // Клиент: скрипты в браузере
  {
    files: ["public/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "script",
      globals: { ...globals.browser, ...NOVA_GLOBALS },
    },
  },

  // Сам конфиг
  {
    files: ["*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: globals.node,
    },
  },
];
