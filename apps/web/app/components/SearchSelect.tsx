"use client";

import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ChangeEvent, ReactNode, SelectHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { searchScore } from "./selectSearch";
import { advanceFormField, isFlowInput, OPEN_FLOW_SELECT } from "./keyboardFormFlow";

type Option = { value: string; label: string; group: string; disabled: boolean };
type Props = Omit<SelectHTMLAttributes<HTMLSelectElement>, "multiple" | "size">;
function textOf(node: ReactNode): string {
  return Children.toArray(node).map((child) => isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : String(child)).join("");
}
function optionsOf(children: ReactNode, group = "", disabled = false): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; label?: string; disabled?: boolean; hidden?: boolean }>(child)) return [];
    const p = child.props;
    if (child.type === Fragment) return optionsOf(p.children, group, disabled);
    if (child.type === "optgroup") return optionsOf(p.children, p.label ?? "", disabled || !!p.disabled);
    if (child.type !== "option" || p.hidden) return [];
    const label = p.label ?? textOf(p.children);
    return [{ value: String(p.value ?? label), label, group, disabled: disabled || !!p.disabled }];
  });
}

/** Custom searchable UI; a non-interactive native select retains FormData, reset and validity semantics. */
export default function SearchSelect({ children, value, defaultValue, onChange, disabled, required, className, style, id, autoFocus, ...props }: Props) {
  const uid = useId(), inputId = id ?? `select-${uid}`, listId = `${uid}-list`;
  const options = useMemo(() => optionsOf(children), [children]);
  const [local, setLocal] = useState(String(defaultValue ?? options.find((o) => !o.disabled)?.value ?? ""));
  const selectedValue = value === undefined ? local : String(value);
  const selected = options.find((o) => o.value === selectedValue);
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const [active, setActive] = useState(-1), [invalid, setInvalid] = useState(false);
  const root = useRef<HTMLSpanElement>(null), input = useRef<HTMLInputElement>(null), native = useRef<HTMLSelectElement>(null), panel = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 300 });
  const hits = useMemo(() => options.map((o, index) => ({ ...o, index, score: searchScore(`${o.label} ${o.group}`, query) })).filter((o) => Number.isFinite(o.score)).sort((a, b) => a.score - b.score || a.index - b.index), [options, query]);
  useEffect(() => {
    const label = root.current?.closest("label");
    if (!label || label.htmlFor) return;
    label.htmlFor = inputId;
    return () => { if (label.htmlFor === inputId) label.removeAttribute("for"); };
  }, [inputId]);
  function close() { setOpen(false); setQuery(""); }
  function show() {
    if (disabled) return;
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === selectedValue && !o.disabled)));
    setOpen(true);
  }
  function choose(option: Option, advance = false) {
    if (disabled || option.disabled || !native.current) return;
    native.current.value = option.value;
    native.current.dispatchEvent(new Event("change", { bubbles: true }));
    setInvalid(false);
    close();
    input.current?.focus({ preventScroll: true });
    if (advance) requestAnimationFrame(() => {
      if (input.current && isFlowInput(input.current)) advanceFormField(input.current);
    });
  }
  useEffect(() => {
    const element = input.current;
    element?.addEventListener(OPEN_FLOW_SELECT, show);
    return () => element?.removeEventListener(OPEN_FLOW_SELECT, show);
  }, [disabled, options, selectedValue]);
  function changed(e: ChangeEvent<HTMLSelectElement>) {
    if (value === undefined) setLocal(e.target.value);
    onChange?.(e);
  }
  useEffect(() => { if (disabled) close(); }, [disabled]);
  useEffect(() => {
    const form = native.current?.form;
    const reset = () => {
      if (value === undefined) setLocal(String(defaultValue ?? options.find((o) => !o.disabled)?.value ?? ""));
      setInvalid(false); close();
    };
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaultValue, options, value]);
  useLayoutEffect(() => {
    if (!open) return;
    let frame = 0;
    const place = () => {
      const rect = root.current?.getBoundingClientRect();
      if (!rect) return;
      const vv = window.visualViewport;
      const top = vv?.offsetTop ?? 0, left = vv?.offsetLeft ?? 0;
      const bottom = top + (vv?.height ?? window.innerHeight), right = left + (vv?.width ?? window.innerWidth);
      const width = Math.min(Math.max(rect.width, 240), right - left - 16);
      const below = bottom - rect.bottom - 14, above = rect.top - top - 14;
      const upward = below < 220 && above > below;
      const maxHeight = Math.max(80, Math.min(330, upward ? above : below));
      const height = Math.min(panel.current?.scrollHeight ?? maxHeight, maxHeight);
      setPosition({ left: Math.max(left + 8, Math.min(rect.left, right - width - 8)), top: upward ? Math.max(top + 8, rect.top - height - 6) : rect.bottom + 6, width, maxHeight });
    };
    const schedule = (e?: Event) => {
      if (e?.target instanceof Node && panel.current?.contains(e.target)) return;
      cancelAnimationFrame(frame); frame = requestAnimationFrame(place);
    };
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !root.current?.contains(e.target) && !panel.current?.contains(e.target)) close();
    };
    place();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    window.visualViewport?.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("scroll", schedule);
    document.addEventListener("pointerdown", outside);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.visualViewport?.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("scroll", schedule);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open, hits.length]);
  useEffect(() => {
    if (open && active >= 0) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, open, listId]);

  return <span ref={root} className={`ath-select ${className ?? ""}${open ? " is-open" : ""}${disabled ? " is-disabled" : ""}`} style={style}>
    <select {...props} ref={native} aria-hidden="true" aria-label={undefined} aria-labelledby={undefined} id={undefined} tabIndex={-1} className="ath-select-native" value={selectedValue} disabled={disabled} required={required} onChange={changed} onInvalid={(e) => {
      e.preventDefault(); setInvalid(true); input.current?.focus(); show(); props.onInvalid?.(e);
    }}>{children}</select>
    <input ref={input} id={inputId} form={props.form} className="ath-select-input" type="text" role="combobox" autoComplete="off" spellCheck={false} autoFocus={autoFocus}
      aria-label={props["aria-label"]} aria-labelledby={props["aria-labelledby"]} aria-describedby={props["aria-describedby"]}
      aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list" aria-haspopup="listbox"
      aria-activedescendant={open && hits[active] && !hits[active].disabled ? `${listId}-${active}` : undefined}
      aria-required={required} aria-invalid={invalid || props["aria-invalid"]} disabled={disabled}
      value={open ? query : selected?.label ?? ""} placeholder={open ? "輸入關鍵字搜尋…" : "請選擇"}
      onClick={() => { if (!open) show(); }}
      onChange={(e) => { setOpen(true); setQuery(e.target.value); setActive(-1); }}
      onBlur={() => close()}
      onCompositionStart={() => { composing.current = true; }} onCompositionEnd={() => { composing.current = false; }}
      onKeyDown={(e) => {
        if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229 || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
        if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); return; }
        if (e.key === "Tab") { close(); return; }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) && (open || e.key.startsWith("Arrow"))) {
          e.preventDefault();
          if (!open) { show(); return; }
          const indexes = hits.map((o, i) => o.disabled ? -1 : i).filter((i) => i >= 0);
          if (!indexes.length) return;
          const cursor = indexes.indexOf(active);
          setActive(e.key === "Home" ? indexes[0] : e.key === "End" ? indexes[indexes.length - 1] : e.key === "ArrowDown" ? indexes[(cursor + 1) % indexes.length] : indexes[(cursor < 0 ? indexes.length - 1 : cursor - 1 + indexes.length) % indexes.length]);
        }
        if (e.key === "Enter") {
          e.preventDefault();
          if (!open) show();
          else { const option = hits[active] ?? hits.find((o) => !o.disabled); if (option) choose(option, true); }
        }
      }} />
    <span className="ath-select-chevron" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none"><path d="m6 9 6 6 6-6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
    {open && !disabled && createPortal(<div ref={panel} className="ath-select-popup" style={{ position: "fixed", ...position, visibility: position.width ? "visible" : "hidden" }}
      onPointerDown={(e) => e.preventDefault()} onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}>
      <div className="ath-select-hint" aria-live="polite">{invalid ? "請選擇一個有效選項" : `${hits.length} 個選項 · 可輸入關鍵字搜尋`}</div>
      <div id={listId} role="listbox" aria-label={props["aria-label"] ?? "搜尋選項"}>
        {hits.map((option, index) => <div key={`${option.value}-${option.index}`} id={`${listId}-${index}`} role="option" aria-selected={option.value === selectedValue} aria-disabled={option.disabled}
          className={`ath-select-option${index === active ? " is-active" : ""}${option.value === selectedValue ? " is-selected" : ""}${option.disabled ? " is-disabled" : ""}`}
          onPointerMove={(e) => { if (e.pointerType === "mouse" && !option.disabled) setActive(index); }} onClick={() => choose(option)}>
          <span><span className="ath-select-option-label">{option.label}</span>{option.group && <small>{option.group}</small>}</span>
          {option.value === selectedValue && <span className="ath-select-check" aria-hidden="true">✓</span>}
        </div>)}
        {!hits.length && <div className="ath-select-empty">找不到符合的選項，請試試其他關鍵字。</div>}
      </div>
    </div>, document.body)}
  </span>;
}
