import { AUTOPILOT_LOCALE_OPTIONS, normalizeAutopilotLocale } from "../../lib/autopilotLocales";
import { Dropdown } from "../ui/Dropdown";

export function AutopilotLocaleField({ value, onChange, disabled }: {
  value: string;
  onChange: (locale: string) => void;
  disabled?: boolean;
}) {
  const locale = normalizeAutopilotLocale(value);
  const selected = AUTOPILOT_LOCALE_OPTIONS.find(option => option.value.toLowerCase() === locale.toLowerCase());
  return <Dropdown label="Language (Region)" placeholder="Search language or region…" options={AUTOPILOT_LOCALE_OPTIONS}
    value={selected?.value ?? locale} onChange={onChange} disabled={disabled} />;
}
