import { useEffect, useState } from "react";
import { Dropdown, type DropdownOption } from "./Dropdown";

type Source = {
  id: number;
  select: HTMLSelectElement;
  label: string;
  options: DropdownOption[];
  query: string;
  navigation: string;
};

function singleSelect(target: EventTarget | null): target is HTMLSelectElement {
  return target instanceof HTMLSelectElement && !target.multiple && target.size <= 1 && !target.matches(":disabled");
}

// Enhance the rendered options, including fragments and dynamic optgroups. The actual
// select remains the source of truth for labels, sizing, validation and change events.
export function SelectDropdowns() {
  const [source, setSource] = useState<Source | null>(null);
  useEffect(() => {
    let sequence = 0;
    function open(select: HTMLSelectElement, query = "", navigation = "") {
      select.focus({ preventScroll: true });
      const caption = Array.from(select.labels[0]?.childNodes ?? []).find(node =>
        !node.contains(select) && node.textContent?.trim());
      const label = select.getAttribute("aria-label") || select.title ||
        caption?.textContent?.trim() || select.selectedOptions[0]?.label || "Options";
      const options = Array.from(select.options, option => ({
        value: option.value, label: option.label, disabled: option.matches(":disabled"),
        group: option.parentElement instanceof HTMLOptGroupElement ? option.parentElement.label : undefined,
      }));
      // Focus can blur a previous menu in this same event. Give the next one fresh search state.
      setSource({ id: ++sequence, select, label, options, query, navigation });
    }

    function press(event: MouseEvent) {
      const select = event.target;
      if (event.defaultPrevented || event.button !== 0 || !singleSelect(select)) return;
      event.preventDefault();
      if (select.hasAttribute("data-dropdown-open")) {
        select.focus({ preventScroll: true });
        setSource(null);
      } else open(select);
    }

    function key(event: KeyboardEvent) {
      if (!singleSelect(event.target) || event.defaultPrevented || event.isComposing || event.ctrlKey || event.metaKey) return;
      if (event.altKey && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const navigation = ["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key);
      const text = !event.altKey && event.key.length === 1 && event.key !== " " ? event.key : "";
      if (!navigation && !text && !["Enter", " ", "F4"].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      open(event.target, text, navigation && !event.altKey ? event.key : "");
    }

    document.addEventListener("mousedown", press);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("mousedown", press);
      document.removeEventListener("keydown", key, true);
    };
  }, []);

  useEffect(() => {
    if (!source) return;
    const { select } = source;
    select.dataset.dropdownOpen = "";
    const close = () => setSource(null);
    // Don't leave an old selection menu over a different tenant, form, or set of options.
    const changes = new MutationObserver(close);
    changes.observe(select, { childList: true, subtree: true, characterData: true, attributes: true,
      attributeFilter: ["disabled", "label", "value"] });
    const size = new ResizeObserver(() => { if (!select.getClientRects().length) close(); });
    size.observe(select);
    return () => {
      delete select.dataset.dropdownOpen;
      changes.disconnect();
      size.disconnect();
    };
  }, [source]);

  if (!source) return null;
  const { select, label, options } = source;
  return <Dropdown key={source.id} label={label} value={select.value} options={options} placeholder="Filter options…"
    native={{ ...source, close: () => setSource(null) }}
    onChange={value => {
      if (!singleSelect(select) || !select.isConnected || select.value === value) return;
      const option = Array.from(select.options).find(item => item.value === value && !item.matches(":disabled"));
      if (!option) return;
      select.selectedIndex = option.index;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }} />;
}
