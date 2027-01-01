import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import "../../styles/dropdown.css";

export type DropdownOption = {
  value: string;
  label: string;
  group?: string;
  detail?: string;
  disabled?: boolean;
};

type Props = {
  label: string;
  value: string | string[];
  options: readonly DropdownOption[];
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
  disabled?: boolean;
  maxLength?: number;
  showCodes?: boolean;
  allowCustom?: boolean;
  // Remote lookups supply ranked results and their own display name.
  display?: string;
  onSearch?: (query: string | null) => void;
  loading?: boolean;
  acceptTyped?: (text: string) => boolean;
  // A regular select keeps its own trigger, layout, labels and form behavior.
  native?: { select: HTMLSelectElement; query: string; navigation: string; close: () => void };
};

export function Dropdown({
  label, value, options, onChange, id, placeholder, disabled, maxLength, showCodes, allowCustom,
  display, onSearch, loading, acceptTyped, native,
}: Props) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState<string | null>(native?.query ?? null);
  const [cursor, setCursor] = useState<string | null>(null);
  const open = query !== null && !disabled;
  const term = query?.trim().toLowerCase();
  const multiple = Array.isArray(value);
  const selected = !multiple && options.find(item => item.value === value);
  const choices = options.filter(item => !term || onSearch ||
    [item.label, item.value, item.detail, item.group].some(s => s?.toLowerCase().includes(term)));
  const typed = allowCustom && !multiple ? value : query?.trim();
  const custom = typed && (allowCustom || acceptTyped?.(typed)) && !choices.some(o => o.value === typed)
    ? { value: typed, label: "Use “" + typed + "”" } : null;
  if (custom) choices.push(custom);
  const enabled = choices.filter(item => !item.disabled);
  const match = !allowCustom && term
    ? enabled.find(item => item.label.toLowerCase() === term || item.value.toLowerCase() === term) ?? enabled[0]
    : undefined;
  const active = enabled.find(item => item.value === cursor) ?? match;
  const activeIndex = active ? choices.indexOf(active) : -1;
  const anchor = native?.select ?? input.current;

  function search(text: string | null) {
    setCursor(null);
    setQuery(text);
    onSearch?.(text);
  }
  function close(restore = false) {
    search(null);
    native?.close();
    if (restore) native?.select.focus({ preventScroll: true });
  }
  function show() {
    search("");
    input.current?.select();
  }
  function pick(item: DropdownOption) {
    if (item.disabled) return;
    if (!multiple) close(true);
    onChange(item.value);
  }
  function move(key: string) {
    if (key === "Home" || key === "PageUp") return setCursor(enabled[0]?.value ?? null);
    if (key === "End" || key === "PageDown") return setCursor(enabled[enabled.length - 1]?.value ?? null);
    const direction = key === "ArrowDown" || key === "ArrowRight" ? 1 : -1;
    const index = enabled.findIndex(item => item === (active || selected));
    const next = index < 0 ? direction > 0 ? 0 : enabled.length - 1 : (index + direction + enabled.length) % enabled.length;
    setCursor(enabled[next]?.value ?? null);
  }

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const menu = panel.current!;
    const box = anchor.getBoundingClientRect();
    const above = box.top - 10, below = window.innerHeight - box.bottom - 10;
    // A top-layer menu can escape a scrolling editor while staying inside a modal dialog.
    if (menu.showPopover && !menu.matches(":popover-open")) menu.showPopover();
    menu.style.setProperty("--dropdown-anchor", box.width + "px");
    menu.style.width = menu.offsetWidth + "px";
    const left = box.left + box.right > window.innerWidth ? box.right - menu.offsetWidth : box.left;
    menu.style.left = Math.max(6, Math.min(left, window.innerWidth - menu.offsetWidth - 6)) + "px";
    const flip = below < (onSearch ? 300 : menu.offsetHeight) && above > below;
    menu.style.maxHeight = Math.max(0, flip ? above : below) + "px";
    if (flip) menu.style.bottom = window.innerHeight - box.top + 4 + "px";
    else menu.style.top = box.bottom + 4 + "px";
    if (native) {
      input.current?.focus({ preventScroll: true });
      if (native.navigation) move(native.navigation);
    }
    const dismiss = (event: Event) => {
      if (event.target !== anchor && (!(event.target instanceof Node) || !menu.contains(event.target))) close();
    };
    window.addEventListener("resize", dismiss);
    document.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      document.removeEventListener("scroll", dismiss, true);
    };
  }, [open, anchor]);

  useLayoutEffect(() => {
    if (!open) return;
    const row = activeIndex < 0 ? panel.current?.querySelector('[aria-selected="true"]') : document.getElementById(listId + "-" + activeIndex);
    row?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex, listId]);

  function keyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (multiple && !open && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      show();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp" ||
        open && !query && (["Home", "End", "PageUp", "PageDown"].includes(e.key) ||
          native && (e.key === "ArrowLeft" || e.key === "ArrowRight"))) {
      e.preventDefault();
      e.stopPropagation();
      if (!open) show();
      move(e.key);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      e.stopPropagation();
      if (active) pick(active);
      else if (!term || allowCustom) close(true);
    } else if (e.key === "Tab" && native) {
      close(true);
    }
  }

  const current = display ?? (multiple ? (value.length ? value.length + " selected" : "None selected")
    : selected && !showCodes ? selected.label : value);
  const field = <input ref={input} id={id} className="axis-input" role="combobox" aria-label={native ? "Filter " + label : label} aria-expanded={open}
    aria-autocomplete="list" aria-controls={open ? listId : undefined}
    aria-activedescendant={activeIndex < 0 ? undefined : listId + "-" + activeIndex}
    autoComplete="off" spellCheck={false} maxLength={maxLength} disabled={disabled}
    value={open && !allowCustom ? query : query || current} placeholder={open && !allowCustom ? placeholder ?? current : placeholder ?? "Pick or type"}
    title={native ? undefined : selected && showCodes ? selected.label : current}
    onFocus={e => { if (multiple) e.currentTarget.select(); else if (!native) show(); }}
    onClick={() => { if (!open) show(); }}
    onBlur={() => {
      if (open && query && acceptTyped?.(query.trim())) onChange(query.trim());
      close();
    }}
    onKeyDown={keyDown}
    onChange={e => {
      const text = e.target.value;
      if (allowCustom) {
        const named = options.find(item => item.label !== item.value && item.label.toLowerCase() === text.trim().toLowerCase());
        onChange(named?.value ?? text);
      }
      search(text);
    }} />;

  const menu = open && anchor && createPortal(
    <div ref={panel} popover="manual" className="axis-dropdown-menu" data-codes={showCodes}
      onPointerDown={e => e.stopPropagation()}
      onMouseDown={e => { e.stopPropagation(); if (e.target !== input.current) e.preventDefault(); }}
      onClick={e => e.stopPropagation()}>
      {native && <div className="axis-dropdown-filter" data-compact={options.length <= 7 && !query}>{field}</div>}
      <div id={listId} role="listbox" aria-label={label} aria-multiselectable={multiple || undefined}>
        {choices.map((item, i) => {
          const checked = multiple ? value.includes(item.value) : selected === item;
          return <div key={item.value + "-" + i}>
            {item.group && choices[i - 1]?.group !== item.group && <div className="axis-dropdown-group">{item.group}</div>}
            <div id={listId + "-" + i} role="option" aria-selected={checked} aria-disabled={item.disabled} aria-description={item.group}
              data-active={item === active} onMouseMove={() => !item.disabled && setCursor(item.value)} onClick={() => pick(item)}>
              {multiple && <input type="checkbox" className="axis-check" aria-hidden="true" tabIndex={-1} readOnly checked={checked} />}
              <span>{item.label}{item.detail && <small>{item.detail}</small>}</span>
              {checked && !multiple && <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
                <path d="m2.5 7 3 3 6-6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>}
              {showCodes && item !== custom && <code>{item.value}</code>}
            </div>
          </div>;
        })}
        {!choices.length && !allowCustom && <div className="axis-dropdown-empty" role="status">
          {loading ? "Searching…" : onSearch && query.trim().length < 2 ? "Type at least two characters" : "No matches"}
        </div>}
      </div>
      {allowCustom && !custom && <div className="axis-dropdown-hint">Or type your own value</div>}
    </div>, anchor.closest("dialog, [role=dialog], [data-dismiss-layer]") ?? document.body);

  if (native) return menu;
  return <div className="axis-dropdown">
    {field}
    <button type="button" tabIndex={-1} aria-label={"Toggle suggestions for " + label} aria-expanded={open} disabled={disabled}
      onMouseDown={e => e.preventDefault()} onClick={() => {
        if (open) close();
        else { input.current?.focus(); show(); }
      }}>
      <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
        <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
    {menu}
  </div>;
}
