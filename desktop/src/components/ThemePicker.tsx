import { Check } from "lucide-react";
import { useT } from "../i18n";
import { UI_THEMES, useThemeStore } from "../ui-theme";

export default function ThemePicker() {
  const t = useT();
  const { theme, setTheme } = useThemeStore();
  return (
    <fieldset>
      <legend className="section-title">{t("settings.theme")}</legend>
      <div className="theme-options">
        {UI_THEMES.map((id) => (
          <label key={id} className="theme-option">
            <input
              type="radio"
              className="sr-only"
              name="appearance"
              checked={id === theme}
              onChange={() => setTheme(id)}
            />
            <span aria-hidden="true" data-theme={id} className="theme-preview">
              <span /><span /><span /><span />
            </span>
            <span className="theme-label">
              {t(`settings.theme.${id}`)}
              {id === theme && <Check size={16} aria-hidden="true" />}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
