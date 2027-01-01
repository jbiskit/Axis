import { Dropdown } from "./Dropdown";
import { usePickOptions, type PickOption } from "./Picker";
import "../../styles/ca-viewer.css";

/** Dropdown with a search box and a checkbox per option; ticked items stay at the top, with a compact removable list below. */
export function MultiPicker({
  label,
  value,
  names,
  local,
  search,
  onChange,
  onName,
}: {
  label: string;
  value: string[];
  names: Record<string, string>;
  local?: PickOption[];
  search: (query: string) => Promise<PickOption[]>;
  onChange: (next: string[]) => void;
  onName: (option: PickOption) => void;
}) {
  const { items, ...lookup } = usePickOptions(search, local, value.map(id => ({ id, label: names[id] ?? id })));
  const toggle = (option: PickOption) => {
    if (value.includes(option.id)) return onChange(value.filter((item) => item !== option.id));
    onName(option);
    onChange([...value, option.id]);
  };
  return (
    <div className="ca-targets">
      <span className="ca-targets-label">{label}</span>
      <Dropdown {...lookup} label={label} value={value} placeholder="Search" onChange={id => {
        const option = items.find(item => item.id === id);
        if (option) toggle(option);
      }} />
      {value.length ? (
        <ul className="ca-picked">
          {value.map((id) => (
            <li key={id} title={names[id] ?? id}>
              <span>{names[id] ?? id}</span>
              <button type="button" aria-label={`Remove ${names[id] ?? id}`} onClick={() => onChange(value.filter((item) => item !== id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
