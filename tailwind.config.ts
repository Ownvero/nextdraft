import type { Config } from "tailwindcss";

// Nextdraft brand palette, sampled from the logo:
// navy #0B1728 (background / wordmark), teal #50D6D6 and deep teal #1BA1A8 (mark).
const brand = {
  50: "#ECFBFB",
  100: "#D0F5F5",
  200: "#A5EBEB",
  300: "#50D6D6",
  400: "#2FBFC4",
  500: "#1BA1A8",
  600: "#17868D",
  700: "#156C73",
  800: "#14575D",
  900: "#12474D",
  950: "#082B30",
};

// Navy-tinted neutrals so greys sit on the brand navy instead of cool zinc.
const navy = {
  50: "#F4F7FA",
  100: "#E7EDF2",
  200: "#D2DCE5",
  300: "#AEBDCB",
  400: "#8396AA",
  500: "#62768C",
  600: "#4B5D72",
  700: "#33465C",
  800: "#1E3048",
  900: "#132238",
  950: "#0B1728",
};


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
        bg: navy[950],
        surface: navy[900],
        surfaceElevated: navy[800],
        borderSubtle: navy[700],
        accent: brand[500],
        accentSoft: brand[300],
        brand,
        navy,
        // Legacy accent classes (indigo-*) and neutrals (zinc-*) map onto the brand.
        indigo: brand,
        zinc: navy,
      },
    },
  },
  plugins: [],
};

export default config;
