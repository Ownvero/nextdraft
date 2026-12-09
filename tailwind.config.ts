import type { Config } from "tailwindcss";

const config: Config = {
  corePlugins: {
    preflight: false,
  },
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: "#09090b",
        surface: "#111114",
        surfaceElevated: "#18181c",
        borderSubtle: "#242429",
        accent: "#6366f1",
        accentSoft: "#818cf8",
      },
    },
  },
  plugins: [],
};

export default config;
