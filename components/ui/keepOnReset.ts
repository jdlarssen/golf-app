// One function, so a page that is shown again does not add a second listener.
const keep = (e: Event) => e.preventDefault();

/**
 * React resets a form when its action ends. After a refusal that puts radios,
 * switches and lists back to what they were drawn with first, and the next save
 * sends that. Its own `onReset` is off at that moment, so this listens by itself.
 * Goes on `ref`, on the form or on a fieldset in it.
 */
export function keepOnReset(el: HTMLFormElement | HTMLFieldSetElement | null) {
  const form = el instanceof HTMLFieldSetElement ? el.form : el;
  form?.addEventListener('reset', keep);
}
