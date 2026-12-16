/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      borderRadius: { md: "6px", lg: "8px", xl: "12px" },
      colors: {
        morandi: {
          "page": "rgb(var(--color-page) / <alpha-value>)",
          "card": "rgb(var(--color-card) / <alpha-value>)",
          "sidebar": "rgb(var(--color-sidebar) / <alpha-value>)",
          "sidebar-active": "rgb(var(--color-sidebar-active) / <alpha-value>)",
          "accent": "rgb(var(--color-accent) / <alpha-value>)",
          "accent-hover": "rgb(var(--color-accent-hover) / <alpha-value>)",
          "accent-light": "rgb(var(--color-accent-light) / <alpha-value>)",
          "on-accent": "rgb(var(--color-on-accent) / <alpha-value>)",
          "text": "rgb(var(--color-text) / <alpha-value>)",
          "text-secondary": "rgb(var(--color-text-secondary) / <alpha-value>)",
          "text-muted": "rgb(var(--color-text-muted) / <alpha-value>)",
          "border": "rgb(var(--color-border) / <alpha-value>)",
          "border-light": "rgb(var(--color-border-light) / <alpha-value>)",
          "success": "rgb(var(--color-success) / <alpha-value>)",
          "success-light": "rgb(var(--color-success-light) / <alpha-value>)",
          "warning": "rgb(var(--color-warning) / <alpha-value>)",
          "warning-light": "rgb(var(--color-warning-light) / <alpha-value>)",
          "danger": "rgb(var(--color-danger) / <alpha-value>)",
          "danger-light": "rgb(var(--color-danger-light) / <alpha-value>)",
          "drag-over": "rgb(var(--color-drag-over) / <alpha-value>)",
          "hover": "rgb(var(--color-hover) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: ["var(--app-font)"],
      },
      boxShadow: {
        morandi: "0 2px 5px -3px rgb(var(--shadow))",
        "morandi-md": "0 6px 18px -4px rgb(var(--shadow))",
        "morandi-lg": "0 16px 52px rgb(var(--shadow))",
      },
    },
  },
  plugins: [],
};
