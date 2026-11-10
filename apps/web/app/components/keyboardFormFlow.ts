/** Shared keyboard flow. Never submits a form or activates an action. */
export const OPEN_FLOW_SELECT = 'athens:open-flow-select';

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
const fields = 'input, textarea, select';

function scopeOf(field: Field): HTMLElement | null {
  if (field.closest('[data-form-flow="off"]')) return null;
  return field.closest<HTMLElement>('[data-form-flow]') ?? field.form;
}

function available(element: HTMLElement): boolean {
  if (element.matches(':disabled, [aria-disabled="true"], [readonly]') || element.tabIndex < 0) return false;
  if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  return element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
}

function fieldsIn(scope: HTMLElement): Field[] {
  // Include controls associated via `form=`, in document order; exclude nested flows.
  const candidates = scope instanceof HTMLFormElement ? document.querySelectorAll<Field>(fields) : scope.querySelectorAll<Field>(fields);
  return Array.from(candidates).filter(field => scopeOf(field) === scope && available(field) &&
    !field.matches('input[type="hidden"], input[type="submit"], input[type="reset"], input[type="button"], input[type="image"], .ath-select-native'));
}

export function isFlowInput(field: EventTarget | null): field is HTMLInputElement | HTMLSelectElement {
  return (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) &&
    !field.matches('[type="search"], [enterkeyhint="search"], [type="checkbox"], [type="radio"], [type="file"], [type="range"], [type="color"], [type="button"], [type="submit"], [type="reset"], [type="image"], [type="hidden"]') &&
    available(field) && scopeOf(field) !== null;
}

export function advanceFormField(field: HTMLInputElement | HTMLSelectElement): void {
  const scope = scopeOf(field);
  if (!scope || !field.isConnected || document.activeElement !== field) return;
  const validationField = field.closest('.ath-select')?.querySelector<HTMLSelectElement>('select') ?? field;
  if (!validationField.reportValidity()) return;
  const controls = fieldsIn(scope);
  const index = controls.indexOf(field);
  if (index < 0) return;
  let next: HTMLElement | undefined = controls[index + 1];
  if (!next) {
    const buttons = scope instanceof HTMLFormElement
      ? Array.from(document.querySelectorAll<HTMLButtonElement | HTMLInputElement>('button, input[type="submit"]')).filter(button => button.form === scope)
      : Array.from(scope.querySelectorAll<HTMLElement>('[data-form-flow-submit]'));
    next = buttons.find(button => available(button) && (button.hasAttribute('data-form-flow-submit') ||
      ((button instanceof HTMLButtonElement || button instanceof HTMLInputElement) && button.type === 'submit')));
  }
  if (!next) return;
  next.focus({ preventScroll: true });
  next.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
  if (next.matches('.ath-select-input')) next.dispatchEvent(new Event(OPEN_FLOW_SELECT));
}

export function installFormFlow(): () => void {
  const composing = new WeakSet<EventTarget>();
  const compositionStart = (event: CompositionEvent) => { if (event.target) composing.add(event.target); };
  const compositionEnd = (event: CompositionEvent) => { if (event.target) composing.delete(event.target); };
  const keydown = (event: KeyboardEvent) => {
    // Holding Enter must not advance repeatedly or activate the newly focused confirmation.
    if (event.key === 'Enter' && event.repeat && (isFlowInput(event.target) ||
      (event.target instanceof HTMLButtonElement && (event.target.form || event.target.closest('[data-form-flow]'))))) {
      event.preventDefault();
      return;
    }
    if (event.defaultPrevented || event.key !== 'Enter' || event.isComposing || event.keyCode === 229 ||
      event.repeat || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey ||
      (event.target && composing.has(event.target)) || !isFlowInput(event.target)) return;
    // SearchSelect handles Enter itself, then advances after its controlled value commits.
    if (event.target.matches('[role="combobox"]')) return;
    event.preventDefault();
    advanceFormField(event.target);
  };
  const focus = (event: FocusEvent) => {
    if (isFlowInput(event.target) && !event.target.hasAttribute('enterkeyhint')) event.target.setAttribute('enterkeyhint', 'next');
  };
  document.addEventListener('keydown', keydown);
  document.addEventListener('focusin', focus);
  document.addEventListener('compositionstart', compositionStart);
  document.addEventListener('compositionend', compositionEnd);
  return () => {
    document.removeEventListener('keydown', keydown);
    document.removeEventListener('focusin', focus);
    document.removeEventListener('compositionstart', compositionStart);
    document.removeEventListener('compositionend', compositionEnd);
  };
}
